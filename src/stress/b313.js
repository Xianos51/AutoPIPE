import { allowableStress, getMaterial, elasticModulusAt } from '../core/materials.js';
import { linkDimensions } from '../hydraulics/elements.js';
import { supportSpacingDefault, supportStationsFor } from '../model/network.js';
import { solveFrame } from './frame.js';

export const MILL_TOLERANCE = 0.125;
export const ALLOWABLE_RANGE_FACTOR = 1.0;

export function bendSif(wall, outerDiameter, bendRadiusFactor = 1.5) {
  const meanRadius = Math.max((outerDiameter - wall) / 2, 1e-4);
  const radius = bendRadiusFactor * outerDiameter;
  const h = (wall * radius) / (meanRadius * meanRadius);
  if (h <= 0) return { h: 0, i: 1 };
  return { h, i: Math.min(5, Math.max(1, 0.9 / Math.pow(h, 2 / 3))) };
}

export function nodeAngle(project, nodeId) {
  const links = project.links.filter((link) => link.kind === 'tuyau' && (link.from === nodeId || link.to === nodeId));
  const nodes = new Map(project.nodes.map((node) => [node.id, node]));
  const node = nodes.get(nodeId);
  if (!node || links.length < 2) return { angle: 0, branch: links.length };
  const directions = links.map((link) => {
    const other = nodes.get(link.from === nodeId ? link.to : link.from);
    if (!other) return null;
    const dx = other.x - node.x;
    const dy = other.y - node.y;
    const dz = other.z - node.z;
    const length = Math.hypot(dx, dy, dz) || 1;
    return [dx / length, dy / length, dz / length];
  }).filter(Boolean);
  let maxAngle = 0;
  for (let i = 0; i < directions.length - 1; i += 1) {
    for (let j = i + 1; j < directions.length; j += 1) {
      const a = directions[i];
      const b = directions[j];
      const cosine = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
      const angle = (Math.acos(cosine - (links.length === 2 ? 0 : 0)) * 180) / Math.PI;
      const deviation = links.length === 2 ? Math.abs(180 - angle) : Math.min(Math.abs(90 - angle), angle);
      maxAngle = Math.max(maxAngle, deviation);
    }
  }
  return { angle: maxAngle, branch: links.length };
}

export function linkSif(project, link) {
  const dimensions = linkDimensions(link);
  const atFrom = nodeAngle(project, link.from);
  const atTo = nodeAngle(project, link.to);
  const wall = dimensions.wall;
  const candidates = [];
  for (const entry of [atFrom, atTo]) {
    if (entry.branch >= 3) {
      const bend = bendSif(wall, dimensions.outer, 1.1);
      candidates.push({ i: Math.min(3, bend.i * 1.4), type: 'té' });
    } else if (entry.angle > 8) {
      const bend = bendSif(wall, dimensions.outer, 1.5);
      candidates.push({ i: bend.i, type: 'coude' });
    }
  }
  if (candidates.length === 0) return { i: 1, type: 'droit' };
  const best = candidates.reduce((max, entry) => (entry.i > max.i ? entry : max), candidates[0]);
  return { i: best.i, type: best.type };
}

function status(ratio) {
  if (!Number.isFinite(ratio)) return 'inconnu';
  if (ratio > 1.02) return 'fail';
  if (ratio > 0.9) return 'warn';
  return 'ok';
}

function check(code, label, value, limit, unit, reference, extra = {}) {
  const ratio = limit > 0 ? value / limit : 0;
  return { code, label, value, limit, unit, ratio, status: status(ratio), reference, ...extra };
}

export function designPressureOf(project, link) {
  return link.designPressure ?? project.settings.designPressure;
}

export function requiredThickness(project, link) {
  const settings = project.settings;
  const material = getMaterial(link.materialId ?? settings.defaultMaterialId);
  const dimensions = linkDimensions(link);
  const pressure = designPressureOf(project, link);
  const temperature = (link.designTemperature ?? settings.designTemperature) - 273.15;
  const allowable = allowableStress(material.id, temperature);
  const weldJoint = material.weldJoint ?? 1;
  const corrosion = link.designPressureAllowance ?? material.corrosionAllowance ?? 0;
  const y = material.yCoefficient ?? 0.4;
  const denominator = 2 * (allowable * weldJoint + pressure * y);
  const thickness = denominator > 0 ? (pressure * dimensions.outer) / denominator + corrosion : Infinity;
  const nominal = dimensions.wall;
  const available = nominal * (1 - MILL_TOLERANCE) - corrosion;
  return { thickness, available, nominal, corrosion, allowable, weldJoint, y, outer: dimensions.outer, inner: dimensions.inner, temperature };
}

