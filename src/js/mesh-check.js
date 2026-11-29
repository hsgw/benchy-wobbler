import { BufferAttribute, BufferGeometry, Matrix4 } from 'three';
import { ExtendedTriangle, MeshBVH } from 'three-mesh-bvh';
import { faceNormal } from './mesh.js';

export function checkIntersections(positions, indices, bounds) {
  const scale = Math.max(...bounds.size);
  const threshold = scale ** 2 * 1e-14;
  const normal = [0, 0, 0];
  const valid = new Uint32Array(indices.length);
  let used = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    if (faceNormal(positions, a, b, c, normal) <= threshold) continue;
    valid[used++] = a;
    valid[used++] = b;
    valid[used++] = c;
  }
  if (used < 6) return 'clear';

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(new BufferAttribute(valid.subarray(0, used), 1));
  const tree = new MeshBVH(geometry, { maxLeafTris: 6 });
  const aabbs = new Float32Array(used * 2);
  for (let i = 0; i < used; i += 3) {
    const a = valid[i] * 3, b = valid[i + 1] * 3, c = valid[i + 2] * 3;
    for (let axis = 0; axis < 3; axis++) {
      aabbs[i * 2 + axis] = Math.min(positions[a + axis], positions[b + axis], positions[c + axis]);
      aabbs[i * 2 + axis + 3] = Math.max(positions[a + axis], positions[b + axis], positions[c + axis]);
    }
  }

  const first = new ExtendedTriangle();
  const second = new ExtendedTriangle();
  const deadline = performance.now() + 5000;
  let remaining = 8192;
  let status = 'clear';

  function fill(triangle, a, b, c) {
    triangle.a.fromArray(positions, a * 3);
    triangle.b.fromArray(positions, b * 3);
    triangle.c.fromArray(positions, c * 3);
    triangle.needsUpdate = true;
  }

  tree.bvhcast(tree, new Matrix4(), {
    intersectsRanges(offsetA, countA, offsetB, countB) {
      if (--remaining === 0) {
        if (performance.now() > deadline) {
          status = 'incomplete';
          return true;
        }
        remaining = 8192;
      }
      for (let i = offsetA * 3; i < (offsetA + countA) * 3; i += 3) {
        const a = valid[i], b = valid[i + 1], c = valid[i + 2];
        let prepared = false;
        for (let j = Math.max(i + 3, offsetB * 3); j < (offsetB + countB) * 3; j += 3) {
          const d = valid[j], e = valid[j + 1], f = valid[j + 2];
          if (a === d || a === e || a === f || b === d || b === e || b === f || c === d || c === e || c === f) continue;
          const lo = i * 2, hi = j * 2;
          if (aabbs[lo] > aabbs[hi + 3] || aabbs[hi] > aabbs[lo + 3] ||
              aabbs[lo + 1] > aabbs[hi + 4] || aabbs[hi + 1] > aabbs[lo + 4] ||
              aabbs[lo + 2] > aabbs[hi + 5] || aabbs[hi + 2] > aabbs[lo + 5]) continue;
          if (!prepared) {
            fill(first, a, b, c);
            prepared = true;
          }
          fill(second, d, e, f);
          if (first.intersectsTriangle(second)) {
            status = 'found';
            return true;
          }
        }
      }
      return false;
    }
  });
  return status;
}
