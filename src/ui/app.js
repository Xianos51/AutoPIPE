import { createStore } from './state.js';
import { createCanvasView } from './canvas.js';
import { createInspector } from './inspector.js';
import { renderDiagnostics, renderResults, renderCalculationNote, renderStatusBadge, renderEmptyCanvasHint, renderHelp } from './panels.js';
import { addNode, addLink, removeNode, removeLink, findLink, findNode, insertOnPipe, placeComponent, LINK_KINDS, supportSpacingDefault, BOILER_VARIANTS, EMITTER_VARIANTS } from '../model/network.js';
import { exportProjectFile, readProjectFile, exportCsv } from '../io/project.js';
import { openReport } from '../io/report.js';
import { importPdfFile } from '../pdf/import.js';

const LINK_TOOLS = [
  { id: 'tuyau', label: 'Tuyau', icon: '━', kind: 'tuyau' },
  { id: 'pompe', label: 'Pompe', icon: 'Ⓟ', kind: 'pompe' },
  { id: 'chaudiere', label: 'Chaudière', icon: '♨', kind: 'chaudiere' },
  { id: 'batterie', label: 'Batterie froide', icon: '❄', kind: 'echangeur', defaults: { exchanger: { duty: -18000, designFlow: 2, designDrop: 12000 } } },
  { id: 'echangeur', label: 'Échangeur', icon: '≋', kind: 'echangeur' },
  { id: 'terminal', label: 'Émetteur', icon: '▤', kind: 'terminal' },
  { id: 'vanne', label: 'Vanne', icon: '⧖', kind: 'vanne' },
  { id: 'clapet', label: 'Clapet', icon: '▷', kind: 'clapet' },
  { id: 'filtre', label: 'Filtre', icon: '◇', kind: 'filtre' },
  { id: 'reduction', label: 'Réduction', icon: '◁', kind: 'reduction' },
  { id: 'compensateur', label: 'Compensateur', icon: '〰', kind: 'compensateur' },
  { id: 'instrument', label: 'Instrument', icon: 'Ⓘ', kind: 'instrument' },
];

const ANNOTATION_TOOLS = [{ id: 'texte', label: 'Texte', icon: 'T' }];

const NODE_TOOLS = [
  { id: 'jonction', label: 'Point', icon: '•' },
  { id: 'reservoir', label: 'Bâche', icon: '▭' },
  { id: 'source', label: 'Source', icon: '◎' },
  { id: 'rejet', label: 'Rejet', icon: '↦' },
];

const MAX_CONVERTED_SEGMENTS = 600;

const store = createStore();
const elements = {
  palette: document.getElementById('palette'),
  inspector: document.getElementById('inspector'),
  tabPanel: document.getElementById('tab-panel'),
  statusBadge: document.getElementById('status-badge'),
  projectName: document.getElementById('project-name'),
  modeLabel: document.getElementById('mode-label'),
  canvasWrapper: document.getElementById('canvas-wrapper'),
  canvasHint: document.getElementById('canvas-hint'),
  toast: document.getElementById('toast'),
  colorMode: document.getElementById('color-mode'),
  unitSelect: document.getElementById('unit-select'),
  fileInputProject: document.getElementById('file-input-project'),
  fileInputPdf: document.getElementById('file-input-pdf'),
  pdfDialog: document.getElementById('pdf-dialog'),
  calculateButton: document.getElementById('calculate-button'),
};

let dragSnapshot = null;