export function solveB313(project, options = {}) {
  const settings = project.settings;
  const frameResult = options.frame ?? solveFrame(project, { fluidDensity: options.fluidDensity });
  const pipes = [];
  const checks = [];
  let failures = 0;
  let warningsCount = 0;

  if (frameResult?.error) {
    return {
      frame: frameResult,
      pipes,
      checks: [{ code: 'STRUCTURE', label: 'Analyse de flexibilité', value: 0, limit: 0, status: 'fail', message: frameResult.error }],
      summary: { status: 'non-conforme', failures: 1, warnings: 0, ok: 0, error: frameResult.error },
    };
  }

  const elementByLink = new Map();
  for (const entry of frameResult.elementResults) {
    const linkId = entry.element.linkId;
    if (entry.element.kind !== 'pipe') continue;
    if (!elementByLink.has(linkId)) elementByLink.set(linkId, []);
    elementByLink.get(linkId).push(entry);
  }

  for (const link of project.links) {
    if (link.kind !== 'tuyau') continue;
    const elements = elementByLink.get(link.id) ?? [];
    const material = getMaterial(link.materialId ?? settings.defaultMaterialId);
    const dimensions = linkDimensions(link);
    const sif = linkSif(project, link);
    const thickness = requiredThickness(project, link);
    const operatingTemperature = options.temperatureOf ? options.temperatureOf(link) : (link.designTemperature ?? settings.designTemperature);
    const operatingC = operatingTemperature - 273.15;
    const installC = settings.installationTemperature - 273.15;
    const sh = allowableStress(material.id, operatingC);
    const sc = allowableStress(material.id, installC);
    const sa = ALLOWABLE_RANGE_FACTOR * (1.25 * sc + 0.25 * sh);
    const modulus = elasticModulusAt(material.id, operatingC);
    const sectionModulus = (2 * (Math.PI / 64) * (Math.pow(dimensions.outer, 4) - Math.pow(dimensions.inner, 4))) / dimensions.outer;
    const metalArea = (Math.PI / 4) * (dimensions.outer * dimensions.outer - dimensions.inner * dimensions.inner);
    const pressure = designPressureOf(project, link);

    let momentWeight = 0;
    let momentPressure = 0;
    let axialSustained = 0;
    let momentThermal = 0;
    let torsionThermal = 0;
    for (const entry of elements) {
      momentWeight = Math.max(momentWeight, entry.cases.weight.maxMoment);
      momentPressure = Math.max(momentPressure, entry.cases.pressure.maxMoment);
      axialSustained = Math.max(axialSustained, Math.abs(entry.cases.weight.axial) + Math.abs(entry.cases.pressure.axial));
      momentThermal = Math.max(momentThermal, entry.cases.thermal.maxMoment);
      torsionThermal = Math.max(torsionThermal, entry.cases.thermal.torsion);
    }

    const momentSustained = momentWeight + momentPressure;
    const hoopStress = thickness.available > 0 ? (pressure * (dimensions.outer - thickness.available)) / (2 * thickness.available) : Infinity;
    const axialPressure = thickness.available > 0 ? pressure / (2 * (dimensions.outer / thickness.available - 1)) : Infinity;
    const axialFromLoads = metalArea > 0 ? axialSustained / metalArea : 0;
    const bendingSustained = sectionModulus > 0 ? (0.75 * sif.i * momentSustained) / sectionModulus : Infinity;
    const sustainedStress = Math.hypot(Math.abs(axialFromLoads) + axialPressure, bendingSustained);
    const expansionStress = Math.hypot(
      sectionModulus > 0 ? (sif.i * momentThermal) / sectionModulus : Infinity,
      2 * (sectionModulus > 0 ? (sif.i * torsionThermal) / sectionModulus : 0),
    );
    const weightStress = sectionModulus > 0 ? momentWeight / sectionModulus : 0;
    const thermalMovement = material.alpha * (operatingTemperature - settings.installationTemperature) * (entriesLength(link, project));

    const pipeChecks = [
      check(
        'EPAISSEUR',
        'Épaisseur minimale requise (B31.3 §304.1.2)',
        thickness.thickness,
        thickness.available,
        'm',
        'tm = P·Do/(2(SEW+Py)) + c',
        { note: `Avec E = ${thickness.weldJoint}, S = ${(thickness.allowable / 1e6).toFixed(1)} MPa à ${operatingC.toFixed(0)} °C, y = ${thickness.y}` },
      ),
      check('CIRCONFERENTIEL', 'Contrainte circonférentielle', hoopStress, sh * (thickness.weldJoint ?? 1), 'Pa', 'σ = P(Do−t)/(2t) ≤ S·E'),
      check(
        'DUREE',
        'Contrainte longitudinale durable (équation 23a)',
        sustainedStress,
        sh,
        'Pa',
        'SL = √[(|Fa|/Ap + P·Do/4t)² + (0,75·i·MA/Z)²] ≤ Sh',
      ),
      check(
        'DILATATION',
        'Contrainte de variation de volume (équation 23b)',
        expansionStress,
        sa,
        'Pa',
        'SE = √[(i·MC/Z)² + 4(i·MT/Z)²] ≤ SA = f(1,25·Sc + 0,25·Sh)',
      ),
    ];

    if (material.informative) {
      pipeChecks.push({
        code: 'MATERIAU',
        label: 'Matériau hors ASME B31.3',
        value: 0,
        limit: 0,
        status: 'warn',
        message: `${material.label} n’est pas couvert par ASME B31.3 : les contraintes sont indicatives, à valider selon la norme applicable (${material.standard}).`,
      });
    }
    if (sif.i > 4.5) {
      pipeChecks.push({
        code: 'SIF',
        label: 'Facteur d’intensification élevé',
        value: sif.i,
        limit: 5,
        status: 'warn',
        message: `i = ${sif.i.toFixed(2)} (${sif.type}) : privilégiez un grand rayon de courbure ou un té renforcé.`,
      });
    }

    const length = entriesLength(link, project);
    const stations = [0, ...supportStationsFor(link, project, length), 1];
    let maxSpan = 0;
    for (let i = 0; i < stations.length - 1; i += 1) maxSpan = Math.max(maxSpan, (stations[i + 1] - stations[i]) * length);
    const recommended = supportSpacingDefault(link.dn);
    pipeChecks.push(check('PORTEE', 'Portée maximale entre supports', maxSpan, recommended, 'm', 'MSS SP-58 / règles de l’art', { note: 'Limite indicative pour tuyauterie remplie d’eau.' }));

    const worst = pipeChecks.reduce((max, entry) => (entry.ratio > max.ratio ? entry : max), pipeChecks[0]);
    const statuses = pipeChecks.map((entry) => entry.status);
    const pipeStatus = statuses.includes('fail') ? 'fail' : statuses.includes('warn') ? 'warn' : 'ok';
    if (pipeStatus === 'fail') failures += 1;
    if (pipeStatus === 'warn') warningsCount += 1;

    pipes.push({
      linkId: link.id,
      name: link.name,
      dn: link.dn,
      material: material.label,
      temperature: operatingTemperature,
      pressure,
      sif: sif.i,
      sifType: sif.type,
      checks: pipeChecks,
      worst,
      status: pipeStatus,
      values: {
        momentSustained,
        momentWeight,
        momentThermal,
        torsionThermal,
        sustainedStress,
        expansionStress,
        hoopStress,
        weightStress,
        allowableSh: sh,
        allowableSa: sa,
        thermalMovement,
        modulus,
        sectionModulus,
        metalArea,
        requiredThickness: thickness.thickness,
        availableThickness: thickness.available,
      },
    });
    checks.push(...pipeChecks);
  }

  const okCount = checks.filter((entry) => entry.status === 'ok').length;
  const overall = failures > 0 ? 'non-conforme' : warningsCount > 0 ? 'réserves' : 'conforme';

  return {
    frame: frameResult,
    pipes,
    checks,
    summary: {
      status: overall,
      failures,
      warnings: warningsCount,
      ok: okCount,
      total: checks.length,
      maxDisplacement: frameResult.maxDisplacement ?? 0,
      reactions: frameResult.reactions ?? [],
    },
  };
}

function entriesLength(link, project) {
  const nodes = new Map(project.nodes.map((node) => [node.id, node]));
  const from = nodes.get(link.from);
  const to = nodes.get(link.to);
  if (!from || !to) return 0;
  if (link.lengthOverride && link.lengthOverride > 0) return link.lengthOverride;
  return Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
}
