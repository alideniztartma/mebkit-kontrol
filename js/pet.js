/* MEBKİT Kontrol Merkezi - Karakter: duygular, sesler, canlı yüz,
   kendi kendine yaşama ve sevildikçe öğrenme. */
(function (MK) {
  'use strict';
  const S = MK.Settings;
  const { clamp, lerp } = MK;
  const $ = (s) => document.querySelector(s);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  // Android eski WebView sürümlerinde canvas.roundRect bulunmayabilir.
  function rounded(c,x,y,w,h,r){r=Math.max(0,Math.min(r,w/2,h/2));c.moveTo(x+r,y);c.lineTo(x+w-r,y);c.quadraticCurveTo(x+w,y,x+w,y+r);c.lineTo(x+w,y+h-r);c.quadraticCurveTo(x+w,y+h,x+w-r,y+h);c.lineTo(x+r,y+h);c.quadraticCurveTo(x,y+h,x,y+h-r);c.lineTo(x,y+r);c.quadraticCurveTo(x,y,x+r,y);c.closePath()}
  const STORE = 'mebkit.pet.v1';

  // Ses parçaları [başlangıç Hz, bitiş Hz, ms] — robot yazılımındaki SND tablosuyla aynı sırada
  const SOUNDS = [
    [[900, 1800, 80], [0, 0, 30], [1200, 2400, 90], [0, 0, 30], [2000, 2600, 60], [2600, 3300, 70]],
    [[1400, 900, 350], [0, 0, 70], [1100, 600, 550]],
    [[600, 2900, 160], [0, 0, 40], [2900, 2900, 60]],
    [[1000, 1500, 110], [0, 0, 60], [1100, 1950, 220]],
    [[800, 550, 450], [0, 0, 200], [650, 400, 700]],
    [[1500, 1950, 110], [1950, 1500, 110], [0, 0, 70], [1500, 1950, 110], [1950, 1500, 110], [0, 0, 70], [2100, 2700, 180]],
    [[420, 300, 130], [0, 0, 50], [420, 300, 130], [0, 0, 50], [360, 240, 260]],
    [[1200, 2100, 70], [0, 0, 40], [2100, 1300, 70], [0, 0, 40], [1600, 2700, 130]],
    [[1500, 1000, 120], [0, 0, 60], [1500, 950, 160]],
    [[1000, 1500, 80], [0, 0, 35], [1500, 2300, 110]],
    [[2600, 2600, 35], [2000, 2000, 35], [2600, 2600, 35], [2000, 2000, 35], [2600, 2600, 35], [2000, 2000, 35], [2700, 1600, 200]],
    [[1900, 1400, 60], [0, 0, 35], [1900, 1400, 60], [0, 0, 35], [1950, 1400, 60], [0, 0, 35], [2100, 1500, 90]],
    [[1000, 1400, 50], [1400, 1800, 50], [1800, 2200, 50], [2200, 2600, 50], [0, 0, 40], [2600, 3400, 120]],
    [[700, 1000, 150], [1000, 600, 500]],
  ];
  const soundMs = (n) => SOUNDS[n].reduce((a, s) => a + s[2], 0);

  // Hareketler: [sol, sağ, ms]; hız çarpanı (1 = karakter hızı)
  const rep = (arr, n) => [].concat(...Array(n).fill(arr));
  const GESTURES = {
    wiggle: [...rep([[-1, 1, 140], [1, -1, 140]], 3)],
    sad: [[-0.8, -0.8, 650], [0, 0, 300], [0.85, -0.85, 200]],
    jump: [[-1.25, -1.25, 200], [0, 0, 120]],
    look: [[-1, 1, 220], [0, 0, 500], [1, -1, 440], [0, 0, 500], [-1, 1, 220]],
    nuzzle: rep([[0.9, 0.9, 230], [-0.9, -0.9, 230]], 2),
    shake: rep([[1.1, -1.1, 90], [-1.1, 1.1, 90]], 4),
    hello: [[0.95, 0.95, 220], [0, 0, 120], [-1, 1, 130], [1, -1, 260], [-1, 1, 130]],
    no: [[-1, 1, 130], [1, -1, 260], [-1, 1, 260], [1, -1, 130]],
    nod: rep([[0.95, 0.95, 140], [-0.95, -0.95, 140]], 2),
    flee: [[-1.35, -1.35, 550], ...rep([[1, -1, 80], [-1, 1, 80]], 2)],
    giggle: rep([[0.85, -0.85, 70], [-0.85, 0.85, 70]], 5),
    spin: [[-1.35, 1.35, 1150]],
    dance: [
      ...rep([[1, -1, 180], [-1, 1, 180]], 2), [1, 1, 300], [-1, -1, 300],
      [-1.3, 1.3, 600], ...rep([[0.9, 0.9, 120], [-0.9, -0.9, 120]], 2),
      [1.3, -1.3, 600], ...rep([[1, -1, 90], [-1, 1, 90]], 3), [0, 0, 200],
    ],
  };
  const gestureMs = (g) => GESTURES[g].reduce((a, s) => a + s[2], 0);

  // Duygular: ses numarası, yüz, hareket, konuşma balonu
  const EMO = {
    happy: { name: 'Mutlu', icon: '😊', sound: 0, face: 'happy', gesture: 'wiggle', say: ['Yaşasın!', 'Hihi!', 'Çok mutluyum!'] },
    sad: { name: 'Üzgün', icon: '😢', sound: 1, face: 'sad', gesture: 'sad', say: ['Of…', 'Üzüldüm…'] },
    surprised: { name: 'Şaşkın', icon: '😲', sound: 2, face: 'surprised', gesture: 'jump', say: ['Aa!', 'Vay be!'] },
    curious: { name: 'Meraklı', icon: '🤔', sound: 3, face: 'curious', gesture: 'look', say: ['Bu ne?', 'Hımm?'] },
    sleepy: { name: 'Uykulu', icon: '😴', sound: 4, face: 'sleepy', gesture: null, say: ['Uykum geldi…', 'Hıaaah…'] },
    love: { name: 'Sevgi', icon: '🥰', sound: 5, face: 'love', gesture: 'nuzzle', say: ['Seni seviyorum!', 'Mırr…', '♥'] },
    grumpy: { name: 'Huysuz', icon: '😠', sound: 6, face: 'angry', gesture: 'shake', say: ['Hıh!', 'Rahat bırak!'] },
    hello: { name: 'Merhaba', icon: '👋', sound: 7, face: 'happy', gesture: 'hello', say: ['Merhaba!', 'Selam!'] },
    no: { name: 'Hayır', icon: '🙅', sound: 8, face: 'angry', gesture: 'no', say: ['Hayır!', 'Yoo!'] },
    yes: { name: 'Evet', icon: '👍', sound: 9, face: 'happy', gesture: 'nod', say: ['Tamam!', 'Olur!'] },
    scared: { name: 'Korku', icon: '😱', sound: 10, face: 'scared', gesture: 'flee', say: ['Eyvah!', 'Korktum!'] },
    laugh: { name: 'Gül', icon: '😂', sound: 11, face: 'laugh', gesture: 'giggle', say: ['Hahaha!', 'Kikiki!'] },
    excited: { name: 'Heyecan', icon: '🤩', sound: 12, face: 'excited', gesture: 'spin', say: ['Süper!', 'Hadi!'] },
    sigh: { name: 'İç çek', icon: '😮‍💨', sound: 13, face: 'bored', gesture: null, say: ['Hıhh…', 'Sıkıldım…'] },
    dance: { name: 'Dans', icon: '💃', sound: 12, face: 'excited', gesture: 'dance', say: ['Dans zamanı!'], sounds: [12, 0, 11, 0, 12] },
  };

  // Yüz ifadeleri (yumuşak geçişle karışır)
  const ACC = [212, 255, 142], BLUE = [120, 200, 255], RED = [255, 96, 96], PINK = [255, 122, 182];
  const BASE = { h: 1, w: 1, top: 0, slope: 0, bot: 0, mouth: 0.12, o: 0, heart: 0, asym: 0, shake: 0, blush: 0, closed: 0, bounce: 0, col: ACC };
  const FACES = {
    neutral: {},
    content: { bot: 0.22, mouth: 0.45, blush: 0.2 },
    happy: { bot: 0.42, mouth: 0.75, blush: 0.5 },
    laugh: { bot: 0.58, mouth: 1, blush: 0.6, h: 0.9, bounce: 1 },
    sad: { h: 0.85, top: 0.22, slope: 0.35, mouth: -0.55, col: BLUE },
    bored: { top: 0.4, mouth: -0.1, h: 0.95 },
    angry: { h: 0.85, top: 0.22, slope: -0.42, mouth: -0.35, col: RED },
    surprised: { h: 1.3, w: 1.05, mouth: 0, o: 1 },
    curious: { asym: 0.22, top: 0.08, mouth: 0.05 },
    sleepy: { top: 0.58, mouth: 0, h: 0.95 },
    sleep: { closed: 1, mouth: 0 },
    love: { heart: 1, mouth: 0.8, blush: 0.8, col: PINK },
    scared: { h: 1.15, w: 0.85, top: 0.08, slope: 0.25, shake: 1, mouth: -0.3, col: BLUE },
    excited: { h: 1.15, bot: 0.3, mouth: 1, blush: 0.4, bounce: 1 },
    listen: { h: 1.12, mouth: 0, o: 0.6, asym: 0.08 },
  };
  const faceOf = (n) => Object.assign({}, BASE, FACES[n] || {});

  class Pet {
    constructor(app) {
      this.app = app;
      const st = (() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } })();
      this.name = st.name || 'Mebo';
      this.owner = st.owner || '';
      this.happy = st.happy ?? 70;
      this.energy = st.energy ?? 80;
      this.likes = st.likes || {};          // öğrenme: sevildikten sonra artan duygu ağırlıkları
      this.pets = st.pets || 0;
      this.favSpot = st.favSpot || null;     // en çok sevildiği yer (harita)
      this.spots = st.spots || [];
      this.alive = false;
      this.sleeping = false;
      this.gesture = null;
      this.al = { state: 'idle', until: 0, l: 0, r: 0 };
      this.cur = faceOf('neutral');
      this.faceName = 'neutral';
      this.faceUntil = 0;
      this.look = { x: 0, y: 0, tx: 0, ty: 0, next: 0 };
      this.blink = { next: performance.now() + 2000, t: -1 };
      this.lastEmote = null;
      this.userUntil = 0;
      this._petTimes = [];
      this._prevBrake = false;
      this._t = 0;
      this._bubbleT = null;
      this.canvas = $('#petFace');
      setInterval(() => this._save(), 5000);
    }
    _save() {
      try {
        localStorage.setItem(STORE, JSON.stringify({
          name: this.name, owner: this.owner, happy: Math.round(this.happy), energy: Math.round(this.energy),
          likes: this.likes, pets: this.pets, favSpot: this.favSpot, spots: this.spots.slice(-40),
        }));
      } catch {}
    }

    /* ---------------- Ses ---------------- */
    sound(n) {
      const app = this.app;
      if (app.connected && !app.isSim) app.send(`Y ${n}`);
      if (S.get('petPhone') || app.isSim || !app.connected) this._synth(n);
    }
    _synth(n) {
      try {
        const app = this.app;
        const ac = app._ac = app._ac || new (window.AudioContext || window.webkitAudioContext)();
        if (ac.state === 'suspended') ac.resume();
        const vol = 0.22;
        const g = ac.createGain(); g.gain.value = 0;
        const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4200;
        const o1 = ac.createOscillator(); o1.type = 'triangle';
        const o2 = ac.createOscillator(); o2.type = 'square';
        const g2 = ac.createGain(); g2.gain.value = 0.18;
        o1.connect(lp); o2.connect(g2).connect(lp); lp.connect(g).connect(ac.destination);
        let t = ac.currentTime + 0.02;
        for (const [f0, f1, ms] of SOUNDS[n]) {
          const d = ms / 1000;
          if (f0) {
            for (const o of [o1, o2]) { o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f1, t + d); }
            g.gain.setValueAtTime(0, t);
            g.gain.linearRampToValueAtTime(vol, t + 0.008);
            g.gain.setValueAtTime(vol, t + Math.max(0.01, d - 0.012));
            g.gain.linearRampToValueAtTime(0, t + d);
          } else g.gain.setValueAtTime(0, t);
          t += d;
        }
        o1.start(); o2.start(); o1.stop(t + 0.05); o2.stop(t + 0.05);
      } catch {}
    }

    /* ---------------- Duygu göster ---------------- */
    canMove() {
      const a = this.app;
      return a.connected && a.mode === 0 && !a.nav && !a.exploring && !a.playing && !a.scanning && !a.override;
    }
    emote(key, opt = {}) {
      const e = EMO[key];
      if (!e) return;
      const now = performance.now();
      if (this.sleeping && key !== 'sleepy') this.sleeping = false;
      let dur = soundMs(e.sound);
      if (e.sounds) {
        let at = 0;
        e.sounds.forEach((n) => { setTimeout(() => this.sound(n), at); at += soundMs(n) + 350; });
        dur = at;
      } else if (opt.sound !== false) this.sound(e.sound);
      if (e.gesture && opt.move !== false && this.canMove()) {
        this.gesture = { steps: GESTURES[e.gesture], i: 0, t0: now, acc: 0 };
        dur = Math.max(dur, gestureMs(e.gesture));
      }
      this.setFace(e.face, Math.max(1800, dur + 600));
      if (opt.say !== false) this.bubble(opt.text || pick(e.say));
      this.lastEmote = { key, t: now };
      // duygular ruh halini biraz etkiler
      const dh = { happy: 3, love: 4, laugh: 5, excited: 3, dance: 6, sad: -2, grumpy: -2, scared: -3 }[key] || 0;
      this.happy = clamp(this.happy + dh, 0, 100);
      if (opt.speak && MK.voice) MK.voice.say(opt.speak);
      this._renderStats();
    }
    setFace(name, ms = 2000) { this.faceName = name; this.faceUntil = performance.now() + ms; }
    bubble(text, ms = 2600) {
      const b = $('#petBubble');
      if (!b || !text) return;
      b.textContent = text;
      b.classList.add('show');
      clearTimeout(this._bubbleT);
      this._bubbleT = setTimeout(() => b.classList.remove('show'), ms);
    }

    /* ---------------- Sevme / öğrenme ---------------- */
    pet() {
      const now = performance.now();
      this.pets++;
      this._petTimes = this._petTimes.filter((t) => now - t < 6000).concat(now);
      // öğrenme: az önce yaptığı şey sevildiyse onu daha sık yapar
      if (this.lastEmote && now - this.lastEmote.t < 7000) {
        const k = this.lastEmote.key;
        this.likes[k] = clamp((this.likes[k] || 1) + 0.6, 0.2, 8);
      }
      // en sevildiği yer
      const p = this.app.pose;
      if (this.app.connected && p) {
        this.spots.push({ x: Math.round(p.x), y: Math.round(p.y) });
        this.favSpot = this._favSpot();
      }
      const wasSleeping = this.sleeping;
      this.happy = clamp(this.happy + 18, 0, 100);
      this.energy = clamp(this.energy + 4, 0, 100);
      if (wasSleeping) { this.sleeping = false; this.emote('hello', { text: 'Günaydın!' }); }
      else if (this._petTimes.length >= 5) { this._petTimes = []; this.emote('laugh', { text: 'Gıdıklanıyorum!' }); }
      else this.emote('love', { text: pick(['Seni seviyorum!', 'Mırr…', 'Bir daha!', this.owner ? `Seni seviyorum ${this.owner}!` : 'Hehe']) });
      this._renderStats();
    }
    _favSpot() {
      if (this.spots.length < 3) return null;
      let best = null, bn = 0;
      for (const a of this.spots) {
        const n = this.spots.filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < 40).length;
        if (n > bn) { bn = n; best = a; }
      }
      return bn >= 3 ? best : null;
    }
    // ruh haline ve öğrendiklerine göre bir duygu seç
    _chooseEmote() {
      const opts = this.happy < 30 ? { sad: 3, sigh: 3, curious: 1, grumpy: 1 } :
        this.happy > 70 ? { happy: 2, laugh: 1.2, excited: 1, curious: 1.5, hello: 0.8, love: 1, dance: 0.6 } :
        { curious: 2.5, happy: 1.2, sigh: 1, hello: 0.8, yes: 0.5 };
      let sum = 0;
      const w = Object.entries(opts).map(([k, v]) => { const x = v * (this.likes[k] || 1); sum += x; return [k, x]; });
      let r = Math.random() * sum;
      for (const [k, x] of w) { if ((r -= x) <= 0) return k; }
      return 'curious';
    }

    /* ---------------- Kendi kendine yaşama ---------------- */
    setAlive(on) {
      this.alive = !!on;
      this.gesture = null;
      this.al = { state: 'idle', until: performance.now() + 1200, l: 0, r: 0 };
      if (on) {
        if (!this.app.connected) MK.toast('Robot bağlı değil: yalnızca yüz ve sesler çalışır.', 'warn');
        else if (this.app._sonarOff()) MK.toast('Mesafe sensörü yok: robot kısa adımlarla dolaşır. Masa üstünde çalıştırma!', 'warn', 6000);
        this.emote('excited', { move: false, text: 'Özgürüm!' });
      } else if (this.app.connected) { this.app.send('S'); this.app.out = { l: 0, r: 0 }; }
      this._renderStats();
    }
    stopAll() {
      this.gesture = null;
      if (this.alive) this.setAlive(false);
    }
    userInput() { this.userUntil = performance.now() + 4000; this.gesture = null; }

    // app._frame çağırır (manuel modda, kullanıcı sürmüyorken). Motor hedefi ya da null döner.
    drive() {
      const now = performance.now();
      if (this.gesture) return this._gestureStep(now);
      if (!this.alive || now < this.userUntil) return null;
      return this._aliveStep(now);
    }
    _gestureStep(now) {
      const g = this.gesture;
      while (g.i < g.steps.length && now - g.t0 >= g.acc + g.steps[g.i][2]) { g.acc += g.steps[g.i][2]; g.i++; }
      if (g.i >= g.steps.length) { this.gesture = null; return { l: 0, r: 0 }; }
      const spd = S.get('petSpeed');
      const [l, r] = g.steps[g.i];
      return { l: clamp(l * spd, -255, 255), r: clamp(r * spd, -255, 255) };
    }
    _aliveStep(now) {
      const a = this.al;
      if (this.sleeping) return { l: 0, r: 0 };
      const sonar = !this.app._sonarOff();
      const d = this.app.tele.dist;
      if (a.state === 'wander' && sonar && d > 0 && d < 28) {
        // önüne bir şey çıktı
        const k = Math.random() < 0.5 ? 'surprised' : 'curious';
        const dir = Math.random() < 0.5 ? 1 : -1;
        this.emote(k, { move: false });
        this.gesture = { steps: [[-1, -1, 380], [0, 0, 250], [dir, -dir, rnd(350, 750)]], i: 0, t0: now, acc: 0 };
        this.al = { state: 'idle', until: now + 2500, l: 0, r: 0 };
        return this._gestureStep(now);
      }
      if (now >= a.until) this._nextState(now, sonar);
      return { l: this.al.l, r: this.al.r };
    }
    _nextState(now, sonar) {
      const spd = S.get('petSpeed');
      const prev = this.al.state;
      if (this.energy < 15) { this.fallAsleep(); return; }
      if (prev === 'wander' || prev === 'turn' || prev === 'go') { this.al = { state: 'idle', until: now + rnd(1500, 4000), l: 0, r: 0 }; return; }
      const r = Math.random();
      if (r < 0.42) {
        const c = rnd(-0.3, 0.3);
        this.al = { state: 'wander', until: now + (sonar ? rnd(1200, 3500) : rnd(450, 1000)), l: spd * (1 + c), r: spd * (1 - c) };
      } else if (r < 0.64) {
        const dir = Math.random() < 0.5 ? 1 : -1;
        this.al = { state: 'turn', until: now + rnd(250, 800), l: dir * spd, r: -dir * spd };
      } else if (r < 0.7 && this.favSpot && this.app.connected) {
        // en sevdiği yere gitmeyi dener
        this.bubble('En sevdiğim yere gidiyorum!');
        this.setAlive(false);
        this.app.goTo(this.favSpot.x, this.favSpot.y);
      } else {
        const k = this._chooseEmote();
        this.emote(k);
        if (k === 'sigh' && this.happy < 30) this.bubble(this.owner ? `${this.owner}, beni sever misin?` : 'Beni sever misin?');
        this.al = { state: 'idle', until: now + rnd(2500, 4500), l: 0, r: 0 };
      }
    }
    fallAsleep() {
      this.sleeping = true;
      this.gesture = null;
      this.al = { state: 'idle', until: 0, l: 0, r: 0 };
      this.sound(4);
      this.setFace('sleep', 1e9);
      this.bubble('İyi geceler…', 3000);
      if (this.app.connected) this.app.send('S');
    }
    wake() {
      if (!this.sleeping) return;
      this.sleeping = false;
      this.faceUntil = 0;
      this.emote('hello', { text: 'Uyandım!' });
    }

    /* ---------------- Olaylar ---------------- */
    onConnect() { setTimeout(() => { if (S.get('petReact') && this.app.connected) this.emote('hello', { move: false, speak: `Merhaba${this.owner ? ' ' + this.owner : ''}, ben ${this.name}!` }); }, 1600); }
    onButton() { if (S.get('petReact')) this.pet(); }

    /* ---------------- Her kare ---------------- */
    tick(dt, now) {
      this._t += dt;
      const app = this.app;
      // ruh hali yavaşça değişir
      this.happy = clamp(this.happy - dt / 18, 0, 100);
      if (this.sleeping) {
        this.energy = clamp(this.energy + dt * 2, 0, 100);
        if (this.energy >= 95) this.wake();
      } else {
        const moving = Math.abs(app.out.l) + Math.abs(app.out.r) > 40;
        this.energy = clamp(this.energy - dt * (moving ? 0.5 : 0.04), 0, 100);
      }
      if (app.connected && app._hasDriveInput()) this.happy = clamp(this.happy + dt * 0.4, 0, 100);
      // sürerken engele yaklaşınca tepki
      if (S.get('petReact') && app.brakeActive && !this._prevBrake && !this.gesture) this.emote('scared', { move: false, say: false });
      this._prevBrake = app.brakeActive;
      if (this.canvas && this.canvas.offsetParent) this._draw(dt, now);
      if ((this._statT = (this._statT || 0) + dt) > 0.5) { this._statT = 0; this._renderStats(); }
    }
    _moodFace() {
      if (this.sleeping) return 'sleep';
      if (MK.voice && MK.voice.listening) return 'listen';
      if (this.energy < 25) return 'sleepy';
      if (this.happy > 70) return 'content';
      if (this.happy < 25) return 'bored';
      return 'neutral';
    }
    _renderStats() {
      const h = $('#petHappy'), e = $('#petEnergy');
      if (h) h.style.width = this.happy.toFixed(0) + '%';
      if (e) e.style.width = this.energy.toFixed(0) + '%';
      const al = $('#btnAlive');
      if (al) { al.classList.toggle('on', this.alive); al.querySelector('span').textContent = this.alive ? 'Yaşıyor… (durdur)' : 'Kendi kendine yaşa'; }
      const lk = $('#petLearn');
      if (lk) {
        const top = Object.entries(this.likes).filter(([, v]) => v > 1.2).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => EMO[k] ? EMO[k].icon + ' ' + EMO[k].name : k);
        lk.textContent = `${this.pets} kez sevildi` + (top.length ? ` · En sevdiği: ${top.join(', ')}` : '') + (this.favSpot ? ' · Haritada en sevdiği yeri biliyor' : '');
      }
    }

    /* ---------------- Yüz çizimi ---------------- */
    _draw(dt, now) {
      const c = this.canvas;
      const dpr = window.devicePixelRatio || 1;
      const W = c.clientWidth, H = c.clientHeight;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
      const g = c.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      // hedef ifade
      const name = now < this.faceUntil ? this.faceName : this._moodFace();
      const tgt = faceOf(name);
      const k = 1 - Math.exp(-dt * 12);
      const p = this.cur;
      for (const key in tgt) {
        if (key === 'col') p.col = p.col.map((v, i) => lerp(v, tgt.col[i], k));
        else p[key] = lerp(p[key], tgt[key], k);
      }
      // bakış: dönerken o yöne, dururken rastgele
      const app = this.app;
      const turn = app.connected ? clamp((app.out.l - app.out.r) / 260, -1, 1) : 0;
      if (Math.abs(turn) > 0.15) { this.look.tx = turn; this.look.ty = 0; this.look.next = now + 800; }
      else if (now > this.look.next && !this.sleeping) {
        const r = Math.random();
        this.look.tx = r < 0.5 ? 0 : rnd(-0.8, 0.8); this.look.ty = r < 0.5 ? 0 : rnd(-0.5, 0.5);
        this.look.next = now + rnd(1200, 3800);
      }
      this.look.x = lerp(this.look.x, this.look.tx, 1 - Math.exp(-dt * 9));
      this.look.y = lerp(this.look.y, this.look.ty, 1 - Math.exp(-dt * 9));
      // göz kırpma
      let blink = 0;
      if (this.blink.t >= 0) {
        this.blink.t += dt;
        blink = Math.sin(Math.min(1, this.blink.t / 0.16) * Math.PI);
        if (this.blink.t > 0.16) { this.blink.t = -1; this.blink.next = now + rnd(2200, 6000) * (Math.random() < 0.15 ? 0.1 : 1); }
      } else if (now > this.blink.next) this.blink.t = 0;

      const bg = g.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#182725'); bg.addColorStop(.48, '#101918'); bg.addColorStop(1, '#0b1113');
      g.clearRect(0, 0, W, H);
      g.fillStyle = bg;
      g.beginPath(); rounded(g,0, 0, W, H, 22); g.fill();
      // Visor highlights and tiny decorative printed status marks.
      g.strokeStyle = 'rgba(219,255,221,.13)'; g.lineWidth = 1; g.beginPath(); rounded(g,7, 7, W - 14, H - 14, 17); g.stroke();
      g.fillStyle = '#d4ff8e'; g.globalAlpha = .5; g.beginPath(); g.arc(18, 18, 2.5, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
      const col = `rgb(${p.col.map((v) => v | 0).join(',')})`;
      const ew0 = Math.min(W * 0.2, H * 0.42), eh0 = H * 0.44;
      const gap = ew0 * 0.55;
      const bounce = Math.sin(this._t * 9) * 4 * p.bounce;
      const shake = Math.sin(this._t * 70) * 2.2 * p.shake;
      const breathe = Math.sin(this._t * 1.6) * 1.5;
      const cy = H * 0.5 + bounce + breathe + this.look.y * eh0 * 0.18;
      const ox = this.look.x * ew0 * 0.45 + shake;

      for (const s of [-1, 1]) {
        const ew = ew0 * p.w;
        let eh = eh0 * p.h * (s === 1 ? 1 + p.asym : 1 - p.asym * 0.5);
        eh *= 1 - 0.92 * Math.max(blink, p.closed);
        const x = W / 2 + s * (ew0 / 2 + gap / 2) + ox;
        const top = cy - eh / 2;
        const outer = x + s * (ew / 2 + 6), inner = x - s * (ew / 2 + 6);
        const yo = top + eh * (p.top + Math.max(0, p.slope)), yi = top + eh * (p.top + Math.max(0, -p.slope));
        g.save();
        if (p.heart <= 0.5 && eh >= 7) {
          // üst göz kapağı (eğim: + dışa doğru düşük = üzgün, − içe doğru düşük = kızgın) ve
          // alt göz kapağı (gülen gözler) kırpma bölgesi olarak uygulanır
          g.beginPath(); g.moveTo(outer, yo); g.lineTo(inner, yi); g.lineTo(inner, top + eh + 40); g.lineTo(outer, top + eh + 40); g.closePath(); g.clip();
          if (p.bot > 0.01) {
            const ry = ew * 0.62;
            g.beginPath(); g.rect(0, 0, W, H);
            g.ellipse(x, top + eh + ry - p.bot * eh * 1.1 + 2, ew * 0.9, ry, 0, 0, Math.PI * 2);
            g.clip('evenodd');
          }
        }
        g.shadowColor = col; g.shadowBlur = 12;
        const eyeLight = g.createLinearGradient(0, top, 0, top + Math.max(eh, 1));
        eyeLight.addColorStop(0, 'rgba(255,255,255,.98)'); eyeLight.addColorStop(.28, col); eyeLight.addColorStop(1, col);
        g.fillStyle = eyeLight; g.strokeStyle = col;
        if (p.heart > 0.5) {
          const sz = ew * 0.55 * (1 + Math.sin(this._t * 8) * 0.06);
          g.beginPath();
          g.moveTo(x, cy + sz * 0.85);
          g.bezierCurveTo(x - sz * 1.3, cy - sz * 0.1, x - sz * 0.75, cy - sz * 1.15, x, cy - sz * 0.45);
          g.bezierCurveTo(x + sz * 0.75, cy - sz * 1.15, x + sz * 1.3, cy - sz * 0.1, x, cy + sz * 0.85);
          g.fill();
        } else if (eh < 7) {
          // kapalı göz: hafif kavis
          g.lineWidth = 5; g.lineCap = 'round';
          g.beginPath(); g.moveTo(x - ew / 2, cy); g.quadraticCurveTo(x, cy + (p.closed > 0.5 ? 9 : 2), x + ew / 2, cy); g.stroke();
        } else {
          g.beginPath(); rounded(g,x - ew / 2, top, ew, eh, Math.min(ew, eh) * 0.32); g.fill();
        }
        g.restore();
        // yanaklar
        if (p.blush > 0.05) {
          g.fillStyle = `rgba(255,110,150,${0.5 * p.blush})`;
          g.beginPath(); g.ellipse(x + s * ew * 0.25, cy + eh0 * 0.55, ew * 0.32, ew * 0.13, 0, 0, Math.PI * 2); g.fill();
        }
      }
      // ağız
      const mw = ew0 * 0.7, my = cy + eh0 * 0.62 + 6;
      g.save();
      g.shadowColor = col; g.shadowBlur = 10; g.strokeStyle = col; g.lineWidth = 4.5; g.lineCap = 'round';
      if (p.o > 0.5) { g.beginPath(); g.ellipse(W / 2 + ox * 0.6, my + 4, mw * 0.16, mw * 0.2 * p.o, 0, 0, Math.PI * 2); g.stroke(); }
      else { g.beginPath(); g.moveTo(W / 2 - mw / 2 + ox * 0.6, my); g.quadraticCurveTo(W / 2 + ox * 0.6, my + p.mouth * mw * 0.45, W / 2 + mw / 2 + ox * 0.6, my); g.stroke(); }
      g.restore();
      // uyku: Zzz
      if (this.sleeping) {
        g.fillStyle = col; g.font = '600 18px system-ui';
        for (let i = 0; i < 3; i++) {
          const ph = (this._t * 0.5 + i / 3) % 1;
          g.globalAlpha = Math.sin(ph * Math.PI);
          g.font = `600 ${12 + ph * 14}px system-ui`;
          g.fillText(i % 2 ? 'z' : 'Z', W * 0.74 + ph * 30, H * 0.36 - ph * 50);
        }
        g.globalAlpha = 1;
      }
    }
  }

  MK.Pet = Pet;
  MK.PET_EMO = EMO;
})(window.MK);
