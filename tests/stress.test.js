import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject, addNode, addLink, createDemoProject } from '../src/model/network.js';
import { solveFrame, pipeLinearWeight, beamStiffnessLocal } from '../src/stress/frame.js';
import { solveB313, requiredThickness, bendSif } from '../src/stress/b313.js';
import { linkDimensions } from '../src/hydraulics/elements.js';
import { runCalculation } from '../src/engine/index.js';

function cantilever(lengthMeters, dn = 100) {
  const project = createProject();
  project.settings.autoSupportSpacing = false;
  project.settings.designTemperature = 293.15;
  project.settings.installationTemperature = 293.15;
  const a = addNode(project, { name: 'A', x: 0, y: 0, z: 0 });
  const b = addNode(project, { name: 'B', x: lengthMeters, y: 0, z: 0 });
  const link = addLink(project, { kind: 'tuyau', from: a.id, to: b.id, dn });
  link.supports = [{ station: 0, type: 'ancre' }];
  return { project, link, a, b };
}

test('porte-à-faux : moment et flèche conformes à la théorie des poutres', () => {
  const { project, link } = cantilever(4);
  const frame = solveFrame(project, { fluidDensity: 1000 });
  assert.equal(frame.error, undefined);
  const dimensions = linkDimensions(link);
  const weight = pipeLinearWeight({ ...link, fluidDensity: 1000 }, 7850) * 9.81;
  const expectedMoment = (weight * 16) / 2;
  const inertia = (Math.PI / 64) * (Math.pow(dimensions.outer, 4) - Math.pow(dimensions.inner, 4));
  const expectedDeflection = (weight * Math.pow(4, 4)) / (8 * 203e9 * inertia);
  const moment = Math.max(...frame.elementResults.map((entry) => entry.cases.weight.maxMoment));
  const deflection = Math.max(...frame.nodeResults.map((entry) => entry.magnitude.weight));
  assert.ok(Math.abs(moment - expectedMoment) / expectedMoment < 0.02, `moment ${moment} vs ${expectedMoment}`);
  assert.ok(Math.abs(deflection - expectedDeflection) / expectedDeflection < 0.02, `flèche ${deflection} vs ${expectedDeflection}`);
});

test('dilatation thermique libre : α·L·ΔT', () => {
  const { project, link } = cantilever(10);
  project.settings.designTemperature = 393.15;
  project.settings.installationTemperature = 293.15;
  const frame = solveFrame(project, { fluidDensity: 1000 });
  const expected = 12.0e-6 * 10 * 100;
  const displacement = Math.max(...frame.nodeResults.map((entry) => entry.magnitude.thermal));
  assert.ok(Math.abs(displacement - expected) / expected < 0.02, `déplacement ${displacement} vs ${expected}`);
  assert.ok(link);
});

test('tuyau bi-encré : effort axial de dilatation E·A·α·ΔT', () => {
  const project = createProject();
  project.settings.autoSupportSpacing = false;
  project.settings.designTemperature = 393.15;
  project.settings.installationTemperature = 293.15;
  const a = addNode(project, { name: 'A', x: 0, y: 0, z: 0 });
  const b = addNode(project, { name: 'B', x: 6, y: 0, z: 0 });
  const link = addLink(project, { kind: 'tuyau', from: a.id, to: b.id, dn: 80 });
  link.supports = [
    { station: 0, type: 'ancre' },
    { station: 1, type: 'ancre' },
  ];
  const frame = solveFrame(project, { fluidDensity: 1000 });
  const dimensions = linkDimensions(link);
  const area = (Math.PI / 4) * (Math.pow(dimensions.outer, 2) - Math.pow(dimensions.inner, 2));
  const expected = 203e9 * area * 12.0e-6 * 100;
  const axial = Math.max(...frame.elementResults.map((entry) => Math.abs(entry.cases.thermal.axial)));
  assert.ok(Math.abs(axial - expected) / expected < 0.05, `effort ${axial.toFixed(0)} vs ${expected.toFixed(0)}`);
});

test('épaisseur minimale selon B31.3 §304.1.2', () => {
  const project = createProject();
  project.settings.designPressure = 10e5;
  const a = addNode(project, { name: 'A', x: 0, y: 0, z: 0 });
  const b = addNode(project, { name: 'B', x: 2, y: 0, z: 0 });
  const link = addLink(project, { kind: 'tuyau', from: a.id, to: b.id, dn: 100, materialId: 'A106-B' });
  const thickness = requiredThickness(project, link);
  const dimensions = linkDimensions(link);
  const pressure = 10e5;
  const allowable = thickness.allowable;
  const y = 0.4;
  const corrosion = 1.0e-3;
  const expected = (pressure * dimensions.outer) / (2 * (allowable * 1.0 + pressure * y)) + corrosion;
  assert.ok(Math.abs(thickness.thickness - expected) / expected < 1e-6);
  const available = dimensions.wall * 0.875 - corrosion;
  assert.ok(Math.abs(thickness.available - available) < 1e-9);
});

test('facteur d’intensification de contrainte de coude', () => {
  const sif = bendSif(0.00391, 0.0603, 1.5);
  assert.ok(sif.i > 1 && sif.i < 2.5, `i=${sif.i}`);
  assert.ok(sif.h > 0);
});

test('la démonstration produit des vérifications cohérentes', () => {
  const project = createDemoProject();
  const calculation = runCalculation(project);
  assert.equal(calculation.ok, true);
  assert.ok(calculation.stress.pipes.length > 0);
  for (const pipe of calculation.stress.pipes) {
    for (const check of pipe.checks) {
      assert.ok(Number.isFinite(check.value) || check.status === 'inconnu', `${check.code} valeur finie`);
      if (check.code === 'DUREE') assert.ok(check.value < 2e8, `contrainte durable plausible : ${check.value}`);
    }
  }
  assert.ok(['conforme', 'réserves', 'non-conforme'].includes(calculation.diagnostics.status));
  assert.ok(
    calculation.diagnostics.items.some((item) => item.code === 'B313_DUREE' || item.code === 'B313_CONFORME'),
    'les vérifications B31.3 remontent dans le diagnostic',
  );
});

test('une chaudière sans puissance de chauffe est signalée', () => {
  const project = createDemoProject();
  const boiler = project.links.find((link) => link.kind === 'chaudiere');
  boiler.exchanger.duty = 0;
  const calculation = runCalculation(project);
  assert.ok(
    calculation.diagnostics.items.some((item) => item.code === 'CHAUDIERE_PUISSANCE'),
    'le diagnostic signale la puissance de chauffe invalide',
  );
});

test('une pression excessive met le tuyau en non-conformité', () => {
  const project = createDemoProject();
  project.settings.designPressure = 100e5;
  for (const link of project.links) {
    if (link.kind === 'tuyau') link.designPressure = 100e5;
  }
  const calculation = runCalculation(project);
  const failing = calculation.stress.pipes.filter((pipe) => pipe.status === 'fail');
  assert.ok(failing.length > 0, 'au moins un tuyau non conforme à 100 bar');
});