const actions = {
  addNode: (x, y, type = null) => {
    store.inspectorDirty = true;
    store.pushHistory();
    const node = addNode(store.project, {
      x,
      y,
      type: type ?? 'jonction',
      name: autoName(type ?? 'jonction'),
    });
    store.results = null;
    store.dirty = true;
    store.emit();
    return node;
  },
  addLink: (fromId, toId, kind, toolId = null) => {
    store.inspectorDirty = true;
    store.pushHistory();
    const defaults = toolDefaults(toolId) ?? defaultsForKind(kind);
    const link = addLink(store.project, { kind, from: fromId, to: toId, ...defaults });
    link.name = `${labelForKind(kind)} ${link.id}`;
    store.selection = { type: 'link', id: link.id };
    store.results = null;
    store.dirty = true;
    store.emit();
    return link;
  },
  placeComponent: (x, y, toolId) => {
    const tool = toolById(toolId);
    if (!tool || tool.kind === 'tuyau' || tool.kind === 'node') return null;
    store.inspectorDirty = true;
    store.pushHistory();
    const result = placeComponent(store.project, { x, y }, tool.kind, {
      linkDefaults: toolDefaults(toolId) ?? defaultsForKind(tool.kind),
    });
    if (!result) {
      store.history.pop();
      return null;
    }
    result.component.name = `${tool.label} ${result.component.id}`;
    store.selection = { type: 'link', id: result.component.id };
    store.results = null;
    store.dirty = true;
    store.emit();
    toast(`${tool.label} posé : raccordez ses deux ports (petits cercles) avec l’outil Tuyau, ou glisser un port pour l’orienter.`);
    return result;
  },
  insertOnLink: (linkId, ratio, toolId = null) => {
    if (!findLink(store.project, linkId)) return null;
    const tool = toolById(toolId);
    const kind = tool && tool.kind !== 'tuyau' ? tool.kind : 'jonction';
    store.inspectorDirty = true;
    store.pushHistory();
    const result = insertOnPipe(store.project, linkId, ratio, {
      kind,
      linkDefaults: kind === 'jonction' ? undefined : toolDefaults(toolId) ?? defaultsForKind(kind),
    });
    if (!result) {
      store.history.pop();
      return null;
    }
    if (result.component) {
      const label = toolById(toolId)?.label ?? labelForKind(result.component.kind);
      result.component.name = `${label} ${result.component.id}`;
      store.selection = { type: 'link', id: result.component.id };
      toast(`${label} inséré sur le tronçon : le tuyau a été coupé en deux.`);
    } else if (result.node) {
      store.selection = { type: 'node', id: result.node.id };
    }
    store.results = null;
    store.dirty = true;
    store.emit();
    return result;
  },
  placeAnnotation: (x, y) => {
    const text = window.prompt('Texte à afficher (DN, température, repère…)');
    if (!text || !text.trim()) return;
    store.pushHistory();
    if (!Array.isArray(store.project.annotations)) store.project.annotations = [];
    store.project.annotations.push({
      id: `A${store.project.annotations.length + 1}`,
      x,
      y,
      text: text.trim().slice(0, 60),
    });
    store.results = null;
    store.dirty = true;
    store.emit();
  },
  beginNodeMove: () => {
    dragSnapshot = store.snapshot();
  },
  commitNodeMove: () => {
    if (dragSnapshot) {
      store.history.push(dragSnapshot);
      store.future.length = 0;
      dragSnapshot = null;
      store.dirty = true;
      store.results = null;
    }
  },
  deleteSelection: () => {
    const selection = store.selection;
    if (!selection) return;
    store.inspectorDirty = true;
    store.pushHistory();
    if (selection.type === 'node') removeNode(store.project, selection.id);
    else removeLink(store.project, selection.id);
    store.selection = null;
    store.results = null;
    store.emit();
  },
  addSupport: (linkId, point, type) => {
    const link = findLink(store.project, linkId);
    if (!link) return;
    const from = findNode(store.project, link.from);
    const to = findNode(store.project, link.to);
    if (!from || !to) return;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const lengthSquared = dx * dx + dy * dy || 1;
    let station = ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared;
    station = Math.max(0.03, Math.min(0.97, station));
    store.pushHistory();
    link.supports = [...(link.supports ?? []), { station: Number(station.toFixed(3)), type }];
    store.results = null;
    store.dirty = true;
    store.emit();
    toast(`Support « ${type} » ajouté à ${station.toFixed(2)} de ${link.name}`);
  },
  setPath: (path, value) => {
    store.pushHistory();
    const selection = store.selection;
    let target = store.project;
    if (selection?.type === 'node') target = findNode(store.project, selection.id) ?? store.project;
    else if (selection?.type === 'link') target = findLink(store.project, selection.id) ?? store.project;
    applyPath(target, path, value);
    if (path === 'type') store.inspectorDirty = true;
    store.results = null;
    store.dirty = true;
    store.emit();
  },
  inspectorAction: (name, id, value) => {
    switch (name) {
      case 'deleteSelection':
        actions.deleteSelection();
        break;
      case 'addFitting': {
        const link = currentLink();
        if (!link) return;
        store.pushHistory();
        link.fittings = [...(link.fittings ?? []), { id: 'coude-90-long', count: 1 }];
        store.results = null;
        store.emit();
        break;
      }
      case 'removeFitting': {
        const link = currentLink();
        if (!link) return;
        store.pushHistory();
        link.fittings = (link.fittings ?? []).filter((_, index) => index !== Number(value));
        store.results = null;
        store.emit();
        break;
      }
      case 'addSupportAuto': {
        const link = currentLink();
        if (!link) return;
        store.pushHistory();
        const from = findNode(store.project, link.from);
        const to = findNode(store.project, link.to);
        const length = Math.hypot(to.x - from.x, to.y - from.y, (to.z ?? 0) - (from.z ?? 0));
        const spacing = supportSpacingDefault(link.dn);
        const count = Math.max(1, Math.floor(length / spacing));
        link.supports = Array.from({ length: count }, (_, index) => ({
          station: Number(((index + 1) / (count + 1)).toFixed(3)),
          type: 'patin',
        }));
        store.results = null;
        store.emit();
        toast(`${count} support(s) répartis sur ${link.name}`);
        break;
      }
      case 'clearSupports': {
        const link = currentLink();
        if (!link) return;
        store.pushHistory();
        link.supports = [];
        store.results = null;
        store.emit();
        break;
      }
      case 'selectFittingCharacteristic':
        break;
      default:
        break;
    }
  },
};

