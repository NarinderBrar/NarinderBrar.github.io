// Earth stage: a particle globe in Natural Earth II colours (public domain, site/models/globe/earth.webp)
// with real satellites. Orbits come live from CelesTrak's GP API (OMM JSON, cached for 12 h; the
// elements baked in below are the fallback) and are propagated in the browser: two-body Kepler plus
// J2 drift of the node and perigee, which holds to a few km over a day, plenty at this scale.
//
// Frames (all in "three" axes, y = north): ECEF is fixed to the ground; ECI is the inertial frame the
// orbits live in. ECI = rotationY(+GMST) * ECEF. The hero shader spins the particle Earth by GMST,
// and the satellites are drawn directly in ECI, so both agree.
import * as THREE from 'three';

export const packRGB = (r, g, b) => r * 65536 + g * 256 + b;          // 0..255 each

export const GLOBE_R = 1.25;                     // Earth radius in hero units
export const GLOBE_T = [0.25, -0.05, 0.0];        // globe centre in hero space
export const GLOBE_TILT = 0.38;                   // look down on the northern hemisphere a little
const ALT_EXAG = 2.6;                             // orbit heights exaggerated so LEO clears the globe
export const WARP = 90;                           // simulated seconds per real second

// lat/lon (deg) -> unit vector, three axes (x = lon 0, y = north, z = lon -90)
const unit = (lat, lon) => {
  const a = lat * Math.PI / 180, o = lon * Math.PI / 180;
  return [Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o)];
};

export async function loadEarth() {
  const img = new Image();
  img.src = new URL('../../models/globe/earth.webp', import.meta.url).href;
  await img.decode();
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, c.width, c.height);
  return { w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
}

// n points on the unit sphere (ECEF), land kept densely, ocean thinned. Colour (packed) -> C[i*3+1],
// land flag -> C[i*3+2]. Without the texture: a plain blue sphere stands in.
export function genGlobe(n, P, C, earth) {
  for (let i = 0; i < n; i++) {
    let lat, lon, r = 60, g = 110, b = 170, land = 0;
    for (let tries = 0; tries < 12; tries++) {
      lat = Math.asin(Math.random() * 2 - 1) * 180 / Math.PI; lon = Math.random() * 360 - 180;
      if (!earth) break;
      const x = Math.min(earth.w - 1, ((lon + 180) / 360 * earth.w) | 0), y = Math.min(earth.h - 1, ((90 - lat) / 180 * earth.h) | 0);
      const k = (y * earth.w + x) * 4;
      r = earth.data[k]; g = earth.data[k + 1]; b = earth.data[k + 2];
      land = b > r + 25 && b > g + 5 ? 0 : 1;
      if (land || Math.random() < 0.4) break;
    }
    const [x, y, z] = unit(lat, lon);
    P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
    C[i * 3 + 1] = packRGB(r, g, b); C[i * 3 + 2] = land;
  }
}

// ------------------------------------------------------------------ orbits
const MU = 398600.4418, RE = 6378.137, J2 = 1.08263e-3, DAY = 86400000;

// CelesTrak GP elements (OMM), fetched 2026-12-04; refreshed live when the stage is reached
export const SATS = [
  { id: 25544, name: 'ISS', color: 0xffcf6b, el: { EPOCH: '2026-12-04T00:54:11.497', MEAN_MOTION: 15.49706978, ECCENTRICITY: 0.00073496, INCLINATION: 51.6304, RA_OF_ASC_NODE: 179.5108, ARG_OF_PERICENTER: 93.6267, MEAN_ANOMALY: 266.5563 } },
  { id: 20580, name: 'Hubble', color: 0xc6a6ff, el: { EPOCH: '2026-12-04T06:32:46.339', MEAN_MOTION: 15.32498262, ECCENTRICITY: 0.00018918, INCLINATION: 28.4752, RA_OF_ASC_NODE: 356.568, ARG_OF_PERICENTER: 230.3771, MEAN_ANOMALY: 129.6659 } },
  { id: 40697, name: 'Sentinel-2A', color: 0x5fe08a, el: { EPOCH: '2026-12-04T06:49:38.817', MEAN_MOTION: 14.30820808, ECCENTRICITY: 0.00012407, INCLINATION: 98.5652, RA_OF_ASC_NODE: 50.638, ARG_OF_PERICENTER: 94.1008, MEAN_ANOMALY: 266.0317 } },
  { id: 42063, name: 'Sentinel-2B', color: 0x3dd6ff, el: { EPOCH: '2026-12-04T06:39:33.733', MEAN_MOTION: 14.30817189, ECCENTRICITY: 0.00011726, INCLINATION: 98.5699, RA_OF_ASC_NODE: 50.627, ARG_OF_PERICENTER: 94.2468, MEAN_ANOMALY: 265.8848 } },
  { id: 49260, name: 'Landsat 9', color: 0xff8a5c, el: { EPOCH: '2026-12-04T03:42:00.926', MEAN_MOTION: 14.57104817, ECCENTRICITY: 0.00010667, INCLINATION: 98.2108, RA_OF_ASC_NODE: 46.0997, ARG_OF_PERICENTER: 97.121, MEAN_ANOMALY: 263.011 } },
];

