import { churchillFrictionFactor, reducerLoss } from '../core/friction.js';
import { pipeDimensions } from '../core/pipes.js';
import { getMaterial } from '../core/materials.js';

const REFERENCE_VELOCITY = 0.02;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function quadraticFlow(dP, resistance, referenceFlow) {
  const safeResistance = Math.max(resistance, 1e-30);
  const q0 = Math.max(referenceFlow, 1e-9);
  const dP0 = safeResistance * q0 * q0;
  const magnitude = Math.abs(dP);
  if (magnitude > dP0) {
    return {
      q: Math.sign(dP) * Math.sqrt(magnitude / safeResistance),
      dq: 1 / (2 * Math.sqrt(safeResistance * magnitude)),
    };
  }
  const conductance = 1 / (2 * safeResistance * q0);
  return { q: dP * conductance, dq: conductance };
}

export function saturatedVaporPressure(tempK) {
  const tempC = tempK - 273.15;
  return 611.2 * Math.exp((17.62 * tempC) / (243.12 + tempC));
}

export function linkDimensions(link) {
  const dimensions = pipeDimensions(link.dn, link.schedule, link.series);
  const outer = dimensions?.od ?? 0.06;
  const wall = dimensions?.wall ?? 0.004;
  const inner = Math.max(outer - 2 * wall, 0.002);
  return {
    dn: link.dn,
    outer,
    wall,
    inner,
    area: (Math.PI / 4) * inner * inner,
  };
}

function fittingLossSum(link) {
  let total = 0;
  for (const entry of link.fittings ?? []) {
    const definition = fittingLossFor(entry.id);
    if (definition) total += definition.k * (entry.count ?? 1);
  }
  return total + (link.extraK ?? 0);
}

import { fittingById } from '../core/friction.js';

function fittingLossFor(id) {
  return fittingById(id);
}

function reductionLossFor(link, project) {
  if (link.kind !== 'reduction') return 0;
  const upstream = project.links.find((other) => other.kind === 'tuyau' && other.to === link.from);
  const downstream = project.links.find((other) => other.kind === 'tuyau' && other.from === link.to);
  if (!upstream || !downstream) return 0.5;
  const from = linkDimensions(upstream);
  const to = linkDimensions(downstream);
  return Math.max(reducerLoss(from.inner, to.inner), 0.05);
}

export function pumpCurveParameters(pump) {
  const shutoff = Math.max(Number(pump?.shutoffHead) || 0, 0.01);
  const freeFlow = Math.max(Number(pump?.maxFlow) || 0, 0.01);
  if (Array.isArray(pump?.curve) && pump.curve.length >= 2) {
    const points = pump.curve
      .map((point) => ({ flow: Math.max(0, Number(point.flow) || 0), head: Number(point.head) || 0 }))
      .sort((a, b) => a.flow - b.flow);
    const headAtZero = points[0].head;
    const zeroPoint = points.find((point) => point.head <= 0);
    const freeFlowFromCurve = zeroPoint ? zeroPoint.flow : points[points.length - 1].flow;
    return { shutoffHead: Math.max(headAtZero, 0.01), freeFlow: Math.max(freeFlowFromCurve, 0.01), points };
  }
  return {
    shutoffHead: shutoff,
    freeFlow,
    points: [
      { flow: 0, head: shutoff },
      { flow: freeFlow * 0.25, head: shutoff * 0.9375 },
      { flow: freeFlow * 0.5, head: shutoff * 0.75 },
      { flow: freeFlow * 0.75, head: shutoff * 0.4375 },
      { flow: freeFlow, head: 0 },
    ],
  };
}

export function pumpHeadAt(pump, flowVolume) {
  const { shutoffHead, freeFlow } = pumpCurveParameters(pump);
  const ratio = clamp(flowVolume / freeFlow, 0, 1.4);
  return shutoffHead * (1 - ratio * ratio);
}

export function pumpEfficiencyAt(pump, flowVolume) {
  const { freeFlow } = pumpCurveParameters(pump);
  if (!freeFlow) return Number(pump?.efficiency) || 0.6;
  const ratio = clamp(flowVolume / freeFlow, 0, 1.3);
  const peak = clamp(Number(pump?.efficiency) || 0.6, 0.05, 0.9);
  const shape = 1 - Math.pow((ratio - 0.75) / 0.75, 2) * 0.85;
  return clamp(peak * clamp(shape, 0.1, 1.2), 0.02, 0.95);
}

