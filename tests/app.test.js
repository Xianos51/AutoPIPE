import test from 'node:test';
import assert from 'node:assert/strict';

const noop = () => {};

function makeContext2d() {
  const target = { measureText: () => ({ width: 42 }) };
  return new Proxy(target, {
    get: (object, property) => (property in object ? object[property] : noop),
    set: (object, property, value) => {
      object[property] = value;
      return true;
    },
  });
}

function makeElement(tag = 'div') {
  const listeners = {};
  return {
    tagName: tag.toUpperCase(),
    innerHTML: '',
    textContent: '',
    value: '',
    className: '',
    dataset: {},
    style: {},
    width: 1400,
    height: 900,
    tabIndex: 0,
    hidden: false,
    files: [],
    classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    listeners,
    addEventListener: (name, fn) => {
      (listeners[name] = listeners[name] ?? []).push(fn);
    },
    removeEventListener: noop,
    appendChild: noop,
    remove: noop,
    focus: noop,
    click: noop,
    setPointerCapture: noop,
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
    matches: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1400, height: 900 }),
    getContext: () => makeContext2d(),
    fire: (name, event) => {
      for (const fn of listeners[name] ?? []) fn(event);
    },
  };
}

const registry = new Map();
globalThis.document = {
  getElementById: (id) => {
    if (!registry.has(id)) registry.set(id, makeElement());
    return registry.get(id);
  },
  createElement: (tag) => makeElement(tag),
  querySelectorAll: () => [],
  addEventListener: noop,
  body: makeElement('body'),
};
globalThis.window = { devicePixelRatio: 1, open: () => null, prompt: () => null };
globalThis.ResizeObserver = class {
  observe() {}
  disconnect() {}
};

const { store, actions, elements } = await import('../src/ui/app.js');
const { renderHelp } = await import('../src/ui/panels.js');

const fireInspector = (type, target) =>
  elements.inspector.fire(type, { type, target: { matches: () => true, ...target } });

const editLink = (link, path, value, tag = 'INPUT', inputType = 'text') => {
  store.select({ type: 'link', id: link.id });
  fireInspector('change', { dataset: { path }, value, tagName: tag, type: inputType });
};

test("l'édition d'un lien modifie le lien, pas la racine du projet", () => {
  store.loadDemo();
  const link = store.project.links.find((entry) => entry.kind === 'pompe');
  editLink(link, 'name', 'Pompe renommée');
  assert.equal(link.name, 'Pompe renommée');
  assert.equal(store.project.name, undefined, 'la racine du projet ne doit pas être polluée');

  editLink(link, 'pump.shutoffHead', '99', 'INPUT', 'number');
  assert.equal(link.pump.shutoffHead, 99);
  assert.equal(store.project.pump, undefined);
});

test("l'édition d'un nœud modifie le nœud", () => {
  store.loadDemo();
  const node = store.project.nodes[0];
  store.select({ type: 'node', id: node.id });
  fireInspector('change', { dataset: { path: 'name' }, value: 'Nœud renommé', tagName: 'INPUT', type: 'text' });
  assert.equal(node.name, 'Nœud renommé');
  assert.equal(store.project.name, undefined);
});

test('les paramètres projet restent éditables sans sélection', () => {
  store.loadDemo();
  store.select(null);
  fireInspector('change', { dataset: { path: 'meta.client' }, value: 'Client Test', tagName: 'INPUT', type: 'text' });
  assert.equal(store.project.meta.client, 'Client Test');
});

test('un DN choisi dans la liste est transmis comme nombre au lien', () => {
  store.loadDemo();
  const link = store.project.links.find((entry) => entry.kind === 'tuyau');
  editLink(link, 'dn', '65', 'SELECT', 'select-one');
  assert.equal(link.dn, 65);
});

test('le type de générateur applique son rendement et la synthèse calcule la puissance absorbée', () => {
  store.loadDemo();
  const boiler = store.project.links.find((entry) => entry.kind === 'chaudiere');
  editLink(boiler, 'exchanger.variant', 'pac', 'SELECT', 'select-one');
  assert.equal(boiler.exchanger.variant, 'pac');
  assert.equal(boiler.exchanger.efficiency, 3.2, 'COP de la PAC appliqué');

  store.calculate();
  const generator = store.results.summary.generators.find((entry) => entry.id === boiler.id);
  assert.ok(generator, 'le générateur apparaît dans la synthèse');
  assert.equal(generator.variant, 'Pompe à chaleur');
  assert.ok(Math.abs(generator.energyPower - 45000 / 3.2) < 1e-6, 'puissance absorbée = utile / COP');
});

test("le type d'émetteur applique des valeurs types modifiables", () => {
  store.loadDemo();
  const terminal = store.project.links.find((entry) => entry.kind === 'terminal');
  editLink(terminal, 'terminal.variant', 'plancher-chauffant', 'SELECT', 'select-one');
  assert.equal(terminal.terminal.variant, 'plancher-chauffant');
  assert.equal(terminal.terminal.designFlow, 1.5);
  assert.equal(terminal.terminal.designDrop, 8000);
  assert.equal(terminal.terminal.duty, -3000);
});

test("poser une pompe librement crée un équipement à deux ports raccordables", () => {
  store.loadDemo();
  const before = store.project.links.length;
  const placed = actions.placeComponent(30, 30, 'pompe');
  assert.ok(placed, 'la pompe est posée');
  assert.equal(placed.component.kind, 'pompe');
  assert.equal(store.project.links.length, before + 1);
  const portA = store.project.nodes.find((entry) => entry.id === placed.node.id);
  const portB = store.project.nodes.find((entry) => entry.id === placed.nodeAfter.id);
  assert.ok(portA && portB, 'les deux ports existent');

  const linked = actions.addLink(portA.id, portB.id, 'tuyau');
  assert.ok(linked, 'un tuyau peut raccorder les ports');
});

test("insérer une vanne sur un tuyau de la démo conserve un calcul convergent", () => {
  store.loadDemo();
  const pipe = store.project.links.find((entry) => entry.kind === 'tuyau');
  const result = actions.insertOnLink(pipe.id, 0.5, 'vanne');
  assert.ok(result?.component, 'la vanne est insérée');
  assert.equal(result.component.kind, 'vanne');
  store.calculate();
  assert.equal(store.results.ok, true, 'le calcul converge après insertion');
});

test("l'onglet Aide documente la pose, les symboles et les règles de calcul", () => {
  const html = renderHelp(store);
  assert.ok(html.includes('Construire le schéma'));
  assert.ok(html.includes('Poser un équipement'));
  assert.ok(html.includes('Symboles'));
  assert.ok(html.includes('Règles de calcul'));
  assert.ok(html.includes('Darcy-Weisbach'));
  assert.ok(html.includes('COP'));
  assert.ok(html.includes('B31.3'));
});
