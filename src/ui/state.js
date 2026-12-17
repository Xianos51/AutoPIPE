import { createProject, createDemoProject, cloneProject } from '../model/network.js';
import { runCalculation } from '../engine/index.js';
import { SCHEMA_VERSION } from '../model/network.js';

const MAX_HISTORY = 80;

export function createStore(initialProject = null) {
  const project = initialProject ?? createDemoProject();
  const store = {
    project,
    selection: null,
    hover: null,
    mode: 'select',
    activeTool: null,
    view: { scale: 34, offsetX: 90, offsetY: 110 },
    results: null,
    calculating: false,
    history: [],
    future: [],
    dirty: false,
    unitSystem: project.settings.unitSystem ?? 'SI',
    listeners: new Set(),
    message: null,
    tab: 'diagnostic',
    pdfTrace: null,
  };

  store.subscribe = (listener) => {
    store.listeners.add(listener);
    return () => store.listeners.delete(listener);
  };

  store.emit = () => {
    for (const listener of store.listeners) listener(store);
  };

  store.notify = (mutator) => {
    if (mutator) mutator(store);
    store.emit();
  };

  store.snapshot = () => cloneProject(store.project);

  store.pushHistory = () => {
    store.history.push(store.snapshot());
    if (store.history.length > MAX_HISTORY) store.history.shift();
    store.future.length = 0;
    store.dirty = true;
  };

  store.update = (mutator, options = {}) => {
    if (options.history !== false) store.pushHistory();
    mutator(store.project);
    store.dirty = true;
    if (options.invalidate !== false) store.results = null;
    store.emit();
  };

  store.undo = () => {
    if (store.history.length === 0) return;
    store.inspectorDirty = true;
    store.future.push(store.snapshot());
    store.project = store.history.pop();
    store.results = null;
    store.selection = null;
    store.emit();
  };

  store.redo = () => {
    if (store.future.length === 0) return;
    store.inspectorDirty = true;
    store.history.push(store.snapshot());
    store.project = store.future.pop();
    store.results = null;
    store.selection = null;
    store.emit();
  };

  store.select = (selection) => {
    store.selection = selection;
    store.inspectorDirty = true;
    store.emit();
  };

  store.setMode = (mode, tool = null) => {
    store.mode = mode;
    store.activeTool = tool;
    store.emit();
  };

  store.calculate = () => {
    store.calculating = true;
    store.emit();
    try {
      const results = runCalculation(store.project);
      store.results = results;
      store.dirty = false;
      store.message = {
        type: results.ok ? 'success' : 'error',
        text: results.ok
          ? `Calcul terminé en ${results.durationMs} ms — ${results.diagnostics.status}`
          : `Calcul incomplet : ${results.hydraulic?.error ?? 'voir le diagnostic'}`,
      };
      store.tab = 'diagnostic';
    } catch (error) {
      store.results = null;
      store.message = { type: 'error', text: `Erreur de calcul : ${error.message}` };
    } finally {
      store.calculating = false;
      store.inspectorDirty = true;
      store.emit();
    }
  };

  store.load = (nextProject) => {
    if (!nextProject || !Array.isArray(nextProject.nodes) || !Array.isArray(nextProject.links)) {
      throw new Error('Fichier de projet invalide.');
    }
    if (!Array.isArray(nextProject.annotations)) nextProject.annotations = [];
    if (nextProject.schemaVersion > SCHEMA_VERSION) {
      throw new Error('Ce fichier a été créé par une version plus récente.');
    }
    store.history.push(store.snapshot());
    store.project = nextProject;
    store.inspectorDirty = true;
    store.unitSystem = nextProject.settings?.unitSystem ?? 'SI';
    store.results = null;
    store.selection = null;
    store.dirty = false;
    store.emit();
  };

  store.reset = () => {
    store.inspectorDirty = true;
    store.history.push(store.snapshot());
    store.project = createProject();
    store.results = null;
    store.selection = null;
    store.dirty = false;
    store.emit();
  };

  store.loadDemo = () => {
    store.inspectorDirty = true;
    store.history.push(store.snapshot());
    store.project = createDemoProject();
    store.results = null;
    store.selection = null;
    store.dirty = false;
    store.emit();
  };

  store.setUnitSystem = (system) => {
    store.unitSystem = system;
    store.project.settings.unitSystem = system;
    store.dirty = true;
    store.emit();
  };

  return store;
}
