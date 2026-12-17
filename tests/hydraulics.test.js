import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject, addNode, addLink, createDemoProject } from '../src/model/network.js';
import { solveHydraulics } from '../src/hydraulics/solver.js';
import { solveThermal } from '../src/thermics/solver.js';
import { createPropertyFunction } from '../src/hydraulics/solver.js';
import { churchillFrictionFactor, colebrookFrictionFactor } from '../src/core/friction.js';

function twoNodeNetwork(massFlow) {
  const project = createProject();
  project.settings.fluidTemperature = 293.15;
  const tank = addNode(project, { name: 'Bâche', type: 'reservoir', x: 0, y: 0, level: 1 });
  const middle = addNode(project, { name: 'Intermédiaire', x: 10, y: 0 });
  const terminal = addNode(project, { name: 'Terminal', x: 20, y: 0, massFlow });
  const first = addLink(project, { kind: 'tuyau', from: tank.id, to: middle.id, dn: 50 });
  const second = addLink(project, { kind: 'tuyau', from: middle.id, to: terminal.id, dn: 32 });
  return { project, tank, middle, terminal, first, second };
}

test('un réseau simple respecte la conservation de la masse', () => {
  const { project, first } = twoNodeNetwork(-1);
  const result = solveHydraulics(project);
  assert.equal(result.converged, true);
  const link = result.links.get(first.id);
  assert.ok(Math.abs(link.massFlow - 1) < 1e-4, `débit attendu 1 kg/s, obtenu ${link.massFlow}`);
});

test('la perte de charge suit la loi quadratique', () => {
  const { project, first, second } = twoNodeNetwork(-1);
  const result = solveHydraulics(project);
  for (const id of [first.id, second.id]) {
    const entry = result.links.get(id);
    assert.ok(entry.resistance > 0);
    const expected = entry.resistance * entry.massFlow * entry.massFlow;
    assert.ok(Math.abs(Math.abs(entry.pressureDrop) - expected) / expected < 0.03, 'ΔP cohérent avec R·q²');
  }
});

test('la pression décroît du réservoir vers le terminal', () => {
  const { project, tank, middle, terminal } = twoNodeNetwork(-1);
  const result = solveHydraulics(project);
  const pTank = result.nodes.get(tank.id).pressure;
  const pMiddle = result.nodes.get(middle.id).pressure;
  const pTerminal = result.nodes.get(terminal.id).pressure;
  assert.ok(pTank > pMiddle);
  assert.ok(pMiddle > pTerminal);
});

test('le facteur de frottement est cohérent entre Churchill et Colebrook', () => {
  for (const reynolds of [5000, 5e4, 5e5, 5e6]) {
    const churchill = churchillFrictionFactor(reynolds, 0.0005);
    const colebrook = colebrookFrictionFactor(reynolds, 0.0005);
    assert.ok(Math.abs(churchill - colebrook) / colebrook < 0.15, `Re=${reynolds}: ${churchill} vs ${colebrook}`);
  }
});

test('le calcul de la démonstration converge et équilibre les débits', () => {
  const project = createDemoProject();
  const result = solveHydraulics(project);
  assert.equal(result.converged, true);
  assert.equal(result.pumpMode, 'courbe');
  const pump = [...result.links.values()].find((entry) => entry.kind === 'pompe');
  assert.ok(pump);
  assert.ok(Math.abs(pump.pumpHead - pump.pumpCurveHead) < 0.05, 'point de fonctionnement sur la courbe');
  const reservoirs = [...result.nodes.values()].filter((node) => node.fixedPressure);
  const netBoundary = reservoirs.reduce((sum, node) => sum + (node.boundaryFlow ?? 0), 0);
  assert.ok(Math.abs(netBoundary) < 1e-3, `débit net aux limites ${netBoundary}`);
  const terminals = [...result.links.values()].filter((entry) => entry.kind === 'terminal');
  const totalTerminal = terminals.reduce((sum, entry) => sum + Math.abs(entry.massFlow), 0);
  assert.ok(Math.abs(totalTerminal - Math.abs(pump.massFlow)) / totalTerminal < 0.01, 'somme des terminaux = débit pompe');
});

