// Hero: one GPU particle system that morphs through seven forms, one per discipline.
// Every transition is a staggered, flow-field-driven burst between two target shapes.
//
//   0 Flow ribbons (ABC flow)      → tech art & VFX
//   1 Low-poly landscape (mesh)    → engines & topology
//   2 Scanned stairs & azumaya: a survey drone (follows the mouse) maps the cloud with its LiDAR, coloured by
//     height like a robot's live view, with its flight path and TF axes → robotics & perception
//     (point cloud: "Stairs and Azumaya - Blue Print" by O_Hitsuji, CC BY 4.0)
//   3 Baked studio apartment, built from the floor up + sweeping section plane → BIM & product 3D
//     ("Studio apartment (vray baked textures included)" by zamorev4d, CC BY 4.0; tower is the placeholder until it loads)
//   (4 Spiking neural network: morphs in from stage 0 with the mouse's horizontal position)
//   5 V6 engine: 53 parts fly in as particles from an exploded layout, join one by one and dissolve into
//     a solid, textured mesh, with annotation labels → mechanical & hard-surface 3D
//     ("V6 car engine with engine [MoreThem]" by Blendoriano, CC BY 4.0; a plain block stands in until it loads)
//   6 Earth: a particle globe in Natural Earth II colours, lit by the real sun, with real satellites whose
//     orbits come live from CelesTrak (globe.js) → geospatial & space
import * as THREE from 'three';
import { buildLandscape } from './landscape.js';
import { buildDrone, turbo } from './drone.js';
import { loadApartment } from './apartment.js?v=perf-1';
import { fetchBin } from './bin.js';
import { loadEngine, loadEngineMesh, SOLID_AT, SOLID_DUR } from './engine.js?v=perf-1';
import { loadEarth, genGlobe, buildSatellites, refreshElements, gmst, sunDir, packRGB, GLOBE_R, GLOBE_T, GLOBE_TILT, WARP } from './globe.js?v=perf-1';

export const HERO_STAGES = 6;
// The engine stage holds still for an extra stretch of scroll (ENGINE_DWELL stage-lengths): over that
// stretch the scroll position drives the assembly, so scrolling down builds the engine and scrolling
// up takes it apart.
const ENGINE_STAGE = 4, ENGINE_DWELL = 1.6, SPAN = HERO_STAGES - 1 + ENGINE_DWELL;
// section progress 0..1 -> { s: stage position 0..HERO_STAGES-1, asm: engine assembly 0..1 }
// Assembly starts ENGINE_PRE stage-lengths early, while the room's particles are still landing,
// so the handover never shows a dim, fully exploded engine.
const ENGINE_PRE = 0.4;
export function heroStage(p) {
  const x = p * SPAN;
  const asmOf = (v) => (v - (ENGINE_STAGE - ENGINE_PRE)) / (ENGINE_DWELL + ENGINE_PRE);
  if (x <= ENGINE_STAGE - ENGINE_PRE) return { s: x, asm: 0 };
  if (x <= ENGINE_STAGE) return { s: x, asm: asmOf(x) };
  if (x < ENGINE_STAGE + ENGINE_DWELL) return { s: ENGINE_STAGE, asm: asmOf(x) };
  return { s: x - ENGINE_DWELL, asm: 1 };
}
// section progress at which stage i is fully in view (for the engine: still exploded)
export const heroProgressOf = (i) => (i <= ENGINE_STAGE ? i : i + ENGINE_DWELL) / SPAN;
// scroll stage -> particle form (form 4, the spiking network, now lives inside stage 0:
// the mouse's horizontal position morphs Flow <-> Neural)
const FORMS = [0, 1, 2, 3, 5, 6];

// ------------------------------------------------------------------ helpers
const rnd = Math.random;
const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };


// Sample `n` points along segments [[ax,ay,az,bx,by,bz,tag], …] weighted by length.
function sampleSegments(segs, n, cb) {
  const cum = []; let tot = 0;
  for (const s of segs) cum.push((tot += Math.hypot(s[3] - s[0], s[4] - s[1], s[5] - s[2])));
  for (let i = 0; i < n; i++) {
    const r = rnd() * tot;
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; }
    const s = segs[lo], t = rnd();
    cb(i, s[0] + (s[3] - s[0]) * t, s[1] + (s[4] - s[1]) * t, s[2] + (s[5] - s[2]) * t, t, lo, s[6] || 0);
  }
}
function edgesOf(geo, tag = 0) {
  const e = new THREE.EdgesGeometry(geo, 1).attributes.position.array;
  const out = [];
  for (let i = 0; i < e.length; i += 6) out.push([e[i], e[i + 1], e[i + 2], e[i + 3], e[i + 4], e[i + 5], tag]);
  return out;
}

// ------------------------------------------------------------------ shape generators
function genFlow(n, P, A) {
  // Arnold–Beltrami–Childress flow: divergence-free, chaotic streamlines.
  // Seeded, so the shape (and its locked framing) is identical on every load.
  let sd = 0x9e3779b9;
  const rnd = () => { sd = (sd + 0x6d2b79f5) | 0; let t = Math.imul(sd ^ (sd >>> 15), 1 | sd); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const lines = 420, L = Math.ceil(n / lines);
  let k = 0;
  for (let l = 0; l < lines && k < n; l++) {
    let x = gauss() * 0.8, y = gauss() * 0.8, z = gauss() * 0.8;
    const seed = rnd();
    for (let s = 0; s < L && k < n; s++, k++) {
      const a = 1.4;
      const fx = Math.sin(z * a) + Math.cos(y * a), fy = Math.sin(x * a) + Math.cos(z * a), fz = Math.sin(y * a) + Math.cos(x * a);
      x += (fx * 0.5 - x * 0.28) * 0.03; y += (fy * 0.5 - y * 0.28) * 0.03; z += (fz * 0.5 - z * 0.28) * 0.03;
      P[k * 3] = x * 1.05; P[k * 3 + 1] = y * 0.85; P[k * 3 + 2] = z * 1.05;
      A[k * 4] = s / L; A[k * 4 + 1] = seed;
    }
  }
  fitTo(P, n, 2.0);
}

// centre a point cloud and scale it so 98% of points fit in `radius`
function fitTo(P, n, radius) {
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < n; i++) { cx += P[i * 3]; cy += P[i * 3 + 1]; cz += P[i * 3 + 2]; }
  cx /= n; cy /= n; cz /= n;
  const d = [];
  for (let i = 0; i < n; i += 7) d.push(Math.hypot(P[i * 3] - cx, P[i * 3 + 1] - cy, P[i * 3 + 2] - cz));
  d.sort((a, b) => a - b);
  const k = radius / d[Math.floor(d.length * 0.98)];
  for (let i = 0; i < n; i++) {
    P[i * 3] = (P[i * 3] - cx) * k; P[i * 3 + 1] = (P[i * 3 + 1] - cy) * k; P[i * 3 + 2] = (P[i * 3 + 2] - cz) * k;
  }
}

// Particles settle on the vertices (bright nodes) and edges of the low-poly landscape mesh.
function genLandscapeTargets(n, P, A, land) {
  const nNode = Math.floor(n * 0.22);
  for (let i = 0; i < nNode; i++) {
    const v = land.nodes[(Math.random() * land.nodes.length) | 0];
    P[i * 3] = v[0]; P[i * 3 + 1] = v[1]; P[i * 3 + 2] = v[2];
    A[i * 4 + 3] = 1;
  }
  sampleSegments(land.segs, n - nNode, (k, x, y, z) => {
    const i = k + nNode;
    P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
    A[i * 4 + 3] = 0;
  });
}

// Robotics stage: a LiDAR point cloud (site/tools/make_scan.py). Until it loads, a soft cloud stands in.
function genScanPlaceholder(n, P) {
  for (let i = 0; i < n; i++) {
    P[i * 3] = gauss() * 1.2; P[i * 3 + 1] = gauss() * 0.4 - 0.2; P[i * 3 + 2] = gauss() * 1.0;
  }
}
async function loadScan(n, P, Nrm) {
  const buf = await fetchBin(new URL('../../models/azumaya.bin', import.meta.url).href);
  const dv = new DataView(buf), m = dv.getUint32(0, true);
  const mn = [1, 2, 3].map((k) => dv.getFloat32(k * 4, true)), mx = [4, 5, 6].map((k) => dv.getFloat32(k * 4, true));
  const q = new Int16Array(buf, 28, m * 3), nq = new Int8Array(buf, 28 + m * 6, m * 3);
  for (let i = 0; i < n; i++) {
    const j = i % m, jit = i < m ? 0 : 0.006;     // more particles than points: reuse with a little jitter
    for (let a = 0; a < 3; a++) {
      P[i * 3 + a] = mn[a] + ((q[j * 3 + a] + 32768) / 65535) * (mx[a] - mn[a]) + gauss() * jit;
      Nrm[i * 3 + a] = nq[j * 3 + a] / 127;
    }
  }
  return [mn[1], mx[1]];                          // height range, for the height colour map
}

