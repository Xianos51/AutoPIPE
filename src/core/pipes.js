export const PIPE_SERIES = {
  'ASME-B36.10': 'ASME B36.10 (Sch 40/80)',
  'EN-10255': 'EN 10255 (acier CVC)',
  'EN-10220': 'EN 10220 / EN 10216-1',
};

export const PIPE_SCHEDULES = {
  'ASME-B36.10': ['Sch40', 'Sch80', 'Sch160', 'XS'],
  'EN-10255': ['Leger', 'Moyen', 'Lourd'],
  'EN-10220': ['EN-S', 'EN-M'],
};

const DN_TABLE = [
  { dn: 6, od: 10.3, 'ASME-B36.10': { Sch40: 1.73, Sch80: 2.41, Sch160: 3.4 }, 'EN-10255': { Leger: 1.8, Moyen: 2.0, Lourd: 2.6 }, 'EN-10220': { 'EN-S': 1.6, 'EN-M': 2.0 } },
  { dn: 8, od: 13.7, 'ASME-B36.10': { Sch40: 2.24, Sch80: 3.02, Sch160: 4.0 } },
  { dn: 10, od: 17.1, 'ASME-B36.10': { Sch40: 2.31, Sch80: 3.2, Sch160: 4.5 }, 'EN-10255': { Leger: 2.0, Moyen: 2.3, Lourd: 2.6 } },
  { dn: 15, od: 21.3, 'ASME-B36.10': { Sch40: 2.77, Sch80: 3.73, Sch160: 4.78, XS: 3.73 }, 'EN-10255': { Leger: 2.35, Moyen: 2.65, Lourd: 3.25 }, 'EN-10220': { 'EN-S': 2.6, 'EN-M': 3.2 } },
  { dn: 20, od: 26.7, 'ASME-B36.10': { Sch40: 2.87, Sch80: 3.91, Sch160: 5.56, XS: 3.91 }, 'EN-10255': { Leger: 2.35, Moyen: 2.65, Lourd: 4.0 }, 'EN-10220': { 'EN-S': 2.6, 'EN-M': 3.2 } },
  { dn: 25, od: 33.4, 'ASME-B36.10': { Sch40: 3.38, Sch80: 4.55, Sch160: 6.35, XS: 4.55 }, 'EN-10255': { Leger: 3.25, Moyen: 3.25, Lourd: 4.0 }, 'EN-10220': { 'EN-S': 3.2, 'EN-M': 4.0 } },
  { dn: 32, od: 42.2, 'ASME-B36.10': { Sch40: 3.56, Sch80: 4.85, Sch160: 6.35, XS: 4.85 }, 'EN-10255': { Leger: 3.25, Moyen: 3.25, Lourd: 4.85 }, 'EN-10220': { 'EN-S': 3.6, 'EN-M': 4.0 } },
  { dn: 40, od: 48.3, 'ASME-B36.10': { Sch40: 3.68, Sch80: 5.08, Sch160: 7.14, XS: 5.08 }, 'EN-10255': { Leger: 3.25, Moyen: 3.25, Lourd: 4.85 }, 'EN-10220': { 'EN-S': 3.6, 'EN-M': 4.0 } },
  { dn: 50, od: 60.3, 'ASME-B36.10': { Sch40: 3.91, Sch80: 5.54, Sch160: 8.74, XS: 5.54 }, 'EN-10255': { Leger: 3.65, Moyen: 3.65, Lourd: 5.08 }, 'EN-10220': { 'EN-S': 4.0, 'EN-M': 5.0 } },
  { dn: 65, od: 73.0, 'ASME-B36.10': { Sch40: 5.16, Sch80: 7.01, Sch160: 9.53 }, 'EN-10255': { Leger: 3.65, Moyen: 4.05, Lourd: 5.08 }, 'EN-10220': { 'EN-S': 4.0, 'EN-M': 5.0 } },
  { dn: 80, od: 88.9, 'ASME-B36.10': { Sch40: 5.49, Sch80: 7.62, Sch160: 11.13, XS: 7.62 }, 'EN-10255': { Leger: 4.05, Moyen: 4.05, Lourd: 5.49 }, 'EN-10220': { 'EN-S': 4.5, 'EN-M': 5.6 } },
  { dn: 100, od: 114.3, 'ASME-B36.10': { Sch40: 6.02, Sch80: 8.56, Sch160: 13.49, XS: 8.56 }, 'EN-10255': { Leger: 4.5, Moyen: 4.5, Lourd: 6.02 }, 'EN-10220': { 'EN-S': 5.0, 'EN-M': 6.3 } },
  { dn: 125, od: 139.7, 'ASME-B36.10': { Sch40: 6.55, Sch80: 9.53, Sch160: 15.88 }, 'EN-10255': { Leger: 4.85, Moyen: 4.85, Lourd: 6.55 }, 'EN-10220': { 'EN-S': 5.6, 'EN-M': 7.1 } },
  { dn: 150, od: 168.3, 'ASME-B36.10': { Sch40: 7.11, Sch80: 10.97, Sch160: 18.26, XS: 10.97 }, 'EN-10255': { Leger: 4.85, Moyen: 4.85, Lourd: 7.11 }, 'EN-10220': { 'EN-S': 6.3, 'EN-M': 8.0 } },
  { dn: 200, od: 219.1, 'ASME-B36.10': { Sch40: 8.18, Sch80: 12.7, Sch160: 20.62 }, 'EN-10255': { Leger: 6.02, Moyen: 6.55, Lourd: 8.18 }, 'EN-10220': { 'EN-S': 7.1, 'EN-M': 8.8 } },
  { dn: 250, od: 273.0, 'ASME-B36.10': { Sch40: 9.27, Sch80: 15.09, Sch160: 25.4 }, 'EN-10220': { 'EN-S': 8.0, 'EN-M': 10.0 } },
  { dn: 300, od: 323.9, 'ASME-B36.10': { Sch40: 10.31, Sch80: 17.48, Sch160: 28.58 }, 'EN-10220': { 'EN-S': 8.8, 'EN-M': 11.0 } },
  { dn: 350, od: 355.6, 'ASME-B36.10': { Sch40: 11.13, Sch80: 19.05, Sch160: 31.75 } },
  { dn: 400, od: 406.4, 'ASME-B36.10': { Sch40: 12.7, Sch80: 21.44, Sch160: 35.71 } },
  { dn: 450, od: 457.0, 'ASME-B36.10': { Sch40: 14.27, Sch80: 23.83, Sch160: 39.67 } },
  { dn: 500, od: 508.0, 'ASME-B36.10': { Sch40: 15.09, Sch80: 26.19, Sch160: 44.45 } },
  { dn: 600, od: 610.0, 'ASME-B36.10': { Sch40: 17.48, Sch80: 30.96, Sch160: 50.01 } },
];

