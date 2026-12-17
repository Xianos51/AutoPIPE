export function churchillFrictionFactor(reynolds, relativeRoughness) {
  const re = Math.max(reynolds, 1e-3);
  const rr = Math.max(relativeRoughness, 0);
  const a = Math.pow(-2.457 * Math.log(Math.pow(7 / re, 0.9) + 0.27 * rr), 16);
  const b = Math.pow(37530 / re, 16);
  const term = Math.pow(8 / re, 12) + 1 / Math.pow(a + b, 1.5);
  return 8 * Math.pow(term, 1 / 12);
}

export function colebrookFrictionFactor(reynolds, relativeRoughness) {
  if (reynolds < 2000) return 64 / Math.max(reynolds, 1e-6);
  let f = 0.02;
  for (let i = 0; i < 30; i += 1) {
    const lhs = 1 / Math.sqrt(f);
    const rhs = -2 * Math.log10(relativeRoughness / 3.7 + 2.51 / (reynolds * Math.sqrt(f)));
    const next = 1 / (rhs * rhs);
    if (Math.abs(next - f) < 1e-10) {
      f = next;
      break;
    }
    f = 0.5 * f + 0.5 * next;
  }
  return f;
}

export function hydraulicDiameter(innerDiameter) {
  return innerDiameter;
}

export function velocityFromMassFlow(massFlow, density, area) {
  if (!area || area <= 0) return 0;
  return massFlow / (density * area);
}

export function reynoldsFromMassFlow(massFlow, diameter, viscosity) {
  if (!diameter || viscosity <= 0) return 0;
  return (4 * Math.abs(massFlow)) / (Math.PI * diameter * viscosity);
}

export const FITTING_LIBRARY = [
  { id: 'coude-90-court', label: 'Coude 90° court', k: 0.9, sif: 1.0 },
  { id: 'coude-90-long', label: 'Coude 90° grand rayon (R=1,5D)', k: 0.45, sif: 0.9 },
  { id: 'coude-45', label: 'Coude 45°', k: 0.4, sif: 0.8 },
  { id: 'coude-180', label: 'Coude 180° (retour)', k: 1.5, sif: 1.0 },
  { id: 'te-direct', label: 'Té, passage direct', k: 0.35, sif: 1.0 },
  { id: 'te-branche', label: 'Té, branchement à 90°', k: 1.2, sif: 1.5 },
  { id: 'reduction', label: 'Réduction concentrique', k: 0.5, sif: 1.0 },
  { id: 'elargissement', label: 'Élargissement', k: 0.8, sif: 1.0 },
  { id: 'vanne-opercule', label: 'Vanne à opercule (ouverte)', k: 0.2, sif: 1.0 },
  { id: 'vanne-sphere', label: 'Vanne à sphère (ouverte)', k: 0.05, sif: 1.0 },
  { id: 'clapet', label: 'Clapet anti-retour', k: 2.5, sif: 1.0 },
  { id: 'filtre', label: 'Filtre Y', k: 2.5, sif: 1.0 },
  { id: 'entree-reservoir', label: 'Entrée de réservoir', k: 1.0, sif: 1.0 },
  { id: 'sortie-reservoir', label: 'Sortie de réservoir', k: 0.5, sif: 1.0 },
  { id: 'flexible', label: 'Flexible / compensateur', k: 1.5, sif: 1.0 },
  { id: 'debitmetre', label: 'Débitmètre', k: 0.6, sif: 1.0 },
  { id: 'silencieux', label: 'Silencieux', k: 1.5, sif: 1.0 },
];

export function fittingById(id) {
  return FITTING_LIBRARY.find((fitting) => fitting.id === id) ?? null;
}

export function minorLossCoefficient(fittings = []) {
  let total = 0;
  for (const entry of fittings) {
    const definition = fittingById(entry.id);
    if (!definition) continue;
    total += definition.k * (entry.count ?? 1);
  }
  return total;
}

export function reducerLoss(diameterFrom, diameterTo) {
  if (!diameterFrom || !diameterTo) return 0;
  const ratio = Math.min(diameterFrom, diameterTo) / Math.max(diameterFrom, diameterTo);
  const areaRatio = ratio * ratio;
  if (diameterTo < diameterFrom) return 0.5 * Math.pow(1 - areaRatio, 2) * 2;
  return Math.pow(1 - areaRatio, 2);
}

export function pipeFlowArea(innerDiameter) {
  return (Math.PI / 4) * innerDiameter * innerDiameter;
}
