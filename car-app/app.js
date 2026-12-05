import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CARS, FINISHES } from './cars.js';

const $ = (s) => document.querySelector(s);
const CAR_LEN = 4.2; // car length after normalising, world units
const LIFT = 0.3; // the car rises while exploded so underbody parts have room
const ENTER_TIME = 0.5; // s, exploded + transparent -> assembled + opaque
const LEAVE_TIME = 0.3; // s, reverse
const EXPLODE_TIME = 1.0; // s, manual explode / assemble
const DOOR_TIME = 1.1; // s, open / close doors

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
scene.environmentIntensity = 0.9;

const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
camera.position.set(6.3, 2.4, 7.1);

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.8, 0);
controls.enableDamping = true;
controls.enablePan = false;
controls.minDistance = 5;
controls.maxDistance = 18;
controls.maxPolarAngle = Math.PI * 0.49;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.9;
let idleTimer;
controls.addEventListener('start', () => { controls.autoRotate = false; clearTimeout(idleTimer); camTween = null; });
controls.addEventListener('end', () => { idleTimer = setTimeout(() => { if (!focus) controls.autoRotate = true; }, 4000); });
const HOME = { pos: camera.position.clone(), minDistance: controls.minDistance, fov: camera.fov };

const key = new THREE.DirectionalLight(0xffffff, 2.0);
key.position.set(4, 9, 3);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 25 });
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.03;
scene.add(key);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.55 }));
// showroom spotlight pool on the floor (radial gradient texture)
{
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255,255,255,0.20)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.07)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(11, 11),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, toneMapped: false }));
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.002;
  pool.scale.set(1, 0.62, 1); // wider than deep, like a car-shaped light
  pool.renderOrder = -1;
  scene.add(pool);
}
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// ---------------------------------------------------------------- loading
const loaderEl = $('#loader');
const cache = new Map(); // id -> Promise<entry>

async function fetchWithProgress(url, onBytes) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body) return res.blob();
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onBytes(got, total);
  }
  return new Blob(chunks);
}

// Fetch the .bin buffers ourselves (for a real progress bar), then hand GLTFLoader blob URLs.
async function loadGltf(file, onProgress) {
  const base = file.replace(/[^/]+$/, '');
  const json = await (await fetch(file)).json();
  const blobUrls = {};
  for (const b of json.buffers ?? []) {
    if (!b.uri || b.uri.startsWith('data:')) continue;
    blobUrls[b.uri] = URL.createObjectURL(await fetchWithProgress(base + b.uri, onProgress));
  }
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    for (const [uri, blob] of Object.entries(blobUrls)) if (url === uri || url.endsWith('/' + uri)) return blob;
    return url;
  });
  try {
    return await new GLTFLoader(manager).parseAsync(JSON.stringify(json), base);
  } finally {
    Object.values(blobUrls).forEach(URL.revokeObjectURL);
  }
}