function genTower(n, P) {
  const floors = 14, y0 = -1.25, y1 = 1.25, w = 0.9, d = 0.62;
  const segs = [];
  const corner = (f, sx, sz) => {
    const a = f * 0.075, y = y0 + (y1 - y0) * (f / (floors - 1));
    const taper = 1 - 0.18 * (f / floors);
    const x = sx * w * taper, z = sz * d * taper;
    return [x * Math.cos(a) - z * Math.sin(a), y, x * Math.sin(a) + z * Math.cos(a)];
  };
  const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let f = 0; f < floors; f++) {
    for (let c = 0; c < 4; c++) { // slab edges (doubled weight)
      const p = corner(f, ...ring[c]), q = corner(f, ...ring[(c + 1) % 4]);
      segs.push([...p, ...q, 0], [...p, ...q, 0]);
    }
    if (f < floors - 1) { // façade mullions
      for (let c = 0; c < 4; c++) {
        const [ax, az] = ring[c], [bx, bz] = ring[(c + 1) % 4];
        for (let m = 0; m <= 8; m++) {
          const t = m / 8, sx = ax + (bx - ax) * t, sz = az + (bz - az) * t;
          segs.push([...corner(f, sx, sz), ...corner(f + 1, sx, sz), 0]);
        }
      }
    }
  }
  for (const [sx, sz] of [[-0.3, -0.3], [0.3, -0.3], [0.3, 0.3], [-0.3, 0.3]]) // core
    segs.push([...corner(0, sx, sz), ...corner(floors - 1, sx, sz), 0]);
  sampleSegments(segs, n, (i, x, y, z) => { P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; });
}

function genNeural(n, P, B) {
  const N = 130, nodes = [];
  for (let i = 0; i < N; i++) {
    const side = i % 2 ? 1 : -1;
    const v = new THREE.Vector3().randomDirection().multiplyScalar(Math.cbrt(rnd()));
    nodes.push(new THREE.Vector3(side * 0.62 + v.x * 0.85, v.y * 0.95, v.z * 1.15));
  }
  const segs = [];
  nodes.forEach((a) => {
    nodes.map((b, j) => [a.distanceToSquared(b), j]).sort((p, q) => p[0] - q[0]).slice(1, 4)
      .forEach(([, j]) => segs.push([a.x, a.y, a.z, nodes[j].x, nodes[j].y, nodes[j].z, 0]));
  });
  const nNode = Math.floor(n * 0.14);
  for (let i = 0; i < nNode; i++) {
    const c = nodes[i % N];
    P[i * 3] = c.x + gauss() * 0.035; P[i * 3 + 1] = c.y + gauss() * 0.035; P[i * 3 + 2] = c.z + gauss() * 0.035;
    B[i * 4 + 1] = (i % N) / N; B[i * 4 + 2] = 1;
  }
  const seeds = segs.map(() => rnd());
  sampleSegments(segs, n - nNode, (k, x, y, z, t, id) => {
    const i = k + nNode;
    P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
    B[i * 4] = t; B[i * 4 + 1] = seeds[id]; B[i * 4 + 2] = 0;
  });
}

// Engine stage: until the V6 loads (site/tools/make_engine.py), a plain block stands in.
function genEnginePlaceholder(n, P) {
  const sx = 1.7, sy = 0.75, sz = 0.8;
  for (let i = 0; i < n; i++) {
    const f = (rnd() * 3) | 0, s = rnd() < 0.5 ? -1 : 1, u = rnd() * 2 - 1, v = rnd() * 2 - 1;
    const p = f === 0 ? [s, u, v] : f === 1 ? [u, s, v] : [u, v, s];
    P[i * 3] = p[0] * sx; P[i * 3 + 1] = p[1] * sy; P[i * 3 + 2] = p[2] * sz;
  }
}

