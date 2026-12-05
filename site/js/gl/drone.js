// LiDAR survey drone for the Robotics stage: a glowing wireframe quadcopter with spinning rotors,
// a sensor puck underneath, its TF axes, a fan of LiDAR rays (positions and colours filled in by
// HeroView each frame) and a fading trail of its flight path.
import * as THREE from 'three';

const glowTexture = () => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,0.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
};

// Google's Turbo colour map (polynomial fit), 0..1 -> [r, g, b]; the same as turbo() in the hero shader
export function turbo(x) {
  x = Math.min(1, Math.max(0, x));
  const x2 = x * x, x3 = x2 * x, x4 = x2 * x2, x5 = x4 * x;
  const c = (a, b, c2, d, e, f) => Math.min(1, Math.max(0, a + b * x + c2 * x2 + d * x3 + e * x4 + f * x5));
  return [
    c(0.13572138, 4.61539260, -42.66032258, 132.13108234, -152.94239396, 59.28637943),
    c(0.09140261, 2.19418839, 4.84296658, -14.18503333, 4.27729857, 2.82956604),
    c(0.10667330, 12.64194608, -60.58204836, 110.36276771, -89.90310912, 27.34824973),
  ];
}

export function buildDrone(maxRays = 120) {
  const root = new THREE.Group();
  const mats = []; // [material, base opacity] (faded with the stage)
  const mat = (M, o, opts) => { const m = new M({ transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending, ...opts }); mats.push([m, o]); return m; };
  const wire = mat(THREE.LineBasicMaterial, 0.95, { color: 0xdff6ff });
  const dim = mat(THREE.LineBasicMaterial, 0.35, { color: 0x9fdcff });
  const cyan = mat(THREE.LineBasicMaterial, 1.0, { color: 0x5fe0ff });
  const edges = (geo, m = wire) => { const l = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), m); root.add(l); return l; };
  const lines = (pts, m = wire) => { const l = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)), m); root.add(l); return l; };

  // body: low shell, top canopy, GPS mast
  edges(new THREE.BoxGeometry(0.2, 0.045, 0.13));
  edges(new THREE.CylinderGeometry(0.045, 0.06, 0.035, 6).translate(0, 0.04, 0));
  lines([0, 0.058, 0, 0, 0.1, 0], dim);

  // arms, motors, rotors (blades spin, discs give the motion blur)
  const arms = [], rotors = [];
  const disc = mat(THREE.MeshBasicMaterial, 0.07, { color: 0x9fdcff, side: THREE.DoubleSide });
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const ax = sx * 0.19, az = sz * 0.16;
    arms.push(sx * 0.07, 0, sz * 0.045, ax, 0, az, sx * 0.07, -0.012, sz * 0.045, ax, -0.006, az);
    edges(new THREE.CylinderGeometry(0.019, 0.019, 0.035, 8).translate(ax, 0.008, az));
    const blade = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(
      [-0.078, 0, 0, 0.078, 0, 0, -0.078, 0, 0, -0.06, 0, 0.01, 0.078, 0, 0, 0.06, 0, -0.01], 3)), wire);
    blade.position.set(ax, 0.03, az); root.add(blade); rotors.push([blade, sx * sz]);
    const ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(
      Array.from({ length: 40 }, (_, k) => new THREE.Vector3(Math.cos((k / 40) * 6.283) * 0.082, 0, Math.sin((k / 40) * 6.283) * 0.082))), dim);
    ring.position.set(ax, 0.03, az); root.add(ring);
    const d = new THREE.Mesh(new THREE.CircleGeometry(0.082, 28).rotateX(-Math.PI / 2), disc);
    d.position.set(ax, 0.03, az); root.add(d);
  }
  lines(arms);
  // landing skids
  lines([
    0.06, -0.022, 0.05, 0.075, -0.09, 0.065, -0.06, -0.022, 0.05, -0.075, -0.09, 0.065,
    0.06, -0.022, -0.05, 0.075, -0.09, -0.065, -0.06, -0.022, -0.05, -0.075, -0.09, -0.065,
    0.075, -0.09, 0.09, 0.075, -0.09, -0.09, -0.075, -0.09, 0.09, -0.075, -0.09, -0.09,
  ], dim);

  // LiDAR puck + its glow
  edges(new THREE.CylinderGeometry(0.03, 0.03, 0.036, 12).translate(0, -0.042, 0), cyan);
  const tex = glowTexture();
  const glowMat = mat(THREE.SpriteMaterial, 1.0, { map: tex, color: 0x7fe8ff });
  const glow = new THREE.Sprite(glowMat); glow.scale.setScalar(0.16); glow.position.set(0, -0.05, 0); root.add(glow);
  // nav lights: red port / green starboard, white strobe
  const led = (color, x, z) => { const m = mat(THREE.SpriteMaterial, 1.0, { map: tex, color }); const s = new THREE.Sprite(m); s.scale.setScalar(0.06); s.position.set(x, 0, z); root.add(s); return m; };
  const red = led(0xff3b3b, -0.19, 0.16), green = led(0x3bff7a, 0.19, 0.16), strobe = led(0xffffff, 0, -0.08);

  // LiDAR rays: segment i goes sensor -> hit point; colour fades in toward the hit (the return)
  const rp = new Float32Array(maxRays * 6), rc = new Float32Array(maxRays * 6);
  for (let i = 0; i < maxRays; i++) { rc.set([0.05, 0.15, 0.2], i * 6); rc.set([0.25, 0.55, 0.62], i * 6 + 3); }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.BufferAttribute(rp, 3).setUsage(THREE.DynamicDrawUsage));
  rg.setAttribute('color', new THREE.BufferAttribute(rc, 3));
  const rayMat = mat(THREE.LineBasicMaterial, 0.6, { vertexColors: true });
  const rays = new THREE.LineSegments(rg, rayMat);
  rays.frustumCulled = false;

  // TF axes (x red, y green, z blue), as a robotics viewer draws a robot's frame
  const axG = new THREE.BufferGeometry();
  axG.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.16, 0, 0, 0, 0, 0, 0, 0.16, 0, 0, 0, 0, 0, 0, 0.16], 3));
  axG.setAttribute('color', new THREE.Float32BufferAttribute([1, 0.2, 0.2, 1, 0.2, 0.2, 0.2, 1, 0.35, 0.2, 1, 0.35, 0.25, 0.5, 1, 0.25, 0.5, 1], 3));
  root.add(new THREE.LineSegments(axG, mat(THREE.LineBasicMaterial, 0.9, { vertexColors: true })));

  // flight-path trail (group space): newest point first, fading to nothing
  const TRAIL = 140, tp = new Float32Array(TRAIL * 3), tc = new Float32Array(TRAIL * 3);
  for (let i = 0; i < TRAIL; i++) {
    const f = Math.pow(1 - i / (TRAIL - 1), 1.6), [r, g, b] = turbo(0.95 - 0.75 * (i / TRAIL));
    tc.set([r * f, g * f, b * f], i * 3);
  }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.BufferAttribute(tp, 3).setUsage(THREE.DynamicDrawUsage));
  tg.setAttribute('color', new THREE.BufferAttribute(tc, 3));
  const trail = new THREE.Line(tg, mat(THREE.LineBasicMaterial, 0.9, { vertexColors: true }));
  trail.frustumCulled = false;
  let trailT = 0, trailInit = false;
  const pushTrail = (p, dt) => {
    if (!trailInit) { for (let i = 0; i < TRAIL; i++) tp.set([p.x, p.y, p.z], i * 3); trailInit = true; }
    trailT += dt;
    if (trailT > 0.06) { trailT = 0; tp.copyWithin(3, 0, (TRAIL - 1) * 3); }
    tp[0] = p.x; tp[1] = p.y; tp[2] = p.z;
    tg.attributes.position.needsUpdate = true;
  };

  root.scale.setScalar(1.35);

  const update = (t, vis) => {
    for (const [m, o] of mats) m.opacity = o * vis;
    for (const [b, dir] of rotors) b.rotation.y = t * 38 * dir;
    red.opacity = green.opacity = vis * (0.75 + 0.25 * Math.sin(t * 3));
    strobe.opacity = vis * (Math.sin(t * 6.3) > 0.93 ? 1 : 0.08);
    glowMat.opacity = vis * (0.75 + 0.25 * Math.sin(t * 31));
  };
  return { root, rays, rayPos: rp, rayCol: rc, trail, pushTrail, update, sensorOffset: -0.05 * 1.35 };
}
