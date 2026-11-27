import { BufferAttribute, BufferGeometry, Color, LineSegments, Matrix4, ShaderMaterial, Vector3 } from 'three';
import { lineFrag, lineVert } from './shaders/solids';
import { lattice } from './sampling';
import type { Weights } from './states';

/** share of its size the lattice keeps when it collapses to the wireframe */
const WIRE = 0.62;

/** the lattice struts: they connect the shards in act 2, retract and draw on again as the wireframe */
export class Lattice {
  readonly lines: LineSegments;
  readonly nodes: Vector3[];
  private readonly mat: ShaderMaterial;

  constructor(ink: Color) {
    const L = lattice();
    this.nodes = L.nodes.map((n) => new Vector3(...n));
    const pos = new Float32Array(L.edges.length * 6);
    const t = new Float32Array(L.edges.length * 2);
    const far = Math.max(...this.nodes.map((n) => n.length()));
    L.edges.forEach(([a, b], i) => {
      pos.set([...L.nodes[a], ...L.nodes[b]], i * 6);
      // draw order: from the centre outward
      t[i * 2] = this.nodes[a].length() / far;
      t[i * 2 + 1] = this.nodes[b].length() / far;
    });
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('aT', new BufferAttribute(t, 1));
    this.mat = new ShaderMaterial({
      vertexShader: lineVert,
      fragmentShader: lineFrag,
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: ink }, uDraw: { value: 0 }, uOpacity: { value: 0.9 }, uScale: { value: 1 } },
    });
    this.lines = new LineSegments(geo, this.mat);
    this.lines.frustumCulled = false;
    this.lines.matrixAutoUpdate = false;
  }

  /** the scale the lattice (and the particles riding it) has at these weights */
  scale(w: Weights) {
    return 1 - (1 - WIRE) * w.collapse;
  }

  update(w: Weights, latRot: Matrix4) {
    const u = this.mat.uniforms;
    u.uDraw.value = w.lines * 1.06;
    u.uScale.value = this.scale(w);
    this.lines.visible = w.lines > 0.001;
    this.lines.matrix.copy(latRot);
    this.lines.matrixWorldNeedsUpdate = true;
  }

  dispose() {
    this.lines.geometry.dispose();
    this.mat.dispose();
  }
}
