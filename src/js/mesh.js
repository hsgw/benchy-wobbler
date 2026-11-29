export const MAX_BYTES = 64 * 1024 * 1024;
const MAX_TRIANGLES = 1_200_000;
const EDGE_BASE = 2 ** 22;
const NUMBER = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';

export function boundsOf(positions) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let axis = 0; axis < 3; axis++) {
      const value = positions[i + axis];
      min[axis] = Math.min(min[axis], value);
      max[axis] = Math.max(max[axis], value);
    }
  }
  return { min, max, size: max.map((value, i) => value - min[i]) };
}

function edgeKey(a, b) {
  return Math.min(a, b) * EDGE_BASE + Math.max(a, b);
}

export function readStl(buffer) {
  if (buffer.byteLength > MAX_BYTES) throw new Error('Choose an STL file of 64 MB or less.');

  const data = new DataView(buffer);
  const binaryCount = data.byteLength >= 84 ? data.getUint32(80, true) : 0;
  const binaryLength = 84 + binaryCount * 50;
  const header = new TextDecoder().decode(buffer.slice(0, 80)).trimStart();
  const looksAscii = /^solid(?:\s|$)/i.test(header);
  const binary = binaryLength === data.byteLength ||
    (!looksAscii && binaryLength < data.byteLength);
  if (binary && binaryCount > MAX_TRIANGLES) {
    throw new Error('Choose an STL with no more than 1.2 million triangles.');
  }

  const points = [];
  const faces = binary ? new Uint32Array(binaryCount * 3) : [];
  const vertices = new Map();
  function indexOf(x, y, z) {
    x = Math.fround(x);
    y = Math.fround(y);
    z = Math.fround(z);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      throw new Error('The STL contains invalid vertex coordinates.');
    }
    const key = `${x},${y},${z}`;
    const index = vertices.get(key);
    if (index !== undefined) return index;
    const nextIndex = points.length / 3;
    points.push(x, y, z);
    vertices.set(key, nextIndex);
    return nextIndex;
  }

  if (binary) {
    for (let triangle = 0; triangle < binaryCount; triangle++) {
      let offset = 96 + triangle * 50;
      for (let corner = 0; corner < 3; corner++, offset += 12) {
        faces[triangle * 3 + corner] = indexOf(
          data.getFloat32(offset, true), data.getFloat32(offset + 4, true),
          data.getFloat32(offset + 8, true)
        );
      }
    }
  } else if (looksAscii) {
    const stl = new TextDecoder().decode(buffer);
    const facet = /\bfacet\s+normal\b/gi;
    const vertex = new RegExp(`\\bvertex\\s+(${NUMBER})\\s+(${NUMBER})\\s+(${NUMBER})(?=\\s|$)`, 'gi');
    let facetCount = 0;
    for (const _ of stl.matchAll(facet)) {
      if (++facetCount > MAX_TRIANGLES) throw new Error('Choose an STL with no more than 1.2 million triangles.');
    }
    for (const match of stl.matchAll(vertex)) {
      if (faces.length >= facetCount * 3) throw new Error('The ASCII STL vertex data is invalid.');
      faces.push(indexOf(Number(match[1]), Number(match[2]), Number(match[3])));
    }
    if (faces.length !== facetCount * 3 || !/\bendsolid\b/i.test(stl)) {
      throw new Error('The ASCII STL vertex data is invalid.');
    }
  }

  if (!faces.length) throw new Error('Could not read any triangles. Check the STL file.');
  const positions = Float32Array.from(points);
  const bounds = boundsOf(positions);
  if (Math.max(...bounds.size) === 0) throw new Error('Choose an STL with nonzero dimensions.');
  return { positions, indices: binary ? faces : Uint32Array.from(faces), bounds };
}

