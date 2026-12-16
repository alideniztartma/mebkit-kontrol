/* MEBKİT Kontrol Merkezi - Harita görünümü (çizim + etkileşim) */
(function (MK) {
  'use strict';
  const { clamp } = MK;

  class MapView extends MK.Emitter {
    constructor(canvas, app) {
      super();
      this.cv = canvas;
      this.ctx = canvas.getContext('2d');
      this.app = app;
      this.view = { cx: 0, cy: 60, scale: 2.2 };
      this.follow = true;
      this.tool = 'goto';
      this.mouse = null;
      this.gridCv = document.createElement('canvas');
      this.gridCtx = this.gridCv.getContext('2d');
      this.gridOrigin = null; // {ix, iy, w, h}
      this.t0 = performance.now();
      this._bind();
      this.resize();
      new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    }
    resize() {
      const r = this.cv.parentElement.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      this.W = Math.max(50, r.width);
      this.H = Math.max(50, r.height);
      this.cv.width = Math.round(this.W * dpr);
      this.cv.height = Math.round(this.H * dpr);
      this.cv.style.width = this.W + 'px';
      this.cv.style.height = this.H + 'px';
      this.dpr = dpr;
    }
    w2s(x, y) {
      const v = this.view;
      return [this.W / 2 + (x - v.cx) * v.scale, this.H / 2 - (y - v.cy) * v.scale];
    }
    s2w(sx, sy) {
      const v = this.view;
      return [v.cx + (sx - this.W / 2) / v.scale, v.cy - (sy - this.H / 2) / v.scale];
    }
    zoom(f, sx = this.W / 2, sy = this.H / 2) {
      const [wx, wy] = this.s2w(sx, sy);
      this.view.scale = clamp(this.view.scale * f, 0.25, 25);
      const [nx, ny] = this.s2w(sx, sy);
      this.view.cx += wx - nx;
      this.view.cy += wy - ny;
    }
    centerOn(x, y) { this.view.cx = x; this.view.cy = y; }
    fitAll() {
      const g = this.app.grid;
      const pts = [[this.app.pose.x, this.app.pose.y]];
      if (g.bbox) {
        pts.push([g.bbox.x0 * g.cell, g.bbox.y0 * g.cell], [(g.bbox.x1 + 1) * g.cell, (g.bbox.y1 + 1) * g.cell]);
      }
      for (const p of this.app.trail) pts.push(p);
      if (this.app.isSim && MK.Settings.get('simShowTruth')) pts.push([-150, -60], [260, 330]);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      const w = Math.max(80, x1 - x0), h = Math.max(80, y1 - y0);
      this.view.cx = (x0 + x1) / 2;
      this.view.cy = (y0 + y1) / 2;
      this.view.scale = clamp(Math.min((this.W - 80) / w, (this.H - 120) / h), 0.25, 25);
      this.follow = false;
      this.emit('follow', false);
    }

    _unfollow() { if (this.follow) { this.follow = false; this.emit('follow', false); } }
    _bind() {
      const cv = this.cv;
      const pts = new Map(); // aktif dokunuşlar
      let down = null, pinch = null, lp = null;
      const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
      const clearLp = () => { if (lp) { clearTimeout(lp); lp = null; } };
      const startPinch = () => {
        const [a, b] = [...pts.values()];
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const [wx, wy] = this.s2w(mx, my);
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, scale: this.view.scale, wx, wy };
        if (down) down.moved = true;
        clearLp();
        this._unfollow();
      };
      cv.addEventListener('contextmenu', (e) => e.preventDefault());
      cv.addEventListener('pointerdown', (e) => {
        try { cv.setPointerCapture(e.pointerId); } catch (_) { /* sentetik olay */ }
        const p = pos(e);
        pts.set(e.pointerId, p);
        if (pts.size === 2) { startPinch(); return; }
        if (pts.size > 2) return;
        const touch = e.pointerType !== 'mouse';
        down = { ...p, btn: e.button, moved: false, cx: this.view.cx, cy: this.view.cy, touch, id: e.pointerId };
        if ((this.tool === 'wall' || this.tool === 'erase') && e.button === 0) {
          down.paint = true;
          this._paintAt(down.x, down.y);
          return;
        }
        // dokunmatikte basılı tut = oraya git
        if (touch) {
          lp = setTimeout(() => {
            lp = null;
            if (!down || down.moved || pinch) return;
            down.done = true;
            const [wx, wy] = this.s2w(down.x, down.y);
            if (navigator.vibrate) navigator.vibrate(25);
            this.emit('goto', wx, wy);
          }, 550);
        }
      });
      cv.addEventListener('pointermove', (e) => {
        const p = pos(e);
        if (e.pointerType === 'mouse') this.mouse = p;
        if (pts.has(e.pointerId)) pts.set(e.pointerId, p);
        if (pinch && pts.size >= 2) {
          const [a, b] = [...pts.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
          this.view.scale = clamp(pinch.scale * d / pinch.d, 0.25, 25);
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          // parmak ortasındaki dünya noktası yerinde kalsın
          this.view.cx = pinch.wx - (mx - this.W / 2) / this.view.scale;
          this.view.cy = pinch.wy + (my - this.H / 2) / this.view.scale;
          return;
        }
        if (!down || e.pointerId !== down.id) return;
        if (Math.hypot(p.x - down.x, p.y - down.y) > (down.touch ? 10 : 4)) { down.moved = true; clearLp(); }
        if (down.paint) { this._paintAt(p.x, p.y); return; }
        if (down.moved) {
          this.view.cx = down.cx - (p.x - down.x) / this.view.scale;
          this.view.cy = down.cy + (p.y - down.y) / this.view.scale;
          this._unfollow();
        }
      });
      const end = (e) => {
        pts.delete(e.pointerId);
        if (pinch) {
          if (pts.size < 2) pinch = null;
          if (pts.size === 1) { // kalan parmakla kaydırmaya devam
            const [id, p] = [...pts.entries()][0];
            down = { ...p, btn: 0, moved: true, cx: this.view.cx, cy: this.view.cy, touch: true, id };
          } else down = null;
          return;
        }
        clearLp();
        if (!down || e.pointerId !== down.id) return;
        const d = down;
        down = null;
        if (e.type === 'pointercancel' || d.paint || d.moved || d.done) return;
        const [wx, wy] = this.s2w(d.x, d.y);
        if (d.btn === 2) { this.emit('goto', wx, wy); return; }
        if (d.btn !== 0) return;
        if (this.tool === 'goto') this.emit('goto', wx, wy);
        else if (this.tool === 'route') this.emit('waypoint', wx, wy);
        else if (this.tool === 'home') this.emit('sethome', wx, wy);
      };
      cv.addEventListener('pointerup', end);
      cv.addEventListener('pointercancel', end);
      cv.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') this.mouse = null; });
      cv.addEventListener('wheel', (e) => {
        e.preventDefault();
        const r = cv.getBoundingClientRect();
        this.zoom(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
      }, { passive: false });
    }
    _paintAt(sx, sy) {
      const [wx, wy] = this.s2w(sx, sy);
      const g = this.app.grid;
      g.paint(wx, wy, g.cell * 1.5, this.tool === 'wall' ? 4 : -3);
    }

    /* ---- ızgara önbelleği: her hücre = 1 piksel ---- */
    _syncGridCanvas() {
      const g = this.app.grid;
      if (!g.bbox) {
        if (this.gridOrigin) { this.gridOrigin = null; }
        g.dirty.clear();
        return;
      }
      const b = g.bbox;
      const o = this.gridOrigin;
      const fits = o && b.x0 >= o.ix && b.y0 >= o.iy && b.x1 < o.ix + o.w && b.y1 < o.iy + o.h;
      if (!fits || g.fullRedraw) {
        const pad = 64;
        const ix = b.x0 - pad, iy = b.y0 - pad;
        const w = b.x1 - b.x0 + 1 + pad * 2, h = b.y1 - b.y0 + 1 + pad * 2;
        this.gridOrigin = { ix, iy, w, h };
        this.gridCv.width = w;
        this.gridCv.height = h;
        this.gridCtx.clearRect(0, 0, w, h);
        g.forEach((x, y, v) => this._px(x, y, v));
        g.dirty.clear();
        g.fullRedraw = false;
        return;
      }
      for (const k of g.dirty) {
        const x = MK.Grid.keyX(k), y = MK.Grid.keyY(k);
        this._px(x, y, g.cells.get(k));
      }
      g.dirty.clear();
    }
    _px(x, y, v) {
      const o = this.gridOrigin;
      const px = x - o.ix, py = o.h - 1 - (y - o.iy);
      const c = this.gridCtx;
      c.clearRect(px, py, 1, 1);
      if (v === undefined) return;
      if (v > 0.5) {
        const a = clamp(0.45 + v * 0.14, 0.45, 1);
        c.fillStyle = `rgba(242, 242, 243, ${a})`;
      } else if (v < 0) {
        const a = clamp(-v * 0.055, 0.035, 0.16);
        c.fillStyle = `rgba(255, 255, 255, ${a * 0.8})`;
      } else if (v > 0.05) {
        c.fillStyle = 'rgba(242, 242, 243, 0.12)';
      } else return;
      c.fillRect(px, py, 1, 1);
    }

    /* ---- çizim ---- */
    draw() {
      const ctx = this.ctx;
      const app = this.app;
      const S = MK.Settings.values;
      const t = (performance.now() - this.t0) / 1000;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, this.W, this.H);

      if (this.follow) {
        const p = app.displayPose;
        // dar ekranda robotu biraz yukarıda tut (altta sürüş kontrolleri var)
        const off = this.W < 900 ? (this.H * 0.12) / this.view.scale : 0;
        this.view.cx += (p.x - this.view.cx) * 0.12;
        this.view.cy += (p.y - off - this.view.cy) * 0.12;
      }
      this._drawGridLines();

      // Simülatör gerçek dünyası
      if (app.isSim && S.simShowTruth) this._drawWorld(app.sim);

      // Doluluk ızgarası
      this._syncGridCanvas();
      if (this.gridOrigin) {
        const g = app.grid, o = this.gridOrigin;
        const [sx, sy] = this.w2s(o.ix * g.cell, (o.iy + o.h) * g.cell);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(this.gridCv, sx, sy, o.w * g.cell * this.view.scale, o.h * g.cell * this.view.scale);
      }

      // Origin & ev
      this._drawHome(app.home, t);

      // İz
      this._drawTrail(app.trail);

      // Rota noktaları
      this._drawWaypoints(app.waypoints, app.nav);

      // Planlanan yol
      if (app.nav && app.nav.path) this._drawPath(app.nav, t);
      if (app.frontiers && app.frontiers.length && app.exploring) {
        for (const f of app.frontiers) {
          const [x, y] = this.w2s(f.x, f.y);
          ctx.fillStyle = 'rgba(212,255,58,0.6)';
          ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
        }
      }

      // Gerçek konum (sim)
      if (app.isSim && S.simShowTruth) this._drawRobot(app.sim.pose, { ghost: true, servo: app.sim.servoAnim ?? app.sim.servo });

      // Sensör ışını + robot
      this._drawSonar(app);
      this._drawRobot(app.displayPose, { servo: app.tele.servo });

      // Fare imleci
      if (this.mouse) {
        const [wx, wy] = this.s2w(this.mouse.x, this.mouse.y);
        this.emit('mouse', wx, wy);
        if (this.tool === 'wall' || this.tool === 'erase') {
          ctx.strokeStyle = this.tool === 'wall' ? 'rgba(242,242,243,.9)' : 'rgba(255,255,255,.7)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(this.mouse.x, this.mouse.y, app.grid.cell * 1.5 * this.view.scale, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      this._drawScaleBar();
    }

    _drawGridLines() {
      const ctx = this.ctx;
      const sc = this.view.scale;
      const steps = [10, 20, 50, 100, 200, 500, 1000];
      let minor = steps.find((s) => s * sc >= 18) || 1000;
      const major = minor * 5;
      const [x0, y1] = this.s2w(0, 0);
      const [x1, y0] = this.s2w(this.W, this.H);
      const line = (step, style, width) => {
        ctx.strokeStyle = style;
        ctx.lineWidth = width;
        ctx.beginPath();
        for (let x = Math.floor(x0 / step) * step; x <= x1; x += step) {
          const [sx] = this.w2s(x, 0);
          ctx.moveTo(Math.round(sx) + 0.5, 0); ctx.lineTo(Math.round(sx) + 0.5, this.H);
        }
        for (let y = Math.floor(y0 / step) * step; y <= y1; y += step) {
          const [, sy] = this.w2s(0, y);
          ctx.moveTo(0, Math.round(sy) + 0.5); ctx.lineTo(this.W, Math.round(sy) + 0.5);
        }
        ctx.stroke();
      };
      line(minor, 'rgba(255,255,255,0.035)', 1);
      line(major, 'rgba(255,255,255,0.075)', 1);
      // eksenler
      const [ox, oy] = this.w2s(0, 0);
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.beginPath();
      ctx.moveTo(ox + 0.5, 0); ctx.lineTo(ox + 0.5, this.H);
      ctx.moveTo(0, oy + 0.5); ctx.lineTo(this.W, oy + 0.5);
      ctx.stroke();
      this._gridStep = minor;
    }
    _drawWorld(sim) {
      const ctx = this.ctx;
      // çizgi parkuru
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.lineWidth = Math.max(2, 4 * this.view.scale);
      ctx.beginPath();
      sim.world.line.forEach(([x, y], i) => { const [sx, sy] = this.w2s(x, y); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
      ctx.stroke();
      ctx.strokeStyle = 'rgba(12,12,14,0.95)';
      ctx.lineWidth = Math.max(1, 2 * this.view.scale);
      ctx.stroke();
      // duvarlar
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      for (const [x1, y1, x2, y2] of sim.world.segs) {
        const [a, b] = this.w2s(x1, y1), [c, d] = this.w2s(x2, y2);
        ctx.moveTo(a, b); ctx.lineTo(c, d);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    _drawHome(h, t) {
      const ctx = this.ctx;
      const [x, y] = this.w2s(h.x, h.y);
      ctx.save();
      ctx.translate(x, y);
      ctx.strokeStyle = 'rgba(242,242,243,0.85)';
      ctx.fillStyle = 'rgba(242,242,243,0.08)';
      ctx.lineWidth = 1.5;
      const r = 11 + Math.sin(t * 2) * 1.2;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-5, 1); ctx.lineTo(0, -4); ctx.lineTo(5, 1); ctx.moveTo(-3.5, 0); ctx.lineTo(-3.5, 5); ctx.lineTo(3.5, 5); ctx.lineTo(3.5, 0);
      ctx.stroke();
      ctx.restore();
    }
    _drawTrail(trail) {
      if (trail.length < 2) return;
      const ctx = this.ctx;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const n = trail.length;
      const seg = 60;
      for (let s = 0; s < n - 1; s += seg) {
        const e = Math.min(n - 1, s + seg);
        const a = 0.15 + 0.65 * (e / n);
        ctx.strokeStyle = `rgba(212,255,58, ${a})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        for (let i = s; i <= e; i++) {
          const [sx, sy] = this.w2s(trail[i][0], trail[i][1]);
          i === s ? ctx.moveTo(sx, sy) : ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }
    }
    _drawWaypoints(wps, nav) {
      if (!wps.length) return;
      const ctx = this.ctx;
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.setLineDash([2, 6]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      wps.forEach((w, i) => { const [x, y] = this.w2s(w.x, w.y); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      if (this.app.patrol && wps.length > 2) { const [x, y] = this.w2s(wps[0].x, wps[0].y); ctx.lineTo(x, y); }
      ctx.stroke();
      ctx.setLineDash([]);
      wps.forEach((w, i) => {
        const [x, y] = this.w2s(w.x, w.y);
        const active = nav && nav.kind === 'route' && nav.wpIndex === i;
        ctx.fillStyle = active ? '#d4ff3a' : '#f2f2f3';
        ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#0c0c0e';
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), x, y + 0.5);
      });
    }
    _drawPath(nav, t) {
      const ctx = this.ctx;
      const pts = nav.path;
      ctx.strokeStyle = 'rgba(212,255,58, 0.9)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 7]);
      ctx.lineDashOffset = -t * 30;
      ctx.beginPath();
      const p = this.app.displayPose;
      const [rx, ry] = this.w2s(p.x, p.y);
      ctx.moveTo(rx, ry);
      for (let i = nav.idx; i < pts.length; i++) { const [x, y] = this.w2s(pts[i].x, pts[i].y); ctx.lineTo(x, y); }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
      const g = nav.goal;
      if (g) {
        const [x, y] = this.w2s(g.x, g.y);
        const r = 8 + (t * 14) % 14;
        ctx.strokeStyle = `rgba(212,255,58,${1 - ((t * 14) % 14) / 14})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#d4ff3a';
        ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill();
      }
    }
    _drawSonar(app) {
      const tl = app.tele;
      if (!app.connected) return;
      const S = MK.Settings.values;
      const p = app.displayPose;
      const ang = app.beamAngle(p.th, tl.servo);
      const sx = p.x + S.sensorOffset * Math.cos(p.th), sy = p.y + S.sensorOffset * Math.sin(p.th);
      const d = tl.dist > 0 ? Math.min(tl.dist, 400) : S.noEchoFree || 80;
      const ctx = this.ctx;
      const [ox, oy] = this.w2s(sx, sy);
      const half = MK.rad(7.5);
      const grad = ctx.createRadialGradient(ox, oy, 0, ox, oy, d * this.view.scale);
      const col = tl.dist > 0 && tl.dist < S.brakeDist ? '255,90,95' : tl.dist > 0 ? '242,242,243' : '140,140,150';
      grad.addColorStop(0, `rgba(${col},0.32)`);
      grad.addColorStop(1, `rgba(${col},0.02)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      for (let a = -half; a <= half + 1e-6; a += half / 4) {
        const [x, y] = this.w2s(sx + d * Math.cos(ang + a), sy + d * Math.sin(ang + a));
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      if (tl.dist > 0) {
        ctx.strokeStyle = `rgba(${col},0.95)`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        for (let a = -half; a <= half + 1e-6; a += half / 4) {
          const [x, y] = this.w2s(sx + d * Math.cos(ang + a), sy + d * Math.sin(ang + a));
          a === -half ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
    _drawRobot(pose, opt = {}) {
      const ctx = this.ctx;
      const [x, y] = this.w2s(pose.x, pose.y);
      const sc = Math.max(this.view.scale, 1.1);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-pose.th + Math.PI / 2);
      ctx.scale(sc, sc);
      // koordinatlar: yukarı (-y) = ileri, birim cm
      if (opt.ghost) {
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.setLineDash([3 / sc * 2, 3 / sc * 2]);
        ctx.lineWidth = 1.2 / sc;
        roundRect(ctx, -7.5, -11, 15, 21, 4); ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
        return;
      }
      // gölge/parıltı
            // tekerlekler
      ctx.fillStyle = '#3a3a40';
      roundRect(ctx, -10.5, -3.5, 3, 7, 1); ctx.fill();
      roundRect(ctx, 7.5, -3.5, 3, 7, 1); ctx.fill();
      // gövde
      ctx.fillStyle = '#16161a';
      ctx.strokeStyle = '#f2f2f3';
      ctx.lineWidth = 1.4 / sc * 1.4;
      roundRect(ctx, -7.5, -11, 15, 21, 4);
      ctx.fill();
      ctx.stroke();
      // üst plaka
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      roundRect(ctx, -5, -5, 10, 10, 2); ctx.fill();
      // ultrasonik "gözler" (servo açısı ile döner)
      const servo = opt.servo ?? 90;
      const sa = MK.rad(servo - 90);
      ctx.save();
      ctx.translate(0, -8);
      ctx.rotate(-sa);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-4.5, -2.5, 9, 2.2);
      ctx.fillStyle = '#d4ff3a';
      ctx.beginPath(); ctx.arc(-2.4, -2.6, 1.5, 0, Math.PI * 2); ctx.arc(2.4, -2.6, 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      // yön oku
      ctx.fillStyle = '#d4ff3a';
      ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(-3, -12.5); ctx.lineTo(3, -12.5); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    _drawScaleBar() {
      const ctx = this.ctx;
      const step = this._gridStep || 10;
      const len = step * 5 * this.view.scale > 180 ? step : step * 5;
      const px = len * this.view.scale;
      const x = 16, y = this.W < 900 ? 84 : 86;
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y - 4); ctx.lineTo(x, y); ctx.lineTo(x + px, y); ctx.lineTo(x + px, y - 4);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.font = '500 11px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(len >= 100 ? `${len / 100} m` : `${len} cm`, x, y - 6);
    }
    toPNG() {
      return new Promise((res) => this.cv.toBlob(res, 'image/png'));
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  MK.MapView = MapView;
})(window.MK);
