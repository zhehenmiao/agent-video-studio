/**
 * First-class deterministic Three.js Runtime for Agent Video Studio (HyperFrames).
 *
 * - Zero CDN: bundled with pinned three@0.170.0 + GLTFLoader (MIT License).
 * - Declarative: scans `.hf-scene-3d` containers with `<script type="application/json" class="hf-3d-spec">`.
 * - Deterministic: 100% pure function of local clip time `localT` driven by `window.__hfSeek(t)` (zero rAF loops!).
 * - Transparent Compositing: supports `background: "transparent"` alpha WebGL compositing with 2D HTML/CSS layers.
 * - Ready Signal: exposes `window.__hfThree.waitReady()` so headless Chromium & 4K PC Worker never capture black frames.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

type Vec3 = [number, number, number];

interface CameraKeyframe {
  t: number;
  position?: Vec3;
  lookAt?: Vec3;
  fov?: number;
  ease?: "linear" | "easeInOut" | "easeOut";
}

interface ObjectKeyframe {
  t: number;
  position?: Vec3;
  rotation?: Vec3;
  rotationDeg?: Vec3;
  scale?: number | Vec3;
  ease?: "linear" | "easeInOut" | "easeOut";
}

interface LoopAnimationSpec {
  type: "spin" | "float" | "orbit" | "pulse";
  axis?: "x" | "y" | "z";
  speed?: number | string;
  amplitude?: number | string;
  radius?: number | string;
  phase?: number | string;
  y?: number | string;
}

interface LightItemSpec {
  type: "ambient" | "directional" | "point" | "hemisphere";
  color?: string;
  groundColor?: string;
  intensity?: number | string;
  position?: Vec3;
}

interface SceneObjectSpec {
  id?: string;
  type:
    | "box"
    | "sphere"
    | "cylinder"
    | "torus"
    | "cone"
    | "plane"
    | "ring"
    | "icosahedron"
    | "text"
    | "globe"
    | "particles"
    | "gltf";
  position?: Vec3;
  rotation?: Vec3;
  rotationDeg?: Vec3;
  scale?: number | Vec3;
  color?: string;
  color2?: string;
  accentColor?: string;
  sideColor?: string;
  gridColor?: string;
  emissive?: string;
  emissiveIntensity?: number | string;
  metalness?: number | string;
  roughness?: number | string;
  opacity?: number | string;
  wireframe?: boolean;
  // Geometry args
  size?: Vec3;
  width?: number | string;
  height?: number | string;
  depth?: number | string;
  radius?: number | string;
  radiusTop?: number | string;
  radiusBottom?: number | string;
  innerRadius?: number | string;
  outerRadius?: number | string;
  tube?: number | string;
  segments?: number | string;
  detail?: number | string;
  // Text args
  text?: string;
  subtext?: string;
  fontSize?: number | string;
  // Globe / Particles args
  count?: number | string;
  dotCount?: number | string;
  ringCount?: number | string;
  spread?: number | string;
  shape?: "sphere" | "box" | "ring";
  seed?: number | string;
  // glTF args
  src?: string;
  autoFit?: boolean;
  fitSize?: number | string;
  fitAlign?: "center" | "ground" | "bottom";
  overrideColor?: string;
  // Conditional visibility (e.g. hide placeholder geometry when custom GLB model is provided/loaded)
  hideWhenNonEmpty?: string;
  hideWhenLoaded?: string;
  // Motion
  animation?: LoopAnimationSpec | LoopAnimationSpec[];
  keyframes?: ObjectKeyframe[];
}

interface ThreeSceneSpec {
  background?: string;
  fog?: { color?: string; near?: number | string; far?: number | string };
  camera?: {
    position?: Vec3;
    lookAt?: Vec3;
    fov?: number | string;
    keyframes?: CameraKeyframe[];
  };
  lights?: {
    preset?: "studio-3point" | "soft-sky" | "dramatic" | "neon-cyber";
    intensityScale?: number | string;
    items?: LightItemSpec[];
  };
  objects: SceneObjectSpec[];
}

interface ManagedObject {
  root: THREE.Object3D;
  basePos: THREE.Vector3;
  baseRot: THREE.Euler;
  baseScale: THREE.Vector3;
  animations: LoopAnimationSpec[];
  keyframes: ObjectKeyframe[];
  mixer?: THREE.AnimationMixer;
  clipDuration?: number;
}

interface ManagedScene {
  el: HTMLElement;
  startSec: number;
  durationSec: number;
  spec: ThreeSceneSpec;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  baseCamPos: THREE.Vector3;
  baseCamLookAt: THREE.Vector3;
  baseFov: number;
  camKeyframes: CameraKeyframe[];
  objects: ManagedObject[];
  readyPromise: Promise<void>;
  webglRendererName: string;
  softwareGl: boolean;
  errors: string[];
  lastTimeSec: number;
}

function num(v: unknown, fallback: number): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.trim());
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function vec3(v: unknown, fallback: Vec3): THREE.Vector3 {
  if (Array.isArray(v) && v.length >= 3) {
    return new THREE.Vector3(num(v[0], fallback[0]), num(v[1], fallback[1]), num(v[2], fallback[2]));
  }
  return new THREE.Vector3(fallback[0], fallback[1], fallback[2]);
}

function scaleVec3(v: unknown): THREE.Vector3 {
  if (typeof v === "number" || typeof v === "string") {
    const s = num(v, 1);
    return new THREE.Vector3(s, s, s);
  }
  return vec3(v, [1, 1, 1]);
}

function eulerFromSpec(rot?: Vec3, rotDeg?: Vec3): THREE.Euler {
  if (Array.isArray(rotDeg) && rotDeg.length >= 3) {
    const d2r = Math.PI / 180;
    return new THREE.Euler(
      num(rotDeg[0], 0) * d2r,
      num(rotDeg[1], 0) * d2r,
      num(rotDeg[2], 0) * d2r,
    );
  }
  if (Array.isArray(rot) && rot.length >= 3) {
    return new THREE.Euler(num(rot[0], 0), num(rot[1], 0), num(rot[2], 0));
  }
  return new THREE.Euler(0, 0, 0);
}

function safeColor(v: unknown, fallback: string): THREE.Color {
  if (typeof v === "string" && v.trim() && !v.includes("{{")) {
    try {
      return new THREE.Color(v.trim());
    } catch {
      return new THREE.Color(fallback);
    }
  }
  return new THREE.Color(fallback);
}

function applyEase(u: number, ease?: string): number {
  const t = Math.max(0, Math.min(1, u));
  if (ease === "linear") return t;
  if (ease === "easeOut") return 1 - Math.pow(1 - t, 3);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function mulberry32(seed: number): () => number {
  let a = Math.floor(seed) | 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let cachedGlowTex: THREE.CanvasTexture | null = null;
function getParticleGlowTexture(): THREE.CanvasTexture {
  if (cachedGlowTex) return cachedGlowTex;
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.35, "rgba(255,255,255,0.85)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  cachedGlowTex = new THREE.CanvasTexture(c);
  cachedGlowTex.needsUpdate = true;
  return cachedGlowTex;
}

/**
 * Offline 3D Extruded / Beveled Text Mesh supporting full CJK Chinese + Latin glyphs.
 * Draws ultra-crisp high-DPI canvas glyphs and builds multi-slice 3D depth extrusion so
 * rotating the camera reveals real 3D metallic depth and studio specular lighting.
 */
