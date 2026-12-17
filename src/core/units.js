const KELVIN_OFFSET = 273.15;

function linearFactor(factor) {
  return {
    toSI: (v) => v * factor,
    fromSI: (v) => v / factor,
  };
}

const LENGTH_FT = linearFactor(0.3048);
const DIAMETER_IN = linearFactor(0.0254);

export const UNIT_SYSTEMS = ['SI', 'US'];

export const QUANTITIES = {
  length: {
    si: { label: 'm', ...LENGTH_FT },
    us: { label: 'ft', ...linearFactor(1 / 0.3048) },
  },
  elevation: {
    si: { label: 'm', ...LENGTH_FT },
    us: { label: 'ft', ...linearFactor(1 / 0.3048) },
  },
  smallLength: {
    si: { label: 'mm', ...linearFactor(0.001) },
    us: { label: 'in', ...DIAMETER_IN },
  },
  diameter: {
    si: { label: 'mm', ...linearFactor(0.001) },
    us: { label: 'in', ...DIAMETER_IN },
  },
  roughness: {
    si: { label: 'mm', ...linearFactor(0.001) },
    us: { label: 'in', ...DIAMETER_IN },
  },
  flowVolume: {
    si: { label: 'm³/h', toSI: (v) => v / 3600, fromSI: (v) => v * 3600 },
    us: { label: 'gpm', toSI: (v) => v * 6.30901964e-5, fromSI: (v) => v / 6.30901964e-5 },
  },
  flowMass: {
    si: { label: 'kg/h', toSI: (v) => v / 3600, fromSI: (v) => v * 3600 },
    us: { label: 'lb/h', toSI: (v) => v * 1.2599788e-4, fromSI: (v) => v / 1.2599788e-4 },
  },
  velocity: {
    si: { label: 'm/s', ...linearFactor(1) },
    us: { label: 'ft/s', ...LENGTH_FT },
  },
  pressure: {
    si: { label: 'bar', toSI: (v) => v * 1e5, fromSI: (v) => v / 1e5 },
    us: { label: 'psi', toSI: (v) => v * 6894.757, fromSI: (v) => v / 6894.757 },
  },
  pressureKpa: {
    si: { label: 'kPa', toSI: (v) => v * 1e3, fromSI: (v) => v / 1e3 },
    us: { label: 'psi', toSI: (v) => v * 6894.757, fromSI: (v) => v / 6894.757 },
  },
  head: {
    si: { label: 'mCE', ...linearFactor(1) },
    us: { label: 'ftCE', ...LENGTH_FT },
  },
  temperature: {
    si: { label: '°C', toSI: (v) => v + KELVIN_OFFSET, fromSI: (v) => v - KELVIN_OFFSET },
    us: { label: '°F', toSI: (v) => (v - 32) / 1.8 + KELVIN_OFFSET, fromSI: (v) => (v - KELVIN_OFFSET) * 1.8 + 32 },
  },
  deltaTemperature: {
    si: { label: 'K', ...linearFactor(1) },
    us: { label: '°F', ...linearFactor(1 / 1.8) },
  },
  power: {
    si: { label: 'kW', toSI: (v) => v * 1e3, fromSI: (v) => v / 1e3 },
    us: { label: 'Btu/h', toSI: (v) => v * 0.29307107, fromSI: (v) => v / 0.29307107 },
  },
  stress: {
    si: { label: 'MPa', toSI: (v) => v * 1e6, fromSI: (v) => v / 1e6 },
    us: { label: 'ksi', toSI: (v) => v * 6.894757e6, fromSI: (v) => v / 6.894757e6 },
  },
  force: {
    si: { label: 'N', ...linearFactor(1) },
    us: { label: 'lbf', toSI: (v) => v * 4.4482216, fromSI: (v) => v / 4.4482216 },
  },
  moment: {
    si: { label: 'N·m', ...linearFactor(1) },
    us: { label: 'ft·lb', toSI: (v) => v * 1.3558179, fromSI: (v) => v / 1.3558179 },
  },
  density: {
    si: { label: 'kg/m³', ...linearFactor(1) },
    us: { label: 'lb/ft³', toSI: (v) => v * 16.018463, fromSI: (v) => v / 16.018463 },
  },
  conductivity: {
    si: { label: 'W/(m·K)', ...linearFactor(1) },
    us: { label: 'Btu·in/(h·ft²·°F)', toSI: (v) => v * 0.1442279, fromSI: (v) => v / 0.1442279 },
  },
  viscosity: {
    si: { label: 'mPa·s', ...linearFactor(0.001) },
    us: { label: 'cP', ...linearFactor(0.001) },
  },
  linearExpansion: {
    si: { label: '10⁻⁶/K', ...linearFactor(1e-6) },
    us: { label: '10⁻⁶/°F', ...linearFactor(1e-6 / 1.8) },
  },
  heatFlux: {
    si: { label: 'W/m', ...linearFactor(1) },
    us: { label: 'Btu/(h·ft)', toSI: (v) => v * 0.9610, fromSI: (v) => v / 0.9610 },
  },
  springRate: {
    si: { label: 'N/mm', ...linearFactor(1000) },
    us: { label: 'lb/in', toSI: (v) => v * 175.1268, fromSI: (v) => v / 175.1268 },
  },
  kv: {
    si: { label: 'Kv (m³/h)', ...linearFactor(1) },
    us: { label: 'Cv (US gpm)', ...linearFactor(1) },
  },
};

