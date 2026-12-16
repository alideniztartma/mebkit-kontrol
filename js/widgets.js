/* MEBKİT Kontrol Merkezi - Arayüz bileşenleri: radar, joystick */
(function (MK) {
  'use strict';
  const { clamp, rad } = MK;

  /* ---------- Sonar radar ---------- */
  class Radar {
    constructor(canvas) {
      this.cv = canvas;
      this.ctx = canvas.getContext('2d');
      this.points = new Map(); // açı -> {d, t}
      this.range = 200;
      this.live = { a: 90, d: 0 };
      this.scanning = false;
      new ResizeObserver(() => this.resize()).observe(canvas);
      this.resize();
    }
    resize() {
      const r = this.cv.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      this.W = r.width || 280; this.H = r.height || 150;
      this.cv.width = this.W * dpr; this.cv.height = this.H * dpr;
      this.dpr = dpr;
    }
    addPoint(a, d) { this.points.set(Math.round(a), { d, t: performance.now() }); }
    clear() { this.points.clear(); }
    draw() {
      const c = this.ctx;
      const { W, H } = this;
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.clearRect(0, 0, W, H);
      const cx = W / 2, cy = H - 8;
      const R = Math.min(W / 2 - 10, H - 18);
      const now = performance.now();
      // halkalar
      c.lineWidth = 1;
      for (let i = 1; i <= 4; i++) {
        c.strokeStyle = `rgba(180,240,60,${i === 4 ? 0.28 : 0.12})`;
        c.beginPath(); c.arc(cx, cy, (R * i) / 4, Math.PI, 2 * Math.PI); c.stroke();
      }
      c.fillStyle = 'rgba(255,255,255,0.35)';
      c.font = '500 9px Inter, system-ui, sans-serif';
      c.textAlign = 'left';
      for (let i = 1; i <= 4; i++) c.fillText(`${(this.range * i) / 4}`, cx + (R * i) / 4 + 2, cy - 2);
      for (let a = 0; a <= 180; a += 30) {
        c.strokeStyle = 'rgba(180,240,60,0.08)';
        c.beginPath(); c.moveTo(cx, cy);
        c.lineTo(cx + R * Math.cos(rad(a)), cy - R * Math.sin(rad(a)));
        c.stroke();
      }
      // tarama noktaları
      for (const [a, p] of this.points) {
        const age = (now - p.t) / 1000;
        if (age > 30) { this.points.delete(a); continue; }
        if (!p.d) continue;
        const r = (Math.min(p.d, this.range) / this.range) * R;
        const x = cx + r * Math.cos(rad(a)), y = cy - r * Math.sin(rad(a));
        const al = clamp(1 - age / 30, 0.15, 1);
        c.fillStyle = p.d < 25 ? `rgba(255,80,110,${al})` : `rgba(255,92,160,${al})`;
        c.beginPath(); c.arc(x, y, 3.2, 0, Math.PI * 2); c.fill();
      }
      // bağlantılı kontur
      const sorted = [...this.points.entries()].filter(([, p]) => p.d).sort((a, b) => a[0] - b[0]);
      if (sorted.length > 1) {
        c.strokeStyle = 'rgba(255,92,160,0.35)';
        c.lineWidth = 1.2;
        c.beginPath();
        sorted.forEach(([a, p], i) => {
          const r = (Math.min(p.d, this.range) / this.range) * R;
          const x = cx + r * Math.cos(rad(a)), y = cy - r * Math.sin(rad(a));
          i ? c.lineTo(x, y) : c.moveTo(x, y);
        });
        c.stroke();
      }
      // canlı ışın
      const a = rad(this.live.a);
      const g = c.createLinearGradient(cx, cy, cx + R * Math.cos(a), cy - R * Math.sin(a));
      g.addColorStop(0, 'rgba(34,211,238,0.9)');
      g.addColorStop(1, 'rgba(34,211,238,0.05)');
      c.strokeStyle = g;
      c.lineWidth = 2;
      c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + R * Math.cos(a), cy - R * Math.sin(a)); c.stroke();
      // ışın kuyruğu
      c.fillStyle = 'rgba(34,211,238,0.08)';
      c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, R, -a - rad(8), -a + rad(8)); c.closePath(); c.fill();
      if (this.live.d > 0) {
        const r = (Math.min(this.live.d, this.range) / this.range) * R;
        c.fillStyle = '#22d3ee';
        c.shadowColor = '#22d3ee'; c.shadowBlur = 10;
        c.beginPath(); c.arc(cx + r * Math.cos(a), cy - r * Math.sin(a), 4, 0, Math.PI * 2); c.fill();
        c.shadowBlur = 0;
      }
      // robot
      c.fillStyle = '#b4f03c';
      c.beginPath(); c.arc(cx, cy, 4, 0, Math.PI * 2); c.fill();
    }
  }

  /* ---------- Sanal joystick ---------- */
  class Joystick extends MK.Emitter {
    constructor(el) {
      super();
      this.el = el;
      this.knob = el.querySelector('.knob');
      this.x = 0; this.y = 0; this.active = false;
      el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); this.active = true; this._move(e); });
      el.addEventListener('pointermove', (e) => { if (this.active) this._move(e); });
      const end = () => { this.active = false; this.x = 0; this.y = 0; this._render(); this.emit('change', 0, 0); };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
    }
    _move(e) {
      const r = this.el.getBoundingClientRect();
      const R = r.width / 2;
      let dx = (e.clientX - r.left - R) / (R * 0.72);
      let dy = -(e.clientY - r.top - R) / (R * 0.72);
      const m = Math.hypot(dx, dy);
      if (m > 1) { dx /= m; dy /= m; }
      this.x = dx; this.y = dy;
      this._render();
      this.emit('change', dx, dy);
    }
    _render() {
      const R = this.el.clientWidth / 2;
      this.knob.style.transform = `translate(${this.x * R * 0.72}px, ${-this.y * R * 0.72}px)`;
      this.el.classList.toggle('active', this.active);
    }
  }

  MK.Radar = Radar;
  MK.Joystick = Joystick;
})(window.MK);
