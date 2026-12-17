import { toSI, fromSI, unitLabel, parseNumber } from '../core/units.js';
import { PIPE_SERIES, schedulesForSeries, STANDARD_DN } from '../core/pipes.js';
import { materialOptions } from '../core/materials.js';
import { fluidOptions, CUSTOM_FLUID_ID } from '../core/fluids.js';
import { NODE_TYPES, LINK_KINDS, SUPPORT_TYPES, PUMP_DEFAULTS, BOILER_VARIANTS, EMITTER_VARIANTS, boilerVariantOf, emitterVariantOf, boilerEfficiencyOf } from '../model/network.js';
import { FITTING_LIBRARY } from '../core/friction.js';

const KELVIN = 273.15;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function field(label, inner, hint = '') {
  return `<label class="field"><span class="field-label">${label}</span>${inner}${hint ? `<span class="field-hint">${hint}</span>` : ''}</label>`;
}

function numberInput(path, value, options = {}) {
  const display = value === null || value === undefined || Number.isNaN(value) ? '' : Number(value.toFixed(options.digits ?? 3));
  return `<input type="number" data-path="${path}" value="${display}" step="${options.step ?? 'any'}" ${options.min !== undefined ? `min="${options.min}"` : ''} ${options.placeholder ? `placeholder="${options.placeholder}"` : ''} />`;
}

function selectInput(path, value, options) {
  const items = options
    .map((option) => {
      const optionValue = typeof option === 'object' ? option.value : option;
      const optionLabel = typeof option === 'object' ? option.label : option;
      return `<option value="${escapeHtml(optionValue)}" ${String(optionValue) === String(value) ? 'selected' : ''}>${escapeHtml(optionLabel)}</option>`;
    })
    .join('');
  return `<select data-path="${path}">${items}</select>`;
}

function quantityInput(path, quantity, siValue, system, options = {}) {
  const display = siValue === null || siValue === undefined || Number.isNaN(siValue) ? '' : fromSI(quantity, siValue, system);
  const digits = options.digits ?? 3;
  return `<div class="input-with-unit"><input type="number" data-quantity="${quantity}" data-path="${path}" value="${display === '' ? '' : Number(display.toFixed(digits))}" step="${options.step ?? 'any'}" ${options.placeholder ? `placeholder="${options.placeholder}"` : ''} /><span class="unit">${unitLabel(quantity, system)}</span></div>`;
}

export function createInspector(container, store, actions) {
  const render = () => {
    const selection = store.selection;
    const system = store.unitSystem;
    if (!selection) {
      container.innerHTML = renderProjectSettings(store, system);
      return;
    }
    const project = store.project;
    if (selection.type === 'node') {
      const node = project.nodes.find((entry) => entry.id === selection.id);
      if (!node) {
        container.innerHTML = '<p class="empty">Point introuvable.</p>';
        return;
      }
      container.innerHTML = renderNode(node, system, store);
      return;
    }
    const link = project.links.find((entry) => entry.id === selection.id);
    if (!link) {
      container.innerHTML = '<p class="empty">Élément introuvable.</p>';
      return;
    }
    container.innerHTML = renderLink(link, project, system, store);
  };

  const readValue = (input) => {
    const value = parseNumber(input.value);
    if (Number.isNaN(value)) return null;
    if (input.dataset.quantity) return toSI(input.dataset.quantity, value, store.unitSystem);
    return value;
  };

  const onInput = (event) => {
    const target = event.target;
    const path = target.dataset.path;
    if (!path) return;
    if (target.type === 'checkbox') {
      actions.setPath(path, target.checked);
      return;
    }
    if (target.value === '') {
      actions.setPath(path, null);
      return;
    }
    if (target.type === 'text' || target.tagName === 'TEXTAREA') {
      actions.setPath(path, target.value);
      return;
    }
    const value = readValue(target);
    if (value !== null) {
      actions.setPath(path, value);
      return;
    }
    if (target.tagName === 'SELECT') actions.setPath(path, target.value);
  };

  container.addEventListener('input', (event) => {
    if (event.target.matches('input[type="number"], input[type="text"], textarea, select')) {
      if (event.type === 'input' && event.target.tagName === 'SELECT') return;
      onInput(event);
    }
  });
  container.addEventListener('change', (event) => {
    if (event.target.matches('select')) onInput(event);
  });

  container.addEventListener('click', (event) => {
    const action = event.target.closest('[data-action]');
    if (!action) return;
    event.preventDefault();
    const { action: name, id, value } = action.dataset;
    actions.inspectorAction(name, id, value);
  });

  return { render };
}

