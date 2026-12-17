function interpolateTable(table, key, tempC) {
  const rows = table.rows;
  const column = table.columns.indexOf(key);
  if (tempC <= rows[0][0]) return rows[0][column];
  const last = rows[rows.length - 1];
  if (tempC >= last[0]) return last[column];
  for (let i = 0; i < rows.length - 1; i += 1) {
    const a = rows[i];
    const b = rows[i + 1];
    if (tempC >= a[0] && tempC <= b[0]) {
      const ratio = (tempC - a[0]) / (b[0] - a[0]);
      return a[column] + (b[column] - a[column]) * ratio;
    }
  }
  return last[column];
}

function fluid(id, label, columns, rows, extra = {}) {
  return { id, label, table: { columns, rows }, ...extra };
}

const WATER = fluid(
  'eau',
  'Eau',
  ['temp', 'density', 'viscosity', 'cp', 'conductivity'],
  [
    [0, 999.8, 1.787, 4.217, 0.561],
    [10, 999.7, 1.307, 4.192, 0.582],
    [20, 998.2, 1.002, 4.182, 0.598],
    [30, 995.6, 0.798, 4.178, 0.615],
    [40, 992.2, 0.653, 4.179, 0.631],
    [50, 988.0, 0.547, 4.181, 0.643],
    [60, 983.2, 0.467, 4.185, 0.653],
    [70, 977.8, 0.404, 4.190, 0.660],
    [80, 971.8, 0.355, 4.197, 0.668],
    [90, 965.3, 0.315, 4.205, 0.673],
    [100, 958.4, 0.282, 4.216, 0.678],
    [120, 943.1, 0.232, 4.250, 0.685],
    [140, 926.1, 0.196, 4.288, 0.684],
    [160, 907.4, 0.170, 4.335, 0.680],
  ],
  { freezingPoint: 0 },
);

const PG30 = fluid(
  'pg30',
  'Eau + 30 % propylène-glycol',
  WATER.table.columns,
  [
    [-20, 1035, 12.0, 3.85, 0.400],
    [-10, 1030, 7.5, 3.90, 0.415],
    [0, 1023, 5.0, 3.95, 0.425],
    [20, 1013, 2.6, 4.00, 0.440],
    [40, 1002, 1.6, 4.05, 0.455],
    [60, 989, 1.15, 4.10, 0.465],
    [80, 975, 0.90, 4.15, 0.470],
    [100, 959, 0.75, 4.20, 0.470],
  ],
  { freezingPoint: -13 },
);

const PG40 = fluid(
  'pg40',
  'Eau + 40 % propylène-glycol',
  WATER.table.columns,
  [
    [-20, 1045, 22.0, 3.80, 0.385],
    [-10, 1040, 13.0, 3.85, 0.400],
    [0, 1033, 8.5, 3.90, 0.410],
    [20, 1022, 4.2, 3.95, 0.425],
    [40, 1010, 2.4, 4.00, 0.440],
    [60, 996, 1.6, 4.05, 0.450],
    [80, 981, 1.2, 4.10, 0.455],
    [100, 965, 0.95, 4.15, 0.455],
  ],
  { freezingPoint: -21 },
);

const EG30 = fluid(
  'eg30',
  'Eau + 30 % éthylène-glycol',
  WATER.table.columns,
  [
    [-20, 1055, 9.0, 3.65, 0.410],
    [0, 1045, 4.2, 3.70, 0.430],
    [20, 1033, 2.2, 3.75, 0.450],
    [40, 1021, 1.4, 3.80, 0.465],
    [60, 1007, 1.0, 3.85, 0.475],
    [80, 992, 0.8, 3.90, 0.480],
    [100, 976, 0.65, 3.95, 0.480],
  ],
  { freezingPoint: -14 },
);

const EG40 = fluid(
  'eg40',
  'Eau + 40 % éthylène-glycol',
  WATER.table.columns,
  [
    [-20, 1070, 15.0, 3.55, 0.395],
    [0, 1060, 7.0, 3.60, 0.415],
    [20, 1048, 3.6, 3.65, 0.435],
    [40, 1035, 2.1, 3.70, 0.450],
    [60, 1020, 1.45, 3.75, 0.460],
    [80, 1005, 1.05, 3.80, 0.465],
    [100, 988, 0.85, 3.85, 0.465],
  ],
  { freezingPoint: -24 },
);

export const FLUIDS = [WATER, PG30, PG40, EG30, EG40];

export const CUSTOM_FLUID_ID = 'personnalise';

export function fluidOptions() {
  return [
    ...FLUIDS.map((entry) => ({ value: entry.id, label: entry.label })),
    { value: CUSTOM_FLUID_ID, label: 'Fluide personnalisé' },
  ];
}

export function getFluid(id) {
  return FLUIDS.find((entry) => entry.id === id) ?? WATER;
}

export function fluidProperties(fluidSpec, tempK) {
  const tempC = tempK - 273.15;
  if (fluidSpec?.id === CUSTOM_FLUID_ID || fluidSpec?.custom) {
    const custom = fluidSpec.custom ?? {};
    return {
      density: custom.density ?? 1000,
      viscosity: custom.viscosity ?? 1e-3,
      cp: custom.cp ?? 4180,
      conductivity: custom.conductivity ?? 0.6,
      tempC,
    };
  }
  const definition = getFluid(fluidSpec?.id);
  return {
    density: interpolateTable(definition.table, 'density', tempC),
    viscosity: interpolateTable(definition.table, 'viscosity', tempC) * 1e-3,
    cp: interpolateTable(definition.table, 'cp', tempC) * 1000,
    conductivity: interpolateTable(definition.table, 'conductivity', tempC),
    tempC,
    freezingPoint: definition.freezingPoint ?? null,
  };
}

export function freezingPointOf(fluidSpec) {
  if (fluidSpec?.id === CUSTOM_FLUID_ID) return null;
  return getFluid(fluidSpec?.id).freezingPoint ?? null;
}
