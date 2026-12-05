// Career path as a Catmull-Rom tube (a nod to the old OpenGL Catmull-Rom project).
// Scroll moves the camera along the curve from 2009 to today.
import * as THREE from 'three';

export class TimelineView {
  constructor(el, { stops }) {
    this.el = el;
    this.stops = stops; // oldest → newest
    this.progress = 0;
    this.smooth = 0;
    this.onActive = null;
    this.active = -1;
  }

  init() {
    const scene = (this.scene = new THREE.Scene());
    scene.fog = new THREE.Fog(0x07080b, 14, 40);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 120);
    const n = this.stops.length;
    const pts = [];
    for (let i = 0; i < n; i++) pts.push(new THREE.Vector3(Math.sin(i * 1.7) * 3.2, Math.cos(i * 1.1) * 1.4, -i * 8));
    // lead-in and lead-out so the ends curve nicely
    pts.unshift(pts[0].clone().add(new THREE.Vector3(-2, -1, 6)));
    pts.push(pts[pts.length - 1].clone().add(new THREE.Vector3(2, 1, -6)));
    const curve = (this.curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5));

    // arc-length parameter of each stop
    this.stopU = [];
    for (let i = 1; i <= n; i++) {
      const target = pts[i];
      let best = 0, bd = Infinity;
      for (let k = 0; k <= 800; k++) {
        const d = curve.getPointAt(k / 800).distanceToSquared(target);
        if (d < bd) { bd = d; best = k / 800; }
      }
      this.stopU.push(best);
    }

    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 400, 0.045, 8, false),
      new THREE.MeshBasicMaterial({ color: 0xff6b3d, toneMapped: false }));
    scene.add(tube);
    const halo = new THREE.Mesh(new THREE.TubeGeometry(curve, 400, 0.16, 8, false),
      new THREE.MeshBasicMaterial({ color: 0xff6b3d, transparent: true, opacity: 0.12, depthWrite: false, toneMapped: false }));
    scene.add(halo);

    this.nodes = this.stopU.map((u, i) => {
      const g = new THREE.Group();
      g.position.copy(curve.getPointAt(u));
      const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1),
        new THREE.MeshBasicMaterial({ color: 0x3dd6ff, wireframe: true, transparent: true, opacity: 0.7, toneMapped: false }));
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
      g.add(shell, core);
      g.add(this.label(this.stops[i].org.split(',')[0].replace('Immersive & Interactive Tech Lab', 'IITL'), '#ffffff', 1.5, 34));
      g.add(this.label(this.stops[i].years, '#9fb0cc', 1.05));
      scene.add(g);
      return { g, shell, core };
    });

    // packets flowing along the path
    const P = 260;
    this.packetSeed = new Float32Array(P).map(() => Math.random());
    this.packetGeo = new THREE.BufferGeometry();
    this.packetGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P * 3), 3));
    scene.add(new THREE.Points(this.packetGeo, new THREE.PointsMaterial({ color: 0xffc29e, size: 0.05, transparent: true, opacity: 0.9, toneMapped: false })));

    // stars
    const S = 900, sp = new Float32Array(S * 3);
    for (let i = 0; i < S; i++) { sp[i * 3] = (Math.random() - 0.5) * 60; sp[i * 3 + 1] = (Math.random() - 0.5) * 30; sp[i * 3 + 2] = 10 - Math.random() * 60; }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x55607a, size: 0.06 })));
  }

  label(text, color, y, px = 26) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 64;
    const ctx = c.getContext('2d');
    ctx.font = `600 ${px}px "JetBrains Mono", monospace`;
    ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 32);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
    s.scale.set(3.2, 0.4, 1);
    s.position.y = y;
    return s;
  }

  setProgress(p) { this.progress = p; }

  resize(w, h) {
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.8 ? 68 : 50;
    this.camera.updateProjectionMatrix();
  }

  update(dt, t) {
    this.smooth += (this.progress - this.smooth) * Math.min(1, dt * 5);
    const u0 = this.stopU[0], u1 = this.stopU[this.stopU.length - 1];
    const u = u0 + (u1 - u0) * this.smooth;
    const p = this.curve.getPointAt(u);
    const ahead = this.curve.getPointAt(Math.min(u + 0.03, 1));
    const far = this.camera.aspect < 1.1 ? 1.3 : 1;
    this.camera.position.set(p.x + 5.5 * far, p.y + 3.2 * far, p.z + 10.5 * far);
    this.camera.lookAt(ahead.x * 0.5 + p.x * 0.5, p.y + 0.4, p.z - 2.5);

    let nearest = 0, nd = Infinity;
    this.stopU.forEach((su, i) => { const d = Math.abs(su - u); if (d < nd) { nd = d; nearest = i; } });
    this.nodes.forEach((n, i) => {
      const on = i === nearest ? 1 : 0;
      n.g.scale.lerp(new THREE.Vector3().setScalar(1 + on * 0.5), Math.min(1, dt * 6));
      n.shell.rotation.y += dt * (0.4 + on);
      n.shell.rotation.x += dt * 0.2;
      n.shell.material.color.set(on ? 0xff6b3d : 0x3dd6ff);
    });
    if (nearest !== this.active) { this.active = nearest; this.onActive?.(nearest); }

    const pos = this.packetGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const pu = (this.packetSeed[i] + t * 0.02 * (0.5 + this.packetSeed[i])) % 1;
      const q = this.curve.getPointAt(pu);
      pos.setXYZ(i, q.x + Math.sin(i) * 0.06, q.y + Math.cos(i * 1.3) * 0.06, q.z);
    }
    pos.needsUpdate = true;
  }
}
