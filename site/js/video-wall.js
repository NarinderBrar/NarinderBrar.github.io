// Curved "arch" video gallery: thumbnails sit on the inside of a sphere segment
// that wraps around the viewer. Rotating the scene sweeps columns past the camera.

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const DEG = 180 / Math.PI;

export function videoWallLayout(videos, viewHeight = 640) {
  const rows = videos.length >= 9 ? 3 : videos.length >= 4 ? 2 : 1;
  const columns = Math.max(1, Math.ceil(videos.length / rows));
  const cardHeight = clamp(Math.round((viewHeight - 150) / 3.6), 96, 188);
  const cardWidth = Math.round(cardHeight * 16 / 9);
  const radius = Math.max(760, cardWidth * 3.4);
  const colStep = (cardWidth + 26) / radius * DEG;
  const rowStep = (cardHeight + 22) / radius * DEG;
  const mid = (rows - 1) / 2;
  const nodes = videos.map((video, i) => {
    const column = Math.floor(i / rows), row = i % rows;
    return { video, index: i, column, row, yaw: -column * colStep, pitch: (row - mid) * rowStep };
  });
  return { rows, columns, cardWidth, cardHeight, radius, colStep, rowStep, mid, nodes, maxOffset: columns - 1 };
}

const REST_VIEW = { zoomLevel: 1, pitch: 0, sway: 0 };