function setupCar(car, gltf) {
  const root = gltf.scene;
  const M = car.materials;
  const materials = new Set();
  let paintMat = null;
  let rimMat = null;
  const interiorMats = new Set();
  const rimRe = new RegExp(M.rimNodes);

  root.traverse((o) => {
    if (!o.isMesh) return;
    o.receiveShadow = true;
    o.castShadow = !o.material.transparent; // glass shouldn't darken the floor
    // paint: one shared clear-coated physical material
    if (M.paint.includes(o.material.name)) {
      paintMat ??= new THREE.MeshPhysicalMaterial({
        name: o.material.name, color: o.material.color.clone(), side: o.material.side,
        ...materialProps(FINISHES.gloss),
      });
      o.material = paintMat;
    }
    // rims: clone the rim material for wheel meshes only (it is shared with trims elsewhere)
    let inWheel = false;
    o.traverseAncestors((a) => { if (rimRe.test(a.name)) inWheel = true; });
    if (inWheel && o.material.name === M.rims) {
      rimMat ??= new THREE.MeshPhysicalMaterial({
        name: 'rims', color: o.material.color.clone(), metalness: 0.85, roughness: 0.25, clearcoat: 0.6, clearcoatRoughness: 0.1,
      });
      o.material = rimMat;
    }
    if (M.interior.includes(o.material.name)) interiorMats.add(o.material);
    materials.add(o.material);
  });
  for (const m of materials) {
    m.userData.baseOpacity = m.opacity;
    m.userData.baseTransparent = m.transparent;
  }

  // normalise: length CAR_LEN, centred, wheels on the ground
  root.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  root.scale.multiplyScalar(CAR_LEN / Math.max(size.x, size.z));
  root.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(root);
  const c = box.getCenter(new THREE.Vector3());
  root.position.set(-c.x, -box.min.y, -c.z);
  root.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(root);

  const pivot = new THREE.Group();
  pivot.add(root);

  // doors: drive the opening half of the clip manually so it can ease both ways
  let doors = null;
  const clip = car.doors && gltf.animations.find((a) => a.name === car.doors.clip);
  if (clip) {
    const mixer = new THREE.AnimationMixer(root);
    const action = mixer.clipAction(clip);
    action.play();
    action.paused = true;
    doors = { mixer, action, t: 0, target: 0, ...car.doors };
    setDoors(doors, 0);
  }

  const hotspots = buildHotspots(root, box, car);
  return {
    car, pivot, root, materials: [...materials], paintMat, rimMat, interiorMats: [...interiorMats],
    height: box.max.y - box.min.y, hotspots,
    parts: car.explode ? buildParts(root, box, car.explode) : null,
    explode: { t: 0, target: 0 },
    doors,
    original: {
      paint: '#' + (paintMat?.color.getHexString() ?? 'cccccc'),
      rims: '#' + (rimMat?.color.getHexString() ?? '222222'),
      interior: '#' + ([...interiorMats][0]?.color.getHexString() ?? 'ffffff'),
    },
    look: null, // animated material state, set by applyLook
  };
}

// Exploded view: every node that directly holds meshes is a part, at any depth (doors,
// bumpers, rims etc. are nested inside the chassis). Each part moves away from the car's
// centre (classic exploded-view scaling), with per-part overrides from cars.js. A nested
// part's offset is relative to its nearest part ancestor, so offsets never compound.
// Offsets are converted into each part's parent space so the door animation still works.
function buildParts(root, box, cfg) {
  const holder = root.getObjectByName('RootNode') ?? root;
  const center = box.getCenter(new THREE.Vector3());
  const anchor = cfg.anchor ? new RegExp(cfg.anchor) : null;
  const rules = (cfg.rules ?? []).map((r) => ({ ...r, re: new RegExp(r.match) }));
  const worldOffset = new Map(); // node -> desired world-space offset

  holder.traverse((node) => {
    if (node === holder || !node.children.some((c) => c.isMesh)) return;
    const offsetWorld = new THREE.Vector3();
    if (!anchor?.test(node.name)) {
      const rule = rules.find((r) => r.re.test(node.name));
      // centre of this node's own meshes (not nested parts)
      const nb = new THREE.Box3();
      node.children.forEach((c) => { if (c.isMesh) nb.expandByObject(c); });
      offsetWorld.copy(nb.getCenter(new THREE.Vector3()).sub(center)).multiplyScalar(cfg.scale * (rule?.scale ?? 1));
      offsetWorld.y += (rule?.lift ?? 0) * CAR_LEN;
    }
    worldOffset.set(node, offsetWorld);
  });

  const parts = [];
  for (const [node, offsetWorld] of worldOffset) {
    let rel = offsetWorld.clone();
    for (let a = node.parent; a && a !== holder; a = a.parent) {
      if (worldOffset.has(a)) { rel.sub(worldOffset.get(a)); break; }
    }
    const inv = node.parent.matrixWorld.clone().invert();
    const p0 = node.getWorldPosition(new THREE.Vector3());
    const offset = p0.clone().add(rel).applyMatrix4(inv).sub(p0.clone().applyMatrix4(inv));
    parts.push({ node, base: node.position.clone(), offset, dist: offsetWorld.length(), delay: 0 });
  }
  // stagger: parts travelling least leave first
  [...parts].sort((a, b) => a.dist - b.dist).forEach((p, i, arr) => (p.delay = (i / Math.max(arr.length - 1, 1)) * 0.35));
  return parts;
}