const D2R = Math.PI / 180;
function prep(el) {
  const n = el.MEAN_MOTION * 2 * Math.PI / 86400, a = Math.cbrt(MU / (n * n)), e = el.ECCENTRICITY, i = el.INCLINATION * D2R;
  const p = a * (1 - e * e), k = (RE / p) ** 2;
  return {
    n, a, e, i, raan: el.RA_OF_ASC_NODE * D2R, argp: el.ARG_OF_PERICENTER * D2R, M0: el.MEAN_ANOMALY * D2R,
    t0: Date.parse(String(el.EPOCH).replace(/(\.\d{3})\d*$/, '$1') + 'Z'),
    dRaan: -1.5 * n * J2 * k * Math.cos(i), dArgp: 0.75 * n * J2 * k * (5 * Math.cos(i) ** 2 - 1),
    period: 2 * Math.PI / n * 1000,
  };
}

// ECI position (km, three axes) at time t (ms)
function eci(o, t, out) {
  const dt = (t - o.t0) / 1000;
  const M = o.M0 + o.n * dt, raan = o.raan + o.dRaan * dt, w = o.argp + o.dArgp * dt;
  let E = M;
  for (let k = 0; k < 6; k++) E -= (E - o.e * Math.sin(E) - M) / (1 - o.e * Math.cos(E));
  const nu = 2 * Math.atan2(Math.sqrt(1 + o.e) * Math.sin(E / 2), Math.sqrt(1 - o.e) * Math.cos(E / 2));
  const r = o.a * (1 - o.e * Math.cos(E)), u = w + nu;
  const cO = Math.cos(raan), sO = Math.sin(raan), ci = Math.cos(o.i), si = Math.sin(o.i), cu = Math.cos(u), su = Math.sin(u);
  const x = r * (cO * cu - sO * su * ci), y = r * (sO * cu + cO * su * ci), z = r * (su * si);   // equatorial, z = north
  return out.set(x, z, -y);
}

const jd = (t) => t / DAY + 2440587.5;
export const gmst = (t) => ((280.46061837 + 360.98564736629 * (jd(t) - 2451545.0)) % 360) * D2R;

// unit vector to the sun, ECI (three axes); low-precision solar position, ~0.01 deg
export function sunDir(t, out) {
  const d = jd(t) - 2451545.0;
  const g = (357.528 + 0.9856003 * d) * D2R, L = 280.460 + 0.9856474 * d;
  const lam = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * D2R, eps = (23.439 - 0.0000004 * d) * D2R;
  return out.set(Math.cos(lam), Math.sin(eps) * Math.sin(lam), -Math.cos(eps) * Math.sin(lam)).normalize();
}

// km (ECI) -> globe units, with the altitude exaggerated
function toGlobe(v) {
  const r = v.length();
  return v.multiplyScalar(GLOBE_R * (1 + (r / RE - 1) * ALT_EXAG) / r);
}

// live elements: CelesTrak GP JSON per satellite, cached in localStorage for 12 h
export async function refreshElements(sats) {
  await Promise.all(sats.map(async (s) => {
    const key = 'gp:' + s.id;
    try {
      const c = JSON.parse(localStorage.getItem(key) || 'null');
      if (c && Date.now() - c.at < 12 * 3600e3) { s.el = c.el; s.live = true; return; }
      const r = await fetch(`https://celestrak.org/NORAD/elements/gp.php?CATNR=${s.id}&FORMAT=json`);
      if (!r.ok) return;
      const el = (await r.json())[0];
      if (!el || !el.MEAN_MOTION) return;
      s.el = el; s.live = true;
      localStorage.setItem(key, JSON.stringify({ at: Date.now(), el }));
    } catch { /* offline or blocked: keep the baked elements */ }
  }));
  for (const s of sats) s.o = prep(s.el);
}

const glowTex = (() => {
  let t = null;
  return () => {
    if (t) return t;
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.2, 'rgba(255,255,255,0.6)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    return (t = new THREE.CanvasTexture(c));
  };
})();

