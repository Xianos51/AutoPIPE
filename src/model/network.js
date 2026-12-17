import { pipeDimensions } from '../core/pipes.js';
import { getMaterial } from '../core/materials.js';

export const SCHEMA_VERSION = 2;

export const NODE_TYPES = [
  { value: 'jonction', label: 'Jonction', description: 'Point de raccordement simple, sans condition limite.' },
  { value: 'reservoir', label: 'Réservoir / bâche', description: 'Pression imposée par le niveau et la pression de surface.' },
  { value: 'source', label: 'Source (réseau)', description: 'Pression ou débit imposé (raccordement réseau, surpresseur).' },
  { value: 'terminal', label: 'Terminal', description: 'Débit imposé et puissance thermique échangée (radiateur, ventilo-convecteur).' },
  { value: 'rejet', label: 'Rejet atmosphérique', description: 'Écoulement libre à la pression atmosphérique.' },
];

export const LINK_KINDS = [
  { value: 'tuyau', label: 'Tuyau', hydraulic: 'pipe', thermal: 'pipe', stress: true, color: '#2563eb' },
  { value: 'pompe', label: 'Pompe centrifuge', hydraulic: 'pump', thermal: 'pump', stress: false, color: '#0f766e' },
  { value: 'vanne', label: 'Vanne', hydraulic: 'valve', thermal: 'none', stress: false, color: '#b45309' },
  { value: 'clapet', label: 'Clapet anti-retour', hydraulic: 'check', thermal: 'none', stress: false, color: '#7c3aed' },
  { value: 'echangeur', label: 'Échangeur / batterie', hydraulic: 'resistance', thermal: 'exchanger', stress: false, color: '#be123c' },
  { value: 'terminal', label: 'Émetteur (radiateur, plancher chauffant…)', hydraulic: 'terminal', thermal: 'terminal', stress: false, color: '#c2410c' },
  { value: 'chaudiere', label: 'Générateur de chaleur (chaudière, PAC)', hydraulic: 'resistance', thermal: 'exchanger', stress: false, color: '#b91c1c' },
  { value: 'filtre', label: 'Filtre / crépine', hydraulic: 'resistance', thermal: 'none', stress: false, color: '#475569' },
  { value: 'reduction', label: 'Réduction', hydraulic: 'resistance', thermal: 'none', stress: false, color: '#64748b' },
  { value: 'compensateur', label: 'Compensateur', hydraulic: 'resistance', thermal: 'none', stress: false, color: '#0891b2' },
  { value: 'instrument', label: 'Instrument', hydraulic: 'resistance', thermal: 'none', stress: false, color: '#334155' },
];

export const SUPPORT_TYPES = [
  { value: 'ancre', label: 'Ancrage', dof: [1, 1, 1, 1, 1, 1] },
  { value: 'guide', label: 'Guide', dof: [1, 1, 0, 0, 0, 0] },
  { value: 'butee', label: 'Butée axiale', dof: [1, 0, 0, 0, 0, 0] },
  { value: 'patin', label: 'Patin / berceau', dof: [0, 0, 1, 0, 0, 0] },
  { value: 'suspendu', label: 'Suspente rigide', dof: [0, 0, 1, 0, 0, 0] },
  { value: 'ressort', label: 'Support à ressort', dof: [], spring: true },
];

export const PUMP_DEFAULTS = {
  shutoffHead: 24,
  maxFlow: 12,
  efficiency: 0.62,
  npshRequired: 2.5,
  speedRatio: 1,
};

export const BOILER_VARIANTS = [
  { value: 'gaz', label: 'Chaudière gaz', efficiency: 0.92, efficiencyLabel: 'Rendement (PCI)', energyLabel: 'Puissance combustible' },
  { value: 'fioul', label: 'Chaudière fioul', efficiency: 0.88, efficiencyLabel: 'Rendement (PCI)', energyLabel: 'Puissance combustible' },
  { value: 'bois', label: 'Chaudière bois', efficiency: 0.8, efficiencyLabel: 'Rendement', energyLabel: 'Puissance combustible' },
  { value: 'electrique', label: 'Chaudière électrique', efficiency: 0.99, efficiencyLabel: 'Rendement', energyLabel: 'Puissance électrique' },
  { value: 'pac', label: 'Pompe à chaleur', efficiency: 3.2, efficiencyLabel: 'COP', energyLabel: 'Puissance électrique absorbée' },
];