function renderNode(node, system, store) {
  const typeOptions = NODE_TYPES.map((type) => ({ value: type.value, label: type.label }));
  const pressureGauge = node.pressure === null || node.pressure === undefined ? null : node.pressure - 101325;
  const result = store.results?.hydraulic?.nodes?.get(node.id);
  return `
    <section class="panel-section">
      <header class="panel-header">
        <h3>Point · ${escapeHtml(node.id)}</h3>
        <button class="icon-button danger" data-action="deleteSelection" title="Supprimer">×</button>
      </header>
      ${field('Nom', `<input type="text" data-path="name" value="${escapeHtml(node.name)}" />`)}
      ${field('Type', selectInput('type', node.type, typeOptions))}
      <div class="field-row">
        ${field('X', `<div class="input-with-unit"><input type="number" data-path="x" value="${Number(node.x.toFixed(3))}" step="0.1" /><span class="unit">m</span></div>`)}
        ${field('Y', `<div class="input-with-unit"><input type="number" data-path="y" value="${Number(node.y.toFixed(3))}" step="0.1" /><span class="unit">m</span></div>`)}
      </div>
      ${field('Altitude', `<div class="input-with-unit"><input type="number" data-path="z" value="${Number(node.z.toFixed(3))}" step="0.1" /><span class="unit">m</span></div>`, 'Altitude relative au niveau de référence pour l’hydrostatique.')}
    </section>
    <section class="panel-section">
      <h4>Conditions aux limites</h4>
      ${
        node.type === 'reservoir'
          ? `${field('Niveau d’eau', `<div class="input-with-unit"><input type="number" data-path="level" value="${Number((node.level ?? 0).toFixed(3))}" step="0.1" /><span class="unit">m</span></div>`, 'Hauteur au-dessus du piquage.')}
             ${field('Pression de surface', quantityInput('surfacePressure', 'pressure', node.surfacePressure ?? 101325, system, { digits: 4 }), 'Pression absolue régnant au-dessus du plan d’eau.')}`
          : node.type === 'rejet'
            ? field('Pression de rejet', quantityInput('surfacePressure', 'pressure', node.surfacePressure ?? 101325, system, { digits: 4 }))
            : field('Pression imposée', quantityInput('pressure', 'pressure', node.pressure ? node.pressure : null, system, { digits: 4, placeholder: 'bar abs — vide = calculée' }), 'Renseignez une pression pour imposer la charge.')
      }
      ${field('Débit imposé', quantityInput('massFlow', 'flowMass', node.massFlow, system, { digits: 1, placeholder: 'débit net injecté' }), 'Positif : débit injecté dans le réseau. Négatif : débit soutiré.')}
      ${field('Température imposée', `<div class="input-with-unit"><input type="number" data-path="temperature" data-quantity="temperature" value="${node.temperature ? Number(fromSI('temperature', node.temperature, system).toFixed(2)) : ''}" step="0.5" placeholder="calculée" /><span class="unit">${unitLabel('temperature', system)}</span></div>`)}
      ${field('Puissance au point', quantityInput('heatFlow', 'power', node.heatFlow, system, { digits: 2 }), 'Chaudière : positif. Émetteur : négatif.')}
      ${field('Remarque', `<textarea data-path="note" rows="2">${escapeHtml(node.note ?? '')}</textarea>`)}
    </section>
    ${
      result
        ? `<section class="panel-section">
             <h4>Résultats</h4>
             <dl class="result-list">
               <div><dt>Pression</dt><dd>${(result.pressureGauge / 1e5).toFixed(3)} bar rel.</dd></div>
               <div><dt>Température</dt><dd>${(result.temperature - KELVIN).toFixed(1)} °C</dd></div>
               <div><dt>Hauteur piézométrique</dt><dd>${result.totalHead.toFixed(2)} m</dd></div>
               ${result.boundaryFlow !== null ? `<div><dt>Débit à la limite</dt><dd>${(result.boundaryFlow * 3600).toFixed(1)} kg/h</dd></div>` : ''}
             </dl>
           </section>`
        : ''
    }
  `;
}

