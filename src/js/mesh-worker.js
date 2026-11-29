import { activeEffects, boundsOf, countDegenerate, readStl, refineMesh, topologyOf, warp, writeStl } from './mesh.js';
import { cutAtFloor } from './mesh-cut.js';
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
        const longitudinal = effects.some(effect => effect.axis === 'x');
        if (layers > 42 || longitudinal) {
          geometryKey = `${layers}${longitudinal ? '-x' : ''}`;
          if (source.customMesh?.key !== geometryKey) {
            const verticalMesh = layers === 42 ? source : refineMesh(source.input, layers);
            let refined = verticalMesh;
            if (longitudinal) {
              const along = refineMesh(verticalMesh, layers, 0);
              refined = { ...along, limited: verticalMesh.limited || along.limited };
            }
            source.customMesh = { key: geometryKey, mesh: refined };
          }
          mesh = source.customMesh.mesh;
        }
      }
      let positions = warp(mesh.positions, source.bounds, settings);
      if (!positions.every(Number.isFinite)) throw new Error('Deformed coordinates exceed the STL range.');
      let previousPositions = applied?.settings
        ? warp(mesh.positions, source.bounds, applied.settings)
        : mesh.positions.slice();
      let basePositions = mesh.positions.slice();
      let outputIndices = mesh.indices;
      if (settings.bottom === 'cut') {
        const cut = cutAtFloor(positions, mesh.indices, source.bounds.min[2], basePositions, previousPositions);
        positions = cut.positions;
        basePositions = cut.basePositions;
        previousPositions = cut.previousPositions;
        outputIndices = cut.indices;
        geometryKey = `cut-${revision}`;
      }
      applied = { positions, indices: outputIndices, limited: mesh.limited, revision, settings };
      const preview = positions.slice();
      const indices = geometryKey === message.geometryKey ? null : outputIndices.slice();
      const transfer = indices ? [preview.buffer, basePositions.buffer, previousPositions.buffer, indices.buffer] : [preview.buffer, basePositions.buffer, previousPositions.buffer];
      self.postMessage({
        type: 'warped', model, revision, geometryKey, positions: preview, basePositions, previousPositions, indices, bounds: boundsOf(positions),
        limited: mesh.limited
      }, transfer);
      return;
    }
    if (type === 'export') {
      const original = message.view === 'original';
      if (!original && applied?.revision !== revision) throw new Error('Wait for the deformation to finish before exporting.');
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
        ...(original || applied.settings.bottom !== 'cut' ? source.topology : topologyOf(indices)), degenerate, inputDegenerate: source.inputDegenerate, intersection,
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
