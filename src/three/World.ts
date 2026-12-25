import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { beamTexture, clipTexture, glowTexture, rulerTexture, textTexture, type Scene } from "./textures";
import { CUT_TIME, CUT_X, LUT_FROM, LUT_TO, easeInOut, easeOut, easeOutBack, lerp, rng, smooth, span } from "./timing";

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;
const hdr = (hex: string, k: number) => new THREE.Color(hex).multiplyScalar(k);

function roundedRect(path: THREE.Path, w: number, h: number, r: number) {
  const x = -w / 2;
  const y = -h / 2;
  path.moveTo(x + r, y);
  path.lineTo(x + w - r, y);
  path.quadraticCurveTo(x + w, y, x + w, y + r);
  path.lineTo(x + w, y + h - r);
  path.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  path.lineTo(x + r, y + h);
  path.quadraticCurveTo(x, y + h, x, y + h - r);
  path.lineTo(x, y + r);
  path.quadraticCurveTo(x, y, x + r, y);
}

/** beveled golden frame */
function rimGeometry(w: number, h: number) {
  const shape = new THREE.Shape();
  roundedRect(shape, w, h, 0.11);
  const hole = new THREE.Path();
  roundedRect(hole, w - 0.085, h - 0.085, 0.075);
  shape.holes.push(hole);
  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.035,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.016,
    bevelSegments: 3,
    curveSegments: 8,
  });
}

interface Clip {
  group: THREE.Group;
  rim: THREE.MeshStandardMaterial;
}

interface TimedClip extends Clip {
  x: number;
  w: number;
  track: number;
  delay: number;
  from: THREE.Vector3;
  spin: number;
}

const TRACKS = [
  { id: "FX", y: 3.3, lift: 0.95, h: 0.56, accent: "#a78bfa" },
  { id: "V2", y: 2.3, lift: 0.9, h: 0.78, accent: "#22d3ee" },
  { id: "V1", y: 0.98, lift: 0, h: 1.5, accent: "#f59e0b" },
  { id: "A1", y: -0.52, lift: 0, h: 1.12, accent: "#8b5cf6" },
];

export class World {
  root = new THREE.Group();
  playheadX = -7;
  lutX = -11;
  trackY = TRACKS.map((t) => t.y);

  private mobile: boolean;
  private clips: TimedClip[] = [];
  private hero!: Clip;
  private halves: Clip[] = [];
  private seams: THREE.Mesh[] = [];
  private slash!: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private lanes: THREE.Group[] = [];
  private bars!: THREE.InstancedMesh;
  private barEnv: number[] = [];
  private barColors: THREE.Color[] = [];
  private playhead = new THREE.Group();
  private playLight = new THREE.PointLight("#ffb84d", 9, 9, 1.6);
  private sheets: THREE.MeshBasicMaterial[] = [];
  private curveMesh!: THREE.Mesh;
  private keyframes: { mesh: THREE.Group; at: number }[] = [];
  private handles!: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private lut = new THREE.Group();
  private lutMat!: THREE.ShaderMaterial;
  private lutFrame!: THREE.MeshBasicMaterial;
  private sparkGeo = new THREE.BufferGeometry();
  private sparks: { t: number; life: number; p: THREE.Vector3; v: THREE.Vector3 }[] = [];
  private dustMat!: THREE.ShaderMaterial;
  private glow = glowTexture();
  private dummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();

  constructor(mobile: boolean) {
    this.mobile = mobile;
    this.buildStage();
    this.buildClips();
    this.buildWaveform();
    this.buildPlayhead();
    this.buildKeyframes();
    this.buildLut();
    this.buildSparks();
    this.buildDust();
  }

  /* ───────────── builders ───────────── */