function renderLink(link, project, system, store) {
  const kindInfo = LINK_KINDS.find((entry) => entry.value === link.kind) ?? LINK_KINDS[0];
  const result = store.results?.hydraulic?.links?.get(link.id);
  const nodes = new Map(project.nodes.map((node) => [node.id, node]));
  const from = nodes.get(link.from);
  const to = nodes.get(link.to);
  const sections = [];

  sections.push(`
    <section class="panel-section">
      <header class="panel-header">
        <h3>${escapeHtml(kindInfo.label)} · ${escapeHtml(link.id)}</h3>
        <button class="icon-button danger" data-action="deleteSelection" title="Supprimer">×</button>
      </header>
      ${field('Nom', `<input type="text" data-path="name" value="${escapeHtml(link.name)}" />`)}
      <p class="muted small">${escapeHtml(from?.name ?? link.from)} → ${escapeHtml(to?.name ?? link.to)}</p>
    </section>
  `);

  if (link.kind === 'tuyau') {
    const seriesOptions = Object.entries(PIPE_SERIES).map(([value, label]) => ({ value, label }));
    const schedules = schedulesForSeries(link.series).map((value) => ({ value, label: value }));
    sections.push(`
      <section class="panel-section">
        <h4>Tuyauterie</h4>
        <div class="field-row">
          ${field('DN', selectInput('dn', link.dn, STANDARD_DN.map((value) => ({ value, label: `DN${value}` }))))}
          ${field('Gamme', selectInput('series', link.series, seriesOptions))}
        </div>
        ${field(
          'Circuit (code couleur)',
          selectInput('circuit', link.circuit ?? '', [
            { value: '', label: '—' },
            { value: 'depart', label: 'Départ (rouge)' },
            { value: 'retour', label: 'Retour (bleu)' },
          ]),
          'Code couleur du schéma de principe : départ en rouge, retour en bleu.',
        )}
        <div class="field-row">
          ${field('Épaisseur', selectInput('schedule', link.schedule, schedules))}
          ${field('Matériau', selectInput('materialId', link.materialId ?? '', [{ value: '', label: 'Par défaut' }, ...materialOptions()]))}
        </div>
        ${field('Longueur développée', `<div class="input-with-unit"><input type="number" data-path="lengthOverride" value="${link.lengthOverride ? Number(link.lengthOverride.toFixed(2)) : ''}" step="0.1" placeholder="distance graphique" /><span class="unit">m</span></div>`, 'À renseigner si la longueur réelle diffère du dessin (coudes, remontées).')}
        ${field('Rugosité absolue', `<div class="input-with-unit"><input type="number" data-path="roughnessOverride" data-quantity="roughness" value="${link.roughnessOverride ? Number(fromSI('roughness', link.roughnessOverride, system).toFixed(3)) : ''}" step="0.001" placeholder="matériau" /><span class="unit">${unitLabel('roughness', system)}</span></div>`)}
        ${field('Coefficient K supplémentaire', numberInput('extraK', link.extraK ?? 0, { step: 0.1 }), 'Somme des K non listés ci-dessous.')}
      </section>
      <section class="panel-section">
        <h4>Singularités (ΣK)</h4>
        <div class="fittings">
          ${(link.fittings ?? [])
            .map(
              (fitting, index) => `
            <div class="fitting-row">
              <select data-fitting="${index}">
                ${FITTING_LIBRARY.map((entry) => `<option value="${entry.id}" ${entry.id === fitting.id ? 'selected' : ''}>${escapeHtml(entry.label)}</option>`).join('')}
              </select>
              <input type="number" min="1" step="1" data-fitting-count="${index}" value="${fitting.count ?? 1}" />
              <button class="icon-button" data-action="removeFitting" data-value="${index}">×</button>
            </div>`,
            )
            .join('')}
        </div>
        <button class="ghost-button" data-action="addFitting">Ajouter une singularité</button>
      </section>
      <section class="panel-section">
        <h4>Isolation</h4>
        ${field(
          'Isolation',
          `<input type="checkbox" data-path="insulation.enabled" ${link.insulation?.enabled ? 'checked' : ''} />`,
        )}
        <div class="field-row">
          ${field('Épaisseur', `<div class="input-with-unit"><input type="number" data-quantity="smallLength" data-path="insulation.thickness" value="${link.insulation?.thickness ? Number(fromSI('smallLength', link.insulation.thickness, system).toFixed(1)) : ''}" step="1" /><span class="unit">${unitLabel('smallLength', system)}</span></div>`)}
          ${field('Conductivité λ', quantityInput('insulation.conductivity', 'conductivity', link.insulation?.conductivity, system, { digits: 3 }))}
        </div>
        ${field('Température ambiante', `<div class="input-with-unit"><input type="number" data-quantity="temperature" data-path="ambientTemperature" value="${link.ambientTemperature ? Number(fromSI('temperature', link.ambientTemperature, system).toFixed(1)) : ''}" step="1" placeholder="projet" /><span class="unit">${unitLabel('temperature', system)}</span></div>`)}
      </section>
      <section class="panel-section">
        <h4>Supportage</h4>
        <div class="supports">
          ${(link.supports ?? [])
            .map(
              (support, index) => `
            <div class="fitting-row">
              <input type="number" min="0" max="1" step="0.01" data-support-station="${index}" value="${Number(support.station).toFixed(2)}" title="Position relative" />
              <select data-support-type="${index}">
                ${SUPPORT_TYPES.map((entry) => `<option value="${entry.value}" ${entry.value === support.type ? 'selected' : ''}>${escapeHtml(entry.label)}</option>`).join('')}
              </select>
              <button class="icon-button" data-action="removeSupport" data-value="${index}">×</button>
            </div>`,
            )
            .join('')}
        </div>
        <div class="button-row">
          <button class="ghost-button" data-action="addSupportAuto">Supports automatiques</button>
          <button class="ghost-button" data-action="clearSupports">Effacer</button>
        </div>
        ${field('Mode support', selectInput('__supportMode', store.activeTool ?? 'patin', SUPPORT_TYPES.map((entry) => ({ value: entry.value, label: entry.label }))), 'Choisissez puis cliquez sur le tuyau dans le schéma.')}
      </section>
      <section class="panel-section">
        <h4>Calcul</h4>
        <div class="field-row">
          ${field('Pression de calcul', `<div class="input-with-unit"><input type="number" data-quantity="pressure" data-path="designPressure" value="${link.designPressure ? Number(fromSI('pressure', link.designPressure, system).toFixed(3)) : ''}" step="0.1" placeholder="projet" /><span class="unit">${unitLabel('pressure', system)}</span></div>`)}
          ${field('Température de calcul', `<div class="input-with-unit"><input type="number" data-quantity="temperature" data-path="designTemperature" value="${link.designTemperature ? Number(fromSI('temperature', link.designTemperature, system).toFixed(1)) : ''}" step="1" placeholder="projet" /><span class="unit">${unitLabel('temperature', system)}</span></div>`)}
        </div>
      </section>
    `);
  }

  if (link.kind === 'pompe') {
    const pump = link.pump ?? PUMP_DEFAULTS;
    sections.push(`
      <section class="panel-section">
        <h4>Pompe centrifuge</h4>
        ${field('Hauteur à débit nul (H₀)', `<div class="input-with-unit"><input type="number" data-quantity="head" data-path="pump.shutoffHead" value="${Number(fromSI('head', pump.shutoffHead ?? 0, system).toFixed(2))}" step="0.1" /><span class="unit">${unitLabel('head', system)}</span></div>`, 'Hauteur manométrique maximale (débit nul).')}
        ${field('Débit à hauteur nulle (Q₀)', `<div class="input-with-unit"><input type="number" data-quantity="flowVolume" data-path="pump.maxFlow" value="${Number(fromSI('flowVolume', pump.maxFlow ?? 0, system).toFixed(2))}" step="0.1" /><span class="unit">${unitLabel('flowVolume', system)}</span></div>`)}
        <div class="field-row">
          ${field('Rendement', `<div class="input-with-unit"><input type="number" data-path="pump.efficiency" value="${Math.round((pump.efficiency ?? 0.6) * 100)}" step="1" min="1" max="90" /><span class="unit">%</span></div>`)}
          ${field('NPSH requis', `<div class="input-with-unit"><input type="number" data-quantity="head" data-path="pump.npshRequired" value="${Number(fromSI('head', pump.npshRequired ?? 0, system).toFixed(2))}" step="0.1" /><span class="unit">${unitLabel('head', system)}</span></div>`)}
        </div>
        ${field('Rapport de vitesse', numberInput('pump.speedRatio', pump.speedRatio ?? 1, { step: 0.05 }), 'Loi de similitude : H ∝ n², Q ∝ n.')}
      </section>
    `);
  }

  if (link.kind === 'vanne' || link.kind === 'clapet') {
    const valve = link.valve ?? { kv: 40, opening: 100, characteristic: 'lineaire' };
    sections.push(`
      <section class="panel-section">
        <h4>${link.kind === 'clapet' ? 'Clapet anti-retour' : 'Vanne'}</h4>
        ${field('Kv nominal', numberInput('valve.kv', valve.kv ?? 40, { step: 0.1 }), 'Débit d’eau en m³/h sous 1 bar de perte de charge.')}
        ${field('Ouverture', `<div class="input-with-unit"><input type="number" data-path="valve.opening" value="${Math.round(valve.opening ?? 100)}" min="0" max="100" step="1" /><span class="unit">%</span></div>`)}
        ${field('Caractéristique', selectInput('valve.characteristic', valve.characteristic ?? 'lineaire', [{ value: 'lineaire', label: 'Linéaire' }, { value: 'egal-pourcentage', label: 'Égal pourcentage' }]))}
      </section>
    `);
  }

  if (link.kind === 'echangeur' || link.kind === 'chaudiere') {
    const exchanger = link.exchanger ?? {};
    const isBoiler = link.kind === 'chaudiere';
    const variant = isBoiler ? boilerVariantOf(link) : null;
    const efficiency = isBoiler ? boilerEfficiencyOf(link) : null;
    const duty = Number(exchanger.duty) || 0;
    const energyPower = isBoiler && duty > 0 && efficiency > 0 ? duty / efficiency : null;
    sections.push(`
      <section class="panel-section">
        <h4>${isBoiler ? 'Générateur de chaleur' : 'Échangeur / batterie'}</h4>
        ${isBoiler ? field('Type de générateur', selectInput('exchanger.variant', exchanger.variant ?? 'gaz', BOILER_VARIANTS.map((entry) => ({ value: entry.value, label: entry.label })))) : ''}
        ${field(isBoiler ? 'Puissance utile (au fluide)' : 'Puissance échangée', quantityInput('exchanger.duty', 'power', exchanger.duty ?? 0, system, { digits: 2 }), isBoiler ? 'Chaleur réellement transmise au fluide (positive).' : 'Positive si le fluide est réchauffé, négative s’il est refroidi.')}
        <div class="field-row">
          ${field('Débit nominal', quantityInput('exchanger.designFlow', 'flowVolume', exchanger.designFlow ?? 0, system, { digits: 2 }))}
          ${field('ΔP nominal', quantityInput('exchanger.designDrop', 'pressureKpa', exchanger.designDrop ?? 0, system, { digits: 1 }))}
        </div>
        ${isBoiler ? field(variant.efficiencyLabel, numberInput('exchanger.efficiency', efficiency, { step: 0.05 }), variant.value === 'pac' ? 'COP = chaleur utile / électricité absorbée.' : 'La puissance combustible est déduite du rendement.') : ''}
        ${energyPower !== null ? `<p class="muted small">${variant.energyLabel} : <strong>${(energyPower / 1000).toFixed(2)} kW</strong> pour ${(duty / 1000).toFixed(2)} kW utiles.</p>` : ''}
      </section>
    `);
  }

  if (link.kind === 'terminal') {
    const terminal = link.terminal ?? {};
    const variant = emitterVariantOf(link);
    sections.push(`
      <section class="panel-section">
        <h4>Émetteur</h4>
        ${field('Type d’émetteur', selectInput('terminal.variant', terminal.variant ?? 'radiateur', EMITTER_VARIANTS.map((entry) => ({ value: entry.value, label: entry.label }))), variant.regime)}
        <div class="field-row">
          ${field('Débit de conception', quantityInput('terminal.designFlow', 'flowVolume', terminal.designFlow ?? 0, system, { digits: 2 }))}
          ${field('ΔP de conception', quantityInput('terminal.designDrop', 'pressureKpa', terminal.designDrop ?? 0, system, { digits: 1 }))}
        </div>
        ${field('Puissance', quantityInput('terminal.duty', 'power', terminal.duty ?? 0, system, { digits: 2 }), 'Négative pour un émetteur. Le choix du type applique des valeurs types modifiables.')}
        ${field('Kv vanne d’équilibrage', numberInput('terminal.balancingKv', terminal.balancingKv, { step: 0.1, placeholder: 'aucune' }))}
      </section>
    `);
  }

  if (['filtre', 'instrument', 'reduction', 'compensateur'].includes(link.kind)) {
    sections.push(`
      <section class="panel-section">
        <h4>Perte de charge</h4>
        ${field('Coefficient K', numberInput('loss.k', link.loss?.k ?? 2.5, { step: 0.1 }))}
      </section>
    `);
  }

  if (result) {
    sections.push(`
      <section class="panel-section">
        <h4>Résultats</h4>
        <dl class="result-list">
          <div><dt>Débit</dt><dd>${Math.abs(result.volumeFlow).toFixed(2)} m³/h · ${Math.abs(result.massFlow * 3600).toFixed(0)} kg/h</dd></div>
          <div><dt>Vitesse</dt><dd>${result.velocity.toFixed(2)} m/s</dd></div>
          <div><dt>ΔP</dt><dd>${(Math.abs(result.pressureDrop) / 1000).toFixed(2)} kPa</dd></div>
          <div><dt>Nombre de Reynolds</dt><dd>${Math.round(result.reynolds).toLocaleString('fr-FR')}${result.regime ? ` (${result.regime})` : ''}</dd></div>
          <div><dt>Température</dt><dd>${(result.temperature - KELVIN).toFixed(1)} °C</dd></div>
          ${result.frictionFactor ? `<div><dt>Facteur de frottement</dt><dd>${result.frictionFactor.toFixed(4)}</dd></div>` : ''}
          ${result.pumpHead !== undefined ? `<div><dt>Hauteur</dt><dd>${result.pumpHead.toFixed(2)} m</dd></div>` : ''}
          ${result.shaftPower !== undefined ? `<div><dt>Puissance à l’arbre</dt><dd>${(result.shaftPower / 1000).toFixed(2)} kW</dd></div>` : ''}
          ${result.npsha !== undefined ? `<div><dt>NPSH disponible</dt><dd>${result.npsha.toFixed(2)} m</dd></div>` : ''}
        </dl>
      </section>
    `);
  }

  return sections.join('');
}

