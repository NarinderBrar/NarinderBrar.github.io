// BIM stage asset: the baked studio apartment (site/tools/make_apartment.py output).
// Model: "Studio apartment (vray baked textures included)" by zamorev4d, CC BY 4.0.
//
// Meshes are drawn with their baked V-Ray textures (unlit) below a section plane `uCut` (metres);
// a glowing outline marks where the plane slices the geometry.
import * as THREE from 'three';

const BASE = new URL('../../models/apartment/', import.meta.url);
const toSRGB = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

export async function loadApartment(shared, anisotropy = 8) {
  const [meta, bin, pts] = await Promise.all([
    fetch(new URL('mesh.json', BASE)).then((r) => r.json()),
    fetch(new URL('mesh.bin', BASE)).then((r) => r.arrayBuffer()),
    fetch(new URL('points.bin', BASE)).then((r) => r.arrayBuffer()),
  ]);
  const lo = meta.min, hi = meta.max;

  // decode group: int16-normalised positions [-1,1] -> metres
  const decode = new THREE.Group();
  decode.position.set((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
  decode.scale.set((hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2);

  const loader = new THREE.TextureLoader();
  const texCache = {};
  const tex = (name) => {
    if (texCache[name]) return texCache[name];
    const t = loader.load(new URL('tex/' + name, BASE).href);
    t.flipY = false;                 // glTF UV convention
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;       // floors and walls are seen at grazing angles during the walk
    return (texCache[name] = t);
  };

  const vertexShader = /* glsl */`
    uniform vec2 uYRange;
    varying vec2 vUv; varying float vY;
    void main(){
      vUv = uv;
      vY = uYRange.x + (position.y * 0.5 + 0.5) * (uYRange.y - uYRange.x);   // height in metres
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`;
  const fragmentShader = /* glsl */`
    uniform sampler2D map; uniform float hasMap, uOpacity, uCut, uVis;
    uniform vec3 uColor;
    varying vec2 vUv; varying float vY;
    void main(){
      if (vY > uCut || uVis < 0.001) discard;
      vec3 col = hasMap > 0.5 ? texture2D(map, vUv).rgb : uColor;
      float edge = 1.0 - smoothstep(0.0, 0.05, uCut - vY);              // section outline at the cut
      col = mix(col, vec3(0.35, 0.95, 1.0) * 1.6, edge * 0.85);
      gl_FragColor = vec4(col, uOpacity);
    }`;

  for (const c of meta.chunks) {
    let o = c.offset;
    const pos = new Int16Array(bin, o, c.verts * 3); o += c.verts * 6; o += (4 - (o % 4)) % 4;
    const uv = new Float32Array(bin, o, c.verts * 2); o += c.verts * 8;
    const idx = c.i32 ? new Uint32Array(bin, o, c.index) : new Uint16Array(bin, o, c.index);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3, true));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: c.tex ? tex(c.tex) : null }, hasMap: { value: c.tex ? 1 : 0 },
        uColor: { value: new THREE.Color(...c.color.map(toSRGB)) }, uOpacity: { value: c.blend ? Math.min(c.opacity, 0.35) : 1 },
        uYRange: { value: new THREE.Vector2(lo[1], hi[1]) },
        uCut: shared.uCut, uVis: shared.uVis,
      },
      vertexShader, fragmentShader,
      side: THREE.DoubleSide, transparent: c.blend, depthWrite: !c.blend,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = c.blend ? 1 : -1;
    decode.add(mesh);
  }

  // particle targets: surface samples coloured from the baked textures
  const dv = new DataView(pts), n = dv.getUint32(0, true);
  const q = new Int16Array(pts, 4, n * 3), rgb = new Uint8Array(pts, 4 + n * 6, n * 3);
  const P = new Float32Array(n * 3), C = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) {
    const a = i % 3;
    P[i] = lo[a] + ((q[i] + 32768) / 65535) * (hi[a] - lo[a]);
    C[i] = rgb[i] / 255;
  }
  return { decode, points: P, colors: C, count: n, height: hi[1] - lo[1] };
}
