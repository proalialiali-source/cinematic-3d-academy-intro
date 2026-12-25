import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { World } from "./World";
import { ACT_STARTS, CUT_TIME, CUT_X, DURATION, LUT_FROM, LUT_TO, actAt, clamp01, easeInOut, lerp, smooth, span } from "./timing";

/** DOM nodes the engine drives every frame (no React re-renders at 60fps) */
export interface Hud {
  callouts: { label: HTMLElement; path: SVGPathElement; dot: SVGCircleElement }[];
  calloutLayer: HTMLElement;
  scissors: HTMLElement;
  rawTag: HTMLElement;
  goldTag: HTMLElement;
  bars: HTMLElement[];
  timecode: HTMLElement;
}

interface Events {
  onAct: (act: number) => void;
  onDone: () => void;
}

type V3 = [number, number, number];
interface Key {
  t: number;
  target: V3;
  az: number;
  el: number;
  dist: number;
  /** azimuth on portrait screens */
  paz: number;
}

const KEYS: Key[] = [
  { t: 0, target: [-6.4, 0.8, 0], az: -42, el: 1, dist: 5.4, paz: -44 },
  { t: 3.3, target: [-2.6, 1.05, 0], az: -27, el: 8, dist: 8.2, paz: -38 },
  { t: 4.2, target: [-1.6, 1.5, 0], az: -13, el: 7, dist: 10.2, paz: -26 },
  { t: 5.05, target: [0.3, 1.5, 0], az: -3, el: 5, dist: 8.8, paz: -12 },
  { t: 6.8, target: [0.4, 1.6, 0], az: 9, el: 9, dist: 10.6, paz: 14 },
  { t: 7.7, target: [-0.3, 1.45, 0], az: 37, el: 15, dist: 16, paz: 44 },
  { t: 10.2, target: [0.3, 1.4, 0], az: 29, el: 12, dist: 15.2, paz: 40 },
  { t: 11.7, target: [-0.45, 1.35, 0], az: -22, el: 13, dist: 22, paz: -47 },
  { t: 13, target: [-0.45, 1.35, 0], az: -15, el: 10, dist: 21, paz: -43 },
];

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uLine: { value: new THREE.Vector3(1, 0, 0) },
    uRaw: { value: 0 },
    uSweep: { value: 0 },
    uFlash: { value: 0 },
    uTime: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec2 uRes; uniform vec3 uLine;
    uniform float uRaw, uSweep, uFlash, uTime; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec2 d = vUv - 0.5;
      vec2 off = d * dot(d,d) * 0.006;
      vec3 c = vec3(texture2D(tDiffuse, vUv+off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv-off).b);
      float side = dot(uLine.xy, vUv*uRes) + uLine.z;
      float raw = smoothstep(-1.5, 1.5, side) * uRaw;
      float l = dot(c, vec3(0.2126,0.7152,0.0722));
      vec3 flatLog = mix(vec3(l), c, 0.08) * vec3(0.64,0.71,0.78) + vec3(0.072,0.082,0.096);
      vec3 gold = c * mix(vec3(1.0), vec3(1.07,1.01,0.92), uRaw);
      c = mix(gold, flatLog, raw);
      c += vec3(1.0,0.82,0.45) * exp(-abs(side)/1.4) * uSweep * 0.75;
      c *= 1.0 - smoothstep(0.35, 0.95, length(d*vec2(1.05,1.0))) * 0.55;
      c += (hash(vUv*uRes + fract(uTime)*91.7) - 0.5) * 0.022;
      c = mix(c, vec3(1.0,0.9,0.66), clamp(uFlash,0.0,1.0));
      gl_FragColor = vec4(c,1.0);
    }`,
};

/** procedural studio softboxes, baked into an environment map for the PBR materials */
function studioEnvironment(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#0d0806");
  const panel = (color: string, k: number, w: number, h: number, pos: V3) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }),
    );
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    scene.add(m);
  };
  panel("#ffdfb0", 4.5, 8, 3, [-5, 6, 5]);
  panel("#ffffff", 2.5, 1, 9, [8, 1, 3]);
  panel("#67e8f9", 1.6, 2, 6, [-8, 0, -2]);
  panel("#8b5cf6", 1.4, 6, 2, [3, -5, -4]);
  panel("#f59e0b", 2.2, 10, 1.2, [0, 2, -8]);
  panel("#fff1d6", 1.2, 14, 1, [0, 1, 9]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(scene, 0.03).texture;
  pmrem.dispose();
  return tex;
}

export class Engine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200);
  private world: World;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;
  private mobile: boolean;
  private reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  private t = 0;
  private clock = 0;
  private last = 0;
  private raf = 0;
  private act = -1;
  private playing = true;
  private frozen = false;
  private zoom: { at: number; length: number } | null = null;
  private done = false;
  private mouse = new THREE.Vector2();
  private tilt = new THREE.Vector2();
  private camPos = new THREE.Vector3();
  private camTarget = new THREE.Vector3();
  private snapCamera = true;
  private w = 1;
  private h = 1;
  private pr = 1;
  private slowFrames = 0;
  private v = new THREE.Vector3();

  constructor(
    private host: HTMLElement,
    private hud: Hud,
    private events: Events,
  ) {
    this.mobile = Math.min(window.innerWidth, window.innerHeight) < 640;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.pr = Math.min(window.devicePixelRatio || 1, this.mobile ? 1.6 : 2);
    this.renderer.domElement.className = "block h-full w-full";
    host.appendChild(this.renderer.domElement);

    this.scene.environment = studioEnvironment(this.renderer);
    this.scene.environmentIntensity = 0.9;
    const key = new THREE.DirectionalLight("#ffe2b8", 1.7);
    key.position.set(-5, 8, 7);
    const rimLight = new THREE.DirectionalLight("#8fd8ff", 0.9);
    rimLight.position.set(8, 3, -6);
    this.scene.add(key, rimLight, new THREE.AmbientLight("#4a2f20", 0.6));

    this.world = new World(this.mobile);
    this.scene.add(this.world.root);

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: this.mobile ? 2 : 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.45, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);

    this.resize();
    window.addEventListener("resize", this.resize);
    window.addEventListener("pointermove", this.onPointer, { passive: true });

    // ?t=5.2 freezes a frame (handy for art direction)
    const q = new URLSearchParams(window.location.search).get("t");
    if (q !== null && !Number.isNaN(Number(q))) {
      this.t = Number(q);
      this.frozen = true;
    }
    this.start();
  }

  /* ───────────── controls ───────────── */

  seek(act: number) {
    if (this.zoom) return;
    this.t = ACT_STARTS[act] + 0.001;
    this.playing = true;
    this.frozen = false;
  }

  toggle() {
    if (this.t >= DURATION) {
      this.t = 0;
      this.playing = true;
    } else this.playing = !this.playing;
    return this.playing;
  }

  enter(length = 1.35) {
    if (this.zoom || this.done) return;
    this.zoom = { at: this.clock, length };
  }

  replay() {
    this.t = 0;
    this.act = -1;
    this.zoom = null;
    this.done = false;
    this.playing = true;
    this.frozen = false;
    this.snapCamera = true;
    this.start();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resize);
    window.removeEventListener("pointermove", this.onPointer);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      mats.forEach((mat) => {
        (mat as THREE.MeshBasicMaterial).map?.dispose();
        mat.dispose();
      });
    });
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /* ───────────── loop ───────────── */

  private start() {
    cancelAnimationFrame(this.raf);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private onPointer = (e: PointerEvent) => {
    this.mouse.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
  };

  private resize = () => {
    this.w = Math.max(1, this.host.clientWidth);
    this.h = Math.max(1, this.host.clientHeight);
    this.renderer.setPixelRatio(this.pr);
    this.renderer.setSize(this.w, this.h, false);
    this.composer.setPixelRatio(this.pr);
    this.composer.setSize(this.w, this.h);
    this.camera.aspect = this.w / this.h;
    (this.grade.uniforms.uRes.value as THREE.Vector2).set(this.w, this.h);
    this.world.setPointScale((this.h * this.pr) / 900);
  };

  private cameraAt(t: number, pos: THREE.Vector3, target: THREE.Vector3) {
    let i = 0;
    while (i < KEYS.length - 2 && t > KEYS[i + 1].t) i++;
    const a = KEYS[i];
    const b = KEYS[i + 1];
    const k = smooth(span(t, a.t, b.t));
    const aspect = this.camera.aspect;
    const portrait = clamp01((1.3 - aspect) / 0.6);
    const fit = Math.min(2.2, Math.max(1, Math.pow(1.6 / aspect, 0.66)));
    const az = THREE.MathUtils.degToRad(lerp(lerp(a.az, b.az, k), lerp(a.paz, b.paz, k), portrait));
    const el = THREE.MathUtils.degToRad(lerp(a.el, b.el, k));
    // close-up acts need less pull-back than wide shots on narrow screens
    const wide = span(t, 6.8, 7.7);
    // the finale is seen at a steeper angle on portrait, so it can sit closer
    const finale = 1 - 0.07 * portrait * span(t, 10.2, 11.7);
    const dist = lerp(a.dist, b.dist, k) * lerp(1 + (fit - 1) * 0.75, fit, wide) * finale;
    target.set(lerp(a.target[0], b.target[0], k) - 0.7 * portrait * span(t, 10.2, 11.7), lerp(a.target[1], b.target[1], k), lerp(a.target[2], b.target[2], k));
    pos.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(dist).add(target);
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const raw = (now - this.last) / 1000;
    const dt = Math.min(0.1, Math.max(0, raw));
    this.last = now;
    this.clock += dt;
    if (this.playing && !this.frozen && !this.zoom) this.t = Math.min(DURATION, this.t + dt);
    const t = this.t;

    // adaptive resolution on slower GPUs
    if (raw > 1 / 40 && raw < 0.5) this.slowFrames++;
    else this.slowFrames = Math.max(0, this.slowFrames - 1);
    if (this.slowFrames > 45 && this.pr > 1) {
      this.pr = Math.max(1, this.pr - 0.35);
      this.slowFrames = 0;
      this.resize();
    }

    const act = actAt(t);
    if (act !== this.act) {
      this.act = act;
      this.events.onAct(act);
    }

    this.world.update(t, this.clock);

    // camera: choreography + damping + mouse micro-tilt
    const pos = new THREE.Vector3();
    const target = new THREE.Vector3();
    this.cameraAt(t, pos, target);
    const damp = this.snapCamera || this.frozen ? 1 : 1 - Math.exp(-dt * 6);
    this.snapCamera = false;
    this.camPos.lerp(pos, damp);
    this.camTarget.lerp(target, damp);
    this.tilt.lerp(this.reduced ? new THREE.Vector2() : this.mouse, 1 - Math.exp(-dt * 3.5));
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);
    const d = this.camPos.distanceTo(this.camTarget);
    this.camera.translateX((this.tilt.x * 0.035 + Math.sin(this.clock * 0.35) * 0.006) * d);
    this.camera.translateY((-this.tilt.y * 0.025 + Math.sin(this.clock * 0.5) * 0.004) * d);
    this.camera.lookAt(this.camTarget);

    let flash = 0;
    if (t >= CUT_TIME) flash = Math.exp(-(t - CUT_TIME) * 11) * 0.32;

    // CTA: fly through the playhead beam
    if (this.zoom) {
      const p = clamp01((this.clock - this.zoom.at) / this.zoom.length);
      const k = easeInOut(p);
      const x = this.world.playheadX;
      this.camera.position.lerp(this.v.set(x, 1.55, 0.95), k);
      const look = this.camTarget.clone().lerp(new THREE.Vector3(x, 1.55, -3), Math.min(1, k * 1.8));
      this.camera.lookAt(look);
      flash = Math.pow(span(p, 0.45, 1), 2);
      this.bloom.strength = 0.55 + k * 0.9;
      if (p >= 1 && !this.done) {
        this.done = true;
        cancelAnimationFrame(this.raf);
        this.events.onDone();
      }
    } else {
      this.bloom.strength = 0.55;
    }
    // lift the subject above the headline area (more for the finale with its CTA)
    const base = this.camera.aspect < 0.8 ? 0.045 : 0.085;
    const extra = this.camera.aspect < 0.8 ? 0 : 0.065;
    const lift = base + easeInOut(span(t, 10.2, 11.7)) * extra * (this.zoom ? 0 : 1);
    this.camera.setViewOffset(this.w, this.h, 0, this.h * lift, this.w, this.h);
    this.camera.updateMatrixWorld();

    this.updateGrade(t, flash);
    this.composer.render();
    this.updateHud(t);
  };

  private project(x: number, y: number, z: number) {
    this.v.set(x, y, z).project(this.camera);
    return { x: (this.v.x * 0.5 + 0.5) * this.w, y: (-this.v.y * 0.5 + 0.5) * this.h, front: this.v.z < 1 };
  }

  private updateGrade(t: number, flash: number) {
    const u = this.grade.uniforms;
    const x = this.world.lutX;
    // screen-space split line that follows the 3D LUT plane (y is flipped to UV space)
    const a = this.project(x, -1.8, 0);
    const b = this.project(x, 5.4, 0);
    const c = this.project(x + 1, 1.6, 0);
    const ay = this.h - a.y;
    let nx = -(this.h - b.y - ay);
    let ny = b.x - a.x;
    const len = Math.hypot(nx, ny) || 1;
    nx /= len;
    ny /= len;
    if (nx * (c.x - a.x) + ny * (this.h - c.y - ay) < 0) {
      nx = -nx;
      ny = -ny;
    }
    (u.uLine.value as THREE.Vector3).set(nx, ny, -(nx * a.x + ny * ay));
    u.uRaw.value = smooth(span(t, 6.8, 7.4)) * (1 - span(t, LUT_TO - 0.2, LUT_TO + 0.15));
    u.uSweep.value = span(t, LUT_FROM - 0.1, LUT_FROM + 0.15) * (1 - span(t, LUT_TO - 0.25, LUT_TO));
    u.uFlash.value = flash;
    u.uTime.value = this.clock;
  }

  private updateHud(t: number) {
    const { hud, w, h } = this;
    const narrow = w < 768;
    const fade = (el: HTMLElement, o: number) => {
      el.style.opacity = String(o);
      el.style.visibility = o > 0.01 ? "visible" : "hidden";
    };
    const place = (el: HTMLElement, x: number, y: number) => {
      const half = el.offsetWidth / 2;
      const cx = Math.min(w - half - 8, Math.max(half + 8, x));
      el.style.transform = `translate3d(${cx - half}px, ${y - el.offsetHeight / 2}px, 0)`;
    };
    const hidden = this.zoom ? 0 : 1;

    // scissors marker on the razor
    const sc = this.project(CUT_X, 2.05, 0.6);
    fade(hud.scissors, hidden * span(t, CUT_TIME - 0.5, CUT_TIME - 0.25) * (1 - span(t, CUT_TIME + 0.9, CUT_TIME + 1.3)));
    place(hud.scissors, sc.x, sc.y);

    // LUT before / after tags
    const lutO = hidden * span(t, LUT_FROM - 0.2, LUT_FROM + 0.1) * (1 - span(t, LUT_TO - 0.3, LUT_TO));
    const top = this.project(this.world.lutX, 5.45, 0);
    const ty = Math.min(h * 0.55, Math.max(narrow ? 96 : 104, top.y));
    fade(hud.rawTag, lutO);
    fade(hud.goldTag, lutO);
    place(hud.goldTag, top.x - 66, ty);
    place(hud.rawTag, Math.max(top.x + 60, hud.goldTag.offsetWidth + 70), ty);

    // technical callouts
    const show = hidden * span(t, 8.1, 8.5) * (1 - span(t, 10.0, 10.2));
    fade(hud.calloutLayer, show);
    if (show > 0.01) {
      const [, v2, v1, a1] = this.world.trackY;
      const anchors = [this.project(-4.6, v2 + 0.1, 0.2), this.project(-3.1, v1 - 0.1, 0.2), this.project(-1.6, a1, 0.1)];
      const rows = narrow ? [86, 128, 170] : [h * 0.17, h * 0.36, h * 0.66];
      hud.callouts.forEach((c, i) => {
        const p = anchors[i];
        const x = narrow ? 12 : Math.max(20, w * 0.035);
        const y = rows[i];
        c.label.style.transform = `translate3d(${x}px, ${y - c.label.offsetHeight / 2}px, 0)`;
        const sx = x + c.label.offsetWidth;
        const reveal = easeInOut(span(t, 8.1 + i * 0.18, 8.7 + i * 0.18));
        c.label.style.opacity = String(span(t, 8.1 + i * 0.18, 8.4 + i * 0.18));
        const elbow = narrow ? w - 14 - (2 - i) * 14 : sx + 36;
        const mid = narrow ? `L ${elbow} ${Math.max(y, Math.min(p.y - 24, 200))}` : "";
        c.path.setAttribute("d", `M ${sx} ${Math.round(y) + 0.5} L ${elbow} ${Math.round(y) + 0.5} ${mid} L ${p.x} ${p.y}`);
        c.path.style.strokeDashoffset = String(1 - reveal);
        c.dot.setAttribute("cx", String(p.x));
        c.dot.setAttribute("cy", String(p.y));
        c.dot.style.opacity = String(span(reveal, 0.85, 1));
      });
    }

    // progress + timecode
    hud.bars.forEach((el, i) => {
      const end = ACT_STARTS[i + 1] ?? DURATION;
      el.style.transform = `scaleX(${span(t, ACT_STARTS[i], end)})`;
    });
    const s = Math.floor(t);
    const f = Math.floor((t % 1) * 24);
    hud.timecode.textContent = `00:00:${String(s).padStart(2, "0")}:${String(f).padStart(2, "0")}`;
  }
}