  private buildStage() {
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(90, 32, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `
          varying vec3 vP;
          void main(){
            vec3 d = normalize(vP);
            vec3 low = vec3(0.0035,0.0026,0.0022);
            vec3 mid = vec3(0.0125,0.0078,0.0050);
            vec3 c = mix(low, mid, smoothstep(-0.6,0.25,d.y));
            float halo = pow(max(dot(d, normalize(vec3(0.0,0.08,-1.0))),0.0), 6.0);
            c += vec3(0.040,0.017,0.004) * halo;
            gl_FragColor = vec4(c,1.0);
          }`,
      }),
    );
    this.root.add(sky);

    const floorGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 11),
      new THREE.MeshBasicMaterial({ map: this.glow, color: "#8a4a12", opacity: 0.38, ...additive }),
    );
    floorGlow.rotation.x = -Math.PI / 2;
    floorGlow.position.y = -1.75;
    this.root.add(floorGlow);

    const grid = new THREE.GridHelper(60, 60, "#6b4a24", "#3a2716");
    grid.position.y = -1.78;
    const gm = grid.material as THREE.Material;
    gm.transparent = true;
    gm.opacity = 0.22;
    this.root.add(grid);

    const ruler = new THREE.Mesh(
      new THREE.PlaneGeometry(17.6, 0.55),
      new THREE.MeshBasicMaterial({ map: rulerTexture(), transparent: true, opacity: 0.8, depthWrite: false }),
    );
    ruler.position.set(0, -1.42, 0.05);
    this.root.add(ruler);

    const hair = new THREE.BoxGeometry(17.8, 0.008, 0.008);
    TRACKS.forEach((tr) => {
      const lane = new THREE.Group();
      const bed = new THREE.Mesh(
        new THREE.PlaneGeometry(17.8, tr.h + 0.14),
        new THREE.MeshBasicMaterial({ color: "#4a2e1a", transparent: true, opacity: 0.17, depthWrite: false }),
      );
      bed.position.z = -0.36;
      lane.add(bed);
      [-1, 1].forEach((s) => {
        const line = new THREE.Mesh(hair, new THREE.MeshBasicMaterial({ color: "#d99a3d", transparent: true, opacity: 0.28 }));
        line.position.set(0, (s * (tr.h + 0.14)) / 2, -0.34);
        lane.add(line);
      });
      const tag = new THREE.Mesh(
        new RoundedBoxGeometry(0.72, Math.min(tr.h, 0.8), 0.16, 3, 0.06),
        new THREE.MeshStandardMaterial({ color: "#1d130d", metalness: 0.6, roughness: 0.35 }),
      );
      tag.position.x = -9.4;
      const txt = new THREE.Mesh(
        new THREE.PlaneGeometry(0.68, 0.34),
        new THREE.MeshBasicMaterial({ map: textTexture(tr.id, tr.accent), transparent: true }),
      );
      txt.position.set(-9.4, 0, 0.09);
      lane.add(tag, txt);
      lane.position.y = tr.y;
      this.lanes.push(lane);
      this.root.add(lane);
    });
  }

  private makeClip(w: number, h: number, map: THREE.Texture, accent: string, faceOpacity = 0.93): Clip {
    const group = new THREE.Group();
    const glass = new THREE.MeshPhysicalMaterial({
      color: "#ffe9cc",
      roughness: 0.42,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.12,
      ior: 1.45,
      envMapIntensity: 1.1,
      ...(this.mobile
        ? { transparent: true, opacity: 0.24, depthWrite: false }
        : { transmission: 0.93, thickness: 0.5 }),
    });
    const body = new THREE.Mesh(new RoundedBoxGeometry(w, h, 0.3, 4, 0.1), glass);
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(w - 0.13, h - 0.13),
      new THREE.MeshBasicMaterial({ map, transparent: true, opacity: faceOpacity, color: hdr("#ffffff", 1.08) }),
    );
    face.position.z = 0.158;
    const rim = new THREE.MeshStandardMaterial({
      color: "#e2ab52",
      metalness: 1,
      roughness: 0.24,
      emissive: "#f59e0b",
      emissiveIntensity: 0.12,
      envMapIntensity: 1.5,
    });
    const frame = new THREE.Mesh(rimGeometry(w, h), rim);
    frame.position.z = 0.135;
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(0.3, w * 0.55), 0.028, 0.05),
      new THREE.MeshBasicMaterial({ color: hdr(accent, 2.6) }),
    );
    strip.position.set(0, h / 2 + 0.045, 0.1);
    const under = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 1.05, 0.3),
      new THREE.MeshBasicMaterial({ map: this.glow, color: accent, opacity: 0.55, ...additive }),
    );
    under.position.set(0, -h / 2 - 0.02, 0.2);
    group.add(body, face, frame, strip, under);
    return { group, rim };
  }

  private buildClips() {
    const add = (track: number, a: number, b: number, scenes: Scene[], name: string, delay: number, from: [number, number, number], seed: number) => {
      const tr = TRACKS[track];
      const w = b - a;
      const map = clipTexture(w, tr.h, scenes, name, tr.accent, seed);
      const clip = this.makeClip(w, tr.h, map, tr.accent, track === 0 ? 0.68 : 0.93);
      this.root.add(clip.group);
      this.clips.push({ ...clip, x: (a + b) / 2, w, track, delay, from: new THREE.Vector3(...from), spin: (seed % 2 ? 1 : -1) * 0.5 });
    };
    add(2, -8.6, -4.4, ["dunes", "sunset"], "A001_DESERT.mov", 0.15, [-1.5, 1.2, 3], 1);
    add(1, -6.6, -2.6, ["city", "portrait"], "B_ROLL_NIGHT.mp4", 0.55, [0.5, 2.5, 2], 2);
    add(2, 4.4, 8.6, ["ocean", "forest"], "C014_OCEAN.mov", 1.5, [3, -0.5, 2.5], 3);
    add(1, -0.9, 2.7, ["portrait", "city"], "INTERVIEW_02.mp4", 1.05, [0, 3, 1.5], 4);
    add(1, 4.8, 7.8, ["forest", "dunes"], "DRONE_4K.mp4", 1.8, [3, 2, 1], 5);
    add(0, -4.6, -2.0, ["city"], "✦ GLOW FX", 1.3, [-2, 2, -2], 6);
    add(0, 1.2, 3.4, ["portrait"], "✦ LIGHT LEAK", 1.95, [1, 2.5, -2], 7);
    add(0, 5.6, 7.2, ["sunset"], "✦ TITLE", 2.2, [3, 1.5, -1], 8);

    // hero clip (V1): whole before the razor, two halves after
    const h = TRACKS[2].h;
    const full = 8.4;
    const map = clipTexture(full, h, ["sunset", "portrait", "city", "sunset"], "HERO_SCENE_FINAL.mov   00:00:12:08", "#f59e0b", 21);
    this.hero = this.makeClip(full, h, map, "#f59e0b");
    this.root.add(this.hero.group);
    this.clips.push({ ...this.hero, x: 0, w: full, track: 2, delay: 0.75, from: new THREE.Vector3(0, -0.6, 4), spin: 0 });

    const widths = [CUT_X + full / 2, full / 2 - CUT_X];
    widths.forEach((w, i) => {
      const m = map.clone();
      m.repeat.set(w / full, 1);
      m.offset.set(i === 0 ? 0 : widths[0] / full, 0);
      m.needsUpdate = true;
      const half = this.makeClip(w, h, m, "#f59e0b");
      const seam = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, h - 0.08, 0.05),
        new THREE.MeshBasicMaterial({ color: hdr("#fcd34d", 3) }),
      );
      seam.position.set((i === 0 ? 1 : -1) * (w / 2), 0, 0.19);
      half.group.add(seam);
      this.seams.push(seam);
      this.halves.push(half);
      this.root.add(half.group);
    });

    this.slash = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 4.4), new THREE.MeshBasicMaterial({ map: this.glow, color: hdr("#fff1c2", 3), ...additive }));
    this.slash.position.set(CUT_X, TRACKS[2].y, 0.6);
    this.slash.rotation.z = -0.22;
    this.root.add(this.slash);
  }

  private buildWaveform() {
    const n = this.mobile ? 120 : 170;
    const r = rng(77);
    this.bars = new THREE.InstancedMesh(
      new RoundedBoxGeometry(1, 1, 1, 1, 0.2),
      new THREE.MeshBasicMaterial(),
      n,
    );
    const stops = ["#22d3ee", "#8b5cf6", "#f59e0b", "#22d3ee"].map((c) => new THREE.Color(c));
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const s = Math.min(2.999, u * 3);
      const k = Math.floor(s);
      this.barColors.push(stops[k].clone().lerp(stops[k + 1], s - k));
      this.barEnv.push(0.16 + Math.abs(Math.sin(u * 23) * 0.45 + Math.sin(u * 61) * 0.2) + r() * 0.28);
      this.bars.setColorAt(i, this.barColors[i]);
    }
    this.bars.frustumCulled = false;
    this.root.add(this.bars);
  }

  private buildPlayhead() {
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 6.9, 10), new THREE.MeshBasicMaterial({ color: hdr("#fcd34d", 4) }));
    core.position.set(0, 1.95, 0.5);
    this.playhead.add(core);

    const beam = beamTexture();
    [0, Math.PI / 2].forEach((ry, i) => {
      const mat = new THREE.MeshBasicMaterial({ map: beam, color: "#f59e0b", side: THREE.DoubleSide, ...additive });
      this.sheets.push(mat);
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(i ? 0.9 : 1.5, 10.5), mat);
      sheet.rotation.y = ry;
      sheet.position.set(0, 2.9, 0.5);
      this.playhead.add(sheet);
    });

    const shape = new THREE.Shape();
    shape.moveTo(-0.24, 0.42);
    shape.lineTo(0.24, 0.42);
    shape.lineTo(0.24, 0.16);
    shape.lineTo(0, -0.1);
    shape.lineTo(-0.24, 0.16);
    shape.closePath();
    const head = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: 0.09, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.035, bevelSegments: 3 }),
      new THREE.MeshStandardMaterial({ color: "#fbbf24", metalness: 0.85, roughness: 0.2, emissive: "#f59e0b", emissiveIntensity: 0.55 }),
    );
    head.position.set(0, 5.4, 0.45);
    const foot = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.6), new THREE.MeshBasicMaterial({ map: this.glow, color: "#f59e0b", ...additive }));
    foot.position.set(0, -1.45, 0.55);
    this.playLight.position.set(0, 1, 1.1);
    this.playhead.add(head, foot, this.playLight);
    this.root.add(this.playhead);
  }

  private buildKeyframes() {
    const pts = [
      [-3.5, 1.98],
      [-2.1, 2.55],
      [-0.7, 2.12],
      [0.9, 2.68],
      [2.3, 2.15],
      [3.8, 2.5],
    ].map(([x, y]) => new THREE.Vector3(x, y, 0.42));
    const path = new THREE.CurvePath<THREE.Vector3>();
    const handlePts: THREE.Vector3[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = new THREE.Vector3((b.x - a.x) * 0.5, 0, 0);
      path.add(new THREE.CubicBezierCurve3(a, a.clone().add(dx), b.clone().sub(dx), b));
    }
    this.curveMesh = new THREE.Mesh(new THREE.TubeGeometry(path, 300, 0.014, 6), new THREE.MeshBasicMaterial({ color: hdr("#fcd34d", 1.9) }));
    this.root.add(this.curveMesh);

    const diamond = new THREE.OctahedronGeometry(0.15);
    const mat = new THREE.MeshStandardMaterial({ color: "#ffd36b", metalness: 0.8, roughness: 0.18, emissive: "#f59e0b", emissiveIntensity: 0.9, flatShading: true });
    pts.forEach((p, i) => {
      const g = new THREE.Group();
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: "#f59e0b", opacity: 0.75, ...additive }));
      halo.scale.setScalar(0.7);
      g.add(new THREE.Mesh(diamond, mat), halo);
      g.position.copy(p);
      this.keyframes.push({ mesh: g, at: CUT_TIME + 0.2 + i * 0.17 });
      this.root.add(g);
      if (i === 1 || i === 3) {
        handlePts.push(new THREE.Vector3(p.x - 0.55, p.y, p.z), new THREE.Vector3(p.x + 0.55, p.y, p.z));
      }
    });
    this.handles = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(handlePts),
      new THREE.LineBasicMaterial({ color: "#fff1cc", transparent: true }),
    );
    handlePts.forEach((p) => {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), new THREE.MeshBasicMaterial({ color: "#fff1cc" }));
      dot.position.copy(p);
      this.handles.add(dot);
    });
    this.root.add(this.handles);
  }

  private buildLut() {
    this.lutMat = new THREE.ShaderMaterial({
      ...additive,
      side: THREE.DoubleSide,
      uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `
        varying vec2 vUv; uniform float uOpacity; uniform float uTime;
        void main(){
          vec3 c = mix(vec3(0.95,0.45,0.05), vec3(0.08,0.55,0.62), smoothstep(0.15,0.95,vUv.y));
          c = mix(c, vec3(0.45,0.2,0.75), smoothstep(0.5,1.0,vUv.x)*0.45);
          vec2 g = abs(fract(vUv*vec2(6.0,12.0))-0.5);
          float grid = smoothstep(0.47,0.5,max(g.x,g.y));
          float edge = 1.0 - smoothstep(0.0,0.035, min(min(vUv.x,1.0-vUv.x), min(vUv.y,1.0-vUv.y)));
          float scan = exp(-pow((vUv.y - fract(uTime*0.6))*18.0, 2.0));
          float a = 0.13 + grid*0.2 + edge*0.55 + scan*0.2;
          gl_FragColor = vec4(c*a*uOpacity, 1.0);
        }`,
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 7.2), this.lutMat);
    plane.rotation.y = Math.PI / 2;
    this.lut.add(plane);
    this.lutFrame = new THREE.MeshBasicMaterial({ color: hdr("#fcd34d", 2.2), transparent: true });
    const v = new THREE.BoxGeometry(0.022, 7.2, 0.022);
    const hz = new THREE.BoxGeometry(0.022, 0.022, 3.4);
    [-1, 1].forEach((s) => {
      const a = new THREE.Mesh(v, this.lutFrame);
      a.position.z = s * 1.7;
      const b = new THREE.Mesh(hz, this.lutFrame);
      b.position.y = s * 3.6;
      this.lut.add(a, b);
    });
    this.lut.position.y = 1.8;
    this.root.add(this.lut);
  }

  private buildSparks() {
    const r = rng(5);
    const burst = (t: number, x: number, y: number, count: number, speed: number, spreadY: number) => {
      for (let i = 0; i < count; i++) {
        const a = r() * Math.PI * 2;
        const s = speed * (0.3 + r());
        this.sparks.push({
          t,
          life: 0.35 + r() * 0.6,
          p: new THREE.Vector3(x, y + (r() - 0.5) * spreadY, 0.3),
          v: new THREE.Vector3(Math.cos(a) * s, Math.sin(a) * s * 0.8, (r() - 0.25) * s),
        });
      }
    };
    this.clips.forEach((c) => {
      const tr = TRACKS[c.track];
      [-1, 1].forEach((s) => burst(c.delay + 0.5, c.x + (s * c.w) / 2, tr.y, 16, 1.5, tr.h));
    });
    burst(CUT_TIME, CUT_X, TRACKS[2].y, this.mobile ? 110 : 220, 3.4, TRACKS[2].h * 1.1);
    const n = this.sparks.length;
    this.sparkGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.sparkGeo.setAttribute("aAlpha", new THREE.BufferAttribute(new Float32Array(n), 1));
    const pts = new THREE.Points(
      this.sparkGeo,
      new THREE.ShaderMaterial({
        ...additive,
        uniforms: { uMap: { value: this.glow } },
        vertexShader: `attribute float aAlpha; varying float vA; void main(){ vA=aAlpha; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize = aAlpha>0.0 ? clamp(130.0*(0.4+aAlpha)/-mv.z, 1.0, 40.0) : 0.0; gl_Position=projectionMatrix*mv; }`,
        fragmentShader: `uniform sampler2D uMap; varying float vA; void main(){ float a=texture2D(uMap,gl_PointCoord).a; gl_FragColor=vec4(vec3(3.5,2.2,0.8)*a*vA, 1.0); }`,
      }),
    );
    pts.frustumCulled = false;
    this.root.add(pts);
  }

  private buildDust() {
    const n = this.mobile ? 380 : 850;
    const r = rng(1234);
    const pos = new Float32Array(n * 3);
    const seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos.set([(r() - 0.5) * 30, r() * 12, -7 + r() * 16], i * 3);
      seed[i] = r();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    this.dustMat = new THREE.ShaderMaterial({
      ...additive,
      uniforms: { uTime: { value: 0 }, uMap: { value: this.glow }, uScale: { value: 1 } },
      vertexShader: `
        attribute float aSeed; uniform float uTime; uniform float uScale; varying float vA;
        void main(){
          vec3 p = position;
          p.y = mod(p.y - uTime*(0.12+aSeed*0.22), 12.0) - 3.0;
          p.x += sin(uTime*0.35 + aSeed*40.0)*0.45;
          p.z += cos(uTime*0.27 + aSeed*23.0)*0.3;
          vec4 mv = modelViewMatrix*vec4(p,1.0);
          float d = -mv.z;
          gl_PointSize = clamp((14.0 + aSeed*aSeed*60.0)*uScale/d, 1.0, 34.0*uScale);
          vA = (0.25 + 0.75*abs(sin(uTime*(0.4+aSeed)+aSeed*9.0))) * smoothstep(1.0,4.0,d) * (d < 5.0 ? 0.4 : 0.8);
          gl_Position = projectionMatrix*mv;
        }`,
      fragmentShader: `uniform sampler2D uMap; varying float vA; void main(){ float a=texture2D(uMap,gl_PointCoord).a; gl_FragColor=vec4(vec3(1.0,0.66,0.26)*a*vA*0.85, 1.0); }`,
    });
    const dust = new THREE.Points(geo, this.dustMat);
    dust.frustumCulled = false;
    this.root.add(dust);
  }

  setPointScale(s: number) {
    this.dustMat.uniforms.uScale.value = s;
  }

  /* ───────────── animation: pure function of timeline t (+ ambient clock) ───────────── */

  update(t: number, clock: number) {
    const lift = easeInOut(span(t, 3.6, 4.6));
    TRACKS.forEach((tr, i) => {
      this.trackY[i] = tr.y + tr.lift * lift;
      this.lanes[i].position.y = this.trackY[i];
    });

    const harmony = easeInOut(span(t, 10.2, 11.5));
    const cut = span(t, CUT_TIME, CUT_TIME + 0.75);
    const isCut = t >= CUT_TIME;

    this.clips.forEach((c, i) => {
      const p = span(t, c.delay, c.delay + 0.75);
      const k = 1 - easeOutBack(p);
      c.group.visible = p > 0;
      const float = Math.sin(clock * 0.9 + i * 1.7) * 0.022;
      c.group.position.set(c.x + c.from.x * k, this.trackY[c.track] + c.from.y * k + float, c.from.z * k + (c.track === 0 ? -0.15 : 0));
      c.group.rotation.set(0, c.spin * k, c.spin * 0.3 * k);
      c.group.scale.setScalar(lerp(0.6, 1, easeOut(p)));
      const since = t - (c.delay + 0.5);
      c.rim.emissiveIntensity = 0.12 + (since > 0 ? Math.exp(-since * 5) * 2.4 : 0);
    });

    // razor cut
    if (isCut) this.hero.group.visible = false;
    const push = cut > 0 ? easeOutBack(cut) : 0;
    const gap = lerp(0.36, 0.06, harmony) * push;
    const depth = push * (1 - harmony);
    const full = 8.4;
    const widths = [CUT_X + full / 2, full / 2 - CUT_X];
    this.halves.forEach((h, i) => {
      const dir = i === 0 ? -1 : 1;
      h.group.visible = isCut;
      h.group.position.set(CUT_X + (dir * widths[i]) / 2 + dir * gap, this.trackY[2] + Math.sin(clock * 0.9 + i * 2) * 0.022 + dir * 0.05 * depth, dir * 0.28 * depth);
      h.group.rotation.set(0, -dir * 0.055 * depth, -dir * 0.012 * depth);
      h.rim.emissiveIntensity = 0.12 + (isCut ? Math.exp(-(t - CUT_TIME) * 3) * 1.8 : 0);
      (this.seams[i].material as THREE.MeshBasicMaterial).color.set("#fcd34d").multiplyScalar(lerp(3.2, 0.8, span(t, CUT_TIME, 9)));
    });
    const sl = t - CUT_TIME;
    this.slash.visible = sl > -0.05 && sl < 0.6;
    this.slash.material.opacity = Math.exp(-Math.abs(sl) * 8);
    this.slash.scale.set(1 + Math.max(0, sl) * 2, 0.4 + easeOut(span(t, CUT_TIME - 0.05, CUT_TIME + 0.15)), 1);

    // playhead choreography
    let px = lerp(-7, -5.6, span(t, 0, 3.6));
    if (t > 3.6) px = lerp(-5.6, CUT_X, Math.pow(span(t, 3.6, CUT_TIME), 2.6));
    if (t > 5.6) px = lerp(CUT_X, 2.2, smooth(span(t, 5.6, 10.2)));
    if (t > 10.2) px = lerp(2.2, CUT_X, easeInOut(span(t, 10.2, 11.8)));
    this.playheadX = px;
    this.playhead.position.x = px;
    const flicker = 0.92 + Math.sin(clock * 9) * 0.04 + Math.sin(clock * 23) * 0.03;
    const boost = 1 + (sl > 0 ? Math.exp(-sl * 3) * 1.2 : 0);
    this.sheets.forEach((m, i) => (m.opacity = (i ? 0.45 : 0.75) * flicker * Math.min(1, boost)));
    this.playLight.intensity = 9 * flicker * boost;

    // waveform
    const n = this.barEnv.length;
    const beat = Math.pow(1 - ((clock * 2) % 1), 3);
    const energy = 0.35 + 0.65 * span(t, 6.8, 7.6);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const x = -8.6 + u * 17.2;
      const reveal = easeOut(span(t, 0.1 + u * 1.9, 0.55 + u * 1.9));
      const wave = Math.sin(clock * 7 - i * 0.42) * 0.5 + 0.5;
      const near = Math.exp(-Math.pow((x - px) * 1.7, 2));
      const h = Math.max(0.02, this.barEnv[i] * reveal * (0.72 + energy * (0.3 * wave + 0.38 * beat * (i % 3 === 0 ? 1 : 0.45))) + near * 0.22);
      this.dummy.position.set(x, this.trackY[3], 0);
      this.dummy.scale.set((17.2 / n) * 0.55, Math.min(1.12, h), 0.09);
      this.dummy.updateMatrix();
      this.bars.setMatrixAt(i, this.dummy.matrix);
      const passed = x < px ? 1.7 : 0.95;
      this.bars.setColorAt(i, this.tmpColor.copy(this.barColors[i]).multiplyScalar(passed + near * 2));
    }
    this.bars.instanceMatrix.needsUpdate = true;
    this.bars.instanceColor!.needsUpdate = true;

    // keyframes + curve
    const draw = easeInOut(span(t, CUT_TIME + 0.2, CUT_TIME + 1.3));
    const geo = this.curveMesh.geometry;
    geo.setDrawRange(0, Math.floor((geo.index!.count * draw) / 36) * 36);
    this.curveMesh.visible = draw > 0;
    this.keyframes.forEach((k, i) => {
      const p = span(t, k.at, k.at + 0.5);
      k.mesh.visible = p > 0;
      const pulse = 1 + Math.max(0, Math.sin(clock * 4 - i * 0.9)) * 0.22;
      k.mesh.scale.setScalar(Math.max(0.001, easeOutBack(p) * pulse));
      k.mesh.children[0].rotation.y = (1 - p) * 6;
    });
    this.handles.visible = t > CUT_TIME + 1;
    this.handles.material.opacity = span(t, CUT_TIME + 1, CUT_TIME + 1.4) * 0.8;

    // LUT sweep
    this.lutX = lerp(-10.2, 10.2, easeInOut(span(t, LUT_FROM, LUT_TO)));
    const lutOn = span(t, LUT_FROM - 0.35, LUT_FROM) * (1 - span(t, LUT_TO - 0.15, LUT_TO + 0.3));
    this.lut.visible = lutOn > 0.001;
    this.lut.position.x = this.lutX;
    this.lutMat.uniforms.uOpacity.value = lutOn;
    this.lutMat.uniforms.uTime.value = clock;
    this.lutFrame.opacity = lutOn;

    // sparks
    const pos = this.sparkGeo.attributes.position as THREE.BufferAttribute;
    const alpha = this.sparkGeo.attributes.aAlpha as THREE.BufferAttribute;
    this.sparks.forEach((s, i) => {
      const a = t - s.t;
      if (a < 0 || a > s.life) {
        alpha.setX(i, 0);
        return;
      }
      const drag = (1 - Math.exp(-a * 3)) / 3;
      pos.setXYZ(i, s.p.x + s.v.x * drag, s.p.y + s.v.y * drag - 0.9 * a * a, s.p.z + s.v.z * drag);
      alpha.setX(i, 1 - a / s.life);
    });
    pos.needsUpdate = true;
    alpha.needsUpdate = true;

    this.dustMat.uniforms.uTime.value = clock;
  }
}