function splitIntoLayers(mesh, levels, axis = 2) {
  const { positions, indices } = mesh;
  const intersections = [];
  const added = [];
  const next = [];
  const ring = [];

  function cut(a, b, layer) {
    const cuts = intersections[layer] ??= new Map();
    const key = edgeKey(a, b);
    let vertex = cuts.get(key);
    if (vertex !== undefined) return vertex;
    const i = Math.min(a, b) * 3;
    const j = Math.max(a, b) * 3;
    const level = levels[layer];
    const ratio = (level - positions[i + axis]) / (positions[j + axis] - positions[i + axis]);
    vertex = (positions.length + added.length) / 3;
    cuts.set(key, vertex);
    for (let component = 0; component < 3; component++) added.push(component === axis ? level : positions[i + component] + (positions[j + component] - positions[i + component]) * ratio);
    return vertex;
  }

  function traceEdge(a, b, low, high) {
    const z = positions[a * 3 + axis];
    const end = positions[b * 3 + axis];
    if (z >= levels[low] && z <= levels[high]) ring.push(a);
    const first = z <= end ? low : high;
    const second = z <= end ? high : low;
    const min = Math.min(z, end), max = Math.max(z, end);
    if (levels[first] > min && levels[first] < max) ring.push(cut(a, b, first));
    if (levels[second] > min && levels[second] < max) ring.push(cut(a, b, second));
  }

  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    const min = Math.min(positions[a * 3 + axis], positions[b * 3 + axis], positions[c * 3 + axis]);
    const max = Math.max(positions[a * 3 + axis], positions[b * 3 + axis], positions[c * 3 + axis]);
    let low = 0, upper = levels.length - 1;
    while (upper - low > 1) {
      const middle = Math.floor((low + upper) / 2);
      if (levels[middle] <= min) low = middle;
      else upper = middle;
    }
    if (levels[low + 1] >= max) {
      next.push(a, b, c);
      continue;
    }
    for (; levels[low] < max; low++) {
      ring.length = 0;
      traceEdge(a, b, low, low + 1);
      traceEdge(b, c, low, low + 1);
      traceEdge(c, a, low, low + 1);
      for (let j = 1; j + 1 < ring.length; j++) next.push(ring[0], ring[j], ring[j + 1]);
      if (next.length + indices.length - i - 3 > MAX_TRIANGLES * 3) return null;
    }
  }
  if (!added.length) return mesh;
  const refined = new Float32Array(positions.length + added.length);
  refined.set(positions);
  refined.set(added, positions.length);
  return { ...mesh, positions: refined, indices: Uint32Array.from(next) };
}

export function refineMesh(mesh, preferredLayers = 42, axis = 2) {
  const floor = mesh.bounds.min[axis];
  const height = mesh.bounds.size[axis];
  if (height === 0) return { ...mesh, limited: false };
  for (const layers of [preferredLayers, Math.floor(preferredLayers / 2), 10]) {
    // A wave is affine inside each shared layer. All faces interpolate the
    // same displacement there, including faces with very different edge lengths.
    const levels = new Set([-Infinity, Infinity]);
    const fixed = baseDepth(height);
    if (axis === 2) {
      levels.add(Math.fround(floor + fixed));
      levels.add(Math.fround(floor + fixed + height * .2));
    }
    for (let i = 1; i < layers; i++) levels.add(Math.fround(floor + height * i / layers));
    const refined = splitIntoLayers(mesh, [...levels].sort((a, b) => a - b), axis);
    if (refined) return { ...refined, limited: layers < preferredLayers };
  }
  return { ...mesh, limited: true };
}

export function baseDepth(height) {
  return Math.min(2, height * 0.08);
}

export function activeEffects(effects) {
  return effects.filter(effect => effect.enabled && (
    effect.kind === 'wave' ? effect.amplitude !== 0 : effect.angle !== 0
  ));
}

