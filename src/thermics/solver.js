const KELVIN = 273.15;
const INSIDE_CONVECTION = 350;
const OUTSIDE_CONVECTION = 9;

export function pipeHeatLossCoefficient(link, dimensions, properties, ambientK) {
  const insulation = link.insulation;
  const innerRadius = dimensions.inner / 2;
  let radius = dimensions.outer / 2;
  let resistance = 1 / (INSIDE_CONVECTION * 2 * Math.PI * innerRadius);

  if (insulation?.enabled && insulation.thickness > 0 && insulation.conductivity > 0) {
    const outerRadius = radius + insulation.thickness;
    resistance += Math.log(outerRadius / radius) / (2 * Math.PI * insulation.conductivity);
    radius = outerRadius;
  }

  resistance += 1 / (OUTSIDE_CONVECTION * 2 * Math.PI * radius);
  return 1 / resistance;
}

export function freeConvectionInside(diameter, reynolds, prandtl) {
  if (reynolds > 2300) {
    const nusselt = 0.023 * Math.pow(reynolds, 0.8) * Math.pow(prandtl, 0.4);
    return (nusselt * 0.6) / diameter;
  }
  const nusselt = 3.66;
  return (nusselt * 0.6) / diameter;
}

function enthalpyRate(massFlow, cp) {
  return Math.abs(massFlow) * cp;
}