export const LENGTH_SCALE = 1000;

export function unitLabel(quantity, system = 'SI') {
  const entry = QUANTITIES[quantity];
  if (!entry) throw new Error(`Quantité inconnue : ${quantity}`);
  return (entry[String(system).toLowerCase()] ?? entry.si).label;
}

export function toSI(quantity, value, system = 'SI') {
  const entry = QUANTITIES[quantity];
  if (!entry) throw new Error(`Quantité inconnue : ${quantity}`);
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  return (entry[String(system).toLowerCase()] ?? entry.si).toSI(value);
}

export function fromSI(quantity, value, system = 'SI') {
  const entry = QUANTITIES[quantity];
  if (!entry) throw new Error(`Quantité inconnue : ${quantity}`);
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  return (entry[String(system).toLowerCase()] ?? entry.si).fromSI(value);
}

export function convert(quantity, value, fromSystem, toSystem) {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  return fromSI(quantity, toSI(quantity, value, fromSystem), toSystem);
}

const DIGITS = {
  pressure: 2,
  pressureKpa: 1,
  temperature: 1,
  deltaTemperature: 1,
  velocity: 2,
  flowVolume: 1,
  flowMass: 0,
  power: 2,
  stress: 1,
  force: 0,
  moment: 0,
  density: 1,
  head: 2,
  length: 2,
  elevation: 2,
  smallLength: 1,
  diameter: 1,
  ratio: 2,
};

export function formatValue(quantity, siValue, system = 'SI', digits = null) {
  if (siValue === null || siValue === undefined || Number.isNaN(siValue)) return '—';
  const value = fromSI(quantity, siValue, system);
  const d = digits ?? DIGITS[quantity] ?? 2;
  const rounded = Number(value.toFixed(d));
  return rounded.toLocaleString(system === 'US' ? 'en-US' : 'fr-FR', {
    minimumFractionDigits: Math.min(d, 2),
    maximumFractionDigits: d,
  });
}

export function formatWithUnit(quantity, siValue, system = 'SI', digits = null) {
  return `${formatValue(quantity, siValue, system, digits)} ${unitLabel(quantity, system)}`;
}

export function parseNumber(text) {
  if (typeof text === 'number') return text;
  if (text === null || text === undefined) return NaN;
  const cleaned = String(text).trim().replace(/\s/g, '').replace(',', '.');
  if (cleaned === '') return NaN;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : NaN;
}
