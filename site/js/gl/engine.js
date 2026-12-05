// Engine stage asset: particle targets for a V6 engine (site/tools/make_engine.py output).
// Model: "V6 car engine with engine [MoreThem]" by Blendoriano, CC BY 4.0.
//
// Each sample belongs to one rigid part; every part has an exploded offset and an assembly start
// time, so the hero can fly the parts in one by one and join them into the engine.

import * as THREE from 'three';
import { fetchBin } from './bin.js';

// Parts compose together: every part's assembly start is scaled by STAGGER (0 = all at once,
// 1 = one by one in the bottom-up order baked by make_engine.py).
const STAGGER = 0;

const URL_BIN = new URL('../../models/engine/points.bin', import.meta.url);

export async function loadEngine() {
  const buf = await fetchBin(URL_BIN.href);
  const dv = new DataView(buf);
  const n = dv.getUint32(0, true), parts = dv.getUint32(4, true);
  const lo = [0, 1, 2].map((k) => dv.getFloat32(8 + k * 4, true));
  const hi = [0, 1, 2].map((k) => dv.getFloat32(20 + k * 4, true));
  let o = 32;
  const q = new Int16Array(buf, o, n * 3); o += n * 6;
  const nq = new Int8Array(buf, o, n * 3); o += n * 3;
  const rgb = new Uint8Array(buf, o, n * 3); o += n * 3;
  const pid = new Uint8Array(buf, o, n); o += n;
  o += (4 - (o % 4)) % 4;
  const table = new Float32Array(buf, o, parts * 4);   // offset xyz, delay (s)

  // normals are octahedral-encoded into one float (12 + 12 bits): the hero is out of vertex attributes
  const P = new Float32Array(n * 3), N = new Float32Array(n);
  const C = new Float32Array(n);                         // rgb packed into one float (24 bits)
  const E = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) {
      P[i * 3 + a] = lo[a] + ((q[i * 3 + a] + 32768) / 65535) * (hi[a] - lo[a]);
    }
    let x = nq[i * 3] / 127, y = nq[i * 3 + 1] / 127, z = nq[i * 3 + 2] / 127;
    const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; x /= l; y /= l; z /= l;
    if (z < 0) { const ox = x; x = (1 - Math.abs(y)) * Math.sign(ox || 1); y = (1 - Math.abs(ox)) * Math.sign(y || 1); }
    N[i] = Math.round((x * 0.5 + 0.5) * 4095) * 4096 + Math.round((y * 0.5 + 0.5) * 4095);
    C[i] = rgb[i * 3] * 65536 + rgb[i * 3 + 1] * 256 + rgb[i * 3 + 2];
    const t = pid[i] * 4;
    E[i * 4] = table[t]; E[i * 4 + 1] = table[t + 1]; E[i * 4 + 2] = table[t + 2]; E[i * 4 + 3] = table[t + 3] * STAGGER;
  }
  let last = 0;
  for (let k = 0; k < parts; k++) last = Math.max(last, table[k * 4 + 3] * STAGGER);
  const delays = Array.from({ length: parts }, (_, k) => table[k * 4 + 3] * STAGGER);
  // per-part bounds (engine units, engine centred on the origin), for working out clear explode paths
  const boxes = Array.from({ length: parts }, () => new THREE.Box3());
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) boxes[pid[i]].expandByPoint(v.fromArray(P, i * 3));
  // Use the full exploded layout for every solid part, matching the particle assembly.
  const offsets = Array.from({ length: parts }, (_, k) => new THREE.Vector3(
    table[k * 4], table[k * 4 + 1], table[k * 4 + 2],
  ).multiplyScalar(0.75));
  return { count: n, points: P, normals: N, colors: C, explode: E, lastDelay: last, delays, boxes, offsets };
}

// ------------------------------------------------------------------ solid, textured engine
// Timing on the assembly clock (s): particles fly for FLY, then the solid dissolves in over
// SOLID_DUR starting at SOLID_AT, using a uniform fade for each part.
export const FLY = 0.9, SOLID_AT = 0.8, SOLID_DUR = 0.18;

// Picking uses one triangle subset per rigid part. Positions are shared with the render mesh;
// tight bounds reject rays before testing triangles, and each triangle is tested at most once.
export function buildEnginePickMeshes(geometry, material) {
  const position = geometry.attributes.position, part = geometry.attributes.aPart;
  const indices = geometry.index.array, byPart = new Map();
  for (let i = 0; i < indices.length; i += 3) {
    const p = part.getX(indices[i]);
    if (!byPart.has(p)) byPart.set(p, []);
    byPart.get(p).push(indices[i], indices[i + 1], indices[i + 2]);
  }
  const point = new THREE.Vector3();
  return Array.from(byPart, ([p, subset]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', position);
    g.setIndex(new THREE.BufferAttribute(new indices.constructor(subset), 1));
    // BufferGeometry's default bounds would include the shared vertices of every other part.
    g.boundingBox = new THREE.Box3();
    for (const i of subset) g.boundingBox.expandByPoint(point.fromBufferAttribute(position, i));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    const mesh = new THREE.Mesh(g, material);
    mesh.userData.part = p;
    return mesh;
  });
}

// Per-part state lives in two vec4 uniform arrays, filled by the hero every frame:
//   partA[k] = explode offset (decode-local units) xyz, assembly start w
//   partB[k] = x-ray amount x, explode amount y
// A part with x-ray > 0 leaves the solid pass and is drawn by the additive x-ray pass
// (a faint see-through body with silhouette edges), so the parts inside it show through.
const BASE = new URL('../../models/engine/', import.meta.url);

