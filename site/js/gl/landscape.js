// Low-poly wireframe landscape: irregular terrain, mountains, a valley, trees, rocks,
// wind, rain with splashes, and a 'wood-wide web' of signals between trees. One non-indexed triangle mesh (glowing barycentric wireframe with faceted
// shading) plus rain streaks. Also returns edge segments + vertices for the particle stage.
import * as THREE from 'three';

const rnd = Math.random;
const KIND = { terrain: 0, tree: 1, rock: 2, river: 3 };
const GROUND = -0.95;

// valley centreline: x as a function of depth z
const riverX = (z) => 0.55 * Math.sin(z * 1.25 + 0.4) + 0.08 * z + 0.25;
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const bump = (x, z, cx, cz, sx, sz, h) => h * Math.exp(-(((x - cx) ** 2) / sx + ((z - cz) ** 2) / sz));

const HILLS = [
  // x, z, spreadX, spreadZ, height
  [-1.8, 0.1, 0.9, 0.55, 0.5], [-3.6, -0.8, 1.2, 0.8, 0.5], [2.6, 0.2, 0.9, 0.6, 0.38], [3.8, -1.4, 1.0, 0.8, 0.55],
  [0.9, -2.4, 1.4, 0.5, 0.6], [-0.9, -2.6, 0.9, 0.4, 0.5], [-2.8, -3.0, 1.6, 0.6, 0.75],
  // back mountains
  [2.2, -4.2, 1.6, 0.6, 1.25], [-0.4, -4.6, 1.2, 0.5, 1.0], [4.4, -3.6, 1.2, 0.8, 1.1], [-3.8, -4.3, 1.6, 0.7, 1.15],
];

// ---- pond: irregular basin in the middle of the valley (water only shows under the hover lens)
// a chain of elliptical lobes, smoothly merged: centre of the valley -> toward the flower and the rocks
const POND_LOBES = [ // x, z, rx, rz
  [0.15, -0.25, 0.8, 0.5], [-0.05, 0.65, 0.62, 0.5], [0.1, 1.42, 0.62, 0.32], [-0.7, 1.5, 0.45, 0.28],
];
const POND_Y = GROUND - 0.035;
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const pondDist = (x, z) => { // ~1 at the shore, <1 inside; wobbly shoreline
  let d = 1e9;
  POND_LOBES.forEach(([cx, cz, rx, rz], i) => {
    const dx = (x - cx) / rx, dz = (z - cz) / rz, a = Math.atan2(dz, dx);
    d = smin(d, Math.hypot(dx, dz) * (1 + 0.08 * Math.sin(3 * a + i) + 0.05 * Math.sin(5 * a + 1 + i * 2)), 0.5);
  });
  return d;
};
const pondBowl = (x, z) => 0.14 * ss(1.15, 0.55, pondDist(x, z));

export function groundY(x, z) {
  let h = 0;
  for (const b of HILLS) h += bump(x, z, ...b);
  h += 0.05 * Math.sin(x * 2.3 + z * 1.7) + 0.04 * Math.sin(x * 4.1 - z * 3.3);
  const valley = ss(0.75, 0.15, Math.abs(x - riverX(z)));
  h *= 1 - valley;
  return GROUND + Math.max(h, 0) - pondBowl(x, z);
}
// where rain lands: the ground, or the pond surface over the basin
const surfaceY = (x, z) => Math.max(groundY(x, z), POND_Y);

