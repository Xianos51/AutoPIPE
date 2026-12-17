const STEEL_MODULUS = 203e9;

function stressAt(table, tempC) {
  if (!table || table.length === 0) return null;
  if (tempC <= table[0][0]) return table[0][1] * 1e6;
  const last = table[table.length - 1];
  if (tempC >= last[0]) return last[1] * 1e6;
  for (let i = 0; i < table.length - 1; i += 1) {
    const [t0, s0] = table[i];
    const [t1, s1] = table[i + 1];
    if (tempC >= t0 && tempC <= t1) {
      const ratio = (tempC - t0) / (t1 - t0);
      return (s0 + (s1 - s0) * ratio) * 1e6;
    }
  }
  return last[1] * 1e6;
}

export const MATERIALS = [
  {
    id: 'A106-B',
    label: 'Acier carbone ASTM A106 Gr. B',
    standard: 'ASME B31.3 Tab. A-1',
    informative: false,
    density: 7850,
    modulus: STEEL_MODULUS,
    alpha: 12.0e-6,
    yCoefficient: 0.4,
    weldJoint: 1.0,
    roughness: 46e-6,
    corrosionAllowance: 1.0e-3,
    allowable: [
      [20, 137.9], [100, 137.9], [150, 137.9], [200, 137.9],
      [250, 134.5], [300, 130.3], [350, 126.2], [400, 120.7], [450, 113.8],
    ],
  },
  {
    id: 'A53-B',
    label: 'Acier carbone ASTM A53 Gr. B',
    standard: 'ASME B31.3 Tab. A-1',
    informative: false,
    density: 7850,
    modulus: STEEL_MODULUS,
    alpha: 12.0e-6,
    yCoefficient: 0.4,
    weldJoint: 0.85,
    roughness: 46e-6,
    corrosionAllowance: 1.0e-3,
    allowable: [
      [20, 137.9], [100, 137.9], [150, 137.9], [200, 137.9],
      [250, 134.5], [300, 130.3], [350, 126.2], [400, 120.7],
    ],
  },
  {
    id: 'A333-6',
    label: 'Acier basse température ASTM A333 Gr. 6',
    standard: 'ASME B31.3 Tab. A-1',
    informative: false,
    density: 7850,
    modulus: STEEL_MODULUS,
    alpha: 12.0e-6,
    yCoefficient: 0.4,
    weldJoint: 1.0,
    roughness: 46e-6,
    corrosionAllowance: 1.0e-3,
    allowable: [[20, 137.9], [100, 137.9], [200, 137.9], [300, 130.3], [400, 120.7]],
  },
  {
    id: 'TP304L',
    label: 'Inox austénitique ASTM A312 TP304L',
    standard: 'ASME B31.3 Tab. A-1',
    informative: false,
    density: 7900,
    modulus: 195e9,
    alpha: 16.5e-6,
    yCoefficient: 0.4,
    weldJoint: 0.85,
    roughness: 15e-6,
    corrosionAllowance: 0,
    allowable: [
      [20, 115.0], [100, 110.0], [150, 103.0], [200, 95.0],
      [250, 89.0], [300, 86.0], [350, 84.0], [400, 83.0],
    ],
  },
  {
    id: 'TP316L',
    label: 'Inox austénitique ASTM A312 TP316L',
    standard: 'ASME B31.3 Tab. A-1',
    informative: false,
    density: 7980,
    modulus: 195e9,
    alpha: 16.0e-6,
    yCoefficient: 0.4,
    weldJoint: 0.85,
    roughness: 15e-6,
    corrosionAllowance: 0,
    allowable: [
      [20, 120.0], [100, 115.0], [150, 108.0], [200, 100.0],
      [250, 94.0], [300, 91.0], [350, 89.0], [400, 88.0],
    ],
  },
  {
    id: 'CU-R250',
    label: 'Cuivre écroui EN 1057 R250',
    standard: 'EN 1057 (hors B31.3)',
    informative: true,
    density: 8900,
    modulus: 110e9,
    alpha: 16.6e-6,
    yCoefficient: 0.4,
    weldJoint: 1.0,
    roughness: 1.5e-6,
    corrosionAllowance: 0,
    allowable: [[20, 41.0], [100, 38.0], [150, 34.0]],
  },
  {
    id: 'PPR-PN20',
    label: 'Polypropylène PPR PN20',
    standard: 'EN ISO 15874 (hors B31.3)',
    informative: true,
    density: 910,
    modulus: 1.5e9,
    alpha: 150e-6,
    yCoefficient: 0.4,
    weldJoint: 1.0,
    roughness: 7e-6,
    corrosionAllowance: 0,
    allowable: [[20, 5.0], [60, 4.0], [80, 3.2], [95, 2.6]],
  },
  {
    id: 'PE100-SDR11',
    label: 'Polyéthylène PE100 SDR11',
    standard: 'EN 12201 (hors B31.3)',
    informative: true,
    density: 960,
    modulus: 1.0e9,
    alpha: 200e-6,
    yCoefficient: 0.4,
    weldJoint: 1.0,
    roughness: 7e-6,
    corrosionAllowance: 0,
    allowable: [[20, 6.4], [40, 4.8], [60, 3.4]],
  },
];

export function getMaterial(id) {
  return MATERIALS.find((material) => material.id === id) ?? MATERIALS[0];
}

export function allowableStress(materialId, tempC) {
  const material = getMaterial(materialId);
  return stressAt(material.allowable, tempC);
}

export function elasticModulusAt(materialId, tempC) {
  const material = getMaterial(materialId);
  const base = material.modulus;
  if (material.informative) return base;
  if (tempC <= 20) return base;
  const drop = material.id.startsWith('TP') ? 0.00022 : 0.00020;
  return base * Math.max(0.75, 1 - drop * (tempC - 20));
}

export function shearModulusAt(materialId, tempC) {
  return elasticModulusAt(materialId, tempC) / 2.6;
}

export function thermalStrain(materialId, tempOperatingK, tempInstallK) {
  const material = getMaterial(materialId);
  return material.alpha * (tempOperatingK - tempInstallK);
}

export function materialOptions() {
  return MATERIALS.map((material) => ({
    value: material.id,
    label: material.label,
    informative: material.informative,
  }));
}
