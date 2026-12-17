import { solveLinearSystem, maxAbs } from '../core/linalg.js';
import { fluidProperties, CUSTOM_FLUID_ID } from '../core/fluids.js';
import { buildElements, pumpHeadAt, pumpEfficiencyAt, saturatedVaporPressure } from './elements.js';

export function createPropertyFunction(project) {
  const spec = project.settings.fluid;
  if (spec?.id === CUSTOM_FLUID_ID && spec.custom) {
    const custom = spec.custom;
    return (tempK) => ({
      density: Number(custom.density) || 1000,
      viscosity: Number(custom.viscosity) || 1e-3,
      cp: Number(custom.cp) || 4180,
      conductivity: Number(custom.conductivity) || 0.6,
      tempC: tempK - 273.15,
      vaporPressure: saturatedVaporPressure(tempK),
    });
  }
  return (tempK) => {
    const properties = fluidProperties(spec, tempK);
    return { ...properties, vaporPressure: saturatedVaporPressure(tempK) };
  };
}

export function boundaryPressure(project, node, propertyAt) {
  const settings = project.settings;
  const temp = node.temperature ?? settings.fluidTemperature;
  if (node.type === 'reservoir') {
    const rho = propertyAt(temp).density;
    const level = Number(node.level) || 0;
    const surface = Number(node.surfacePressure) || settings.atmosphericPressure;
    return surface + rho * settings.gravity * level;
  }
  if (node.type === 'rejet') {
    return Number(node.surfacePressure) || settings.atmosphericPressure;
  }
  if (node.pressure !== null && node.pressure !== undefined && Number.isFinite(Number(node.pressure))) {
    return Number(node.pressure);
  }
  return null;
}

export function injectionOf(node) {
  const value = Number(node.massFlow);
  return Number.isFinite(value) ? value : 0;
}

function sourceHeadOf(element) {
  return element.pump?.shutoffPa && element.pump.mode !== 'debit' ? element.pump.shutoffPa : 0;
}

function tangentResistance(element, quadraticResistance, flow, referenceFlow) {
  const magnitude = Math.max(Math.abs(flow), referenceFlow * 0.05, 1e-9);
  return Math.max(2 * quadraticResistance * magnitude, 1e-12);
}

export function solveHydraulics(project, options = {}) {
  const curveSolve = runHydraulicSolve(project, { ...options, pumpMode: 'courbe' });
  if (curveSolve.converged) return curveSolve;
  const hasImposedFlow = project.nodes.some((node) => Number.isFinite(Number(node.massFlow)) && Number(node.massFlow) !== 0);
  if (!hasImposedFlow) return curveSolve;
  const imposedSolve = runHydraulicSolve(project, { ...options, pumpMode: 'debit' });
  if (imposedSolve.converged) {
    return {
      ...imposedSolve,
      pumpMode: 'debit',
      notice:
        'Régime « débits imposés » : les débits des terminaux sont imposés et la tête réellement demandée par le réseau a été calculée. Comparez-la à la courbe de la pompe.',
      curveAttempt: curveSolve.error ?? 'La courbe de la pompe ne permet pas d’équilibrer le réseau tel que dessiné.',
    };
  }
  return curveSolve;
}