function currentLink() {
  if (store.selection?.type !== 'link') return null;
  return findLink(store.project, store.selection.id);
}

function autoName(type) {
  const base = { jonction: 'Point', reservoir: 'Bâche', source: 'Source', rejet: 'Rejet' }[type] ?? 'Point';
  const existing = store.project.nodes.filter((node) => node.name.startsWith(base)).length;
  return `${base} ${existing + 1}`;
}

function labelForKind(kind) {
  return LINK_KINDS.find((entry) => entry.value === kind)?.label ?? kind;
}

function toolDefaults(toolId) {
  const tool = [...LINK_TOOLS, ...NODE_TOOLS].find((entry) => entry.id === toolId);
  return tool?.defaults ?? null;
}

function toolById(toolId) {
  return [...LINK_TOOLS, ...NODE_TOOLS].find((entry) => entry.id === toolId) ?? null;
}

function modeForTool(tool) {
  if (!tool) return 'select';
  if (tool.kind === 'node') return 'node';
  if (tool.kind === 'annotation') return 'annotation';
  return tool.kind === 'tuyau' ? 'pipe' : tool.kind;
}

function defaultsForKind(kind) {
  switch (kind) {
    case 'tuyau':
      return { dn: 50, schedule: store.project.settings.defaultSchedule, series: store.project.settings.defaultSeries };
    case 'pompe':
      return { pump: { shutoffHead: 12, maxFlow: 8, efficiency: 0.55, npshRequired: 2, speedRatio: 1 } };
    case 'vanne':
      return { valve: { kv: 40, opening: 100, characteristic: 'lineaire' } };
    case 'clapet':
      return { valve: { kv: 60, opening: 100, characteristic: 'lineaire' } };
    case 'chaudiere':
      return { exchanger: { duty: 24000, designFlow: 2, designDrop: 8000, variant: 'gaz' } };
    case 'echangeur':
      return { exchanger: { duty: 20000, designFlow: 2, designDrop: 15000 } };
    case 'terminal':
      return { terminal: { designFlow: 0.6, designDrop: 3000, duty: -5000, balancingKv: null, variant: 'radiateur' } };
    default:
      return { loss: { k: 2.5 } };
  }
}