// ------------------------------------------------------------------ shaders
const VS = /* glsl */`
attribute vec3 p1; attribute vec3 p2; attribute vec3 p3; attribute vec3 p4; attribute vec3 p5; attribute vec3 p6;
attribute float aRand;
attribute vec3 aN;   // scan normal (Light stage)
attribute float aScan; // time this point was last hit by the drone's LiDAR
attribute vec3 aC3;    // packed rgb of the apartment sample (BIM stage), packed Earth colour and land flag (Earth stage)
attribute vec4 aA;   // flow s, flow seed, engine normal (octahedral, 12+12 bits), landscape node flag
attribute vec4 aB;   // neural s, neural seed, neural node flag, engine rgb (packed 24-bit)
attribute vec4 aE;   // engine part: exploded offset xyz, assembly start (s)
uniform float uTime, uMix, uPx, uScale, uCut;
uniform vec4 uHover; // landscape hover point (xyz) + strength (w)
uniform vec3 uDrone; // drone position (Robotics stage)
uniform vec2 uScanY; // scan height range (raw units), for the height colour map
uniform float uNeu;  // stage 0: 0 = flow ribbons, 1 = spiking network (mouse x)
uniform mat4 uApt;   // apartment metres -> hero space (BIM stage)
uniform float uAptOn, uAptCut, uAptVis; // loaded flag, section height (m), textured-model visibility
uniform float uAsm;  // engine assembly clock (s)
uniform float uEngYaw, uEngPitch; // engine orientation (orbit)
uniform float uGlobeSpin;  // Earth stage: Greenwich sidereal angle (the particle Earth turns with the simulated clock)
uniform vec3 uSun;         // Earth stage: unit vector to the sun, inertial frame
uniform float uSolid; // engine stage: textured solid visibility (parts hand over from particles to the mesh)
uniform int uA, uB;
varying vec3 vColor;
varying float vAlpha, vSoft;

mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
vec3 rotY(vec3 p, float a){ p.xz = rot(a) * p.xz; return p; }
// Google's Turbo colour map (polynomial fit)
vec3 turbo(float x){
  const vec4 kR = vec4(0.13572138, 4.61539260, -42.66032258, 132.13108234);
  const vec4 kG = vec4(0.09140261, 2.19418839, 4.84296658, -14.18503333);
  const vec4 kB = vec4(0.10667330, 12.64194608, -60.58204836, 110.36276771);
  const vec2 kR2 = vec2(-152.94239396, 59.28637943), kG2 = vec2(4.27729857, 2.82956604), kB2 = vec2(-89.90310912, 27.34824973);
  x = clamp(x, 0.0, 1.0); vec4 v4 = vec4(1.0, x, x * x, x * x * x); vec2 v2 = v4.zw * v4.z;
  return clamp(vec3(dot(v4, kR) + dot(v2, kR2), dot(v4, kG) + dot(v2, kG2), dot(v4, kB) + dot(v2, kB2)), 0.0, 1.0);
}
vec3 field(vec3 p){
  return vec3(sin(p.y * 1.7 + cos(p.z * 1.3 + uTime)), sin(p.z * 1.5 + cos(p.x * 1.9 - uTime * 0.7)), sin(p.x * 1.3 + cos(p.y * 1.6 + uTime * 0.5)));
}

vec3 unpackRGB(float v){ return floor(vec3(v / 65536.0, mod(v, 65536.0) / 256.0, mod(v, 256.0))) / 255.0; }

// Earth stage: ground-fixed unit sphere -> inertial frame (turn by GMST) -> tilted and placed in the hero
// (globe.js draws the satellites in the same frame: rotation.x = GLOBE_TILT, position = GLOBE_T)
#define GLOBE_T vec3(${GLOBE_T.join(', ')})
vec3 globeXf(vec3 p){ p = rotY(p * ${GLOBE_R.toFixed(3)}, -uGlobeSpin); p.yz = rot(${GLOBE_TILT.toFixed(3)}) * p.yz; return p + GLOBE_T; }

// Robotics stage: the scan sways gently and is tilted so we look down the stairs
#define SCAN_OFS vec3(-0.15, 0.85, 0.0)
vec3 scanXf(vec3 p){ p = rotY(p, sin(uTime * 0.12) * 0.3); p.yz = rot(0.22) * p.yz; return p * 1.29 + SCAN_OFS; }

// Engine stage: each part flies in along its exploded offset (ease-out) and snaps into place
float engineK(){ float k = clamp((uAsm - aE.w) / 0.9, 0.0, 1.0); return 1.0 - pow(1.0 - k, 3.0); }
#define ENG_S 1.4
#define ENG_T vec3(0.15, 0.05, 0.0)
// it swings through a three-quarter view instead of spinning, so it never turns end-on
// yaw/pitch come from the hero (idle sway + the user's orbit drag); the solid mesh uses the same values
vec3 engineXf(vec3 p){ p = rotY(p, uEngYaw); p.yz = rot(uEngPitch) * p.yz; return p * ENG_S + ENG_T; }

// stage 0 blend: same staggered, flow-field-burst morph as the scroll transitions
float neuMix(){ float m = clamp((uNeu - aRand * 0.4) / 0.6, 0.0, 1.0); return m * m * (3.0 - 2.0 * m); }

vec3 stagePos(int i){
  if (i == 0) {
    float m = neuMix();
    // flow is held at a fixed angle (cap upper-left, streams trailing to the lower right)
    vec3 q = mix(rotY(position, 2.705), rotY(p4, sin(uTime * 0.2) * 0.4), m);
    return q + field(q * 1.4) * sin(3.14159265 * m) * 0.6;
  }
  if (i == 1) return p1;
  if (i == 2) return scanXf(p2);
  if (i == 3) return uAptOn > 0.5 ? (uApt * vec4(p3, 1.0)).xyz : rotY(p3, uTime * 0.12);
  if (i == 4) return rotY(p4, sin(uTime * 0.2) * 0.4);
  if (i == 5) return engineXf(p5 + aE.xyz * 0.75 * (1.0 - engineK()) + vec3(0.0, sin(3.14159265 * engineK()) * 0.25, 0.0));
  return globeXf(p6);
}

void flowStyle(out vec3 col, out float size, out float alpha, out float soft){
  float ph = fract(aA.x * 4.0 - uTime * 0.25 + aA.y * 7.0);
  float head = pow(1.0 - ph, 10.0);
  col = mix(vec3(1.0, 0.32, 0.12), vec3(0.2, 0.75, 1.0), smoothstep(0.2, 0.8, aA.y)) * (0.35 + 2.2 * head);
  size = 1.8 + 3.5 * head; alpha = 0.55; soft = 0.6;
}
void neuralStyle(out vec3 col, out float size, out float alpha, out float soft){
  if (aB.z > 0.5) {
    float fire = pow(0.5 + 0.5 * sin(uTime * 2.5 + aB.y * 40.0), 6.0);
    col = mix(vec3(0.7, 0.35, 1.0), vec3(1.0, 0.75, 1.0) * 2.0, fire); size = 2.6 + fire * 2.0; alpha = 0.8; soft = 0.6;
  } else {
    float ph = fract(uTime * 0.45 + aB.y);
    float d = aB.x - ph;
    float spike = exp(-d * d * 700.0);
    col = mix(vec3(0.4, 0.35, 1.0) * 0.8, vec3(1.0, 0.8, 1.0) * 2.4, spike);
    size = 1.3 + spike * 3.0; alpha = 0.45 + spike * 0.5; soft = 0.3;
  }
}

void stageStyle(int i, vec3 p, out vec3 col, out float size, out float alpha, out float soft){
  if (i == 0) {
    vec3 c2; float s2, a2, f2;
    flowStyle(col, size, alpha, soft);
    neuralStyle(c2, s2, a2, f2);
    float m = neuMix(), burst = sin(3.14159265 * m);
    col = mix(col, c2, m) + vec3(1.0, 0.55, 0.25) * burst * 0.4;
    size = mix(size, s2, m) * (1.0 + burst * 0.5); alpha = mix(alpha, a2, m); soft = max(mix(soft, f2, m), burst);
  } else if (i == 1) {
    if (aA.w > 0.5) { // vertex nodes twinkle
      float tw = 0.75 + 0.25 * sin(uTime * 2.0 + aRand * 40.0);
      col = vec3(0.55, 0.9, 1.0) * 1.4 * tw; size = 2.6; alpha = 0.85; soft = 0.7;
    } else {
      col = vec3(0.2, 0.7, 1.0); size = 1.1; alpha = 0.28; soft = 0.0;
    }
    // fade out over the solid (hovered) part of the terrain
    float R = 0.85 * (0.35 + 0.65 * uHover.w);
    alpha *= 1.0 - (1.0 - smoothstep(R * 0.55, R * 0.85, length(p1 - uHover.xyz))) * uHover.w;
  } else if (i == 2) {
    // robot's-eye view: every point coloured by height (turbo map, as in RViz / RobotLens). Points the
    // drone's LiDAR has mapped glow in full colour and slowly fade back to a dim ghost; fresh returns
    // flash white; the drone's downlight warms what's under it (scan normals are unoriented: two-sided)
    vec3 n = scanXf(aN + p2) - scanXf(p2);
    vec3 L = uDrone - p;
    float d2 = dot(L, L), il = inversesqrt(d2);
    float lam = abs(dot(normalize(n + 1e-5), L * il));
    float cone = smoothstep(0.35, 0.8, L.y * il);
    float lit = lam * cone * 2.4 / (1.0 + d2 * 1.1);
    float shade = 0.6 + 0.4 * abs(normalize(n + 1e-5).y);
    float hgt = clamp((p2.y - uScanY.x) / max(uScanY.y - uScanY.x, 1e-3), 0.0, 1.0);
    vec3 tc = turbo(0.08 + hgt * 0.86);
    float age = uTime - aScan;
    float mapped = 1.0 - smoothstep(18.0, 34.0, age);
    float flash = exp(-age * 5.0);
    // stripes of constant height drift up the scan, like a slow sensor sweep
    float band = smoothstep(0.92, 1.0, fract(hgt * 7.0 - uTime * 0.18)) * 0.6;
    col = tc * shade * (0.22 + 0.95 * mapped + band) + mix(tc, vec3(1.0, 0.9, 0.75), 0.35) * lit * 0.3 + mix(tc, vec3(1.0), 0.3) * flash * 1.3;
    size = 1.9 + mapped * 0.5 + lit * 0.8 + flash * 1.8; alpha = mix(0.55, 0.95, mapped); soft = 0.2;
  } else if (i == 3 && uAptOn > 0.5) {
    // apartment: baked colours while the particles assemble; once the textured model rises
    // from the floor, what's above the section plane stays as a bright point cloud of the sliced-off part
    float near = (1.0 - smoothstep(0.0, 0.05, abs(p3.y - uAptCut))) * step(0.02, uAptVis);
    float above = step(uAptCut, p3.y) * (1.0 - smoothstep(2.8, 2.95, p3.y) * uAptVis);   // no ceiling cloud over the rooms
    vec3 baked = unpackRGB(aC3.x);
    float lift = 1.0 - 0.35 * smoothstep(0.0, 1.6, p3.y - uAptCut);                       // brightest just above the cut
    vec3 cloud = (baked * 1.36 + vec3(0.08, 0.16, 0.22)) * lift;                              // small points, so push brightness; keep dark textures readable
    col = mix(baked * 1.05, cloud, uAptVis);
    alpha = above * mix(0.6, 0.95, uAptVis) * mix(1.0, lift, uAptVis); size = mix(2.0, 0.45, uAptVis); soft = 0.05;
    col = mix(col, vec3(0.3, 0.95, 1.0) * 2.4, near);
    alpha = max(alpha, near * 0.9); size += near * 1.2;
  } else if (i == 3) {
    float near = 1.0 - smoothstep(0.0, 0.035, abs(p.y - uCut));
    float above = step(uCut, p.y);
    col = mix(mix(vec3(0.6, 0.78, 1.0), vec3(1.0, 0.55, 0.3), above * 0.6) * 0.8, vec3(0.3, 0.95, 1.0) * 2.4, near);
    alpha = max(mix(0.85, 0.2, above), near); size = 1.6 + near * 2.4; soft = 0.0;
  } else if (i == 4) {
    neuralStyle(col, size, alpha, soft);
  } else if (i == 5) {
    // engine: textured samples, lit from the upper left; a part flashes as it joins the engine
    vec3 base = floor(vec3(aB.w / 65536.0, mod(aB.w, 65536.0) / 256.0, mod(aB.w, 256.0))) / 255.0;
    vec2 o = vec2(floor(aA.z / 4096.0), mod(aA.z, 4096.0)) / 4095.0 * 2.0 - 1.0;
    vec3 en = vec3(o, 1.0 - abs(o.x) - abs(o.y));
    if (en.z < 0.0) en.xy = (1.0 - abs(en.yx)) * sign(en.xy);
    vec3 n = normalize(engineXf(normalize(en)) - engineXf(vec3(0.0)) + 1e-5);
    float lam = abs(dot(n, normalize(vec3(-0.5, 0.8, 0.6))));          // two-sided: points have no facing
    float rim = pow(1.0 - abs(n.z), 3.0);
    float k = engineK(), fly = sin(3.14159265 * k);
    float since = uAsm - aE.w - 0.9;
    float flash = since > 0.0 ? exp(-since * 3.5) : 0.0;
    float wait = 1.0 - step(0.001, uAsm - aE.w);                        // parts still waiting their turn
    // the metal textures are dark: lift them toward steel so the shape reads as additive points
    col = (base * 0.85 + vec3(0.2, 0.22, 0.26)) * (0.35 + 1.4 * lam) + vec3(0.25, 0.65, 1.0) * rim * 0.5;
    col = mix(col, vec3(0.35, 0.85, 1.0) * 0.95, wait * 0.45) + vec3(1.0, 0.6, 0.3) * fly * 0.6 + vec3(0.4, 0.95, 1.0) * flash * 1.6;
    size = 1.7 + flash * 1.6 + fly * 0.8; alpha = mix(0.5, 0.55, wait) + flash * 0.3;
    soft = 0.25 + fly * 0.5;
    alpha *= 1.0 - uSolid * clamp((uAsm - aE.w - ${SOLID_AT.toFixed(3)}) / ${SOLID_DUR.toFixed(3)}, 0.0, 1.0);   // the solid part takes over
  } else {
    // Earth: Natural Earth colours, day side lit by the real sun, night side dim; land dense and bright,
    // ocean sparse and deep blue; a blue rim where the surface turns away (the far side is hidden by
    // the occluder sphere in globe.js)
    vec3 n = rotY(p6, -uGlobeSpin);
    float day = smoothstep(-0.12, 0.3, dot(n, uSun));
    vec3 base = unpackRGB(aC3.y);
    if (aC3.z > 0.5) { col = base * (0.16 + 1.1 * day); size = 1.9; alpha = 0.9; soft = 0.15; }
    else { col = mix(vec3(0.1, 0.32, 0.7), base, 0.5) * (0.3 + 0.9 * day); size = 1.5; alpha = 0.7; soft = 0.2; }
    vec3 q = (modelViewMatrix * vec4(p, 1.0)).xyz, c0 = (modelViewMatrix * vec4(GLOBE_T, 1.0)).xyz;
    float facing = dot(normalize(q - c0), normalize(-q));
    col += vec3(0.25, 0.65, 1.0) * pow(1.0 - clamp(facing, 0.0, 1.0), 6.0) * 0.25;
  }
}

void main(){
  // per-particle staggered transition with a flow-field burst in the middle
  float m = clamp((uMix - aRand * 0.4) / 0.6, 0.0, 1.0);
  m = m * m * (3.0 - 2.0 * m);
  vec3 pa = stagePos(uA), pb = stagePos(uB);
  vec3 p = mix(pa, pb, m);
  float chaos = uA == uB ? 0.0 : sin(3.14159265 * m);
  p += field(p * 1.4) * chaos * 0.9;

  vec3 ca, cb; float sa, sb, aa, ab, fa, fb;
  stageStyle(uA, pa, ca, sa, aa, fa);
  stageStyle(uB, pb, cb, sb, ab, fb);
  vColor = mix(ca, cb, m) + vec3(1.0, 0.55, 0.25) * chaos * 0.5;
  vAlpha = mix(aa, ab, m);
  vSoft = max(mix(fa, fb, m), chaos);
  float size = mix(sa, sb, m) * (1.0 + chaos * 0.35);

  // BIM stage: the big glowing points on the section cut rise like embers, each at its own pace,
  // fading in at the cut and out at the top of their short climb
  float aptStage = ((uA == 3 ? 1.0 - m : 0.0) + (uB == 3 ? m : 0.0)) * uAptVis * uAptOn;
  float atCut = 1.0 - smoothstep(0.0, 0.05, abs(p3.y - uAptCut));
  float spark = aptStage * atCut;
  if (spark > 0.001) {
    vec3 up = normalize((uApt * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    float rise = fract(uTime * (0.3 + fract(aRand * 53.0) * 0.4) + aRand * 13.0);
    p += up * rise * 0.035 * spark;
    vAlpha *= mix(1.0, smoothstep(0.0, 0.15, rise) * (1.0 - smoothstep(0.65, 1.0, rise)), spark);
  }

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // cap the on-screen size (fill-rate) and keep big points from piling up into white:
  // above ~3.5 px a point spreads the same light over a larger disc instead of adding more
  float px = size * uPx * uScale / -mv.z;
  // the sliced-room cloud is often right next to the walk-through camera: keep its points fine
  // (the glowing band right at the cut keeps its big points)
  float aptW = aptStage * (1.0 - atCut);
  float ps = min(px, mix(7.0, 1.2, aptW) * uPx);
  gl_PointSize = ps;
  vAlpha *= clamp(3.5 * uPx / max(ps, 3.5 * uPx), 0.3, 1.0);
  vAlpha *= smoothstep(0.08, 0.5, -mv.z);                        // fade points right in front of the camera
}`;