export function runHydraulicSolve(project, options = {}) {
  const settings = project.settings;
  const pumpMode = options.pumpMode ?? 'courbe';
  const propertyAt = options.propertyAt ?? createPropertyFunction(project);
  const temperatureOf =
    options.temperatureOf ?? ((nodeId) => project.nodes.find((node) => node.id === nodeId)?.temperature ?? settings.fluidTemperature);

  const nodes = project.nodes;
  const nodeIndex = new Map(nodes.map((node, index) => [node.id, index]));
  const count = nodes.length;
  if (count === 0) {
    return { converged: false, error: 'Aucun point du schéma à calculer.', nodes: new Map(), links: new Map(), warnings: [] };
  }

  const pressures = new Float64Array(count);
  const fixedPressure = new Uint8Array(count);
  const unknownIndex = new Map();
  const injections = new Float64Array(count);
  const warnings = [];

  let unknownCount = 0;
  const fixedValues = [];
  for (let i = 0; i < count; i += 1) {
    const node = nodes[i];
    const pressure = boundaryPressure(project, node, propertyAt);
    injections[i] = injectionOf(node);
    if (pressure !== null) {
      fixedPressure[i] = 1;
      pressures[i] = pressure;
      fixedValues.push(pressure);
      if (node.massFlow !== null && node.massFlow !== undefined && Number.isFinite(Number(node.massFlow))) {
        warnings.push({
          code: 'BLOCAGE_DOUBLE',
          nodeId: node.id,
          message: `Le point ${node.name} impose à la fois une pression et un débit : le débit est ignoré et recalculé.`,
        });
      }
    } else {
      unknownIndex.set(i, unknownCount);
      unknownCount += 1;
    }
  }

  if (fixedValues.length === 0) {
    return {
      converged: false,
      error: 'Aucune condition limite de pression : ajoutez un réservoir, une source ou un rejet atmosphérique.',
      nodes: new Map(),
      links: new Map(),
      warnings,
    };
  }

  const elements = buildElements(project, { nodeIndex, temperatureOf, propertyAt, pumpMode });
  if (unknownCount === 0) {
    return {
      ...finalize(project, nodes, nodeIndex, elements, pressures, injections, fixedPressure, propertyAt, 0, warnings, true),
      pumpMode,
      pressures: Array.from(pressures),
    };
  }

  const mean = fixedValues.reduce((sum, value) => sum + value, 0) / fixedValues.length;
  for (const [nodeIdx] of unknownIndex) pressures[nodeIdx] = mean;

  const residual = new Float64Array(unknownCount);
  const jacobian = Array.from({ length: unknownCount }, () => new Float64Array(unknownCount));
  const rhs = new Float64Array(unknownCount);
  const flows = new Float64Array(elements.length);

  const totalImposed = Math.max(
    nodes.reduce((sum, node) => sum + Math.abs(injectionOf(node)), 0),
    1e-3,
  );
  const tolerance = Math.max(1e-7, totalImposed * 1e-7);

  const resistances = new Float64Array(elements.length);
  const gradients = new Float64Array(elements.length);
  const computeResidual = () => {
    residual.fill(0);
    let sumSquares = 0;
    for (let e = 0; e < elements.length; e += 1) {
      const element = elements[e];
      const driving = pressures[element.from] - pressures[element.to] + element.elevationTerm;
      const { q, dq, resistance } = element.flow(driving);
      flows[e] = q;
      gradients[e] = Number.isFinite(dq) ? dq : 0;
      resistances[e] = resistance ?? element.resistance ?? 1e6;
      const a = unknownIndex.get(element.from);
      const b = unknownIndex.get(element.to);
      if (a !== undefined) residual[a] += q;
      if (b !== undefined) residual[b] -= q;
    }
    for (const [nodeIdx, unknown] of unknownIndex) residual[unknown] -= injections[nodeIdx];
    for (let i = 0; i < residual.length; i += 1) sumSquares += residual[i] * residual[i];
    lastSquared = sumSquares;
    return Math.sqrt(sumSquares);
  };
  let lastSquared = 0;

  let converged = false;
  let iterations = 0;
  computeResidual();
  let norm = maxAbs(residual);
  let squared = lastSquared;
  let stagnation = 0;
  let damping = 1e-7;
  const maxPressureStep = 1e5;

  for (let iteration = 0; iteration < 200; iteration += 1) {
    iterations = iteration + 1;
    if (options.trace) options.trace.push({ iteration: iterations, norm, damping });
    if (norm < tolerance) {
      converged = true;
      break;
    }

    for (const row of jacobian) row.fill(0);
    for (let e = 0; e < elements.length; e += 1) {
      const element = elements[e];
      const g = gradients[e];
      const a = unknownIndex.get(element.from);
      const b = unknownIndex.get(element.to);
      if (a !== undefined) jacobian[a][a] += g;
      if (b !== undefined) jacobian[b][b] += g;
      if (a !== undefined && b !== undefined) {
        jacobian[a][b] -= g;
        jacobian[b][a] -= g;
      }
    }

    let scale = 0;
    for (let i = 0; i < unknownCount; i += 1) scale = Math.max(scale, Math.abs(jacobian[i][i]));
    const regularization = Math.max(scale * damping, 1e-13);
    for (let i = 0; i < unknownCount; i += 1) jacobian[i][i] += regularization;

    let step = solveLinearSystem(jacobian, Array.from(residual, (value) => -value));
    if (!step) {
      return {
        converged: false,
        error:
          'Système hydraulique singulier : une partie du réseau n’est pas reliée à une condition limite de pression par un élément ouvert.',
        nodes: new Map(),
        links: new Map(),
        warnings,
      };
    }
    let magnitude = 0;
    for (const value of step) magnitude = Math.max(magnitude, Math.abs(value));
    if (magnitude > maxPressureStep) step = Float64Array.from(step, (value) => (value * maxPressureStep) / magnitude);

    const previous = Float64Array.from(pressures);
    let relax = 1;
    let improved = false;
    for (let attempt = 0; attempt < 14; attempt += 1) {
      for (const [nodeIdx, unknown] of unknownIndex) pressures[nodeIdx] = previous[nodeIdx] + relax * step[unknown];
      computeResidual();
      if (lastSquared < squared * 0.98 || Math.sqrt(lastSquared) < tolerance) {
        improved = true;
        break;
      }
      relax *= 0.45;
    }
    if (improved) {
      norm = maxAbs(residual);
      squared = lastSquared;
      damping = Math.max(damping / 5, 1e-10);
      stagnation = 0;
    } else {
      pressures.set(previous);
      computeResidual();
      norm = maxAbs(residual);
      squared = lastSquared;
      stagnation += 1;
      damping = Math.min(damping * 20, 1e2);
      if (stagnation > 8) break;
    }
  }

  computeResidual();
  norm = maxAbs(residual);
  if (norm < tolerance) converged = true;

  const finalElements = buildElements(project, { nodeIndex, temperatureOf, propertyAt, pumpMode });
  return {
    ...finalize(project, nodes, nodeIndex, finalElements, pressures, injections, fixedPressure, propertyAt, iterations, warnings, converged),
    pumpMode,
    pressures: Array.from(pressures),
    residual: norm,
  };
}