function build3DTextObject(spec: SceneObjectSpec): THREE.Group {
  const group = new THREE.Group();
  const mainText = (spec.text || "HYPERFRAMES 3D").trim();
  const subText = (spec.subtext || "").trim();
  const planeW = num(spec.width, 5.4);
  const planeH = num(spec.height, subText ? 1.85 : 1.35);
  const depth = Math.max(0.06, Math.min(0.8, num(spec.depth, 0.24)));
  const frontHex = typeof spec.color === "string" && spec.color.trim() ? spec.color.trim() : "#FFFFFF";
  const sideHex =
    typeof spec.sideColor === "string" && spec.sideColor.trim()
      ? spec.sideColor.trim()
      : "#128AFA";

  const makeFaceTexture = (fill: string, stroke: string, glow: boolean): THREE.CanvasTexture => {
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = Math.round((1600 * planeH) / planeW);
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const fontPx = Math.round(num(spec.fontSize, mainText.length > 10 ? 118 : 156));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `900 ${fontPx}px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", Inter, system-ui, sans-serif`;

    const centerY = subText ? canvas.height * 0.41 : canvas.height * 0.52;
    if (glow) {
      ctx.shadowColor = sideHex;
      ctx.shadowBlur = 24;
    }
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(6, Math.round(fontPx * 0.08));
    ctx.strokeStyle = stroke;
    ctx.strokeText(mainText, canvas.width / 2, centerY, canvas.width * 0.92);

    ctx.fillStyle = fill;
    ctx.fillText(mainText, canvas.width / 2, centerY, canvas.width * 0.92);

    if (subText) {
      ctx.shadowBlur = 0;
      const subPx = Math.round(fontPx * 0.34);
      ctx.font = `700 ${subPx}px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", Inter, system-ui, sans-serif`;
      ctx.fillStyle = glow ? "#CFE9FF" : sideHex;
      ctx.fillText(subText, canvas.width / 2, canvas.height * 0.77, canvas.width * 0.88);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  };

  const frontTex = makeFaceTexture(frontHex, sideHex, true);
  const sideTex = makeFaceTexture(sideHex, sideHex, false);

  const geo = new THREE.PlaneGeometry(planeW, planeH);
  const slices = 10;

  // Extruded depth layers behind front face
  for (let i = slices; i >= 1; i--) {
    const ratio = i / slices;
    const shade = new THREE.Color(sideHex).multiplyScalar(0.52 + (1 - ratio) * 0.42);
    const mat = new THREE.MeshStandardMaterial({
      map: sideTex,
      color: shade,
      metalness: num(spec.metalness, 0.55),
      roughness: num(spec.roughness, 0.28),
      transparent: true,
      alphaTest: 0.15,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.z = -depth * ratio;
    group.add(mesh);
  }

  // Crisp glowing front face
  const frontMat = new THREE.MeshStandardMaterial({
    map: frontTex,
    emissive: safeColor(spec.emissive ?? frontHex, "#FFFFFF"),
    emissiveMap: frontTex,
    emissiveIntensity: num(spec.emissiveIntensity, 0.42),
    metalness: num(spec.metalness, 0.25),
    roughness: num(spec.roughness, 0.22),
    transparent: true,
    alphaTest: 0.1,
    side: THREE.DoubleSide,
  });
  const frontMesh = new THREE.Mesh(geo, frontMat);
  frontMesh.position.z = 0.004;
  group.add(frontMesh);

  return group;
}

/**
 * Built-in 3D Data Globe (Glowing core + wireframe meridians + Fibonacci data dots + orbit rings).
 */
function buildDataGlobeObject(spec: SceneObjectSpec): THREE.Group {
  const group = new THREE.Group();
  const radius = num(spec.radius, 1.55);
  const mainCol = safeColor(spec.color, "#128AFA");
  const accentCol = safeColor(spec.accentColor ?? spec.color2, "#4FB3FF");
  const gridCol = safeColor(spec.gridColor, "#9FD8FF");

  // Translucent dark-navy / tinted core
  const coreMesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.97, 48, 32),
    new THREE.MeshStandardMaterial({
      color: mainCol.clone().multiplyScalar(0.32),
      emissive: mainCol.clone().multiplyScalar(0.22),
      metalness: 0.35,
      roughness: 0.45,
      transparent: true,
      opacity: 0.92,
    }),
  );
  group.add(coreMesh);

  // Crisp latitude/longitude wireframe cage
  const cageMesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 28, 18),
    new THREE.MeshBasicMaterial({
      color: gridCol,
      wireframe: true,
      transparent: true,
      opacity: 0.32,
    }),
  );
  group.add(cageMesh);

  // Deterministic Fibonacci surface data points
  const dotCount = Math.min(8000, Math.max(100, Math.round(num(spec.dotCount, 1200))));
  const rng = mulberry32(num(spec.seed, 108));
  const positions = new Float32Array(dotCount * 3);
  const colors = new Float32Array(dotCount * 3);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < dotCount; i++) {
    const y = 1 - (i / Math.max(1, dotCount - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    const elev = radius * (1.015 + rng() * 0.025);
    positions[i * 3] = Math.cos(theta) * r * elev;
    positions[i * 3 + 1] = y * elev;
    positions[i * 3 + 2] = Math.sin(theta) * r * elev;

    const c = rng() > 0.78 ? accentCol : mainCol;
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  const dotGeo = new THREE.BufferGeometry();
  dotGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  dotGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const dots = new THREE.Points(
    dotGeo,
    new THREE.PointsMaterial({
      size: 0.065,
      map: getParticleGlowTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  group.add(dots);

  // Orbital rings
  const ringCount = Math.min(4, Math.max(0, Math.round(num(spec.ringCount, 2))));
  for (let r = 0; r < ringCount; r++) {
    const torus = new THREE.Mesh(
      new THREE.TorusGeometry(radius * (1.24 + r * 0.16), 0.015, 12, 96),
      new THREE.MeshBasicMaterial({
        color: r % 2 === 0 ? accentCol : gridCol,
        transparent: true,
        opacity: 0.65 - r * 0.12,
      }),
    );
    torus.rotation.x = Math.PI * (0.36 + r * 0.24);
    torus.rotation.y = r * 0.7;
    group.add(torus);
  }

  return group;
}

/**
 * Deterministic 3D Particle Starfield / Data Cloud.
 */
function buildParticlesObject(spec: SceneObjectSpec): THREE.Points {
  const count = Math.min(20000, Math.max(10, Math.round(num(spec.count, 1000))));
  const spread = num(spec.spread, 12);
  const shape = spec.shape || "sphere";
  const rng = mulberry32(num(spec.seed, 42));
  const c1 = safeColor(spec.color, "#4FB3FF");
  const c2 = safeColor(spec.color2 ?? spec.accentColor, "#FFFFFF");

  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    let x = 0;
    let y = 0;
    let z = 0;
    if (shape === "ring") {
      const a = rng() * Math.PI * 2;
      const rad = spread * (0.35 + rng() * 0.3);
      x = Math.cos(a) * rad;
      y = (rng() - 0.5) * spread * 0.16;
      z = Math.sin(a) * rad;
    } else if (shape === "box") {
      x = (rng() - 0.5) * spread;
      y = (rng() - 0.5) * spread * 0.7;
      z = (rng() - 0.5) * spread;
    } else {
      const u = rng();
      const v = rng();
      const theta = u * 2 * Math.PI;
      const phi = Math.acos(2 * v - 1);
      const rad = spread * (0.25 + Math.cbrt(rng()) * 0.45);
      x = rad * Math.sin(phi) * Math.cos(theta);
      y = rad * Math.sin(phi) * Math.sin(theta);
      z = rad * Math.cos(phi);
    }
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    const mix = c1.clone().lerp(c2, rng());
    colors[i * 3] = mix.r;
    colors[i * 3 + 1] = mix.g;
    colors[i * 3 + 2] = mix.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  return new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      size: num(spec.size, 0.08),
      map: getParticleGlowTexture(),
      vertexColors: true,
      transparent: true,
      opacity: num(spec.opacity, 0.88),
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
}

function addLights(scene: THREE.Scene, spec?: ThreeSceneSpec["lights"]) {
  const preset = spec?.preset || "studio-3point";
  const scale = num(spec?.intensityScale, 1);

  if (preset === "soft-sky") {
    scene.add(new THREE.AmbientLight("#EAF6FF", 1.15 * scale));
    const hemi = new THREE.HemisphereLight("#FFFFFF", "#9FD8FF", 1.1 * scale);
    scene.add(hemi);
    const key = new THREE.DirectionalLight("#FFFFFF", 2.2 * scale);
    key.position.set(4.5, 6, 5);
    scene.add(key);
    const rim = new THREE.DirectionalLight("#4FB3FF", 1.2 * scale);
    rim.position.set(-5, 3, -4);
    scene.add(rim);
  } else if (preset === "dramatic") {
    scene.add(new THREE.AmbientLight("#1e293b", 0.55 * scale));
    const key = new THREE.DirectionalLight("#fff5e6", 3.2 * scale);
    key.position.set(5, 7, 4);
    scene.add(key);
    const rim = new THREE.PointLight("#128AFA", 8 * scale, 22);
    rim.position.set(-4, 2, -4);
    scene.add(rim);
  } else if (preset === "neon-cyber") {
    scene.add(new THREE.AmbientLight("#1a1033", 0.7 * scale));
    const cyan = new THREE.PointLight("#4FB3FF", 12 * scale, 24);
    cyan.position.set(-4.5, 3, 4);
    scene.add(cyan);
    const pink = new THREE.PointLight("#FF8FAB", 10 * scale, 24);
    pink.position.set(4.5, -1, 3);
    scene.add(pink);
    const top = new THREE.DirectionalLight("#FFFFFF", 1.5 * scale);
    top.position.set(0, 6, 5);
    scene.add(top);
  } else {
    // studio-3point (default)
    scene.add(new THREE.AmbientLight("#dbeafe", 0.75 * scale));
    const key = new THREE.DirectionalLight("#ffffff", 2.6 * scale);
    key.position.set(5, 6, 6);
    scene.add(key);
    const fill = new THREE.DirectionalLight("#9FD8FF", 1.15 * scale);
    fill.position.set(-5, 2.5, 4);
    scene.add(fill);
    const rim = new THREE.DirectionalLight("#4FB3FF", 1.65 * scale);
    rim.position.set(0, 4.5, -6);
    scene.add(rim);
  }

  for (const item of spec?.items ?? []) {
    const intensity = num(item.intensity, 1.5) * scale;
    const col = safeColor(item.color, "#ffffff");
    if (item.type === "ambient") {
      scene.add(new THREE.AmbientLight(col, intensity));
    } else if (item.type === "hemisphere") {
      scene.add(
        new THREE.HemisphereLight(col, safeColor(item.groundColor, "#334155"), intensity),
      );
    } else if (item.type === "point") {
      const l = new THREE.PointLight(col, intensity, 40);
      l.position.copy(vec3(item.position, [3, 4, 4]));
      scene.add(l);
    } else {
      const l = new THREE.DirectionalLight(col, intensity);
      l.position.copy(vec3(item.position, [4, 6, 5]));
      scene.add(l);
    }
  }
}

function createMaterial(spec: SceneObjectSpec): THREE.MeshStandardMaterial {
  const opacity = num(spec.opacity, 1);
  return new THREE.MeshStandardMaterial({
    color: safeColor(spec.color, "#128AFA"),
    emissive: spec.emissive ? safeColor(spec.emissive, "#000000") : new THREE.Color(0x000000),
    emissiveIntensity: num(spec.emissiveIntensity, spec.emissive ? 0.35 : 0),
    metalness: num(spec.metalness, 0.35),
    roughness: num(spec.roughness, 0.28),
    wireframe: Boolean(spec.wireframe),
    transparent: opacity < 0.999,
    opacity,
    side: spec.type === "plane" || spec.type === "ring" ? THREE.DoubleSide : THREE.FrontSide,
  });
}

function sampleKeyframes<T extends { t: number; ease?: string }>(
  kfs: T[],
  localT: number,
  extractor: (kf: T) => THREE.Vector3 | null,
  fallback: THREE.Vector3,
): THREE.Vector3 {
  const valid = kfs
    .map((k) => ({ t: num(k.t, 0), ease: k.ease, val: extractor(k) }))
    .filter((k): k is { t: number; ease?: string; val: THREE.Vector3 } => k.val !== null)
    .sort((a, b) => a.t - b.t);
  if (valid.length === 0) return fallback.clone();
  if (localT <= valid[0].t) return valid[0].val.clone();
  if (localT >= valid[valid.length - 1].t) return valid[valid.length - 1].val.clone();
  for (let i = 0; i < valid.length - 1; i++) {
    const a = valid[i];
    const b = valid[i + 1];
    if (localT >= a.t && localT <= b.t) {
      const span = Math.max(0.0001, b.t - a.t);
      const u = applyEase((localT - a.t) / span, b.ease);
      return a.val.clone().lerp(b.val, u);
    }
  }
  return fallback.clone();
}

function sampleScalarKeyframes(
  kfs: CameraKeyframe[],
  localT: number,
  fallback: number,
): number {
  const valid = kfs
    .filter((k) => k.fov !== undefined)
    .map((k) => ({ t: num(k.t, 0), ease: k.ease, val: num(k.fov, fallback) }))
    .sort((a, b) => a.t - b.t);
  if (valid.length === 0) return fallback;
  if (localT <= valid[0].t) return valid[0].val;
  if (localT >= valid[valid.length - 1].t) return valid[valid.length - 1].val;
  for (let i = 0; i < valid.length - 1; i++) {
    const a = valid[i];
    const b = valid[i + 1];
    if (localT >= a.t && localT <= b.t) {
      const u = applyEase((localT - a.t) / Math.max(0.0001, b.t - a.t), b.ease);
      return a.val + (b.val - a.val) * u;
    }
  }
  return fallback;
}

class HyperframesThreeController {
  private scenes: ManagedScene[] = [];
  private gltfLoader = new GLTFLoader();
  private initialized = false;

  init(): void {
    if (this.initialized) return;
    this.initialized = true;

    const rootEl = document.getElementById("hf-root") || document.body;
    const nodes = Array.from(rootEl.querySelectorAll<HTMLElement>(".hf-scene-3d"));
    for (const el of nodes) {
      this.mountSceneElement(el);
    }
    this.updateStatus();
  }

  private mountSceneElement(el: HTMLElement): void {
    const specScript = el.querySelector<HTMLScriptElement>('script.hf-3d-spec[type="application/json"]');
    const rawJson = specScript?.textContent?.trim() || el.getAttribute("data-hf-3d")?.trim() || "";
    if (!rawJson) return;

    let spec: ThreeSceneSpec;
    try {
      spec = JSON.parse(rawJson) as ThreeSceneSpec;
    } catch (err) {
      const msg = `3D 场景 JSON 解析失败: ${err instanceof Error ? err.message : String(err)}`;
      console.error("[hf-three]", msg);
      (window as unknown as { __hfScriptError?: string | null }).__hfScriptError = msg;
      return;
    }

    const startSec = num(el.getAttribute("data-start"), 0);
    const durationSec = Math.max(0.1, num(el.getAttribute("data-duration"), 10));

    // Ensure container fills its positioned bounds
    const computedPos = window.getComputedStyle(el).position;
    if (computedPos === "static") {
      el.style.position = "absolute";
      el.style.inset = "0";
    }

    const rootEl = document.getElementById("hf-root");
    const width = Math.max(
      64,
      el.clientWidth || num(rootEl?.getAttribute("data-width"), 1920),
    );
    const height = Math.max(
      64,
      el.clientHeight || num(rootEl?.getAttribute("data-height"), 1080),
    );

    const canvas = document.createElement("canvas");
    canvas.className = "hf-3d-canvas";
    canvas.style.position = "absolute";
    canvas.style.inset = "0";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";
    canvas.style.pointerEvents = "none";
    el.insertBefore(canvas, el.firstChild);

    const isTransparent = !spec.background || spec.background === "transparent";
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: isTransparent,
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance",
      });
    } catch (err) {
      const msg = `WebGL 初始化失败: ${err instanceof Error ? err.message : String(err)}`;
      console.error("[hf-three]", msg);
      (window as unknown as { __hfScriptError?: string | null }).__hfScriptError = msg;
      return;
    }

    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    if (isTransparent) {
      renderer.setClearColor(0x000000, 0);
    } else {
      renderer.setClearColor(safeColor(spec.background, "#090d1a"), 1);
    }

    // Detect GPU vs SwiftShader software WebGL
    let webglRendererName = "WebGL";
    let softwareGl = false;
    try {
      const gl = renderer.getContext();
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      if (dbg) {
        webglRendererName = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "WebGL");
      } else {
        webglRendererName = String(gl.getParameter(gl.RENDERER) || "WebGL");
      }
      softwareGl = /swiftshader|llvmpipe|software|mesa offscreen|basic render/i.test(
        webglRendererName,
      );
    } catch {}

    const scene = new THREE.Scene();
    if (!isTransparent) {
      scene.background = safeColor(spec.background, "#090d1a");
    }
    if (spec.fog) {
      scene.fog = new THREE.Fog(
        safeColor(spec.fog.color, "#090d1a"),
        num(spec.fog.near, 8),
        num(spec.fog.far, 28),
      );
    }

    const baseFov = num(spec.camera?.fov, 42);
    const camera = new THREE.PerspectiveCamera(baseFov, width / height, 0.1, 200);
    const baseCamPos = vec3(spec.camera?.position, [0, 1.3, 5.2]);
    const baseCamLookAt = vec3(spec.camera?.lookAt, [0, 0, 0]);
    camera.position.copy(baseCamPos);
    camera.lookAt(baseCamLookAt);

    addLights(scene, spec.lights);

    const managedObjects: ManagedObject[] = [];
    const loadPromises: Promise<void>[] = [];
    const errors: string[] = [];
    const hideTargetsBySourceId = new Map<string, THREE.Object3D[]>();

    for (const objSpec of spec.objects ?? []) {
      const holder = new THREE.Group();
      if (objSpec.id) holder.name = objSpec.id;
      const basePos = vec3(objSpec.position, [0, 0, 0]);
      const baseRot = eulerFromSpec(objSpec.rotation, objSpec.rotationDeg);
      const baseScale = scaleVec3(objSpec.scale);
      holder.position.copy(basePos);
      holder.rotation.copy(baseRot);
      holder.scale.copy(baseScale);

      // Instant conditional hide when a template variable (e.g. "{{modelAsset}}") is non-empty
      if (typeof objSpec.hideWhenNonEmpty === "string") {
        const condVal = objSpec.hideWhenNonEmpty.trim();
        if (condVal.length > 0 && !condVal.includes("{{")) {
          holder.visible = false;
        }
      }
      if (typeof objSpec.hideWhenLoaded === "string" && objSpec.hideWhenLoaded.trim()) {
        const key = objSpec.hideWhenLoaded.trim();
        const arr = hideTargetsBySourceId.get(key) ?? [];
        arr.push(holder);
        hideTargetsBySourceId.set(key, arr);
      }

      scene.add(holder);

      const animList = Array.isArray(objSpec.animation)
        ? objSpec.animation
        : objSpec.animation
          ? [objSpec.animation]
          : [];

      const managed: ManagedObject = {
        root: holder,
        basePos,
        baseRot,
        baseScale,
        animations: animList,
        keyframes: objSpec.keyframes ?? [],
      };
      managedObjects.push(managed);

      if (objSpec.type === "gltf") {
        const src = (objSpec.src || "").trim();
        if (!src || src.includes("{{")) {
          // Optional model slot left empty -> skip cleanly without error
          continue;
        }
        const p = new Promise<void>((resolve) => {
          this.gltfLoader.load(
            src,
            (gltf) => {
              const model = gltf.scene;
              if (objSpec.overrideColor) {
                const tint = safeColor(objSpec.overrideColor, "#ffffff");
                model.traverse((child) => {
                  const m = (child as THREE.Mesh).material;
                  if (m && "color" in m && m.color instanceof THREE.Color) {
                    m.color.copy(tint);
                  }
                });
              }

              if (gltf.animations && gltf.animations.length > 0) {
                const mixer = new THREE.AnimationMixer(model);
                const clip = gltf.animations[0];
                const action = mixer.clipAction(clip);
                action.play();
                // Evaluate frame 0 before measuring bounds so rigged/skinned models get posed Box3
                mixer.setTime(0);
                managed.mixer = mixer;
                managed.clipDuration = Math.max(0.1, clip.duration || 1);
              }

              if (objSpec.autoFit !== false) {
                model.updateMatrixWorld(true);
                model.traverse((child) => {
                  const sm = child as THREE.SkinnedMesh;
                  if (sm.isSkinnedMesh && sm.skeleton) {
                    sm.skeleton.update();
                    sm.computeBoundingBox();
                  }
                });
                const box = new THREE.Box3().setFromObject(model);
                if (!box.isEmpty()) {
                  const size = new THREE.Vector3();
                  const center = new THREE.Vector3();
                  box.getSize(size);
                  box.getCenter(center);
                  const maxDim = Math.max(size.x, size.y, size.z, 0.0001);
                  const targetSize = num(objSpec.fitSize, 2.2);
                  const normScale = targetSize / maxDim;
                  const alignGround =
                    objSpec.fitAlign === "ground" || objSpec.fitAlign === "bottom";

                  // Wrap inside inner -> wrapper so root transforms/scales on gltf.scene never skew centering or grounding
                  const inner = new THREE.Group();
                  inner.add(model);
                  inner.position.set(
                    -center.x,
                    alignGround ? -box.min.y : -center.y,
                    -center.z,
                  );

                  const wrapper = new THREE.Group();
                  wrapper.add(inner);
                  wrapper.scale.setScalar(normScale);
                  holder.add(wrapper);
                } else {
                  holder.add(model);
                }
              } else {
                holder.add(model);
              }

              // Hide any placeholder objects linked via hideWhenLoaded to this GLB object id
              if (objSpec.id) {
                const toHide = hideTargetsBySourceId.get(objSpec.id);
                if (toHide) {
                  for (const h of toHide) h.visible = false;
                }
              }

              resolve();
            },
            undefined,
            (err) => {
              const msg = `GLB 模型加载失败 (${src}): ${err instanceof Error ? err.message : String(err)}`;
              errors.push(msg);
              console.error("[hf-three]", msg);
              resolve();
            },
          );
        });
        loadPromises.push(p);
      } else if (objSpec.type === "text") {
        holder.add(build3DTextObject(objSpec));
      } else if (objSpec.type === "globe") {
        holder.add(buildDataGlobeObject(objSpec));
      } else if (objSpec.type === "particles") {
        holder.add(buildParticlesObject(objSpec));
      } else {
        let geometry: THREE.BufferGeometry;
        if (objSpec.type === "sphere") {
          const seg = Math.round(num(objSpec.segments, 40));
          geometry = new THREE.SphereGeometry(num(objSpec.radius, 1), seg, Math.round(seg * 0.75));
        } else if (objSpec.type === "cylinder") {
          geometry = new THREE.CylinderGeometry(
            num(objSpec.radiusTop ?? objSpec.radius, 0.8),
            num(objSpec.radiusBottom ?? objSpec.radius, 0.8),
            num(objSpec.height, 1.8),
            Math.round(num(objSpec.segments, 36)),
          );
        } else if (objSpec.type === "torus") {
          geometry = new THREE.TorusGeometry(
            num(objSpec.radius, 1.1),
            num(objSpec.tube, 0.28),
            20,
            Math.round(num(objSpec.segments, 64)),
          );
        } else if (objSpec.type === "cone") {
          geometry = new THREE.ConeGeometry(
            num(objSpec.radius, 0.9),
            num(objSpec.height, 1.8),
            Math.round(num(objSpec.segments, 32)),
          );
        } else if (objSpec.type === "plane") {
          geometry = new THREE.PlaneGeometry(num(objSpec.width, 4), num(objSpec.height, 4));
        } else if (objSpec.type === "ring") {
          geometry = new THREE.RingGeometry(
            num(objSpec.innerRadius, 0.9),
            num(objSpec.outerRadius, 1.3),
            Math.round(num(objSpec.segments, 64)),
          );
        } else if (objSpec.type === "icosahedron") {
          geometry = new THREE.IcosahedronGeometry(
            num(objSpec.radius, 1.15),
            Math.round(num(objSpec.detail, 1)),
          );
        } else {
          const sz = vec3(objSpec.size, [
            num(objSpec.width, 1.4),
            num(objSpec.height, 1.4),
            num(objSpec.depth, 1.4),
          ]);
          geometry = new THREE.BoxGeometry(sz.x, sz.y, sz.z);
        }
        holder.add(new THREE.Mesh(geometry, createMaterial(objSpec)));
      }
    }

    const managedScene: ManagedScene = {
      el,
      startSec,
      durationSec,
      spec,
      renderer,
      scene,
      camera,
      baseCamPos,
      baseCamLookAt,
      baseFov,
      camKeyframes: spec.camera?.keyframes ?? [],
      objects: managedObjects,
      readyPromise: Promise.resolve(),
      webglRendererName,
      softwareGl,
      errors,
      lastTimeSec: 0,
    };

    managedScene.readyPromise = Promise.all(loadPromises).then(() => {
      this.renderSceneAt(managedScene, managedScene.lastTimeSec);
      try {
        managedScene.renderer.getContext().finish();
      } catch {}
      this.updateStatus();
    });

    this.scenes.push(managedScene);
  }

  private renderSceneAt(ms: ManagedScene, globalTimeSec: number): void {
    ms.lastTimeSec = globalTimeSec;
    const localT = Math.max(0, Math.min(ms.durationSec, globalTimeSec - ms.startSec));

    // 1. Camera keyframes
    const camPos = sampleKeyframes(
      ms.camKeyframes,
      localT,
      (k) => (k.position ? vec3(k.position, [0, 0, 0]) : null),
      ms.baseCamPos,
    );
    const camLook = sampleKeyframes(
      ms.camKeyframes,
      localT,
      (k) => (k.lookAt ? vec3(k.lookAt, [0, 0, 0]) : null),
      ms.baseCamLookAt,
    );
    const fov = sampleScalarKeyframes(ms.camKeyframes, localT, ms.baseFov);
    ms.camera.position.copy(camPos);
    if (Math.abs(ms.camera.fov - fov) > 0.01) {
      ms.camera.fov = fov;
      ms.camera.updateProjectionMatrix();
    }
    ms.camera.lookAt(camLook);

    // 2. Object keyframes + deterministic loop animations
    for (const obj of ms.objects) {
      const pos = sampleKeyframes(
        obj.keyframes,
        localT,
        (k) => (k.position ? vec3(k.position, [0, 0, 0]) : null),
        obj.basePos,
      );
      const rotVec = sampleKeyframes(
        obj.keyframes,
        localT,
        (k) => {
          if (k.rotationDeg) {
            const e = eulerFromSpec(undefined, k.rotationDeg);
            return new THREE.Vector3(e.x, e.y, e.z);
          }
          if (k.rotation) {
            const e = eulerFromSpec(k.rotation, undefined);
            return new THREE.Vector3(e.x, e.y, e.z);
          }
          return null;
        },
        new THREE.Vector3(obj.baseRot.x, obj.baseRot.y, obj.baseRot.z),
      );
      const scl = sampleKeyframes(
        obj.keyframes,
        localT,
        (k) => (k.scale !== undefined ? scaleVec3(k.scale) : null),
        obj.baseScale,
      );

      obj.root.position.copy(pos);
      obj.root.rotation.set(rotVec.x, rotVec.y, rotVec.z);
      obj.root.scale.copy(scl);

      for (const anim of obj.animations) {
        const speed = num(anim.speed, 1);
        const phase = num(anim.phase, 0);
        if (anim.type === "spin") {
          const axis = anim.axis || "y";
          obj.root.rotation[axis] += localT * speed;
        } else if (anim.type === "float") {
          const amp = num(anim.amplitude, 0.16);
          obj.root.position.y += Math.sin(localT * speed + phase) * amp;
        } else if (anim.type === "orbit") {
          const rad = num(anim.radius, 2.2);
          obj.root.position.x = Math.cos(localT * speed + phase) * rad;
          obj.root.position.z = Math.sin(localT * speed + phase) * rad;
          if (anim.y !== undefined) obj.root.position.y = num(anim.y, obj.basePos.y);
        } else if (anim.type === "pulse") {
          const amp = num(anim.amplitude, 0.08);
          const factor = 1 + Math.sin(localT * speed + phase) * amp;
          obj.root.scale.multiplyScalar(factor);
        }
      }

      if (obj.mixer && obj.clipDuration) {
        obj.mixer.setTime(localT % obj.clipDuration);
      }
    }

    ms.renderer.render(ms.scene, ms.camera);
  }

  seekAll(globalTimeSec: number): void {
    if (!this.initialized) this.init();
    for (const ms of this.scenes) {
      this.renderSceneAt(ms, globalTimeSec);
    }
  }

  async waitReady(): Promise<void> {
    if (!this.initialized) this.init();
    await Promise.all(this.scenes.map((s) => s.readyPromise));
    for (const ms of this.scenes) {
      this.renderSceneAt(ms, ms.lastTimeSec);
      try {
        ms.renderer.getContext().finish();
      } catch {}
    }
    this.updateStatus();
  }

  private updateStatus(): void {
    const errors = this.scenes.flatMap((s) => s.errors);
    const first = this.scenes[0];
    (window as unknown as Record<string, unknown>).__hfThreeStatus = {
      count: this.scenes.length,
      ready: true,
      errors,
      webglRenderer: first?.webglRendererName ?? "",
      softwareGl: Boolean(first?.softwareGl),
    };
  }
}

const THREE_POST = {
  EffectComposer,
  RenderPass,
  UnrealBloomPass,
  OutputPass,
};
const controller = new HyperframesThreeController();
const w = window as unknown as Record<string, unknown>;
w.THREE = THREE;
w.THREE_POST = THREE_POST;
w.GLTFLoader = GLTFLoader;
w.__hfThree = controller;
