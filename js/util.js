/* MEBKİT Kontrol Merkezi - yardımcılar ve ayarlar */
window.MK = window.MK || {};
(function (MK) {
  'use strict';

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rad = (d) => (d * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;
  const normAngle = (a) => {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a < -Math.PI) a += 2 * Math.PI;
    return a;
  };
  // Çok eski Android WebView: ResizeObserver yoksa boyut değişimini izleyen küçük yedek.
  if(typeof window.ResizeObserver==='undefined')window.ResizeObserver=class {
    constructor(cb){this.cb=cb;this.targets=new Map();this.timer=null}
    observe(el){if(!el)return;this.targets.set(el,'');if(this.timer==null)this.timer=setInterval(()=>{let changed=false;for(const [n,old] of this.targets){const v=n.clientWidth+':'+n.clientHeight;if(v!==old){this.targets.set(n,v);changed=true}}if(changed)this.cb()},180)}
    disconnect(){clearInterval(this.timer);this.timer=null;this.targets.clear()}
    unobserve(el){this.targets.delete(el);if(!this.targets.size)this.disconnect()}
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const gauss = () => {
    let u = 0, v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  class Emitter {
    constructor() { this._ev = {}; }
    on(ev, fn) { (this._ev[ev] = this._ev[ev] || []).push(fn); return this; }
    off(ev, fn) { this._ev[ev] = (this._ev[ev] || []).filter((f) => f !== fn); }
    emit(ev, ...args) { (this._ev[ev] || []).slice().forEach((f) => { try { f(...args); } catch (e) { console.error(e); } }); }
  }

  /* ---------------- Ayarlar ---------------- */
  const SCHEMA = [
    { group: 'Motorlar', key: 'invertM1', label: 'Motor 1 (D5/D6) yönünü ters çevir', type: 'bool', def: false },
    { group: 'Motorlar', key: 'invertM2', label: 'Motor 2 (D9/D10) yönünü ters çevir', type: 'bool', def: true },
    { group: 'Motorlar', key: 'swapMotors', label: 'Sol / sağ motorları yer değiştir', type: 'bool', def: true },
    { group: 'Motorlar', key: 'motorHint', label: 'Emin değilsen Kalibrasyon → Motor testi bunları otomatik ayarlar.', type: 'note' },
    { group: 'Motorlar', key: 'trim', label: 'Düz gitme ayarı (trim %) — robot sağa kayıyorsa +, sola kayıyorsa −', type: 'range', min: -30, max: 30, step: 1, def: 0 },

    { group: 'Sürüş', key: 'driveSpeed', label: 'Normal sürüş hızı (PWM)', type: 'range', min: 60, max: 255, step: 5, def: 180 },
    { group: 'Sürüş', key: 'turboSpeed', label: 'Turbo hızı (Shift)', type: 'range', min: 100, max: 255, step: 5, def: 255 },
    { group: 'Sürüş', key: 'turnRatio', label: 'Virajda dönüş keskinliği', type: 'range', min: 0.2, max: 1, step: 0.05, def: 0.55 },
    { group: 'Sürüş', key: 'spinRatio', label: 'Yerinde dönüş hızı oranı', type: 'range', min: 0.3, max: 1, step: 0.05, def: 0.75 },
    { group: 'Sürüş', key: 'smooth', label: 'Yumuşak hızlanma', type: 'bool', def: true },
    { group: 'Sürüş', key: 'accel', label: 'Hızlanma (PWM/sn)', type: 'range', min: 200, max: 3000, step: 50, def: 1100 },
    { group: 'Sürüş', key: 'autoBrake', label: 'Çarpışma freni (önde engel varsa ileri gitme)', type: 'bool', def: true },
    { group: 'Sürüş', key: 'brakeDist', label: 'Fren mesafesi (cm)', type: 'range', min: 5, max: 60, step: 1, def: 18 },
    { group: 'Sürüş', key: 'modeSpeed', label: 'Otonom mod hızı (PWM)', type: 'range', min: 80, max: 255, step: 5, def: 170 },

    { group: 'Odometri / Kalibrasyon', key: 'maxSpeed', label: 'Tam hızda (255) çizgisel hız (cm/sn)', type: 'num', min: 5, max: 200, step: 0.5, def: 45 },
    { group: 'Odometri / Kalibrasyon', key: 'deadzone', label: 'Motor ölü bölge (bu PWM altında tekerler dönmez)', type: 'num', min: 0, max: 200, step: 1, def: 60 },
    { group: 'Odometri / Kalibrasyon', key: 'wheelBase', label: 'Tekerlekler arası mesafe (cm)', type: 'num', min: 5, max: 40, step: 0.1, def: 14.5 },
    { group: 'Odometri / Kalibrasyon', key: 'turnFactor', label: 'Dönüş düzeltme katsayısı', type: 'num', min: 0.2, max: 3, step: 0.01, def: 1 },

    { group: 'Sensörler', key: 'noSonar', label: 'Mesafe sensörünü kapat (yalnız manuel/çizgi; düşük hız)', type: 'bool', def: false },


    { group: 'Sensörler', key: 'lineInvert', label: 'Çizgi sensörü mantığını ters çevir', type: 'bool', def: false },
    { group: 'Sensörler', key: 'sensorOffset', label: 'Ultrasonik sensörün merkeze uzaklığı (cm)', type: 'num', min: 0, max: 30, step: 0.5, def: 16 },
    { group: 'Sensörler', key: 'usMaxRange', label: 'Haritaya işlenecek en uzak ölçüm (cm)', type: 'num', min: 40, max: 400, step: 10, def: 220 },
    { group: 'Sensörler', key: 'noEchoFree', label: 'Yankı yokken boş kabul edilen uzaklık (yalnız simülasyon, cm)', type: 'num', min: 0, max: 300, step: 10, def: 0 },
    { group: 'Sensörler', key: 'telemetryMs', label: 'Telemetri periyodu (ms)', type: 'num', min: 80, max: 400, step: 10, def: 150 },

    { group: 'Harita / Navigasyon', key: 'cellSize', label: 'Harita hücre boyutu (cm) — değişince harita sıfırlanır', type: 'num', min: 2, max: 20, step: 1, def: 5 },
    { group: 'Harita / Navigasyon', key: 'robotRadius', label: 'Robot yarıçapı (engel güvenlik payı, cm)', type: 'num', min: 5, max: 40, step: 1, def: 17 },
    { group: 'Harita / Navigasyon', key: 'navSpeed', label: 'Navigasyon ileri hızı (PWM)', type: 'range', min: 80, max: 255, step: 5, def: 170 },
    { group: 'Harita / Navigasyon', key: 'navTurnSpeed', label: 'Navigasyon dönüş hızı (PWM)', type: 'range', min: 80, max: 255, step: 5, def: 150 },
    { group: 'Harita / Navigasyon', key: 'goalTolerance', label: 'Hedefe varış toleransı (cm)', type: 'num', min: 2, max: 30, step: 1, def: 6 },

    { group: 'Korna', key: 'activeBuzzer', label: 'Aktif buzzer (kendi sesi olan, 2 bacağı farklı uzunlukta). Açıkken buzzer tam güçle çalıştırılır.', type: 'bool', def: false },
    { group: 'Karakter', key: 'petPhone', label: 'Robotun duygu sesleri telefondan da çalsın', type: 'bool', def: true },
    { group: 'Karakter', key: 'voiceTalk', label: 'Robot telefondan konuşarak cevap versin', type: 'bool', def: true },
    { group: 'Karakter', key: 'petReact', label: 'Kendiliğinden tepki versin (bağlanınca selam, engele yaklaşınca korku, butona basınca sevinç)', type: 'bool', def: true },
    { group: 'Karakter', key: 'petSpeed', label: 'Kendi kendine hareket hızı (PWM)', type: 'range', min: 110, max: 230, step: 5, def: 160 },
    { group: 'Korna', key: 'hornFreq', label: 'Korna frekansı (Hz) — pasif buzzer 2700–4000 Hz arasında en yüksek sesi verir', type: 'range', min: 1000, max: 5000, step: 100, def: 3200 },
    { group: 'Korna', key: 'hornPhone', label: 'Korna telefondan da çalsın', type: 'bool', def: true },
    { group: 'Bağlantı', key: 'bleAllDevices', label: 'Bluetooth aramasında tüm cihazları göster', type: 'bool', def: false },
    { group: 'Bağlantı', key: 'serialBaud', label: 'USB / COM port hızı (baud)', type: 'num', min: 1200, max: 115200, step: 1, def: 9600 },
    { group: 'Bağlantı', key: 'watchdogMs', label: 'Bağlantı koparsa robotun duracağı süre (ms)', type: 'num', min: 700, max: 1500, step: 50, def: 700 },

    { group: 'Simülatör', key: 'simNoise', label: 'Gerçekçi hata (motor farkı, kayma, sensör gürültüsü)', type: 'bool', def: true },
    { group: 'Simülatör', key: 'simShowTruth', label: 'Gerçek dünyayı ve gerçek konumu göster', type: 'bool', def: true },
    { group: 'Simülatör', key: 'simLatency', label: 'Simüle Bluetooth gecikmesi (ms)', type: 'num', min: 0, max: 300, step: 5, def: 30 },
  ];

  const STORE_KEY = 'mebkit.settings.v1';
  const Settings = new Emitter();
  Settings.schema = SCHEMA;
  Settings.values = {};
  Settings.defaults = () => SCHEMA.reduce((o,s)=>{o[s.key]=s.def;return o},{});
  Settings.load = function () {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}'); } catch (e) { saved = {}; }
    this.values = Object.assign(this.defaults(), saved);
    // Bozuk/eski ayarlar fiziksel motora tehlikeli değer göndermesin.
    for(const x of SCHEMA){const v=this.values[x.key];
       if(x.type==='bool')this.values[x.key]=typeof v==='boolean'?v:x.def;
       else if(x.type==='num'||x.type==='range')this.values[x.key]=typeof v==='number'&&Number.isFinite(v)?clamp(v,x.min,x.max):x.def}
    this.values.sonarOnServo=false;this.values.servoInvert=false;
    // v2: MEBKİT bağlantı şemasında sağ motor ters döner -> varsayılan olarak düzelt
    if (!(this.values._v >= 2)) { this.values.invertM2 = true; this.values._v = 2; this.save(); }
    if (!(this.values._v >= 3)) { this.values.swapMotors = true; this.values.sonarOnServo = false;
      // 4 tekerlekli MEBKİT ölçüleri
      if (this.values.wheelBase === 13.5) this.values.wheelBase = 16.6;
      if (this.values.sensorOffset === 8) this.values.sensorOffset = 10.5;
      if (this.values.robotRadius === 13) this.values.robotRadius = 15;
      this.values._v = 3;
    }
    if (!(this.values._v >= 4)) {
      // Gerçek MEBKİT: 2 tekerlek + sarhoş teker, sensör önde ~16 cm ileride
      if ([13.5, 16.6].includes(this.values.wheelBase)) this.values.wheelBase = 14.5;
      if ([8, 10.5].includes(this.values.sensorOffset)) this.values.sensorOffset = 16;
      if ([13, 15].includes(this.values.robotRadius)) this.values.robotRadius = 17;
      this.values.sonarOnServo = false;
      this.values._v = 4; this.save(); }
  };
  Settings.save = function () {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(this.values)); } catch (e) { /* yok say */ }
  };
  Settings.get = function (k) { return this.values[k]; };
  Settings.set = function (k, v) {
    if (this.values[k] === v) return;
    this.values[k] = v;
    this.save();
    this.emit('change', k, v);
  };
  Settings.reset = function () {
    this.values = Object.assign(this.defaults(), { _v: 4 });
    this.save();
    this.emit('change', '*');
  };
  Settings.load();

  /* ---------------- Simgeler (çizgi tarzı SVG) ---------------- */
  const P = {
    bluetooth: '<path d="m7 7 10 10-5 5V2l5 5L7 17"/>',
    usb: '<circle cx="10" cy="7" r="1"/><circle cx="4" cy="20" r="1"/><path d="M4.7 19.3 19 5"/><path d="m21 3-3 1 2 2Z"/><path d="M9.26 7.68 5 12l2 5"/><path d="m10 14 5 2 3.5-3.5"/><path d="m18 12 1-1 1 1-1 1Z"/>',
    sim: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2"/>',
    settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
    keyboard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M8 13h.01M12 13h.01M16 13h.01M7 16h10"/>',
    play: '<polygon points="6 3 20 12 6 21 6 3"/>',
    stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
    rec: '<circle cx="12" cy="12" r="7"/>',
    trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    home: '<path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
    target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    route: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
    hand: '<path d="M18 11V6a2 2 0 0 0-4 0v0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>',
    wall: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v6M15 9v6M9 15v6"/>',
    eraser: '<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7M5 11l9 9"/>',
    crosshair: '<circle cx="12" cy="12" r="10"/><path d="M22 12h-4M6 12H2M12 6V2M12 22v-4"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5M12 3v12"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
    plus: '<path d="M5 12h14M12 5v14"/>',
    minus: '<path d="M5 12h14"/>',
    radar: '<path d="M19.07 4.93A10 10 0 0 0 6.99 3.34"/><path d="M4 6h.01"/><path d="M2.29 9.62A10 10 0 1 0 21.31 8.35"/><path d="M16.24 7.76A6 6 0 1 0 8.23 16.67"/><path d="M12 18h.01"/><path d="M17.99 11.66A6 6 0 0 1 15.77 16.67"/><circle cx="12" cy="12" r="2"/><path d="m13.41 10.59 5.66-5.66"/>',
    horn: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"/>',
    compass: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
    explore: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/><path d="m16 16-1.9-1.9"/>',
    repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    terminal: '<path d="m4 17 6-6-6-6M12 19h8"/>',
    gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
    line: '<path d="M3 12h4l3-9 4 18 3-9h4"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/>',
    follow: '<circle cx="12" cy="5" r="3"/><path d="M12 22V8M5 12H2a10 10 0 0 0 20 0h-3"/>',
    manual: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 12h4M8 10v4M15 11h.01M18 13h.01"/>',
    reset: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    focus: '<circle cx="12" cy="12" r="3"/><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/>',
    ruler: '<path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z"/><path d="m14.5 12.5 2-2M11.5 9.5l2-2M8.5 6.5l2-2M17.5 15.5l2-2"/>',
    gamepad: '<path d="M6 12h4M8 10v4M15 13h.01M18 11h.01"/><rect x="2" y="6" width="20" height="12" rx="6"/>',
    zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
    heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3"/>',
    sparkle: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
    layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
  };
  const icon = (name, cls = '') =>
    `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[name] || ''}</svg>`;
  const hydrateIcons = (root = document) => {
    root.querySelectorAll('i[data-icon]').forEach((el) => { el.outerHTML = icon(el.dataset.icon, el.className); });
  };

  /* ---------------- Bildirimler ---------------- */
  const toast = (msg, kind = 'info', ms = 3200) => {
    const box = document.getElementById('toasts');
    if (!box) return;
    const t = document.createElement('div');
    t.className = `toast ${kind}`;
    t.innerHTML = `<span class="dot"></span><span>${msg}</span>`;
    box.appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, ms);
  };

  const download = (filename, content, type = 'application/json') => {
    const blob = content instanceof Blob ? content : new Blob([content], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  };

  const pickFile = (accept) => new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept;
    inp.onchange = () => resolve(inp.files[0] || null);
    inp.click();
  });

  /* Motor hız modeli: PWM -> cm/sn */
  const wheelSpeed = (pwm, s = Settings.values) => {
    const a = Math.abs(pwm);
    const dz = s.deadzone;
    if (a <= dz) return 0;
    return Math.sign(pwm) * s.maxSpeed * clamp((a - dz) / (255 - dz), 0, 1);
  };

  Object.assign(MK, { clamp, lerp, rad, deg, normAngle, sleep, gauss, Emitter, Settings, icon, hydrateIcons, toast, download, pickFile, wheelSpeed });
})(window.MK);
