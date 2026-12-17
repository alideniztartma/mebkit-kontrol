/* MEBKİT Kontrol Merkezi - Robot simülatörü
   Gerçek robot yazılımının (firmware) aynısını taklit eder: aynı protokol,
   aynı otonom mod mantığı, sanal dünya, ultrasonik ve çizgi sensörleri. */
(function (MK) {
  'use strict';
  const { clamp, rad, gauss } = MK;

  function rectSegs(x1, y1, x2, y2) {
    return [[x1, y1, x2, y1], [x2, y1, x2, y2], [x2, y2, x1, y2], [x1, y2, x1, y1]];
  }
  function polySegs(cx, cy, r, n) {
    const s = [];
    for (let i = 0; i < n; i++) {
      const a1 = (i / n) * Math.PI * 2 + Math.PI / n, a2 = ((i + 1) / n) * Math.PI * 2 + Math.PI / n;
      s.push([cx + r * Math.cos(a1), cy + r * Math.sin(a1), cx + r * Math.cos(a2), cy + r * Math.sin(a2)]);
    }
    return s;
  }

  function buildWorld() {
    const segs = [];
    // Oda duvarları
    segs.push(...rectSegs(-150, -60, 260, 330));
    // Ara duvarlar
    segs.push([-150, 210, -30, 210]);
    segs.push([60, 330, 60, 278]);
    // Kutular / engeller
    segs.push(...rectSegs(90, 120, 140, 165));
    segs.push(...rectSegs(150, 240, 230, 275));
    segs.push(...rectSegs(-135, 30, -105, 60));
    segs.push(...polySegs(190, 40, 16, 8));
    // Çizgi izleme parkuru (elips)
    const line = [];
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * Math.PI * 2 - Math.PI / 2;
      line.push([0 + 70 * Math.cos(a), 100 + 48 * Math.sin(a)]);
    }
    return { segs, line };
  }

  function raySeg(ox, oy, dx, dy, s) {
    const [x1, y1, x2, y2] = s;
    const ex = x2 - x1, ey = y2 - y1;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((x1 - ox) * ey - (y1 - oy) * ex) / den;
    const u = ((x1 - ox) * dy - (y1 - oy) * dx) / den;
    if (t > 0 && u >= 0 && u <= 1) {
      // geliş açısı
      const len = Math.hypot(ex, ey);
      const nx = -ey / len, ny = ex / len;
      const cosInc = Math.abs(dx * nx + dy * ny);
      return { t, cosInc };
    }
    return null;
  }

  function distPointSeg(px, py, x1, y1, x2, y2) {
    const ex = x2 - x1, ey = y2 - y1;
    const l2 = ex * ex + ey * ey;
    let t = l2 ? ((px - x1) * ex + (py - y1) * ey) / l2 : 0;
    t = clamp(t, 0, 1);
    return Math.hypot(px - (x1 + t * ex), py - (y1 + t * ey));
  }

  class Sim {
    constructor() {
      this.world = buildWorld();
      this.out = null;
      this.timer = null;
      this.cmdQueue = [];
      this.resetPose();
      this.reboot();
    }
    resetPose() {
      this.pose = { x: 0, y: 0, th: Math.PI / 2 };
      this.trail = [];
    }
    reboot() {
      this.curL = 0; this.curR = 0;
      this.phys1 = 0; this.phys2 = 0;
      this.cfgFlags = 6; this.cfgTrim = 0;
      this.mode = 0; this.modeSpeed = 150;
      this.servo = 90; // fiziksel açı
      this.lastDist = 0;
      this.teleMs = 100; this.watchdogMs = 700;
      this.lastCmdMs = this.now(); this.lastTeleMs = this.now(); this.lastSonarMs = 0;
      this.accL = 0; this.accR = 0; this.accT = 0; this.lastAccMs = this.now();
      this.lastTurn = 0;
      this.avState = 0; this.avUntil = 0;
      this.busy = false;
      this.cmdQueue = [];
      setTimeout(() => this.send('I,MEBKIT-SIM,1.0'), 50);
    }
    now() { return performance.now(); }
    attach(fn) {
      this.out = fn;
      if (!this.timer) { this._last = this.now(); this.timer = setInterval(() => this.tick(), 20); }
    }
    detach() {
      this.out = null;
      this.setMotors(0, 0);
      clearInterval(this.timer);
      this.timer = null;
    }
    send(line) { if (this.out) this.out(line); }
    receive(line) { this.cmdQueue.push(line); this._drain(); }
    _drain() {
      while (this.cmdQueue.length && !this.busy) this.handle(this.cmdQueue.shift());
    }
    async _blocking(fn) {
      this.busy = true;
      try { await fn(); } finally { this.busy = false; this.lastCmdMs = this.now(); this._drain(); }
    }

    /* ---- donanım modeli ---- */
    get truth() {
      const noise = MK.Settings.get('simNoise');
      return {
        maxSpeed: noise ? 44 : 45, deadzone: 60, wheelBase: 14.5,
        leftGain: noise ? 0.988 : 1, rightGain: 1, turnSlip: noise ? 0.97 : 1, noise,
      };
    }
    accumulate() {
      const n = this.now();
      const dt = n - this.lastAccMs;
      this.lastAccMs = n;
      this.accL += this.curL * dt; this.accR += this.curR * dt; this.accT += dt;
    }
    setMotors(l, r) {
      this.accumulate();
      this.curL = Math.trunc(clamp(l, -255, 255));
      this.curR = Math.trunc(clamp(r, -255, 255));
      this.applyMotors();
    }
    applyMotors() {
      let l = this.curL, r = this.curR;
      if (this.cfgTrim > 0) l = Math.trunc((l * (100 - this.cfgTrim)) / 100);
      else if (this.cfgTrim < 0) r = Math.trunc((r * (100 + this.cfgTrim)) / 100);
      if (this.cfgFlags & 4) { const t = l; l = r; r = t; }
      if (this.cfgFlags & 1) l = -l;
      if (this.cfgFlags & 2) r = -r;
      this.phys1 = l; this.phys2 = r;
    }
    sensorPose() {
      const p = this.pose;
      return { x: p.x + 16 * Math.cos(p.th), y: p.y + 16 * Math.sin(p.th) };
    }
    measure() {
      const T = this.truth;
      const sp = this.sensorPose();
      const base = this.pose.th + (this.cfgFlags & 32 ? rad(this.servo - 90) : 0); // bit5 yoksa sensör sabit
      let best = Infinity;
      for (let o = -7.5; o <= 7.5; o += 2.5) {
        const a = base + rad(o);
        const dx = Math.cos(a), dy = Math.sin(a);
        for (const s of this.world.segs) {
          const h = raySeg(sp.x, sp.y, dx, dy, s);
          if (!h) continue;
          if (T.noise && h.cosInc < 0.35 && Math.abs(o) > 3) continue; // sığ açıda yankı kaybı
          if (h.t < best) best = h.t;
        }
      }
      if (!isFinite(best) || best > 300) return 0;
      if (T.noise) best += gauss() * 0.6;
      return Math.max(2, Math.round(best));
    }
    readLine() {
      const p = this.pose;
      const fx = p.x + 9 * Math.cos(p.th), fy = p.y + 9 * Math.sin(p.th);
      const lx = -Math.sin(p.th), ly = Math.cos(p.th);
      const pts = [[fx + lx * 3.5, fy + ly * 3.5], [fx, fy], [fx - lx * 3.5, fy - ly * 3.5]];
      const line = this.world.line;
      const on = pts.map(([x, y]) => {
        for (let i = 0; i < line.length - 1; i++) {
          if (distPointSeg(x, y, line[i][0], line[i][1], line[i + 1][0], line[i + 1][1]) < 1.6) return 1;
        }
        return 0;
      });
      let bits = (on[0] << 2) | (on[1] << 1) | on[2];
      if (this.cfgFlags & 16) bits = ~bits & 7;
      return bits;
    }
    /* Çarpışmada robotu engelin dışına it (duvar boyunca kayar) */
    resolve(x, y) {
      const R = 13.5;
      for (let it = 0; it < 4; it++) {
        let hit = false;
        for (const [x1, y1, x2, y2] of this.world.segs) {
          const ex = x2 - x1, ey = y2 - y1;
          const l2 = ex * ex + ey * ey;
          const t = clamp(l2 ? ((x - x1) * ex + (y - y1) * ey) / l2 : 0, 0, 1);
          const cx = x1 + t * ex, cy = y1 + t * ey;
          const d = Math.hypot(x - cx, y - cy);
          if (d < R) {
            hit = true;
            if (d < 1e-6) return null;
            x += ((x - cx) / d) * (R - d + 0.01);
            y += ((y - cy) / d) * (R - d + 0.01);
          }
        }
        if (!hit) return [x, y];
      }
      return this.collides(x, y) ? null : [x, y];
    }
    collides(x, y) {
      for (const s of this.world.segs) if (distPointSeg(x, y, s[0], s[1], s[2], s[3]) < 13.5) return true;
      return false;
    }
    physics(dt) {
      const T = this.truth;
      const sp = (pwm) => {
        const a = Math.abs(pwm);
        if (a <= T.deadzone) return 0;
        return Math.sign(pwm) * T.maxSpeed * clamp((a - T.deadzone) / (255 - T.deadzone), 0, 1);
      };
      // Gerçek MEBKİT gibi: sağ motor karşılıklı takıldığı için ters döner
      // Gerçek MEBKİT gibi: M1 sağ tekerleği, M2 (ters takılı) sol tekerleği sürer
      let vl = sp(-this.phys2) * T.leftGain, vr = sp(this.phys1) * T.rightGain;
      if (T.noise) { vl *= 1 + gauss() * 0.02; vr *= 1 + gauss() * 0.02; }
      const v = (vl + vr) / 2;
      const w = ((vr - vl) / T.wheelBase) * T.turnSlip;
      const p = this.pose;
      const thMid = p.th + (w * dt) / 2;
      const nx = p.x + v * Math.cos(thMid) * dt;
      const ny = p.y + v * Math.sin(thMid) * dt;
      p.th += w * dt;
      // gövde merkezi aksın ~4 cm önünde (sensör ve sarhoş teker önde)
      const ox = 4 * Math.cos(p.th), oy = 4 * Math.sin(p.th);
      const res = this.resolve(nx + ox, ny + oy);
      if (res) { p.x = res[0] - ox; p.y = res[1] - oy; }
      const last = this.trail[this.trail.length - 1];
      if (!last || Math.hypot(last[0] - p.x, last[1] - p.y) > 2) {
        this.trail.push([p.x, p.y]);
        if (this.trail.length > 5000) this.trail.shift();
      }
    }

    /* ---- firmware mantığı ---- */
    tick() {
      const n = this.now();
      const dt = Math.min(0.1, (n - this._last) / 1000);
      this._last = n;
      this.physics(dt);
      if (this.busy) return;

      if (n - this.lastSonarMs >= 60) { this.lastSonarMs = n; this.lastDist = this.measure(); }
      switch (this.mode) {
        case 1: this.runLine(); break;
        case 2: this.runAvoid(); break;
        case 3: this.runFollow(); break;
        default:
          if ((this.curL || this.curR) && n - this.lastCmdMs > this.watchdogMs) this.setMotors(0, 0);
      }
      if (this.teleMs && n - this.lastTeleMs >= this.teleMs) {
        this.lastTeleMs = n;
        this.sendTelemetry();
      }
    }
    sendTelemetry() {
      this.accumulate();
      const avgL = this.accT ? Math.trunc(this.accL / this.accT) : this.curL;
      const avgR = this.accT ? Math.trunc(this.accR / this.accT) : this.curR;
      const ls = this.cfgFlags & 8 ? 180 - this.servo : this.servo;
      this.send(`T,${this.lastDist},${this.readLine()},${avgL},${avgR},${ls},${this.mode},0,${Math.round(this.accT)}`);
      this.accL = this.accR = this.accT = 0;
    }
    async servoWrite(a) {
      a = clamp(Math.round(a), 0, 180);
      const ms = 120 + Math.abs(a - this.servo) * 4;
      const from = this.servo;
      const t0 = this.now();
      while (this.now() - t0 < ms) {
        await MK.sleep(20);
        this.servoAnim = from + (a - from) * Math.min(1, (this.now() - t0) / ms);
      }
      this.servo = a;
      this.servoAnim = a;
    }
    physAngle(a) { return this.cfgFlags & 8 ? 180 - a : a; }
    async lookAt(a) {
      await this.servoWrite(this.physAngle(a));
      await MK.sleep(85);
      const d = this.measure();
      return d === 0 ? 400 : d;
    }
    async doScan(a0, a1, step) {
      this.mode = 0;
      this.setMotors(0, 0);
      a0 = clamp(a0, 0, 180); a1 = clamp(a1, 0, 180);
      if (step < 2) step = 15;
      if (a1 < a0) [a0, a1] = [a1, a0];
      for (let a = a0; a <= a1; a += step) {
        await this.servoWrite(a);
        await MK.sleep(65);
        this.send(`C,${this.physAngle(a)},${this.measure()}`);
      }
      await this.servoWrite(this.physAngle(90));
      this.send('C,E');
    }
    setMode(m, spd) {
      this.mode = clamp(m, 0, 3);
      this.modeSpeed = clamp(spd, 60, 255);
      this.avState = 0;
      this.lastTurn = 0;
      this.setMotors(0, 0);
      if (this.mode !== 1 && this.servo !== 90) this._blocking(() => this.servoWrite(90));
    }
    runLine() {
      const b = this.readLine();
      const L = b & 4, C = b & 2, R = b & 1;
      const s = this.modeSpeed;
      const f = (x) => Math.trunc(x);
      if (L && C && R) this.setMotors(s, s);
      else if (C && !L && !R) { this.setMotors(s, s); this.lastTurn = 0; }
      else if (L && C) { this.setMotors(f((s * 50) / 100), s); this.lastTurn = -1; }
      else if (R && C) { this.setMotors(s, f((s * 50) / 100)); this.lastTurn = 1; }
      else if (L) { this.setMotors(0, s); this.lastTurn = -1; }
      else if (R) { this.setMotors(s, 0); this.lastTurn = 1; }
      else if (this.lastTurn < 0) this.setMotors(f((-s * 30) / 100), f((s * 80) / 100));
      else if (this.lastTurn > 0) this.setMotors(f((s * 80) / 100), f((-s * 30) / 100));
      else this.setMotors(f((s * 60) / 100), f((s * 60) / 100));
    }
    runAvoid() {
      const n = this.now();
      const s = this.modeSpeed;
      if (this.avState === 0) {
        if (this.lastDist > 0 && this.lastDist < 25) {
          this.setMotors(-s, -s);
          this.avUntil = n + 300;
          this.avState = 1;
        } else this.setMotors(s, s);
      } else if (this.avState === 1) {
        if (n >= this.avUntil) {
          this.setMotors(0, 0);
          if (this.cfgFlags & 32) {
            this._blocking(async () => {
              const dl = await this.lookAt(160);
              const dr = await this.lookAt(20);
              await this.servoWrite(this.physAngle(90));
              const dir = dl >= dr ? 1 : -1;
              this.setMotors(-dir * s, dir * s);
              this.avStart = this.now();
              this.avUntil = this.now() + 350 + Math.random() * 250;
              this.avState = 2;
            });
          } else {
            const dir = Math.random() < 0.5 ? 1 : -1;
            this.setMotors(-dir * s, dir * s);
            this.avStart = n;
            this.avState = 2;
          }
        }
      } else if (this.cfgFlags & 32) { if (n >= this.avUntil) this.avState = 0; }
      else {
        const clear = this.lastDist === 0 || this.lastDist > 40;
        if ((n - this.avStart > 250 && clear) || n - this.avStart > 2000) this.avState = 0;
      }
    }
    runFollow() {
      const d = this.lastDist;
      if (d === 0 || d > 80) { this.setMotors(0, 0); return; }
      const err = d - 20;
      let v = clamp(err * 8, -this.modeSpeed, this.modeSpeed);
      if (Math.abs(err) < 3) v = 0;
      else if (v > 0 && v < 70) v = 70;
      else if (v < 0 && v > -70) v = -70;
      this.setMotors(v, v);
    }
    handle(s) {
      const cmd = (s[0] || '').toUpperCase();
      const a = (s.slice(1).match(/-?\d+/g) || []).map(Number);
      const n = a.length;
      this.lastCmdMs = this.now();
      switch (cmd) {
        case 'M': this.mode = 0; this.setMotors(a[0] || 0, a[1] || 0); break;
        case 'S': this.mode = 0; this.setMotors(0, 0); break;
        case 'V': this._blocking(() => this.servoWrite(this.physAngle(a[0] || 0))); break;
        case 'U': this.send(`U,${this.measure()}`); break;
        case 'C': this._blocking(() => this.doScan(n > 0 ? a[0] : 0, n > 1 ? a[1] : 180, n > 2 ? a[2] : 15)); break;
        case 'B': { const f = a[0] > 0 ? a[0] : 2800; this.beep = { f, until: this.now() + (a[1] || 150) }; MK.Sim.onBeep && MK.Sim.onBeep(f, a[1] || 150); break; }
        case 'A': this.setMode(a[0] || 0, n > 1 ? a[1] : this.modeSpeed); break;
        case 'T': this.teleMs = a[0] || 0; break;
        case 'W': this.watchdogMs = Math.max(200, a[0] || 700); break;
        case 'K': this.cfgFlags = a[0] || 0; this.cfgTrim = clamp(a[1] || 0, -40, 40); this.applyMotors(); break;
        case 'P': this.send(`P,${a[0] || 0}`); break;
        case 'I': this.send('I,MEBKIT-SIM,1.4'); this.send('I,US,8,7'); break;
        case 'D': this.setMotors(0, 0); this.send('I,US,8,7'); break;
        case 'Y': break;   // duygu sesi: telefondan çalınır
        case 'Q': this.setMotors(0, 0); this.send(`I,USDIAG,0,0,${Math.round((this.measure() || 0) * 58)},0`); break;
        default: this.send('E,CMD');
      }
    }
  }

  MK.Sim = Sim;
})(window.MK);