export function buildElements(project, options) {
  const { nodeIndex, temperatureOf, propertyAt } = options;
  const pumpMode = options.pumpMode ?? 'courbe';
  const elements = [];
  const gravity = project.settings.gravity ?? 9.81;

  for (const link of project.links) {
    const fromIndex = nodeIndex.get(link.from);
    const toIndex = nodeIndex.get(link.to);
    if (fromIndex === undefined || toIndex === undefined) continue;
    const fromNode = project.nodes[fromIndex];
    const toNode = project.nodes[toIndex];
    const dims = linkDimensions(link);
    const material = getMaterial(link.materialId ?? project.settings.defaultMaterialId);
    const meanTemp = 0.5 * (temperatureOf(fromNode.id) + temperatureOf(toNode.id));
    const fluid = propertyAt(meanTemp);
    const rho = fluid.density;
    const area = dims.area;
    const diameter = dims.inner;
    const referenceFlow = rho * area * REFERENCE_VELOCITY;

    const base = {
      id: link.id,
      link,
      kind: link.kind,
      from: fromIndex,
      to: toIndex,
      fromId: fromNode.id,
      toId: toNode.id,
      density: rho,
      viscosity: fluid.viscosity,
      meanTempK: meanTemp,
      area,
      diameter,
      elevationTerm: rho * gravity * (fromNode.z - toNode.z),
      previousFlow: 0,
    };

    if (link.kind === 'tuyau') {
      const length = Math.max(
        link.lengthOverride && link.lengthOverride > 0
          ? link.lengthOverride
          : Math.hypot(toNode.x - fromNode.x, toNode.y - fromNode.y, toNode.z - fromNode.z),
        1e-3,
      );
      const roughness = (link.roughnessOverride ?? material.roughness) / diameter;
      const kMinor = fittingLossSum(link);
      const relativeLength = length / diameter;
      const resistanceOf = (f) => (f * relativeLength + kMinor) / (2 * rho * area * area);
      const referenceReynolds = Math.max((4 * referenceFlow) / (Math.PI * diameter * fluid.viscosity), 0.5);
      base.pipe = { length, relativeLength, roughness, kMinor, diameter };
      base.frictionFactor = churchillFrictionFactor(referenceReynolds, roughness);
      base.flow = (dP) => {
        let f = base.frictionFactor;
        let resistance = resistanceOf(f);
        let result = quadraticFlow(dP, resistance, referenceFlow);
        for (let i = 0; i < 5; i += 1) {
          const reynolds = Math.max((4 * Math.abs(result.q)) / (Math.PI * diameter * fluid.viscosity), referenceReynolds * 0.5);
          const nextF = churchillFrictionFactor(reynolds, roughness);
          const nextResistance = resistanceOf(nextF);
          const next = quadraticFlow(dP, nextResistance, referenceFlow);
          const done = Math.abs(nextF - f) < 1e-5 || Math.abs(next.q - result.q) < 1e-9;
          f = nextF;
          resistance = nextResistance;
          result = next;
          if (done) break;
        }
        base.frictionFactor = f;
        base.previousFlow = result.q;
        return { ...result, resistance, frictionFactor: f };
      };
    } else if (link.kind === 'pompe' && pumpMode === 'debit') {
      const pump = link.pump ?? {};
      const conductance = 5e-2;
      base.pump = { mode: 'debit', ratedHead: Number(pump.shutoffHead) || 0, ratedFlow: Number(pump.maxFlow) || 1 };
      base.flow = (dP) => {
        const q = dP * conductance;
        base.previousFlow = q;
        return { q, dq: conductance };
      };
    } else if (link.kind === 'pompe') {
      const pump = link.pump ?? {};
      const speed = clamp(Number(pump.speedRatio) || 1, 0.1, 2);
      const scaledPump = {
        ...pump,
        shutoffHead: (Number(pump.shutoffHead) || 0) * speed * speed,
        maxFlow: (Number(pump.maxFlow) || 1) * speed,
        curve: Array.isArray(pump.curve)
          ? pump.curve.map((point) => ({ flow: Number(point.flow) * speed, head: Number(point.head) * speed * speed }))
          : undefined,
      };
      const parameters = pumpCurveParameters(scaledPump);
      const shutoffPa = rho * gravity * parameters.shutoffHead;
      const freeFlowMass = (parameters.freeFlow * rho) / 3600;
      base.pump = {
        mode: 'courbe',
        parameters,
        points: parameters.points,
        freeFlowMass,
        shutoffPa,
        speed,
        scaledPump,
        gravity,
        ratedHead: parameters.shutoffHead,
        ratedFlow: parameters.freeFlow,
      };
      const pumpResistance = shutoffPa / (freeFlowMass * freeFlowMass);
      base.pumpResistance = pumpResistance;
      base.flow = (dP) => {
        const ratio = Math.max(1 + dP / shutoffPa, 0);
        if (ratio <= 0) {
          base.previousFlow = 0;
          return { q: 0, dq: 1e-9, head: parameters.shutoffHead, resistance: pumpResistance };
        }
        const root = Math.sqrt(ratio);
        const q = freeFlowMass * root;
        const dq = clamp(freeFlowMass / (2 * Math.max(root, 1e-6) * shutoffPa), 1e-9, 1e2);
        base.previousFlow = q;
        return { q, dq, head: parameters.shutoffHead * (1 - ratio), resistance: pumpResistance };
      };
    } else if (link.kind === 'vanne' || link.kind === 'clapet') {
      const valve = link.valve ?? {};
      const opening = clamp(Number(valve.opening ?? 100) / 100, 0, 1);
      const kvMax = Math.max(Number(valve.kv) || 1, 1e-6);
      const characteristic = valve.characteristic ?? 'lineaire';
      const openingFactor = characteristic === 'egal-pourcentage' ? Math.pow(50, opening - 1) : opening;
      const kvEffective = Math.max(kvMax * openingFactor, kvMax * 1e-4);
      const conductance = (kvEffective * rho) / (3600 * Math.sqrt(1e5));
      const reference = Math.max(conductance * Math.sqrt(1e5) * REFERENCE_VELOCITY * 50, 1e-6);
      const isCheck = link.kind === 'clapet';
      base.valve = { kvMax, kvEffective, opening, characteristic, isCheck };
      const valveResistance = 1 / (conductance * conductance);
      base.flow = (dP) => {
        if (isCheck && dP < 0) {
          base.previousFlow = 0;
          return { q: dP * 1e-9, dq: 1e-9, resistance: 1e12 };
        }
        const result = quadraticFlow(dP, valveResistance, reference);
        base.previousFlow = result.q;
        return { ...result, resistance: valveResistance };
      };
    } else if (link.kind === 'terminal') {
      const terminal = link.terminal ?? {};
      const designFlow = Math.max(Number(terminal.designFlow) || 1, 1e-3);
      const designDrop = Math.max(Number(terminal.designDrop) || 5000, 1);
      const designMass = (designFlow * rho) / 3600;
      let resistance = designDrop / (designMass * designMass);
      if (terminal.balancingKv) {
        const kv = Math.max(Number(terminal.balancingKv), 1e-3);
        const valveConductance = (kv * rho) / (3600 * Math.sqrt(1e5));
        resistance += 1 / (valveConductance * valveConductance);
      }
      base.resistance = resistance;
      base.terminal = terminal;
      base.designMassFlow = designMass;
      base.flow = (dP) => {
        const result = quadraticFlow(dP, resistance, Math.max(designMass * 0.05, 1e-6));
        base.previousFlow = result.q;
        return { ...result, resistance };
      };
    } else if (link.kind === 'echangeur' || link.kind === 'chaudiere') {
      const exchanger = link.exchanger ?? {};
      const designFlow = Math.max(Number(exchanger.designFlow) || 0, 0);
      const designDrop = Math.max(Number(exchanger.designDrop) || 0, 0);
      let resistance;
      if (designFlow > 0 && designDrop > 0) {
        const designMass = (designFlow * rho) / 3600;
        resistance = designDrop / (designMass * designMass);
      } else {
        resistance = 1 / (2 * rho * area * area);
      }
      base.resistance = resistance;
      base.exchanger = exchanger;
      base.flow = (dP) => {
        const result = quadraticFlow(dP, resistance, referenceFlow);
        base.previousFlow = result.q;
        return { ...result, resistance };
      };
    } else {
      const loss = link.loss ?? {};
      let kValue = Number(loss.k ?? 0);
      if (!kValue) kValue = link.kind === 'filtre' ? 2.5 : 1;
      const resistance = (kValue + reductionLossFor(link, project)) / (2 * rho * area * area);
      base.resistance = resistance;
      base.flow = (dP) => {
        const result = quadraticFlow(dP, resistance, referenceFlow);
        base.previousFlow = result.q;
        return { ...result, resistance };
      };
    }

    elements.push(base);
  }
  return elements;
}