function newtonPolish(project, elements, pressures, unknownIndex, injections, tolerance, options) {
  const unknownCount = unknownIndex.size;
  if (unknownCount === 0) return null;
  const residual = new Float64Array(unknownCount);
  const jacobian = Array.from({ length: unknownCount }, () => new Float64Array(unknownCount));

  const evaluate = () => {
    residual.fill(0);
    for (const element of elements) {
      const driving = pressures[element.from] - pressures[element.to] + element.elevationTerm;
      const { q } = element.flow(driving);
      const a = unknownIndex.get(element.from);
      const b = unknownIndex.get(element.to);
      if (a !== undefined) residual[a] += q;
      if (b !== undefined) residual[b] -= q;
    }
    for (const [nodeIdx, unknown] of unknownIndex) residual[unknown] -= injections[nodeIdx];
    return maxAbs(residual);
  };

  let norm = evaluate();
  const maxStep = 2e5;
  for (let iteration = 0; iteration < 12; iteration += 1) {
    if (norm < tolerance) break;
    for (const row of jacobian) row.fill(0);
    for (const element of elements) {
      const driving = pressures[element.from] - pressures[element.to] + element.elevationTerm;
      const { dq } = element.flow(driving);
      const g = Number.isFinite(dq) ? dq : 0;
      const a = unknownIndex.get(element.from);
      const b = unknownIndex.get(element.to);
      if (a !== undefined) jacobian[a][a] += g;
      if (b !== undefined) jacobian[b][b] += g;
      if (a !== undefined && b !== undefined) {
        jacobian[a][b] -= g;
        jacobian[b][a] -= g;
      }
    }
    let scale = 0;
    for (let i = 0; i < unknownCount; i += 1) scale = Math.max(scale, Math.abs(jacobian[i][i]));
    for (let i = 0; i < unknownCount; i += 1) jacobian[i][i] += Math.max(scale * 1e-9, 1e-14);

    let step = solveLinearSystem(jacobian, Array.from(residual, (value) => -value));
    if (!step) break;
    let magnitude = 0;
    for (const value of step) magnitude = Math.max(magnitude, Math.abs(value));
    if (magnitude > maxStep) step = Float64Array.from(step, (value) => (value * maxStep) / magnitude);

    const previous = Float64Array.from(pressures);
    let relax = 1;
    let improved = false;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      for (const [nodeIdx, unknown] of unknownIndex) pressures[nodeIdx] = previous[nodeIdx] + relax * step[unknown];
      const candidate = evaluate();
      if (candidate < norm) {
        norm = candidate;
        improved = true;
        break;
      }
      relax *= 0.4;
    }
    if (!improved) {
      pressures.set(previous);
      evaluate();
      break;
    }
  }
  if (options.trace) options.trace.push({ iteration: -1, norm, phase: 'newton' });
  return norm;
}