export function buildLandscape() {
  const tris = []; // [ax,ay,az, bx,by,bz, cx,cy,cz, kind, flow, treeX,treeY,treeZ,treeH]
  const nodes = [];
  const tri = (a, b, c, kind, flow = 0, tree = [0, 0, 0, 0]) => tris.push([...a, ...b, ...c, kind, flow, ...tree]);

  // ---- terrain: jittered grid with random diagonals (irregular low-poly)
  const C = 48, R = 32, X0 = -5.6, X1 = 5.6, Z0 = -5.2, Z1 = 3.0;
  const grid = [];
  for (let j = 0; j <= R; j++) {
    const row = [];
    for (let i = 0; i <= C; i++) {
      const edge = i === 0 || j === 0 || i === C || j === R;
      const x = X0 + (X1 - X0) * (i / C) + (edge ? 0 : (rnd() - 0.5) * 0.14);
      const z = Z0 + (Z1 - Z0) * (j / R) + (edge ? 0 : (rnd() - 0.5) * 0.14);
      const v = [x, groundY(x, z), z];
      row.push(v);
      nodes.push(v);
    }
    grid.push(row);
  }
  for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) {
    const a = grid[j][i], b = grid[j][i + 1], c = grid[j + 1][i], d = grid[j + 1][i + 1];
    if (rnd() < 0.5) { tri(a, b, d, KIND.terrain); tri(a, d, c, KIND.terrain); }
    else { tri(a, b, c, KIND.terrain); tri(b, d, c, KIND.terrain); }
  }

  // ---- helpers for props
  const pushGeo = (geo, m, kind, tree, keep = () => true) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(m);
    const p = g.attributes.position.array;
    for (let i = 0; i < p.length; i += 9) {
      const a = [p[i], p[i + 1], p[i + 2]], b = [p[i + 3], p[i + 4], p[i + 5]], c = [p[i + 6], p[i + 7], p[i + 8]];
      if (!keep(a, b, c)) continue;
      tri(a, b, c, kind, 0, tree);
    }
  };
  const prism = (a, b, r0, r1, tree, sides = 5) => { // tapered low-poly trunk/branch
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const dir = B.clone().sub(A).normalize();
    const u = new THREE.Vector3(0, 0, 1).cross(dir); if (u.lengthSq() < 1e-6) u.set(1, 0, 0); u.normalize();
    const v = dir.clone().cross(u);
    const ring = (Cn, r) => Array.from({ length: sides }, (_, s) => {
      const t = (s / sides) * Math.PI * 2;
      return Cn.clone().addScaledVector(u, Math.cos(t) * r).addScaledVector(v, Math.sin(t) * r).toArray();
    });
    const ra = ring(A, r0), rb = ring(B, r1);
    for (let s = 0; s < sides; s++) {
      const s2 = (s + 1) % sides;
      tri(ra[s], ra[s2], rb[s2], KIND.tree, 0, tree); tri(ra[s], rb[s2], rb[s], KIND.tree, 0, tree);
    }
  };

  // ---- trees: tapered trunk, branches, canopy of faceted blobs. Tagged with base + height for wind.
  const trees = [[-1.75, 0.1, 1.45], [0.15, -1.6, 1.0], [-0.75, -2.4, 0.75], [2.35, -0.8, 1.25], [1.65, 0.65, 0.9], [3.3, -2.5, 1.0], [-3.0, -1.4, 1.05]];
  const treeTags = [];
  for (const [tx, tz, s] of trees) {
    const y0 = groundY(tx, tz);
    const tag = [tx, y0, tz, 1.0 * s];
    treeTags.push(tag);
    const top = [tx, y0 + 0.42 * s, tz];
    prism([tx, y0, tz], top, 0.05 * s, 0.03 * s, tag);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + rnd();
      prism(top, [tx + Math.cos(a) * 0.22 * s, y0 + 0.64 * s, tz + Math.sin(a) * 0.15 * s], 0.025 * s, 0.01 * s, tag, 4);
    }
    const blobs = [[0, 0.74, 0, 0.28], [-0.25, 0.64, 0.04, 0.2], [0.26, 0.65, -0.03, 0.21], [0.03, 0.62, 0.2, 0.18], [0.02, 0.93, 0.02, 0.18], [-0.13, 0.84, -0.15, 0.16], [0.16, 0.85, 0.12, 0.15]];
    for (const [bx, by, bz, br] of blobs) {
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(tx + bx * s, y0 + by * s, tz + bz * s),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3)),
        new THREE.Vector3(1, 0.85, 1).multiplyScalar(br * s));
      pushGeo(new THREE.IcosahedronGeometry(1, 0), m, KIND.tree, tag);
    }
  }

  // ---- rock domes (upper half of squashed icospheres)
  for (const [rx, rz, rs] of [[-1.25, 1.55, 0.5], [-0.45, 1.75, 0.18], [2.9, 1.3, 0.38], [1.35, -0.6, 0.2]]) {
    const y0 = groundY(rx, rz) - 0.02;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(rx, y0, rz), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd() * 3, 0)), new THREE.Vector3(rs, rs * 0.55, rs * 0.8));
    pushGeo(new THREE.IcosahedronGeometry(1, 1), m, KIND.rock, [0, 0, 0, 0], (a, b, c) => a[1] >= y0 - 1e-3 && b[1] >= y0 - 1e-3 && c[1] >= y0 - 1e-3);
  }

  // ---- GPU buffers
  const n = tris.length;
  const pos = new Float32Array(n * 9), bary = new Float32Array(n * 9), cen = new Float32Array(n * 9), nrm = new Float32Array(n * 9);
  const tree = new Float32Array(n * 12), rand = new Float32Array(n * 3), kind = new Float32Array(n * 3), flow = new Float32Array(n * 3);
  const segs = [];
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
  tris.forEach((t, i) => {
    const cx = (t[0] + t[3] + t[6]) / 3, cy = (t[1] + t[4] + t[7]) / 3, cz = (t[2] + t[5] + t[8]) / 3;
    va.set(t[0], t[1], t[2]); vb.set(t[3], t[4], t[5]); vc.set(t[6], t[7], t[8]);
    const fn = vb.clone().sub(va).cross(vc.clone().sub(va)).normalize();
    if (fn.y < 0 && t[9] !== KIND.tree && t[9] !== KIND.rock) fn.negate();
    const r = rnd();
    for (let v = 0; v < 3; v++) {
      const o = i * 9 + v * 3;
      pos[o] = t[v * 3]; pos[o + 1] = t[v * 3 + 1]; pos[o + 2] = t[v * 3 + 2];
      bary[o + v] = 1;
      cen[o] = cx; cen[o + 1] = cy; cen[o + 2] = cz;
      nrm[o] = fn.x; nrm[o + 1] = fn.y; nrm[o + 2] = fn.z;
      tree.set([t[11], t[12], t[13], t[14]], (i * 3 + v) * 4);
      rand[i * 3 + v] = r; kind[i * 3 + v] = t[9]; flow[i * 3 + v] = t[10];
    }
    // particles only follow static geometry (trees move with the wind in the mesh shader)
    if (t[9] === KIND.terrain || t[9] === KIND.rock) {
      segs.push([t[0], t[1], t[2], t[3], t[4], t[5]], [t[3], t[4], t[5], t[6], t[7], t[8]], [t[6], t[7], t[8], t[0], t[1], t[2]]);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aBary', new THREE.BufferAttribute(bary, 3));
  g.setAttribute('aCen', new THREE.BufferAttribute(cen, 3));
  g.setAttribute('aNrm', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('aTree', new THREE.BufferAttribute(tree, 4));
  g.setAttribute('aRnd', new THREE.BufferAttribute(rand, 1));
  g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
  g.setAttribute('aFlow', new THREE.BufferAttribute(flow, 1));

  const uniforms = { uReveal: { value: 0 }, uTime: { value: 0 }, uHover: { value: new THREE.Vector4(0, -9, 0, 0) } }; // hover: xyz point, w strength

  // shared wind model (GLSL): slow gusts + fast flutter
  const WIND = /* glsl */`
    uniform float uTime;
    #define WT (uTime * 0.6)
    float gust(vec3 base){ return 0.55 + 0.45 * sin(WT * 0.7 + base.x * 0.6) * sin(WT * 0.31 + base.z * 0.4 + 1.3); }
    vec3 windOffset(vec3 p, vec4 tree, float kind){
      if (tree.w <= 0.0) return vec3(0.0);
      float h = clamp((p.y - tree.y) / tree.w, 0.0, 1.3);
      float g = gust(tree.xyz);
      // stem: slow bend, stiffer near the ground (h^2)
      vec3 bend = vec3(1.0, 0.0, 0.35) * h * h * tree.w * 0.09 * g
                + vec3(1.0, 0.0, 0.35) * h * h * tree.w * 0.025 * sin(WT * 1.6 + tree.x * 3.0);
      // leaves: fast, small flutter that grows toward the canopy
      float leaf = smoothstep(0.5, 0.75, h);
      vec3 flutter = vec3(sin(WT * 11.0 + p.x * 23.0 + p.y * 17.0), sin(WT * 13.0 + p.z * 19.0) * 0.6, sin(WT * 9.0 + p.y * 29.0))
                   * leaf * tree.w * 0.012 * (0.4 + g);
      return bend + flutter;
    }`;

  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      attribute vec3 aBary; attribute vec3 aCen; attribute vec3 aNrm; attribute vec4 aTree;
      attribute float aRnd; attribute float aKind; attribute float aFlow;
      uniform float uReveal;
      varying vec3 vBary, vNrm, vPos, vTree; varying float vKind, vFlow, vT, vDepth, vRnd;
      ${WIND}
      void main(){
        // each triangle grows out of its centroid at its own moment, arriving from a scattered position
        float t = clamp((uReveal - aRnd * 0.45) / 0.55, 0.0, 1.0);
        t = t * t * (3.0 - 2.0 * t);
        vec3 scatter = vec3(sin(aCen.y * 5.0 + aRnd * 30.0), cos(aCen.x * 4.0 + aRnd * 20.0), sin(aCen.z * 6.0 + aRnd * 10.0));
        vec3 p = aCen + (position - aCen) * t + scatter * (1.0 - t) * 0.8;
        p += windOffset(position, aTree, aKind);
        vBary = aBary; vNrm = aNrm; vKind = aKind; vFlow = aFlow; vT = t;
        vPos = p; vRnd = aRnd; vTree = vec3(aTree.w > 0.0 ? clamp((position.y - aTree.y) / aTree.w, 0.0, 1.3) : -1.0, 0.0, 0.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform vec4 uHover;
      varying vec3 vBary, vNrm, vPos, vTree; varying float vKind, vFlow, vT, vDepth, vRnd;
      // solid, rasterised low-poly look (shown inside the hover radius)
      vec3 solidColor(vec3 n, float lam){
        vec3 base;
        if (vKind > 1.5 && vKind < 2.5) base = vec3(0.46, 0.47, 0.5);                       // rock
        else if (vKind > 0.5 && vKind < 1.5)                                                 // tree: trunk -> canopy
          base = mix(vec3(0.36, 0.22, 0.12), mix(vec3(0.16, 0.42, 0.18), vec3(0.3, 0.58, 0.22), vRnd), smoothstep(0.48, 0.56, vTree.x));
        else {                                                                               // terrain: grass, earth on slopes, stone up high
          base = mix(vec3(0.2, 0.4, 0.16), vec3(0.36, 0.52, 0.2), vRnd * 0.6 + 0.2 * sin(vPos.x * 1.7 + vPos.z * 2.3));
          base = mix(base, vec3(0.45, 0.35, 0.22), smoothstep(0.85, 0.65, abs(n.y)));
          base = mix(base, vec3(0.55, 0.56, 0.6), smoothstep(-0.1, 0.35, vPos.y));
          base = mix(base, vec3(0.32, 0.27, 0.18), smoothstep(${(POND_Y + 0.01).toFixed(3)}, ${(POND_Y - 0.01).toFixed(3)}, vPos.y)); // wet pond bed
        }
        float amb = 0.22 + 0.12 * (0.5 + 0.5 * n.y);
        return base * (amb + 1.05 * lam) * (0.92 + 0.16 * vRnd);                            // per-facet variation
      }
      void main(){
        if (vT < 0.01) discard;
        float d = min(min(vBary.x, vBary.y), vBary.z);
        float w = fwidth(d);
        float core = 1.0 - smoothstep(0.0, w * 1.1, d);
        float halo = 1.0 - smoothstep(0.0, w * 4.0, d);
        // vertex nodes: bright dots where the corners meet
        float m = max(max(vBary.x, vBary.y), vBary.z);
        float node = smoothstep(1.0 - fwidth(m) * 3.5, 1.0, m);
        // faceted shading: each triangle lit by a low moon from the back-right
        vec3 L = normalize(vec3(0.45, 0.75, -0.5));
        float lam = clamp(dot(normalize(vNrm), L), 0.0, 1.0);
        float facet = 0.012 + 0.075 * lam * lam;
        float tree = vKind > 0.5 && vKind < 1.5 ? 1.0 : 0.0;
        if (vKind > 0.5 && vKind < 2.5) facet *= 1.6;
        core *= 1.0 + tree * 1.4; halo *= 1.0 + tree * 1.5;
        vec3 cyan = vec3(0.2, 0.66, 1.0);
        vec3 col = cyan * (core * 0.38 + halo * 0.06 + facet) + vec3(0.6, 0.92, 1.0) * node * 0.75;
        float fog = clamp(1.2 - (vDepth - 3.0) / 7.5, 0.22, 1.0);
        col *= 0.8;
        // hover: a sphere around the cursor renders solid, with a glowing seam into the wireframe
        if (uHover.w > 0.001) {
          float R = 0.85 * (0.35 + 0.65 * uHover.w);
          float dd = length(vPos - uHover.xyz) + 0.035 * (sin(vPos.x * 9.0 + uTime * 1.3) + sin(vPos.z * 11.0 - uTime * 0.9) + sin(vPos.y * 13.0));
          float solid = (1.0 - smoothstep(R * 0.62, R * 0.9, dd)) * uHover.w;
          float seam = exp(-pow((dd - R * 0.86) / (R * 0.11), 2.0)) * uHover.w;
          vec3 n = normalize(vNrm);
          float lam2 = clamp(dot(n, L), 0.0, 1.0);
          vec3 sol = solidColor(n, lam2) + cyan * core * 0.12;                                   // faint edges stay visible
          col = mix(col, sol, solid);
          col += vec3(0.35, 0.85, 1.0) * seam * (0.35 + 1.6 * core + 0.8 * halo) + vec3(0.7, 0.95, 1.0) * node * seam;
        }
        gl_FragColor = vec4(col * fog * vT, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
  mesh.frustumCulled = false;
  mesh.material.depthTest = true;
  mesh.renderOrder = -1;

  // invisible depth pre-pass (same deformation) so near hills and trees occlude what's behind them
  const depth = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms, vertexShader: mesh.material.vertexShader,
    fragmentShader: 'varying float vT; void main(){ if (vT < 0.9) discard; gl_FragColor = vec4(0.0); }',
    colorWrite: false, depthWrite: true, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2,
  }));
  depth.frustumCulled = false;
  depth.renderOrder = -2;
  mesh.add(depth);

  // ---- rain: sparse slanted streaks; each drop lands on the terrain and splashes there
  const D = 520;
  const rp = new Float32Array(D * 2 * 3), rs = new Float32Array(D * 2 * 3);
  const sp = new Float32Array(D * 3), ss3 = new Float32Array(D * 3);
  for (let i = 0; i < D; i++) {
    const x = (rnd() - 0.5) * 10, z = -5 + rnd() * 7.6, seed = rnd(), gy = surfaceY(x, z);
    // every drop starts above the top edge of the view (higher the further away it is)
    const H = (-0.08 + (5.4 - z) * 0.42 + 0.15) - gy;
    for (let e = 0; e < 2; e++) { rp.set([x, gy, z], (i * 2 + e) * 3); rs.set([seed, e, H], (i * 2 + e) * 3); }
    sp.set([x, gy, z], i * 3); ss3.set([seed, 0, H], i * 3);
  }
  // drop timing shared by streaks and splashes: height above ground = fall * H (aSeed.z), impact when fall wraps
  const DROP = /* glsl */`
    uniform float uTime, uReveal;
    float speed(float seed, float H){ return 3.84 * (0.2 + 0.1 * seed) / H; }  // world units/s, normalised by drop height
    float fallOf(float seed, float H){ return fract(seed * 7.13 - uTime * speed(seed, H)); }
    float windNow(){ return 0.55 + 0.45 * sin(uTime * 0.42); }
    // hide anything in the lower 20% of the screen
    float screenMask(vec4 clip){ return smoothstep(-0.62, -0.5, clip.y / clip.w); }`;

  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
  rg.setAttribute('aSeed', new THREE.BufferAttribute(rs, 3));
  const rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      attribute vec3 aSeed;
      varying float vA;
      ${DROP}
      void main(){
        float fall = fallOf(aSeed.x, aSeed.z);
        float wind = windNow();
        // position.y is the ground under this drop; the streak slants with the wind
        vec3 p = position + vec3(-fall * aSeed.z * 0.172 * wind, fall * aSeed.z, 0.0);
        p += vec3(0.06 * wind, 0.15, 0.0) * aSeed.y;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        vA = uReveal * smoothstep(0.0, 0.02, fall) * clamp(1.3 - (-mv.z - 2.0) / 8.0, 0.15, 1.0) * mix(0.18, 0.5, aSeed.y) * screenMask(gl_Position);
      }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main(){ gl_FragColor = vec4(vec3(0.55, 0.85, 1.0) * vA, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  rain.frustumCulled = false;

  // splashes: a flattened ring that expands where each drop lands, plus a tiny crown flash
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  sg.setAttribute('aSeed', new THREE.BufferAttribute(ss3, 3));
  const splash = new THREE.Points(sg, new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uPx: { value: 1 }, uScale: { value: 4 } },
    vertexShader: /* glsl */`
      attribute vec3 aSeed;
      uniform float uPx, uScale;
      varying float vAge, vA;
      ${DROP}
      void main(){
        float fall = fallOf(aSeed.x, aSeed.z);
        float age = (1.0 - fall) / speed(aSeed.x, aSeed.z);       // seconds since impact
        vAge = clamp(age / 0.45, 0.0, 1.0);
        vec3 p = position + vec3(0.0, 0.01, 0.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (5.0 + 38.0 * vAge) * uPx * (uScale / 4.5) * (5.0 / -mv.z);
        vA = uReveal * (1.0 - vAge) * step(age, 0.45) * clamp(1.3 - (-mv.z - 2.0) / 8.0, 0.2, 1.0) * screenMask(gl_Position);
      }`,
    fragmentShader: /* glsl */`
      varying float vAge, vA;
      void main(){
        vec2 c = (gl_PointCoord - 0.5) * 2.0;
        c.y *= 2.8;                                          // lie flat on the ground
        float r = length(c);
        float ring = smoothstep(0.2, 0.0, abs(r - 0.82));
        float crown = smoothstep(0.35, 0.0, r) * (1.0 - smoothstep(0.0, 0.25, vAge));
        float a = (ring * 1.5 + crown * 1.2) * vA;
        if (a < 0.003) discard;
        gl_FragColor = vec4(vec3(0.6, 0.9, 1.0) * a, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  splash.frustumCulled = false;

  const life = buildLife(treeTags, uniforms, splash.material.uniforms);
  const flower = buildFlower(uniforms, splash.material.uniforms);
  const water = buildPond(uniforms);

  const group = new THREE.Group();
  group.add(mesh, rain, splash, life.points, flower, water);
  const setPixel = (px, scale) => { splash.material.uniforms.uPx.value = px; splash.material.uniforms.uScale.value = scale; };

  return { mesh, rain, group, setPixel, uniforms, segs, nodes, update: life.update, hoverTargets: [mesh, flower.userData.proxy] };

}

// ------------------------------------------------------------------ living network
// ~6k particles animated on the CPU (cheap at this count):
//   mycelium  - amber filaments crawling over the ground between trees, with mint signal waves
//   sap       - mint particles climbing each trunk and bursting into the canopy
//   fireflies - warm motes drifting and twinkling around each canopy, swaying with the wind
function windJS(tag, h, t) { // mirrors windOffset() in the mesh shader (stem bend only)
  const WT = t * 0.6, [bx, , bz, tw] = tag;
  const g = 0.55 + 0.45 * Math.sin(WT * 0.7 + bx * 0.6) * Math.sin(WT * 0.31 + bz * 0.4 + 1.3);
  const k = h * h * tw * (0.09 * g + 0.025 * Math.sin(WT * 1.6 + bx * 3.0));
  return [k, 0, k * 0.35];
}

function buildLife(trees, uniforms, pxUniforms) {
  const K = 96;
  const paths = []; // { pts: Float32Array(K*3), root: bool, phase }
  const lift = 0.05;
  const makePath = (ax, az, bx, bz, amp, root) => {
    const pts = new Float32Array(K * 3);
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1, px = -dz / L, pz = dx / L;
    const p1 = rnd() * 6.28, p2 = rnd() * 6.28, f1 = 5 + rnd() * 4, f2 = 13 + rnd() * 8;
    for (let k = 0; k < K; k++) {
      const s = k / (K - 1), env = Math.sin(Math.PI * s) * (root ? s : 1);
      const off = env * amp * (0.7 * Math.sin(s * f1 + p1) + 0.3 * Math.sin(s * f2 + p2));
      const x = ax + dx * s + px * off, z = az + dz * s + pz * off;
      pts.set([x, groundY(x, z) + lift, z], k * 3);
    }
    paths.push({ pts, root, phase: rnd() * 6.28 });
  };
  // links between each tree and its two nearest neighbours (3 braided strands each)
  const seen = new Set();
  trees.forEach((a, i) => {
    trees.map((b, j) => [Math.hypot(a[0] - b[0], a[2] - b[2]), j]).filter(([, j]) => j !== i)
      .sort((p, q) => p[0] - q[0]).slice(0, 2).forEach(([d, j]) => {
        const key = Math.min(i, j) + ':' + Math.max(i, j);
        if (seen.has(key)) return; seen.add(key);
        const b = trees[j];
        for (let k = 0; k < 3; k++) makePath(a[0], a[2], b[0], b[2], 0.18 + 0.12 * d * rnd(), false);
      });
  });
  // short roots radiating from every trunk
  for (const t of trees) for (let r = 0; r < 7; r++) {
    const ang = rnd() * 6.28, len = (0.45 + rnd() * 0.6) * t[3];
    makePath(t[0], t[2], t[0] + Math.cos(ang) * len, t[2] + Math.sin(ang) * len, 0.12 * t[3], true);
  }

  const NM = 4200, NS = 110 * trees.length, NF = 150 * trees.length, N = NM + NS + NF;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), alp = new Float32Array(N), siz = new Float32Array(N);
  const P = []; // per-particle params
  for (let i = 0; i < N; i++) {
    if (i < NM) {
      const pi = (rnd() * paths.length) | 0, path = paths[pi];
      P.push({ type: 0, path, s0: rnd(), v: (0.025 + rnd() * 0.05) * (path.root ? 1 : (rnd() < 0.5 ? 1 : -1)), j: [(rnd() - 0.5) * 0.035, rnd() * 0.02, (rnd() - 0.5) * 0.035] });
      col.set([1.0, 0.6 + rnd() * 0.15, 0.25], i * 3); siz[i] = 1.4 + rnd() * 1.4;
    } else if (i < NM + NS) {
      const tree = trees[((i - NM) / 110) | 0];
      const d = new THREE.Vector3().randomDirection();
      P.push({ type: 1, tree, s0: rnd(), v: 0.12 + rnd() * 0.1, d: [d.x, Math.abs(d.y) * 0.8 + 0.2, d.z], a: rnd() * 6.28 });
      col.set([0.45, 1.0, 0.78], i * 3); siz[i] = 1.6 + rnd() * 1.6;
    } else {
      const tree = trees[((i - NM - NS) / 150) | 0];
      const d = new THREE.Vector3().randomDirection();
      P.push({ type: 2, tree, d: [d.x, d.y * 0.7, d.z], r: 0.35 + rnd() * 0.35, w: (0.15 + rnd() * 0.35) * (rnd() < 0.5 ? 1 : -1), ph: rnd() * 6.28 });
      col.set([1.0, 0.85 + rnd() * 0.1, 0.5 + rnd() * 0.2], i * 3); siz[i] = 1.8 + rnd() * 2.6;
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aAlpha', new THREE.BufferAttribute(alp, 1).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aSize', new THREE.BufferAttribute(siz, 1));
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { uReveal: uniforms.uReveal, uPx: pxUniforms.uPx, uScale: pxUniforms.uScale },
    vertexShader: /* glsl */`
      attribute vec3 aCol; attribute float aAlpha; attribute float aSize;
      uniform float uReveal, uPx, uScale;
      varying vec3 vCol; varying float vA;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * 2.2 * uPx * (uScale / 4.5) * (5.0 / -mv.z);
        float fog = clamp(1.3 - (-mv.z - 2.0) / 7.0, 0.12, 1.0);
        vCol = aCol; vA = aAlpha * fog * uReveal;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol; varying float vA;
      void main(){
        vec2 c = (gl_PointCoord - 0.5) * 2.0;
        float r2 = dot(c, c);
        if (r2 > 1.0) discard;
        gl_FragColor = vec4(vCol * exp(-r2 * 3.0) * vA * 1.6, 1.0);
      }`,
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  }));
  points.frustumCulled = false;

  const mint = [0.5, 1.0, 0.82];
  const update = (t) => {
    const crowns = trees.map((tr) => { const w = windJS(tr, 0.78, t); return [tr[0] + w[0], tr[1] + 0.78 * tr[3], tr[2] + w[2]]; });
    for (let i = 0; i < N; i++) {
      const p = P[i], o = i * 3;
      if (p.type === 0) {
        const s = ((p.s0 + t * p.v) % 1 + 1) % 1;
        const f = s * (K - 1), k = Math.min(f | 0, K - 2), u = f - k, q = p.path.pts;
        pos[o] = q[k * 3] + (q[k * 3 + 3] - q[k * 3]) * u + p.j[0];
        pos[o + 1] = q[k * 3 + 1] + (q[k * 3 + 4] - q[k * 3 + 1]) * u + p.j[1];
        pos[o + 2] = q[k * 3 + 2] + (q[k * 3 + 5] - q[k * 3 + 2]) * u + p.j[2];
        // a bright mint signal wave runs along each filament
        const wave = Math.pow(0.5 + 0.5 * Math.sin(s * 18 - t * 2.2 + p.path.phase), 10);
        const fade = p.path.root ? (1 - s) : Math.min(1, Math.sin(Math.PI * s) * 3);
        alp[i] = (0.22 + 0.9 * wave) * fade;
        col[o] = 1.0 + (mint[0] - 1.0) * wave; col[o + 1] = 0.68 + (mint[1] - 0.68) * wave; col[o + 2] = 0.28 + (mint[2] - 0.28) * wave;
      } else if (p.type === 1) {
        const s = (p.s0 + t * p.v) % 1, tr = p.tree, h = tr[3];
        if (s < 0.55) { // climb the trunk in a loose spiral
          const y = (s / 0.55) * 0.62, w = windJS(tr, y, t), a = p.a + s * 9;
          pos[o] = tr[0] + Math.cos(a) * 0.035 * h + w[0]; pos[o + 1] = tr[1] + y * h; pos[o + 2] = tr[2] + Math.sin(a) * 0.035 * h + w[2];
          alp[i] = 0.35 + 0.4 * (s / 0.55);
        } else {          // burst out into the canopy
          const e = (s - 0.55) / 0.45, c = crowns[trees.indexOf(tr)], r = e * 0.45 * h;
          pos[o] = c[0] + p.d[0] * r; pos[o + 1] = c[1] - 0.16 * h + p.d[1] * r; pos[o + 2] = c[2] + p.d[2] * r;
          alp[i] = 0.9 * (1 - e);
        }
      } else {
        const c = crowns[trees.indexOf(p.tree)], h = p.tree[3], a = t * p.w + p.ph;
        const ca = Math.cos(a), sa = Math.sin(a);
        const dx = p.d[0] * ca - p.d[2] * sa, dz = p.d[0] * sa + p.d[2] * ca;
        const r = p.r * h * (1 + 0.15 * Math.sin(t * 0.8 + p.ph));
        pos[o] = c[0] + dx * r; pos[o + 1] = c[1] + p.d[1] * r + 0.05 * Math.sin(t * 1.3 + p.ph * 3); pos[o + 2] = c[2] + dz * r;
        alp[i] = 0.15 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * 2.4 + p.ph * 7), 6);
      }
    }
    g.attributes.position.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    g.attributes.aCol.needsUpdate = true;
  };
  update(0);
  return { points, update };
}

// ------------------------------------------------------------------ blossoming flower
// A wireframe flower on the valley floor that loops: bud -> bloom -> pollen -> close.
// Petals are procedural arcs evaluated in the vertex shader, so the opening is smooth.
const FLOWER = { x: 0.6, z: 1.75, h: 0.5, tilt: 0.5, period: 18 };
const stemAt = (h, gy) => [FLOWER.x + 0.035 * Math.sin(h * 2.6), gy + h * FLOWER.h, FLOWER.z + 0.06 * h * h];
const arcJS = (s, th, k) => [(Math.cos(th) - Math.cos(th + k * s)) / k, (Math.sin(th + k * s) - Math.sin(th)) / k];

const FLOWER_GLSL = /* glsl */`
  uniform float uTime, uReveal, uTilt;
  uniform vec3 uTop;
  vec3 fsway(float h, float t){
    float WT = t * 0.6;
    float g = 0.55 + 0.45 * sin(WT * 0.7 + 0.4) * sin(WT * 0.31 + 2.3);
    float k = h * h * (0.07 * g + 0.03 * sin(WT * 1.9 + 1.1));
    return vec3(k, 0.0, k * 0.35);
  }
  float bloomAt(float t){
    float ph = fract(t / ${FLOWER.period.toFixed(1)});
    return smoothstep(0.03, 0.35, ph) * (1.0 - smoothstep(0.8, 0.97, ph));
  }
  vec3 headPos(float t){ return uTop + fsway(1.0, t); }
  // the flower enters late: it grows out of the already-formed terrain
  float flowerReveal(){ return smoothstep(0.45, 1.0, uReveal); }
  // a vortex around the stem axis that fragments spiral in from / out to
  vec3 vortex(vec3 p, float seed, float k){
    vec3 base = vec3(uTop.x, uTop.y - ${FLOWER.h.toFixed(2)}, uTop.z);
    vec3 d = p - base;
    float a = k * (2.5 + seed * 3.0), c = cos(a), s = sin(a);
    float r = length(d.xz) + k * (0.35 + 0.5 * seed);
    vec2 dir = normalize(d.xz + 1e-4);
    dir = vec2(dir.x * c - dir.y * s, dir.x * s + dir.y * c);
    return base + vec3(dir.x * r, d.y * (1.0 - 0.85 * k) + k * seed * 0.25, dir.y * r);
  }
  vec3 tiltHead(vec3 p){ float c = cos(uTilt), s = sin(uTilt); return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c); }
`;

function buildFlower(uniforms, pxUniforms) {
  const gy = groundY(FLOWER.x, FLOWER.z);
  const pos = [], bary = [], aP = [], aQ = [], kind = [], cPos = [], cP = [], tRnd = [];
  const B = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  // each triangle also stores its centroid (in the same inputs the shader shapes it from) so it can dissolve like the terrain
  const tri = (a, b, c, k, pa, pb, pc, q = [0, 0, 0, 0]) => {
    const cp = [0, 1, 2].map((i) => (a[i] + b[i] + c[i]) / 3), cq = [0, 1, 2, 3].map((i) => (pa[i] + pb[i] + pc[i]) / 3), r = rnd();
    [a, b, c].forEach((v, i) => { pos.push(...v); bary.push(...B[i]); kind.push(k); aQ.push(...q); cPos.push(...cp); cP.push(...cq); tRnd.push(r); });
    aP.push(...pa, ...pb, ...pc);
  };
  // stem: tapered 5-sided tube; aP.x = height fraction (drives the sway)
  const SIDES = 5, RINGS = 10;
  const ring = (j) => {
    const h = j / RINGS, c = stemAt(h, gy), r = 0.013 * (1 - 0.45 * h);
    return Array.from({ length: SIDES }, (_, i) => { const a = (i / SIDES) * 6.283; return [c[0] + Math.cos(a) * r, c[1], c[2] + Math.sin(a) * r]; });
  };
  for (let j = 0; j < RINGS; j++) {
    const r0 = ring(j), r1 = ring(j + 1), h0 = [j / RINGS, 0, 0, 0], h1 = [(j + 1) / RINGS, 0, 0, 0];
    for (let i = 0; i < SIDES; i++) {
      const n = (i + 1) % SIDES;
      tri(r0[i], r0[n], r1[i], 0, h0, h0, h1);
      tri(r0[n], r1[n], r1[i], 0, h0, h1, h1);
    }
  }
  // two leaves: curved blades leaving the stem
  for (const [h0, phi, L] of [[0.28, 0.4, 0.2], [0.5, 3.6, 0.16]]) {
    const c = stemAt(h0, gy), d = [Math.cos(phi), Math.sin(phi)], t = [-d[1], d[0]];
    const U = 6, V = 2;
    const at = (u, v) => {
      const [r, y] = arcJS(u * L, 0.9, 3.2), w = 0.05 * Math.sin(Math.PI * Math.pow(u, 0.7)) * v;
      return [[c[0] + d[0] * r + t[0] * w, c[1] + y + Math.abs(v) * 0.012, c[2] + d[1] * r + t[1] * w], [h0, u, 0, 0]];
    };
    for (let iu = 0; iu < U; iu++) for (let iv = 0; iv < V; iv++) {
      const u0 = iu / U, u1 = (iu + 1) / U, v0 = -1 + 2 * iv / V, v1 = -1 + 2 * (iv + 1) / V;
      const A = at(u0, v0), Bq = at(u1, v0), C = at(u1, v1), D = at(u0, v1);
      tri(A[0], Bq[0], C[0], 1, A[1], Bq[1], C[1]);
      tri(A[0], C[0], D[0], 1, A[1], C[1], D[1]);
    }
  }
  // petals: three whorls; geometry is (u, v) only, the shape comes from the shader
  const LAYERS = [ // count, length, width, open pitch, open curl, delay
    [5, 0.27, 0.12, 1.25, 2.4, 0.0], [7, 0.21, 0.095, 0.95, 2.0, 0.14], [6, 0.14, 0.07, 0.55, 1.6, 0.28],
  ];
  LAYERS.forEach(([n, L, W, op, kc, dl], li) => {
    for (let pi = 0; pi < n; pi++) {
      const phi = (pi / n) * 6.283 + li * 0.45 + (rnd() - 0.5) * 0.15;
      const q = [L * (0.92 + rnd() * 0.16), W, op + (rnd() - 0.5) * 0.12, Math.round(kc * 10) + dl]; // curl (x10) in the integer part, delay in the fraction
      const U = 7, V = 4;
      for (let iu = 0; iu < U; iu++) for (let iv = 0; iv < V; iv++) {
        const u0 = iu / U, u1 = (iu + 1) / U, v0 = -1 + 2 * iv / V, v1 = -1 + 2 * (iv + 1) / V;
        const P = (u, v) => [u, v, phi, li];
        tri([0, 0, 0], [0, 0, 0], [0, 0, 0], 2, P(u0, v0), P(u1, v0), P(u1, v1), q);
        tri([0, 0, 0], [0, 0, 0], [0, 0, 0], 2, P(u0, v0), P(u1, v1), P(u0, v1), q);
      }
    }
  });
  // pistil: a little faceted dome in head space
  const ico = new THREE.IcosahedronGeometry(0.032, 1).attributes.position.array;
  for (let i = 0; i < ico.length; i += 9) {
    const v = [0, 3, 6].map((o) => [ico[i + o], Math.max(ico[i + o + 1], -0.005) * 0.8 + 0.012, ico[i + o + 2]]);
    tri(v[0], v[1], v[2], 3, [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aBary', new THREE.Float32BufferAttribute(bary, 3));
  g.setAttribute('aP', new THREE.Float32BufferAttribute(aP, 4));
  g.setAttribute('aQ', new THREE.Float32BufferAttribute(aQ, 4));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  g.setAttribute('aCPos', new THREE.Float32BufferAttribute(cPos, 3));
  g.setAttribute('aCP', new THREE.Float32BufferAttribute(cP, 4));
  g.setAttribute('aRnd', new THREE.Float32BufferAttribute(tRnd, 1));

  const top = stemAt(1, gy);
  const fu = { uTime: uniforms.uTime, uReveal: uniforms.uReveal, uHover: uniforms.uHover, uTilt: { value: FLOWER.tilt }, uTop: { value: new THREE.Vector3(...top) } };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: fu,
    vertexShader: /* glsl */`
      ${FLOWER_GLSL}
      attribute vec3 aBary; attribute vec4 aP; attribute vec4 aQ; attribute float aKind;
      attribute vec3 aCPos; attribute vec4 aCP; attribute float aRnd;
      varying vec3 vBary, vPos; varying vec2 vUV; varying float vKind, vB, vA, vT;
      // world position of a point on the flower from its shape inputs
      vec3 place(vec3 pos, vec4 P, float bloom){
        vec3 p = pos;
        if (aKind < 0.5) {                       // stem
          p += fsway(P.x, uTime);
        } else if (aKind < 1.5) {                // leaf: stem sway + its own flutter
          p += fsway(P.x, uTime) + vec3(0.0, 0.012 * P.y * sin(uTime * 3.1 + P.x * 9.0), 0.0);
        } else if (aKind < 2.5) {                // petal
          float u = P.x, v = P.y, phi = P.z + uTime * 0.04;
          float L = aQ.x, W = aQ.y, kc = floor(aQ.w) / 10.0, dl = fract(aQ.w);
          float b = clamp((bloom - dl) / (1.0 - dl), 0.0, 1.0);
          b = b * b * (3.0 - 2.0 * b) * (1.0 + 0.03 * sin(uTime * 1.3 + phi));
          float th = mix(0.1 + P.w * 0.04, aQ.z, b);   // closed bud is upright, open whorls fan out
          float k = mix(-1.3, kc, b); k = abs(k) < 1e-3 ? 1e-3 : k;
          float s = u * L, a1 = th + k * s;
          float r = (cos(th) - cos(a1)) / k, y = (sin(a1) - sin(th)) / k;
          float w = W * sin(3.14159 * pow(u, 0.75)) * mix(0.7, 1.0, b);
          float cup = w * v * v * mix(0.25, 0.55, b);
          r += -cos(a1) * cup + 0.012; y += sin(a1) * cup;
          y += 0.01 * u * sin(uTime * 4.0 + phi * 3.0) * b;          // petal flutter
          vec3 d = vec3(cos(phi), 0.0, sin(phi)), tg = vec3(-sin(phi), 0.0, cos(phi));
          p = headPos(uTime) + tiltHead(d * r + vec3(0.0, y, 0.0) + tg * (v * w));
        } else {                                 // pistil
          p = headPos(uTime) + tiltHead(pos * mix(0.7, 1.0, bloom));
        }
        return p;
      }
      void main(){
        float bloom = bloomAt(uTime);
        vec3 p = place(position, aP, bloom);
        vec3 c = place(aCPos, aCP, bloom);
        // entrance: stem and leaves first (bottom up), then petals; each triangle grows out of its
        // centroid while spiralling in from a vortex around the stem
        float R = flowerReveal();
        float order = aKind < 0.5 ? aP.x * 0.3 : aKind < 1.5 ? 0.3 + aP.y * 0.1 : 0.4 + aRnd * 0.2;
        float t = clamp((R - order * 0.6 - aRnd * 0.15) / 0.3, 0.0, 1.0);
        t = t * t * (3.0 - 2.0 * t);
        vec3 cv = vortex(c, aRnd, 1.0 - t);
        p = cv + (p - c) * t;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        vBary = aBary; vKind = aKind; vB = bloom; vT = t; vPos = p;
        vUV = aKind < 1.5 ? vec2(aP.y, 0.0) : aP.xy;
        vA = t * clamp(1.3 - (-mv.z - 2.0) / 7.0, 0.2, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime;
      ${HOVER_LENS}
      varying vec3 vBary, vPos; varying vec2 vUV; varying float vKind, vB, vA, vT;
      void main(){
        if (vT < 0.01) discard;
        vec2 lens = hoverLens(vPos, uTime);
        float e = min(min(vBary.x, vBary.y), vBary.z), fw = fwidth(e);
        float core = 1.0 - smoothstep(0.0, fw * 1.3, e);
        float halo = 1.0 - smoothstep(0.0, fw * 5.0, e);
        vec3 col; float fill;
        if (vKind < 1.5) {
          col = vec3(0.35, 1.0, 0.65); fill = 0.05;
        } else if (vKind < 2.5) {
          col = mix(vec3(1.0, 0.16, 0.55), vec3(1.0, 0.8, 0.93), smoothstep(0.1, 1.0, vUV.x));
          fill = (0.07 + 0.1 * vUV.x) * mix(0.5, 1.0, vB) + 0.12 * smoothstep(0.1, 0.0, abs(vUV.y)) * vUV.x;
          col *= mix(0.55, 1.0, vB);
        } else {
          col = vec3(1.0, 0.8, 0.35); fill = 0.25 * (0.4 + vB);
        }
        float a = (core * 0.85 + halo * 0.22 + fill) * vA * (1.0 - 0.85 * lens.x);   // the solid pass takes over inside the lens
        vec3 seam = vec3(0.35, 0.85, 1.0) * lens.y * (core * 1.4 + halo * 0.4) * vA;
        if (a + seam.g < 0.003) discard;
        gl_FragColor = vec4(col * a + seam, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 0.6;

  // solid, rasterised flower inside the hover lens (drawn first, writes depth)
  const solid = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: fu,
    vertexShader: mesh.material.vertexShader,
    fragmentShader: /* glsl */`
      uniform float uTime;
      ${HOVER_LENS}
      varying vec3 vBary, vPos; varying vec2 vUV; varying float vKind, vB, vA, vT;
      void main(){
        if (vT < 0.01) discard;
        vec2 lens = hoverLens(vPos, uTime);
        if (lens.x < 0.02) discard;
        vec3 n = normalize(cross(dFdx(vPos), dFdy(vPos)));           // flat facet normal
        float lam = abs(dot(n, normalize(vec3(0.45, 0.75, -0.5))));  // two-sided petals
        vec3 base;
        if (vKind < 0.5)      base = vec3(0.22, 0.48, 0.2);
        else if (vKind < 1.5) base = vec3(0.26, 0.6, 0.24);
        else if (vKind < 2.5) base = mix(vec3(0.85, 0.12, 0.42), vec3(1.0, 0.74, 0.88), smoothstep(0.05, 1.0, vUV.x)) * mix(0.75, 1.0, vB);
        else                  base = vec3(1.0, 0.78, 0.25);
        vec3 col = base * (0.3 + 0.95 * lam);
        if (vKind > 1.5 && vKind < 2.5) col += vec3(1.0, 0.35, 0.6) * 0.14 * vUV.x;   // light through thin petal tips
        gl_FragColor = vec4(col, lens.x * vA);
      }`,
    transparent: true, depthWrite: true, side: THREE.DoubleSide,
  }));
  solid.frustumCulled = false;
  solid.renderOrder = 0.5;

  // invisible proxy so hovering the flower itself centres the lens on it
  const proxy = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
  proxy.position.set(top[0], top[1] + 0.02, top[2]);

  // pollen drifting off the open flower, plus glowing stamens round the pistil
  const NP = 420, seed = new Float32Array(NP * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = rnd();
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NP * 3), 3));
  pg.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const pollen = new THREE.Points(pg, new THREE.ShaderMaterial({
    uniforms: { ...fu, uPx: pxUniforms.uPx, uScale: pxUniforms.uScale },
    vertexShader: /* glsl */`
      ${FLOWER_GLSL}
      uniform float uPx, uScale;
      attribute vec4 aSeed;
      varying vec3 vCol; varying float vA;
      void main(){
        vec3 p; float a, sz;
        if (aSeed.w < 0.18) {                    // stamen tips
          float th = aSeed.x * 6.283, el = 0.35 + 0.6 * aSeed.y;
          vec3 d = vec3(cos(th) * cos(el), sin(el), sin(th) * cos(el));
          float b = bloomAt(uTime);
          p = headPos(uTime) + tiltHead(d * (0.03 + 0.04 * b) + vec3(0.0, 0.015, 0.0));
          a = b * (0.55 + 0.45 * sin(uTime * 3.0 + aSeed.z * 20.0));
          sz = 2.4 + aSeed.z * 1.4; vCol = vec3(1.0, 0.85, 0.4);
        } else {                                 // pollen: born at the head, rises and drifts downwind
          float P = 5.0, age = fract(uTime / P + aSeed.x) * P, t0 = uTime - age;
          float ang = aSeed.y * 6.283 + age * (0.8 + aSeed.z), rr = 0.02 + age * 0.05 * (0.4 + aSeed.z);
          p = headPos(t0) + tiltHead(vec3(0.0, 0.03, 0.0))
            + vec3(cos(ang) * rr, age * 0.09 * (0.5 + aSeed.y), sin(ang) * rr)
            + vec3(age * age * 0.012, 0.0, age * 0.01) * (0.55 + 0.45 * sin(uTime * 0.42));
          a = bloomAt(t0) * smoothstep(0.0, 0.4, age) * (1.0 - age / P) * (0.5 + 0.5 * sin(uTime * 4.0 + aSeed.z * 30.0));
          sz = 1.2 + aSeed.z * 2.0;
          vCol = mix(vec3(1.0, 0.82, 0.45), vec3(1.0, 0.45, 0.75), aSeed.y);
        }
        // pollen gathers first, swirling in from the vortex, and leaves last
        float t = clamp((flowerReveal() - aSeed.y * 0.3) / 0.5, 0.0, 1.0);
        t = t * t * (3.0 - 2.0 * t);
        p = vortex(p, aSeed.z, 1.0 - t);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = sz * 2.2 * uPx * (uScale / 4.5) * (5.0 / -mv.z);
        vA = (a + 2.4 * t * (1.0 - t)) * t;   // glows while it streams in / out
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol; varying float vA;
      void main(){
        vec2 c = (gl_PointCoord - 0.5) * 2.0; float r2 = dot(c, c);
        if (r2 > 1.0) discard;
        gl_FragColor = vec4(vCol * exp(-r2 * 3.0) * vA * 1.5, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  pollen.frustumCulled = false;

  const grp = new THREE.Group();
  grp.add(solid, mesh, pollen, proxy);
  grp.userData.proxy = proxy;
  return grp;
}

// ------------------------------------------------------------------ pond water
// Procedural water, shown only inside the hover lens: wind swell + rain ripple rings for the
// normal, Fresnel reflection of the night sky and moon, deep/shallow tint and a foam line.
const HOVER_LENS = /* glsl */`
  uniform vec4 uHover;
  // same lens as the terrain: solid inside, glowing seam at the rim
  vec2 hoverLens(vec3 p, float t){
    float R = 0.85 * (0.35 + 0.65 * uHover.w);
    float dd = length(p - uHover.xyz) + 0.035 * (sin(p.x * 9.0 + t * 1.3) + sin(p.z * 11.0 - t * 0.9) + sin(p.y * 13.0));
    return vec2((1.0 - smoothstep(R * 0.62, R * 0.9, dd)) * uHover.w, exp(-pow((dd - R * 0.86) / (R * 0.11), 2.0)) * uHover.w);
  }`;

function buildPond(uniforms) {
  // one plane over the whole lobe chain; the shader clips it to the shoreline
  const x0 = Math.min(...POND_LOBES.map((l) => l[0] - l[2] * 1.3)), x1 = Math.max(...POND_LOBES.map((l) => l[0] + l[2] * 1.3));
  const z0 = Math.min(...POND_LOBES.map((l) => l[1] - l[3] * 1.3)), z1 = Math.max(...POND_LOBES.map((l) => l[1] + l[3] * 1.3));
  const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, POND_Y, (z0 + z1) / 2);
  const f = (v) => v.toFixed(4);
  const water = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: { uTime: uniforms.uTime, uReveal: uniforms.uReveal, uHover: uniforms.uHover },
    vertexShader: /* glsl */`
      varying vec3 vLocal, vWorld;
      void main(){
        vLocal = position;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uReveal;
      ${HOVER_LENS}
      varying vec3 vLocal, vWorld;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
      float lobe(vec2 p, vec4 L, float i){
        vec2 d = (p - L.xy) / L.zw; float a = atan(d.y, d.x);
        return length(d) * (1.0 + 0.08 * sin(3.0 * a + i) + 0.05 * sin(5.0 * a + 1.0 + i * 2.0));
      }
      float pondDist(vec2 p){
        float d = 1e9;
        ${POND_LOBES.map((L, i) => `d = smin(d, lobe(p, vec4(${L.map(f).join(', ')}), ${f(i)}), 0.5);`).join('\n        ')}
        return d;
      }
      // gradient of the wind swell (sum of directional waves)
      vec2 swell(vec2 p, float t){
        vec2 g = vec2(0.0);
        g += vec2(0.8, 0.6)   * 14.0 * 0.0016 * cos(dot(p, vec2(0.8, 0.6)) * 14.0 + t * 1.7);
        g += vec2(0.3, -0.95) * 23.0 * 0.0009 * cos(dot(p, vec2(0.3, -0.95)) * 23.0 + t * 2.3);
        g += vec2(-0.7, 0.7)  * 37.0 * 0.0005 * cos(dot(p, vec2(-0.7, 0.7)) * 37.0 + t * 3.1);
        g += vec2(0.95, 0.3)  * 61.0 * 0.0002 * cos(dot(p, vec2(0.95, 0.3)) * 61.0 + t * 4.3);
        return g;
      }
      // gradient of raindrop rings: one drop per active cell, re-seeded every cycle
      vec2 ripples(vec2 p, float t){
        vec2 g = vec2(0.0);
        float cell = 0.2;
        vec2 c = floor(p / cell);
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 id = c + vec2(float(i), float(j));
          float h = hash(id);
          float period = 1.1 + 1.3 * h;
          float tt = t + h * 17.0;
          float cyc = floor(tt / period), age = tt - cyc * period;
          if (hash(id + cyc * 0.37) > 0.55) continue;           // not every cell gets a drop each cycle
          vec2 ctr = (id + vec2(hash(id + cyc * 1.7), hash(id + cyc * 3.1 + 5.0))) * cell;
          vec2 d = p - ctr; float r = length(d) + 1e-4;
          float x = r - age * 0.2;
          float env = exp(-x * x * 1400.0) * exp(-age * 2.6) * (1.0 - exp(-age * 30.0));
          g += (d / r) * cos(x * 110.0) * env * 0.16;
        }
        return g;
      }
      void main(){
        vec2 lens = hoverLens(vLocal, uTime);
        if (lens.x + lens.y < 0.003) discard;
        float e = pondDist(vLocal.xz);
        if (e > 1.15) discard;
        vec2 grad = swell(vLocal.xz, uTime) + ripples(vLocal.xz, uTime);
        vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));
        vec3 V = normalize(cameraPosition - vWorld);
        float ndv = max(dot(N, V), 0.0);
        float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
        vec3 R = reflect(-V, N);
        // night sky + the cyan glow of the wireframe hills along the horizon
        vec3 sky = mix(vec3(0.035, 0.07, 0.12), vec3(0.008, 0.016, 0.035), clamp(R.y * 1.6, 0.0, 1.0));
        sky += vec3(0.2, 0.6, 1.0) * 0.22 * pow(1.0 - clamp(R.y, 0.0, 1.0), 8.0);
        vec3 Ld = normalize(vec3(0.45, 0.75, -0.5));
        float moon = pow(max(dot(R, Ld), 0.0), 700.0) * 4.0 + pow(max(dot(R, Ld), 0.0), 45.0) * 0.18;
        // body colour: shallow teal at the banks, dark in the middle, with a faint caustic shimmer
        float depth = smoothstep(1.0, 0.45, e);
        vec3 body = mix(vec3(0.06, 0.24, 0.24), vec3(0.006, 0.035, 0.055), depth);
        body *= 1.0 + 0.25 * (1.0 - depth) * sin(vLocal.x * 40.0 + grad.x * 300.0) * sin(vLocal.z * 37.0 - uTime + grad.y * 300.0);
        vec3 col = mix(body, sky, fres) + vec3(0.85, 0.92, 1.0) * moon;
        // foam / wet line at the shore
        float shore = smoothstep(0.86, 0.98, e) * (1.0 - smoothstep(0.98, 1.06, e));
        col += vec3(0.7, 0.85, 0.9) * shore * (0.12 + 0.1 * sin(e * 60.0 - uTime * 2.0));
        col += vec3(0.35, 0.85, 1.0) * lens.y * 0.6;                // seam glow continues across the water
        float alpha = max(mix(0.78, 0.97, fres) * lens.x, lens.y * 0.5);
        gl_FragColor = vec4(col, alpha * uReveal);
      }`,
    transparent: true, depthWrite: false,
  }));
  water.renderOrder = 1;
  water.frustumCulled = false;
  return water;
}