// Hotspots: an empty anchor is parented to each part, so the dot follows the part through
// the explode and door animations. Views are defined in a car frame (forward / side / up)
// derived from the front grille, so they don't depend on how the model is oriented.
function buildHotspots(root, box, car) {
  if (!car.hotspots?.length) return { list: [], frame: null };
  const center = box.getCenter(new THREE.Vector3());
  const up = new THREE.Vector3(0, 1, 0);
  const meshCenter = (node) => {
    const b = new THREE.Box3();
    node.children.forEach((c) => { if (c.isMesh) b.expandByObject(c); });
    if (b.isEmpty()) b.setFromObject(node);
    return b.getCenter(new THREE.Vector3());
  };
  const frontNode = car.front && findNodes(root, car.front)[0];
  const forward = frontNode ? meshCenter(frontNode).sub(center).setY(0).normalize() : new THREE.Vector3(0, 0, 1);
  const side = new THREE.Vector3().crossVectors(up, forward).normalize();
  const frame = { center, forward, side, up };

  const list = [];
  car.hotspots.forEach((h, i) => {
    let nodes = findNodes(root, h.node);
    if (!nodes.length) return console.warn('hotspot: no node matches', h.node);
    if (h.pick) {
      const f = (n) => meshCenter(n).sub(center).dot(forward);
      nodes.sort((a, b) => (h.pick === 'front' ? f(b) - f(a) : f(a) - f(b)));
    }
    const node = nodes[0];
    const c = meshCenter(node);
    const sideSign = Math.sign(c.clone().sub(center).dot(side)) || 1;
    const [of, os, ou] = h.offset ?? [0, 0, 0];
    const p = c.clone()
      .addScaledVector(forward, of * CAR_LEN)
      .addScaledVector(side, os * CAR_LEN * sideSign)
      .addScaledVector(up, ou * CAR_LEN);
    const anchor = new THREE.Object3D();
    node.add(anchor);
    anchor.position.copy(node.worldToLocal(p.clone()));
    const [vf, vs, vu] = h.view ?? [1, 0.5, 0.3];
    const viewDir = new THREE.Vector3().addScaledVector(forward, vf).addScaledVector(side, vs * sideSign).addScaledVector(up, vu).normalize();
    // which way the dot "faces": out from the car's centre, tilted up a little
    const outward = p.clone().sub(center).setY(0).normalize().addScaledVector(up, 0.35).normalize();
    list.push({ ...h, index: list.length, anchor, viewDir, outward, el: null });
  });
  return { list, frame };
}

function findNodes(root, pattern) {
  const re = new RegExp(pattern);
  const out = [];
  root.traverse((o) => { if (!o.isMesh && re.test(o.name)) out.push(o); });
  return out;
}

const materialProps = ({ label, ...props }) => props; // finishes carry a UI label too

function loadCar(car, onProgress) {
  if (cache.has(car.id)) return cache.get(car.id);
  const p = loadGltf(car.file, onProgress).then((gltf) => setupCar(car, gltf));
  cache.set(car.id, p);
  p.catch(() => cache.delete(car.id));
  return p;
}

// ---------------------------------------------------------------- materials
const state = { index: 0, current: null, leaving: [], presetIndex: 0, cfg: null };
const saved = {}; // per car id: { presetIndex, cfg }

function resolved(entry, cfg) {
  return {
    paint: new THREE.Color(cfg.paint ?? entry.original.paint),
    rims: new THREE.Color(cfg.rims ?? entry.original.rims),
    interior: new THREE.Color(cfg.interior ?? entry.original.interior),
    finish: FINISHES[cfg.finish] ?? FINISHES.gloss,
  };
}

function applyLook(entry, cfg, instant = false) {
  const target = resolved(entry, cfg);
  entry.lookTarget = target;
  if (instant || !entry.look) {
    entry.look = { paint: target.paint.clone(), rims: target.rims.clone(), interior: target.interior.clone(), finish: { ...target.finish } };
  }
  writeLook(entry);
}

function stepLook(entry, k) {
  const { look, lookTarget: t } = entry;
  if (!look || !t) return;
  look.paint.lerp(t.paint, k);
  look.rims.lerp(t.rims, k);
  look.interior.lerp(t.interior, k);
  for (const p of ['metalness', 'roughness', 'clearcoat', 'clearcoatRoughness']) look.finish[p] += (t.finish[p] - look.finish[p]) * k;
  writeLook(entry);
}

function writeLook(entry) {
  const { look, paintMat, rimMat, interiorMats } = entry;
  if (paintMat) {
    paintMat.color.copy(look.paint);
    paintMat.metalness = look.finish.metalness;
    paintMat.roughness = look.finish.roughness;
    paintMat.clearcoat = look.finish.clearcoat;
    paintMat.clearcoatRoughness = look.finish.clearcoatRoughness;
  }
  rimMat?.color.copy(look.rims);
  interiorMats.forEach((m) => m.color.copy(look.interior));
}

