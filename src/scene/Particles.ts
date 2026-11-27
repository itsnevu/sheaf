import { Color, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, PlaneGeometry, ShaderMaterial } from 'three';
import { particleFrag, particleVert } from './shaders/particles';
import { boxSurface, edgePoints, fieldPoints, lattice, wordPoints } from './sampling';
import type { Weights } from './states';
import { SCENE } from '@/motion/tokens';

/** world width of the footer wordmark, and where it sits (beside the footer, clear of the copy) */
const WORD_W = 5;
const WORD_AT = [1.15, 1.2, 0] as const;
const WORD_FONT = (w: number) => `${w} 300px 'Barlow Condensed', 'Arial Narrow', sans-serif`;

/**
 * Every particle in the journey, from the field the camera flies through to the footer wordmark
 * they reassemble into. One instanced mesh, one draw call; positions blend on the GPU.
 */
export class Particles {
  readonly mesh: Mesh;
  private readonly mat: ShaderMaterial;
  private readonly geo: InstancedBufferGeometry;

  constructor(private readonly n: number, ink: Color, private readonly text: string, size: number) {
    const L = lattice();
    const geo = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(1, 1);
    geo.index = quad.index;
    geo.setAttribute('position', quad.getAttribute('position'));
    geo.setAttribute('uv', quad.getAttribute('uv'));
    geo.setAttribute('aField', new InstancedBufferAttribute(fieldPoints(n), 3));
    geo.setAttribute('aMono', new InstancedBufferAttribute(boxSurface(n), 3));
    geo.setAttribute('aLat', new InstancedBufferAttribute(edgePoints(n, L), 3));
    geo.setAttribute('aWord', new InstancedBufferAttribute(this.word(), 3));
    const rnd = new Float32Array(n * 4);
    for (let i = 0; i < rnd.length; i++) rnd[i] = Math.random();
    geo.setAttribute('aRand', new InstancedBufferAttribute(rnd, 4));
    geo.instanceCount = n;
    this.geo = geo;
    this.mat = new ShaderMaterial({
      vertexShader: particleVert,
      fragmentShader: particleFrag,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 }, uSize: { value: size }, uColor: { value: ink },
        uConverge: { value: 0 }, uFracture: { value: 0 }, uBlow: { value: 0 }, uScatter: { value: 0 },
        uLattice: { value: 0 }, uCollapse: { value: 0 }, uWord: { value: 0 }, uSettle: { value: 0 }, uVortex: { value: 0 }, uSpin: { value: SCENE.vortexSpin },
        uLatRot: { value: new Matrix4() }, uLatScale: { value: 1 },
      },
    });
    this.mesh = new Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    // the display face arrives after first paint: re-sample the wordmark in it once it is ready
    document.fonts?.load(WORD_FONT(400)).then(() => this.resampleWord()).catch(() => {});
  }

  private word() {
    const a = wordPoints(this.n, this.text, WORD_FONT(400), WORD_W);
    for (let i = 0; i < a.length; i += 3) {
      a[i] += WORD_AT[0];
      a[i + 1] += WORD_AT[1];
    }
    return a;
  }

  private resampleWord() {
    const a = this.geo.getAttribute('aWord') as InstancedBufferAttribute;
    a.array.set(this.word());
    a.needsUpdate = true;
  }

  update(w: Weights, t: number, latRot: Matrix4, latScale: number) {
    const u = this.mat.uniforms;
    u.uTime.value = t;
    u.uConverge.value = w.converge;
    u.uFracture.value = w.fracture;
    u.uBlow.value = w.blow;
    u.uScatter.value = w.scatter;
    u.uLattice.value = w.lattice;
    u.uCollapse.value = w.collapse;
    u.uWord.value = w.word;
    u.uVortex.value = w.vortex * (1 - w.word);
    u.uSettle.value = w.settle;
    u.uLatRot.value.copy(latRot);
    u.uLatScale.value = latScale;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
  }
}
