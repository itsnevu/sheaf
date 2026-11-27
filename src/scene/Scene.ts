import {
  CatmullRomCurve3, Color, ColorManagement, Euler, LinearSRGBColorSpace, MathUtils, Matrix4, PerspectiveCamera,
  Scene as ThreeScene, Vector3, WebGLRenderer,
} from 'three';
import { brandColors, COPY } from '@/brand/tokens';
import { CAMERA } from '@/motion/camera';
import { DEVICE, SCENE } from '@/motion/tokens';
import { Particles } from './Particles';
import { Shards } from './Shards';
import { Lattice } from './Lattice';
import { Post } from './Post';
import { Labels, type LabelDef } from './Labels';
import { transition, weights } from './states';

export interface SceneOpts {
  mobile: boolean;
  /** run the post pass (chromatic aberration + transitions) */
  post: boolean;
}

/** share of the viewport the world is shifted by, away from the copy column */
const SHIFT = { desk: [0.18, 0], mobile: [0, 0.14] };
const ss = (a: number, b: number, x: number) => MathUtils.smoothstep(x, a, b);
const bell = (a: number, b: number) => (s: number) => ss(a, a + 0.08, s) * (1 - ss(b - 0.08, b, s));

/** The one persistent scene behind every act: mounted once, updated each frame with scene time s. */
export class Scene {
  readonly renderer: WebGLRenderer;
  private readonly scene = new ThreeScene();
  private readonly cam = new PerspectiveCamera(36, 1, 0.1, 200);
  private readonly particles: Particles;
  private readonly shards: Shards;
  private readonly lattice: Lattice;
  private readonly post: Post | null;
  private readonly labels: Labels;
  private readonly path = new CatmullRomCurve3(CAMERA.map((k) => new Vector3(...k.pos)));
  private readonly aim = new CatmullRomCurve3(CAMERA.map((k) => new Vector3(...k.tgt)));
  private readonly latRot = new Matrix4();
  private readonly eul = new Euler();
  private t = 0;
  private w = 1;
  private h = 1;

  constructor(canvas: HTMLCanvasElement, notes: HTMLElement, opts: SceneOpts) {
    ColorManagement.enabled = false; // brand hex values pass straight through: a flat, printed look
    this.renderer = new WebGLRenderer({ canvas, antialias: !opts.post, alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    const brand = brandColors();
    const bg = new Color(brand.bg);
    const ink = new Color(brand.primary);
    this.renderer.setClearColor(bg, 1);
    const n = Math.round(SCENE.particles.desktop * (opts.mobile ? DEVICE.mobileParticles : 1));
    this.particles = new Particles(n, ink, COPY.wordmark, opts.mobile ? 0.055 : 0.046);
    this.shards = new Shards(new Color(brand.surface), ink);
    this.lattice = new Lattice(ink);
    this.post = opts.post ? new Post(bg, ink) : null;
    this.scene.add(this.particles.mesh, this.shards.mesh, this.lattice.lines);
    this.labels = new Labels(notes, this.labelDefs());
    this.resize();
  }

  /** labels name what the world shows, in the page's own words (the architecture's five layers) */
  private labelDefs(): LabelDef[] {
    const names: readonly string[] = COPY.labels;
    const at = (i: number) => (o: Vector3) => o.copy(this.lattice.nodes[i]).multiplyScalar(this.lattice.scale(weights(this.sNow))).applyMatrix4(this.latRot);
    return [
      { text: names[0], anchor: (o: Vector3) => o.set(1.1, 2.6, 0.35), vis: bell(0.7, 1.25) },
      { text: names[1], anchor: at(47), vis: bell(2.3, 2.95) },
      { text: names[2], anchor: at(0), vis: bell(2.36, 2.95) },
      { text: names[3], anchor: at(15), vis: bell(3.3, 3.95) },
      { text: names[4], anchor: at(32), vis: bell(3.36, 3.95) },
    ].filter((d) => d.text);
  }

  private sNow = 0;

  resize() {
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, DEVICE.dprMax);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.w, this.h, false);
    this.cam.aspect = this.w / this.h;
    const [sx, sy] = this.w <= DEVICE.mobileMax ? SHIFT.mobile : SHIFT.desk;
    this.cam.setViewOffset(this.w, this.h, -this.w * sx, this.h * sy, this.w, this.h);
    this.cam.updateProjectionMatrix();
    this.post?.setSize(this.w * dpr, this.h * dpr);
  }

  /** place the camera at scene time s, nudged by the visitor's drag (yaw, pitch in radians) */
  private camera(s: number, yaw: number, pitch: number) {
    const keys = CAMERA;
    const last = keys.length - 1;
    let k = 0;
    while (k < last - 1 && s > keys[k + 1].s) k++;
    const f = MathUtils.clamp((s - keys[k].s) / (keys[k + 1].s - keys[k].s), 0, 1);
    const u = (k + f) / last;
    const pos = this.path.getPoint(u);
    const tgt = this.aim.getPoint(u);
    const off = pos.sub(tgt);
    off.applyAxisAngle(new Vector3(0, 1, 0), yaw);
    const right = new Vector3().crossVectors(off, new Vector3(0, 1, 0)).normalize();
    off.applyAxisAngle(right, pitch);
    this.cam.position.copy(tgt).add(off);
    this.cam.up.set(0, 1, 0);
    this.cam.lookAt(tgt);
    this.cam.rotateZ(MathUtils.lerp(keys[k].roll, keys[k + 1].roll, f));
    const fov = MathUtils.lerp(keys[k].fov, keys[k + 1].fov, f);
    if (Math.abs(fov - this.cam.fov) > 1e-3) {
      this.cam.fov = fov;
      this.cam.updateProjectionMatrix();
    }
  }

  update(dt: number, s: number, yaw = 0, pitch = 0) {
    this.t += dt;
    this.sNow = s;
    const w = weights(s);
    this.latRot.makeRotationFromEuler(this.eul.set(0.35, this.t * 0.12 + s * SCENE.latticeSpin, 0));
    this.camera(s, yaw, pitch);
    this.particles.update(w, this.t, this.latRot, this.lattice.scale(w));
    this.shards.update(w, this.t, this.latRot);
    this.lattice.update(w, this.latRot);
    this.labels.update(this.cam, s, dt, this.w, this.h, 0, 0);
    if (this.post) {
      const tr = transition(s);
      this.post.render(this.renderer, this.scene, this.cam, tr.fx, tr.mix, this.t);
    } else this.renderer.render(this.scene, this.cam);
  }

  dispose() {
    this.particles.dispose();
    this.shards.dispose();
    this.lattice.dispose();
    this.post?.dispose();
    this.labels.dispose();
    this.renderer.dispose();
  }
}