// Fade the whole car. Materials only use the transparent pass while fading.
function setOpacity(entry, o) {
  for (const m of entry.materials) {
    m.opacity = m.userData.baseOpacity * o;
    const transparent = m.userData.baseTransparent || o < 0.999;
    if (m.transparent !== transparent) {
      m.transparent = transparent;
      m.needsUpdate = true;
    }
  }
}

// ---------------------------------------------------------------- explode + doors
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function applyExplode(entry) {
  const t = entry.explode.t;
  for (const p of entry.parts) {
    const e = easeInOutCubic(THREE.MathUtils.clamp((t - p.delay) / (1 - 0.35), 0, 1));
    p.node.position.copy(p.base).addScaledVector(p.offset, e);
  }
  entry.pivot.position.y = LIFT * easeInOutCubic(t);
}

function setDoors(doors, t) {
  doors.t = t;
  doors.action.time = doors.from + (doors.to - doors.from) * easeInOutCubic(t);
  doors.mixer.update(0);
}

function toggleExplode(force) {
  const entry = state.current;
  if (!entry?.parts) return;
  if (entry.anim?.mode === 'explode' && entry.anim.t < 1) { // take over from the intro
    entry.anim.t = 1;
    setOpacity(entry, 1);
  }
  entry.explode.target = force ?? (entry.explode.target ? 0 : 1);
  // exploding from a seat view: step back outside so the whole car is in shot
  if (entry.explode.target && focus != null && entry.hotspots.list[focus]?.inside) closeFocus();
  syncButtons();
}

function toggleDoors() {
  const d = state.current?.doors;
  if (!d) return;
  d.target = d.target ? 0 : 1;
  syncButtons();
}

function syncButtons() {
  const entry = state.current;
  const ex = $('#explode'), dr = $('#doors');
  ex.hidden = !entry?.parts;
  dr.hidden = !entry?.doors;
  if (entry?.parts) {
    const on = entry.explode.target === 1;
    ex.setAttribute('aria-pressed', String(on));
    ex.title = on ? 'Assemble (E)' : 'Explode view (E)';
  }
  if (entry?.doors) {
    const open = entry.doors.target === 1;
    dr.setAttribute('aria-pressed', String(open));
    dr.title = open ? 'Close doors (D)' : 'Open doors (D)';
  }
  if (focus != null) syncInfoAction();
  syncModes();
}

// view modes in the rail: exterior orbit, or the first / second first-person hotspot
function insideHotspots() {
  return state.current?.hotspots.list.filter((h) => h.inside) ?? [];
}
function syncModes() {
  const [driver, rear] = insideHotspots();
  $('#mode-driver').hidden = !driver;
  $('#mode-rear').hidden = !rear;
  $('#mode-orbit').setAttribute('aria-pressed', String(focus == null || !state.current.hotspots.list[focus]?.inside));
  $('#mode-driver').setAttribute('aria-pressed', String(driver != null && focus === driver.index));
  $('#mode-rear').setAttribute('aria-pressed', String(rear != null && focus === rear.index));
}
$('#mode-orbit').addEventListener('click', () => closeFocus());
$('#mode-driver').addEventListener('click', () => { const h = insideHotspots()[0]; if (h) focusHotspot(h.index); });
$('#mode-rear').addEventListener('click', () => { const h = insideHotspots()[1]; if (h) focusHotspot(h.index); });
$('#build-toggle').addEventListener('click', (e) => {
  const open = $('#panel').classList.toggle('open');
  e.currentTarget.setAttribute('aria-expanded', String(open));
});

$('#explode').addEventListener('click', () => toggleExplode());
$('#doors').addEventListener('click', toggleDoors);


