import { solveLinearSystem } from '../core/linalg.js';
import { elasticModulusAt, shearModulusAt, getMaterial } from '../core/materials.js';
import { linkDimensions } from '../hydraulics/elements.js';
import { supportSpacingDefault, supportStationsFor } from '../model/network.js';

const EPSILON = 1e-9;

export const SUPPORT_DOF = {
  ancre: [1, 1, 1, 1, 1, 1],
  guide: [1, 1, 0, 0, 0, 0],
  butee: [1, 0, 0, 0, 0, 0],
  patin: [0, 0, 1, 0, 0, 0],
  suspendu: [0, 0, 1, 0, 0, 0],
  ressort: [0, 0, 0, 0, 0, 0],
};

function unit(vector) {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  if (length < EPSILON) return [1, 0, 0];
  return [vector[0] / length, vector[1] / length, vector[2] / length];
}

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function localAxes(from, to) {
  const ex = unit([to[0] - from[0], to[1] - from[1], to[2] - from[2]]);
  const reference = Math.abs(dot(ex, [0, 0, 1])) > 0.98 ? [1, 0, 0] : [0, 0, 1];
  const ez = unit(cross(ex, reference));
  const ey = cross(ez, ex);
  return [ex, ey, ez];
}

export function beamStiffnessLocal(length, E, G, area, inertia, torsionConstant) {
  const k = Array.from({ length: 12 }, () => new Float64Array(12));
  const l2 = length * length;
  const l3 = l2 * length;
  const ea = (E * area) / length;
  const gj = (G * torsionConstant) / length;
  const bz = (12 * E * inertia) / l3;
  const cz = (6 * E * inertia) / l2;
  const dz = (4 * E * inertia) / length;
  const ez2 = (2 * E * inertia) / length;

  k[0][0] = ea;
  k[0][6] = -ea;
  k[6][0] = -ea;
  k[6][6] = ea;

  k[3][3] = gj;
  k[3][9] = -gj;
  k[9][3] = -gj;
  k[9][9] = gj;

  k[1][1] = bz;
  k[1][5] = cz;
  k[1][7] = -bz;
  k[1][11] = cz;
  k[5][1] = cz;
  k[5][5] = dz;
  k[5][7] = -cz;
  k[5][11] = ez2;
  k[7][1] = -bz;
  k[7][5] = -cz;
  k[7][7] = bz;
  k[7][11] = -cz;
  k[11][1] = cz;
  k[11][5] = ez2;
  k[11][7] = -cz;
  k[11][11] = dz;

  k[2][2] = bz;
  k[2][4] = -cz;
  k[2][8] = -bz;
  k[2][10] = -cz;
  k[4][2] = -cz;
  k[4][4] = dz;
  k[4][8] = cz;
  k[4][10] = ez2;
  k[8][2] = -bz;
  k[8][4] = cz;
  k[8][8] = bz;
  k[8][10] = cz;
  k[10][2] = -cz;
  k[10][4] = ez2;
  k[10][8] = cz;
  k[10][10] = dz;

  return k;
}

function transformation(axes) {
  const [ex, ey, ez] = axes;
  return [
    [ex[0], ex[1], ex[2]],
    [ey[0], ey[1], ey[2]],
    [ez[0], ez[1], ez[2]],
  ];
}

function transformVectorToLocal(matrix, vector) {
  return [
    matrix[0][0] * vector[0] + matrix[0][1] * vector[1] + matrix[0][2] * vector[2],
    matrix[1][0] * vector[0] + matrix[1][1] * vector[1] + matrix[1][2] * vector[2],
    matrix[2][0] * vector[0] + matrix[2][1] * vector[1] + matrix[2][2] * vector[2],
  ];
}

function transformVectorToGlobal(matrix, vector) {
  return [
    matrix[0][0] * vector[0] + matrix[1][0] * vector[1] + matrix[2][0] * vector[2],
    matrix[0][1] * vector[0] + matrix[1][1] * vector[1] + matrix[2][1] * vector[2],
    matrix[0][2] * vector[0] + matrix[1][2] * vector[1] + matrix[2][2] * vector[2],
  ];
}