export class VideoWall {
  constructor(el, { onSelect }) {
    this.el = el; this.onSelect = onSelect;
    this.videos = []; this.selectedId = null; this.layout = null; this.cards = [];
    this.offset = 0; Object.assign(this, REST_VIEW);
    this.goal = { offset: 0, ...REST_VIEW };
    this.active = false; this.inView = true; this.frame = null; this.lastTime = 0;
    this.pointerX = null; this.hovering = false; this.idleAt = 0; this.drift = 1;
    this.motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
    this.tick = this.tick.bind(this);

    const deco = (cls) => { const d = document.createElement('div'); d.className = cls; d.setAttribute('aria-hidden', 'true'); this.el.append(d); return d; };
    deco('video-wall-glow');
    deco('video-wall-floor');
    this.scene = document.createElement('div'); this.scene.className = 'video-wall-scene';
    this.el.append(this.scene);
    deco('video-wall-scan');
    deco('video-wall-hud');
    this.readout = deco('video-wall-readout');

    this.bindInput();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(el);
    new IntersectionObserver(([entry]) => { this.inView = entry.isIntersecting; this.animate(); }).observe(el);
    // Thumbnails get their src only when the wall is near: the 3D transforms give some cards huge
    // projected boxes, so the browser's own loading="lazy" would fetch all of them at page load.
    this.near = false;
    const nearIO = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      nearIO.disconnect(); this.near = true; this.loadThumbs();
    }, { rootMargin: '150% 0px' });
    nearIO.observe(el);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.cancelMotion(); else this.animate(); });
    this.motionPreference.addEventListener('change', () => this.animate());
  }

  render(videos, selectedId) {
    this.videos = videos; this.selectedId = selectedId;
    this.build();
    this.reset(true);
  }

  build() {
    this.cancelMotion();
    this.layout = videoWallLayout(this.videos, this.el.clientHeight || 640);
    const { cardWidth: w, cardHeight: h, radius: R, rows, columns, colStep, rowStep, mid } = this.layout;
    this.el.style.setProperty('--wall-perspective', `${Math.round(R * 0.92)}px`);
    this.scene.replaceChildren();
    this.cards = [];
    for (const node of this.layout.nodes) {
      const video = node.video;
      const card = document.createElement('button');
      card.type = 'button'; card.className = 'video-wall-node';
      card.dataset.video = video.id; card.title = video.title;
      card.style.width = `${w}px`; card.style.height = `${h}px`;
      card.style.margin = `${-h / 2}px 0 0 ${-w / 2}px`;
      card.style.transform = `rotateY(${node.yaw}deg) rotateX(${-node.pitch}deg) translateZ(calc(${-R}px + var(--pop, 0px)))`;
      card.setAttribute('aria-label', `Play ${video.title}, ${video.duration}`);
      const image = document.createElement('img'); image.dataset.src = video.thumbnail; image.alt = '';
      image.loading = 'lazy'; image.decoding = 'async'; image.width = 480; image.height = 360;
      const caption = document.createElement('span'); caption.className = 'video-wall-caption'; caption.textContent = video.title;
      const tag = document.createElement('span'); tag.className = 'video-wall-tag';
      tag.textContent = `${String(node.index + 1).padStart(2, '0')} · ${video.duration}`;
      const play = document.createElement('span'); play.className = 'video-wall-play'; play.textContent = '▶'; play.setAttribute('aria-hidden', 'true');
      card.append(image, tag, caption, play);
      card.addEventListener('click', e => {
        if (this.suppressClick) { e.preventDefault(); return; }
        this.onSelect(video);
      });
      card.addEventListener('focus', () => { if (card.matches(':focus-visible')) this.reveal(node); });
      card.addEventListener('pointerenter', () => this.showReadout(node));
      this.scene.append(card);
      this.cards.push(card);
    }
    if (this.near) this.loadThumbs();
    // Neon rails that trace the arch above and below the rows.
    const railPitch = (mid + 0.5) * rowStep + 1.2;
    for (let c = 0; c < columns; c++) {
      for (const sign of rows > 0 ? [-1, 1] : []) {
        const rail = document.createElement('span'); rail.className = 'video-wall-rail'; rail.setAttribute('aria-hidden', 'true');
        const segment = colStep / DEG * R + 1;
        rail.style.width = `${segment}px`; rail.style.marginLeft = `${-segment / 2}px`;
        rail.style.transform = `rotateY(${-c * colStep}deg) rotateX(${-sign * railPitch}deg) translateZ(${-R}px)`;
        this.scene.append(rail);
      }
    }
    this.select(this.selectedId);
  }

  loadThumbs() {
    for (const img of this.scene.querySelectorAll('img[data-src]')) { img.src = img.dataset.src; img.removeAttribute('data-src'); }
  }

  select(id) {
    this.selectedId = id;
    for (const card of this.cards) card.setAttribute('aria-pressed', String(card.dataset.video === id));
  }

  resize() {
    if (!this.layout || !this.el.clientHeight) return;
    const fresh = videoWallLayout(this.videos, this.el.clientHeight);
    if (fresh.cardHeight !== this.layout.cardHeight) { this.build(); this.animate(); }
    this.transform();
  }

  setActive(active) {
    this.active = active;
    if (active) { this.resize(); this.idleAt = performance.now() + 1500; this.animate(); }
    else { this.pointerX = null; this.cancelMotion(); }
  }

  center() { return this.layout ? this.layout.maxOffset / 2 : 0; }

  reset(instant = false) {
    this.goal = { offset: this.center(), ...REST_VIEW };
    this.pointerX = null; this.idleAt = performance.now() + 2500;
    if (instant) { Object.assign(this, this.goal); this.transform(); }
    this.animate();
  }

  zoom(factor) { this.goal.zoomLevel = clamp(this.goal.zoomLevel * factor, 0.7, 1.5); this.pause(); this.animate(); }
  scrollTo(offset) { this.goal.offset = clamp(offset, 0, this.layout.maxOffset); this.pause(); this.animate(); }
  pause(ms = 4000) { this.idleAt = performance.now() + ms; }

  reveal(node) {
    this.cancelMotion();
    this.goal.offset = node.column; this.offset = node.column;
    this.pause(); this.transform(); this.showReadout(node);
  }

  showReadout(node) {
    this.readout.textContent = `CH ${String(node.index + 1).padStart(2, '0')}/${String(this.videos.length).padStart(2, '0')} — ${node.video.title}`;
  }

  cancelMotion() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null; this.lastTime = 0;
  }

  animate() {
    if (!this.layout || !this.active || document.hidden || !this.inView) { this.cancelMotion(); return; }
    if (this.motionPreference.matches) {
      this.cancelMotion(); Object.assign(this, this.goal); this.transform(); return;
    }
    if (this.frame === null) this.frame = requestAnimationFrame(this.tick);
  }

  tick(time) {
    this.frame = null;
    if (!this.active || document.hidden || !this.inView) { this.lastTime = 0; return; }
    const dt = this.lastTime ? Math.min(0.05, (time - this.lastTime) / 1000) : 1 / 60;
    this.lastTime = time;
    // Idle drift: slowly sweep the arch back and forth while nobody is interacting.
    const idle = !this.hovering && time > this.idleAt && this.layout.maxOffset > 0;
    if (idle) {
      let next = this.goal.offset + this.drift * dt * 0.35;
      if (next >= this.layout.maxOffset || next <= 0) { this.drift *= -1; next = clamp(next, 0, this.layout.maxOffset); }
      this.goal.offset = next;
      this.goal.sway = Math.sin(time / 2200) * 1.5;
    }
    const blend = 1 - Math.exp(-8 * dt);
    let moving = idle;
    for (const key of ['offset', 'zoomLevel', 'pitch', 'sway']) {
      const delta = this.goal[key] - this[key];
      if (Math.abs(delta) > 0.0005) { this[key] += delta * blend; moving = true; }
      else this[key] = this.goal[key];
    }
    this.transform();
    if (moving) this.frame = requestAnimationFrame(this.tick);
    else this.lastTime = 0;
  }

  transform() {
    if (!this.layout) return;
    const { radius: R, colStep } = this.layout;
    // Camera sits inside the sphere; zooming moves it toward the wall.
    const back = R * (0.18 - (this.zoomLevel - 1) * 0.9);
    this.scene.style.transform = `translateZ(${(R * 0.92 - back).toFixed(1)}px) rotateX(${this.pitch.toFixed(3)}deg) rotateY(${(this.offset * colStep + this.sway).toFixed(3)}deg)`;
    let nearest = null, nearestAngle = Infinity;
    this.layout.nodes.forEach((node, i) => {
      const angle = node.yaw + this.offset * colStep;
      const a = Math.abs(angle);
      const visible = a < 92;
      const card = this.cards[i];
      card.style.opacity = visible ? (1 - 0.75 * Math.pow(a / 92, 1.6)).toFixed(3) : '0';
      card.style.pointerEvents = visible ? '' : 'none';
      card.classList.toggle('is-center', a < colStep / 2);
      const score = a + Math.abs(node.row - this.layout.mid) * 0.01;
      if (score < nearestAngle) { nearestAngle = score; nearest = node; }
    });
    if (nearest && !this.hovering) this.showReadout(nearest);
  }

  bindInput() {
    let drag = null;
    const tilt = e => {
      const r = this.el.getBoundingClientRect();
      const y = clamp((e.clientY - r.top) / r.height * 2 - 1, -1, 1);
      this.goal.pitch = y * 6;
      this.goal.sway = 0;
    };
    this.el.addEventListener('pointerenter', e => { this.pointerX = e.clientX; this.hovering = e.pointerType === 'mouse'; });
    this.el.addEventListener('pointerleave', () => {
      this.pointerX = null; this.hovering = false;
      if (drag) return;
      this.goal.pitch = 0; this.pause(2500);
      this.animate();
    });
    this.el.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('.video-wall-tools')) return;
      this.cancelMotion();
      for (const key of ['offset', 'zoomLevel', 'pitch', 'sway']) this.goal[key] = this[key];
      drag = { id: e.pointerId, x: e.clientX, distance: 0 };
      this.pointerX = e.clientX; this.suppressClick = false; this.pause();
    });
    this.el.addEventListener('pointermove', e => {
      if (!this.layout) return;
      const previousX = this.pointerX; this.pointerX = e.clientX;
      if (!drag) {
        if (e.pointerType !== 'mouse' || this.motionPreference.matches || e.target.closest('.video-wall-tools')) return;
        tilt(e);
        if (previousX !== null) {
          const travel = Math.max(600, this.el.clientWidth * 0.9);
          this.goal.offset = clamp(this.goal.offset + (e.clientX - previousX) * this.layout.maxOffset / travel, 0, this.layout.maxOffset);
        }
        this.animate(); return;
      }
      if (e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      drag.x = e.clientX; drag.distance += Math.abs(dx);
      if (drag.distance < 6) return;
      this.suppressClick = true; this.el.classList.add('dragging');
      if (!this.el.hasPointerCapture(e.pointerId)) this.el.setPointerCapture(e.pointerId);
      this.scrollTo(this.goal.offset - dx / (this.layout.cardWidth * 0.9));
    });
    const release = e => {
      if (!drag || drag.id !== e.pointerId) return;
      drag = null; this.el.classList.remove('dragging');
      if (this.el.hasPointerCapture(e.pointerId)) this.el.releasePointerCapture(e.pointerId);
      setTimeout(() => { this.suppressClick = false; }, 0);
    };
    this.el.addEventListener('pointerup', release);
    this.el.addEventListener('pointercancel', release);
    this.el.addEventListener('lostpointercapture', () => { drag = null; this.el.classList.remove('dragging'); });
    this.el.addEventListener('keydown', e => {
      if (e.target !== this.el || !this.layout) return;
      const offsets = { ArrowRight: Math.round(this.goal.offset) + 1, ArrowLeft: Math.round(this.goal.offset) - 1, Home: 0, End: this.layout.maxOffset };
      if (e.key in offsets) { e.preventDefault(); this.scrollTo(offsets[e.key]); }
    });
    this.el.addEventListener('wheel', e => {
      if (!this.layout || e.ctrlKey || e.metaKey || e.target.closest('.video-wall-tools')) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.el.clientWidth : 1;
      const previous = this.goal.offset;
      this.scrollTo(this.goal.offset + delta * unit / 260);
      if (previous !== this.goal.offset) e.preventDefault();
    }, { passive: false });
  }
}