function applyPath(project, path, value) {
  const special = handleSpecialPath(project, path, value);
  if (special) return;
  const segments = path.split('.');
  let target = project;
  for (let i = 0; i < segments.length - 1; i += 1) {
    const key = segments[i];
    if (target[key] === null || target[key] === undefined || typeof target[key] !== 'object') target[key] = {};
    target = target[key];
  }
  target[segments[segments.length - 1]] = value;
}

function handleSpecialPath(target, path, value) {
  if (path === 'settings.fluid') {
    target.settings.fluid = { ...target.settings.fluid, id: value };
    return true;
  }
  if (path === '__supportMode') {
    store.setMode('support', value);
    return true;
  }
  if (path === 'exchanger.variant') {
    const variant = BOILER_VARIANTS.find((entry) => entry.value === value);
    if (variant && target.exchanger) {
      target.exchanger.variant = variant.value;
      target.exchanger.efficiency = variant.efficiency;
      store.inspectorDirty = true;
    }
    return true;
  }
  if (path === 'terminal.variant') {
    const variant = EMITTER_VARIANTS.find((entry) => entry.value === value);
    if (variant && target.terminal) {
      target.terminal.variant = variant.value;
      target.terminal.designFlow = variant.designFlow;
      target.terminal.designDrop = variant.designDrop;
      target.terminal.duty = variant.duty;
      store.inspectorDirty = true;
    }
    return true;
  }
  return false;
}

const inspector = createInspector(elements.inspector, store, actions);
const canvasView = createCanvasView(elements.canvasWrapper, store, actions);

function renderPalette() {
  const linkButtons = LINK_TOOLS.map(
    (tool) => `<button class="palette-button ${activeToolMatch(tool) ? 'active' : ''}" data-tool="${tool.id}" data-tool-kind="link">
      <span class="palette-icon">${tool.icon}</span><span>${tool.label}</span>
    </button>`,
  );
  const annotationButtons = ANNOTATION_TOOLS.map(
    (tool) => `<button class="palette-button ${activeToolMatch({ ...tool, kind: 'annotation' }) ? 'active' : ''}" data-tool="${tool.id}" data-tool-kind="annotation">
      <span class="palette-icon">${tool.icon}</span><span>${tool.label}</span>
    </button>`,
  );
  const nodeButtons = NODE_TOOLS.map(
    (tool) => `<button class="palette-button ${activeToolMatch({ ...tool, kind: 'node' }) ? 'active' : ''}" data-tool="${tool.id}" data-tool-kind="node">
      <span class="palette-icon">${tool.icon}</span><span>${tool.label}</span>
    </button>`,
  );
  elements.palette.innerHTML = `
    <button class="palette-button ${store.mode === 'select' ? 'active' : ''}" data-tool="select" data-tool-kind="select" style="grid-column: span 3">
      <span class="palette-icon">⬚</span><span>Sélection / déplacement</span>
    </button>
    ${linkButtons.join('')}
    ${nodeButtons.join('')}
    ${annotationButtons.join('')}
  `;
}

function activeToolMatch(tool) {
  if (!tool) return false;
  if (tool.kind === 'node') return store.mode === 'node' && store.activeTool === tool.id;
  if (tool.kind === 'annotation') return store.mode === 'annotation' && store.activeTool === tool.id;
  return store.activeTool === tool.id && store.mode === modeForTool(tool);
}