// Satellites, their orbits, fading trails and nadir lines, plus an atmosphere halo and a depth-only
// occluder sphere that hides the far side (the particle globe and anything behind it).
export function buildSatellites() {
  const root = new THREE.Group();                 // = the ECI frame: tilted and placed like globeXf in the shader
  root.position.set(...GLOBE_T); root.rotation.x = GLOBE_TILT;
  const mats = [];
  const mat = (M, o, opts) => { const m = new M({ transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending, ...opts }); mats.push([m, o]); return m; };

  const occ = new THREE.Mesh(new THREE.SphereGeometry(GLOBE_R * 0.985, 48, 32), new THREE.MeshBasicMaterial({ colorWrite: false }));
  occ.renderOrder = -1; root.add(occ);
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(GLOBE_R * 1.07, 64, 32), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide,
    uniforms: { uVis: { value: 0 } },
    vertexShader: 'varying vec3 vN, vV; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    // back faces of the halo shell: -dot(n, v) is 0 at its outer rim and ~0.36 (shell 1.07 R) where it meets the Earth's
    // limb (the inner part is hidden behind the occluder), so the glow is brightest at the limb
    fragmentShader: 'uniform float uVis; varying vec3 vN, vV; void main(){ float d = clamp(-dot(vN, vV) / 0.36, 0.0, 1.0); gl_FragColor = vec4(vec3(0.25, 0.6, 1.0) * d * d * d * 0.5 * uVis, 1.0); }',
  }));
  root.add(atmo);

  const ORB = 160, TRAIL = 56;
  const items = SATS.map((s) => {
    const col = new THREE.Color(s.color);
    const glow = new THREE.Sprite(mat(THREE.SpriteMaterial, 1, { map: glowTex(), color: col, depthTest: true }));
    glow.scale.setScalar(0.13);
    const core = new THREE.Sprite(mat(THREE.SpriteMaterial, 1, { map: glowTex(), color: 0xffffff, depthTest: true }));
    core.scale.setScalar(0.035);
    const orbit = new THREE.LineLoop(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(ORB * 3), 3)),
      mat(THREE.LineBasicMaterial, 0.16, { color: col }));
    const tp = new Float32Array(TRAIL * 3), tc = new Float32Array(TRAIL * 3);
    for (let k = 0; k < TRAIL; k++) { const f = Math.pow(1 - k / (TRAIL - 1), 1.5); tc.set([col.r * f, col.g * f, col.b * f], k * 3); }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(tp, 3)); tg.setAttribute('color', new THREE.BufferAttribute(tc, 3));
    const trail = new THREE.Line(tg, mat(THREE.LineBasicMaterial, 1, { vertexColors: true }));
    const nadir = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3)),
      mat(THREE.LineBasicMaterial, 0.35, { color: col }));
    const foot = new THREE.Sprite(mat(THREE.SpriteMaterial, 0.9, { map: glowTex(), color: col, depthTest: true }));
    foot.scale.setScalar(0.05);
    for (const o of [orbit, trail, nadir]) o.frustumCulled = false;
    root.add(orbit, trail, nadir, foot, glow, core);
    return { s, glow, core, orbit, trail, nadir, foot, orbitAt: -1e18, pos: new THREE.Vector3(), alt: 0 };
  });
  for (const s of SATS) s.o = prep(s.el);

  const v = new THREE.Vector3();
  const update = (t, vis) => {
    root.visible = vis > 0.01;
    if (!root.visible) return;
    for (const [m, o] of mats) m.opacity = o * vis;
    atmo.material.uniforms.uVis.value = vis;
    for (const it of items) {
      const o = it.s.o;
      eci(o, t, v); it.alt = v.length() - RE; toGlobe(v);
      it.pos.copy(v); it.glow.position.copy(v); it.core.position.copy(v);
      const nd = it.nadir.geometry.attributes.position.array, f = GLOBE_R / v.length();
      nd.set([v.x, v.y, v.z, v.x * f, v.y * f, v.z * f]); it.nadir.geometry.attributes.position.needsUpdate = true;
      it.foot.position.set(v.x * f, v.y * f, v.z * f);
      const tp = it.trail.geometry.attributes.position.array;
      for (let k = 0; k < TRAIL; k++) { eci(o, t - k * o.period * 0.16 / TRAIL, v); toGlobe(v); tp.set([v.x, v.y, v.z], k * 3); }
      it.trail.geometry.attributes.position.needsUpdate = true;
      if (Math.abs(t - it.orbitAt) > o.period * 0.25) {             // the orbit ring drifts slowly (J2): refresh now and then
        it.orbitAt = t;
        const op = it.orbit.geometry.attributes.position.array;
        for (let k = 0; k < ORB; k++) { eci(o, t + k * o.period / ORB, v); toGlobe(v); op.set([v.x, v.y, v.z], k * 3); }
        it.orbit.geometry.attributes.position.needsUpdate = true;
      }
    }
  };
  return { root, items, update };
}