// ---------------------------------------------------------------- UI
const carList = $('#car-list');
CARS.forEach((c, i) => {
  const b = document.createElement('button');
  b.className = c.featured ? 'car-btn featured' : 'car-btn';
  b.type = 'button';
  b.innerHTML = `<span class="num">${String(i + 1).padStart(2, '0')}</span><span class="nm">${c.name}</span>`
    + (c.featured ? `<span class="tag">${c.featured}</span>` : '');
  b.addEventListener('click', () => selectCar(i));
  carList.appendChild(b);
});
$('#switcher').hidden = CARS.length < 2;
$('#prev').addEventListener('click', () => selectCar((state.index - 1 + CARS.length) % CARS.length));
$('#next').addEventListener('click', () => selectCar((state.index + 1) % CARS.length));
window.addEventListener('keydown', (e) => {
  if (e.target.closest('input')) return;
  if (e.key === 'ArrowRight' && CARS.length > 1) $('#next').click();
  if (e.key === 'ArrowLeft' && CARS.length > 1) $('#prev').click();
  if (e.key === 'e' || e.key === 'E') toggleExplode();
  if (e.key === 'd' || e.key === 'D') toggleDoors();
});
$('#reset').addEventListener('click', () => {
  const entry = state.current;
  if (!entry) return;
  selectPreset(0);
  if (entry.parts) toggleExplode(0);
  if (entry.doors) { entry.doors.target = 0; syncButtons(); }
  closeFocus();
});

const finishEl = $('#finish');
for (const [id, f] of Object.entries(FINISHES)) {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.finish = id;
  b.setAttribute('role', 'radio');
  b.textContent = f.label;
  b.addEventListener('click', () => customise({ finish: id }));
  finishEl.appendChild(b);
}
for (const k of ['paint', 'rims', 'interior']) {
  $(`#c-${k}`).addEventListener('input', (e) => customise({ [k]: e.target.value }));
}

function customise(change) {
  state.cfg = { ...state.cfg, ...change };
  state.presetIndex = -1;
  commit();
}

function renderPanel(entry) {
  const { car, original } = entry;
  $('#car-name').textContent = car.name;
  $('#car-kind').textContent = car.kind;
  const presets = $('#presets');
  presets.innerHTML = '';
  car.presets.forEach((p, i) => {
    const b = document.createElement('button');
    b.className = 'paint preset';
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', p.name);
    const paint = p.paint ?? original.paint, rims = p.rims ?? original.rims, interior = p.interior ?? original.interior;
    // a lit paint sphere: specular highlight (none for matte), soft falloff, then the paint
    const sheen = p.finish === 'matte'
      ? 'radial-gradient(circle at 35% 30%, rgba(255,255,255,0.18), rgba(255,255,255,0) 55%),'
      : 'radial-gradient(circle at 34% 28%, rgba(255,255,255,0.85) 0 6%, rgba(255,255,255,0.25) 16%, rgba(255,255,255,0) 40%),';
    b.innerHTML = `<span class="sphere" style="--trim:linear-gradient(135deg, ${rims} 0 50%, ${interior} 50%); background:${sheen} radial-gradient(circle at 50% 50%, ${paint} 55%, color-mix(in srgb, ${paint} 55%, #000) 100%)"></span>${p.name}`;
    b.addEventListener('click', () => selectPreset(i));
    presets.appendChild(b);
  });
  const c = car.credit;
  $('#credit').innerHTML = `Model: <a href="${c.url}" target="_blank" rel="noopener">“${c.title}”</a> by ${c.author} · ${c.license}`;
}

function syncPanel() {
  const entry = state.current;
  if (!entry) return;
  const cfg = state.cfg;
  document.querySelectorAll('.preset').forEach((b, i) => b.setAttribute('aria-checked', String(i === state.presetIndex)));
  $('#preset-name').textContent = state.presetIndex >= 0 ? entry.car.presets[state.presetIndex].name : 'Custom';
  $('#finish-name').textContent = FINISHES[cfg.finish]?.label ?? '';
  for (const k of ['paint', 'rims', 'interior']) {
    const hex = cfg[k] ?? entry.original[k];
    $(`#c-${k}`).value = hex;
    $(`#v-${k}`).textContent = cfg[k] ? hex.toUpperCase() : 'Original';
  }
  finishEl.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.finish === cfg.finish)));
  const lead = new THREE.Color(cfg.paint ?? entry.original.paint);
  const tint = new THREE.Color('#f3f1ed').lerp(lead, 0.14);
  document.documentElement.style.setProperty('--tint', '#' + tint.getHexString());
  document.documentElement.style.setProperty('--accent', '#' + lead.getHexString());
}

function commit() {
  applyLook(state.current, state.cfg);
  saved[state.current.car.id] = { presetIndex: state.presetIndex, cfg: { ...state.cfg } };
  syncPanel();
}