export function insulationMass(link) {
  const insulation = link.insulation;
  if (!insulation?.enabled || !insulation.thickness) return 0;
  const dimensions = linkDimensions(link);
  const outerRadius = dimensions.outer / 2;
  const insulatedRadius = outerRadius + insulation.thickness;
  const volume = Math.PI * (insulatedRadius * insulatedRadius - outerRadius * outerRadius);
  return volume * 90;
}

export function pipeLinearWeight(link, density) {
  const fluidDensity = link.fluidDensity ?? 0;
  const dimensions = linkDimensions(link);
  const metalArea = (Math.PI / 4) * (dimensions.outer * dimensions.outer - dimensions.inner * dimensions.inner);
  const fluidArea = (Math.PI / 4) * dimensions.inner * dimensions.inner;
  const metal = metalArea * density;
  const fluid = fluidArea * fluidDensity;
  return metal + fluid + insulationMass(link);
}

export function buildFrame(project, options = {}) {
  const settings = project.settings;
  const supportPlacement = {
    auto: options.autoSupports ?? settings.autoSupportSpacing ?? true,
    autoSupports: [],
    autoAnchors: [],
  };
  const fluidDensity = options.fluidDensity ?? 1000;
  const installationTemperature = settings.installationTemperature;
  const nodesArray = [];
  const nodeIndexByKey = new Map();
  const elements = [];
  const pipeSegments = new Map();
  const warnings = [];

  const addFrameNode = (key, node) => {
    if (nodeIndexByKey.has(key)) return nodeIndexByKey.get(key);
    const index = nodesArray.length;
    nodesArray.push({ key, ...node, restraints: [0, 0, 0, 0, 0, 0], springs: [0, 0, 0, 0, 0, 0], supports: [] });
    nodeIndexByKey.set(key, index);
    return index;
  };

  for (const node of project.nodes) {
    const index = addFrameNode(`n:${node.id}`, {
      schematicId: node.id,
      position: [node.x, node.y, node.z],
      linkId: null,
      station: null,
    });
    const frameNode = nodesArray[index];
    for (const link of project.links) {
      for (const support of link.supports ?? []) {
        const station = Number(support.station);
        if (station === 0 && link.from === node.id) frameNode.supports.push({ ...support, linkId: link.id });
        if (station === 1 && link.to === node.id) frameNode.supports.push({ ...support, linkId: link.id });
      }
    }
  }

  const schematicNodes = new Map(project.nodes.map((node) => [node.id, node]));

  for (const link of project.links) {
    const from = schematicNodes.get(link.from);
    const to = schematicNodes.get(link.to);
    if (!from || !to) continue;
    const fromIndex = nodeIndexByKey.get(`n:${from.id}`);
    const toIndex = nodeIndexByKey.get(`n:${to.id}`);
    const length = Math.max(
      link.lengthOverride && link.lengthOverride > 0
        ? link.lengthOverride
        : Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z),
      1e-3,
    );

    if (link.kind !== 'tuyau') {
      const reference = linkDimensions(link);
      elements.push({
        linkId: link.id,
        kind: 'rigid',
        a: fromIndex,
        b: toIndex,
        length,
        area: reference.area * 4,
        inertia: Math.PI * Math.pow(reference.outer / 2, 4) / 4,
        torsionConstant: Math.PI * Math.pow(reference.outer / 2, 4) / 2,
        modulus: 2e11,
        shear: 7.7e10,
        alpha: 0,
        deltaT: 0,
        weight: 0,
        pressureThrust: 0,
        sectionModulus: Math.PI * Math.pow(reference.outer / 2, 3) / 4,
        outerDiameter: reference.outer,
      });
      continue;
    }

    const dimensions = linkDimensions(link);
    const material = getMaterial(link.materialId ?? settings.defaultMaterialId);
    const designTemperature = link.designTemperature ?? settings.designTemperature;
    const modulus = elasticModulusAt(material.id, designTemperature - 273.15);
    const shear = shearModulusAt(material.id, designTemperature - 273.15);
    const inertia = (Math.PI / 64) * (Math.pow(dimensions.outer, 4) - Math.pow(dimensions.inner, 4));
    const torsionConstant = (Math.PI / 32) * (Math.pow(dimensions.outer, 4) - Math.pow(dimensions.inner, 4));
    const recommendedSpacing = supportSpacingDefault(link.dn);
    const declaredSupports = (link.supports ?? []).filter((support) => Number(support.station) > 0 && Number(support.station) < 1);
    const supports = declaredSupports.map((support) => ({ ...support }));
    if (supportPlacement.auto && declaredSupports.length === 0) {
      const automatic = supportStationsFor(link, project, length);
      for (const station of automatic) supports.push({ station, type: 'patin', auto: true });
      if (automatic.length > 0) supportPlacement.autoSupports.push({ linkId: link.id, count: automatic.length, spacing: recommendedSpacing });
    }
    const stations = new Set([0, 1]);
    for (const support of supports) stations.add(Number(support.station));
    const subdivisions = Math.max(1, Math.ceil(length / Math.max(2.5, recommendedSpacing)));
    for (let i = 1; i < subdivisions; i += 1) stations.add(i / subdivisions);
    const ordered = [...stations].filter((value) => value >= 0 && value <= 1).sort((a, b) => a - b);
    const unique = ordered.filter((value, index) => index === 0 || value - ordered[index - 1] > 1e-4);
    const linearWeight = pipeLinearWeight({ ...link, fluidDensity }, material.density);
    const designPressure = link.designPressure ?? settings.designPressure;
    const segments = [];

    for (let i = 0; i < unique.length - 1; i += 1) {
      const startStation = unique[i];
      const endStation = unique[i + 1];
      const startIndex =
        i === 0
          ? fromIndex
          : addFrameNode(`p:${link.id}:${startStation.toFixed(5)}`, {
              schematicId: null,
              position: [
                from.x + (to.x - from.x) * startStation,
                from.y + (to.y - from.y) * startStation,
                from.z + (to.z - from.z) * startStation,
              ],
              linkId: link.id,
              station: startStation,
            });
      const endIndex =
        i === unique.length - 2
          ? toIndex
          : addFrameNode(`p:${link.id}:${endStation.toFixed(5)}`, {
              schematicId: null,
              position: [
                from.x + (to.x - from.x) * endStation,
                from.y + (to.y - from.y) * endStation,
                from.z + (to.z - from.z) * endStation,
              ],
              linkId: link.id,
              station: endStation,
            });
      for (const support of supports) {
        if (Math.abs(support.station - startStation) < 1e-4) {
          nodesArray[startIndex].supports.push({ ...support, linkId: link.id });
        }
        if (Math.abs(support.station - endStation) < 1e-4) {
          nodesArray[endIndex].supports.push({ ...support, linkId: link.id });
        }
      }
      const segmentLength = length * (endStation - startStation);
      elements.push({
        linkId: link.id,
        kind: 'pipe',
        a: startIndex,
        b: endIndex,
        length: segmentLength,
        area: (Math.PI / 4) * (dimensions.outer * dimensions.outer - dimensions.inner * dimensions.inner),
        inertia,
        torsionConstant,
        modulus,
        shear,
        alpha: material.alpha,
        deltaT: designTemperature - installationTemperature,
        weight: linearWeight,
        pressure: designPressure,
        pressureThrust: designPressure * (Math.PI / 4) * dimensions.inner * dimensions.inner,
        outerDiameter: dimensions.outer,
        innerDiameter: dimensions.inner,
        wall: dimensions.wall,
        sectionModulus: (2 * inertia) / dimensions.outer,
        material,
        station: startStation,
      });
      segments.push(elements.length - 1);
    }
    pipeSegments.set(link.id, segments);
  }

  for (let i = 0; i < nodesArray.length; i += 1) {
    const node = nodesArray[i];
    const incident = elements.filter((element) => element.a === i || element.b === i);
    if (incident.length === 1) {
      node.terminal = true;
    }
    if (incident.length === 0) {
      warnings.push({ code: 'NOEUD_ISOLE', message: `Le point ${node.schematicId ?? node.key} n’est relié à aucun élément.` });
    }
  }

  if (supportPlacement.auto) {
    const parent = nodesArray.map((_, index) => index);
    const find = (index) => {
      let current = index;
      while (parent[current] !== current) {
        parent[current] = parent[parent[current]];
        current = parent[current];
      }
      return current;
    };
    const union = (a, b) => {
      const rootA = find(a);
      const rootB = find(b);
      if (rootA !== rootB) parent[rootB] = rootA;
    };
    for (const element of elements) union(element.a, element.b);
    const components = new Map();
    nodesArray.forEach((node, index) => {
      const root = find(index);
      if (!components.has(root)) components.set(root, []);
      components.get(root).push(index);
    });
    for (const [, members] of components) {
      const hasAnchor = members.some((index) => nodesArray[index].supports.some((support) => support.type === 'ancre'));
      if (hasAnchor) continue;
      const candidate = members.find((index) => nodesArray[index].schematicId) ?? members[0];
      nodesArray[candidate].supports.push({ type: 'ancre', station: 0, linkId: null, auto: true });
      supportPlacement.autoAnchors.push(nodesArray[candidate].schematicId ?? nodesArray[candidate].key);
    }
  }

  return { nodes: nodesArray, elements, pipeSegments, warnings, fluidDensity, supportPlacement };
}