export const STANDARD_DN = DN_TABLE.map((entry) => entry.dn);

export function pipeDimensions(dn, schedule, series = 'ASME-B36.10') {
  const row = DN_TABLE.find((entry) => entry.dn === dn);
  if (!row) return null;
  const scheduleSet = row[series] ?? row['ASME-B36.10'];
  const wallMm = scheduleSet?.[schedule] ?? Object.values(scheduleSet ?? {})[0];
  if (!wallMm) return null;
  return { dn, od: row.od / 1000, wall: wallMm / 1000 };
}

export function schedulesForSeries(series) {
  return PIPE_SCHEDULES[series] ?? PIPE_SCHEDULES['ASME-B36.10'];
}

export function dnFromOd(odMeters) {
  const odMm = odMeters * 1000;
  const row = DN_TABLE.reduce((best, entry) => {
    if (!best) return entry;
    return Math.abs(entry.od - odMm) < Math.abs(best.od - odMm) ? entry : best;
  }, null);
  return row ? row.dn : null;
}

export function dnLabel(dn) {
  return `DN${dn}`;
}

export function nominalDiameterFromArea(areaM2) {
  const odGuess = Math.sqrt((4 * areaM2) / Math.PI) * 1000;
  return dnFromOd(odGuess / 1000);
}
