import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject, addNode, addLink, createDemoProject, findLink, insertOnPipe, placeComponent, COMPONENT_SPAN } from '../src/model/network.js';
import { runCalculation } from '../src/engine/index.js';

function straightLine() {
  const project = createProject();
  const start = addNode(project, { name: 'Départ', x: 0, y: 0 });
  const end = addNode(project, { name: 'Arrivée', x: 10, y: 0 });
  const pipe = addLink(project, {
    kind: 'tuyau',
    from: start.id,
    to: end.id,
    dn: 65,
    schedule: 'Sch80',
    insulation: { enabled: true, thickness: 0.05, conductivity: 0.04 },
    supports: [
      { station: 0.25, type: 'patin' },
      { station: 0.75, type: 'guide' },
    ],
  });
  return { project, start, end, pipe };
}

test('insérer un composant sur un tuyau découpe le tronçon en deux', () => {
  const { project, start, end, pipe } = straightLine();
  const nodeCount = project.nodes.length;
  const result = insertOnPipe(project, pipe.id, 0.5, { kind: 'vanne' });

  assert.ok(result?.component, 'la vanne est créée');
  assert.equal(project.nodes.length, nodeCount + 2, 'deux points de raccordement sont ajoutés');
  assert.equal(project.links.filter((link) => link.kind === 'tuyau').length, 2, 'le tuyau d’origine est coupé en deux');
  assert.equal(findLink(project, pipe.id).from, start.id, 'le premier tronçon conserve son point de départ');
  assert.equal(result.second.to, end.id, 'le second tronçon conserve son point d’arrivée');
  assert.equal(result.component.from, result.node.id);
  assert.equal(result.component.to, result.nodeAfter.id);
  assert.equal(result.second.from, result.nodeAfter.id);
});

test('les tronçons issus d’une découpe héritent des caractéristiques du tuyau', () => {
  const { project, pipe } = straightLine();
  const result = insertOnPipe(project, pipe.id, 0.4, { kind: 'pompe' });

  for (const piece of [result.pipe, result.second]) {
    assert.equal(piece.dn, 65);
    assert.equal(piece.schedule, 'Sch80');
    assert.equal(piece.insulation.thickness, 0.05);
  }
  assert.deepEqual(result.pipe.supports.map((support) => support.type), ['patin']);
  assert.deepEqual(result.second.supports.map((support) => support.type), ['guide']);
});

test('insérer un point sur un tuyau ne crée qu’un seul nœud de découpe', () => {
  const { project, pipe } = straightLine();
  const nodeCount = project.nodes.length;
  const result = insertOnPipe(project, pipe.id, 0.5, { kind: 'jonction' });

  assert.equal(result.component, null, 'aucun composant n’est créé');
  assert.equal(project.nodes.length, nodeCount + 1);
  assert.equal(result.pipe.to, result.node.id);
  assert.equal(result.second.from, result.node.id);
  assert.equal(project.links.filter((link) => link.kind === 'tuyau').length, 2);
});

test('un réseau avec élément inséré reste calculable', () => {
  const project = createDemoProject();
  const pipe = project.links.find((link) => link.kind === 'tuyau');
  const reference = runCalculation(project);
  assert.ok(reference.ok);

  insertOnPipe(project, pipe.id, 0.5, { kind: 'vanne', linkDefaults: { valve: { kv: 40, opening: 100, characteristic: 'lineaire' } } });
  const withValve = runCalculation(project);
  assert.ok(withValve.ok, 'le calcul converge après insertion');
  assert.ok(withValve.hydraulic.links.get(pipe.id).massFlow > 0, 'le premier tronçon reste parcouru par le débit');
});

test('un élément se pose librement, indépendamment d’un tuyau', () => {
  const project = createProject();
  const placed = placeComponent(project, { x: 4, y: 2 }, 'chaudiere');

  assert.equal(placed.component.kind, 'chaudiere');
  assert.equal(project.links.filter((link) => link.kind === 'tuyau').length, 0, 'aucun tuyau n’est créé');
  assert.equal(project.nodes.length, 2, 'l’élément a deux ports');
  const first = project.nodes.find((node) => node.id === placed.node.id);
  const second = project.nodes.find((node) => node.id === placed.nodeAfter.id);
  assert.ok(Math.abs(Math.hypot(second.x - first.x, second.y - first.y) - COMPONENT_SPAN) < 1e-9);
  assert.ok(Math.abs((first.y + second.y) / 2 - 2) < 1e-9, 'l’élément est centré sur le point cliqué');
});

test('un élément posé librement devient calculable une fois raccordé', () => {
  const project = createProject();
  const tank = addNode(project, { type: 'reservoir', level: 6, x: 0, y: 0 });
  const drain = addNode(project, { type: 'terminal', massFlow: 1, x: 8, y: 0 });
  const placed = placeComponent(project, { x: 4, y: 0 }, 'vanne', {
    linkDefaults: { valve: { kv: 40, opening: 100, characteristic: 'lineaire' } },
  });
  addLink(project, { kind: 'tuyau', from: tank.id, to: placed.node.id, dn: 50 });
  addLink(project, { kind: 'tuyau', from: placed.nodeAfter.id, to: drain.id, dn: 50 });

  const result = runCalculation(project);
  assert.ok(result.ok, 'le calcul converge');
  const valve = result.hydraulic.links.get(placed.component.id);
  assert.ok(Math.abs(Math.abs(valve.massFlow) - 1) < 1e-3, 'le débit traverse l’élément inséré');
});