elements.palette.addEventListener('click', (event) => {
  const button = event.target.closest('[data-tool]');
  if (!button) return;
  const { tool, toolKind } = button.dataset;
  if (tool === 'select') {
    store.setMode('select');
  } else if (toolKind === 'node') {
    store.setMode('node', tool);
  } else if (toolKind === 'annotation') {
    store.setMode('annotation', tool);
  } else {
    store.setMode(modeForTool(toolById(tool)), tool);
  }
  renderPalette();
  elements.modeLabel.textContent = modeLabel();
});

function modeLabel() {
  if (store.mode === 'select') return 'Sélection';
  if (store.mode === 'node') return `Placer : ${NODE_TOOLS.find((entry) => entry.id === store.activeTool)?.label ?? 'point'}`;
  if (store.mode === 'annotation') return 'Texte : cliquez sur le plan pour poser une légende';
  if (store.mode === 'support') return `Support : ${store.activeTool ?? 'patin'}`;
  if (store.mode === 'pipe') return 'Tracer un tuyau';
  const tool = toolById(store.activeTool);
  return `Poser : ${tool?.label ?? labelForKind(store.mode)} — cliquez sur le plan ou sur un tronçon`;
}

function renderTabs() {
  const tabs = document.querySelectorAll('.tab');
  for (const tab of tabs) tab.classList.toggle('active', tab.dataset.tab === store.tab);
  if (store.tab === 'diagnostic') elements.tabPanel.innerHTML = renderDiagnostics(store);
  else if (store.tab === 'results') elements.tabPanel.innerHTML = renderResults(store);
  else if (store.tab === 'help') elements.tabPanel.innerHTML = renderHelp(store);
  else elements.tabPanel.innerHTML = renderCalculationNote(store);
}

document.getElementById('tabs').addEventListener('click', (event) => {
  const tab = event.target.closest('.tab');
  if (!tab) return;
  store.tab = tab.dataset.tab;
  lastTab = null;
  renderTabs();
  lastTab = store.tab;
});

elements.tabPanel.addEventListener('click', (event) => {
  const action = event.target.closest('[data-action]');
  if (action) {
    handleGlobalAction(action.dataset.action);
    return;
  }
  const selectable = event.target.closest('[data-select]');
  if (selectable) {
    const [type, id] = selectable.dataset.select.split(':');
    store.select({ type, id });
  }
});

document.addEventListener('click', (event) => {
  const action = event.target.closest('[data-action]');
  if (!action) return;
  if (elements.tabPanel.contains(action)) return;
  event.preventDefault();
  handleGlobalAction(action.dataset.action);
});

function handleGlobalAction(name) {
  switch (name) {
    case 'calculate':
      store.calculate();
      break;
    case 'undo':
      store.undo();
      break;
    case 'redo':
      store.redo();
      break;
    case 'openReport':
      if (!store.results) {
        toast('Lancez un calcul avant de générer le rapport.', 'error');
        return;
      }
      openReport(store);
      break;
    case 'exportCsv':
      if (!store.results) {
        toast('Lancez un calcul avant d’exporter.', 'error');
        return;
      }
      exportCsv(store);
      break;
    case 'exportProject':
      exportProjectFile(store.project);
      toast('Projet enregistré.');
      break;
    case 'importProject':
      elements.fileInputProject.click();
      break;
    case 'importPdf':
      elements.fileInputPdf.click();
      break;
    case 'loadDemo':
      store.loadDemo();
      canvasView.fitToProject();
      toast('Démonstration chargée.');
      break;
    case 'reset':
      store.reset();
      toast('Nouveau projet.');
      break;
    case 'clearAll':
      store.update((project) => {
        project.nodes = [];
        project.links = [];
      });
      store.selection = null;
      break;
    case 'deleteSelection':
      actions.deleteSelection();
      break;
    case 'zoomIn':
      canvasView.zoom(1.2);
      break;
    case 'zoomOut':
      canvasView.zoom(1 / 1.2);
      break;
    case 'fit':
      canvasView.fitToProject();
      break;
    default:
      break;
  }
}

elements.projectName.addEventListener('input', () => {
  store.project.meta.name = elements.projectName.value;
  store.dirty = true;
});

