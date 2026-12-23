/* MEBKİT Kontrol Merkezi - Ana uygulama */
(function (MK) {
  'use strict';
  const S = MK.Settings;
  const { clamp, rad, deg, normAngle, toast } = MK;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const MODE_NAMES = ['Manuel', 'Çizgi İzle', 'Engelden Kaç', 'Takip Et'];
  const MAP_KEY = 'mebkit.map.v1';
  const MACRO_KEY = 'mebkit.macros.v1';

  class App {
    constructor() {
      this.grid = new MK.Grid(S.get('cellSize'));
      this.pose = { x: 0, y: 0, th: Math.PI / 2 };
      this.displayPose = { ...this.pose };
      this.trail = [];
      this.odometer = 0;
      this.home = { x: 0, y: 0 };
      this.tele = { dist: 0, bits: 0, l: 0, r: 0, servo: 90, mode: 0, btn: 0, recv: 0 };
      this.lastW = 0;
      this.link = null;
      this.connected = false;
      this.connecting = false; this.fwVersion = null; this._motionEpoch = 0;
      this.isSim = false;
      this.sim = null;
      this.keys = new Set();
      this.joyVec = { x: 0, y: 0, active: false };
      this.gp = { x: 0, y: 0, turbo: false, active: false, prev: [] };
      this.out = { l: 0, r: 0 };
      this.lastSent = { l: 0, r: 0, t: 0 };
      this.mode = 0;
      this.nav = null;
      this.waypoints = [];
      this.patrol = false;
      this.route = null;
      this.exploring = false;
      this.frontiers = [];
      this.failedTargets = [];
      this.scanning = null;
      this.override = null;
      this.macros = this._loadMacros();
      this.recording = null;
      this.playing = null;
      this.pingId = 0;
      this.pings = new Map();
      this.rtt = null;
      this.teleCount = 0;
      this.teleRate = 0;
      this.brakeActive = false;

      this._initUI();
      this.map = new MK.MapView($('#map'), this);
      this.radar = new MK.Radar($('#radar'));
      this._bindMap();
      // Harita otomatik geri yüklenmez: robotun gerçek konumu bilinmiyor.
      this._bindKeyboard();
      this._renderMacros();
      this._renderSettings();
      MK.Sim.onBeep = (f, ms) => this._beepAudio(f, ms);
      this.pet = new MK.Pet(this);
      this.voice = MK.voice = new MK.Voice(this, this.pet);
      this._bindPet();

      setInterval(() => this._ping(), 2000);
      setInterval(() => this._heartbeat(), 150);
      setInterval(() => { this.teleRate = this.teleCount; this.teleCount = 0; }, 1000);
      setInterval(() => this._autosave(), 15000);
      setInterval(() => this._updateUI(), 80);
      this._last = performance.now();
      requestAnimationFrame((t) => this._frame(t));
      this.log('MEBKİT Kontrol Merkezi hazır. Robota bağlanmak için Bluetooth’a bas.', 'sys');
      if (!MK.CapBleLink.supported() && !MK.BleLink.supported()) this.log('Bluetooth kullanılamıyor: Web Bluetooth yok. Android’de APK uygulamasını kullanın; bilgisayarda sayfayı https:// ya da localhost üzerinden Chrome/Edge ile açın.', 'err');
    }

    /* ======================= BAĞLANTI ======================= */
    async connect(kind) {
      if(this.connecting)return;
      if (this.link) await this.disconnect(true);
      let link;
      if (kind === 'ble') {
        if (MK.CapBleLink.supported()) link = new MK.CapBleLink();
        else if (MK.BleLink.supported()) link = new MK.BleLink({ allDevices: S.get('bleAllDevices') });
        else {
          toast('Bluetooth kullanılamıyor. Android’de APK uygulamasını, bilgisayarda https:// veya localhost üzerinden Chrome/Edge’i kullanın.', 'err', 7000);
          return;
        }
      } else if (kind === 'serial') {
        if (!MK.SerialLink.supported()) {
          toast('USB/COM bağlantısı bu cihazda yok (telefonda Bluetooth’u kullanın; bilgisayarda Chrome veya Edge gerekir).', 'err', 6000);
          return;
        }
        link = new MK.SerialLink({ baud: S.get('serialBaud') });
      } else {
        if (!this.sim) this.sim = new MK.Sim();
        link = new MK.SimLink(this.sim);
      }
      this.link = link;this.connecting=true;
      this._setStatus('connecting', 'Bağlanıyor…');
      link.on('line', (l) => {if(this.link===link)this._onLine(l)});
      link.on('tx', (l) => this._logTx(l));
      link.on('open', () => {if(this.link===link)this._onOpen()});
      link.on('lost', () => { if(this.link!==link)return;this.connected=false;this.emergencyStop(false);this.tele.recv=0;this._setStatus('warn','Bağlantı koptu · robot duruyor'); });
      link.on('reconnecting', (n) => {if(this.link===link)this._setStatus('connecting', `Yeniden bağlanıyor (${n}/5)…`)});
      link.on('close', () => {if(this.link===link)this._onClose()});
      link.on('error', (e) => {if(this.link!==link)return;this.log('Hata: '+(e.message||e),'err');this.emergencyStop(false);if(this.connected){this.connected=false;this._setStatus('warn','Aktarım hatası · DUR');link.disconnect().catch(()=>{})}});
      try {
        await link.connect();
      } catch (e) {
        if(this.link===link){try{await link.disconnect()}catch(_){}this.link=null;}
        this._setStatus('off', 'Bağlı değil');
        if (e && (e.name === 'NotFoundError' || /cancel/i.test(e.message))) toast('Cihaz seçilmedi.', 'warn');
        else { toast('Bağlanılamadı: ' + (e.message || e), 'err', 6000); this.log('Bağlantı hatası: ' + (e.message || e), 'err'); }
      } finally { this.connecting=false; }
    }
    async disconnect(silent) {
      if (!this.link) return;
      this.emergencyStop(false);
      if (this.connected) { this.link.send('S'); await MK.sleep(100); }
      const l = this.link;
      await l.disconnect();
      if (!silent) toast('Bağlantı kesildi.', 'info');
    }
    _onOpen() {
      this.connected = true;
      this.isSim = this.link.kind === 'sim';
      this.fwVersion=null;this._frameError=false;this.tele.recv=0;this.tele.l=this.tele.r=0;this.pings.clear();
      this.emergencyStop(false); // yeni veya yeniden bağlantı eski hareketi devam ettirmez
      const name = this.link.name || this.link.label;
      this._setStatus('on', `${name}`);
      this.log(`${this.link.label} bağlandı: ${name}`, 'sys');
      toast(`Bağlandı: ${name}`, 'ok');
      this.pet.onConnect();
      if (this.isSim) {
        this.pose = { ...this.sim.pose };
        this.displayPose = { ...this.pose };
        this.map.centerOn(this.pose.x, this.pose.y);
      }
      this.link.send('S');
      this.link.send('I');
      this.sendConfig();
      clearTimeout(this._rxCheck);
      if (!this.isSim) {
        const l = this.link;
        this._rxCheck = setTimeout(() => {
          if (this.link !== l || !this.connected || l.stats.rx > 0) return;
          this.log(`Robottan hiç veri gelmedi (giden ${l.stats.tx} komut, gelen 0). Modül: ${l.uartInfo || '?'}`, 'err');
          toast('Komutlar gidiyor ama robottan hiç veri gelmiyor. Robot yazılımı yüklü mü? HM-10’un TXD/RXD kabloları doğru mu? Ayrıntı: Diğer → Konsol.', 'err', 10000);
          this.openSheet('connect');
        }, 4500);
      }
      this.link.send(`T ${S.get('telemetryMs')}`);
      this.link.send(`W ${this._watchdogMs()}`);
      this.mode = 0;
      $('#btnDisconnect').classList.remove('hidden');
      $('#mapEmpty').classList.add('hidden');
      $('#app').classList.remove('offline');
      this._renderUsInfo();
      $$('#btnBle,#btnSerial,#btnSim').forEach((b) => b.classList.toggle('on', b.dataset.kind === this.link.kind));
      if (this.sheet === 'connect') this.openSheet(null,true);
    }
    _onClose() {
      this._sonarWarned = false; this._sonarZeroSince = 0;
      this.usPins = undefined; this._echoSeen = false; this.fwVersion = null;
      this.connected = false;
      this.link = null;
      this.emergencyStop(false);
      this.tele.recv=0;this.tele.l = this.tele.r = 0;
      this._setStatus('off', 'Bağlı değil');
      this.log('Bağlantı kapandı.', 'sys');
      $('#btnDisconnect').classList.add('hidden');
      $('#mapEmpty').classList.remove('hidden');
      $('#app').classList.add('offline');
      this._renderUsInfo();
      $$('#btnBle,#btnSerial,#btnSim').forEach((b) => b.classList.remove('on'));
      this.isSim = false;
    }
    sendConfig() {
      if (!this.connected) return;
      const flags = (S.get('invertM1') ? 1 : 0) | (S.get('invertM2') ? 2 : 0) | (S.get('swapMotors') ? 4 : 0) |
        (S.get('lineInvert') ? 16 : 0) | (S.get('noSonar') ? 64 : 0);
      this.link.send(`K ${flags} ${Math.round(S.get('trim'))}`, 'K');
    }
    _watchdogMs(){return clamp(Number(S.get('watchdogMs'))||700,700,1500)}
    _freshTele(){return this.connected&&this.tele.recv>0&&(performance.now()-this.tele.recv)<Math.max(900,3*S.get('telemetryMs'))}
    _firmwareSafe(){return this.isSim||(/^MEBKIT\s/.test(this.fwVersion||'')&&parseFloat((this.fwVersion||'').split(' ')[1])>=2)}
    _canAuto(requireSensor=true){
      if(!this._freshTele()){toast('Önce bağlantı ve telemetri hazır olmalı.','warn');return false}
      if(!this._firmwareSafe()){toast('Güvenli otomatik hareket için Arduino yazılımını 2.0’a güncelle.','warn',5000);return false}
      if(requireSensor&&this._sonarOff()){toast('Bu görev için mesafe sensörü açık ve bağlı olmalı.','warn');return false}
      return true
    }
    send(line,key){
      if(!this.connected||!this.link||typeof line!=='string'||/[\r\n]/.test(line))return false;
      const parts=line.trim().split(/\s+/);
      if(parts[0]==='M'&&(!this._freshTele()||document.hidden||this._frameError))return false;
      if(parts[0]==='A'&&+parts[1]!==0&&(!this._freshTele()||!this._firmwareSafe()||document.hidden))return false;
      if(parts[0]==='C'&&!this.isSim&&!this._firmwareSafe())return false;
      return this.link.send(line,key)
    }

    _setStatus(cls, text) {
      const el = $('#connStatus');
      el.className = 'chip status ' + cls;
      $('#connText').textContent = text;
    }

    /* ======================= GELEN VERİ ======================= */
    _onLine(line) {
      const p = line.split(',');
      const now = performance.now();
      switch (p[0]) {
        case 'T': {
          const n = p.slice(1).map(Number);
          if(n.length<7||n.some(v=>!Number.isFinite(v))||n[0]<0||n[0]>500||n[1]<0||n[1]>7||Math.abs(n[2])>255||Math.abs(n[3])>255||n[5]<0||n[5]>3||n[6]<0||n[6]>1)return;
          const dtMs = n.length >= 8 && n[7] > 0 ? n[7] : now - (this.tele.recv || now);
          this.tele = { dist: n[0] || 0, bits: n[1] || 0, l: n[2] || 0, r: n[3] || 0, servo: isNaN(n[4]) ? 90 : n[4], mode: n[5] || 0, btn: n[6] || 0, recv: now };
          const th0 = this.pose.th;
          this._integrate(this.tele.l, this.tele.r, Math.min(dtMs, 600) / 1000, this.pose, true);
          if (this.scanning && this.scanning.rotate) this._spinScanTele(th0);
          else this._mapSensor();
          if (this.tele.mode !== this.mode && !this._modePending) { if(this.tele.mode&&!this.mode){this.send('S');}else{this.mode=this.tele.mode;this._renderMode();} }
          this.teleCount++;
          // sonar hiç yankı vermiyorsa kullanıcıyı bir kez uyar
          if (this.tele.dist > 0) {
            this._sonarZeroSince = 0;
            if (this.usPins === false) { this.usPins = { trig: 8, echo: 7 }; this._renderUsInfo(); toast('Mesafe sensörü ölçüm vermeye başladı!', 'ok'); }
          }
          else if (!this._sonarWarned && !this.isSim && !this._sonarOff()) {
            this._sonarZeroSince = this._sonarZeroSince || now;
            if (now - this._sonarZeroSince > 6000) {
              this._sonarWarned = true;
              toast('Mesafe sensöründen ölçüm gelmiyor. Robot yazılımının güncel olduğundan ve sensörün 4 kablosunun takılı olduğundan emin ol; Sensör sekmesinde “Sensörü ara”ya bas.', 'warn', 9000);
              this.log('Sonar yankı almıyor (mesafe sürekli 0).', 'err');
            }
          }
          this.radar.live = this._sonarOff() ? { rel: 0, d: 0 } : { rel: rad(this._beamServo() - 90), d: this.tele.dist };
          if (!this.scanning && !this._sonarOff()) this.radar.addPoint(this.pose.th + rad(this._beamServo() - 90), this.tele.dist, true);
          if (!this.scanning) $('#servoVal').textContent = this.tele.servo + '°';
          if ($('#showTele').checked) this.log(line, 'rx');
          return;
        }
        case 'C': {
          if (p[1] === 'E') {
            if (this.scanning) { const s = this.scanning; this.scanning = null; clearTimeout(s.timer); s.resolve(true); }
            this.log('Tarama tamamlandı.', 'sys');
          } else {
            const a = Number(p[1]), d = Number(p[2]);
            const sa = 90;
            this.radar.addPoint(this.pose.th + rad(sa - 90), d);
            this.radar.live = { rel: rad(sa - 90), d };
            this._mapRay(sa, d, true);
          }
          break;
        }
        case 'P': {
          const id = Number(p[1]);
          if (this.pings.has(id)) { this.rtt = now - this.pings.get(id); this.pings.delete(id); }
          return;
        }
        case 'I':
          if (p[1] === 'US') {
            const pin = (n) => (n >= 14 ? 'A' + (n - 14) : 'D' + n);
            if (p[2] === 'NONE') {
              this.usPins = false;
              this.log('Ultrasonik sensör bulunamadı (hiçbir pinde cevap yok).', 'err');
              if (this._usSearch || !this._usNoneShown) toast('Mesafe sensörü bulunamadı — robot sensörsüz modda çalışacak (sürüş, harita, git, çizgi izleme çalışır). Sorunu bulmak için Sensör sekmesinde “Teşhis”e bas.', 'warn', 9000);
              this._usNoneShown = true;
            } else {
              this.usPins = { trig: +p[2], echo: +p[3] };
              this.log(`Ultrasonik sensör bulundu: TRIG=${pin(+p[2])}, ECHO=${pin(+p[3])}`, 'sys');
              if (this._usSearch || this._usNoneShown) toast(`Mesafe sensörü bulundu (TRIG ${pin(+p[2])}, ECHO ${pin(+p[3])}).`, 'ok');
            }
            this._usSearch = false;
            this._renderUsInfo();
            break;
          }
          if (p[1] === 'USDIAG') { this._usDiag(p.slice(2).map(Number)); break; }
          this.fwVersion = p.slice(1).join(' ');
          this.log(`Robot yazılımı: ${this.fwVersion}`, 'sys');
          if (/^MEBKIT$/.test(p[1]) && parseFloat(p[2]) < 2) toast('Eski yazılım: manuel sürüş kullanılabilir. Otonom güvenlik için 2.0 yazılımını yükle.', 'warn', 8000);
          break;
        case 'E':
          if (p[1] === 'BTN' || p[1] === 'WATCHDOG') {
            this.emergencyStop(false);
            if(S.get('petReact'))this.pet.emote('surprised',{move:false,say:false});
            toast('Robot üzerindeki butonla durduruldu.', 'warn');
          }
          break;
        case 'U':
          break;
      }
      this.log(line, 'rx');
    }

    /* ======================= ODOMETRİ ======================= */
    _integrate(l, r, dt, pose, record) {
      if (dt <= 0) return;
      const st = S.values;
      const vl = MK.wheelSpeed(l, st), vr = MK.wheelSpeed(r, st);
      const v = (vl + vr) / 2;
      const w = ((vr - vl) / st.wheelBase) * st.turnFactor;
      const steps = Math.max(1, Math.ceil(dt / 0.02));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        const thm = pose.th + (w * h) / 2;
        pose.x += v * Math.cos(thm) * h;
        pose.y += v * Math.sin(thm) * h;
        pose.th = normAngle(pose.th + w * h);
      }
      if (!record) return;
      this.lastW = w;
      this.odometer += Math.abs(v) * dt;
      const last = this.trail[this.trail.length - 1];
      if (!last || Math.hypot(last[0] - pose.x, last[1] - pose.y) > 1.5) {
        this.trail.push([pose.x, pose.y]);
        if (this.trail.length > 20000) this.trail.splice(0, 2000);
        this.grid.clearDisc(pose.x, pose.y, 7);
      }
    }
    _updateDisplayPose() {
      const p = { ...this.pose };
      if (this.connected && this.tele.recv) {
        const dt = Math.min(performance.now() - this.tele.recv, 160) / 1000;
        // en güncel komutu kullanarak tahmin et (manuel sürüşte daha akıcı)
        const useOut = this.mode === 0 && !this.scanning;
        this._integrate(useOut ? this.lastSent.l : this.tele.l, useOut ? this.lastSent.r : this.tele.r, dt, p, false);
      }
      this.displayPose = p;
    }
    beamAngle(th, servo) { return th + rad(servo - 90); }
    /* Sensör servo üzerinde değilse her zaman ileri bakar */
    _beamServo() { return 90; }

    /* ======================= HARİTALAMA ======================= */
    _sensorOrigin(pose) {
      const off = S.get('sensorOffset');
      return { x: pose.x + off * Math.cos(pose.th), y: pose.y + off * Math.sin(pose.th) };
    }
    /* Sensör yoksa (bulunamadı ya da ayarlardan kapatıldı) ölçümler haritaya işlenmez */
    _sonarOff() { return !!S.get('noSonar') || (this.usPins === false && !this.isSim); }
    _mapSensor() {
      if (this.scanning || this._sonarOff()) return;
      if (Math.abs(this.lastW) > 1.6) return; // hızlı dönerken ölçümler güvenilmez
      this._mapRay(this._beamServo(), this.tele.dist, false);
    }
    _mapRay(servo, dist, strong) {
      const st = S.values;
      const o = this._sensorOrigin(this.pose);
      const base = this.beamAngle(this.pose.th, servo);
      const fw = strong ? 0.5 : 0.25, hw = strong ? 1.3 : 0.8;
      if (dist > 0 && dist <= st.usMaxRange) {
        for (const off of [-5, 0, 5]) {
          const a = base + rad(off);
          this.grid.ray(o.x, o.y, o.x + dist * Math.cos(a), o.y + dist * Math.sin(a), true, fw, off === 0 ? hw : hw * 0.5);
        }
      } else {
        const L = dist > 0 ? st.usMaxRange : this.isSim ? st.noEchoFree : 0;
        if (L <= 0) return;
        for (const off of strong ? [-4, 0, 4] : [0]) {
          const a = base + rad(off);
          this.grid.ray(o.x, o.y, o.x + L * Math.cos(a), o.y + L * Math.sin(a), false, fw * 0.6, 0);
        }
      }
    }
    scan() {
      if (!this.connected) { toast('Önce robota bağlan.', 'warn'); return Promise.resolve(false); }
      if (this.scanning) return this.scanning.promise;
      if (!this._canAuto(true)) return Promise.resolve(false);
      if (this.mode !== 0) this.setMode(0);
      this.out = { l: 0, r: 0 };
      this.lastSent = { l: 0, r: 0, t: performance.now() };
      this.radar.clear();
      let resolve;
      const promise = new Promise((r) => (resolve = r));
      const timer = setTimeout(() => { if (this.scanning) { this.scanning = null; resolve(false); this.log('Tarama zaman aşımı.', 'err'); } }, 12000);
      this.scanning = { promise, resolve, timer };
      this.pings.clear();
      // Servo yok: yalnız robotu döndürerek tahmini 360° tarama.
      // Sensör sabit: robot yavaşça bir tur döner, ölçümler haritaya işlenir
      clearTimeout(timer);
      const pwm = this._spinPwm(0.9);
      const w = (2 * MK.wheelSpeed(pwm, S.values) / S.get('wheelBase')) * S.get('turnFactor');
      const est = w > 0 ? (2 * Math.PI / w) * 1000 : 8000;
      Object.assign(this.scanning, {
        rotate: true, pwm, turned: 0, t0: performance.now(),
        timer: setTimeout(() => this._endSpinScan(false), clamp(est * 1.8, 5000, 25000)),
      });
      return promise;
    }
    /* istenen açısal hıza (rad/sn) yakın dönüş için PWM */
    _spinPwm(wTarget) {
      const st = S.values;
      const v = (wTarget * st.wheelBase) / (2 * st.turnFactor);
      let pwm = Math.min(255, st.deadzone + 30);
      for (let x = st.deadzone + 30; x <= 255; x += 5) { pwm = x; if (MK.wheelSpeed(x, st) >= v) break; }
      return pwm;
    }
    _spinScanTele(th0) {
      const sc = this.scanning;
      sc.turned += Math.abs(normAngle(this.pose.th - th0));
      this._mapRay(90, this.tele.dist, true);
      this.radar.addPoint(this.pose.th, this.tele.dist);
      if (sc.turned >= 2 * Math.PI + 0.15) this._endSpinScan(true);
    }
    _endSpinScan(ok) {
      const sc = this.scanning;
      if (!sc || !sc.rotate) return;
      this.scanning = null;
      clearTimeout(sc.timer);
      this.out = { l: 0, r: 0 };
      this.send('S');
      this.lastSent = { l: 0, r: 0, t: performance.now() };
      this.log(ok ? 'Tarama tamamlandı (robot bir tur döndü).' : 'Tarama süresi doldu.', ok ? 'sys' : 'err');
      sc.resolve(ok);
    }

    /* ======================= SÜRÜŞ ======================= */
    _manualTarget() {
      const st = S.values;
      const turbo = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.gp.turbo;
      const spd = Math.min(turbo ? st.turboSpeed : st.driveSpeed, this._sonarOff()&&!this.isSim?120:255);
      let x = 0, y = 0, src = 'Klavye';
      if (this.joyVec.active) { x = this.joyVec.x; y = this.joyVec.y; src = 'Joystick'; }
      else if (this.gp.active) { x = this.gp.x; y = this.gp.y; src = 'Oyun kolu'; }
      else {
        const k = this.keys;
        y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
        x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
      }
      this.driveSource = src;
      let l, r;
      if (Math.abs(y) < 0.15) {
        l = x * st.spinRatio; r = -x * st.spinRatio;
      } else {
        l = y + x * st.turnRatio; r = y - x * st.turnRatio;
      }
      const m = Math.max(1, Math.abs(l), Math.abs(r));
      return { l: (l / m) * spd, r: (r / m) * spd };
    }
    _hasDriveInput() {
      const k = this.keys;
      return this.joyVec.active || this.gp.active ||
        ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some((c) => k.has(c));
    }
    _applyBrake(t) {
      const st = S.values;
      this.brakeActive = false;
      if (!st.autoBrake||this._sonarOff()) return t;
      const d = this.tele.dist;
      if (d > 0 && d < st.brakeDist && Math.abs(this._beamServo() - 90) < 25 && t.l + t.r > 0) {
        this.brakeActive = true;
        return { l: 0, r: 0 };
      }
      return t;
    }
    _sendDrive(l, r) {
      l = Math.round(clamp(l, -255, 255));
      r = Math.round(clamp(r, -255, 255));
      const now = performance.now();
      const changed = l !== this.lastSent.l || r !== this.lastSent.r;
      const since = now - this.lastSent.t;
      if((l||r)&&(!this._freshTele()||this._frameError||document.hidden))return;
      if(this._sonarOff()&&!this.isSim){l=clamp(l,-120,120);r=clamp(r,-120,120)}
      if ((changed && since > 45) || ((l || r) && since > 180)) {
        if (this.send(`M ${l} ${r}`, 'M')) {
          if (this.recording && changed) this.recording.events.push([now - this.recording.t0, l, r]);
          this.lastSent = { l, r, t: now };
        }
      }
    }
    emergencyStop(show=true) {
      this._motionEpoch++;
      if(this.keys)this.keys.clear();this._renderKeys();
      this.joyVec={x:0,y:0,active:false};this._joySuppressed=!!(this.joystick&&this.joystick.active);
      this._gpSuppressed=true;this.gp.active=false;
      if(this.pet)this.pet.stopAll();
      if(this.voice){this.voice.task=null;if(typeof this.voice.cancelListen==='function')this.voice.cancelListen()}
      this._stopAutomation();
      this.override=null;if(this.recording)this.recording.events.push([performance.now()-this.recording.t0,0,0]);this.out={l:0,r:0};
      this.mode=0;this._renderMode();this._modePending=false;
      this.send('S');
      this.lastSent={l:0,r:0,t:performance.now()};
      const b=$('#btnStop');if(show&&b&&b.animate)b.animate([{boxShadow:'0 0 0 0 rgba(255,77,109,.8)'},{boxShadow:'0 0 0 18px rgba(255,77,109,0)'}],{duration:500});
    }
    horn() {
      const st = S.values;
      // İki vuruşlu korna: pasif buzzer rezonans frekansına yakın çalınınca en yüksek sesi verir
      const f1 = st.activeBuzzer ? 0 : Math.round(st.hornFreq);
      const f2 = st.activeBuzzer ? 0 : Math.round(st.hornFreq * 0.84);
      this.send(`B ${f1} 170`);
      setTimeout(() => this.send(`B ${f2} 300`), 230);
      if (st.hornPhone && !this.isSim) this._hornAudio();
    }
    _hornAudio() {
      try {
        this._ac = this._ac || new (window.AudioContext || window.webkitAudioContext)();
        const ac = this._ac, t = ac.currentTime;
        const out = ac.createGain();
        const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
        out.connect(lp); lp.connect(ac.destination);
        out.gain.value = 0;
        // dıt — dııt (araba kornası gibi iki ton birlikte)
        for (const [a, b] of [[0, 0.17], [0.23, 0.53]]) {
          out.gain.setValueAtTime(0, t + a);
          out.gain.linearRampToValueAtTime(0.35, t + a + 0.015);
          out.gain.setValueAtTime(0.35, t + b - 0.02);
          out.gain.linearRampToValueAtTime(0, t + b);
        }
        for (const f of [392, 494]) {
          const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
          o.connect(out); o.start(t); o.stop(t + 0.6);
        }
      } catch (e) { /* ses yok */ }
    }
    setMode(m) {
      if (!this.connected) { toast('Önce robota bağlan.', 'warn'); return; }
      if(m!==0&&!this._canAuto(m!==1))return false;
      if ((m === 2 || m === 3) && this._sonarOff()) { toast(`${MODE_NAMES[m]} modu mesafe sensörü gerektiriyor. Sensörsüz kullanılabilen otonom mod: Çizgi izle.`, 'warn', 6000); return; }
      if (m !== 0) {this.emergencyStop(false);}
      this.mode = m;
      this.out = { l: 0, r: 0 };
      this.lastSent = { l: 0, r: 0, t: performance.now() };
      this._modePending = true;
      setTimeout(() => (this._modePending = false), 400);
      this.send(`A ${m} ${Math.min(S.get('modeSpeed'),this._sonarOff()?120:255)}`,'A');
      this._renderMode();
      if (m) toast(`${MODE_NAMES[m]} modu robotta çalışıyor. Durdurmak için Boşluk veya 1.`, 'info');
    }
    setServo(a) { // sabit HC-SR04, servo yok
      $('#servo').value=90;$('#servoVal').textContent='Sabit';
    }
    /* ======================= NAVİGASYON ======================= */
    goTo(x, y, opts = {}) {
      if (!this.connected) { toast('Önce robota bağlan.', 'warn'); return false; }
      if(!this._canAuto(true))return false;
      if (this.mode !== 0) this.setMode(0);
      if (this.playing) this.stopMacro();
      const path = this.grid.plan(this.pose.x, this.pose.y, x, y, S.get('robotRadius'));
      if (!path) {
        if (!opts.silent) toast('Oraya giden bir yol bulunamadı (engellerle çevrili olabilir).', 'warn');
        opts.onFail && opts.onFail();
        return false;
      }
      this.nav = {
        kind: opts.kind || 'goto', title: opts.title || 'Hedefe gidiliyor', goal: { x, y }, path, idx: 1,
        phase: 'turn', replans: 0, lastCheck: performance.now(), started: performance.now(),
        onArrive: opts.onArrive, onFail: opts.onFail, wpIndex: opts.wpIndex,
      };

      return true;
    }
    _replan(reason) {
      const n = this.nav;
      if (!n) return;
      n.replans++;
      if (n.replans > 10) { this._navFail('Yol tekrar tekrar kapandı, hedeften vazgeçildi.'); return; }
      const path = this.grid.plan(this.pose.x, this.pose.y, n.goal.x, n.goal.y, S.get('robotRadius'));
      if (!path) { this._navFail('Yeni engel nedeniyle yol bulunamadı.'); return; }
      n.path = path; n.idx = 1; n.phase = 'turn';
      this.log(`Yeniden planlandı (${reason}).`, 'sys');
    }
    _navFail(msg) {
      const n = this.nav;
      this.nav = null;
      this.out = { l: 0, r: 0 };
      this.send('S');
      if (n && n.kind !== 'explore') toast(msg, 'warn');
      n && n.onFail && n.onFail();
    }
    _navArrive() {
      const n = this.nav;
      this.nav = null;
      this.out = { l: 0, r: 0 };
      this._sendDrive(0, 0);
      if (n.kind === 'goto' || n.kind === 'home') toast(n.kind === 'home' ? 'Eve dönüldü.' : 'Hedefe ulaşıldı.', 'ok');
      n.onArrive && setTimeout(() => n.onArrive(), 250);
    }
    _navStep() {
      const n = this.nav;
      const st = S.values;
      const p = this.displayPose;
      const now = performance.now();
      if (this.scanning) return { l: 0, r: 0 };
      // Yeni engel var mı?
      if (now - n.lastCheck > 600) {
        n.lastCheck = now;
        if (this.grid.pathBlocked([{ x: p.x, y: p.y }, ...n.path.slice(n.idx)], st.robotRadius)) { this._replan('yolda engel'); if (!this.nav) return { l: 0, r: 0 }; }
      }
      let guard = 0;
      let wp, dx, dy, d, final;
      for (;;) {
        wp = n.path[n.idx];
        dx = wp.x - p.x; dy = wp.y - p.y; d = Math.hypot(dx, dy);
        final = n.idx === n.path.length - 1;
        const tol = final ? st.goalTolerance : Math.max(st.goalTolerance, 9);
        if (d >= tol) break;
        n.idx++;
        n.phase = 'turn';
        if (n.idx >= n.path.length) { this._navArrive(); return { l: 0, r: 0 }; }
        if (guard++ > 50) break;
      }
      const err = normAngle(Math.atan2(dy, dx) - p.th);
      const minPwm = st.deadzone + 45;
      if (Math.abs(err) > rad(24) || (n.phase === 'turn' && Math.abs(err) > rad(7))) {
        n.phase = 'turn';
        const w = clamp(Math.abs(err) * 220, minPwm, Math.max(minPwm, st.navTurnSpeed)) * Math.sign(err);
        return { l: -w, r: w };
      }
      n.phase = 'drive';
      // önde engel?
      const dist = this.tele.dist;
      if (dist > 0 && dist < st.brakeDist + 4 && Math.abs(this._beamServo() - 90) < 20 && d > dist) {
        this._replan('önde engel');
        return { l: 0, r: 0 };
      }
      let v = st.navSpeed;
      if (final) v = Math.max(minPwm + 10, Math.min(st.navSpeed, st.navSpeed * (d / 35)));
      const corr = clamp(err * 2.6, -0.55, 0.55) * v;
      return { l: v - corr, r: v + corr };
    }
    goHome() {
      this._stopAutomation();
      this.goTo(this.home.x, this.home.y, { kind: 'home', title: 'Eve dönülüyor' });
    }
    runRoute() {
      if(!this._canAuto(true))return;
      if (!this.waypoints.length) { toast('Önce haritaya rota noktaları ekle (Rota aracı).', 'warn'); return; }
      this._stopAutomation();
      this.route = { i: 0 };
      this._routeNext();
    }
    _routeNext() {
      if (!this.route) return;
      if (this.route.i >= this.waypoints.length) {
        if (this.patrol && this.waypoints.length > 1) this.route.i = 0;
        else { this.route = null; toast('Rota tamamlandı.', 'ok'); return; }
      }
      const i = this.route.i;
      const w = this.waypoints[i];
      const ok = this.goTo(w.x, w.y, {
        kind: 'route', wpIndex: i,
        title: `${this.patrol ? 'Devriye' : 'Rota'}: nokta ${i + 1}/${this.waypoints.length}`,
        onArrive: () => { if (this.route) { this.route.i++; this._routeNext(); } },
        onFail: () => { this.route = null; },
      });
      if (!ok) this.route = null;
    }

    /* ---- Otomatik keşif (frontier tabanlı) ---- */
    async explore() {
      if (this.exploring) { this._stopAutomation('Keşif durduruldu.'); return; }
      if (!this.connected) { toast('Önce robota bağlan.', 'warn'); return; }
      if(!this._canAuto(true))return;
      this._stopAutomation();
      this.exploring = true;
      this.failedTargets = [];
      this._renderExplore();
      toast('Otomatik keşif başladı: robot tarar, bilinmeyen bölgelere gider ve haritayı çıkarır.', 'info', 5000);
      let rounds = 0;
      while (this.exploring && this.connected && rounds++ < 60) {
        this.exploreState = 'Çevre taranıyor';
        await this.scan();
        if (!this.exploring) break;
        await MK.sleep(200);
        const p = this.pose;
        const st = S.values;
        let fr = this.grid.frontiers(st.robotRadius)
          .filter((f) => Math.hypot(f.x - p.x, f.y - p.y) > 30)
          .filter((f) => !this.failedTargets.some((t) => Math.hypot(t.x - f.x, t.y - f.y) < 25));
        fr.forEach((f) => { f.score = Math.hypot(f.x - p.x, f.y - p.y) - f.size * 2.5; });
        fr.sort((a, b) => a.score - b.score);
        this.frontiers = fr;
        if (!fr.length) { toast('Keşif tamamlandı: ulaşılabilir bilinmeyen bölge kalmadı.', 'ok', 5000); break; }
        let reached = null;
        for (const f of fr.slice(0, 6)) {
          if (!this.exploring) break;
          this.exploreState = `Yeni bölgeye gidiliyor (${rounds}. tur)`;
          const res = await new Promise((resolve) => {
            const ok = this.goTo(f.x, f.y, { kind: 'explore', title: 'Otomatik keşif', silent: true, onArrive: () => resolve(true), onFail: () => resolve(false) });
            if (!ok) resolve(false);
          });
          if (res) { reached = f; break; }
          this.failedTargets.push(f);
        }
        if (!reached && this.exploring) {
          if (!fr.slice(0, 6).length) break;
        }
      }
      this.exploring = false;
      this.frontiers = [];
      this._renderExplore();
    }
    _stopAutomation(msg) {
      if (this.scanning && this.scanning.rotate) this._endSpinScan(false);
      const had = this.nav || this.exploring || this.route || this.playing || this.override;
      if (this.nav) { const n = this.nav; this.nav = null; n.onFail && n.onFail(); }
      if (this.exploring) { this.exploring = false; this.frontiers = []; this._renderExplore(); }
      this.route = null;
      if (this.playing) this.stopMacro(true);
      this.override = null;
      if (had) {
        this.out = { l: 0, r: 0 };
        this.send('S');
        this.lastSent = { l: 0, r: 0, t: performance.now() };
        if (msg) toast(msg, 'info');
      }
    }

    /* ======================= MAKROLAR ======================= */
    _loadMacros() { try { return JSON.parse(localStorage.getItem(MACRO_KEY) || '[]'); } catch (e) { return []; } }
    _saveMacros() { try { localStorage.setItem(MACRO_KEY, JSON.stringify(this.macros)); } catch (e) { /* yok say */ } }
    toggleRecord() {
      if (this.recording) {
        const rec = this.recording;
        this.recording = null;
        rec.events.push([performance.now() - rec.t0, 0, 0]);
        const dur = performance.now() - rec.t0;
        if (rec.events.length < 3) toast('Kayıt boş: kayıt sırasında robotu sürmelisin.', 'warn');
        else {
          const name = `Makro ${this.macros.length + 1}`;
          this.macros.push({ name, dur, events: rec.events });
          this._saveMacros();
          toast(`${name} kaydedildi (${(dur / 1000).toFixed(1)} sn).`, 'ok');
        }
      } else {
        if (!this.connected) { toast('Önce robota bağlan.', 'warn'); return; }
        this.recording = { t0: performance.now(), events: [[0, this.lastSent.l, this.lastSent.r]] };
        toast('Kayıt başladı. Robotu klavye/joystick ile sür, bitince tekrar bas.', 'info');
      }
      this._renderMacros();
    }
    playMacro(i) {
      if(!this._canAuto(true)||!this.macros[i])return;
      this._stopAutomation();
      if (this.mode !== 0) this.setMode(0);
      this.playing = { i, t0: performance.now(), m: this.macros[i] };
      this._renderMacros();
    }
    stopMacro(silent) {
      this.playing = null;
      this.out = { l: 0, r: 0 };
      this.send('S');
      if (!silent) this._renderMacros();
      else setTimeout(() => this._renderMacros());
    }
    _macroStep() {
      const pl = this.playing;
      const t = performance.now() - pl.t0;
      if (t > pl.m.dur) { this.stopMacro(); toast('Makro bitti.', 'ok'); return { l: 0, r: 0 }; }
      let cur = [0, 0, 0];
      for (const e of pl.m.events) { if (e[0] <= t) cur = e; else break; }
      return { l: cur[1], r: cur[2] };
    }

    /* ======================= KALİBRASYON ======================= */
    calib(action) {
      const st = S.values;
      if (['straight', 'deadStart', 'speedRun', 'turnRun'].includes(action) && !this.connected) { toast('Önce robota bağlan.', 'warn'); return; }
      const run = (l, r, ms) => {
        this._stopAutomation();
        if (this.mode !== 0) this.setMode(0);
        this.override = { l, r, until: performance.now() + ms };
      };
      if (action === 'm1' || action === 'm2') {
        if (!this.connected) { toast('Önce robota bağlan.', 'warn'); return; }
        // ham motor testi: yön/yer değiştirme ayarlarını geçici olarak kapat
        const keep = (S.get('servoInvert') ? 8 : 0) | (S.get('lineInvert') ? 16 : 0) | (S.get('sonarOnServo') ? 32 : 0);
        this.send(`K ${keep} 0`, 'K');
        run(action === 'm1' ? 170 : 0, action === 'm1' ? 0 : 170, 900);
        clearTimeout(this._mtRestore);
        this._mtRestore = setTimeout(() => this.sendConfig(), 1100);
        $$(`[data-mt="${action}"]`).forEach((x) => x.classList.remove('hidden'));
        return;
      }
      switch (action) {
        case 'straight': run(200, 200, 2000); break;
        case 'speedRun': run(200, 200, 1500); break;
        case 'turnRun': run(-170, 170, 1500); break;
        case 'deadStart':
          this._stopAutomation();
          this.override = { l: 30, r: 30, until: performance.now() + 20000, ramp: true, t0: performance.now() };
          $('#calDead').textContent = '';
          break;
        case 'deadMark': {
          const o = this.override;
          if (o && o.ramp) {
            const v = Math.max(0, Math.round(o.l) - 5);
            this.override = null;
            this.send('S');
            S.set('deadzone', v);
            $('#calDead').textContent = `Ölü bölge = ${v}`;
            this._renderSettings();
          }
          break;
        }
        case 'speedCalc': {
          const d = parseFloat($('#calDist').value);
          if (!(d > 0)) { toast('Ölçtüğün mesafeyi cm olarak yaz.', 'warn'); return; }
          const norm = (200 - st.deadzone) / (255 - st.deadzone);
          if (norm <= 0) { toast('Ölü bölge 200’den büyük olamaz.', 'err'); return; }
          const ms = Math.round((d / (1.5 * norm)) * 10) / 10;
          S.set('maxSpeed', ms);
          $('#calSpeedRes').textContent = `Tam hız = ${ms} cm/sn`;
          this._renderSettings();
          break;
        }
        case 'turnCalc': {
          const dd = parseFloat($('#calDeg').value);
          if (!(dd > 0)) { toast('Robotun kaç derece döndüğünü yaz.', 'warn'); return; }
          const v = MK.wheelSpeed(170, st);
          const predicted = ((2 * v) / st.wheelBase) * 1.5; // turnFactor = 1 için
          if (predicted <= 0) { toast('Önce hız kalibrasyonunu yap.', 'warn'); return; }
          const f = Math.round((rad(dd) / predicted) * 100) / 100;
          S.set('turnFactor', f);
          $('#calTurnRes').textContent = `Dönüş katsayısı = ${f}`;
          this._renderSettings();
          break;
        }
      }
    }
    _motorTestResult() {
      const a = this._mt.m1, b = this._mt.m2, res = $('#calMotorRes');
      if (!a || !b) { res.textContent = !a ? 'Şimdi Motor 1’i dene.' : 'Şimdi Motor 2’yi dene.'; return; }
      if (a.side === b.side) { res.textContent = 'İki motor aynı tarafta görünüyor — testi tekrarla.'; return; }
      const swap = a.side === 'R';
      S.set('swapMotors', swap);
      S.set('invertM1', a.dir < 0);
      S.set('invertM2', b.dir < 0);
      this._renderSettings();
      res.textContent = `Ayarlandı: yer değiştir ${swap ? 'açık' : 'kapalı'}, Motor 1 ${a.dir < 0 ? 'ters' : 'düz'}, Motor 2 ${b.dir < 0 ? 'ters' : 'düz'}. W ile dene!`;
      toast('Motor ayarları kaydedildi.', 'ok');
    }
    _overrideStep() {
      const o = this.override;
      const now = performance.now();
      if (now > o.until) { this.override = null; this.send('S'); return { l: 0, r: 0 }; }
      if (o.ramp) {
        const v = Math.min(255, 30 + ((now - o.t0) / 1000) * 18);
        o.l = o.r = v;
        if (v >= 255) { this.override = null; this.send('S'); }
      }
      return { l: o.l, r: o.r };
    }

    /* ======================= ANA DÖNGÜ ======================= */
    _frame(now) {
      try{
      const dt = Math.min(0.1, (now - this._last) / 1000);
      this._last = now;
      this._pollGamepad();
      this._updateDisplayPose();

      const drv = this._hasDriveInput();
      if (drv) {
        this.pet.userInput();
        if (this.voice.task) { this.voice.task = null; this.override = null; }
      }
      if(this.connected&&!this._freshTele()){
        if(this.tele.recv&&(!this._staleStopped)){this._staleStopped=true;this.emergencyStop(false);this._setStatus('warn','Telemetri kesildi · DUR')}
      }else this._staleStopped=false;
      if (this.connected&&!document.hidden&&!this._frameError&&this._freshTele()) {
        let target = null;
        let smooth = false;
        if (this.override) target = this._overrideStep();
        else if (this.scanning) {
          if (this.scanning.rotate && this._hasDriveInput()) { this._endSpinScan(false); target = { l: 0, r: 0 }; }
          else target = this.scanning.rotate ? { l: -this.scanning.pwm, r: this.scanning.pwm } : null;
        }
        else if (this._hasDriveInput() && (this.nav || this.playing || this.exploring || this.route)) {
          this._stopAutomation('Manuel müdahale: otomatik görev iptal edildi.');
        }
        if (!this.override && !this.scanning) {
          if (this.playing) target = this._macroStep();
          else if (this.nav) target = this._navStep();
          else if (this.exploring) target = { l: 0, r: 0 };
          else if (this.mode === 0) {
            const pt = drv || !this._firmwareSafe() || this._sonarOff() ? null : this.pet.drive();
            if (pt) target = pt;
            else {
              target = this._manualTarget();
              smooth = S.get('smooth');
            }
          } else if (this._hasDriveInput()) {
            this.setMode(0);
          }
        }
        if (target) {
          target=this._applyBrake(target);if(this.brakeActive){this.out={l:0,r:0};smooth=false;}
          if (smooth) {
            const step = S.get('accel') * dt;
            const app = (cur, tgt) => {
              // fren/yön değişimi daha hızlı
              const k = Math.sign(cur) !== Math.sign(tgt) || Math.abs(tgt) < Math.abs(cur) ? 2.2 : 1;
              return cur + clamp(tgt - cur, -step * k, step * k);
            };
            this.out = { l: app(this.out.l, target.l), r: app(this.out.r, target.r) };
          } else this.out = { l: target.l, r: target.r };
          this._sendDrive(this.out.l, this.out.r);
        }
      }
      this.pet.tick(dt, now);
      this.map.draw();
      this.radar.heading = this.displayPose.th;
      this.radar.wheels = { l: this.connected ? this.tele.l : 0, r: this.connected ? this.tele.r : 0 };
      this.radar.draw();
      }catch(e){if(!this._frameError){this._frameError=true;this.log('Güvenlik duruşu: '+(e.message||e),'err');this.emergencyStop(false)}}
      finally { requestAnimationFrame((t)=>this._frame(t)) }
    }
    _heartbeat(){if(this.connected&&!document.hidden&&!this._frameError&&this._freshTele()&&this.mode!==0&&this._firmwareSafe()){
        this.send('P 0','heartbeat');
      }}
    _ping() {
      if (!this.connected || this.scanning || document.hidden) return;
      const id = ++this.pingId % 10000;
      this.pings.set(id, performance.now());
      if (this.pings.size > 10) this.pings.delete(this.pings.keys().next().value);
      this.send(`P ${id}`,'ping');
      if (!this.scanning && performance.now() - this.tele.recv > 2500 && this.link && this.link.connected) this._setStatus('warn', 'Robottan veri gelmiyor');
      else if (this.link && this.link.connected) this._setStatus('on', this.link.name || this.link.label);
    }
    _pollGamepad() {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const gp = [...pads].find((p) => p && p.connected);
      if (!gp) { this.gp.active = false;this._gpSuppressed=false; return; }
      const dz = (v) => (Math.abs(v) < 0.14 ? 0 : v);
      this.gp.x = dz(gp.axes[0] || 0);
      this.gp.y = -dz(gp.axes[1] || 0);
      if(!this.gp.x&&!this.gp.y)this._gpSuppressed=false;
      this.gp.active = !this._gpSuppressed&&(this.gp.x !== 0 || this.gp.y !== 0);
      const btn = (i) => gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.5);
      this.gp.turbo = btn(7);
      const edge = (i) => btn(i) && !this.gp.prev[i];
      if (edge(0)) this.horn();
      if (edge(1)) this.emergencyStop();
      if (edge(2)) this.scan();
      this.gp.prev = gp.buttons.map((b) => b.pressed);
    }

    /* ======================= ARAYÜZ ======================= */
    _initUI() {
      MK.hydrateIcons();
      $('#btnBle').dataset.kind = 'ble';
      $('#btnSerial').dataset.kind = 'serial';
      $('#btnSim').dataset.kind = 'sim';
      $('#btnBle').onclick = () => this.connect('ble');
      $('#btnSerial').onclick = () => this.connect('serial');
      $('#btnSim').onclick = () => this.connect('sim');
      $('#btnDisconnect').onclick = () => this.disconnect();
      $$('#mapEmpty [data-act]').forEach((b) => (b.onclick = () => this.connect(b.dataset.act)));
      $('#btnStop').onclick = () => this.emergencyStop();
      $('#btnHorn').onclick = () => this.horn();
      $('#btnScan').onclick = () => this.scan();
      $('#btnCenterServo').onclick = () => this.setServo(90);
      $('#btnRadarClear').onclick = () => this.radar.clear();
      $('#btnUsDiag').onclick = () => {
        if (!this.connected) { toast('Önce robota bağlan.', 'warn'); return; }
        if (this.fwVersion && /^MEBKIT /.test(this.fwVersion) && parseFloat(this.fwVersion.split(' ')[1]) < 1.3) { toast('Teşhis için robot yazılımını güncelle (1.3).', 'warn'); return; }
        this.send('S'); this.send('Q');
        $('#usDiagRes').textContent = 'Test ediliyor…';
      };
      $('#btnUsFind').onclick = () => {
        if (!this.connected) { toast('Önce robota bağlan.', 'warn'); return; }
        this._usSearch = true; this.send('S'); this.send('D');
        toast('Sensör aranıyor…', 'info');
      };
      if ($('#heroBot')) MK.heroBot($('#heroBot'));
      const sp = $('#speed');
      sp.value = S.get('driveSpeed');
      $('#speedVal').textContent = sp.value;
      sp.oninput = () => { S.set('driveSpeed', +sp.value); };
      $('#servo').oninput = (e) => this.setServo(+e.target.value);
      $$('.mode').forEach((b) => (b.onclick = () => this.setMode(+b.dataset.mode)));

      const joy = this.joystick = new MK.Joystick($('#joy'));
      joy.on('change',(x,y)=>{if(!joy.active)this._joySuppressed=false;
        if(this._joySuppressed)return;this.joyVec={x,y,active:joy.active};});

      // ayar bağlı kontroller
      $$('[data-setting]').forEach((el) => this._bindSettingEl(el));
      S.on('change', (k) => {
        $$('[data-setting]').forEach((el) => { if (el.dataset.setting === k || k === '*') this._syncSettingEl(el); });
        if (k === 'driveSpeed' || k === '*') { $('#speed').value = S.get('driveSpeed'); $('#speedVal').textContent = S.get('driveSpeed'); }
        if (['invertM1','invertM2','swapMotors','lineInvert','noSonar','trim','*'].includes(k)){this.emergencyStop(false);this.sendConfig()}
        if (k === 'sonarOnServo' || k === '*') this._renderSensorMode();
        if (k === 'noSonar' || k === '*') this._renderUsInfo();
        if ((k === 'telemetryMs' || k === '*') && this.connected) this.send(`T ${S.get('telemetryMs')}`);
        if ((k === 'watchdogMs' || k === '*') && this.connected) this.send(`W ${this._watchdogMs()}`);
        if (k === 'modeSpeed' && this.connected && this.mode) this.send(`A ${this.mode} ${S.get('modeSpeed')}`, 'A');
        if (k === 'cellSize') { this.grid = new MK.Grid(S.get('cellSize')); toast('Hücre boyutu değişti, harita sıfırlandı.', 'info'); }
        if (k !== '*' && this._settingsOpen) this._syncSettingsModal(k);
      });

      // modallar
      $('#btnSettings').onclick = () => this._openModal('settingsModal');
      $('#btnHelp').onclick = () => this._openModal('helpModal');
      $('#btnSettings2').onclick = () => this._openModal('settingsModal');
      $('#btnHelp2').onclick = () => this._openModal('helpModal');
      // alt paneller
      $$('.tb[data-sheet]').forEach((b) => (b.onclick = () => {
        const n = b.dataset.sheet;
        this.openSheet(n === 'drive' || n === this.sheet ? null : n);
      }));
      $$('[data-sheet-close]').forEach((b) => (b.onclick = () => this.openSheet(null)));
      $('#connStatus').onclick = () => this.openSheet(this.sheet === 'connect' ? null : 'connect');
      $$('[data-close]').forEach((b) => (b.onclick = () => this._closeModals()));
      $$('.modal').forEach((m) => m.addEventListener('pointerdown', (e) => { if (e.target === m) this._closeModals(); }));
      $$('.tab').forEach((t) => (t.onclick = () => {
        $$('.tab').forEach((x) => x.classList.toggle('active', x === t));
        $$('.tab-pane').forEach((p) => p.classList.toggle('active', p.id === t.dataset.tab));
      }));
      $('#btnResetSettings').onclick = () => { if (confirm('Tüm ayarlar varsayılana dönsün mü?')) { S.reset(); this._renderSettings(); toast('Ayarlar sıfırlandı.', 'ok'); } };
      $$('[data-calib]').forEach((b) => (b.onclick = () => this.calib(b.dataset.calib)));
      this._mt = {};
      $$('[data-mt] button').forEach((b) => (b.onclick = () => {
        const m = b.parentElement.dataset.mt;
        this._mt[m] = { side: b.dataset.side, dir: +b.dataset.dir };
        $$('button', b.parentElement).forEach((x) => x.classList.toggle('on', x === b));
        this._motorTestResult();
      }));

      // makrolar
      $('#btnRec').onclick = () => this.toggleRecord();

      // konsol
      $('#cmdForm').onsubmit = (e) => {
        e.preventDefault();
        const v = $('#cmdInput').value.trim();
        if (!v) return;
        if (!this.connected) { toast('Önce robota bağlan.', 'warn'); return; }
        if(/^[SIKDQ](?: |$)/.test(v))this.emergencyStop(false);
        if(!this.send(v))toast('Komut gönderilemedi; bağlantı ve güvenlik durumunu kontrol et.','warn');
        $('#cmdInput').value = '';
      };

      // harita butonları
      $('#zoomIn').onclick = () => this.map.zoom(1.3);
      $('#zoomOut').onclick = () => this.map.zoom(1 / 1.3);
      $('#btnFollow').onclick = () => this._setFollow(!this.map.follow);
      $('#btnFit').onclick = () => this.map.fitAll();
      $('#btnGoHome').onclick = () => this.goHome();
      $('#btnExplore').onclick = () => this.explore();
      $('#btnResetPose').onclick = () => this.resetPose();
      $('#btnClearMap').onclick = () => { if (confirm('Harita, iz ve rota silinsin mi?')) this.clearMap(); };
      $('#btnSaveMap').onclick = () => this.saveMapFile();
      $('#btnLoadMap').onclick = () => this.loadMapFile();
      if($('#btnRestoreMap'))$('#btnRestoreMap').onclick=()=>this._restoreMap(true);
      $('#btnPng').onclick = async () => { const b = await this.map.toPNG(); MK.download(`mebkit-harita-${this._stamp()}.png`, b); };
      $('#btnRunRoute').onclick = () => this.runRoute();
      $('#chkPatrol').onchange = (e) => { this.patrol = e.target.checked; };
      $('#btnUndoWp').onclick = () => { this.waypoints.pop(); this._renderRoute(); };
      $('#btnClearWp').onclick = () => { this.waypoints = []; this.route = null; this._renderRoute(); };
      $('#btnCancelNav').onclick = () => this._stopAutomation('Görev iptal edildi.');

      window.addEventListener('beforeunload', () => { if (this.connected) this.send('S'); this._autosave(true); });
      this._renderMode();
      this._renderSensorMode();
    }
    _usDiag([i7, i8, a, b]) {
      let msg, kind = 'err';
      if (a > 0) { msg = `Sensör çalışıyor (TRIG D8, ECHO D7): ölçülen ${Math.round(a / 58)} cm. “Sensörü ara”ya bas.`; kind = 'ok'; }
      else if (b > 0) { msg = `Trig/Echo kabloları ters olabilir (ölçülen ${Math.round(b / 58)} cm). Gücü kapatıp TRIG D8/ECHO D7 olarak düzelt.`; kind = 'ok'; }
      else if (i7 || i8) msg = `Echo hattı sürekli açık (D7=${i7}, D8=${i8}). Genelde GND kablosu takılı değildir ya da sensör arızalıdır.`;
      else msg = 'Sensörden hiç cevap yok. En olası sebepler: 5V veya GND kablosu takılı değil / yanlış pinde, kablolar ULTRASONIC soketinde değil ya da sensör arızalı. Elinde başka HC-SR04 varsa onu dene.';
      this.log(`Ultrasonik teşhis: D7=${i7} D8=${i8} t8e7=${a}µs t7e8=${b}µs → ${msg}`, kind === 'ok' ? 'sys' : 'err');
      toast(msg, kind, 12000);
      const el = $('#usDiagRes');
      if (el) el.textContent = msg;
    }
    _renderUsInfo() {
      const el = $('#usInfo');
      if (!el) return;
      const pin = (n) => (n >= 14 ? 'A' + (n - 14) : 'D' + n);
      const u = this.usPins;
      const off = this.connected && this._sonarOff();
      $('#sonarlessNote') && $('#sonarlessNote').classList.toggle('hidden', !off);
      $('#app').classList.toggle('no-sonar', off);
      el.innerHTML = !this.connected ? 'Robot bağlı değil' : S.get('noSonar') ? 'Kapalı (ayarlardan)' : u === false ? '<b class="bad">Bulunamadı</b>' : u ? `Bulundu · TRIG <b>${pin(u.trig)}</b> · ECHO <b>${pin(u.echo)}</b>` : 'Bilinmiyor (eski robot yazılımı?)';
    }
    _renderSensorMode() {
      const onServo = false;
      $$('.servo-only').forEach((e) => e.classList.toggle('hidden', !onServo));
      const sb = $('#btnScan span');
      if (sb) sb.textContent = onServo ? 'Çevreyi tara' : 'Tara (360°)';
    }
    _bindPet() {
      const p = this.pet;
      const nm = $('#petName');
      const setName = () => { $('#tbPetName').textContent = p.name; if (document.activeElement !== nm) nm.value = p.name; };
      p.onName = setName; setName();
      nm.addEventListener('input', () => { p.name = nm.value.trim() || 'Mebo'; setName(); });
      nm.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') nm.blur(); });
      $('#btnPet').onclick = () => p.pet();
      $('#petFaceWrap').onclick = () => p.pet();
      $('#btnAlive').onclick = () => {if(!p.alive&&this.connected&&!this._canAuto(true))return;p.setAlive(!p.alive)};
      $$('.mic').forEach((b) => (b.onclick = () => this.voice.listen()));
      const txt=$('#voiceText'),btn=$('#voiceSend');
      if(txt&&btn){const submit=()=>{const v=txt.value.trim();if(v){this.voice.handle([v]);txt.value=''}};btn.onclick=submit;
      txt.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();submit()}})}
      const g = $('#emoGrid');
      g.innerHTML = Object.entries(MK.PET_EMO).map(([k, e]) => `<button class="emo" data-emo="${k}"><span>${e.icon}</span><small>${e.name}</small></button>`).join('');
      g.onclick = (e) => { const b = e.target.closest('[data-emo]'); if (b) p.emote(b.dataset.emo); };
      p._renderStats();
    }
    openSheet(name,keep=false) {
      this.sheet = name || null;
      $$('.sheet').forEach((sh) => sh.classList.toggle('open', sh.id === 'sheet-' + name));
      $$('.tb[data-sheet]').forEach((b) => b.classList.toggle('active', b.dataset.sheet === (name || 'drive')));
      $('#app').classList.toggle('sheet-open', !!name);
      if(!keep)this.emergencyStop(false);
    }
    _bindSettingEl(el) {
      const k = el.dataset.setting;
      this._syncSettingEl(el);
      const ev = el.type === 'checkbox' ? 'change' : 'input';
      el.addEventListener(ev, () => {
        const v = el.type === 'checkbox' ? el.checked : parseFloat(el.value);
        S.set(k, v);
      });
    }
    _syncSettingEl(el) {
      const k = el.dataset.setting;
      const v = S.get(k);
      if (el.type === 'checkbox') el.checked = !!v; else el.value = v;
      $$(`[data-setting-val="${k}"]`).forEach((b) => (b.textContent = v));
    }
    _bindMap() {
      const m = this.map;
      this._setTool(matchMedia('(pointer: coarse)').matches ? 'pan' : 'goto');
      $$('.tool').forEach((b) => (b.onclick = () => this._setTool(b.dataset.tool)));
      m.on('goto', (x, y) => { this._stopAutomation(); this.goTo(x, y); });
      m.on('waypoint', (x, y) => { this.waypoints.push({ x, y }); this._renderRoute(); });
      m.on('sethome', (x, y) => { this.home = { x, y }; toast('Ev noktası ayarlandı.', 'ok'); this._setTool('goto'); });
      m.on('follow', (f) => $('#btnFollow').classList.toggle('on', f));
      m.on('mouse', (x, y) => {
        const p = this.pose;
        this._mouseText = `x ${x.toFixed(0)}  y ${y.toFixed(0)} cm  ·  robota ${Math.hypot(x - p.x, y - p.y).toFixed(0)} cm`;
      });
      $('#map').addEventListener('pointerleave', () => (this._mouseText = ''));
      this._setFollow(true);
    }
    _setTool(t) {
      this.map.tool = t;
      $$('.tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
      this._renderRoute();
      $('#map').style.cursor = t === 'pan' ? 'grab' : 'crosshair';
    }
    _setFollow(f) {
      this.map.follow = f;
      $('#btnFollow').classList.toggle('on', f);
    }
    _renderRoute() {
      $('#wpCount').textContent = this.waypoints.length;
      $('#routePanel').classList.toggle('hidden', !(this.map && this.map.tool === 'route') && !this.waypoints.length);
    }
    _renderExplore() {
      const b = $('#btnExplore');
      b.classList.toggle('on', this.exploring);
      b.querySelector('span').textContent = this.exploring ? 'Keşfi durdur' : 'Otomatik keşif';
    }
    _renderMode() {
      $$('.mode').forEach((b) => b.classList.toggle('active', +b.dataset.mode === this.mode));
    }
    _renderKeys() {}
    _renderMacros() {
      const ul = $('#macroList');
      const rb = $('#btnRec');
      rb.classList.toggle('rec-on', !!this.recording);
      rb.querySelector('span').textContent = this.recording ? 'Kaydı bitir' : 'Kaydı başlat';
      if (!this.macros.length) { ul.innerHTML = '<li class="empty">Henüz makro yok. Kaydı başlatıp robotu sür.</li>'; return; }
      ul.innerHTML = '';
      this.macros.forEach((m, i) => {
        const li = document.createElement('li');
        const playing = this.playing && this.playing.i === i;
        li.className = playing ? 'playing' : '';
        li.innerHTML = `<span class="mname" title="Yeniden adlandırmak için çift tıkla">${escapeHtml(m.name)}</span><span class="mdur">${(m.dur / 1000).toFixed(1)} sn</span>
          <button class="icon-btn sm" data-a="play" title="${playing ? 'Durdur' : 'Oynat'}">${MK.icon(playing ? 'stop' : 'play')}</button>
          <button class="icon-btn sm" data-a="del" title="Sil">${MK.icon('trash')}</button>`;
        li.querySelector('[data-a=play]').onclick = () => (playing ? this.stopMacro() : this.playMacro(i));
        li.querySelector('[data-a=del]').onclick = () => { this.macros.splice(i, 1); this._saveMacros(); this._renderMacros(); };
        li.querySelector('.mname').ondblclick = () => {
          const n = prompt('Makro adı:', m.name);
          if (n) { m.name = n; this._saveMacros(); this._renderMacros(); }
        };
        ul.appendChild(li);
      });
    }
    _renderSettings() {
      const pane = $('#tabSettings');
      pane.innerHTML = '';
      const groups = {};
      for (const s of S.schema) (groups[s.group] = groups[s.group] || []).push(s);
      for (const [g, items] of Object.entries(groups)) {
        const div = document.createElement('div');
        div.className = 'set-group';
        div.innerHTML = `<h4>${g}</h4>`;
        for (const s of items) {
          const row = document.createElement('div');
          row.className = 'set-row';
          const v = S.get(s.key);
          let ctl;
          if (s.type === 'note') { row.innerHTML = `<p class="hint">${s.label}</p>`; div.appendChild(row); continue; }
          if (s.type === 'bool') ctl = `<label class="sw"><input type="checkbox" data-skey="${s.key}" ${v ? 'checked' : ''}><span></span></label>`;
          else if (s.type === 'range') ctl = `<input type="range" data-skey="${s.key}" min="${s.min}" max="${s.max}" step="${s.step}" value="${v}"><span class="val" data-sval="${s.key}">${v}</span>`;
          else ctl = `<input type="number" data-skey="${s.key}" min="${s.min}" max="${s.max}" step="${s.step}" value="${v}">`;
          row.innerHTML = `<label class="name">${s.label}</label>${ctl}`;
          div.appendChild(row);
        }
        pane.appendChild(div);
      }
      $$('[data-skey]', pane).forEach((el) => {
        const k = el.dataset.skey;
        const sch = S.schema.find((x) => x.key === k);
        const ev = el.type === 'checkbox' ? 'change' : el.type === 'range' ? 'input' : 'change';
        el.addEventListener(ev, () => {
          if (el.type === 'checkbox') { S.set(k, el.checked); return; }
          let v = parseFloat(el.value);
          if (isNaN(v)) return;
          v = clamp(v, sch.min, sch.max);
          if (k === 'cellSize' && !confirm('Hücre boyutunu değiştirmek haritayı sıfırlar. Devam edilsin mi?')) { el.value = S.get(k); return; }
          S.set(k, v);
          const sv = $(`[data-sval="${k}"]`, pane);
          if (sv) sv.textContent = v;
        });
      });
    }
    _syncSettingsModal(k) {
      const el = $(`#tabSettings [data-skey="${k}"]`);
      if (!el) return;
      const v = S.get(k);
      if (el.type === 'checkbox') el.checked = !!v; else el.value = v;
      const sv = $(`#tabSettings [data-sval="${k}"]`);
      if (sv) sv.textContent = v;
    }
    _openModal(id) {
      this._closeModals();
      $('#' + id).classList.remove('hidden');
      this._settingsOpen = id === 'settingsModal';
      if (this._settingsOpen) this._renderSettings();
      this.emergencyStop(false);
    }
    _closeModals() { $$('.modal').forEach((m) => m.classList.add('hidden')); this._settingsOpen = false; }

    _updateUI() {
      const t = this.tele;
      const st = S.values;
      const connected = this.connected;
      // mesafe
      const d = connected ? t.dist : 0;
      if (d > 0) this._echoSeen = true;
      $('#distVal').textContent = !connected ? '–' : d > 0 ? d : this.usPins === false ? 'yok' : this._echoSeen ? '∞' : '–';
      $('#distChip').classList.toggle('danger', connected && d > 0 && d < st.brakeDist);
      // çizgi sensörü
      $('#lsL').classList.toggle('on', connected && !!(t.bits & 4));
      $('#lsC').classList.toggle('on', connected && !!(t.bits & 2));
      $('#lsR').classList.toggle('on', connected && !!(t.bits & 1));
      $('#btnInd').classList.toggle('on', connected && !!t.btn);
      $('#btnInd').textContent = connected && t.btn ? 'basılı' : 'bırakıldı';
      // motorlar
      const ml = connected ? (this.mode === 0 && !this.scanning ? this.lastSent.l : t.l) : 0;
      const mr = connected ? (this.mode === 0 && !this.scanning ? this.lastSent.r : t.r) : 0;
      this._bar('#barL', ml); this._bar('#barR', mr);
      $('#valL').textContent = Math.round(ml);
      $('#valR').textContent = Math.round(mr);
      // konum
      const p = this.displayPose;
      $('#stX').textContent = p.x.toFixed(0);
      $('#stY').textContent = p.y.toFixed(0);
      let h = (90 - deg(p.th)) % 360; if (h < 0) h += 360;
      $('#stTh').textContent = h.toFixed(0);
      const v = (MK.wheelSpeed(t.l) + MK.wheelSpeed(t.r)) / 2;
      $('#stV').textContent = connected ? Math.abs(v).toFixed(0) : '0';
      $('#stOdo').textContent = (this.odometer / 100).toFixed(2);
      $('#stCells').textContent = this.grid.cells.size;
      // bağlantı teşhisi
      const dg = $('#connDiag');
      if (dg) {
        const l = this.link;
        dg.classList.toggle('hidden', !l || !connected);
        if (l && connected) dg.innerHTML = `<span>Giden <b>${l.stats.tx}</b></span><span>Gelen <b class="${l.stats.rx ? '' : 'bad'}">${l.stats.rx}</b></span>${l.uartInfo ? `<span>Kanal <b>${l.uartInfo}</b></span>` : ''}`;
      }
      // üst metrikler
      $('#mRtt').textContent = connected && this.rtt != null ? `${Math.round(this.rtt)} ms` : '–';
      $('#mRate').textContent = !connected ? '–' : this.scanning ? 'tarama' : `${this.teleRate} Hz`;
      const mp = $('#modePill');
      mp.textContent = this.nav ? 'Navigasyon' : this.exploring ? 'Keşif' : this.playing ? 'Makro' : this.pet.sleeping ? 'Uyuyor' : this.pet.alive ? 'Kendi kendine' : MODE_NAMES[this.mode] || 'Manuel';
      mp.classList.toggle('hidden', !(connected && (this.nav || this.exploring || this.playing || this.mode || this.pet.alive || this.pet.sleeping)));
      $('#brakeWarn').classList.toggle('show', this.brakeActive);
      $('#coords').textContent = this._mouseText || '';
      // navigasyon durumu
      const ns = $('#navStatus');
      const busy = this.nav || this.exploring || this.playing || this.scanning;
      ns.classList.toggle('hidden', !busy);
      if (busy) {
        let title = '', sub = '';
        if (this.nav) {
          const n = this.nav;
          let rem = Math.hypot(n.path[n.idx] ? n.path[n.idx].x - p.x : 0, n.path[n.idx] ? n.path[n.idx].y - p.y : 0);
          for (let i = n.idx; i < n.path.length - 1; i++) rem += Math.hypot(n.path[i + 1].x - n.path[i].x, n.path[i + 1].y - n.path[i].y);
          title = this.exploring ? `Otomatik keşif — ${this.exploreState || ''}` : n.title;
          sub = `${(rem / 100).toFixed(2)} m kaldı · ${n.phase === 'turn' ? 'dönüyor' : 'ilerliyor'}${n.replans ? ` · ${n.replans} kez yeniden planlandı` : ''}`;
        } else if (this.scanning) { title = this.exploring ? 'Otomatik keşif — çevre taranıyor' : 'Çevre taranıyor'; sub = this.scanning.rotate ? `Robot kendi etrafında dönüyor · ${Math.round(deg(this.scanning.turned))}° / 360°` : 'Sensör 0°→180° dönüyor…'; }
        else if (this.exploring) { title = 'Otomatik keşif'; sub = this.exploreState || ''; }
        else if (this.playing) { title = `Makro oynatılıyor: ${this.playing.m.name}`; sub = `${((performance.now() - this.playing.t0) / 1000).toFixed(1)} / ${(this.playing.m.dur / 1000).toFixed(1)} sn`; }
        $('#navTitle').textContent = title;
        $('#navSub').textContent = sub;
      }
    }
    _bar(sel, v) {
      const el = $(sel);
      const f = clamp(Math.abs(v) / 255, 0, 1) * 50;
      el.style.width = f + '%';
      el.style.left = v >= 0 ? '50%' : 50 - f + '%';
      el.classList.toggle('neg', v < 0);
    }

    /* ======================= KONSOL ======================= */
    log(text, cls = 'sys') {
      const box = $('#log');
      const d = document.createElement('div');
      d.className = 'l ' + cls;
      const tm = new Date().toLocaleTimeString('tr-TR', { hour12: false });
      d.innerHTML = `<span class="t">${tm}</span>${cls === 'tx' ? '→ ' : cls === 'rx' ? '← ' : ''}${escapeHtml(text)}`;
      const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 30;
      box.appendChild(d);
      while (box.childElementCount > 400) box.firstChild.remove();
      if (atBottom) box.scrollTop = box.scrollHeight;
    }
    _logTx(l) {
      if (!$('#showTele').checked && (l[0] === 'M' || l[0] === 'P' || l[0] === 'V')) return;
      this.log(l, 'tx');
    }

    /* ======================= KLAVYE ======================= */
    _bindKeyboard() {
      const driveCodes = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight']);
      window.addEventListener('keydown', (e) => {
        const tag = (e.target.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') { if (e.key === 'Escape') e.target.blur(); return; }
        const modalOpen = $$('.modal').some((m) => !m.classList.contains('hidden'));
        if (e.code === 'Escape') { if (modalOpen) this._closeModals(); else this._stopAutomation('İptal edildi.'); return; }
        if (modalOpen) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (driveCodes.has(e.code)) {
          e.preventDefault();
          if(!e.repeat||this.keys.has(e.code))this.keys.add(e.code);
          this._renderKeys();
          return;
        }
        if (e.repeat && !['KeyQ', 'KeyE', 'KeyZ', 'KeyX', 'Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract'].includes(e.code)) return;
        switch (e.code) {
          case 'Space': e.preventDefault(); this.emergencyStop(); break;
          case 'KeyH': this.horn(); break;
          case 'KeyV': this.voice.listen(); break;
          case 'KeyL': this.pet.pet(); break;
          case 'KeyR': this.scan(); break;
          case 'KeyQ': case 'KeyE': break; // servo yok
          case 'KeyZ': S.set('driveSpeed', clamp(S.get('driveSpeed') - 10, 60, 255)); break;
          case 'KeyX': S.set('driveSpeed', clamp(S.get('driveSpeed') + 10, 60, 255)); break;
          case 'KeyF': this._setFollow(!this.map.follow); break;
          case 'KeyG': this.goHome(); break;
          case 'Digit1': case 'Numpad1': this.setMode(0); break;
          case 'Digit2': case 'Numpad2': this.setMode(1); break;
          case 'Digit3': case 'Numpad3': this.setMode(2); break;
          case 'Digit4': case 'Numpad4': this.setMode(3); break;
          case 'Equal': case 'NumpadAdd': this.map.zoom(1.2); break;
          case 'Minus': case 'NumpadSubtract': this.map.zoom(1 / 1.2); break;
          default:
            if (e.key === '?') this._openModal('helpModal');
        }
      });
      window.addEventListener('keyup', (e) => {
        if (this.keys.delete(e.code)) this._renderKeys();
      });
      window.addEventListener('blur',()=>this.emergencyStop(false));
      window.addEventListener('pagehide',()=>this.emergencyStop(false));
      document.addEventListener('visibilitychange',()=>{if(document.hidden)this.emergencyStop(false)});
    }

    /* ======================= HARİTA KAYIT ======================= */
    resetPose() {
      this.pose = { x: this.home.x, y: this.home.y, th: Math.PI / 2 };
      this.displayPose = { ...this.pose };
      this.trail = [];
      if (this.isSim && this.sim) { this.sim.pose = { x: 0, y: 0, th: Math.PI / 2 }; this.pose = { x: 0, y: 0, th: Math.PI / 2 }; }
      this._stopAutomation();
      toast('Robot konumu sıfırlandı (ev noktası, yön: kuzey).', 'ok');
    }
    clearMap() {
      this._stopAutomation();
      this.grid.clear();
      this.trail = [];
      this.waypoints = [];
      this.frontiers = [];
      this.odometer = 0;
      this.radar.clear();
      this._renderRoute();
      try { localStorage.removeItem(MAP_KEY); } catch (e) { /* yok say */ }
      toast('Harita temizlendi.', 'ok');
    }
    _mapData() {
      const step = Math.max(1, Math.floor(this.trail.length / 4000));
      return {
        app: 'MEBKIT-Kontrol', version: 1, savedAt: new Date().toISOString(),
        grid: this.grid.serialize(), pose: this.pose, home: this.home, waypoints: this.waypoints,
        odometer: this.odometer,
        trail: this.trail.filter((_, i) => i % step === 0).map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]),
      };
    }
    _applyMapData(d) {
      if(!d||!d.grid||!Array.isArray(d.grid.cells)||d.grid.cells.length>100000)throw new Error('Geçersiz harita dosyası');
      const cell=Number(d.grid.cell);const point=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.abs(p.x)<=30000&&Math.abs(p.y)<=30000;
      if(!Number.isFinite(cell)||cell<2||cell>20||!d.grid.cells.every(a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite)&&Number.isInteger(a[0])&&Number.isInteger(a[1])&&Math.abs(a[0])<=10000&&Math.abs(a[1])<=10000&&Math.abs(a[2])<=10))throw new Error('Harita ölçüleri geçersiz');
      if(d.pose&&(!point(d.pose)||!Number.isFinite(d.pose.th)||Math.abs(d.pose.th)>Math.PI*4))throw new Error('Robot konumu geçersiz');
      const waypoints=d.waypoints||[],trail=d.trail||[];
      if(!Array.isArray(waypoints)||waypoints.length>500||!waypoints.every(point)||!Array.isArray(trail)||trail.length>20000||!trail.every(a=>Array.isArray(a)&&a.length===2&&a.every(v=>Number.isFinite(v)&&Math.abs(v)<=30000))||d.home&&!point(d.home))throw new Error('Harita rotası geçersiz');
      this.emergencyStop(false);
      if(cell!==S.get('cellSize'))S.set('cellSize',cell);
      this.grid=new MK.Grid(cell);this.grid.load(d.grid);
      this.pose=d.pose||this.pose;this.home=d.home||{x:0,y:0};this.waypoints=waypoints;this.trail=trail;
      this.odometer=Number.isFinite(d.odometer)&&d.odometer>=0?d.odometer:0;
      this.displayPose={...this.pose};this._renderRoute();
    }
    saveMapFile() { MK.download(`mebkit-harita-${this._stamp()}.json`, JSON.stringify(this._mapData())); toast('Harita kaydedildi.', 'ok'); }
    async loadMapFile() {
      const f = await MK.pickFile('.json,application/json');
      if (!f) return;
      try {
        this._stopAutomation();
        this._applyMapData(JSON.parse(await f.text()));
        if (this.isSim && this.sim) this.sim.pose = { ...this.pose };
        this.map.fitAll();
        toast('Harita yüklendi. Robotu kayıttaki konumuna koymayı unutma.', 'ok', 5000);
      } catch (e) { toast('Harita yüklenemedi: ' + e.message, 'err'); }
    }
    _autosave(force) {
      if(!this.grid.cells.size&&!this.trail.length)return;
      if (!force && this._savedVersion === this.grid.version && this._savedTrail === this.trail.length) return;
      this._savedVersion = this.grid.version;
      this._savedTrail = this.trail.length;
      try { localStorage.setItem(MAP_KEY, JSON.stringify(this._mapData())); } catch (e) { /* kota dolu olabilir */ }
    }
    _restoreMap(explicit=false) {
      if(!explicit)return;
      try {
        const raw = localStorage.getItem(MAP_KEY);
        if (!raw) {toast('Kayıtlı harita yok.','info');return;}
        const d = JSON.parse(raw);
        if (!d.grid || !d.grid.cells.length) return;
        this._applyMapData(d);
        if(this.isSim&&this.sim)this.sim.pose={...this.pose};
        this.map.fitAll();toast('Harita geri yüklendi. Robotu doğru konuma yerleştir.','info',5000);this.log('Önceki oturumun haritası geri yüklendi.', 'sys');
      } catch (e) { /* yok say */ }
    }
    _stamp() { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`; }

    /* Simülatör kornası için ses */
    _beepAudio(f, ms, vol = 0.06) {
      try {
        this._ac = this._ac || new (window.AudioContext || window.webkitAudioContext)();
        const o = this._ac.createOscillator(), g = this._ac.createGain();
        o.type = 'square'; o.frequency.value = f;
        g.gain.value = vol;
        o.connect(g); g.connect(this._ac.destination);
        o.start(); o.stop(this._ac.currentTime + ms / 1000);
      } catch (e) { /* ses yok */ }
    }
  }

  function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }

  window.addEventListener('DOMContentLoaded', () => {
    MK.app = new App();
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  });
})(window.MK);