function selectPreset(i) {
  const { name, ...cfg } = state.current.car.presets[i];
  state.presetIndex = i;
  state.cfg = cfg;
  commit();
}

// ---------------------------------------------------------------- hotspots + camera focus
const hotspotEl = $('#hotspots');
const infoEl = $('#info');
let focus = null; // index of the focused hotspot, or null
let camTween = null; // { fromPos, fromTarget, toPos, toTarget, t, dur }

function renderHotspots(entry) {
  hotspotEl.innerHTML = '';
  for (const h of entry.hotspots.list) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'hotspot off';
    b.textContent = h.index + 1;
    b.setAttribute('aria-label', `${h.index + 1}: ${h.title}`);
    b.addEventListener('click', (e) => { e.stopPropagation(); focusHotspot(h.index); });
    hotspotEl.appendChild(b);
    h.el = b;
  }
}

const _v = new THREE.Vector3();
const _toCam = new THREE.Vector3();
function updateHotspots(entry) {
  const inside = focus != null && entry.hotspots.list[focus]?.inside;
  const ready = entry.anim.t >= 1 && !inside;
  const w = window.innerWidth, h = window.innerHeight;
  for (const hs of entry.hotspots.list) {
    hs.anchor.getWorldPosition(_v);
    _toCam.copy(camera.position).sub(_v).normalize();
    const facing = hs.outward.dot(_toCam) > -0.2 || focus === hs.index;
    _v.project(camera);
    const onScreen = _v.z < 1 && Math.abs(_v.x) < 1.1 && Math.abs(_v.y) < 1.1;
    hs.el.classList.toggle('off', !(ready && facing && onScreen));
    // `translate`, not `transform`: CSS applies the hover/active `scale` before `transform`,
    // which would scale the screen position too and make the dot jump
    hs.el.style.translate = `${((_v.x + 1) / 2) * w}px ${((1 - _v.y) / 2) * h}px`;
  }
}

function tweenCamera(toPos, toTarget, dur = 1.0, toFov = HOME.fov) {
  camTween = { fromPos: camera.position.clone(), fromTarget: controls.target.clone(), toPos, toTarget, t: 0, dur, fromFov: camera.fov, toFov };
}

// point in the car frame [forward, side, up] (car lengths from the car's centre) -> world
function carPoint(entry, [f, s, u]) {
  const { center, forward, side, up } = entry.hotspots.frame;
  return center.clone().add(entry.pivot.position)
    .addScaledVector(forward, f * CAR_LEN).addScaledVector(side, s * CAR_LEN).addScaledVector(up, u * CAR_LEN);
}

function aimAt(entry, hs) {
  if (hs.inside) {
    // first person: eye in the seat, orbit target just ahead so dragging feels like turning your head
    const eye = carPoint(entry, hs.inside.eye);
    const dir = carPoint(entry, hs.inside.look).sub(eye).normalize();
    tweenCamera(eye, eye.clone().addScaledVector(dir, 0.35), 1.3, hs.inside.fov ?? 60);
    return;
  }
  const target = hs.anchor.getWorldPosition(new THREE.Vector3());
  const dist = hs.dist * (entry.explode.target ? 1.6 : 1); // pull back to fit the exploded parts
  tweenCamera(target.clone().addScaledVector(hs.viewDir, dist), target);
}

function focusHotspot(i) {
  const entry = state.current;
  const list = entry?.hotspots.list;
  if (!list?.length) return;
  i = (i + list.length) % list.length;
  const hs = list[i];
  focus = i;
  controls.autoRotate = false;
  clearTimeout(idleTimer);
  controls.minDistance = hs.inside ? 0.05 : 1;
  if (hs.inside && entry.explode.t > 0) {
    // seats are scattered while exploded: put the car back together, then sit down
    toggleExplode(0);
    setTimeout(() => { if (focus === i) aimAt(entry, hs); }, EXPLODE_TIME * 1000 + 50);
  } else {
    aimAt(entry, hs);
  }

  list.forEach((x) => x.el.classList.toggle('on', x.index === i));
  $('#info-num').textContent = `${String(i + 1).padStart(2, '0')} / ${String(list.length).padStart(2, '0')}`;
  $('#info-title').textContent = hs.title;
  $('#info-text').textContent = hs.text;
  syncInfoAction();
  infoEl.hidden = false;
  syncModes();
}

