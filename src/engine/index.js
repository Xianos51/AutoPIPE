import { solveHydraulics, createPropertyFunction } from '../hydraulics/solver.js';
import { solveThermal } from '../thermics/solver.js';
import { solveFrame } from '../stress/frame.js';
import { solveB313 } from '../stress/b313.js';
import { runDiagnostics } from '../diagnostics/rules.js';
import { fluidProperties } from '../core/fluids.js';
import { totalPipeLength, boilerVariantOf, boilerEfficiencyOf } from '../model/network.js';

const COUPLING_ITERATIONS = 2;

export function runCalculation(project, options = {}) {
  const startedAt = Date.now();
  const settings = project.settings;
  const propertyAt = createPropertyFunction(project);
  const fluidDensity = propertyAt(settings.fluidTemperature).density;

  let temperatures = new Map();
  let hydraulic = null;
  let thermal = null;

  for (let iteration = 0; iteration < COUPLING_ITERATIONS; iteration += 1) {
    const temperatureOf = (nodeId) => {
      const node = project.nodes.find((entry) => entry.id === nodeId);
      if (node?.temperature) return node.temperature;
      return temperatures.get(nodeId) ?? settings.fluidTemperature;
    };
    hydraulic = solveHydraulics(project, { propertyAt, temperatureOf });
    if (!hydraulic.converged) break;
    thermal = solveThermal(project, hydraulic, { propertyAt });
    if (!thermal.converged) break;
    temperatures = thermal.nodeTemperatures;
  }

  const stress = options.skipStress
    ? null
    : solveB313(project, {
        fluidDensity,
        temperatureOf: (link) => {
          const thermalLink = thermal?.links?.get(link.id);
          if (thermalLink) return (thermalLink.upstreamTemperature + thermalLink.outletTemperature) / 2;
          return link.designTemperature ?? settings.designTemperature;
        },
      });

  const diagnostics = runDiagnostics({ project, hydraulic, thermal, stress });
  const summary = buildSummary({ project, hydraulic, thermal, stress, diagnostics, fluidDensity });

  return {
    ok: hydraulic?.converged === true,
    durationMs: Date.now() - startedAt,
    hydraulic,
    thermal,
    stress,
    diagnostics,
    summary,
    propertyAt,
    fluidDensity,
    settings,
  };
}

function buildSummary({ project, hydraulic, thermal, stress, diagnostics, fluidDensity }) {
  const pumpEntries = [];
  if (hydraulic?.links) {
    for (const [id, result] of hydraulic.links) {
      if (result.pumpMode) {
        const link = project.links.find((entry) => entry.id === id);
        pumpEntries.push({
          id,
          name: link?.name ?? id,
          mode: result.pumpMode,
          massFlow: result.massFlow,
          volumeFlow: result.volumeFlow,
          head: result.pumpHead,
          requiredHead: result.requiredHead,
          curveHead: result.pumpCurveHead,
          efficiency: result.pumpEfficiency,
          shaftPower: result.shaftPower,
          npsha: result.npsha,
          npshr: result.npshr,
        });
      }
    }
  }

  const terminals = [];
  if (hydraulic?.links) {
    for (const [id, result] of hydraulic.links) {
      if (result.designMassFlow) {
        const link = project.links.find((entry) => entry.id === id);
        terminals.push({
          id,
          name: link?.name ?? id,
          massFlow: result.massFlow,
          designMassFlow: result.designMassFlow,
          ratio: Math.abs(result.massFlow) / result.designMassFlow,
          volumeFlow: result.volumeFlow,
          velocity: result.velocity,
          pressureDrop: result.pressureDrop,
          temperature: result.temperature,
        });
      }
    }
  }

  const maxVelocity = hydraulic?.links
    ? Math.max(0, ...[...hydraulic.links.values()].map((entry) => entry.velocity))
    : 0;
  const pumpPower = pumpEntries.reduce((sum, entry) => sum + (entry.shaftPower ?? 0), 0);

  const generators = [];
  for (const link of project.links) {
    if (link.kind !== 'chaudiere') continue;
    const variant = boilerVariantOf(link);
    const duty = Number(link.exchanger?.duty) || 0;
    const efficiency = boilerEfficiencyOf(link);
    generators.push({
      id: link.id,
      name: link.name,
      variant: variant.label,
      duty,
      efficiency,
      efficiencyLabel: variant.efficiencyLabel,
      energyLabel: variant.energyLabel,
      energyPower: duty > 0 && efficiency > 0 ? duty / efficiency : 0,
    });
  }

  return {
    status: diagnostics.status,
    standard: project.meta.standard,
    pipeLength: totalPipeLength(project),
    fluidDensity,
    maxVelocity,
    totalShaftPower: pumpPower,
    pumps: pumpEntries,
    generators,
    terminals,
    heatLoss: thermal?.totalHeatLoss ?? 0,
    heatGain: thermal?.totalHeatGain ?? 0,
    stressStatus: stress?.summary?.status ?? null,
    maxDisplacement: stress?.summary?.maxDisplacement ?? 0,
    counts: diagnostics.counts,
    totalFlow: hydraulic?.totalFlow ?? 0,
    pressureRange: pressureRange(hydraulic),
    temperatureRange: temperatureRange(thermal, hydraulic),
  };
}

function pressureRange(hydraulic) {
  if (!hydraulic?.nodes || hydraulic.nodes.size === 0) return null;
  const values = [...hydraulic.nodes.values()].map((entry) => entry.pressureGauge);
  return { min: Math.min(...values), max: Math.max(...values) };
}

function temperatureRange(thermal, hydraulic) {
  if (!thermal?.nodeTemperatures || thermal.nodeTemperatures.size === 0) return null;
  const values = [...thermal.nodeTemperatures.values()];
  return { min: Math.min(...values), max: Math.max(...values) };
}

export function checkPreliminary(project) {
  const settings = project.settings;
  const missing = [];
  if (!(Number(settings.designPressure) > 0)) missing.push('Pression de calcul');
  if (!(Number(settings.fluidTemperature) > 0)) missing.push('Température du fluide');
  if (!(Number(settings.installationTemperature) > 0)) missing.push('Température de pose');
  if (project.nodes.length === 0) missing.push('Points du schéma');
  if (project.links.length === 0) missing.push('Éléments de tuyauterie');
  const propertyAt = createPropertyFunction(project);
  return {
    ready: missing.length === 0,
    missing,
    density: fluidProperties(settings.fluid?.id === 'personnalise' ? settings.fluid : settings.fluid, settings.fluidTemperature).density,
    propertyAt,
  };
}