export const EMITTER_VARIANTS = [
  { value: 'radiateur', label: 'Radiateur', designFlow: 0.6, designDrop: 3000, duty: -5000, regime: 'Régime type 75/65 °C' },
  { value: 'plancher-chauffant', label: 'Plancher chauffant', designFlow: 1.5, designDrop: 8000, duty: -3000, regime: 'Basse température, régime type 35/30 °C' },
  { value: 'ventilo-convecteur', label: 'Ventilo-convecteur', designFlow: 0.8, designDrop: 15000, duty: -4000, regime: 'Régime type 45/40 °C' },
  { value: 'batterie', label: 'Batterie / CTA', designFlow: 2, designDrop: 12000, duty: -10000, regime: 'Selon batterie' },
];

export function boilerVariantOf(link) {
  const id = link?.exchanger?.variant ?? 'gaz';
  return BOILER_VARIANTS.find((variant) => variant.value === id) ?? BOILER_VARIANTS[0];
}

export function emitterVariantOf(link) {
  const id = link?.terminal?.variant ?? 'radiateur';
  return EMITTER_VARIANTS.find((variant) => variant.value === id) ?? EMITTER_VARIANTS[0];
}

export function boilerEfficiencyOf(link) {
  const value = Number(link?.exchanger?.efficiency);
  return Number.isFinite(value) && value > 0 ? value : boilerVariantOf(link).efficiency;
}

export function createId(prefix, existing = []) {
  const taken = new Set(existing);
  let index = 1;
  let candidate = `${prefix}${index}`;
  while (taken.has(candidate)) {
    index += 1;
    candidate = `${prefix}${index}`;
  }
  return candidate;
}

export function defaultSettings() {
  return {
    unitSystem: 'SI',
    atmosphericPressure: 101325,
    gravity: 9.81,
    ambientTemperature: 293.15,
    installationTemperature: 293.15,
    fluid: { id: 'eau', custom: { density: 1000, viscosity: 1e-3, cp: 4180, conductivity: 0.6 } },
    fluidTemperature: 343.15,
    designPressure: 6e5,
    designTemperature: 343.15,
    defaultMaterialId: 'A106-B',
    defaultSeries: 'ASME-B36.10',
    defaultSchedule: 'Sch40',
    defaultInsulation: { enabled: true, thickness: 0.03, conductivity: 0.04 },
    millTolerance: 0.125,
    autoSupportSpacing: true,
    looseEndPressureThrust: true,
    velocityTargets: { min: 0.5, maxLiquid: 3.0, maxSuction: 1.5, maxReturn: 2.0 },
    pressureDropTarget: { maxKpaPerMeter: 0.5 },
  };
}

export function defaultMeta() {
  return {
    name: 'Nouvelle installation',
    client: '',
    site: '',
    engineer: '',
    revision: 'A',
    date: new Date().toISOString().slice(0, 10),
    standard: 'ASME B31.3 — Process Piping',
    notes: '',
  };
}

export function createNode(overrides = {}) {
  return {
    id: overrides.id ?? 'N1',
    name: overrides.name ?? 'N1',
    type: overrides.type ?? 'jonction',
    x: overrides.x ?? 0,
    y: overrides.y ?? 0,
    z: overrides.z ?? 0,
    pressure: overrides.pressure ?? null,
    massFlow: overrides.massFlow ?? null,
    temperature: overrides.temperature ?? null,
    heatFlow: overrides.heatFlow ?? 0,
    level: overrides.level ?? 2,
    surfacePressure: overrides.surfacePressure ?? 101325,
    note: overrides.note ?? '',
  };
}

