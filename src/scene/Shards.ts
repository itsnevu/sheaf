import { BoxGeometry, Color, InstancedMesh, Matrix4, Quaternion, ShaderMaterial, Vector3 } from 'three';
import { shardFrag, shardVert } from './shaders/solids';
import { monolithCells, type Cell } from './Monolith';
import { lattice } from './sampling';
import type { Weights } from './states';

const NODE = 0.16;
const m = new Matrix4();
const q = new Quaternion();
const q0 = new Quaternion();
const p = new Vector3();
const sc = new Vector3();
const node = new Vector3();

/**
 * The monolith's 48 cells as one instanced mesh: assembled (the monolith), fractured and drifting
 * (the shards), scattered, then each one a node of the lattice, then gone into the wireframe.
 */
export class Shards {
  readonly mesh: InstancedMesh;
  private readonly cells: Cell[] = monolithCells();
  private readonly nodes = lattice().nodes.map((n) => new Vector3(...n));
  private readonly mat: ShaderMaterial;

  constructor(face: Color, edge: Color) {
    this.mat = new ShaderMaterial({
      vertexShader: shardVert,
      fragmentShader: shardFrag,
      transparent: true,
      uniforms: { uFace: { value: face }, uEdge: { value: edge }, uOpacity: { value: 0 } },
    });
    this.mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), this.mat, this.cells.length);
    this.mesh.frustumCulled = false;
  }

  update(w: Weights, t: number, latRot: Matrix4) {
    this.mat.uniforms.uOpacity.value = w.solid;
    this.mesh.visible = w.solid > 0.001 && w.collapse < 0.999;
    if (!this.mesh.visible) return;
    const gap = 1 - 0.035 - w.fracture * 0.1;
    this.cells.forEach((c, i) => {
      const drift = w.fracture * 1.6 + w.blow * 3.8 + w.scatter * 9;
      p.copy(c.center).addScaledVector(c.dir, drift);
      p.y += Math.sin(t * 0.6 + c.seed) * 0.12 * w.fracture;
      q.setFromAxisAngle(c.axis, (w.fracture * 0.7 + w.blow * 1.3 + w.scatter * 2) * c.spin + t * 0.15 * w.fracture);
      sc.copy(c.size).multiplyScalar(gap * (1 - w.scatter * 0.35));
      // into the lattice: each cell to its node, square and small
      node.copy(this.nodes[i]).applyMatrix4(latRot);
      p.lerp(node, w.lattice);
      q.slerp(q0, w.lattice);
      sc.lerp(node.set(NODE, NODE, NODE), w.lattice).multiplyScalar(1 - w.collapse);
      m.compose(p, q, sc);
      this.mesh.setMatrixAt(i, m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