function syncInfoAction() {
  const entry = state.current;
  const hs = focus != null ? entry?.hotspots.list[focus] : null;
  const btn = $('#info-action');
  btn.hidden = !hs?.action || (hs.action === 'doors' && !entry.doors) || (hs.action === 'explode' && !entry.parts);
  if (btn.hidden) return;
  if (hs.action === 'doors') btn.textContent = entry.doors.target ? 'Close doors' : 'Open doors';
  if (hs.action === 'explode') btn.textContent = entry.explode.target ? 'Assemble' : 'Explode view';
}

function closeFocus(flyHome = true) {
  if (focus == null) return;
  focus = null;
  infoEl.hidden = true;
  state.current?.hotspots.list.forEach((x) => x.el?.classList.remove('on'));
  controls.minDistance = HOME.minDistance;
  if (state.current) syncModes();
  if (flyHome && state.current) {
    // back to the default distance and height, keeping the current side of the car
    const target = new THREE.Vector3(0, state.current.height * 0.45, 0);
    const dir = camera.position.clone().sub(target).setY(0).normalize();
    const homeFlat = Math.hypot(HOME.pos.x, HOME.pos.z);
    tweenCamera(target.clone().addScaledVector(dir, homeFlat).setY(HOME.pos.y), target, 0.9);
  }
  idleTimer = setTimeout(() => { if (focus == null) controls.autoRotate = true; }, 2500);
}

$('#info-close').addEventListener('click', () => closeFocus());
$('#info-prev').addEventListener('click', () => focusHotspot(focus - 1));
$('#info-next').addEventListener('click', () => focusHotspot(focus + 1));
$('#info-action').addEventListener('click', () => {
  const hs = state.current.hotspots.list[focus];
  if (hs.action === 'doors') toggleDoors();
  if (hs.action === 'explode') {
    toggleExplode();
    // the part moves with the explode: re-aim at its new position once it settles
    const i = focus;
    setTimeout(() => { if (focus === i) focusHotspot(i); }, EXPLODE_TIME * 1000 + 50);
  }
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeFocus();
});

// ---------------------------------------------------------------- switching
let switchToken = 0;

async function selectCar(i) {
  if (state.current && i === state.index) return;
  state.index = i;
  const car = CARS[i];
  const token = ++switchToken;
  document.querySelectorAll('.car-btn').forEach((b, j) => b.setAttribute('aria-current', String(j === i)));
  const wm = $('#watermark');
  wm.classList.add('fade');

  const loadingTimer = setTimeout(() => {
    $('#loader-text').textContent = `Loading ${car.name}…`;
    loaderEl.hidden = false;
  }, 150);
  let entry;
  try {
    entry = await loadCar(car, (got, total) => {
      $('#loader-bar').style.width = total ? `${(got / total) * 100}%` : '50%';
      $('#loader-text').textContent = total ? `Loading ${car.name}… ${Math.round((got / total) * 100)}%` : `Loading ${car.name}…`;
    });
  } catch (err) {
    console.error(err);
    clearTimeout(loadingTimer);
    $('#loader-text').textContent = `Couldn’t load ${car.name}`;
    loaderEl.hidden = false;
    return;
  }
  clearTimeout(loadingTimer);
  if (token !== switchToken) return;
  loaderEl.hidden = true;

  closeFocus(false);
  if (state.current) {
    const out = state.current;
    out.anim = out.parts ? { t: 0, mode: 'explode', from: out.explode.t } : { t: 0, mode: 'scale' };
    state.leaving.push(out);
  }
  const wasLeaving = state.leaving.includes(entry);
  state.leaving = state.leaving.filter((e) => e !== entry);
  if (wasLeaving) scene.remove(entry.pivot);
  entry.pivot.rotation.y = 0;
  if (entry.parts) {
    // arrive exploded + invisible, then assemble while fading in
    entry.anim = { t: 0, mode: 'explode' };
    entry.pivot.scale.setScalar(1);
    entry.explode.t = 1;
    entry.explode.target = 0;
    applyExplode(entry);
    setOpacity(entry, 0);
  } else {
    entry.anim = { t: 0, mode: 'scale' };
    entry.pivot.scale.setScalar(0.001);
  }
  scene.add(entry.pivot);
  state.current = entry;

  const s = saved[car.id] ?? (() => { const { name, ...cfg } = car.presets[0]; return { presetIndex: 0, cfg }; })();
  state.presetIndex = s.presetIndex;
  state.cfg = { ...s.cfg };
  renderPanel(entry);
  renderHotspots(entry);
  applyLook(entry, state.cfg, true);
  syncPanel();
  syncButtons();
  wm.textContent = car.name;
  fitWatermark();
  wm.classList.remove('fade');
  controls.target.y = entry.height * 0.45;

  if (CARS.length > 1) loadCar(CARS[(i + 1) % CARS.length], () => {}).catch(() => {});
}