// a soft studio environment for the metal reflections (a dim room with a few light panels)
export function studioEnv(renderer) {
  const s = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(10, 6, 10), new THREE.MeshBasicMaterial({ color: 0x14161b, side: THREE.BackSide }));
  s.add(room);
  const panel = (w, h, c, x, y, z, ry = 0, rx = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, toneMapped: false }));
    m.position.set(x, y, z); m.rotation.set(rx, ry, 0); s.add(m);
  };
  // bright, hard-edged softboxes on a dark room: crisp highlights and deep shadows in the metal
  const hot = (hex, k) => new THREE.Color(hex).multiplyScalar(k);
  panel(6, 2.2, hot(0xffffff, 4.0), 0, 2.9, 0, 0, Math.PI / 2);        // overhead softbox
  panel(3, 3.5, hot(0xcfe4ff, 3.0), -4.9, 0.6, 1, Math.PI / 2);       // cool key from the left
  panel(2.5, 3.5, hot(0xffd2a8, 2.6), 4.9, 0.4, -1.5, -Math.PI / 2);  // warm rim from the right
  panel(4, 0.6, hot(0xffffff, 2.0), 0, 0.2, 4.9, 0);                  // thin front strip: edge highlights facing the camera
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(s, 0.04);
  pm.dispose();
  return rt.texture;
}

export async function loadEngineMesh(shared, renderer, info) {
  const [meta, bin] = await Promise.all([
    fetch(new URL('mesh.json', BASE)).then((r) => r.json()),
    fetchBin(new URL('mesh.bin', BASE).href),
  ]);
  const lo = meta.min, hi = meta.max;
  const root = new THREE.Group();
  const decode = new THREE.Group();                      // int16-normalised positions [-1,1] -> engine units
  decode.position.set((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
  decode.scale.set((hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2);
  root.add(decode);

  const env = studioEnv(renderer);
  const loader = new THREE.TextureLoader();
  const tex = (name, srgb) => {
    const t = loader.load(new URL('tex/' + name, BASE).href);
    t.flipY = false; t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const partA = new Float32Array(64 * 4), partB = new Float32Array(64 * 4);
  const rootOffsets = info.offsets;             // engine units, for the shader, labels and picking
  rootOffsets.forEach((o, k) => {
    for (let a = 0; a < 3; a++) partA[k * 4 + a] = o.getComponent(a) / decode.scale.getComponent(a);
    partA[k * 4 + 3] = info.delays[k];
  });
  const uPartA = { value: partA }, uPartB = { value: partB };
  const uni = { uAsm: shared.uAsm, uSolid: shared.uSolid, uPartA, uPartB };
  const partVS = `attribute float aPart; uniform float uAsm, uSolid; uniform vec4 uPartA[64], uPartB[64];
    varying float vReveal, vXr;`;
  const partMain = `int pi = int(aPart + 0.5); vec4 pA = uPartA[pi], pB = uPartB[pi];
    vReveal = clamp((uAsm - pA.w - ${SOLID_AT.toFixed(3)}) / ${SOLID_DUR.toFixed(3)}, 0.0, 1.0) * uSolid;
    vXr = pB.x;
    vec3 xOff = pA.xyz * pB.y;`;

  const xray = new THREE.ShaderMaterial({
    uniforms: { ...uni, uTime: shared.uTime },
    vertexShader: /* glsl */`
      ${partVS}
      varying vec3 vN, vV;
      void main(){
        ${partMain}
        vec4 mv = modelViewMatrix * vec4(position + xOff, 1.0);
        vN = normalize(normalMatrix * normal); vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime;
      varying float vReveal, vXr; varying vec3 vN, vV;
      void main(){
        if (vXr < 0.001 || vReveal < 0.99) discard;
        // plain x-ray: faint body, silhouette edges only (no glow, no scan band)
        float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 4.0);
        vec3 col = vec3(0.45, 0.75, 0.9) * (0.015 + 0.35 * fres);
        gl_FragColor = vec4(col * vXr, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
  });
  const meshes = [], pickMeshes = [];
  const pickMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

  const pad = (o) => o + ((4 - (o % 4)) % 4);
  for (const c of meta.chunks) {
    let o = c.offset;
    const pos = new Int16Array(bin, o, c.verts * 3); o = pad(o + c.verts * 6);
    const nrm = new Int8Array(bin, o, c.verts * 4); o = pad(o + c.verts * 4);
    const uv = new Uint16Array(bin, o, c.verts * 2); o = pad(o + c.verts * 4);
    const part = new Uint8Array(bin, o, c.verts); o = pad(o + c.verts);
    const idx = c.i32 ? new Uint32Array(bin, o, c.index) : new Uint16Array(bin, o, c.index);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3, true));
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(nrm, 4), 3, 0, true));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
    g.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    // These meshes stay outside the scene and are used only by the raycaster.
    pickMeshes.push(...buildEnginePickMeshes(g, pickMaterial));

    const m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(...c.color), map: c.map ? tex(c.map, true) : null,
      normalMap: c.normalMap ? tex(c.normalMap, false) : null,
      roughness: c.roughness ?? 0.5, metalness: c.metalness ?? 0.5,
      envMap: env, envMapIntensity: 1.6, side: THREE.DoubleSide, transparent: true,
    });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uni);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${partVS}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${partMain}\ntransformed += xOff;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying float vReveal, vXr;`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          if (vReveal < 0.001 || vXr > 0.001) discard;             // handed to the x-ray pass`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.a *= smoothstep(0.0, 1.0, vReveal);`);
    };
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    decode.add(mesh); meshes.push(mesh);
    const xr = new THREE.Mesh(g, xray);
    xr.frustumCulled = false; xr.renderOrder = 2;
    decode.add(xr);
  }
  return { root, decode, labels: meta.labels, meshes, pickMeshes, partB, rootOffsets };
}
