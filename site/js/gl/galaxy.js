// "Work universe": every project is a card, clustered by discipline. Drag to orbit, hover to
// preview, click to open. Filters dim non-matching cards and fly the camera to a cluster.
import * as THREE from 'three';

const CW = 400, CH = 300; // card canvas size (4:3)
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const DEPTH_FLOOR = 0.045, PICK_OPACITY = 0.2;

// Fade along the camera's viewing axis, adapting to both the overview and a focused cluster.
function depthOpacity(depth, near, far) {
  return THREE.MathUtils.lerp(1, DEPTH_FLOOR, THREE.MathUtils.smoothstep(depth, near, far));
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function drawCard(ctx, p, color, img) {
  ctx.clearRect(0, 0, CW, CH);
  ctx.save();
  roundRect(ctx, 2, 2, CW - 4, CH - 4, 18); ctx.clip();
  ctx.fillStyle = '#0d1017'; ctx.fillRect(0, 0, CW, CH);
  const ih = CH - 64;
  if (img) {
    const s = (p.imageFit === 'contain' ? Math.min : Math.max)(CW / img.width, ih / img.height);
    ctx.drawImage(img, (CW - img.width * s) / 2, (ih - img.height * s) / 2, img.width * s, img.height * s);
  } else {
    // procedural cover: category-tinted blueprint grid + monogram
    const g = ctx.createLinearGradient(0, 0, CW, ih);
    g.addColorStop(0, color + '55'); g.addColorStop(1, '#0d1017');
    ctx.fillStyle = g; ctx.fillRect(0, 0, CW, ih);
    ctx.strokeStyle = color + '22'; ctx.lineWidth = 1;
    for (let x = 0; x < CW; x += 20) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ih); ctx.stroke(); }
    for (let y = 0; y < ih; y += 20) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(CW, y); ctx.stroke(); }
    ctx.fillStyle = color; ctx.globalAlpha = 0.85;
    ctx.font = '700 84px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const mono = p.title.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
    ctx.fillText(mono, CW / 2, ih / 2 - 10);
    ctx.globalAlpha = 0.7; ctx.font = '500 15px "JetBrains Mono", monospace'; ctx.fillStyle = '#cfd6e6';
    ctx.fillText((p.stack || []).slice(0, 3).join(' · '), CW / 2, ih / 2 + 52);
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = '#0d1017'; ctx.fillRect(0, ih, CW, 64);
  ctx.fillStyle = color; ctx.fillRect(0, ih, CW, 3);
  ctx.fillStyle = '#f2f4f8'; ctx.font = '700 24px Inter, system-ui, sans-serif';
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  let title = p.title;
  while (ctx.measureText(title).width > CW - 40 && title.length > 4) title = title.slice(0, -2);
  if (title !== p.title) title += '…';
  ctx.fillText(title, 20, ih + 33);
  ctx.restore();
  roundRect(ctx, 2, 2, CW - 4, CH - 4, 18);
  ctx.strokeStyle = color + (p.featured ? 'ff' : '88'); ctx.lineWidth = p.featured ? 4 : 2; ctx.stroke();
}

function labelSprite(text, color) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const title = text.toUpperCase(), font = '600 40px "JetBrains Mono", monospace';
  ctx.font = font;
  const tw = Math.ceil(ctx.measureText(title).width) + 40;
  // Keep padding around the entire label; long names need a wider texture and sprite.
  c.width = Math.max(512, tw + 12); c.height = 96;
  ctx.font = font; // resizing the canvas resets its drawing state
  ctx.fillStyle = '#07080bcc'; roundRect(ctx, c.width / 2 - tw / 2, 18, tw, 60, 30); ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(title, c.width / 2, 48);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, toneMapped: false }));
  s.scale.set(3.6 * c.width / 512, 0.675, 1);
  return s;
}

export class GalaxyView {
  constructor(el, { projects, categories, thumbs, onSelect, onHover }) {
    Object.assign(this, { el, projects, categories, thumbs, onSelect, onHover });
    this.cards = [];
    this.clusters = {};
    this.sph = { r: 22, theta: 0.6, phi: 1.15 };
    this.goal = { r: 22, theta: 0.6, phi: 1.15, target: new THREE.Vector3() };
    this.target = new THREE.Vector3();
    this.idle = 0;
    this.ray = new THREE.Raycaster();
    this.ndc = new THREE.Vector2(-9, -9);
    this.hovered = null;
    this.depthPoint = new THREE.Vector3();
  }