function applySupports(frame) {
  for (const node of frame.nodes) {
    for (const support of node.supports) {
      const dof = SUPPORT_DOF[support.type] ?? SUPPORT_DOF.patin;
      for (let k = 0; k < 6; k += 1) {
        if (dof[k]) node.restraints[k] = 1;
      }
      if (support.type === 'ressort' && support.springRate) {
        node.springs[2] = Math.max(Number(support.springRate) || 0, 0);
      }
    }
  }
  const grounded = frame.nodes.map((node) => node.restraints.some((value) => value === 1) || node.springs[2] > 0);
  return { grounded };
}

export function solveFrame(project, options = {}) {
  const frame = buildFrame(project, options);
  const settings = project.settings;
  const nodeCount = frame.nodes.length;
  const dofCount = nodeCount * 6;
  if (nodeCount === 0) return { error: 'Aucun élément de tuyauterie à analyser.', frame };
  if (dofCount > 2400) {
    return { error: `Modèle trop volumineux pour l’analyse de flexibilité intégrée (${dofCount} degrés de liberté, limite 2400).`, frame };
  }

  applySupports(frame);
  const global = Array.from({ length: dofCount }, () => new Float64Array(dofCount));
  const groundedStiffness = 1e-2;

  for (const element of frame.elements) {
    const fromNode = frame.nodes[element.a];
    const toNode = frame.nodes[element.b];
    const axes = localAxes(fromNode.position, toNode.position);
    const stiffness = beamStiffnessLocal(element.length, element.modulus, element.shear, element.area, element.inertia, element.torsionConstant);
    const matrix = transformation(axes);
    const t = Array.from({ length: 12 }, () => new Float64Array(12));
    for (let block = 0; block < 4; block += 1) {
      for (let i = 0; i < 3; i += 1) {
        for (let j = 0; j < 3; j += 1) t[block * 3 + i][block * 3 + j] = matrix[i][j];
      }
    }
    const temp = Array.from({ length: 12 }, () => new Float64Array(12));
    for (let i = 0; i < 12; i += 1) {
      for (let j = 0; j < 12; j += 1) {
        let sum = 0;
        for (let k = 0; k < 12; k += 1) sum += stiffness[i][k] * t[k][j];
        temp[i][j] = sum;
      }
    }
    const globalStiffness = Array.from({ length: 12 }, () => new Float64Array(12));
    for (let i = 0; i < 12; i += 1) {
      for (let j = 0; j < 12; j += 1) {
        let sum = 0;
        for (let k = 0; k < 12; k += 1) sum += t[k][i] * temp[k][j];
        globalStiffness[i][j] = sum;
      }
    }
    element.localStiffness = stiffness;
    element.axes = axes;
    element.transform = t;

    const map = [element.a * 6, element.a * 6 + 1, element.a * 6 + 2, element.a * 6 + 3, element.a * 6 + 4, element.a * 6 + 5, element.b * 6, element.b * 6 + 1, element.b * 6 + 2, element.b * 6 + 3, element.b * 6 + 4, element.b * 6 + 5];
    element.dofMap = map;
    for (let i = 0; i < 12; i += 1) {
      for (let j = 0; j < 12; j += 1) global[map[i]][map[j]] += globalStiffness[i][j];
    }
  }

  for (let node = 0; node < nodeCount; node += 1) {
    for (let k = 0; k < 6; k += 1) {
      const index = node * 6 + k;
      global[index][index] += groundedStiffness;
    }
  }

  const loadVectors = { weight: new Float64Array(dofCount), thermal: new Float64Array(dofCount), pressure: new Float64Array(dofCount) };
  const gravity = settings.gravity ?? 9.81;

  for (const element of frame.elements) {
    const map = element.dofMap;
    const axes = element.axes;
    const t = element.transform;
    if (element.weight > 0) {
      const distributed = transformVectorToLocal(t, [0, 0, -element.weight * gravity]);
      const local = new Float64Array(12);
      const length = element.length;
      local[1] = (distributed[1] * length) / 2;
      local[2] = (distributed[2] * length) / 2;
      local[4] = -(distributed[2] * length * length) / 12;
      local[5] = (distributed[1] * length * length) / 12;
      local[7] = (distributed[1] * length) / 2;
      local[8] = (distributed[2] * length) / 2;
      local[10] = (distributed[2] * length * length) / 12;
      local[11] = -(distributed[1] * length * length) / 12;
      element.localLoads = element.localLoads ?? {};
      element.localLoads.weight = local;
      for (let i = 0; i < 12; i += 1) {
        let sum = 0;
        for (let k = 0; k < 12; k += 1) sum += t[k][i] * local[k];
        loadVectors.weight[map[i]] += sum;
      }
    }
    if (element.kind === 'pipe' && element.deltaT !== 0) {
      const axial = element.modulus * element.area * element.alpha * element.deltaT;
      const local = new Float64Array(12);
      local[0] = -axial;
      local[6] = axial;
      element.localLoads = element.localLoads ?? {};
      element.localLoads.thermal = local;
      for (let i = 0; i < 12; i += 1) {
        let sum = 0;
        for (let k = 0; k < 12; k += 1) sum += t[k][i] * local[k];
        loadVectors.thermal[map[i]] += sum;
      }
    }
  }

  frame.nodes.forEach((node, nodeIndex) => {
    if (!node.terminal) return;
    const incident = frame.elements.filter((element) => element.a === nodeIndex || element.b === nodeIndex).pop();
    if (!incident || incident.kind !== 'pipe') return;
    const isStart = incident.a === nodeIndex;
    const axes = incident.axes;
    const direction = isStart ? [-axes[0][0], -axes[0][1], -axes[0][2]] : [axes[0][0], axes[0][1], axes[0][2]];
    const thrust = incident.pressureThrust * (options.looseEndPressureThrust === false ? 0 : 1);
    for (let k = 0; k < 3; k += 1) {
      loadVectors.pressure[nodeIndex * 6 + k] += direction[k] * thrust;
    }
  });

  const restrained = new Uint8Array(dofCount);
  for (let node = 0; node < nodeCount; node += 1) {
    for (let k = 0; k < 6; k += 1) {
      if (frame.nodes[node].restraints[k]) restrained[node * 6 + k] = 1;
      if (k === 2 && frame.nodes[node].springs[2] > 0) {
        global[node * 6 + k][node * 6 + k] += frame.nodes[node].springs[2];
      }
    }
  }

  const freeIndex = [];
  for (let i = 0; i < dofCount; i += 1) if (!restrained[i]) freeIndex.push(i);
  if (freeIndex.length === 0) {
    return { error: 'Tous les degrés de liberté sont bloqués : retirez des ancrages.', frame };
  }
  const reduced = freeIndex.map((row) => Float64Array.from(freeIndex.map((column) => global[row][column])));

  const solutions = {};
  for (const [name, vector] of Object.entries(loadVectors)) {
    const rhs = Float64Array.from(freeIndex.map((index) => vector[index]));
    const solution = solveLinearSystem(reduced, rhs);
    if (!solution) {
      return {
        error:
          'Le modèle de flexibilité est instable (matrice singulière) : ajoutez des ancrages, guides ou patins pour bloquer les mouvements de corps rigide.',
        frame,
      };
    }
    const full = new Float64Array(dofCount);
    freeIndex.forEach((index, position) => {
      full[index] = solution[position];
    });
    solutions[name] = full;
  }

  const results = { frame, cases: solutions, elementResults: [], nodeResults: [], reactions: [] };

  for (const element of frame.elements) {
    const map = element.dofMap;
    const t = element.transform;
    const perCase = {};
    for (const [name, displacement] of Object.entries(solutions)) {
      const localDisplacement = new Float64Array(12);
      for (let i = 0; i < 12; i += 1) {
        let sum = 0;
        for (let k = 0; k < 12; k += 1) sum += t[i][k] * displacement[map[k]];
        localDisplacement[i] = sum;
      }
      const localForce = new Float64Array(12);
      for (let i = 0; i < 12; i += 1) {
        let sum = 0;
        for (let k = 0; k < 12; k += 1) sum += element.localStiffness[i][k] * localDisplacement[k];
        localForce[i] = sum;
      }
      const equivalent = element.localLoads?.[name];
      if (equivalent) {
        for (let i = 0; i < 12; i += 1) localForce[i] -= equivalent[i];
      }
      const endForces = [];
      for (let k = 0; k < 12; k += 1) {
        let sum = 0;
        for (let i = 0; i < 12; i += 1) sum += t[k][i] * localForce[i];
        endForces.push(sum);
      }
      const bendingStart = Math.hypot(localForce[4], localForce[5]);
      const bendingEnd = Math.hypot(localForce[10], localForce[11]);
      perCase[name] = {
        axial: (localForce[6] - localForce[0]) / 2,
        shearStart: Math.hypot(localForce[1], localForce[2]),
        shearEnd: Math.hypot(localForce[7], localForce[8]),
        momentStart: bendingStart,
        momentEnd: bendingEnd,
        torsion: Math.abs(localForce[3]),
        maxMoment: Math.max(bendingStart, bendingEnd),
        localForce,
        endForces,
      };
    }
    results.elementResults.push({ element, cases: perCase });
  }

  const totalDisplacement = new Float64Array(dofCount);
  for (let i = 0; i < dofCount; i += 1) {
    totalDisplacement[i] = solutions.thermal[i] + solutions.weight[i] + solutions.pressure[i];
  }
  const totalLoad = new Float64Array(dofCount);
  for (const vector of Object.values(loadVectors)) {
    for (let i = 0; i < dofCount; i += 1) totalLoad[i] += vector[i];
  }

  for (let node = 0; node < nodeCount; node += 1) {
    const displacement = {
      x: solutions.thermal[node * 6],
      y: solutions.thermal[node * 6 + 1],
      z: solutions.thermal[node * 6 + 2],
    };
    const magnitude = {};
    for (const [name, vector] of Object.entries(solutions)) {
      magnitude[name] = Math.hypot(vector[node * 6], vector[node * 6 + 1], vector[node * 6 + 2]);
    }
    const reaction = new Float64Array(6);
    for (let k = 0; k < 6; k += 1) {
      const row = node * 6 + k;
      if (!restrained[row]) continue;
      let sum = -totalLoad[row];
      for (let column = 0; column < dofCount; column += 1) sum += global[row][column] * totalDisplacement[column];
      reaction[k] = sum;
    }
    const supportLoad = Math.hypot(reaction[0], reaction[1], reaction[2]);
    const nodeInfo = frame.nodes[node];
    results.nodeResults.push({ node: nodeInfo, displacement, magnitude, reaction, supportLoad });
    if (supportLoad > 0.5) {
      results.reactions.push({ node: nodeInfo, reaction, magnitude: supportLoad });
    }
  }

  const maxDisplacement = results.nodeResults.reduce((max, entry) => Math.max(max, entry.magnitude.thermal, entry.magnitude.weight), 0);
  results.maxDisplacement = maxDisplacement;
  results.unstable = maxDisplacement > 2;
  if (results.unstable) {
    results.warning =
      'Déplacements très importants détectés : le modèle est probablement sous-encré. Ajoutez des ancrages et des guides.';
  }
  return results;
}

export function collectSupportSpacing(project) {
  const result = [];
  const nodes = new Map(project.nodes.map((node) => [node.id, node]));
  for (const link of project.links) {
    if (link.kind !== 'tuyau') continue;
    const from = nodes.get(link.from);
    const to = nodes.get(link.to);
    if (!from || !to) continue;
    const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    const stations = [0, ...[...(link.supports ?? [])].map((support) => Number(support.station)).filter((value) => value > 0 && value < 1).sort((a, b) => a - b), 1];
    let maxSpan = 0;
    for (let i = 0; i < stations.length - 1; i += 1) {
      maxSpan = Math.max(maxSpan, (stations[i + 1] - stations[i]) * length);
    }
    result.push({ linkId: link.id, length, supports: stations.length - 2, maxSpan });
  }
  return result;
}
