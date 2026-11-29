import { activeEffects, boundsOf, countDegenerate, readStl, refineMesh, topologyOf, warp, writeStl } from './mesh.js';
import { checkIntersections } from './mesh-check.js';

let source;
let applied;
let candidate;

self.addEventListener('message', ({ data: message }) => {
  const { type, model, revision } = message;
  try {
    if (type === 'load') {
      const input = readStl(message.buffer);
      const mesh = refineMesh(input);
      const scale = Math.max(...mesh.bounds.size);
      candidate = {
        ...mesh, input, model, scale,
        inputDegenerate: countDegenerate(input.positions, input.indices, scale),
        topology: topologyOf(input.indices)
      };
      const positions = input.positions.slice();
      const indices = input.indices.slice();
      const warpedIndices = mesh.indices.slice();
      self.postMessage({
        type: 'loaded', model, positions, indices, warpedIndices, bounds: mesh.bounds, limited: mesh.limited
      }, [positions.buffer, indices.buffer, warpedIndices.buffer]);
      return;
    }
    if (type === 'use' && candidate?.model === model) {
      source = candidate;
      candidate = null;
      applied = null;
      return;
    }
    if (!source || model !== source.model) return;
    if (type === 'warp') {
      const settings = message.settings;
      const effects = activeEffects(settings.effects);
      const noEffects = !effects.length;
      let mesh = noEffects ? source.input : source;
      let geometryKey = noEffects ? 'original' : 'base';
      if (!noEffects && source.bounds.size[2] > 0) {
        const totalTurn = effects.reduce((sum, effect) => sum + (effect.kind === 'twist' ? Math.abs(effect.angle) : 0), 0);
        const maxCycles = effects.reduce((max, effect) => effect.kind === 'wave' ? Math.max(max, effect.cycles) : max, 0);
        const layers = Math.max(42, 14 * Math.ceil(maxCycles), 42 * 2 ** Math.ceil(Math.log2(totalTurn / (42 * 8))));
        if (layers > 42) {
          geometryKey = String(layers);
          if (source.customMesh?.key !== geometryKey) {
            source.customMesh = { key: geometryKey, mesh: refineMesh(source.input, layers) };
          }
          mesh = source.customMesh.mesh;
        }
      }
      const positions = warp(mesh.positions, source.bounds, settings);
      if (!positions.every(Number.isFinite)) throw new Error('変形後の座標がSTLの範囲を超えています。');
      applied = { positions, indices: mesh.indices, limited: mesh.limited, revision };
      const preview = positions.slice();
      const indices = geometryKey === message.geometryKey ? null : mesh.indices.slice();
      const transfer = indices ? [preview.buffer, indices.buffer] : [preview.buffer];
      self.postMessage({
        type: 'warped', model, revision, geometryKey, positions: preview, indices, bounds: boundsOf(positions),
        limited: mesh.limited
      }, transfer);
      return;
    }
    if (type === 'export') {
      const original = message.view === 'original';
      if (!original && applied?.revision !== revision) throw new Error('変形が完了してから書き出してください。');
      const positions = original ? source.input.positions : applied.positions;
      const indices = original ? source.input.indices : applied.indices;
      const { bounds, scale } = source;
      const degenerate = original ? source.inputDegenerate : countDegenerate(positions, indices, scale);
      let intersection = checkIntersections(positions, indices, bounds);
      if (original) {
        source.baseIntersection = intersection;
      } else if (intersection === 'found') {
        source.baseIntersection ??= checkIntersections(source.input.positions, source.input.indices, bounds);
        if (source.baseIntersection === 'found') intersection = 'also-in-source';
      }
      const buffer = writeStl(positions, indices);
      const report = {
        ...source.topology, degenerate, inputDegenerate: source.inputDegenerate, intersection,
        limited: !original && applied.limited, original
      };
      self.postMessage({ type: 'exported', model, revision, ticket: message.ticket, buffer, report }, [buffer]);
    }
  } catch (error) {
    self.postMessage({
      type: 'error', operation: type, model, revision, ticket: message.ticket, message: error.message
    });
  }
});