  init(stage) {
    this.renderer = stage.renderer;
    const scene = (this.scene = new THREE.Scene());
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
    const cats = Object.keys(this.categories);
    const R = 10.5;
    const lineGeoPos = [], lineGeoCol = [];
    // thumbnails (~2.5 MB) load only when the universe is about to scroll into view
    const pendingThumbs = [];
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      for (const load of pendingThumbs.splice(0)) load();
    }, { rootMargin: '150% 0px' });
    io.observe(this.el);

    cats.forEach((key, ci) => {
      const cat = this.categories[key];
      const col = new THREE.Color(cat.color);
      const a = (ci / cats.length) * Math.PI * 2;
      const center = new THREE.Vector3(Math.cos(a) * R, (ci % 2 ? 1.6 : -1.6), Math.sin(a) * R);
      const items = this.projects.filter((p) => p.cat === key);
      const cr = 1.6 + Math.sqrt(items.length) * 0.78;
      this.clusters[key] = { center, radius: cr, color: col, opacity: 1, goalOpacity: 1 };

      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 1),
        new THREE.MeshBasicMaterial({ color: col, wireframe: true, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }));
      core.position.copy(center);
      core.userData.spin = 0.3 + ci * 0.05;
      scene.add(core);
      this.clusters[key].core = core;

      const label = labelSprite(cat.label, cat.color);
      label.position.copy(center).add(new THREE.Vector3(0, 0.95, 0));
      label.renderOrder = 10;
      scene.add(label);
      this.clusters[key].label = label;

      // featured first so they sit nearest the cluster's front
      items.sort((x, y) => (y.featured ? 1 : 0) - (x.featured ? 1 : 0));
      items.forEach((p, i) => {
        // fibonacci sphere, squashed vertically
        const y = 1 - ((i + 0.5) / items.length) * 2;
        const rr = Math.sqrt(1 - y * y);
        const th = i * GOLDEN + ci;
        const pos = new THREE.Vector3(Math.cos(th) * rr * cr, y * cr * 0.62, Math.sin(th) * rr * cr).add(center);

        const canvas = document.createElement('canvas');
        canvas.width = CW; canvas.height = CH;
        const ctx = canvas.getContext('2d');
        drawCard(ctx, p, cat.color, null);
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        if (this.thumbs.has(p.id)) {
          pendingThumbs.push(() => {
            const img = new Image();
            img.decoding = 'async';
            img.onload = () => { drawCard(ctx, p, cat.color, img); tex.needsUpdate = true; };
            img.src = p.thumb || `site/img/thumbs/${p.id}.jpg`;
          });
        }
        const scale = p.featured ? 1.55 : 1;
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.2),
          new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
        mesh.position.copy(pos);
        mesh.scale.setScalar(scale);
        mesh.userData = { project: p, base: scale, opacity: 1, goalOpacity: 1, hover: 0, phase: Math.random() * 6.28 };
        scene.add(mesh);
        this.cards.push(mesh);

        lineGeoPos.push(center.x, center.y, center.z, pos.x, pos.y, pos.z);
        lineGeoCol.push(col.r, col.g, col.b, col.r * 0.2, col.g * 0.2, col.b * 0.2);
      });
    });

    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lineGeoPos, 3));
    lg.setAttribute('color', new THREE.Float32BufferAttribute(lineGeoCol, 3));
    lg.setAttribute('aDepthOpacity', new THREE.BufferAttribute(new Float32Array(lineGeoPos.length / 3).fill(1), 1).setUsage(THREE.DynamicDrawUsage));
    const lineMaterial = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, opacity: 0.45, toneMapped: false });
    // Each connection fades independently, keeping all connections in a single draw call.
    lineMaterial.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aDepthOpacity; varying float vDepthOpacity;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDepthOpacity = aDepthOpacity;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vDepthOpacity;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vDepthOpacity;');
    };
    this.lines = new THREE.LineSegments(lg, lineMaterial);
    scene.add(this.lines);

    // starfield
    const S = 1500, sp = new Float32Array(S * 3);
    for (let i = 0; i < S; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(40 + Math.random() * 50);
      v.toArray(sp, i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x8090b0, size: 0.12, transparent: true, opacity: 0.7 })));

    this.bindInput();
  }

  bindInput() {
    const el = this.el;
    let down = null;
    el.addEventListener('pointerdown', (e) => {
      const r = el.getBoundingClientRect();
      this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      down = { x: e.clientX, y: e.clientY, moved: 0, type: e.pointerType };
      if (e.pointerType === 'mouse') el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
      if (down) {
        const dx = e.movementX || 0, dy = e.movementY || 0;
        down.moved += Math.abs(dx) + Math.abs(dy);
        this.goal.theta -= dx * 0.005;
        if (down.type === 'mouse') this.goal.phi = THREE.MathUtils.clamp(this.goal.phi - dy * 0.004, 0.35, 2.6);
        this.idle = 0;
      }
    });
    const up = (e) => {
      if (down && down.moved < 6) this.click();
      down = null;
      if (el.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', () => (down = null));
    el.addEventListener('pointerleave', () => { this.ndc.set(-9, -9); if (!down) this.setHover(null); });
  }

  pick() {
    this.ray.setFromCamera(this.ndc, this.camera);
    const hits = this.ray.intersectObjects(this.cards.filter((c) => c.visible && c.userData.goalOpacity > 0.5 && c.material.opacity >= PICK_OPACITY), false);
    return hits[0]?.object || null;
  }

  click() {
    const card = this.pick();
    if (!card) return;
    this.focusCard(card);
    this.onSelect?.(card.userData.project);
  }

  setHover(card) {
    if (card === this.hovered) return;
    this.hovered = card;
    this.el.style.cursor = card ? 'pointer' : 'grab';
    this.onHover?.(card ? card.userData.project : null, this.mouse);
  }

  focusCard(card) {
    this.goal.target.copy(card.position);
    this.goal.r = 7;
    const d = card.position.clone().sub(this.clusters[card.userData.project.cat].center);
    this.goal.theta = Math.atan2(d.x, d.z);
    this.idle = -6;
  }

  focusCategory(key) {
    if (!key) {
      this.goal.target.set(0, 0, 0); this.goal.r = 22; this.goal.phi = 1.15;
      return;
    }
    const c = this.clusters[key];
    this.goal.target.copy(c.center);
    this.goal.r = c.radius * 2.6 + 4;
    this.goal.theta = Math.atan2(c.center.x, c.center.z);
    this.goal.phi = 1.3;
    this.idle = -4;
  }

  setFilter(fn) {
    for (const c of this.cards) c.userData.goalOpacity = fn(c.userData.project) ? 1 : 0.07;
    for (const key in this.clusters) {
      this.clusters[key].goalOpacity = this.cards.some(c => c.userData.project.cat === key && c.userData.goalOpacity > 0.5) ? 1 : 0.07;
    }
  }

  resize(w, h) {
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.8 ? 62 : 45;
    this.camera.updateProjectionMatrix();
  }

  update(dt, t) {
    this.idle += dt;
    if (this.idle > 3) this.goal.theta += dt * 0.05; // slow drift when idle
    const k = Math.min(1, dt * 3.5);
    this.sph.r += (this.goal.r - this.sph.r) * k;
    this.sph.theta += (this.goal.theta - this.sph.theta) * k;
    this.sph.phi += (this.goal.phi - this.sph.phi) * k;
    this.target.lerp(this.goal.target, k);
    const { r, theta, phi } = this.sph;
    this.camera.position.set(
      this.target.x + r * Math.sin(phi) * Math.sin(theta),
      this.target.y + r * Math.cos(phi),
      this.target.z + r * Math.sin(phi) * Math.cos(theta));
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();

    const viewDepth = p => -this.depthPoint.copy(p).applyMatrix4(this.camera.matrixWorldInverse).z;
    let nearest = Infinity, farthest = -Infinity;
    // Fit the fade range to matching projects, so a filtered category still has a clear front.
    for (const c of this.cards) {
      if (c.userData.goalOpacity < 0.5) continue;
      const depth = viewDepth(c.position);
      if (depth <= this.camera.near) continue;
      nearest = Math.min(nearest, depth); farthest = Math.max(farthest, depth);
    }
    if (!Number.isFinite(nearest)) { nearest = r - 8; farthest = r + 8; }
    const span = Math.max(1, farthest - nearest);
    const fadeNear = nearest + span * 0.22, fadeFar = nearest + span * 0.82;
    for (const key in this.clusters) {
      const cluster = this.clusters[key];
      cluster.opacity += (cluster.goalOpacity - cluster.opacity) * Math.min(1, dt * 6);
      cluster.depthOpacity = depthOpacity(viewDepth(cluster.center), fadeNear, fadeFar);
      cluster.core.material.opacity = 0.8 * cluster.opacity * cluster.depthOpacity;
      cluster.label.material.opacity = cluster.opacity * cluster.depthOpacity;
    }
    const q = this.camera.quaternion;
    const lineOpacity = this.lines.geometry.attributes.aDepthOpacity;
    for (let i = 0; i < this.cards.length; i++) {
      const c = this.cards[i];
      const u = c.userData;
      u.opacity += (u.goalOpacity - u.opacity) * Math.min(1, dt * 6);
      c.material.opacity = u.opacity * depthOpacity(viewDepth(c.position), fadeNear, fadeFar);
      c.visible = c.material.opacity > 0.02;
      c.quaternion.copy(q);
      c.position.y += Math.sin(t * 0.8 + u.phase) * 0.0016;
      c.updateMatrixWorld();
      const cluster = this.clusters[u.project.cat];
      lineOpacity.setX(i * 2, u.opacity * cluster.depthOpacity);
      lineOpacity.setX(i * 2 + 1, c.material.opacity);
    }
    lineOpacity.needsUpdate = true;
    this.setHover(this.pick());
    for (const c of this.cards) {
      const u = c.userData;
      u.hover += ((c === this.hovered ? 1 : 0) - u.hover) * Math.min(1, dt * 10);
      c.scale.setScalar(u.base * (1 + u.hover * 0.25));
    }
    for (const key in this.clusters) {
      const core = this.clusters[key].core;
      core.rotation.y += dt * core.userData.spin;
      core.rotation.x += dt * 0.1;
    }
  }
}