export function renderProjectSettings(store, system) {
  const project = store.project;
  const settings = project.settings;
  const meta = project.meta;
  const fluid = settings.fluid ?? { id: 'eau' };
  const custom = fluid.custom ?? { density: 1000, viscosity: 1e-3, cp: 4180, conductivity: 0.6 };
  const insights = store.results?.summary;
  return `
    <section class="panel-section">
      <h4>Projet</h4>
      ${field('Nom de l’installation', `<input type="text" data-path="meta.name" value="${escapeHtml(meta.name)}" />`)}
      <div class="field-row">
        ${field('Client', `<input type="text" data-path="meta.client" value="${escapeHtml(meta.client)}" />`)}
        ${field('Site', `<input type="text" data-path="meta.site" value="${escapeHtml(meta.site)}" />`)}
      </div>
      <div class="field-row">
        ${field('Ingénieur', `<input type="text" data-path="meta.engineer" value="${escapeHtml(meta.engineer)}" />`)}
        ${field('Indice', `<input type="text" data-path="meta.revision" value="${escapeHtml(meta.revision)}" />`)}
      </div>
      ${field('Norme de calcul', `<input type="text" data-path="meta.standard" value="${escapeHtml(meta.standard)}" />`)}
    </section>
    <section class="panel-section">
      <h4>Fluide</h4>
      ${field('Fluide caloporteur', selectInput('settings.fluid', fluid.id, fluidOptions()))}
      ${
        fluid.id === CUSTOM_FLUID_ID
          ? `<div class="field-row">
               ${field('Masse volumique', quantityInput('settings.fluid.custom.density', 'density', custom.density, system, { digits: 1 }))}
               ${field('Viscosité', quantityInput('settings.fluid.custom.viscosity', 'viscosity', custom.viscosity, system, { digits: 3 }))}
             </div>
             <div class="field-row">
               ${field('Chaleur massique', `<div class="input-with-unit"><input type="number" data-path="settings.fluid.custom.cp" value="${custom.cp}" step="10" /><span class="unit">J/(kg·K)</span></div>`)}
               ${field('Conductivité', quantityInput('settings.fluid.custom.conductivity', 'conductivity', custom.conductivity, system, { digits: 3 }))}
             </div>`
          : ''
      }
      ${field('Température de service', `<div class="input-with-unit"><input type="number" data-quantity="temperature" data-path="settings.fluidTemperature" value="${Number(fromSI('temperature', settings.fluidTemperature, system).toFixed(1))}" step="0.5" /><span class="unit">${unitLabel('temperature', system)}</span></div>`)}
      ${field('Température ambiante', `<div class="input-with-unit"><input type="number" data-quantity="temperature" data-path="settings.ambientTemperature" value="${Number(fromSI('temperature', settings.ambientTemperature, system).toFixed(1))}" step="0.5" /><span class="unit">${unitLabel('temperature', system)}</span></div>`)}
      ${field('Température de pose', `<div class="input-with-unit"><input type="number" data-quantity="temperature" data-path="settings.installationTemperature" value="${Number(fromSI('temperature', settings.installationTemperature, system).toFixed(1))}" step="0.5" /><span class="unit">${unitLabel('temperature', system)}</span></div>`, 'Point de départ de la dilatation thermique.')}
    </section>
    <section class="panel-section">
      <h4>Calcul</h4>
      <div class="field-row">
        ${field('Pression de calcul', `<div class="input-with-unit"><input type="number" data-quantity="pressure" data-path="settings.designPressure" value="${Number(fromSI('pressure', settings.designPressure, system).toFixed(3))}" step="0.1" /><span class="unit">${unitLabel('pressure', system)}</span></div>`)}
        ${field('Température de calcul', `<div class="input-with-unit"><input type="number" data-quantity="temperature" data-path="settings.designTemperature" value="${Number(fromSI('temperature', settings.designTemperature, system).toFixed(1))}" step="1" /><span class="unit">${unitLabel('temperature', system)}</span></div>`)}
      </div>
      <div class="field-row">
        ${field('Matériau par défaut', selectInput('settings.defaultMaterialId', settings.defaultMaterialId, materialOptions()))}
        ${field('Épaisseur par défaut', selectInput('settings.defaultSchedule', settings.defaultSchedule, schedulesForSeries(settings.defaultSeries).map((value) => ({ value, label: value }))))}
      </div>
      ${field('Supportage automatique', `<input type="checkbox" data-path="settings.autoSupportSpacing" ${settings.autoSupportSpacing ? 'checked' : ''} />`, 'Place des patins à l’espacement recommandé si aucun support n’est déclaré.')}
      <div class="field-row">
        ${field('Vitesse maxi', `<div class="input-with-unit"><input type="number" data-quantity="velocity" data-path="settings.velocityTargets.maxLiquid" value="${Number(fromSI('velocity', settings.velocityTargets.maxLiquid, system).toFixed(2))}" step="0.1" /><span class="unit">${unitLabel('velocity', system)}</span></div>`)}
        ${field('Vitesse aspir.', `<div class="input-with-unit"><input type="number" data-quantity="velocity" data-path="settings.velocityTargets.maxSuction" value="${Number(fromSI('velocity', settings.velocityTargets.maxSuction, system).toFixed(2))}" step="0.1" /><span class="unit">${unitLabel('velocity', system)}</span></div>`)}
      </div>
    </section>
    ${
      insights
        ? `<section class="panel-section">
             <h4>Synthèse</h4>
             <dl class="result-list">
               <div><dt>Longueur totale</dt><dd>${insights.pipeLength.toFixed(1)} m</dd></div>
               <div><dt>Débit total</dt><dd>${(insights.totalFlow * 3600).toFixed(0)} kg/h</dd></div>
               <div><dt>Puissance pompes</dt><dd>${(insights.totalShaftPower / 1000).toFixed(2)} kW</dd></div>
               <div><dt>Déperditions</dt><dd>${(insights.heatLoss / 1000).toFixed(1)} kW</dd></div>
             </dl>
           </section>`
        : ''
    }
  `;
}