// ---------------------------------------------------------------- layout + loop
function fitWatermark() {
  const wm = $('#watermark');
  wm.style.fontSize = `${Math.min(220, (wm.clientWidth * 0.94) / (Math.max(wm.textContent.length, 1) * 0.72))}px`;
}

function resize() {
  fitWatermark();
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const css = getComputedStyle(document.documentElement);
  const panelW = parseFloat(css.getPropertyValue('--panel-w')) || 0;
  const railW = parseFloat(css.getPropertyValue('--rail-w')) || 0;
  const mobile = window.matchMedia('(max-width: 820px)').matches;
  if (mobile) camera.setViewOffset(w, h, 0, h * 0.14, w, h);
  else camera.setViewOffset(w, h, (panelW - railW) / 2, 46, w, h);
  camera.zoom = Math.min(1, (w / h) / 1.2);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const easeOutBack = (t) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
const clock = new THREE.Clock();

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  const k = 1 - Math.exp(-dt * 6);

  const cur = state.current;
  if (cur) {
    stepLook(cur, k);
    if (cur.anim.mode === 'explode' && cur.anim.t < 1) {
      cur.anim.t = Math.min(1, cur.anim.t + dt / ENTER_TIME);
      cur.explode.t = 1 - cur.anim.t;
      setOpacity(cur, Math.min(1, cur.anim.t * 1.6));
      applyExplode(cur);
    } else if (cur.parts && cur.explode.t !== cur.explode.target) {
      const step = dt / EXPLODE_TIME;
      cur.explode.t = cur.explode.target ? Math.min(1, cur.explode.t + step) : Math.max(0, cur.explode.t - step);
      applyExplode(cur);
    }
    if (cur.anim.mode === 'scale' && cur.anim.t < 1) {
      cur.anim.t = Math.min(1, cur.anim.t + dt / 0.7);
      cur.pivot.scale.setScalar(Math.max(0.001, easeOutBack(cur.anim.t)));
    }
    const d = cur.doors;
    if (d && d.t !== d.target) {
      const step = dt / DOOR_TIME;
      setDoors(d, d.target ? Math.min(1, d.t + step) : Math.max(0, d.t - step));
    }
  }
  state.leaving = state.leaving.filter((e) => {
    if (e.anim.mode === 'explode') {
      e.anim.t = Math.min(1, e.anim.t + dt / LEAVE_TIME);
      e.explode.t = e.anim.from + (1 - e.anim.from) * e.anim.t;
      setOpacity(e, 1 - Math.min(1, e.anim.t * 1.25));
      applyExplode(e);
    } else {
      e.anim.t = Math.min(1, e.anim.t + dt / 0.35);
      e.pivot.scale.setScalar(Math.max(0.001, 1 - e.anim.t ** 3));
    }
    if (e.anim.t >= 1) {
      scene.remove(e.pivot);
      if (e.parts) {
        e.explode.t = e.explode.target = 0;
        applyExplode(e);
        setOpacity(e, 1);
      }
      if (e.doors) { e.doors.target = 0; setDoors(e.doors, 0); }
      return false;
    }
    return true;
  });

  if (camTween) {
    camTween.t = Math.min(1, camTween.t + dt / camTween.dur);
    const e = easeInOutCubic(camTween.t);
    camera.position.lerpVectors(camTween.fromPos, camTween.toPos, e);
    controls.target.lerpVectors(camTween.fromTarget, camTween.toTarget, e);
    if (camTween.fromFov !== camTween.toFov) {
      camera.fov = THREE.MathUtils.lerp(camTween.fromFov, camTween.toFov, e);
      camera.updateProjectionMatrix();
    }
    if (camTween.t >= 1) camTween = null;
  }
  controls.update(dt);
  if (cur) updateHotspots(cur);
  renderer.render(scene, camera);
});

selectCar(0);