export function createLink(overrides = {}) {
  const kind = overrides.kind ?? 'tuyau';
  const base = {
    id: overrides.id ?? 'L1',
    name: overrides.name ?? 'L1',
    kind,
    from: overrides.from ?? 'N1',
    to: overrides.to ?? 'N2',
    dn: overrides.dn ?? 50,
    series: overrides.series ?? 'ASME-B36.10',
    schedule: overrides.schedule ?? 'Sch40',
    materialId: overrides.materialId ?? null,
    circuit: overrides.circuit ?? null,
    lengthOverride: overrides.lengthOverride ?? null,
    roughnessOverride: overrides.roughnessOverride ?? null,
    insulation: overrides.insulation ?? null,
    fittings: overrides.fittings ?? [],
    extraK: overrides.extraK ?? 0,
    supports: overrides.supports ?? [],
    ambientTemperature: overrides.ambientTemperature ?? null,
    designPressure: overrides.designPressure ?? null,
    designTemperature: overrides.designTemperature ?? null,
    designPressureAllowance: overrides.designPressureAllowance ?? null,
  };
  if (kind === 'pompe') {
    base.pump = overrides.pump ?? { ...PUMP_DEFAULTS };
  }
  if (kind === 'vanne' || kind === 'clapet') {
    base.valve = overrides.valve ?? { kv: 40, opening: 100, characteristic: 'lineaire' };
  }
  if (kind === 'terminal') {
    base.terminal = overrides.terminal ?? { designFlow: 1, designDrop: 5000, duty: -5000, balancingKv: null, variant: 'radiateur' };
  }
  if (kind === 'echangeur') {
    base.exchanger = overrides.exchanger ?? { duty: 0, designFlow: 2, designDrop: 20000, effectiveness: null, secondaryTemperature: null };
  }
  if (kind === 'chaudiere') {
    base.exchanger = overrides.exchanger ?? { duty: 24000, designFlow: 2, designDrop: 8000, effectiveness: null, secondaryTemperature: null, variant: 'gaz' };
  }
  if (kind === 'filtre' || kind === 'instrument' || kind === 'reduction' || kind === 'compensateur' || kind === 'vanne-regulatrice') {
    base.loss = overrides.loss ?? { k: 2.5, designFlow: 2, designDrop: null };
  }
  return base;
}

export function createProject() {
  return {
    schemaVersion: SCHEMA_VERSION,
    meta: defaultMeta(),
    settings: defaultSettings(),
    nodes: [],
    links: [],
    annotations: [],
  };
}

export function projectIndex(project) {
  const nodes = new Map();
  const links = new Map();
  for (const node of project.nodes) nodes.set(node.id, node);
  for (const link of project.links) links.set(link.id, link);
  return { nodes, links };
}

export function linkKindInfo(kind) {
  return LINK_KINDS.find((entry) => entry.value === kind) ?? LINK_KINDS[0];
}

export function nodeTypeInfo(type) {
  return NODE_TYPES.find((entry) => entry.value === type) ?? NODE_TYPES[0];
}

