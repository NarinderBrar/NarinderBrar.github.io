// One WebGL renderer, many "views". Each view owns a scene + camera and is drawn into the
// screen rectangle of its placeholder element (scissor), so the page can have several 3D
// scenes for the cost of a single context.
import * as THREE from 'three';

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.mobile = matchMedia('(max-width: 760px)').matches;
    // weak hardware (under 4 GB memory or under 4 cores, where the browser reports it): fewer
    // particles in the hero and a lower render resolution
    const mem = navigator.deviceMemory, cores = navigator.hardwareConcurrency;
    this.lowPower = (mem !== undefined && mem < 4) || (cores !== undefined && cores < 4);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.lowPower ? 1.25 : this.mobile ? 1.5 : 1.75));
    this.views = [];
    this.clock = new THREE.Clock();
    this.running = false;
    this._resize = this.resize.bind(this);
    addEventListener('resize', this._resize);
    document.addEventListener('visibilitychange', () => (document.hidden ? this.stop() : this.start()));
    this.resize();
  }

  add(view) {
    this.views.push(view);
    view.init?.(this);
    view.resize?.(view.el.clientWidth, view.el.clientHeight);
    return view;
  }

  resize() {
    const w = document.documentElement.clientWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    for (const v of this.views) v.resize?.(v.el.clientWidth, v.el.clientHeight);
  }

  start() {
    if (this.running) return;
    this.running = true;
    // first start: compile every view's shaders in the background (KHR_parallel_shader_compile)
    // instead of stalling the main thread on the first frame of each view
    if (!this.compiled) {
      this.compiled = Promise.all(this.views.map((v) => this.renderer.compileAsync(v.scene, v.camera)))
        .catch(() => {}).then(() => { this.running = false; this.start(); });
      return;
    }
    this.clock.getDelta();
    const loop = () => {
      if (!this.running) return;
      this.frame();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  stop() { this.running = false; }

  frame() {
    const r = this.renderer;
    const dt = Math.min(this.clock.getDelta(), 1 / 20);
    const t = this.clock.elapsedTime;
    const H = innerHeight;
    const shown = [];
    for (const v of this.views) {
      const rect = v.el.getBoundingClientRect();
      v.visible = rect.bottom > 0 && rect.top < H && rect.width > 0 && rect.height > 0;
      if (v.visible) shown.push([v, rect]);
    }
    // nothing 3D on screen (e.g. reading the CV sections): clear once, then skip all GPU work
    if (!shown.length && this.idleCleared) return;
    this.idleCleared = !shown.length;
    r.setScissorTest(false);
    r.clear();
    r.setScissorTest(true);
    for (const [v, rect] of shown) {
      if (v._w !== rect.width || v._h !== rect.height) {
        v._w = rect.width; v._h = rect.height;
        v.resize?.(rect.width, rect.height);
      }
      v.update?.(dt, t, rect);
      const y = H - rect.bottom;
      r.setViewport(rect.left, y, rect.width, rect.height);
      r.setScissor(rect.left, y, rect.width, rect.height);
      r.render(v.scene, v.camera);
    }
  }
}

// 0..1 progress of a tall scroll section (sticky scrollytelling)
export function sectionProgress(section) {
  const r = section.getBoundingClientRect();
  const total = r.height - innerHeight;
  return total <= 0 ? 0 : THREE.MathUtils.clamp(-r.top / total, 0, 1);
}