elements.colorMode.addEventListener('change', () => {
  store.colorMode = elements.colorMode.value;
  store.emit();
});

elements.unitSelect.addEventListener('change', () => {
  store.setUnitSystem(elements.unitSelect.value);
  inspector.render();
});

document.getElementById('toggle-labels').addEventListener('change', (event) => {
  store.showLabels = event.target.checked;
  store.emit();
});

document.getElementById('toggle-values').addEventListener('change', (event) => {
  store.showValues = event.target.checked;
  store.emit();
});

elements.fileInputProject.addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const project = await readProjectFile(file);
    store.load(project);
    canvasView.fitToProject();
    toast('Projet chargé.');
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    event.target.value = '';
  }
});

elements.fileInputPdf.addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  document.body.classList.add('busy');
  try {
    toast(`Import de ${file.name} (${(file.size / 1024).toFixed(0)} Ko)…`);
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 16)));
    const result = await importPdfFile(file, store, {
      onProgress: (stage) => toast(stage),
    });
    canvasView.invalidateUnderlay();
    if (!canvasView.fitToTrace()) canvasView.fitToProject();
    toast(`Fond de plan prêt : ${result.summary.paths} tracé(s), ${result.summary.segments} segment(s).`);
    openPdfDialog(result);
  } catch (error) {
    toast(`PDF illisible : ${error.message}`, 'error');
  } finally {
    document.body.classList.remove('busy');
    event.target.value = '';
  }
});

function openPdfDialog(result) {
  const { summary, segments, labels } = result;
  elements.pdfDialog.hidden = false;
  elements.pdfDialog.innerHTML = `
    <div class="dialog-card">
      <h3>Schéma importé depuis le PDF</h3>
      <p>Le plan est affiché en fond de plan. Voici ce qui a été interprété automatiquement :</p>
      <ul>
        <li>${summary.pages} page(s) analysée(s)</li>
        <li>${summary.paths} tracé(s) vectoriel(s) affiché(s)</li>
        <li>${segments.length} segment(s) rectiligne(s) détecté(s), dont ${Math.max(0, Math.round(summary.totalLength))} m cumulés</li>
        <li>${labels.length} libellé(s) technique(s) reconnu(s) ${labels.slice(0, 6).map((entry) => `« ${entry.value} »`).join(', ')}</li>
      </ul>
      ${
        summary.truncated
          ? '<p class="muted small">Le plan est très détaillé : les détails les plus fins ont été allégés pour garder une interface fluide. Le dessin reste utilisable comme fond de plan.</p>'
          : ''
      }
      <p class="muted small">La conversion crée des points aux extrémités des segments détectés et des tuyaux de longueur significative. Ajustez ensuite diamètres, matériaux et conditions aux limites.</p>
      <div class="dialog-actions">
        <button class="ghost-button" data-action="closePdf">Garder en fond de plan</button>
        <button class="primary-button" data-action="convertPdf">Convertir en schéma</button>
      </div>
    </div>
  `;
  elements.pdfDialog.querySelector('[data-action="closePdf"]').addEventListener('click', () => {
    elements.pdfDialog.hidden = true;
  });
  elements.pdfDialog.querySelector('[data-action="convertPdf"]').addEventListener('click', () => {
    convertSegmentsToSchema(segments);
    elements.pdfDialog.hidden = true;
  });
}

