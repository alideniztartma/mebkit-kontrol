/* MEBKİT Kontrol Merkezi - Arayüz bileşenleri: radar, joystick */
(function (MK) {
  'use strict';
  const { clamp, rad } = MK;

  /* ---------- MEBKİT robot çizimi (üstten görünüm, ölçüler cm) ----------
     Çağırmadan önce ctx: 1 birim = 1 cm, robot merkezi orijinde, ileri = -y olacak şekilde dönüştürülmeli. */
  function rr(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
  const ROBOT = { len: 24, wid: 19.5 };
  function drawMebkit(c, o = {}) {
    const px = o.px || 0.1; // 1 ekran pikselinin cm karşılığı (ince çizgiler için)
    c.save();
    if (o.alpha != null) c.globalAlpha = o.alpha;
    // gölge
    const sh = c.createRadialGradient(0, 1.5, 2, 0, 1.5, 15);
    sh.addColorStop(0, 'rgba(0,0,0,0.55)');
    sh.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = sh;
    c.beginPath(); c.ellipse(0, 1.5, 13.5, 15.5, 0, 0, Math.PI * 2); c.fill();

    // tekerlekler (4WD): siyah lastik, sarı jant kenarı, dönen diş izi
    const wheel = (x, y, phase) => {
      const w = 3.2, h = 6.8;
      c.fillStyle = '#2b2b30';
      rr(c, x - w / 2, y - h / 2, w, h, 1.2); c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.22)';
      c.lineWidth = Math.max(0.2, px);
      c.stroke();
      c.save();
      rr(c, x - w / 2, y - h / 2, w, h, 1.1); c.clip();
      c.strokeStyle = 'rgba(255,255,255,0.22)';
      c.lineWidth = 0.4;
      const off = ((phase % 1.1) + 1.1) % 1.1;
      c.beginPath();
      for (let k = -h / 2 - 1.1 + off; k < h / 2 + 1.1; k += 1.1) { c.moveTo(x - w / 2, k + y); c.lineTo(x + w / 2, k + y + 0.35); }
      c.stroke();
      c.restore();
      // sarı jant (dış yüzde görünen kenar)
      c.fillStyle = '#f2c230';
      const side = x > 0 ? 1 : -1;
      rr(c, x + side * (w / 2) - (side > 0 ? 0.8 : 0), y - h / 2 + 0.9, 0.8, h - 1.8, 0.3); c.fill();
    };
    const wx = 8.4, wy = 6;
    wheel(-wx, -wy, o.phaseL || 0); wheel(-wx, wy, o.phaseL || 0);
    wheel(wx, -wy, o.phaseR || 0); wheel(wx, wy, o.phaseR || 0);

    // alt şase (mavi) ve sarı TT motorları
    c.fillStyle = '#1d5fc4';
    rr(c, -6.6, -10.2, 13.2, 20.4, 2.4); c.fill();
    c.fillStyle = '#f0b62a';
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) { rr(c, sx > 0 ? 3.8 : -6.6, sy * wy - 1.1, 2.8, 2.2, 0.5); c.fill(); }

    // Arduino + motor sürücü kartı (yeşil)
    c.fillStyle = '#0f6b4a';
    rr(c, -3, -1.2, 6, 7.2, 0.5); c.fill();
    c.fillStyle = '#1a1a1a';
    c.fillRect(-2.6, -0.8, 0.5, 5.4); c.fillRect(2.1, -0.8, 0.5, 5.4); // pin başlıkları
    c.fillStyle = '#c9ccd1';
    c.fillRect(-1, 5.1, 2, 1.1); // USB
    // HM-10 (mavi küçük kart)
    c.fillStyle = '#2a63d8';
    rr(c, 0.7, 0.4, 1.3, 2.6, 0.2); c.fill();

    // renkli kablolar
    c.lineCap = 'round';
    c.lineWidth = 0.42;
    const wires = [['#ff7a1a', -1.6, -1.2, -2.2, -6, -1.5, -9.2], ['#e23b3b', -0.6, -1.2, -0.4, -5.8, -0.5, -9.2], ['#f5d33c', 0.4, -1.2, 0.8, -6.2, 0.5, -9.2], ['#7a4a1e', 1.4, -1.2, 2.4, -5.6, 1.5, -9.2]];
    for (const [col, x0, y0, cx, cy, x1, y1] of wires) {
      c.strokeStyle = col;
      c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(cx, cy, x1, y1); c.stroke();
    }
    c.strokeStyle = '#e23b3b';
    c.beginPath(); c.moveTo(-3, 2); c.quadraticCurveTo(-5.5, 2.5, -5.2, 5.5); c.stroke();
    c.strokeStyle = '#1a1a1a';
    c.beginPath(); c.moveTo(3, 2); c.quadraticCurveTo(5.5, 2.5, 5.2, 5.5); c.stroke();

    // servo (arkada, mavi)
    c.fillStyle = '#2f73e6';
    rr(c, -1.25, 7, 2.5, 2.4, 0.3); c.fill();
    c.fillStyle = '#e8e8ea';
    c.beginPath(); c.arc(0, 7.6, 0.55, 0, Math.PI * 2); c.fill();

    // şeffaf akrilik üst plaka (ön kısmı yuvarlatılmış)
    c.fillStyle = 'rgba(190,220,255,0.10)';
    c.strokeStyle = 'rgba(225,240,255,0.55)';
    c.lineWidth = Math.max(0.25, px * 1.2);
    c.beginPath();
    c.moveTo(-7.2, 8.8);
    c.lineTo(-7.2, -6);
    c.quadraticCurveTo(-7.2, -11.8, 0, -11.8);
    c.quadraticCurveTo(7.2, -11.8, 7.2, -6);
    c.lineTo(7.2, 8.8);
    c.quadraticCurveTo(7.2, 10.2, 5.8, 10.2);
    c.lineTo(-5.8, 10.2);
    c.quadraticCurveTo(-7.2, 10.2, -7.2, 8.8);
    c.closePath();
    c.fill(); c.stroke();
    // akrilik parlama
    c.strokeStyle = 'rgba(255,255,255,0.22)';
    c.beginPath(); c.moveTo(-5.6, -5); c.quadraticCurveTo(-5.4, -9.6, -1.5, -10.4); c.stroke();
    // köşe vidaları
    c.fillStyle = '#b8bcc4';
    for (const [x, y] of [[-5.9, 8.6], [5.9, 8.6], [-5.9, -5.4], [5.9, -5.4]]) { c.beginPath(); c.arc(x, y, 0.42, 0, Math.PI * 2); c.fill(); }

    // ön: HC-SR04 ultrasonik sensör ("gözler")
    c.save();
    c.translate(0, -10.4);
    if (o.sensorRot) c.rotate(o.sensorRot);
    c.fillStyle = '#16527a';
    rr(c, -2.4, -1.1, 4.8, 2.2, 0.3); c.fill();
    for (const ex of [-1.3, 1.3]) {
      c.fillStyle = '#c9ced6';
      c.beginPath(); c.arc(ex, -0.5, 0.95, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#3a3d44';
      c.beginPath(); c.arc(ex, -0.5, 0.62, 0, Math.PI * 2); c.fill();
      c.fillStyle = o.eye || 'rgba(212,255,58,0.95)';
      c.beginPath(); c.arc(ex, -0.5, 0.22, 0, Math.PI * 2); c.fill();
    }
    c.restore();

    // yön oku
    c.fillStyle = o.accent || '#d4ff3a';
    c.beginPath(); c.moveTo(0, -15); c.lineTo(-1.6, -12.9); c.lineTo(1.6, -12.9); c.closePath(); c.fill();
    c.restore();
  }

  /* ---------- 360° mesafe radarı: robot ortada, ileri yukarıda ---------- */
  class Radar {
    constructor(canvas) {
      this.cv = canvas;
      this.ctx = canvas.getContext('2d');
      this.points = new Map(); // dünya açısı (derece, yuvarlanmış) -> {d, t}
      this.range = 200;
      this.live = { rel: 0, d: 0 };
      this.heading = Math.PI / 2;
      this.wheels = { l: 0, r: 0 };
      this.phase = { l: 0, r: 0 };
      this._t = performance.now();
      new ResizeObserver(() => this.resize()).observe(canvas);
      this.resize();
    }
    resize() {
      const r = this.cv.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      this.W = r.width || 300; this.H = r.height || 250;
      this.cv.width = this.W * dpr; this.cv.height = this.H * dpr;
      this.dpr = dpr;
    }
    /* a: dünya açısı (radyan) */
    addPoint(a, d, passive) {
      const k = Math.round(((MK.deg(a) % 360) + 360) % 360 / 3) * 3;
      if (passive && !d) return;
      this.points.set(k, { d, t: performance.now() });
    }
    clear() { this.points.clear(); }
    draw() {
      if (!this.W || this.cv.offsetParent === null) return;
      const c = this.ctx;
      const { W, H } = this;
      const now = performance.now();
      const dt = Math.min(0.1, (now - this._t) / 1000); this._t = now;
      this.phase.l -= MK.wheelSpeed(this.wheels.l) * dt;
      this.phase.r -= MK.wheelSpeed(this.wheels.r) * dt;
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.clearRect(0, 0, W, H);
      const cx = W / 2, cy = H / 2;
      const R = Math.min(W, H) / 2 - 12;
      // halkalar
      c.lineWidth = 1;
      for (let i = 1; i <= 4; i++) {
        c.strokeStyle = `rgba(255,255,255,${i === 4 ? 0.16 : 0.06})`;
        c.beginPath(); c.arc(cx, cy, (R * i) / 4, 0, Math.PI * 2); c.stroke();
      }
      c.strokeStyle = 'rgba(255,255,255,0.04)';
      c.beginPath();
      for (let a = 0; a < 360; a += 45) { c.moveTo(cx, cy); c.lineTo(cx + R * Math.cos(rad(a)), cy + R * Math.sin(rad(a))); }
      c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.32)';
      c.font = '500 9px system-ui, sans-serif';
      c.textAlign = 'left';
      for (let i = 2; i <= 4; i += 2) c.fillText(`${(this.range * i) / 400} m`.replace('.', ','), cx + (R * i) / 4 * 0.71 + 3, cy + (R * i) / 4 * 0.71 + 10);
      // noktalar: dünya açısı -> robota göre açı (ileri yukarı)
      const toXY = (worldDeg, d) => {
        const rel = rad(worldDeg) - this.heading;
        const r = (Math.min(d, this.range) / this.range) * R;
        return [cx - r * Math.sin(rel), cy - r * Math.cos(rel)];
      };
      const pts = [];
      for (const [a, p] of this.points) {
        const age = (now - p.t) / 1000;
        if (age > 45) { this.points.delete(a); continue; }
        if (!p.d) continue;
        pts.push([a, p, age]);
      }
      pts.sort((x, y) => x[0] - y[0]);
      if (pts.length > 1) {
        c.fillStyle = 'rgba(242,242,243,0.05)';
        c.beginPath();
        pts.forEach(([a, p], i) => { const [x, y] = toXY(a, p.d); i ? c.lineTo(x, y) : c.moveTo(x, y); });
        c.closePath(); c.fill();
      }
      for (const [a, p, age] of pts) {
        const [x, y] = toXY(a, p.d);
        const al = clamp(1 - age / 45, 0.2, 1);
        c.fillStyle = p.d < 25 ? `rgba(255,90,95,${al})` : `rgba(242,242,243,${al})`;
        c.beginPath(); c.arc(x, y, 2.6, 0, Math.PI * 2); c.fill();
      }
      // canlı ışın (sensör konisi)
      const rel = this.live.rel || 0;
      const L = this.live.d > 0 ? (Math.min(this.live.d, this.range) / this.range) * R : R;
      const g = c.createRadialGradient(cx, cy, 0, cx, cy, L);
      g.addColorStop(0, 'rgba(212,255,58,0.35)');
      g.addColorStop(1, 'rgba(212,255,58,0.04)');
      c.fillStyle = g;
      c.beginPath(); c.moveTo(cx, cy);
      const half = rad(8);
      c.arc(cx, cy, L, -Math.PI / 2 - rel - half, -Math.PI / 2 - rel + half);
      c.closePath(); c.fill();
      if (this.live.d > 0) {
        c.fillStyle = '#d4ff3a';
        c.beginPath(); c.arc(cx - L * Math.sin(rel), cy - L * Math.cos(rel), 4, 0, Math.PI * 2); c.fill();
        c.font = '600 11px ui-monospace, monospace';
        c.textAlign = 'center';
        c.fillText(`${this.live.d} cm`, cx - (L + 14) * Math.sin(rel), cy - (L + 14) * Math.cos(rel) + 4);
      }
      // robot
      const sc = Math.max(1.6, R / 60);
      c.save();
      c.translate(cx, cy);
      c.scale(sc, sc);
      drawMebkit(c, { px: 1 / sc, phaseL: this.phase.l, phaseR: this.phase.r, sensorRot: -rel });
      c.restore();
    }
  }

  /* Bağlı değilken gösterilen robot görseli (tekerlekler yavaşça döner) */
  function heroBot(canvas) {
    const c = canvas.getContext('2d');
    let ph = 0, last = performance.now();
    const loop = (t) => {
      if (canvas.offsetParent !== null) {
        const dpr = window.devicePixelRatio || 1;
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
        ph -= (t - last) / 1000 * 6;
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, w, h);
        const s = Math.min(w, h) / 34;
        c.translate(w / 2, h / 2 + 1.5 * s);
        c.rotate(Math.sin(t / 1600) * 0.12);
        c.scale(s, s);
        drawMebkit(c, { px: 1 / s, phaseL: ph, phaseR: ph });
      }
      last = t;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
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
  MK.drawMebkit = drawMebkit;
  MK.heroBot = heroBot;
  MK.ROBOT = ROBOT;
  MK.Joystick = Joystick;
})(window.MK);