export function warp(positions, bounds, { effects, flat = false }) {
  const result = new Float32Array(positions.length);
  const height = bounds.size[2];
  const stages = activeEffects(effects).map(effect => {
    if (effect.kind === 'wave') {
      const heading = (effect.direction % 360) * Math.PI / 180;
      const x = Math.cos(heading), y = Math.sin(heading);
      return {
        ...effect, phaseRadians: (effect.phase % 360) * Math.PI / 180,
        x: Math.abs(x) < 1e-12 ? 0 : x, y: Math.abs(y) < 1e-12 ? 0 : y
      };
    }
    return { ...effect, turn: effect.angle * Math.PI / 180 };
  });
  if (height === 0 || !stages.length) {
    result.set(positions);
    return result;
  }
  const floor = bounds.min[2];
  const fixed = baseDepth(height);
  const middleX = bounds.min[0] + bounds.size[0] / 2;
  const middleY = bounds.min[1] + bounds.size[1] / 2;
  const middleZ = bounds.min[2] + bounds.size[2] / 2;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    const zFromBase = z - floor;
    const heightRatio = zFromBase / height;
    const weight = 1;
    result[i + 2] = z;
    if (weight === 0) {
      result[i] = x;
      result[i + 1] = y;
      continue;
    }
    let movedX = x, movedY = y, movedZ = z;
    for (const stage of stages) {
      if (stage.axis === 'x') {
        const along = bounds.size[0] ? (x - bounds.min[0]) / bounds.size[0] : 0;
        if (stage.kind === 'wave') {
          const offset = weight * stage.amplitude * Math.sin(2 * Math.PI * stage.cycles * along + stage.phaseRadians);
          movedY += offset * stage.x;
          movedZ += offset * stage.y;
        } else {
          const theta = weight * along * stage.turn;
          const sine = Math.sin(theta), cosine = Math.cos(theta);
          const dy = movedY - middleY, dz = movedZ - middleZ;
          movedY = middleY + dy * cosine - dz * sine;
          movedZ = middleZ + dy * sine + dz * cosine;
        }
      } else if (stage.kind === 'wave') {
        const offset = weight * stage.amplitude * Math.sin(2 * Math.PI * stage.cycles * heightRatio + stage.phaseRadians);
        if (offset && stage.x) movedX += offset * stage.x;
        if (offset && stage.y) movedY += offset * stage.y;
      } else if (zFromBase) {
        const theta = weight * heightRatio * stage.turn;
        const sine = Math.sin(theta), cosine = Math.cos(theta);
        const dx = movedX - middleX, dy = movedY - middleY;
        movedX = middleX + dx * cosine - dy * sine;
        movedY = middleY + dx * sine + dy * cosine;
      }
    }
    result[i] = movedX;
    result[i + 1] = movedY;
    const floorBlend = Math.max(0, Math.min(1, zFromBase / Math.max(fixed + height * .2, 1e-9)));
    const floorWeight = floorBlend * floorBlend * (3 - 2 * floorBlend);
    result[i + 2] = flat ? Math.max(floor, z + (movedZ - z) * floorWeight) : movedZ;
  }
  return result;
}

export function topologyOf(indices) {
  const counts = new Map();
  function countEdge(a, b) {
    const key = edgeKey(a, b);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    if (a === b || b === c || c === a) continue;
    countEdge(a, b);
    countEdge(b, c);
    countEdge(c, a);
  }
  let open = 0, nonManifold = 0;
  for (const count of counts.values()) {
    if (count === 1) open++;
    if (count > 2) nonManifold++;
  }
  return { open, nonManifold };
}

export function faceNormal(positions, a, b, c, result) {
  a *= 3;
  b *= 3;
  c *= 3;
  const x = positions[b] - positions[a], y = positions[b + 1] - positions[a + 1];
  const z = positions[b + 2] - positions[a + 2];
  const u = positions[c] - positions[a], v = positions[c + 1] - positions[a + 1];
  const w = positions[c + 2] - positions[a + 2];
  result[0] = y * w - z * v;
  result[1] = z * u - x * w;
  result[2] = x * v - y * u;
  return Math.hypot(...result);
}

export function countDegenerate(positions, indices, scale) {
  let count = 0;
  const normal = [0, 0, 0];
  const threshold = scale ** 2 * 1e-14;
  for (let i = 0; i < indices.length; i += 3) {
    if (faceNormal(positions, indices[i], indices[i + 1], indices[i + 2], normal) <= threshold) count++;
  }
  return count;
}

export function writeStl(positions, indices) {
  const triangles = indices.length / 3;
  const data = new DataView(new ArrayBuffer(84 + triangles * 50));
  new Uint8Array(data.buffer).set(new TextEncoder().encode('Benchy Wobbler / Binary STL'));
  data.setUint32(80, triangles, true);
  const normal = [0, 0, 0];
  for (let i = 0, offset = 84; i < indices.length; i += 3, offset += 50) {
    const length = faceNormal(positions, indices[i], indices[i + 1], indices[i + 2], normal);
    for (let axis = 0; axis < 3; axis++) {
      data.setFloat32(offset + axis * 4, length > 0 ? normal[axis] / length : 0, true);
    }
    for (let corner = 0; corner < 3; corner++) {
      const vertex = indices[i + corner] * 3;
      for (let axis = 0; axis < 3; axis++) {
        data.setFloat32(offset + 12 + corner * 12 + axis * 4, positions[vertex + axis], true);
      }
    }
  }
  return data.buffer;
}
