import { ShapeUtils, Vector2 } from 'three';

// Clip indexed triangles against z >= floor and cap closed boundary loops.
// The two auxiliary position arrays follow the same interpolation for preview morphing.
export function cutAtFloor(positions, indices, floor, base, previous) {
  const out = [], baseOut = [], previousOut = [], faces = [];
  const vertices = new Map(), intersections = new Map();
  const epsilon = 1e-6;
  const height = id => positions[id * 3 + 2] - floor;
  function add(a, b = a, t = 0, onPlane = false) {
    const key = a === b ? `v${a}` : `${Math.min(a,b)}:${Math.max(a,b)}`;
    const cache = a === b ? vertices : intersections;
    if (cache.has(key)) return cache.get(key);
    const index = out.length / 3;
    for (let k = 0; k < 3; k++) {
      const i = a * 3 + k, j = b * 3 + k;
      out.push(onPlane && k === 2 ? floor : positions[i] + (positions[j] - positions[i]) * t);
      baseOut.push(base[i] + (base[j] - base[i]) * t);
      previousOut.push(previous[i] + (previous[j] - previous[i]) * t);
    }
    cache.set(key, index);
    return index;
  }
  for (let i = 0; i < indices.length; i += 3) {
    const triangle = [indices[i], indices[i+1], indices[i+2]];
    const polygon = [];
    for (let j = 0; j < 3; j++) {
      const a = triangle[j], b = triangle[(j+1)%3], da = height(a), db = height(b);
      const insideA = da >= -epsilon, insideB = db >= -epsilon;
      if (insideA) polygon.push(add(a, a, 0, Math.abs(da) <= epsilon));
      if (insideA !== insideB) {
        if (Math.abs(da) <= epsilon) polygon.push(add(a, a, 0, true));
        else if (Math.abs(db) <= epsilon) polygon.push(add(b, b, 0, true));
        else polygon.push(add(a, b, da / (da - db), true));
      }
    }
    const unique = polygon.filter((v,j) => j === 0 || v !== polygon[j-1]);
    if (unique.length > 1 && unique[0] === unique.at(-1)) unique.pop();
    for (let j = 1; j + 1 < unique.length; j++) {
      if (unique[0] !== unique[j] && unique[j] !== unique[j+1] && unique[j+1] !== unique[0]) faces.push(unique[0], unique[j], unique[j+1]);
    }
  }
  if (!faces.length) throw new Error('The cut removed the entire model.');
  const edges = new Map();
  for (let i = 0; i < faces.length; i += 3) for (let j = 0; j < 3; j++) {
    const a = faces[i+j], b = faces[i+(j+1)%3];
    if (Math.abs(out[a*3+2]-floor)>epsilon || Math.abs(out[b*3+2]-floor)>epsilon) continue;
    const key = `${Math.min(a,b)}:${Math.max(a,b)}`;
    const item = edges.get(key);
    if (item) item.count++; else edges.set(key, {a,b,count:1});
  }
  const neighbors = new Map();
  function connect(a,b) { if (!neighbors.has(a)) neighbors.set(a,[]); neighbors.get(a).push(b); }
  for (const {a,b,count} of edges.values()) if (count === 1) { connect(a,b); connect(b,a); }
  if ([...neighbors.values()].some(n => n.length !== 2)) throw new Error('Could not close the cut: the mesh has an open or branching boundary at the cutting plane.');
  const loops = [], visited = new Set();
  for (const start of neighbors.keys()) {
    if (visited.has(start)) continue;
    const loop=[]; let last=-1, current=start;
    do {
      if (visited.has(current)) throw new Error('Could not close the cut boundary.');
      visited.add(current); loop.push(current);
      const next=neighbors.get(current).find(id => id !== last);
      last=current; current=next;
    } while (current !== start && current !== undefined);
    if (current !== start || loop.length < 3) throw new Error('Could not close the cut boundary.');
    loops.push(loop);
  }
  const xy = id => new Vector2(out[id*3],out[id*3+1]);
  function contains(loop, point) {
    let inside=false;
    for (let i=0,j=loop.length-1;i<loop.length;j=i++) {
      const a=xy(loop[i]), b=xy(loop[j]);
      if ((a.y>point.y)!==(b.y>point.y) && point.x < (b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x) inside=!inside;
    }
    return inside;
  }
  const area = loop => Math.abs(ShapeUtils.area(loop.map(xy)));
  const parents = loops.map((loop,i) => {
    const candidates=loops.map((other,j)=>({j,area:area(other)})).filter(({j,area:ar})=>j!==i && ar>area(loop) && contains(loops[j],xy(loop[0]))).sort((a,b)=>a.area-b.area);
    return candidates[0]?.j ?? -1;
  });
  const depth = i => { let d=0; while (parents[i] !== -1) { i=parents[i]; d++; } return d; };
  for (let i=0;i<loops.length;i++) {
    if (depth(i)%2) continue;
    const holes=loops.map((loop,j)=>({loop,j})).filter(({j})=>parents[j]===i);
    const all=[...loops[i],...holes.flatMap(({loop})=>loop)];
    const triangles=ShapeUtils.triangulateShape(loops[i].map(xy), holes.map(({loop})=>loop.map(xy)));
    if (!triangles.length) throw new Error('Could not triangulate the cut surface.');
    for (const tri of triangles) {
      let [a,b,c]=tri.map(index=>all[index]);
      const cross=(out[b*3]-out[a*3])*(out[c*3+1]-out[a*3+1])-(out[b*3+1]-out[a*3+1])*(out[c*3]-out[a*3]);
      if (cross>0) [b,c]=[c,b];
      faces.push(a,b,c);
    }
  }
  return { positions:Float32Array.from(out), basePositions:Float32Array.from(baseOut), previousPositions:Float32Array.from(previousOut), indices:Uint32Array.from(faces) };
}
