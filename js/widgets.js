/* MEBKİT Kontrol Merkezi - Arayüz bileşenleri: radar, joystick */
(function (MK) {
  'use strict';
  const { clamp, rad } = MK;

  /* ---------- MEBKİT robot çizimi (üstten görünüm, ölçüler cm) ----------
     Gerçek MEBKİT: 2 tekerlek (sarı TT motor) + önde sarhoş teker, siyah alt plaka,
     şeffaf akrilik üst plaka, arkada Arduino + mavi MEBKİT kartı, önde HC-SR04.
     Orijin = tekerlek aksının ortası (robot bu noktanın etrafında döner), ileri = -y. */
  function rr(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
  const ROBOT = { front: 18, back: 9.5, half: 9.6 };
  function platePath(c, inset = 0) {
    // akrilik plaka: arkası yuvarlak, tekerlek hizasında girinti, önü düz
    const w = 7 - inset;
    c.beginPath();
    c.moveTo(-w + 1.5, -15.2 + inset);
    c.lineTo(w - 1.5, -15.2 + inset);
    c.quadraticCurveTo(w, -15.2 + inset, w, -13.5 + inset);
    c.lineTo(w, -4.6);
    c.lineTo(w - 1.4, -3.6);
    c.lineTo(w - 1.4, 3.6);
    c.lineTo(w, 4.4);
    c.quadraticCurveTo(w + 0.3, 9.6 - inset, 0, 9.8 - inset);
    c.quadraticCurveTo(-w - 0.3, 9.6 - inset, -w, 4.4);
    c.lineTo(-w + 1.4, 3.6);
    c.lineTo(-w + 1.4, -3.6);
    c.lineTo(-w, -4.6);
    c.lineTo(-w, -13.5 + inset);
    c.quadraticCurveTo(-w, -15.2 + inset, -w + 1.5, -15.2 + inset);
    c.closePath();
  }
  function drawMebkit(c, o = {}) {
    const px = o.px || 0.1; // 1 ekran pikselinin cm karşılığı
    c.save();
    if (o.alpha != null) c.globalAlpha = o.alpha;
    c.lineJoin = 'round';
    // gölge
    const sh = c.createRadialGradient(0, -3, 3, 0, -3, 17);
    sh.addColorStop(0, 'rgba(0,0,0,0.55)');
    sh.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = sh;
    c.beginPath(); c.ellipse(0, -3, 12.5, 17, 0, 0, Math.PI * 2); c.fill();

    // siyah alt plaka
    c.fillStyle = '#17171a';
    c.strokeStyle = 'rgba(255,255,255,0.12)';
    c.lineWidth = Math.max(0.2, px);
    platePath(c, 0.6); c.fill(); c.stroke();

    // sarhoş teker (önde, altta)
    c.fillStyle = '#3a3a40';
    c.beginPath(); c.arc(0, -11.2, 1.3, 0, Math.PI * 2); c.fill();

    // sarı TT motorlar (aks hizasında, içte)
    c.fillStyle = '#f0c22a';
    rr(c, -6.4, -1.3, 4.6, 2.6, 0.6); c.fill();
    rr(c, 1.8, -1.3, 4.6, 2.6, 0.6); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.35)';
    rr(c, -2.6, -0.9, 0.9, 1.8, 0.3); c.fill();
    rr(c, 1.7, -0.9, 0.9, 1.8, 0.3); c.fill();

    // tekerlekler: siyah lastik, dönen diş izi, dışta sarı jant
    const wheel = (x, phase) => {
      const w = 2.7, h = 6.6, y = 0;
      c.fillStyle = '#26262b';
      rr(c, x - w / 2, y - h / 2, w, h, 1.1); c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.22)';
      c.lineWidth = Math.max(0.2, px);
      c.stroke();
      c.save();
      rr(c, x - w / 2, y - h / 2, w, h, 1.1); c.clip();
      c.strokeStyle = 'rgba(255,255,255,0.22)';
      c.lineWidth = 0.4;
      const off = ((phase % 1.1) + 1.1) % 1.1;
      c.beginPath();
      for (let k = -h / 2 - 1.1 + off; k < h / 2 + 1.1; k += 1.1) {
        c.moveTo(x - w / 2, k); c.lineTo(x, k + 0.45); c.lineTo(x + w / 2, k);
      }
      c.stroke();
      c.restore();
      const side = x > 0 ? 1 : -1;
      c.fillStyle = '#f2c230';
      rr(c, x + side * (w / 2) - (side > 0 ? 0.7 : 0), -2.4, 0.7, 4.8, 0.3); c.fill();
    };
    wheel(-8.4, o.phaseL || 0);
    wheel(8.4, o.phaseR || 0);

    // çizgi sensörü kartı (önde, altta; kırmızı LED'ler)
    c.fillStyle = '#101012';
    rr(c, -3.4, -14.6, 6.8, 2.6, 0.4); c.fill();
    for (const lx of [-2.2, 0, 2.2]) {
      const g = c.createRadialGradient(lx, -13.3, 0, lx, -13.3, 1.3);
      g.addColorStop(0, 'rgba(255,60,60,0.95)'); g.addColorStop(1, 'rgba(255,60,60,0)');
      c.fillStyle = g; c.beginPath(); c.arc(lx, -13.3, 1.3, 0, Math.PI * 2); c.fill();
    }

    // arkada Arduino + mavi MEBKİT kartı
    c.fillStyle = '#1e56b8';
    rr(c, -4.6, 1.2, 9.2, 6.6, 0.5); c.fill();
    c.fillStyle = '#0e0e10';
    c.fillRect(-4.2, 1.6, 0.6, 5.8); c.fillRect(3.6, 1.6, 0.6, 5.8);     // pin başlıkları
    c.fillStyle = '#111';
    c.beginPath(); c.arc(-1.6, 5.4, 1.1, 0, Math.PI * 2); c.fill();      // buzzer
    c.fillStyle = '#2aa36b';
    rr(c, -4.3, 7.6, 2, 1.2, 0.2); c.fill(); rr(c, 2.3, 7.6, 2, 1.2, 0.2); c.fill(); // motor klemensleri
    c.fillStyle = '#5aa0ff';
    c.beginPath(); c.arc(-3.2, 8.4, 0.3, 0, Math.PI * 2); c.fill();      // güç LED'i
    // HM-10 (dik takılı mavi modül)
    c.fillStyle = '#3d7bea';
    rr(c, -0.6, 1.6, 2.4, 0.7, 0.15); c.fill();

    // kablolar: karttan ön sensöre 4 renkli kablo, motor kabloları
    c.lineCap = 'round';
    c.lineWidth = 0.38;
    [['#f5d33c', 1.2], ['#3ab06a', 1.7], ['#2f7fe6', 2.2], ['#ff8a2a', 2.7]].forEach(([col, x0], i) => {
      c.strokeStyle = col;
      c.beginPath(); c.moveTo(x0, 1.4); c.bezierCurveTo(x0 + 2.5, -4, 3.8 - i * 0.3, -9, 0.9 + i * 0.45 - 0.7, -15.6); c.stroke();
    });
    c.lineWidth = 0.42;
    for (const [col, sx] of [['#e23b3b', -1], ['#1a1a1a', -1], ['#e23b3b', 1], ['#1a1a1a', 1]]) {
      c.strokeStyle = col;
      const k = col === '#e23b3b' ? 0 : 0.5;
      c.beginPath(); c.moveTo(sx * (3.3 + k), 8.2); c.quadraticCurveTo(sx * 6.2, 6, sx * (4.4 + k), 1.3); c.stroke();
    }

    // şeffaf akrilik üst plaka
    c.fillStyle = 'rgba(190,220,255,0.08)';
    c.strokeStyle = 'rgba(225,240,255,0.55)';
    c.lineWidth = Math.max(0.22, px * 1.2);
    platePath(c, 0); c.fill(); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.2)';
    c.beginPath(); c.moveTo(-5.4, -12.8); c.lineTo(-2.4, -14.2); c.stroke();
    // altıgen delikler ve vidalar
    c.strokeStyle = 'rgba(225,240,255,0.25)';
    for (const hx of [-3, 0, 3]) {
      c.beginPath();
      for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; const X = hx + Math.cos(a) * 1.05, Y = -7.4 + Math.sin(a) * 1.05; k ? c.lineTo(X, Y) : c.moveTo(X, Y); }
      c.closePath(); c.stroke();
    }
    c.fillStyle = '#b8bcc4';
    for (const [x, y] of [[-5.6, 7.4], [5.6, 7.4], [-5.8, -13.6], [5.8, -13.6]]) { c.beginPath(); c.arc(x, y, 0.4, 0, Math.PI * 2); c.fill(); }

    // ön: HC-SR04 (akrilik tutucuda, ileri bakar)
    c.save();
    c.translate(0, -16.2);
    if (o.sensorRot) c.rotate(o.sensorRot);
    c.fillStyle = 'rgba(225,240,255,0.18)';
    rr(c, -2.9, -0.2, 5.8, 1.6, 0.3); c.fill();                        // akrilik tutucu
    c.fillStyle = '#163d72';
    rr(c, -2.25, -0.55, 4.5, 0.75, 0.15); c.fill();                     // kart (yandan ince görünür)
    for (const ex of [-1.3, 1.3]) {
      c.fillStyle = '#c9ced6';
      rr(c, ex - 0.8, -1.75, 1.6, 1.25, 0.25); c.fill();                // gümüş silindirler
      c.fillStyle = o.eye || 'rgba(212,255,142,0.95)';
      c.fillRect(ex - 0.55, -1.85, 1.1, 0.22);
    }
    c.restore();

    // yön oku
    c.fillStyle = o.accent || '#d4ff8e';
    c.beginPath(); c.moveTo(0, -20.6); c.lineTo(-1.5, -18.6); c.lineTo(1.5, -18.6); c.closePath(); c.fill();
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
      g.addColorStop(0, 'rgba(212,255,142,0.35)');
      g.addColorStop(1, 'rgba(212,255,142,0.04)');
      c.fillStyle = g;
      c.beginPath(); c.moveTo(cx, cy);
      const half = rad(8);
      c.arc(cx, cy, L, -Math.PI / 2 - rel - half, -Math.PI / 2 - rel + half);
      c.closePath(); c.fill();
      if (this.live.d > 0) {
        c.fillStyle = '#d4ff8e';
        c.beginPath(); c.arc(cx - L * Math.sin(rel), cy - L * Math.cos(rel), 4, 0, Math.PI * 2); c.fill();
        c.font = '600 11px ui-monospace, monospace';
        c.textAlign = 'center';
        const LL = L > R - 22 ? L - 16 : L + 14;
        c.fillText(`${this.live.d} cm`, cx - LL * Math.sin(rel) + 22, cy - LL * Math.cos(rel) + 4);
      }
      // robot
      const sc = Math.max(1.4, R / 70);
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
        const s = Math.min(w, h) / 44;
        c.translate(w / 2, h / 2 + 4.5 * s);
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
      this.pointer = null;
      el.addEventListener('pointerdown', (e) => {
        if (this.pointer !== null || e.button !== 0) return;
        this.pointer = e.pointerId; el.setPointerCapture(e.pointerId); this.active = true; this._move(e);
      });
      el.addEventListener('pointermove', (e) => { if (this.active && e.pointerId === this.pointer) this._move(e); });
      const end = (e) => {
        if (!this.active || (e && e.pointerId !== undefined && e.pointerId !== this.pointer)) return;
        this.pointer = null; this.active = false; this.x = 0; this.y = 0; this._render(); this.emit('change', 0, 0);
      };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('lostpointercapture', end);
      window.addEventListener('blur', () => end());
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
