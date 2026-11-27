/** point sets the particles move between (all generated, nothing loaded) */

export const MONO = { w: 2.2, h: 5.2, d: 0.7 };

/** a tunnel the camera flies through on its way in */
export function fieldPoints(n: number): Float32Array {
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const t = Math.random() * Math.PI * 2;
    const r = 2.5 + Math.pow(Math.random(), 0.7) * 13;
    a.set([Math.cos(t) * r, Math.sin(t) * r * 0.7, -12 + Math.random() * 58], i * 3);
  }
  return a;
}

/** points on the surface of the monolith, by face area */
export function boxSurface(n: number): Float32Array {
  const { w, h, d } = MONO;
  const faces = [
    [w * h, 2], [w * h, 2], [d * h, 0], [d * h, 0], [w * d, 1], [w * d, 1],
  ] as const;
  const total = faces.reduce((s, f) => s + f[0], 0);
  const a = new Float32Array(n * 3);
  const half = [w / 2, h / 2, d / 2];
  for (let i = 0; i < n; i++) {
    let r = Math.random() * total;
    let f = 0;
    while (r > faces[f][0]) r -= faces[f++][0];
    const axis = faces[f][1];
    const sign = f % 2 ? -1 : 1;
    const p = [(Math.random() - 0.5) * w, (Math.random() - 0.5) * h, (Math.random() - 0.5) * d];
    p[axis] = sign * half[axis];
    a.set(p, i * 3);
  }
  return a;
}

/** a 4 x 4 x 3 lattice: 48 nodes (one per shard) and the struts between neighbours */
export function lattice(spacing = 1.6) {
  const dims = [4, 4, 3];
  const nodes: [number, number, number][] = [];
  const id = (x: number, y: number, z: number) => x + dims[0] * (y + dims[1] * z);
  for (let z = 0; z < dims[2]; z++)
    for (let y = 0; y < dims[1]; y++)
      for (let x = 0; x < dims[0]; x++)
        nodes.push([(x - (dims[0] - 1) / 2) * spacing, (y - (dims[1] - 1) / 2) * spacing, (z - (dims[2] - 1) / 2) * spacing]);
  const edges: [number, number][] = [];
  for (let z = 0; z < dims[2]; z++)
    for (let y = 0; y < dims[1]; y++)
      for (let x = 0; x < dims[0]; x++) {
        if (x + 1 < dims[0]) edges.push([id(x, y, z), id(x + 1, y, z)]);
        if (y + 1 < dims[1]) edges.push([id(x, y, z), id(x, y + 1, z)]);
        if (z + 1 < dims[2]) edges.push([id(x, y, z), id(x, y, z + 1)]);
      }
  return { nodes, edges };
}

/** points along the lattice struts */
export function edgePoints(n: number, L: ReturnType<typeof lattice>): Float32Array {
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const [p, q] = L.edges[(Math.random() * L.edges.length) | 0];
    const t = Math.random();
    const A = L.nodes[p];
    const B = L.nodes[q];
    const j = () => (Math.random() - 0.5) * 0.05;
    a.set([A[0] + (B[0] - A[0]) * t + j(), A[1] + (B[1] - A[1]) * t + j(), A[2] + (B[2] - A[2]) * t + j()], i * 3);
  }
  return a;
}

/** points inside the glyphs of a word, `width` world units wide, centred */
export function wordPoints(n: number, text: string, font: string, width: number): Float32Array {
  const c = document.createElement('canvas');
  c.width = 1400;
  c.height = 360;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = font;
  g.fillText(text, c.width / 2, c.height / 2);
  const data = g.getImageData(0, 0, c.width, c.height).data;
  const hits: number[] = [];
  let minX = c.width, maxX = 0;
  for (let y = 0; y < c.height; y += 2)
    for (let x = 0; x < c.width; x += 2)
      if (data[(y * c.width + x) * 4 + 3] > 128) {
        hits.push(x, y);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
      }
  const a = new Float32Array(n * 3);
  if (!hits.length) return a;
  const k = width / Math.max(1, maxX - minX);
  const cx = (minX + maxX) / 2;
  for (let i = 0; i < n; i++) {
    const h = ((Math.random() * hits.length) / 2) | 0;
    const x = hits[h * 2] + Math.random() * 2;
    const y = hits[h * 2 + 1] + Math.random() * 2;
    a.set([(x - cx) * k, -(y - c.height / 2) * k, (Math.random() - 0.5) * 0.25], i * 3);
  }
  return a;
}