function convertSegmentsToSchema(segments) {
  if (!segments.length) {
    toast('Aucun segment exploitable dans ce PDF.', 'error');
    return;
  }
  const kept = [...segments].sort((a, b) => b.length - a.length).slice(0, MAX_CONVERTED_SEGMENTS);
  store.pushHistory();
  const project = store.project;
  project.nodes = [];
  project.links = [];
  const tolerance = 0.25;
  const keyOf = (point) => `${Math.round(point.x / tolerance)}:${Math.round(point.y / tolerance)}`;
  const index = new Map();
  const ensureNode = (point) => {
    const key = keyOf(point);
    if (index.has(key)) return index.get(key);
    const node = addNode(project, { x: point.x, y: point.y, type: 'jonction', name: `P${project.nodes.length + 1}` });
    index.set(key, node);
    return node;
  };
  for (const segment of kept) {
    const from = ensureNode(segment.start);
    const to = ensureNode(segment.end);
    if (from.id === to.id) continue;
    const link = addLink(project, { kind: 'tuyau', from: from.id, to: to.id, dn: segment.dn ?? 50 });
    link.name = `Tuyau ${link.id}`;
  }
  store.results = null;
  store.dirty = true;
  store.emit();
  canvasView.fitToProject();
  const ignored = segments.length - kept.length;
  toast(
    `${project.links.length} tuyau(x) et ${project.nodes.length} point(s) créés depuis le PDF.` +
      (ignored > 0 ? ` ${ignored} segment(s) trop fins ignorés.` : ''),
  );
}

function toast(text, type = 'info') {
  elements.toast.textContent = text;
  elements.toast.className = `toast visible ${type}`;
  clearTimeout(toast.timeout);
  toast.timeout = setTimeout(() => {
    elements.toast.className = 'toast';
  }, 3600);
}

let lastResults = null;
let lastTab = null;

function render() {
  elements.projectName.value = store.project.meta.name;
  const badge = renderStatusBadge(store);
  const match = badge.match(/class="([^"]*)">([^<]*)</);
  if (match) {
    elements.statusBadge.className = match[1];
    elements.statusBadge.textContent = match[2];
  }
  elements.canvasHint.innerHTML = renderEmptyCanvasHint(store);
  if (store.inspectorDirty !== false) {
    inspector.render();
    store.inspectorDirty = false;
  }
  if (lastResults !== store.results || lastTab !== store.tab) {
    renderTabs();
    lastResults = store.results;
    lastTab = store.tab;
  }
  elements.modeLabel.textContent = modeLabel();
  if (store.message) {
    toast(store.message.text, store.message.type);
    store.message = null;
  }
}

document.addEventListener('keydown', (event) => {
  if (event.target.matches('input, textarea, select')) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    if (event.shiftKey) store.redo();
    else store.undo();
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
    event.preventDefault();
    store.redo();
  }
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    store.calculate();
  }
  if (event.key === 'Escape') elements.pdfDialog.hidden = true;
});

function bindArrayEditors() {
  const container = elements.inspector;
  container.addEventListener('change', (event) => {
    const target = event.target;
    const link = currentLink();
    if (!link) return;
    if (target.dataset.fitting !== undefined) {
      const index = Number(target.dataset.fitting);
      if (link.fittings?.[index]) {
        store.pushHistory();
        link.fittings[index].id = target.value;
        store.results = null;
        store.emit();
      }
    } else if (target.dataset.fittingCount !== undefined) {
      const index = Number(target.dataset.fittingCount);
      if (link.fittings?.[index]) {
        store.pushHistory();
        link.fittings[index].count = Math.max(1, Number(target.value) || 1);
        store.results = null;
        store.emit();
      }
    } else if (target.dataset.supportStation !== undefined) {
      const index = Number(target.dataset.supportStation);
      if (link.supports?.[index]) {
        store.pushHistory();
        link.supports[index].station = Math.max(0.01, Math.min(0.99, Number(target.value) || 0.5));
        store.results = null;
        store.emit();
      }
    } else if (target.dataset.supportType !== undefined) {
      const index = Number(target.dataset.supportType);
      if (link.supports?.[index]) {
        store.pushHistory();
        link.supports[index].type = target.value;
        store.results = null;
        store.emit();
      }
    }
  });
}

bindArrayEditors();

store.subscribe(() => {
  renderPalette();
  render();
});

renderPalette();
render();
canvasView.fitToProject();
elements.unitSelect.value = store.unitSystem;

export { store, actions, elements };