export function solveThermal(project, hydraulic, options = {}) {
  const settings = project.settings;
  const nodesById = new Map(project.nodes.map((node) => [node.id, node]));
  if (!hydraulic?.converged) {
    return { converged: false, error: 'Le calcul thermique nécessite une solution hydraulique convergée.', nodeTemperatures: new Map(), links: new Map() };
  }

  const propertyAt = hydraulic.propertyAt;
  const links = project.links.filter((link) => hydraulic.links.has(link.id));
  const nodeTemperatures = new Map();
  const fixedTemperature = new Map();

  for (const node of project.nodes) {
    const base = node.temperature ?? settings.fluidTemperature;
    nodeTemperatures.set(node.id, base);
    if (node.temperature !== null && node.temperature !== undefined) fixedTemperature.set(node.id, node.temperature);
  }
  for (const node of project.nodes) {
    if (fixedTemperature.has(node.id)) continue;
    const incoming = links.filter((link) => {
      const result = hydraulic.links.get(link.id);
      return (link.to === node.id && result.massFlow > 0) || (link.from === node.id && result.massFlow < 0);
    });
    if (incoming.length > 0) {
      const reference = nodesById.get(incoming[0].from === node.id ? incoming[0].to : incoming[0].from);
      if (reference?.temperature) nodeTemperatures.set(node.id, reference.temperature);
    }
  }

  const linkResults = new Map();
  let converged = false;
  let iterations = 0;

  for (let iteration = 0; iteration < 400; iteration += 1) {
    iterations = iteration + 1;
    let maxChange = 0;

    for (const link of links) {
      const result = hydraulic.links.get(link.id);
      const upstreamId = result.massFlow >= 0 ? link.from : link.to;
      const downstreamId = result.massFlow >= 0 ? link.to : link.from;
      const upstreamTemperature = nodeTemperatures.get(upstreamId) ?? settings.fluidTemperature;
      const massFlow = Math.abs(result.massFlow);
      const properties = propertyAt(upstreamTemperature);
      const cp = properties.cp;

      let outletTemperature = upstreamTemperature;
      let heatLoss = 0;

      if (link.kind === 'tuyau') {
        const dimensions = { inner: result.diameter, outer: result.diameter };
        const outerDiameter = Math.max(result.diameter, project.links.length ? dimensions.outer : result.diameter);
        const coefficient = pipeHeatLossCoefficient(
          link,
          { inner: result.diameter, outer: result.diameter },
          properties,
          settings.ambientTemperature,
        );
        const ambient = link.ambientTemperature ?? settings.ambientTemperature;
        const length = result.length ?? 0;
        if (massFlow > 1e-6 && length > 0) {
          const capacity = massFlow * cp;
          const ua = coefficient * length;
          outletTemperature = ambient + (upstreamTemperature - ambient) * Math.exp(-ua / capacity);
          heatLoss = capacity * (upstreamTemperature - outletTemperature);
        } else {
          outletTemperature = upstreamTemperature;
        }
      } else if (link.kind === 'echangeur' || link.kind === 'chaudiere') {
        const duty = Number(link.exchanger?.duty) || 0;
        if (massFlow > 1e-6) {
          outletTemperature = upstreamTemperature + duty / (massFlow * cp);
          heatLoss = -duty;
        }
      } else if (link.kind === 'terminal') {
        const duty = Number(link.terminal?.duty) || 0;
        if (massFlow > 1e-6) {
          outletTemperature = upstreamTemperature + duty / (massFlow * cp);
          heatLoss = -duty;
        }
      } else if (link.kind === 'pompe') {
        const shaft = result.shaftPower ?? 0;
        const efficiency = result.pumpEfficiency ?? 0.6;
        const losses = shaft * (1 - efficiency);
        if (massFlow > 1e-6) {
          outletTemperature = upstreamTemperature + losses / (massFlow * cp);
          heatLoss = -losses;
        }
        linkResults.set(link.id, { outletTemperature, heatLoss, upstreamTemperature });
        continue;
      }

      linkResults.set(link.id, {
        outletTemperature,
        downstreamId,
        upstreamId,
        heatLoss,
        upstreamTemperature,
        heatFlux: result.length ? heatLoss / result.length : null,
      });
    }

    for (const node of project.nodes) {
      if (fixedTemperature.has(node.id)) continue;
      const contributions = [];
      for (const link of links) {
        const result = hydraulic.links.get(link.id);
        const thermal = linkResults.get(link.id);
        if (!thermal) continue;
        const arrivesAtNode = (result.massFlow > 0 && link.to === node.id) || (result.massFlow < 0 && link.from === node.id);
        if (!arrivesAtNode) continue;
        const massFlow = Math.abs(result.massFlow);
        if (massFlow < 1e-7) continue;
        const properties = propertyAt(thermal.outletTemperature);
        contributions.push({ massFlow, cp: properties.cp, temperature: thermal.outletTemperature });
      }

      let mixed = nodeTemperatures.get(node.id) ?? settings.fluidTemperature;
      const totalCapacity = contributions.reduce((sum, entry) => sum + enthalpyRate(entry.massFlow, entry.cp), 0);
      if (totalCapacity > 1e-6) {
        mixed = contributions.reduce((sum, entry) => sum + entry.temperature * enthalpyRate(entry.massFlow, entry.cp), 0) / totalCapacity;
      }

      const heat = Number(node.heatFlow) || 0;
      if (heat !== 0 && totalCapacity > 1e-6) {
        mixed += heat / totalCapacity;
      }

      const previous = nodeTemperatures.get(node.id) ?? mixed;
      const relaxed = previous + 0.7 * (mixed - previous);
      maxChange = Math.max(maxChange, Math.abs(relaxed - previous));
      nodeTemperatures.set(node.id, relaxed);
    }

    if (maxChange < 1e-3) {
      converged = true;
      break;
    }
  }

  const decoratedLinks = new Map();
  for (const [id, value] of linkResults) {
    const result = hydraulic.links.get(id);
    const properties = propertyAt(value.outletTemperature ?? settings.fluidTemperature);
    decoratedLinks.set(id, {
      ...value,
      deltaT: (value.outletTemperature ?? 0) - (value.upstreamTemperature ?? 0),
      capacity: Math.abs(result.massFlow) * properties.cp,
    });
  }

  let totalHeatLoss = 0;
  let suppliedHeat = 0;
  let deliveredHeat = 0;
  for (const link of project.links) {
    const entry = decoratedLinks.get(link.id);
    if (!entry) continue;
    if (link.kind === 'tuyau') totalHeatLoss += Math.max(entry.heatLoss, 0);
    if (link.kind === 'echangeur' || link.kind === 'chaudiere') suppliedHeat += Math.max(Number(link.exchanger?.duty) || 0, 0);
    if (link.kind === 'terminal') deliveredHeat += Math.abs(Number(link.terminal?.duty) || 0);
  }

  return {
    converged,
    iterations,
    nodeTemperatures,
    links: decoratedLinks,
    totalHeatLoss,
    totalHeatGain: suppliedHeat,
    suppliedHeat,
    deliveredHeat,
  };
}

export function celsius(kelvin) {
  return kelvin - KELVIN;
}

export function kelvin(celsiusValue) {
  return celsiusValue + KELVIN;
}