function finalize(project, nodes, nodeIndex, elements, pressures, injections, fixedPressure, propertyAt, iterations, warnings, converged) {
  const nodeResults = new Map();
  const linkResults = new Map();
  const settings = project.settings;
  const gravity = settings.gravity ?? 9.81;
  const imbalance = new Float64Array(nodes.length);

  for (const element of elements) {
    const drivingPressure = pressures[element.from] - pressures[element.to] + element.elevationTerm;
    const { q, head, frictionFactor, resistance } = element.flow(drivingPressure);
    const flowAbs = Math.abs(q);
    const temperature =
      0.5 * ((nodes[element.from].temperature ?? settings.fluidTemperature) + (nodes[element.to].temperature ?? settings.fluidTemperature));
    const properties = propertyAt(temperature);
    const velocity = element.area > 0 ? flowAbs / (properties.density * element.area) : 0;
    const reynolds = element.diameter > 0 ? (4 * flowAbs) / (Math.PI * element.diameter * properties.viscosity) : 0;

    const result = {
      id: element.id,
      kind: element.kind,
      from: element.fromId,
      to: element.toId,
      massFlow: q,
      volumeFlow: (q / properties.density) * 3600,
      velocity,
      reynolds,
      frictionFactor: element.frictionFactor ?? frictionFactor ?? null,
      resistance: resistance ?? element.resistance ?? null,
      pressureDrop: drivingPressure,
      headLoss: drivingPressure / (properties.density * gravity),
      density: properties.density,
      viscosity: properties.viscosity,
      temperature,
      diameter: element.diameter,
      area: element.area,
      length: element.pipe?.length ?? null,
    };

    if (element.kind === 'tuyau') {
      result.kMinor = element.pipe.kMinor;
      result.relativeLength = element.pipe.relativeLength;
      result.frictionHeadLoss = (element.frictionFactor * element.pipe.relativeLength * velocity * velocity) / (2 * gravity);
      result.minorHeadLoss = (element.pipe.kMinor * velocity * velocity) / (2 * gravity);
      result.linearLoss = element.pipe.length > 0 ? Math.abs(drivingPressure) / element.pipe.length : 0;
      result.regime = reynolds < 2300 ? 'laminaire' : reynolds > 4000 ? 'turbulent' : 'transition';
    }
    if (element.kind === 'pompe') {
      const imposed = element.pump.mode === 'debit';
      const headValue = imposed ? drivingPressure / (properties.density * gravity) : (head ?? drivingPressure / (properties.density * gravity));
      const hydraulicPower = (flowAbs / properties.density) * Math.abs(drivingPressure);
      const efficiency = pumpEfficiencyAt(element.pump.scaledPump ?? element.link.pump, (flowAbs * 3600) / properties.density);
      const suctionPressure = pressures[element.from];
      const npsha =
        (suctionPressure - properties.vaporPressure) / (properties.density * gravity) + (velocity * velocity) / (2 * gravity);
      result.pumpMode = imposed ? 'debit' : 'courbe';
      result.requiredHead = -drivingPressure / (properties.density * gravity);
      result.pumpCurveHead = pumpHeadAt(element.pump.scaledPump ?? element.link.pump, (flowAbs * 3600) / properties.density);
      result.pumpHead = headValue;
      result.pumpEfficiency = efficiency;
      result.hydraulicPower = hydraulicPower;
      result.shaftPower = efficiency > 0 ? hydraulicPower / efficiency : 0;
      result.npsha = npsha;
      result.npshr = Number(element.link.pump?.npshRequired) || 0;
      result.suctionNode = element.fromId;
      result.suctionVelocity = velocity;
      result.suctionPressure = suctionPressure;
      result.pumpCurve = element.pump.points ?? null;
      result.speedRatio = element.pump.speed ?? 1;
      result.ratedHead = element.pump.ratedHead ?? null;
      result.ratedFlow = element.pump.ratedFlow ?? null;
      result.freeFlowMass = element.pump.freeFlowMass ?? null;
    }
    if (element.kind === 'vanne' || element.kind === 'clapet') {
      result.kv = element.valve.kvEffective;
      result.opening = element.valve.opening * 100;
    }
    if (element.kind === 'echangeur' || element.kind === 'chaudiere') {
      result.exchanger = element.exchanger;
    }
    if (element.kind === 'terminal') {
      result.terminal = element.terminal;
      result.designMassFlow = element.designMassFlow ?? null;
    }
    linkResults.set(element.id, result);

    imbalance[element.from] += q;
    imbalance[element.to] -= q;
  }

  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    const temperature = node.temperature ?? settings.fluidTemperature;
    const properties = propertyAt(temperature);
    const pressure = pressures[i];
    const netFlow = imbalance[i] - injections[i];
    nodeResults.set(node.id, {
      id: node.id,
      name: node.name,
      type: node.type,
      pressure,
      pressureGauge: pressure - settings.atmosphericPressure,
      head: (pressure - settings.atmosphericPressure) / (properties.density * gravity),
      elevation: node.z,
      totalHead: pressure / (properties.density * gravity) + node.z,
      temperature,
      density: properties.density,
      fixedPressure: fixedPressure[i] === 1,
      boundaryFlow: fixedPressure[i] === 1 ? netFlow : null,
      netImbalance: netFlow,
    });
  }

  const totalFlow = elements.reduce((sum, element) => sum + Math.abs(element.previousFlow ?? 0), 0) / 2;

  return {
    converged,
    iterations,
    warnings,
    nodes: nodeResults,
    links: linkResults,
    totalFlow,
    propertyAt,
  };
}