test('une pompe plus puissante augmente le débit', () => {
  const build = (head) => {
    const project = createDemoProject();
    const pump = project.links.find((link) => link.kind === 'pompe');
    pump.pump.shutoffHead = head;
    return solveHydraulics(project);
  };
  const low = build(1.0);
  const high = build(2.4);
  const flowLow = Math.abs([...low.links.values()].find((entry) => entry.kind === 'pompe').massFlow);
  const flowHigh = Math.abs([...high.links.values()].find((entry) => entry.kind === 'pompe').massFlow);
  assert.ok(flowHigh > flowLow, `débit ${flowHigh} doit dépasser ${flowLow}`);
});

test('le calcul thermique conserve l’énergie entre chaudière et radiateurs', () => {
  const project = createDemoProject();
  const propertyAt = createPropertyFunction(project);
  const hydraulic = solveHydraulics(project, { propertyAt });
  assert.equal(hydraulic.converged, true);
  const thermal = solveThermal(project, hydraulic, { propertyAt });
  assert.equal(thermal.converged, true);
  const boiler = project.links.find((link) => link.kind === 'chaudiere' || link.kind === 'echangeur');
  const radiators = project.links.filter((link) => link.kind === 'terminal');
  const boilerDuty = Math.abs(boiler.exchanger.duty);
  const radiatorDuty = radiators.reduce((sum, link) => sum + Math.abs(link.terminal.duty), 0);
  assert.equal(boilerDuty, radiatorDuty);
  const supply = Math.max(...[...thermal.nodeTemperatures.values()]);
  const returnTemperature = Math.min(...[...thermal.nodeTemperatures.values()]);
  assert.ok(supply > returnTemperature, 'l’aller doit être plus chaud que le retour');
  const delta = supply - returnTemperature;
  const expected = boilerDuty / (Math.abs([...hydraulic.links.values()].find((entry) => entry.kind === 'pompe').massFlow) * 4190);
  assert.ok(Math.abs(delta - expected) / expected < 0.9, `écart de température ${delta.toFixed(1)} K cohérent`);
});

test('une chaudière est une source de chaleur reconnue', () => {
  const project = createDemoProject();
  const boiler = project.links.find((link) => link.kind === 'chaudiere');
  assert.ok(boiler, 'la démonstration contient une chaudière');
  const propertyAt = createPropertyFunction(project);
  const hydraulic = solveHydraulics(project, { propertyAt });
  const thermal = solveThermal(project, hydraulic, { propertyAt });
  assert.ok(Math.abs(thermal.suppliedHeat - 45000) < 1, `chaleur fournie ${thermal.suppliedHeat} W`);
  const upstream = thermal.links.get(boiler.id).upstreamTemperature;
  const downstream = thermal.links.get(boiler.id).outletTemperature;
  assert.ok(downstream > upstream, 'le fluide est réchauffé dans la chaudière');
});

test('un tuyau non isolé perd plus de chaleur qu’un tuyau isolé', () => {
  const build = (insulation) => {
    const project = createDemoProject();
    for (const link of project.links) {
      if (link.kind === 'tuyau') link.insulation = insulation;
    }
    const propertyAt = createPropertyFunction(project);
    const hydraulic = solveHydraulics(project, { propertyAt });
    const thermal = solveThermal(project, hydraulic, { propertyAt });
    return thermal.totalHeatLoss;
  };
  const isolated = build({ enabled: true, thickness: 0.05, conductivity: 0.035 });
  const bare = build({ enabled: false, thickness: 0, conductivity: 0 });
  assert.ok(bare > isolated * 1.5, `non isolé ${bare.toFixed(0)} W > isolé ${isolated.toFixed(0)} W`);
});
