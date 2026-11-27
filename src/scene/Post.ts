import { Color, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderTarget, type Camera, type WebGLRenderer } from 'three';
import { postFrag, postVert } from './shaders/post';
import { MOTION, type Fx } from '@/motion/tokens';

/** the render target never holds more than this many pixels (about 8.8 MB of colour) */
const MAX_RT_PIXELS = 2.2e6;
const FX: Record<NonNullable<Fx>, number> = { dissolve: 1, displace: 2, scanline: 3 };

/** one post pass: chromatic aberration + the act transitions (one draw call) */
export class Post {
  private readonly rt = new WebGLRenderTarget(1, 1, { depthBuffer: true });
  private readonly scene = new Scene();
  private readonly cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mat: ShaderMaterial;

  constructor(bg: Color, ink: Color) {
    this.mat = new ShaderMaterial({
      vertexShader: postVert,
      fragmentShader: postFrag,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: this.rt.texture }, uCA: { value: MOTION.ca.rest }, uMix: { value: 0 }, uFx: { value: 0 }, uTime: { value: 0 },
        uBg: { value: bg }, uInk: { value: ink }, uRes: { value: new Vector2(1, 1) },
      },
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), this.mat);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  setSize(w: number, h: number) {
    const k = Math.min(1, Math.sqrt(MAX_RT_PIXELS / (w * h)));
    this.rt.setSize(Math.round(w * k), Math.round(h * k));
    this.mat.uniforms.uRes.value.set(w, h);
  }

  render(r: WebGLRenderer, scene: Scene, cam: Camera, fx: Fx, mix: number, t: number) {
    const u = this.mat.uniforms;
    u.uFx.value = fx ? FX[fx] : 0;
    u.uMix.value = mix;
    u.uTime.value = t;
    u.uCA.value = MOTION.ca.rest + (MOTION.ca.peak - MOTION.ca.rest) * (mix / MOTION.transition.peak);
    r.setRenderTarget(this.rt);
    r.render(scene, cam);
    r.setRenderTarget(null);
    r.render(this.scene, this.cam);
  }

  dispose() {
    this.rt.dispose();
    this.mat.dispose();
  }
}
