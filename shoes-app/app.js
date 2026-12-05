import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SHOES } from './shoes.js';

const $ = (s) => document.querySelector(s);
const MAX_ZONES = 4;
const SHOE_SIZE = 1.9; // longest dimension after normalising, in world units

// ---------------------------------------------------------------- renderer / scene
const canvas = $('#stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.85;

const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
camera.position.set(3.4, 1.7, 3.8);

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.45, 0);
controls.enableDamping = true;
controls.enablePan = false;
controls.minDistance = 2.4;
controls.maxDistance = 8;
controls.maxPolarAngle = Math.PI * 0.49;
controls.autoRotate = true;
controls.autoRotateSpeed = 1.4;
let idleTimer;
controls.addEventListener('start', () => { controls.autoRotate = false; clearTimeout(idleTimer); });
controls.addEventListener('end', () => { idleTimer = setTimeout(() => (controls.autoRotate = true), 4000); });

const key = new THREE.DirectionalLight(0xffffff, 2.0);
key.position.set(2.5, 5, 2);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 0.5, far: 12 });
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.02;
scene.add(key);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShadowMaterial({ opacity: 0.2 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// ---------------------------------------------------------------- loading + zone shader
const gltfLoader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();
const cache = new Map(); // id -> Promise<entry>

function loadTexture(url) {
  return new Promise((resolve, reject) => texLoader.load(url, (t) => {
    t.flipY = false; // glTF UV convention
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    resolve(t);
  }, undefined, reject));
}

// Recolours each zone by replacing the texture's hue with the zone colour while keeping its
// luminance variation (shading, stitching, wear). zoneRef = average luminance of the zone,
// so a pixel of average brightness becomes exactly the chosen colour.
function patchMaterial(mat, uniforms) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D zoneMaskA;
        uniform sampler2D zoneMaskB;
        uniform vec3 zoneColor[${MAX_ZONES}];
        uniform vec4 zoneAmt;
        uniform vec4 zoneRef;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec4 zm = vec4(texture2D(zoneMaskA, vMapUv).rgb, texture2D(zoneMaskB, vMapUv).r) * zoneAmt;
          float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          for (int i = 0; i < ${MAX_ZONES}; i++) {
            vec3 tinted = zoneColor[i] * pow(clamp(l / max(zoneRef[i], 0.02), 0.0, 3.0), 0.7);
            diffuseColor.rgb = mix(diffuseColor.rgb, min(tinted, vec3(1.0)), zm[i]);
          }
        }`);
  };
  mat.customProgramCacheKey = () => 'shoe-zones';
  mat.needsUpdate = true;
}

function linearToHex(rgb) {
  return '#' + new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.LinearSRGBColorSpace).getHexString();
}

// Split the shoe's single mesh into one Mesh per part. The parts share the original vertex
// buffers and draw their own index range (parts.json ranges are contiguous), and are
// re-parented straight under the pivot so their explode offsets are in shoe space.
function buildParts(root, partList, height) {
  let src = null;
  root.traverse((o) => { if (o.isMesh) src = o; });
  if (!src) return null;
  const world = src.matrixWorld; // root is top-level, so this is relative to the pivot
  const shoeCenter = new THREE.Vector3(0, height * 0.45, 0);
  const radius = SHOE_SIZE / 2;
  const biggest = Math.max(...partList.map((p) => p.count));
  const group = new THREE.Group();
  const meshes = partList.map((p) => {
    const geo = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(src.geometry.attributes)) geo.setAttribute(name, attr);
    geo.setIndex(src.geometry.index);
    geo.setDrawRange(p.start, p.count);
    geo.boundingBox = src.geometry.boundingBox;
    geo.boundingSphere = src.geometry.boundingSphere;

    const mesh = new THREE.Mesh(geo, src.material);
    mesh.castShadow = mesh.receiveShadow = true;
    world.decompose(mesh.position, mesh.quaternion, mesh.scale);

    // push each part away from the shoe's centre; farther parts travel farther.
    // The body (largest part) stays put.
    const center = new THREE.Vector3(...p.center).applyMatrix4(world);
    const dir = center.clone().sub(shoeCenter);
    const dist = dir.length();
    const offset = p.count === biggest ? new THREE.Vector3()
      : dir.normalize().multiplyScalar(0.24 + 0.6 * (dist / radius));
    mesh.userData = { base: mesh.position.clone(), offset, delay: 0 };
    group.add(mesh);
    return mesh;
  });
  // stagger: parts nearest the centre leave first
  const sorted = [...meshes].sort((a, b) => a.userData.offset.length() - b.userData.offset.length());
  sorted.forEach((m, i) => (m.userData.delay = (i / Math.max(sorted.length - 1, 1)) * 0.35));
  return { group, meshes };
}

function loadShoe(shoe) {
  if (cache.has(shoe.id)) return cache.get(shoe.id);
  const base = `models/${shoe.id}/`;
  const p = Promise.all([
    gltfLoader.loadAsync(base + 'scene.gltf'),
    loadTexture(base + 'zones.png'),
    loadTexture(base + 'zones4.png'),
    fetch(base + 'zones.json').then((r) => r.json()),
    // optional: only explodable shoes have parts.json (see tools/split_parts.py)
    shoe.explode ? fetch(base + 'parts.json').then((r) => (r.ok ? r.json() : null)).catch(() => null) : null,
  ]).then(([gltf, maskA, maskB, zoneInfo, partInfo]) => {
    const refs = zoneInfo.zones.map((z) => z.refLum);
    const uniforms = {
      zoneMaskA: { value: maskA },
      zoneMaskB: { value: maskB },
      zoneColor: { value: Array.from({ length: MAX_ZONES }, () => new THREE.Color()) },
      zoneAmt: { value: new THREE.Vector4() },
      zoneRef: { value: new THREE.Vector4(...[0, 1, 2, 3].map((i) => refs[i] ?? 0.5)) },
    };

    const root = gltf.scene;
    const patched = new Set();
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      if (!patched.has(o.material)) {
        patchMaterial(o.material, uniforms);
        o.material.envMapIntensity = 1;
        patched.add(o.material);
      }
    });

    // normalise: rotate, scale to SHOE_SIZE, centre on the origin, rest on the ground
    root.rotation.y = THREE.MathUtils.degToRad(shoe.rotation || 0);
    root.updateMatrixWorld(true);
    let box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    root.scale.multiplyScalar(SHOE_SIZE / Math.max(size.x, size.y, size.z));
    root.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(root);
    const c = box.getCenter(new THREE.Vector3());
    root.position.set(-c.x, -box.min.y, -c.z);
    root.updateMatrixWorld(true);
    const height = box.max.y - box.min.y;

    const pivot = new THREE.Group();
    const parts = partInfo ? buildParts(root, partInfo.parts, height) : null;
    pivot.add(parts ? parts.group : root);
    return {
      shoe, pivot, uniforms, height, parts, materials: [...patched],
      explode: { t: 0, target: 0 },
      original: zoneInfo.zones.map((z) => linearToHex(z.meanLinear)),
      target: { colors: Array(MAX_ZONES).fill(null), amt: new THREE.Vector4() },
    };
  });
  cache.set(shoe.id, p);
  p.catch(() => cache.delete(shoe.id));
  return p;
}

// ---------------------------------------------------------------- state
const state = {
  index: 0,
  current: null, // loaded entry on stage
  leaving: [], // entries animating out
  presetIndex: 0,
  colors: [], // per zone hex or null (null = original)
};
const saved = {}; // per shoe id: { presetIndex, colors }

function applyColors(entry, colors, instant = false) {
  const { uniforms, target } = entry;
  for (let i = 0; i < MAX_ZONES; i++) {
    const hex = colors[i] ?? null;
    target.colors[i] = hex ? new THREE.Color(hex) : null;
    target.amt.setComponent(i, hex ? 1 : 0);
    // when a zone starts from "original", jump its colour so only the blend animates
    if (hex && (uniforms.zoneAmt.value.getComponent(i) < 0.01 || instant)) uniforms.zoneColor.value[i].set(hex);
  }
  if (instant) uniforms.zoneAmt.value.copy(target.amt);
}

function stepColors(entry, k) {
  const { uniforms, target } = entry;
  for (let i = 0; i < MAX_ZONES; i++) if (target.colors[i]) uniforms.zoneColor.value[i].lerp(target.colors[i], k);
  uniforms.zoneAmt.value.lerp(target.amt, k);
}

// ---------------------------------------------------------------- UI
const shoeList = $('#shoe-list');
SHOES.forEach((s, i) => {
  const b = document.createElement('button');
  b.className = s.featured ? 'shoe-btn featured' : 'shoe-btn';
  b.type = 'button';
  b.innerHTML = `<span class="num">${String(i + 1).padStart(2, '0')}</span><span class="nm">${s.name}</span>`
    + (s.featured ? `<span class="tag">${s.featured}</span>` : '');
  b.addEventListener('click', () => selectShoe(i));
  shoeList.appendChild(b);
});
$('#prev').addEventListener('click', () => selectShoe((state.index - 1 + SHOES.length) % SHOES.length));
$('#next').addEventListener('click', () => selectShoe((state.index + 1) % SHOES.length));
window.addEventListener('keydown', (e) => {
  if (e.target.closest('input')) return;
  if (e.key === 'ArrowRight') $('#next').click();
  if (e.key === 'ArrowLeft') $('#prev').click();
  if (e.key === 'e' || e.key === 'E') toggleExplode();
});
// reset = the shoe as it loaded: original colours, assembled
$('#reset').addEventListener('click', () => {
  if (!state.current) return;
  selectPreset(0);
  if (state.current.parts) toggleExplode(0);
});
$('#explode').addEventListener('click', () => toggleExplode());

// ---------------------------------------------------------------- explode
const LIFT = 0.22; // the shoe rises while exploded so the sole has room to drop

function toggleExplode(force) {
  const entry = state.current;
  if (!entry?.parts) return;
  if (entry.anim?.mode === 'explode' && entry.anim.t < 1) { // user took over from the intro
    entry.anim.t = 1;
    setOpacity(entry, 1);
  }
  entry.explode.target = force ?? (entry.explode.target ? 0 : 1);
  syncExplode();
}

function syncExplode() {
  const entry = state.current;
  const btn = $('#explode');
  const can = Boolean(entry?.parts);
  $('#explode-section').hidden = !can;
  if (can) {
    const on = entry.explode.target === 1;
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = on ? 'Assemble' : 'Explode view';
  }
  $('#hint').textContent = can
    ? 'Drag to rotate · Click shoe to explode · ← → to switch'
    : 'Drag to rotate · Scroll to zoom · ← → to switch';
  canvas.style.cursor = can ? 'pointer' : '';
}

// Fade a shoe in/out. Materials only switch to the transparent pass while fading,
// so the shoe renders normally (depth-correct) once it is fully opaque.
function setOpacity(entry, o) {
  for (const m of entry.materials) {
    m.opacity = o;
    const transparent = o < 0.999;
    if (m.transparent !== transparent) {
      m.transparent = transparent;
      m.needsUpdate = true;
    }
  }
  const castShadow = o > 0.35;
  (entry.parts?.meshes ?? []).forEach((mesh) => (mesh.castShadow = castShadow));
}

const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function applyExplode(entry) {
  const t = entry.explode.t;
  for (const m of entry.parts.meshes) {
    const { base, offset, delay } = m.userData;
    const e = easeInOutCubic(THREE.MathUtils.clamp((t - delay) / (1 - 0.35), 0, 1));
    m.position.copy(base).addScaledVector(offset, e);
  }
  entry.pivot.position.y = LIFT * easeInOutCubic(t);
}

// a click (not a drag) on the shoe toggles explode
const raycaster = new THREE.Raycaster();
const down = new THREE.Vector2();
canvas.addEventListener('pointerdown', (e) => down.set(e.clientX, e.clientY));
canvas.addEventListener('pointerup', (e) => {
  const entry = state.current;
  if (!entry?.parts || down.distanceTo(new THREE.Vector2(e.clientX, e.clientY)) > 5) return;
  const ndc = new THREE.Vector2((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  if (raycaster.intersectObject(entry.pivot, true).length) toggleExplode();
});

function swatchGradient(colors) {
  const n = colors.length;
  return `conic-gradient(from -90deg, ${colors.map((c, i) => `${c} ${(i / n) * 360}deg ${((i + 1) / n) * 360}deg`).join(', ')})`;
}

function renderPanel(entry) {
  const { shoe, original } = entry;
  $('#shoe-name').textContent = shoe.name;
  $('#shoe-kind').textContent = shoe.kind;

  const presets = $('#presets');
  presets.innerHTML = '';
  shoe.presets.forEach((p, i) => {
    const b = document.createElement('button');
    b.className = 'preset';
    b.type = 'button';
    b.setAttribute('role', 'radio');
    const cols = shoe.zones.map((_, z) => p.colors[z] ?? original[z]);
    b.innerHTML = `<span class="swatch" style="background:${swatchGradient(cols)}"></span>${p.name}`;
    b.addEventListener('click', () => selectPreset(i));
    presets.appendChild(b);
  });

  const zones = $('#zones');
  zones.innerHTML = '';
  shoe.zones.forEach((name, z) => {
    const row = document.createElement('div');
    row.className = 'zone';
    const id = `zone-${z}`;
    row.innerHTML = `<label for="${id}">${name}</label><code></code><input type="color" id="${id}">`;
    row.querySelector('input').addEventListener('input', (e) => {
      state.colors[z] = e.target.value;
      state.presetIndex = -1;
      commit();
    });
    zones.appendChild(row);
  });

  const c = shoe.credit;
  $('#credit').innerHTML = `Model: <a href="${c.url}" target="_blank" rel="noopener">“${c.title}”</a> by ${c.author} · ${c.license}`;
}

function syncPanel() {
  const entry = state.current;
  if (!entry) return;
  document.querySelectorAll('.preset').forEach((b, i) => b.setAttribute('aria-checked', String(i === state.presetIndex)));
  $('#preset-name').textContent = state.presetIndex >= 0 ? entry.shoe.presets[state.presetIndex].name : 'Custom';
  document.querySelectorAll('.zone').forEach((row, z) => {
    const hex = state.colors[z] ?? entry.original[z];
    row.querySelector('input').value = hex;
    row.querySelector('code').textContent = state.colors[z] ? hex.toUpperCase() : 'Original';
  });
  // tint the backdrop from the first zone's colour
  const lead = new THREE.Color(state.colors[0] ?? entry.original[0]);
  const tint = new THREE.Color('#f3f1ed').lerp(lead, 0.16);
  document.documentElement.style.setProperty('--tint', '#' + tint.getHexString());
  document.documentElement.style.setProperty('--accent', '#' + lead.getHexString());
}

function commit() {
  applyColors(state.current, state.colors);
  saved[state.current.shoe.id] = { presetIndex: state.presetIndex, colors: [...state.colors] };
  syncPanel();
}

function selectPreset(i) {
  state.presetIndex = i;
  state.colors = [...state.current.shoe.presets[i].colors];
  commit();
}

// ---------------------------------------------------------------- switching
let switchToken = 0;
const loader = $('#loader');

async function selectShoe(i) {
  if (state.current && i === state.index) return;
  state.index = i;
  const shoe = SHOES[i];
  const token = ++switchToken;
  document.querySelectorAll('.shoe-btn').forEach((b, j) => b.setAttribute('aria-current', String(j === i)));
  const wm = $('#watermark');
  wm.classList.add('fade');

  const loadingTimer = setTimeout(() => {
    $('#loader-text').textContent = `Loading ${shoe.name}…`;
    loader.hidden = false;
  }, 150);
  let entry;
  try {
    entry = await loadShoe(shoe);
  } catch (err) {
    console.error(err);
    $('#loader-text').textContent = `Couldn’t load ${shoe.name}`;
    loader.hidden = false;
    clearTimeout(loadingTimer);
    return;
  }
  clearTimeout(loadingTimer);
  if (token !== switchToken) return; // user switched again while loading
  loader.hidden = true;

  if (state.current) {
    const out = state.current;
    // explodable shoes leave by exploding + fading out; others shrink away
    out.anim = out.parts ? { t: 0, mode: 'explode', from: out.explode.t } : { t: 0, mode: 'scale' };
    state.leaving.push(out);
  }
  const wasLeaving = state.leaving.includes(entry);
  state.leaving = state.leaving.filter((e) => e !== entry); // switched back mid-exit
  if (wasLeaving) {
    scene.remove(entry.pivot);
    entry.pivot.rotation.y = 0;
  }
  if (entry.parts) {
    // arrive exploded + invisible, then assemble while fading in
    entry.anim = { t: 0, mode: 'explode' };
    entry.pivot.scale.setScalar(1);
    entry.pivot.rotation.y = 0;
    entry.explode.t = 1;
    entry.explode.target = 0;
    applyExplode(entry);
    setOpacity(entry, 0);
  } else {
    entry.anim = { t: 0, mode: 'scale' };
    entry.pivot.scale.setScalar(0.001);
    entry.pivot.rotation.y = -0.6;
  }
  scene.add(entry.pivot);
  state.current = entry;

  const s = saved[shoe.id] ?? { presetIndex: 0, colors: [...shoe.presets[0].colors] };
  state.presetIndex = s.presetIndex;
  state.colors = [...s.colors];
  renderPanel(entry);
  applyColors(entry, state.colors, true);
  syncPanel();
  wm.textContent = shoe.name;
  fitWatermark();
  wm.classList.remove('fade');
  controls.target.y = entry.height * 0.42;
  syncExplode();

  // warm the next shoe in the background
  loadShoe(SHOES[(i + 1) % SHOES.length]).catch(() => {});
}

// ---------------------------------------------------------------- layout + loop
function fitWatermark() {
  const wm = $('#watermark');
  const avail = wm.clientWidth * 0.94;
  // ~0.72em per uppercase glyph at weight 900; cap at 220px
  wm.style.fontSize = `${Math.min(220, avail / (Math.max(wm.textContent.length, 1) * 0.72))}px`;
}

function resize() {
  fitWatermark();
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const panelW = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--panel-w')) || 0;
  const mobile = window.matchMedia('(max-width: 820px)').matches;
  // keep the shoe centred in the free area beside (desktop) or above (mobile) the panel
  if (mobile) camera.setViewOffset(w, h, 0, h * 0.2, w, h);
  else if (panelW) camera.setViewOffset(w, h, panelW / 2, 0, w, h);
  else camera.clearViewOffset();
  // pull back on narrow screens so the whole shoe fits
  camera.zoom = Math.min(1, (w / h) / 1.1);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const ENTER_TIME = 0.45; // s, explodable shoe: exploded + transparent -> assembled + opaque
const LEAVE_TIME = 0.3; // s, reverse
const easeOutBack = (t) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
const easeInCubic = (t) => t * t * t;
const clock = new THREE.Clock();

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  const k = 1 - Math.exp(-dt * 7);

  const cur = state.current;
  if (cur) {
    stepColors(cur, k);
    if (cur.anim.mode === 'explode' && cur.anim.t < 1) {
      // entrance: assemble from exploded while fading in
      cur.anim.t = Math.min(1, cur.anim.t + dt / ENTER_TIME);
      cur.explode.t = 1 - cur.anim.t;
      setOpacity(cur, Math.min(1, cur.anim.t * 1.6));
      applyExplode(cur);
    } else if (cur.parts && cur.explode.t !== cur.explode.target) {
      const step = dt / 1.1;
      cur.explode.t = cur.explode.target ? Math.min(1, cur.explode.t + step) : Math.max(0, cur.explode.t - step);
      applyExplode(cur);
    }
    if (cur.anim.mode === 'scale' && cur.anim.t < 1) {
      cur.anim.t = Math.min(1, cur.anim.t + dt / 0.7);
      const e = easeOutBack(cur.anim.t);
      cur.pivot.scale.setScalar(Math.max(0.001, e));
      cur.pivot.rotation.y = -0.6 * (1 - cur.anim.t) ** 2;
    }
  }
  state.leaving = state.leaving.filter((e) => {
    if (e.anim.mode === 'explode') {
      // exit: explode outward while fading out (reverse of the entrance)
      e.anim.t = Math.min(1, e.anim.t + dt / LEAVE_TIME);
      e.explode.t = e.anim.from + (1 - e.anim.from) * e.anim.t;
      setOpacity(e, 1 - Math.min(1, e.anim.t * 1.25));
      applyExplode(e);
    } else {
      e.anim.t = Math.min(1, e.anim.t + dt / 0.35);
      e.pivot.scale.setScalar(Math.max(0.001, 1 - easeInCubic(e.anim.t)));
      e.pivot.rotation.y += dt * 3;
    }
    if (e.anim.t >= 1) {
      scene.remove(e.pivot);
      e.pivot.rotation.y = 0;
      if (e.parts) { // park it assembled + opaque for next time
        e.explode.t = e.explode.target = 0;
        applyExplode(e);
        setOpacity(e, 1);
      }
      return false;
    }
    return true;
  });

  controls.update(dt);
  renderer.render(scene, camera);
});

selectShoe(0);