const FS = /* glsl */`
varying vec3 vColor;
varying float vAlpha, vSoft;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float r2 = dot(c, c) * 4.0;
  if (r2 > 1.0) discard;
  float a = vAlpha * mix(1.0 - smoothstep(0.5, 1.0, r2), exp(-r2 * 4.0), vSoft);
  gl_FragColor = vec4(vColor * a, 1.0);
}`;

// ------------------------------------------------------------------ view
export class HeroView {
  constructor(el, { mobile = false } = {}) {
    this.el = el;
    this.mobile = mobile;
    this.progress = 0;
    this.smooth = 0;
    this.pointer = new THREE.Vector2();
    this.tilt = new THREE.Vector2();
  }

  init(stage) {
    const scene = (this.scene = new THREE.Scene());
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    this.camera.position.set(0, 0.3, 7.4);
    this.baseFov = 32;
    this._up = new THREE.Vector3();

    const N = this.mobile ? 42000 : 90000;
    const P = Array.from({ length: 7 }, () => new Float32Array(N * 3));
    const A = new Float32Array(N * 4), B = new Float32Array(N * 4), R = new Float32Array(N);
    genFlow(N, P[0], A);
    this.land = buildLandscape();
    genLandscapeTargets(N, P[1], A, this.land);
    const NRM = new Float32Array(N * 3);
    genNeural(N, P[4], B);
    const E = new Float32Array(N * 4).fill(0);
    for (let i = 0; i < N; i++) { E[i * 4 + 3] = -10; B[i * 4 + 3] = 0x8899aa; }
    for (let i = 0; i < N; i++) R[i] = rnd();

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P[0], 3));
    for (let k = 1; k < 7; k++) g.setAttribute('p' + k, new THREE.BufferAttribute(P[k], 3));
    g.setAttribute('aA', new THREE.BufferAttribute(A, 4));
    g.setAttribute('aB', new THREE.BufferAttribute(B, 4));
    g.setAttribute('aRand', new THREE.BufferAttribute(R, 1));
    g.setAttribute('aN', new THREE.BufferAttribute(NRM, 3));
    g.setAttribute('aE', new THREE.BufferAttribute(E, 4));
    this.scanT = new Float32Array(N).fill(-1e4);
    g.setAttribute('aScan', new THREE.BufferAttribute(this.scanT, 1).setUsage(THREE.DynamicDrawUsage));
    this.P2 = P[2]; this.N = N; this.scanReady = false;
    const C3 = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) C3[i * 3] = packRGB(204, 204, 204);
    g.setAttribute('aC3', new THREE.BufferAttribute(C3, 3));
    // Placeholder shapes for the later stages (~45 ms) are built after the first frame, when the
    // browser is idle; pumpStageLoads() forces them first, so real stage data never gets overwritten.
    this.fillPlaceholders = () => {
      if (this.placeholdersDone) return;
      this.placeholdersDone = true;
      genScanPlaceholder(N, P[2]); genTower(N, P[3]); genEnginePlaceholder(N, P[5]); genGlobe(N, P[6], C3, null);
      for (const a of ['p2', 'p3', 'p5', 'p6', 'aC3']) g.attributes[a].needsUpdate = true;
    };
    (self.requestIdleCallback || ((f) => setTimeout(f, 200)))(() => this.fillPlaceholders(), { timeout: 1500 });
    const loadEarthStage = () => loadEarth().then((earth) => {
      genGlobe(N, P[6], C3, earth);
      g.attributes.p6.needsUpdate = true;
      g.attributes.aC3.needsUpdate = true;
    }).catch((e) => console.warn('earth load failed', e));
    const loadScanStage = () => loadScan(N, P[2], NRM).then((yr) => {
      this.u.uScanY.value.set(...yr); this.scanY = yr;
      g.attributes.p2.needsUpdate = true;
      g.attributes.aN.needsUpdate = true;
      this.scanReady = true;
    }).catch((e) => console.warn('scan load failed', e));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 4);

    this.u = {
      uTime: { value: 0 }, uMix: { value: 0 }, uA: { value: 0 }, uB: { value: 0 }, uCut: { value: 0 },
      uPx: { value: stage.renderer.getPixelRatio() }, uScale: { value: 4 }, uHover: { value: new THREE.Vector4(0, -9, 0, 0) }, uDrone: { value: new THREE.Vector3(0, 1.4, 0) }, uScanY: { value: new THREE.Vector2(-1, 1) },
      uNeu: { value: 0 }, uAsm: { value: 0 }, uSolid: { value: 0 }, uEngYaw: { value: 0.45 }, uEngPitch: { value: 0.38 }, uGlobeSpin: { value: 0 }, uSun: { value: new THREE.Vector3(1, 0, 0) }, uApt: { value: new THREE.Matrix4() }, uAptOn: { value: 0 }, uAptCut: { value: 0 }, uAptVis: { value: 0 },
    };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, uniforms: this.u,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));

    this.group = new THREE.Group();
    this.drone = buildDrone(60);
    this.dronePos = new THREE.Vector3(0, 1.35, 0);
    this.droneVel = new THREE.Vector3();
    this._inv = new THREE.Matrix4(); this._ray = new THREE.Ray();
    this.group.add(this.land.group, this.points, this.drone.root, this.drone.rays, this.drone.trail);
    // reticle: where the cursor points on the scan (two rings and a crosshair, flat on the ground)
    {
      const mat = new THREE.LineBasicMaterial({ color: 0xb8f4ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const ring = (r, n = 48) => Array.from({ length: n }, (_, k) => { const a0 = (k / n) * 6.2832, a1 = ((k + 1) / n) * 6.2832; return [Math.cos(a0) * r, 0, Math.sin(a0) * r, Math.cos(a1) * r, 0, Math.sin(a1) * r]; }).flat();
      const pts = [...ring(0.16), ...ring(0.3).filter((_, j) => Math.floor(j / 6) % 6 < 4),
        -0.42, 0, 0, -0.2, 0, 0, 0.2, 0, 0, 0.42, 0, 0, 0, 0, -0.42, 0, 0, -0.2, 0, 0, 0.2, 0, 0, 0.42];
      const root = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)), mat);
      root.visible = false; root.frustumCulled = false;
      this.reticle = { root, mat, k: 0, pos: new THREE.Vector3() };
      this.group.add(root);
    }

    // BIM stage: textured apartment (shares the section uniforms with the particles)
    this.apt = new THREE.Group();
    this.apt.visible = false;
    this.aptUni = { uCut: { value: 0 }, uVis: { value: 0 } };
    // walk-through path (apartment metres, eye height): in through the window, down the living
    // room between the furniture, out along the entrance corridor and through the door
    this.walkPath = new THREE.CatmullRomCurve3([
      [0.0, 7.2], [0.0, 5.2], [0.0, 3.9], [0.05, 2.6], [0.2, 0.6], [0.45, -1.6], [1.0, -3.4], [1.1, -5.0], [1.1, -6.6],
    ].map(([x, z]) => new THREE.Vector3(x, 1.55, z)), false, 'centripetal');
    this._eye = new THREE.Vector3(); this._ahead = new THREE.Vector3(); this._look = new THREE.Vector3();
    this.group.add(this.apt);
    const loadApartmentStage = () => loadApartment(this.aptUni, stage.renderer.capabilities.getMaxAnisotropy()).then((a) => {
      this.apt.add(a.decode);
      const floorY = a.decode.position.y - a.height / 2;
      this.aptMinCut = floorY + a.height * 0.2;
      for (let i = 0; i < N; i++) {      // more particles than samples: reuse with a little jitter
        const j = (i % a.count) * 3, jit = i < a.count ? 0 : 0.012;
        for (let k = 0; k < 3; k++) P[3][i * 3 + k] = a.points[j + k] + gauss() * jit;
        C3[i * 3] = packRGB(...[0, 1, 2].map((k) => Math.round(a.colors[j + k] * 255)));
      }
      g.attributes.p3.needsUpdate = true;
      g.attributes.aC3.needsUpdate = true;
      this.u.uAptOn.value = 1;
      this.aptReady = true;
    }).catch((e) => console.warn('apartment load failed', e));
    // Engine stage: the V6's parts (exploded offsets + assembly times) replace the placeholder block
    this.asmEnd = 5.1;
    const loadEngineStage = () => loadEngine().then((e) => {
      for (let i = 0; i < N; i++) {      // more particles than samples: reuse with a little jitter
        const j = i % e.count, jit = i < e.count ? 0 : 0.006;
        for (let k = 0; k < 3; k++) { P[5][i * 3 + k] = e.points[j * 3 + k] + gauss() * jit; }
        A[i * 4 + 2] = e.normals[j];
        for (let k = 0; k < 4; k++) E[i * 4 + k] = e.explode[j * 4 + k];
        B[i * 4 + 3] = e.colors[j];
      }
      for (const a of ['p5', 'aE', 'aA', 'aB']) g.attributes[a].needsUpdate = true;
      this.asmEnd = e.lastDelay + 0.9;
      this.engDelays = e.delays;
      return loadEngineMesh(this.u, stage.renderer, e).then(({ root, decode, labels, meshes, pickMeshes, partB, rootOffsets }) => {
        this.engMeshes = meshes; this.engDecode = decode; this.partB = partB; this.engOff = rootOffsets;
        this.engPickMeshes = pickMeshes;
        root.visible = false;
        this.engRoot = root; this.group.add(root);
        this.asmEnd = e.lastDelay + SOLID_AT + SOLID_DUR + 0.05;   // the last part also needs time to turn solid
        this.initLabels(labels);
      });
    }).catch((err) => console.warn('engine load failed', err));
    // Stage data (~11 MB) is fetched on demand instead of at page load: nothing until the visitor
    // starts scrolling the hero, then one stage after another; a stage within reach (fast scroll or
    // a rail jump) starts at once. Until its data arrives each stage shows its procedural placeholder.
    this.stageLoads = [
      { at: 1.2, fn: loadScanStage }, { at: 2.2, fn: loadApartmentStage },
      { at: 3.2, fn: loadEngineStage }, { at: 4.2, fn: loadEarthStage },
    ];
    scene.add(this.group);
    // lights for the solid engine (every other hero material is unlit)
    // strong key, a cool rim from behind for the silhouette, and a low fill so the shadows stay deep
    const key = new THREE.DirectionalLight(0xfff4e8, 3.6); key.position.set(-3, 5, 4);
    const rim = new THREE.DirectionalLight(0xa8d4ff, 2.4); rim.position.set(4, 2.5, -5);
    const fill = new THREE.HemisphereLight(0xbfd8ff, 0x0c0a08, 0.45);
    scene.add(key, rim, fill);

    // faint dust for depth
    const D = 700, dp = new Float32Array(D * 3);
    for (let i = 0; i < D; i++) { dp[i * 3] = (rnd() - 0.5) * 20; dp[i * 3 + 1] = (rnd() - 0.5) * 12; dp[i * 3 + 2] = -3 - rnd() * 10; }
    const dust = new THREE.BufferGeometry();
    dust.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    scene.add(new THREE.Points(dust, new THREE.PointsMaterial({ color: 0x4a5570, size: 0.025, transparent: true, opacity: 0.6 })));

    // listen on window: the hero text and HUD sit on top of the view element
    this.hovering = false;
    addEventListener('pointermove', (e) => {
      const r = this.el.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      this.hovering = inside && e.pointerType !== 'touch';
      if (inside) this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
      else this.pointer.set(0, 0);
    }, { passive: true });
    document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) { this.hovering = false; this.pointer.set(0, 0); } });
    this.raycaster = new THREE.Raycaster();
    this.initEngineInput();
    this.hoverPt = new THREE.Vector3(0, -9, 0);
    this.hoverAmt = 0;
  }

  resize(w, h) {
    this.camera.aspect = w / h;
    this.camera.fov = this.baseFov = w / h < 0.8 ? 54 : 32;
    this.camera.updateProjectionMatrix();
    if (this.u) this.u.uScale.value = h / 200;
    this.land?.setPixel(this.u ? this.u.uPx.value : 1, h / 200);
  }

  setProgress(p) { this.progress = p; }

  // BIM stage: particles assemble the apartment, then the baked model rises from the floor
  // and a section plane sweeps above the bottom 20% of the room
  updateApartment(t, w, walkW = 0) {
    const vis = this.aptReady ? THREE.MathUtils.smoothstep(w, 0.55, 1.0) : 0;
    // section height follows the mouse's vertical position: within 20% of the view height above/below
    // the centre it covers the allowed range (20% up = ceiling, 20% down = bottom slice limit);
    // without a mouse it sweeps on its own (above head height while walking)
    const sw = Math.sin(t * 0.45) * 0.5 + 0.5;
    const auto = THREE.MathUtils.lerp(1.0 + sw * 1.7, 1.95 + sw * 0.55, walkW);
    const k = THREE.MathUtils.clamp(-this.pointer.y / 0.4, -1, 1);   // pointer.y: -1 top, +1 bottom; 0.4 = 20% of the height
    const minCut = this.aptMinCut ?? 0;
    const target = Math.max(minCut, this.hovering ? THREE.MathUtils.lerp(minCut, 3.25, k * 0.5 + 0.5) : auto);
    this.cutM = this.cutM === undefined ? target : this.cutM + (target - this.cutM) * 0.08;
    const cut = Math.max(minCut, this.cutM);
    const eff = THREE.MathUtils.lerp(-0.05, cut, vis);
    this.aptUni.uCut.value = eff; this.aptUni.uVis.value = vis;
    this.u.uAptCut.value = eff; this.u.uAptVis.value = vis;
    const a = this.apt;
    a.position.set(0, -0.3, -0.3);
    a.rotation.set(0.62, -2.07 + Math.sin(t * 0.12) * 0.18 * (1 - walkW), 0, 'XYZ');
    a.scale.setScalar(0.4);
    a.updateMatrix();
    this.u.uApt.value.copy(a.matrix);
    a.visible = vis > 0.001;
  }

  // Robotics stage: the drone glides after the cursor (or wanders), lights the scan and re-scans it
  updateDrone(dt, t, w) {
    const vis = THREE.MathUtils.smoothstep(w, 0.35, 0.9), d = this.drone;
    d.root.visible = d.rays.visible = d.trail.visible = vis > 0.01;
    if (!d.root.visible) { this.reticle.root.visible = false; return; }
    // idle survey path (no mouse over the hero, or the cursor isn't over the scan)
    let tx = Math.sin(t * 0.21) * 2.0, ty = 1.45, tz = Math.sin(t * 0.13 + 1.0) * 1.3;
    // mouse over the scan: the drone flies to hover above the point under the cursor and maps around it
    const hit = this.hovering && this.scanReady && vis > 0.5 ? this.pickScan(t) : null;
    // the target glides to the picked point (snaps only when it first appears)
    const ret = this.reticle;
    if (hit) { if (ret.k < 0.05) ret.pos.copy(hit); else ret.pos.lerp(hit, 1 - Math.exp(-dt * 7)); }
    if (hit) { tx = ret.pos.x; ty = ret.pos.y + 0.6; tz = ret.pos.z; }
    tx = THREE.MathUtils.clamp(tx, -2.9, 2.7); ty = THREE.MathUtils.clamp(ty, 0.55, 2.6); tz = THREE.MathUtils.clamp(tz, -2.2, 2.2);
    // target reticle on the scan where the cursor points
    ret.k += ((hit ? 1 : 0) - ret.k) * Math.min(1, dt * 6);
    ret.root.position.copy(ret.pos);
    ret.root.visible = ret.k * vis > 0.01;
    ret.root.rotation.y = t * 0.8;
    ret.root.scale.setScalar(1 + Math.sin(t * 4) * 0.06);
    ret.mat.opacity = ret.k * vis;
    // slow, damped follow
    const p = this.dronePos, v = this.droneVel, h = Math.min(dt, 0.05);
    v.x += ((tx - p.x) * 1.5 - v.x * 2.1) * h; v.y += ((ty - p.y) * 1.5 - v.y * 2.1) * h; v.z += ((tz - p.z) * 1.5 - v.z * 2.1) * h;
    p.x += v.x * h; p.y += v.y * h; p.z += v.z * h;
    d.root.position.copy(p).y += Math.sin(t * 1.7) * 0.03;                  // hover bob
    d.root.rotation.set(THREE.MathUtils.clamp(v.z * 0.35, -0.35, 0.35), Math.sin(t * 0.3) * 0.25, THREE.MathUtils.clamp(-v.x * 0.35, -0.35, 0.35));
    this.u.uDrone.value.copy(d.root.position);
    d.update(t, vis);
    d.pushTrail(d.root.position, dt);
    if (this.scanReady) this.lidar(t, d.root.position);
  }

  // the scan point under the cursor (group space), or null. Screen-space pick over every 4th point:
  // of the points within ~28 px of the cursor, the one nearest the camera. Re-picked when the
  // pointer moves, and a few times a second anyway (the scan sways).
  pickScan(t) {
    const pk = (this._pick ??= { px: 9, py: 9, t: -1, hit: null, v: new THREE.Vector3(), out: new THREE.Vector3() });
    if (pk.px === this.pointer.x && pk.py === this.pointer.y && t - pk.t < 0.2) return pk.hit;
    pk.px = this.pointer.x; pk.py = this.pointer.y; pk.t = t;
    const P = this.P2, N = this.N, M = this.group.matrixWorld, cam = this.camera, v = pk.v;
    const a = Math.sin(t * 0.12) * 0.3, c1 = Math.cos(a), s1 = Math.sin(a), c2 = Math.cos(0.22), s2 = Math.sin(0.22), S = 1.29;
    const w = this.el.clientWidth, h = this.el.clientHeight, mx = this.pointer.x, my = -this.pointer.y;
    const rx = 28 / w * 2, ry = 28 / h * 2;
    // candidates: points within the cursor's circle, with their group-space position and camera distance
    const cand = (pk.cand ??= []); cand.length = 0;
    const g = (pk.g ??= new THREE.Vector3()), camG = (pk.cg ??= new THREE.Vector3());
    camG.copy(cam.position).applyMatrix4(this._inv.copy(M).invert());
    let near = Infinity;
    for (let i = 0; i < N; i += 4) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      const x1 = c1 * x - s1 * z, zz = s1 * x + c1 * z;                 // = scanXf in the shader
      g.set(x1 * S - 0.15, (c2 * y - s2 * zz) * S + 0.85, (s2 * y + c2 * zz) * S);
      v.copy(g).applyMatrix4(M).project(cam);
      const dx = (v.x - mx) / rx, dy = (v.y - my) / ry, r2 = dx * dx + dy * dy;
      if (r2 > 1) continue;
      const d = g.distanceTo(camG);
      cand.push(g.x, g.y, g.z, d, 1 - r2);
      if (d < near) near = d;
    }
    if (!cand.length) return (pk.hit = null);
    // average the front surface (points within 0.3 of the nearest), weighted towards the cursor:
    // a stable point on the surface, not whichever single sample happens to be closest
    let sx = 0, sy = 0, sz = 0, sw = 0;
    for (let k = 0; k < cand.length; k += 5) {
      if (cand[k + 3] > near + 0.3) continue;
      const w = cand[k + 4] * cand[k + 4] + 0.05;
      sx += cand[k] * w; sy += cand[k + 1] * w; sz += cand[k + 2] * w; sw += w;
    }
    return (pk.hit = pk.out.set(sx / sw, sy / sw, sz / sw));
  }

  // spinning LiDAR: points under the drone inside a rotating sector are hit (marked + drawn as rays)
  lidar(t, D) {
    const P = this.P2, T = this.scanT, N = this.N, rays = this.drone.rayPos, K = rays.length / 6;
    // drone -> raw scan space (inverse of scanXf in the shader)
    const a = Math.sin(t * 0.12) * 0.3, c1 = Math.cos(a), s1 = Math.sin(a), c2 = Math.cos(0.22), s2 = Math.sin(0.22), S = 1.29;
    const qx = (D.x + 0.15) / S, qy = (D.y - 0.85) / S, qz = D.z / S;
    const z1 = -s2 * qy + c2 * qz, dx0 = c1 * qx + s1 * z1, dz0 = -s1 * qx + c1 * z1;
    const R2 = 1.05 * 1.05, spin = (t * 5.0) % (Math.PI * 2), W = 0.32;
    const pick = []; let seen = 0;
    for (let i = 0; i < N; i++) {
      const dx = P[i * 3] - dx0, dz = P[i * 3 + 2] - dz0;
      if (dx * dx + dz * dz > R2) continue;
      let da = Math.atan2(dz, dx) - spin;
      da -= Math.round(da / (Math.PI * 2)) * Math.PI * 2;
      if (Math.abs(da) > W) continue;
      T[i] = t;
      seen++;
      if (pick.length < K) pick.push(i); else { const r = (Math.random() * seen) | 0; if (r < K) pick[r] = i; }
    }
    this.points.geometry.attributes.aScan.needsUpdate = true;
    // rays: sensor -> hit point (forward transform, same as scanXf)
    const sy = D.y + this.drone.sensorOffset;
    for (let k = 0; k < K; k++) {
      const o = k * 6;
      rays[o] = D.x; rays[o + 1] = sy; rays[o + 2] = D.z;
      if (k >= pick.length) { rays[o + 3] = D.x; rays[o + 4] = sy; rays[o + 5] = D.z; continue; }
      const j = pick[k] * 3, x = P[j], y = P[j + 1], z = P[j + 2];
      if (this.scanY) {                                                  // the ray takes its return's height colour
        const [r, g, b] = turbo(0.08 + 0.86 * Math.min(1, Math.max(0, (y - this.scanY[0]) / (this.scanY[1] - this.scanY[0]))));
        const rc = this.drone.rayCol;
        rc[o] = r * 0.15; rc[o + 1] = g * 0.15; rc[o + 2] = b * 0.15; rc[o + 3] = r; rc[o + 4] = g; rc[o + 5] = b;
      }
      const x1 = c1 * x - s1 * z, zz = s1 * x + c1 * z;
      rays[o + 3] = x1 * S - 0.15; rays[o + 4] = (c2 * y - s2 * zz) * S + 0.85; rays[o + 5] = (s2 * y + c2 * zz) * S;
    }
    this.drone.rays.geometry.attributes.position.needsUpdate = true;
    this.drone.rays.geometry.attributes.color.needsUpdate = true;
  }

  // Engine annotations: a dot on the part and a straight leader of one fixed length, pointing away
  // from the engine's centre; if a label would overlap another label, the HUD card or the stage
  // rail, its leader swings round in 12° steps (same length). Labels appear as their part turns
  // solid; hidden internals (crank, pistons, rods, cams) are named while they fly in, then fade.
  initLabels(labels) {
    const box = document.createElement('div');
    box.className = 'eng-labels';
    box.innerHTML = `<svg></svg>` + labels.map((l) => `<span class="eng-label${l.internal ? ' internal' : ''}">${l.text}</span>`).join('');
    this.el.appendChild(box);
    // timing follows the parts' live assembly delays (engine.js may override the baked ones)
    this.labels = labels.map((l, k) => ({ ...l, delay: this.engDelays[l.part], at: new THREE.Vector3(...l.at), el: box.children[k + 1], p: new THREE.Vector3() }));
    this.labelBox = box; this.labelSvg = box.firstChild;
    this._v = new THREE.Vector3();
  }

  updateLabels(on) {
    if (!this.labels) return;
    this.labelBox.classList.toggle('on', on);
    if (!on) return;
    const LEN = 54, GAP = 5, w = this.el.clientWidth, h = this.el.clientHeight, M = this.engRoot.matrixWorld, cam = this.camera;
    const scr = (v) => { v.applyMatrix4(M).project(cam); return v.set((v.x * 0.5 + 0.5) * w, (0.5 - v.y * 0.5) * h, v.z); };
    const c = scr(this._v.set(0, 0, 0)).clone();
    const er = this.el.getBoundingClientRect();
    const box = (sel, pad) => {
      const r = document.querySelector(sel)?.getBoundingClientRect();
      return r && r.width ? [r.left - er.left - pad, r.top - er.top - pad, r.right - er.left + pad, r.bottom - er.top + pad] : null;
    };
    const placed = [box('.hud', 10), box('#rail', 10)].filter(Boolean);
    const hit = (r) => r[0] < 6 || r[2] > w - 6 || r[1] < 60 || r[3] > h - 6 || placed.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]);
    let svg = '';
    // outside labels first (they stay longest), then internals
    for (const l of [...this.labels].sort((a, b) => a.internal - b.internal)) {
      const since = this.u.uAsm.value - l.delay;
      l.show = l.internal ? since > 0.1 && since < SOLID_AT : since > SOLID_AT + SOLID_DUR * 0.5;   // internals: only while in flight
      l.el.classList.toggle('show', l.show);
      l.el.classList.toggle('hot', this.hoverPart === l.part || this.engineExploded);
      if (!l.show) continue;
      scr(l.p.copy(this.engOff[l.part]).multiplyScalar(this.exAmt[l.part]).add(l.at));   // follows an exploded part
      const lw = (l.w ??= l.el.offsetWidth), lh = 22;
      const base = Math.atan2(l.p.y - c.y, l.p.x - c.x);
      let best = null;
      for (let k = 0; k < 15 && !best; k++) {
        const a = base + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.21;
        const ex = l.p.x + Math.cos(a) * LEN, ey = l.p.y + Math.sin(a) * LEN, right = Math.cos(a) >= 0;
        const lx = right ? ex + GAP : ex - GAP - lw;
        const r = [lx, ey - lh / 2, lx + lw, ey + lh / 2];
        if (!hit(r) || k === 14) best = { ex, ey, lx, r };
      }
      placed.push(best.r);
      l.el.style.transform = `translate(${best.lx.toFixed(1)}px, ${(best.ey - lh / 2).toFixed(1)}px)`;
      svg += `<circle cx="${l.p.x.toFixed(1)}" cy="${l.p.y.toFixed(1)}" r="2.6"/><line x1="${l.p.x.toFixed(1)}" y1="${l.p.y.toFixed(1)}" x2="${best.ex.toFixed(1)}" y2="${best.ey.toFixed(1)}"/>`;
    }
    this.labelSvg.innerHTML = svg;
  }

  // Earth stage: the simulated clock runs WARP x real time from now; the satellites' live elements are
  // fetched the first time the stage comes near (not on every page load)
  updateEarth(dt, w) {
    const vis = THREE.MathUtils.smoothstep(w, 0.55, 1.0), u = this.u;
    if (!this.sats) {
      this.sats = buildSatellites(); this.group.add(this.sats.root);
      this.simT = Date.now(); this._sun = new THREE.Vector3();
      this.initSatLabels();
    }
    if (w > 0.05 && !this.satsLive) { this.satsLive = true; refreshElements(this.sats.items.map((it) => it.s)).then(() => this.sats.items.forEach((it) => { it.orbitAt = -1e18; })); }
    this.simT += dt * 1000 * WARP;
    u.uGlobeSpin.value = gmst(this.simT);
    u.uSun.value.copy(sunDir(this.simT, this._sun));
    this.sats.update(this.simT, vis);
    this.earthVis = vis;
  }

  initSatLabels() {
    const box = document.createElement('div');
    box.className = 'sat-labels';
    box.innerHTML = this.sats.items.map((it) => `<span class="sat-label" style="--c:#${it.s.color.toString(16).padStart(6, '0')}"><b>${it.s.name}</b><i></i></span>`).join('')
      + '<span class="sat-src">Live orbits · CelesTrak · time ×' + WARP + '</span>';
    this.el.appendChild(box);
    this.satLabelBox = box;
    this.sats.items.forEach((it, k) => { it.el = box.children[k]; it.altEl = it.el.querySelector('i'); });
    this.satSrc = box.lastChild;
    this._sv = new THREE.Vector3(); this._sc = new THREE.Vector3(); this._se = new THREE.Vector3();
  }

  // name + altitude beside each satellite; hidden while it is behind the Earth
  updateSatLabels() {
    if (!this.sats) return;
    const on = this.earthVis > 0.9;
    this.satLabelBox.classList.toggle('on', on);
    if (!on) return;
    const w = this.el.clientWidth, h = this.el.clientHeight, cam = this.camera, M = this.sats.root.matrixWorld;
    const C = this._sc.set(0, 0, 0).applyMatrix4(M), E = cam.position, R = GLOBE_R * M.getMaxScaleOnAxis();
    for (const it of this.sats.items) {
      const S = this._sv.copy(it.pos).applyMatrix4(M);
      // does the camera -> satellite segment pass through the Earth first?
      const d = this._se.copy(S).sub(E), L = d.length(); d.divideScalar(L);
      const oc = E.clone().sub(C), b = oc.dot(d), disc = b * b - (oc.lengthSq() - R * R);
      const hidden = disc > 0 && -b - Math.sqrt(disc) < L;
      S.project(cam);
      const x = (S.x * 0.5 + 0.5) * w, y = (0.5 - S.y * 0.5) * h;
      it.el.classList.toggle('show', !hidden && S.z < 1);
      it.el.style.transform = `translate(${(x + 12).toFixed(1)}px, ${(y - 9).toFixed(1)}px)`;
      const km = Math.round(it.alt);
      if (it.km !== km) { it.km = km; it.altEl.textContent = km + ' km'; }
    }
    const live = this.sats.items.some((it) => it.s.live);
    const bottom = this._sv.set(0, -GLOBE_R * 1.18, 0).add(C).project(cam);
    this.satSrc.textContent = (live ? 'Live orbits · CelesTrak' : 'Orbits · CelesTrak elements') + ' · time ×' + WARP;
    this.satSrc.style.transform = `translate(${((C.clone().project(cam).x * 0.5 + 0.5) * w).toFixed(1)}px, ${((0.5 - bottom.y * 0.5) * h).toFixed(1)}px) translateX(-50%)`;
  }

  // Engine stage interaction (once the engine is solid):
  //   hover          the part under the cursor shows as an x-ray
  //   click any part   explode the whole engine; click any part again to reassemble it
  //   drag           orbit the engine (mouse / pen; touch keeps scrolling the page)
  engineActive() { return !!this.engMeshes && this.u.uSolid.value > 0.9; }

  // Pick each part at the exact offset used by the vertex shader, including mid-animation.
  pickPart() {
    this.raycaster.setFromCamera({ x: this.pointer.x, y: -this.pointer.y }, this.camera);
    const targets = this._engPickTargets ??= [], hits = this._engPickHits ??= [];
    targets.length = hits.length = 0;
    const translation = this._engPickTranslation ??= new THREE.Matrix4();
    const offset = this._engPickOffset ??= new THREE.Vector3();
    this.engDecode.updateWorldMatrix(true, false);
    for (const mesh of this.engPickMeshes) {
      const p = mesh.userData.part;
      if (this.u.uAsm.value < this.engDelays[p] + SOLID_AT + SOLID_DUR) continue;
      offset.copy(this.engOff[p]).multiplyScalar(this.exAmt[p]).divide(this.engDecode.scale);
      translation.makeTranslation(offset.x, offset.y, offset.z);
      mesh.matrixWorld.copy(this.engDecode.matrixWorld).multiply(translation);
      targets.push(mesh);
    }
    this.raycaster.intersectObjects(targets, false, hits);
    return hits.length ? hits[0].object.userData.part : -1;
  }

  initEngineInput() {
    this.orbit = { x: 0, y: 0, tx: 0, ty: 0, sway: 1, used: false };
    this.engineExploded = false;
    this.exAmt = new Float32Array(64); this.xrAmt = new Float32Array(64);
    const skip = (e) => e.target.closest?.('a, button, .hud, #rail, .hero-intro > *, header, nav');
    addEventListener('pointerdown', (e) => {
      if (!this.engineActive() || e.pointerType === 'touch' || e.button !== 0 || skip(e)) return;
      const r = this.el.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
      this._drag = { x: e.clientX, y: e.clientY, moved: 0 };
      e.preventDefault();
    });
    addEventListener('pointermove', (e) => {
      const drag = this._drag;
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.moved < 4) return;
      const o = this.orbit;
      o.used = true;
      o.tx -= dx * 0.005;                                       // drag right turns the near side right (grab-and-turn)
      o.ty = THREE.MathUtils.clamp(o.ty + dy * 0.004, -0.75, 0.9);
    });
    addEventListener('pointerup', () => {
      const drag = this._drag;
      if (!drag) return;
      if (drag.moved < 4 && this.engineActive()) {                  // a click, not a drag
        const p = this.pickPart();
        if (p >= 0) {
          this.engineExploded = !this.engineExploded;
          this._xp = null;
        }
      }
      this._drag = null;
      this._xp = null;
    });
  }

  updateXray(dt) {
    let target = -1;
    if (this.engineActive() && this.hovering && !(this._drag?.moved >= 4)) {
      if (!this._xp || this._xp.distanceToSquared(this.pointer) > 1e-6) {    // raycast only when the pointer moved
        (this._xp ??= new THREE.Vector2()).copy(this.pointer);
        this._xTarget = this.pickPart();
      }
      target = this._xTarget;
    } else this._xp = null;
    this.hoverPart = target;
    const cur = this.engineActive() && (this.hovering || this._drag) ? (this._drag?.moved >= 4 ? 'grabbing' : target >= 0 ? 'pointer' : 'grab') : '';
    if (this.el.parentElement.style.cursor !== cur) this.el.parentElement.style.cursor = cur;
    if (!this.partB) return;
    for (let p = 0; p < this.engOff.length; p++) {
      const on = this.engineExploded;
      this.exAmt[p] += ((on ? 1 : 0) - this.exAmt[p]) * Math.min(1, dt * 5);
      const xr = p === target ? 1 : 0;
      this.xrAmt[p] = xr ? Math.min(1, this.xrAmt[p] + dt * 8) : Math.max(0, this.xrAmt[p] - dt * 8);
      this.partB[p * 4] = this.xrAmt[p];
      this.partB[p * 4 + 1] = this.exAmt[p];
    }
  }

  pumpStageLoads(s) {
    if (s < 0.03) return;                                 // still on the intro screen
    this.fillPlaceholders();
    this.stageLoads.forEach((l, k) => {
      if (l.started) return;
      const prevDone = k === 0 || this.stageLoads[k - 1].done;
      if (prevDone || s >= l.at - 1) { l.started = true; l.fn().finally(() => { l.done = true; }); }
    });
  }

  update(dt, t) {
    this.smooth += (this.progress - this.smooth) * Math.min(1, dt * 5);
    const { s, asm } = heroStage(this.smooth);
    this.pumpStageLoads(s);
    const i = Math.min(Math.floor(s), HERO_STAGES - 1);
    const mix = i === 3 ? THREE.MathUtils.smoothstep(s - i, 0.34, 0.66) : THREE.MathUtils.smoothstep(s - i, 0.22, 0.78);
    const u = this.u;
    u.uTime.value = t;
    u.uA.value = FORMS[i];
    u.uB.value = FORMS[Math.min(i + 1, HERO_STAGES - 1)];
    // stage 0: mouse left = flow ribbons, right = spiking network
    const neuT = this.hovering ? THREE.MathUtils.smoothstep(this.pointer.x, -0.4, 0.4) : 0;
    this.neu = (this.neu || 0) + (neuT - (this.neu || 0)) * Math.min(1, dt * 2.5);
    u.uNeu.value = this.neu;
    u.uMix.value = mix;
    u.uCut.value = -1.1 + (Math.sin(t * 0.45) * 0.5 + 0.5) * 2.4;

    // landscape triangles assemble after the particles arrive, and break apart as they leave
    const w1 = i === 1 ? 1 - mix : i === 0 ? mix : 0;
    this.land.uniforms.uReveal.value = THREE.MathUtils.smoothstep(w1, 0.25, 1);
    this.land.uniforms.uTime.value = t;
    this.land.group.visible = w1 > 0.26;
    if (this.land.group.visible) this.land.update(t);

    // hover: the terrain under the cursor renders solid inside a soft sphere
    let hit = null;
    if (this.hovering && w1 > 0.85) {
      this.raycaster.setFromCamera({ x: this.pointer.x, y: -this.pointer.y }, this.camera);
      hit = this.raycaster.intersectObjects(this.land.hoverTargets, false)[0];
    }
    if (hit) {
      const local = this.land.group.worldToLocal(hit.point.clone());
      if (this.hoverAmt < 0.02) this.hoverPt.copy(local); else this.hoverPt.lerp(local, Math.min(1, dt * 10));
    }
    this.hoverAmt += ((hit ? 1 : 0) - this.hoverAmt) * Math.min(1, dt * (hit ? 4 : 2.5));
    const hv = this.land.uniforms.uHover.value;
    hv.set(this.hoverPt.x, this.hoverPt.y, this.hoverPt.z, this.hoverAmt * THREE.MathUtils.smoothstep(w1, 0.85, 1));
    u.uHover.value.copy(hv);

    this.updateDrone(dt, t, i === 2 ? 1 - mix : i === 1 ? mix : 0);
    // BIM walk-through: return to the particle overview as the room starts dissolving.
    // Finish the pullback before the textured room disappears, so the exit never faces empty space.
    const walkExit = THREE.MathUtils.smoothstep(s, 3.18, 3.4);
    const walkW = this.aptReady ? THREE.MathUtils.smoothstep(s, 2.4, 2.78) * (1 - walkExit) : 0;
    const walkP = THREE.MathUtils.clamp((s - 2.72) / (3.4 - 2.72), 0, 1);
    this.updateApartment(t, i === 3 ? 1 - mix : i === 2 ? mix : 0, walkW);

    // Engine stage: scroll drives the assembly clock (a little hold at both ends of the dwell)
    const wE = i === 4 ? 1 - mix : i === 3 ? mix : 0;
    u.uAsm.value = THREE.MathUtils.clamp(asm / 0.93, 0, 1) * this.asmEnd;
    // the textured solid shares the particles' transform (engineXf in the shader)
    const solid = this.engRoot ? THREE.MathUtils.smoothstep(wE, 0.85, 1.0) : 0;
    u.uSolid.value = solid;
    if (this.engRoot) {
      const r = this.engRoot;
      r.visible = solid > 0.001;
      r.position.set(0.15, 0.05, 0); r.scale.setScalar(1.4);   // = ENG_T, ENG_S in the shader
      // orientation: idle sway (stops once the user has orbited) + orbit drag; shared with the particle shader
      if (solid < 0.01) { this.orbit.tx = this.orbit.ty = 0; this.orbit.used = false; this.engineExploded = false; }
      const o = this.orbit, k = Math.min(1, dt * 8);
      o.x += (o.tx - o.x) * k; o.y += (o.ty - o.y) * k;
      o.sway += ((o.used ? 0 : 1) - o.sway) * Math.min(1, dt * 2);
      u.uEngYaw.value = 0.45 + Math.sin(t * 0.22) * 0.55 * o.sway + o.x;
      u.uEngPitch.value = 0.38 + o.y;
      r.rotation.set(u.uEngPitch.value, -u.uEngYaw.value, 0, 'XYZ');
    }

    // Earth stage: the globe turns with the simulated clock; satellites, orbits and labels fade in with it
    this.updateEarth(dt, i === 5 ? 1 : i === 4 ? mix : 0);

    this.updateXray(dt);

    this.tilt.lerp(this.pointer, Math.min(1, dt * 3));
    // the landscape stage has its own low, wide camera (eye at tree height, looking across the valley)
    const land = THREE.MathUtils.smoothstep(w1, 0.0, 1.0);
    const free = 1 - land;
    // the engine is orbited by drag, so there the mouse tilt mostly rests
    const still = 1 - u.uSolid.value * 0.9;
    this.group.rotation.x = (0.12 + this.tilt.y * 0.22 * still) * free;
    this.group.rotation.y = this.tilt.x * (0.35 * free + 0.04 * land) * still;

    const wide = this.camera.aspect > 1.1 ? 1 : 0;
    const tall = this.camera.aspect < 0.8 ? 1 : 0;
    const intro = THREE.MathUtils.smoothstep(this.smooth, 0, 0.12);
    this.group.position.set(wide * THREE.MathUtils.lerp(1.35, 0.45, intro) * free, -tall * THREE.MathUtils.lerp(1.1, -0.5, intro) * free, 0);
    const camFree = new THREE.Vector3(this.tilt.x * 0.2, 0.3, 7.4), lookFree = new THREE.Vector3(0, 0, 0);
    const camLand = new THREE.Vector3(this.tilt.x * 0.15, -0.08 - this.tilt.y * 0.05, tall ? 5.4 : 4.6), lookLand = new THREE.Vector3(0, tall ? -0.3 : -0.6, -1.8);
    this.camera.position.lerpVectors(camFree, camLand, land);
    const look = lookFree.lerp(lookLand, land);

    // walk-through camera, expressed in apartment metres and carried into world space
    let fov = this.baseFov;
    if (walkW > 0.001) {
      this.group.updateMatrixWorld(true);
      const M = this.apt.matrixWorld;
      const eye = this.walkPath.getPointAt(walkP, this._eye);
      const ahead = this.walkPath.getPointAt(Math.min(1, walkP + 0.035), this._ahead);
      if (walkP > 0.96) ahead.copy(eye).add(this.walkPath.getTangentAt(1));
      // look along the path; the mouse turns the head a little
      const yaw = Math.atan2(ahead.x - eye.x, ahead.z - eye.z) - this.tilt.x * 0.6;
      const pitch = -0.1;                                                  // vertical mouse drives the section slice
      const lk = this._look.set(eye.x + Math.sin(yaw) * Math.cos(pitch), eye.y + Math.sin(pitch), eye.z + Math.cos(yaw) * Math.cos(pitch));
      eye.y += Math.sin(walkP * 70) * 0.012;                                  // footsteps
      this.camera.position.lerp(eye.applyMatrix4(M), walkW);
      look.lerp(lk.applyMatrix4(M), walkW);
      fov = THREE.MathUtils.lerp(this.baseFov, this.camera.aspect < 0.8 ? 74 : 62, walkW);
      // keep the horizon level with the apartment floor (the model is tilted for the overview)
      this.camera.up.set(0, 1, 0).lerp(this._up.set(0, 1, 0).transformDirection(M), walkW).normalize();
    } else this.camera.up.set(0, 1, 0);
    if (Math.abs(this.camera.fov - fov) > 1e-3) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    this.camera.lookAt(look);
    this.camera.updateMatrixWorld(); this.group.updateMatrixWorld(true);
    this.updateLabels(u.uSolid.value > 0.9);
    this.updateSatLabels();
  }
}