export function linkLength(link, nodes) {
  if (link.lengthOverride !== null && link.lengthOverride !== undefined && link.lengthOverride > 0) {
    return link.lengthOverride;
  }
  const from = nodes.get(link.from);
  const to = nodes.get(link.to);
  if (!from || !to) return 0;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function linkGeometry(project, link) {
  const nodes = projectIndex(project).nodes;
  let dn = link.dn;
  if (link.kind === 'reduction') {
    const from = nodes.get(link.from);
    const to = nodes.get(link.to);
    const connected = project.links.filter(
      (other) => other.id !== link.id && other.kind === 'tuyau' && (other.from === from?.id || other.to === from?.id || other.from === to?.id || other.to === to?.id),
    );
    if (connected.length >= 1) dn = connected[0].dn;
  }
  const dimensions = pipeDimensions(dn, link.schedule, link.series);
  const material = getMaterial(link.materialId ?? project.settings.defaultMaterialId);
  const outer = dimensions?.od ?? 0.06;
  const wall = dimensions?.wall ?? 0.004;
  const inner = Math.max(outer - 2 * wall, 0.001);
  return {
    dn,
    outer,
    wall,
    inner,
    area: (Math.PI / 4) * inner * inner,
    areaOuter: (Math.PI / 4) * outer * outer,
    momentOfInertia: (Math.PI / 64) * (Math.pow(outer, 4) - Math.pow(inner, 4)),
    sectionModulus: (Math.PI / 32) * ((Math.pow(outer, 4) - Math.pow(inner, 4)) / outer),
    material,
    length: linkLength(link, nodes),
    roughness: link.roughnessOverride ?? material.roughness,
  };
}

export function supportSpacingDefault(dn) {
  const table = [
    [15, 1.5], [20, 1.8], [25, 2.1], [32, 2.4], [40, 2.7], [50, 3.0],
    [65, 3.4], [80, 3.7], [100, 4.3], [125, 5.0], [150, 5.5], [200, 6.7],
    [250, 7.6], [300, 8.5], [350, 9.1], [400, 9.8], [450, 10.4], [500, 11.0], [600, 12.2],
  ];
  if (dn <= table[0][0]) return table[0][1];
  for (let i = 0; i < table.length - 1; i += 1) {
    const [d0, s0] = table[i];
    const [d1, s1] = table[i + 1];
    if (dn >= d0 && dn <= d1) return s0 + ((s1 - s0) * (dn - d0)) / (d1 - d0);
  }
  return table[table.length - 1][1];
}

export function supportStationsFor(link, project, length) {
  const declared = (link.supports ?? [])
    .map((support) => Number(support.station))
    .filter((station) => Number.isFinite(station) && station > 0 && station < 1)
    .sort((a, b) => a - b);
  if (declared.length > 0 || !project.settings.autoSupportSpacing || length <= 1) return declared;
  const spacing = supportSpacingDefault(link.dn);
  const automatic = [];
  const count = Math.max(1, Math.floor(length / spacing));
  for (let k = 1; k <= count; k += 1) {
    const station = (k * spacing) / length;
    if (station > 0.02 && station < 0.98) automatic.push(Number(station.toFixed(5)));
  }
  return automatic;
}

export function nextId(project, kind) {
  const prefix = kind.startsWith('N') ? 'N' : 'L';
  const pool = kind === 'node' ? project.nodes.map((node) => node.id) : project.links.map((link) => link.id);
  const used = new Set(pool);
  let index = 1;
  while (used.has(`${prefix}${index}`)) index += 1;
  return `${prefix}${index}`;
}

export function findNode(project, id) {
  return project.nodes.find((node) => node.id === id) ?? null;
}

export function findLink(project, id) {
  return project.links.find((link) => link.id === id) ?? null;
}

export function addNode(project, overrides = {}) {
  const node = createNode({ ...overrides, id: overrides.id ?? nextId(project, 'node') });
  if (!overrides.name) node.name = node.id;
  project.nodes.push(node);
  return node;
}

export function addLink(project, overrides = {}) {
  const link = createLink({ ...overrides, id: overrides.id ?? nextId(project, 'link') });
  if (!overrides.name) link.name = link.id;
  project.links.push(link);
  return link;
}

export function removeNode(project, nodeId) {
  project.nodes = project.nodes.filter((node) => node.id !== nodeId);
  project.links = project.links.filter((link) => link.from !== nodeId && link.to !== nodeId);
}

export function removeLink(project, linkId) {
  project.links = project.links.filter((link) => link.id !== linkId);
}

export function connectedLinks(project, nodeId) {
  return project.links.filter((link) => link.from === nodeId || link.to === nodeId);
}

function inheritedPipeFields(link) {
  return {
    dn: link.dn,
    series: link.series,
    schedule: link.schedule,
    materialId: link.materialId,
    circuit: link.circuit ?? null,
    roughnessOverride: link.roughnessOverride,
    insulation: link.insulation ? JSON.parse(JSON.stringify(link.insulation)) : null,
    ambientTemperature: link.ambientTemperature,
    designPressure: link.designPressure,
    designTemperature: link.designTemperature,
    designPressureAllowance: link.designPressureAllowance,
  };
}

export const COMPONENT_SPAN = 0.8;

export function placeComponent(project, position, kind, options = {}) {
  if (!kind || kind === 'tuyau') return null;
  const span = options.span ?? COMPONENT_SPAN;
  const first = addNode(project, {
    x: position.x - span / 2,
    y: position.y,
    z: position.z ?? 0,
    type: 'jonction',
  });
  const second = addNode(project, {
    x: position.x + span / 2,
    y: position.y,
    z: position.z ?? 0,
    type: 'jonction',
  });
  const component = addLink(project, { kind, from: first.id, to: second.id, ...(options.linkDefaults ?? {}) });
  return { kind, component, node: first, nodeAfter: second };
}

export function insertOnPipe(project, pipeId, ratio, options = {}) {
  const pipe = findLink(project, pipeId);
  if (!pipe || pipe.kind !== 'tuyau') return null;
  const from = findNode(project, pipe.from);
  const to = findNode(project, pipe.to);
  if (!from || !to) return null;

  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const geometric = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (!(geometric > 0.01)) return null;

  const kind = options.kind && options.kind !== 'tuyau' && options.kind !== 'jonction' ? options.kind : null;
  const t = Math.min(0.95, Math.max(0.05, Number.isFinite(ratio) ? ratio : 0.5));
  const span = kind ? Math.min(options.span ?? COMPONENT_SPAN, geometric * 0.5) : 0;
  const center = geometric * t;
  const firstEnd = Math.max(0.05 * geometric, center - span / 2);
  const secondStart = Math.min(0.95 * geometric, center + span / 2);
  const unit = { x: dx / geometric, y: dy / geometric, z: dz / geometric };
  const pointAt = (distance) => ({
    x: from.x + unit.x * distance,
    y: from.y + unit.y * distance,
    z: from.z + unit.z * distance,
  });

  const inherited = inheritedPipeFields(pipe);
  const override = Number(pipe.lengthOverride) > 0 ? Number(pipe.lengthOverride) : null;
  const splitRatio = (distance) => distance / geometric;
  const declaredSupports = (pipe.supports ?? []).map((support) => ({ ...support, station: Number(support.station) }));
  const supportsBefore = declaredSupports
    .filter((support) => support.station > 0 && support.station <= t)
    .map((support) => ({ ...support, station: Math.min(0.95, support.station / t) }));
  const supportsAfter = declaredSupports
    .filter((support) => support.station > t && support.station < 1)
    .map((support) => ({ ...support, station: Math.max(0.05, (support.station - t) / (1 - t)) }));

  const originalTo = pipe.to;
  const originalName = pipe.name;

  const firstNode = addNode(project, { ...pointAt(kind ? firstEnd : center), type: 'jonction' });
  const componentNode = kind ? addNode(project, { ...pointAt(secondStart), type: 'jonction' }) : null;

  pipe.to = firstNode.id;
  pipe.name = kind ? `${originalName} a` : originalName;
  pipe.lengthOverride = override ? override * splitRatio(kind ? firstEnd : center) : null;
  pipe.supports = supportsBefore;

  const second = addLink(project, {
    ...inherited,
    kind: 'tuyau',
    from: (componentNode ?? firstNode).id,
    to: originalTo,
    name: `${originalName} b`,
    lengthOverride: override ? override * (1 - splitRatio(kind ? secondStart : center)) : null,
    supports: supportsAfter,
    extraK: 0,
    fittings: [],
  });

  const component = kind
    ? addLink(project, {
        kind,
        from: firstNode.id,
        to: componentNode.id,
        ...(options.linkDefaults ?? {}),
      })
    : null;

  return {
    kind: kind ?? 'jonction',
    pipe,
    second,
    component,
    node: firstNode,
    nodeAfter: componentNode,
  };
}

export function totalPipeLength(project) {
  const nodes = projectIndex(project).nodes;
  return project.links
    .filter((link) => link.kind === 'tuyau')
    .reduce((sum, link) => sum + linkLength(link, nodes), 0);
}

export function cloneProject(project) {
  return JSON.parse(JSON.stringify(project));
}

export function createDemoProject() {
  const project = createProject();
  project.meta = {
    ...defaultMeta(),
    name: 'Démo — Boucle de chauffage 45 kW',
    client: 'Client de démonstration',
    site: 'Local technique — niveau 0',
    notes:
      'Boucle de chauffage à deux tubes : bâche, pompe, chaudière et trois radiateurs identiques en parallèle. Sert de point de départ et de vérification.',
  };
  project.settings = {
    ...defaultSettings(),
    fluidTemperature: 353.15,
    designPressure: 6e5,
    designTemperature: 353.15,
  };

  const node = (name, x, y, z, overrides = {}) => addNode(project, { name, x, y, z, ...overrides });
  const pipe = (from, to, dn, overrides = {}) =>
    addLink(project, { kind: 'tuyau', from: from.id, to: to.id, dn, ...overrides });

  const bache = node('Bâche de retour', 6, 8, 0, { type: 'reservoir', level: 1.2, temperature: 343.15 });
  const aspiration = node('Aspiration pompe', 4, 8, 0);
  const refoulement = node('Refoulement pompe', 4, 6.5, 0);
  const departChaudiere = node('Entrée chaudière', 4, 3, 0);
  const sortieChaudiere = node('Sortie chaudière', 4, 1, 0);
  const tee1 = node('Té R1 (départ)', 12, 1, 0);
  const tee2 = node('Té R2 (départ)', 16, 1, 0);
  const tee3 = node('Té R3 (départ)', 20, 1, 0);
  const retour1 = node('Té R1 (retour)', 12, 5, 0);
  const retour2 = node('Té R2 (retour)', 16, 5, 0);
  const retour3 = node('Té R3 (retour)', 20, 5, 0);
  const collecteur = node('Collecteur retour', 6, 5, 0);

  pipe(bache, aspiration, 65, { fittings: [{ id: 'sortie-reservoir', count: 1 }], circuit: 'retour' });
  addLink(project, {
    kind: 'pompe',
    name: 'Pompe P1',
    from: aspiration.id,
    to: refoulement.id,
    pump: { shutoffHead: 1.6, maxFlow: 4.5, efficiency: 0.45, npshRequired: 0.5, speedRatio: 1 },
  });
  pipe(refoulement, departChaudiere, 65, { fittings: [{ id: 'coude-90-long', count: 2 }, { id: 'vanne-sphere', count: 1 }], circuit: 'retour' });
  addLink(project, {
    kind: 'chaudiere',
    name: 'Chaudière 45 kW',
    from: departChaudiere.id,
    to: sortieChaudiere.id,
    exchanger: { duty: 45000, designFlow: 2.0, designDrop: 6000, variant: 'gaz' },
  });
  pipe(sortieChaudiere, tee1, 50, { fittings: [{ id: 'coude-90-long', count: 2 }], circuit: 'depart' });
  pipe(tee1, tee2, 40, { fittings: [{ id: 'te-direct', count: 1 }], circuit: 'depart' });
  pipe(tee2, tee3, 32, { fittings: [{ id: 'te-direct', count: 1 }], circuit: 'depart' });

  const retours = [retour1, retour2, retour3];
  [tee1, tee2, tee3].forEach((tee, index) => {
    const radTop = node(`Radiateur R${index + 1} (entrée)`, tee.x, 2.6, 0);
    const radBottom = node(`Radiateur R${index + 1} (sortie)`, tee.x, 3.4, 0);
    pipe(tee, radTop, 20, { circuit: 'depart' });
    addLink(project, {
      kind: 'terminal',
      name: `Radiateur R${index + 1}`,
      from: radTop.id,
      to: radBottom.id,
      dn: 20,
      terminal: { designFlow: 0.6, designDrop: 3000, duty: -15000, balancingKv: null, variant: 'radiateur' },
      fittings: [{ id: 'vanne-sphere', count: 2 }],
    });
    pipe(radBottom, retours[index], 20, { circuit: 'retour' });
  });

  pipe(retour3, retour2, 32, { fittings: [{ id: 'te-direct', count: 1 }], circuit: 'retour' });
  pipe(retour2, retour1, 40, { fittings: [{ id: 'te-direct', count: 1 }], circuit: 'retour' });
  pipe(retour1, collecteur, 50, { fittings: [{ id: 'te-direct', count: 1 }], circuit: 'retour' });
  pipe(collecteur, bache, 65, { fittings: [{ id: 'entree-reservoir', count: 1 }], circuit: 'retour' });

  for (const link of project.links) {
    if (link.kind === 'tuyau') {
      link.insulation = { enabled: true, thickness: 0.03, conductivity: 0.04 };
    }
  }
  return project;
}
