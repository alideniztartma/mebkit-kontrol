/* MEBKİT Kontrol Merkezi - Bağlantı katmanı (BLE / USB-Seri / Simülatör) */
(function (MK) {
  'use strict';
  const enc = new TextEncoder();

  class Link extends MK.Emitter {
    constructor() {
      super();
      this.connected = false;
      this.queue = [];
      this.busy = false;
      this.rxBuf = '';
      this.stats = { tx: 0, rx: 0, txBytes: 0, rxBytes: 0 };
      this.manualClose = false;
    }
    /* key verilirse kuyrukta aynı anahtarlı eski komutun yerine geçer (ör. motor komutları) */
    send(line, key) {
      if (!this.connected) return false;
      // DUR her şeyden öncelikli; bekleyen eski motor/otonom komutları geri dönmez.
      if (String(line).trim() === 'S') {
        this.queue = [{line:'S',key:'S'}];
        this._pump(); return true;
      }
      if (key) {
        const q = this.queue.find((x) => x.key === key);
        if (q) { q.line = line; return true; }
      }
      if (this.queue.length >= 24) return false;
      this.queue.push({ line, key });
      this._pump();
      return true;
    }
    async _pump() {
      if (this.busy) return;
      this.busy = true;
      try {
        while (this.queue.length && this.connected) {
          const q = this.queue.shift();
          const s = q.line + '\n';
          await this._write(s);
          this.stats.tx++;
          this.stats.txBytes += s.length;
          this.emit('tx', q.line);
        }
      } catch (e) {
        this.queue = [];
        this.emit('error', e);
      } finally {
        this.busy = false;
        if(this.connected && this.queue.length) this._pump();
      }
    }
    _onText(txt) {
      this.stats.rxBytes += txt.length;
      this.rxBuf += txt;
      let i;
      while ((i = this.rxBuf.search(/[\r\n]/)) >= 0) {
        const line = this.rxBuf.slice(0, i).trim();
        this.rxBuf = this.rxBuf.slice(i + 1);
        if (line) { this.stats.rx++; this.emit('line', line); }
      }
      if (this.rxBuf.length > 512) this.rxBuf = '';
    }
    _closed() {
      if (this._closeEmitted) return;
      this._closeEmitted = true;
      this.connected = false;
      this.queue = []; this.rxBuf = '';
      this.emit('close');
    }
  }

  /* ---------- HM-10 / BLE (Web Bluetooth) ---------- */
  const SVC = 0xffe0;
  /* ---- Bilinen BLE seri (UART) modülleri ----
     HM-10 ve klonları (AT-09, CC41, MLT-BT05, JDY-08, HC-08) FFE0/FFE1 kullanır; bazı klonlar
     farklı servis veya ayrı yazma karakteristiği kullanır. Bağlanınca servisler taranır ve uygun
     "bildirim" (robottan gelen) ve "yazma" (robota giden) karakteristikleri otomatik seçilir. */
  const U16 = (x) => `0000${x}-0000-1000-8000-00805f9b34fb`;
  const UART_SERVICES = [
    U16('ffe0'), U16('fff0'), U16('ffb0'), U16('dfb0'), U16('ffd0'), U16('fee7'),
    '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART
    '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Microchip / ISSC
    '0000ffe5-0000-1000-8000-00805f9b34fb',
  ];
  const SKIP_SERVICES = ['1800', '1801', '180a', '180f', '1803', '1802', '1804'].map(U16);
  /* services: [{uuid, characteristics:[{uuid, properties:{notify, indicate, write, writeWithoutResponse}}]}] */
  function pickUart(services) {
    const norm = (u) => String(u).toLowerCase();
    const list = services
      .filter((sv) => UART_SERVICES.includes(norm(sv.uuid)))
      .sort((a, b) => {
        const ia = UART_SERVICES.indexOf(norm(a.uuid)), ib = UART_SERVICES.indexOf(norm(b.uuid));
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
    for (const sv of list) {
      const cs = sv.characteristics || [];
      const nt = cs.find((c) => c.properties.notify) || cs.find((c) => c.properties.indicate);
      const wrBoth = nt && (nt.properties.write || nt.properties.writeWithoutResponse) ? nt : null;
      const wr = wrBoth || cs.find((c) => c.properties.writeWithoutResponse) || cs.find((c) => c.properties.write);
      if (nt && wr) {
        return { svc: norm(sv.uuid), notify: norm(nt.uuid), write: norm(wr.uuid), noResp: !!wr.properties.writeWithoutResponse, notifyChr: nt, writeChr: wr };
      }
    }
    return null;
  }
  const shortU = (u) => (/^0000(....)-0000-1000-8000-00805f9b34fb$/.test(u) ? u.slice(4, 8).toUpperCase() : u.slice(0, 8));
  const UART_HELP = 'Bu cihazda seri haberleşme (UART) servisi bulunamadı. Listeden robotun Bluetooth modülünü (HM-10, BT05, AT-09, MLT-BT05…) seçtiğinden emin ol.';
  class BleLink extends Link {
    constructor(opts = {}) { super(); this.kind = 'ble'; this.label = 'Bluetooth (BLE)'; this.opts = opts; this.dec = new TextDecoder(); }
    static supported() { return !!(navigator.bluetooth && navigator.bluetooth.requestDevice); }
    async connect() {
      const req = this.opts.allDevices
        ? { acceptAllDevices: true, optionalServices: UART_SERVICES }
        : {
            filters: [
              { services: [SVC] },
              { namePrefix: 'HM' }, { namePrefix: 'MLT' }, { namePrefix: 'BT' }, { namePrefix: 'MEB' },
              { namePrefix: 'JDY' }, { namePrefix: 'AT-09' }, { namePrefix: 'CC41' }, { namePrefix: 'DSD' },
            ],
            optionalServices: UART_SERVICES,
          };
      this.device = await navigator.bluetooth.requestDevice(req);
      this.name = this.device.name || 'BLE cihazı';
      this.device.addEventListener('gattserverdisconnected', () => this._onGattDisconnect());
      await this._open();
    }
    async _open() {
      const server = await this.device.gatt.connect();
      let svcs = [];
      try { svcs = await server.getPrimaryServices(); } catch (e) { /* hiç servis yok */ }
      const desc = [];
      for (const sv of svcs) {
        let cs = [];
        try { cs = await sv.getCharacteristics(); } catch (e) { /* yok say */ }
        desc.push({ uuid: sv.uuid, characteristics: cs.map((c) => ({ uuid: c.uuid, properties: c.properties, ref: c })) });
      }
      const u = pickUart(desc);
      if (!u) throw new Error(UART_HELP);
      this.uart = u;
      this.uartInfo = `${shortU(u.svc)} · ${shortU(u.notify)}${u.write !== u.notify ? ' / ' + shortU(u.write) : ''}`;
      this.chr = u.writeChr.ref;
      this.nchr = u.notifyChr.ref;
      if(this._notifyChr && this._notifyFn) this._notifyChr.removeEventListener('characteristicvaluechanged',this._notifyFn);
      this._notifyChr=this.nchr; this._notifyFn=e=>this._onText(this.dec.decode(e.target.value,{stream:true}));
      this.nchr.addEventListener('characteristicvaluechanged',this._notifyFn);
      await this.nchr.startNotifications();
      this.connected = true;
      this._closeEmitted = false;
      this.emit('open');
    }
    async _write(s) {
      const data = enc.encode(s);
      const noResp = this.chr.properties.writeWithoutResponse;
      for (let i = 0; i < data.length; i += 20) {
        const chunk = data.slice(i, i + 20);
        if (noResp && this.chr.writeValueWithoutResponse) await this.chr.writeValueWithoutResponse(chunk);
        else if (this.chr.writeValueWithResponse) await this.chr.writeValueWithResponse(chunk);
        else await this.chr.writeValue(chunk);
      }
    }
    _onGattDisconnect() {
      if (this.manualClose || !this.connected) { this._closed(); return; }
      this.connected = false;
      this.queue = []; this.rxBuf = '';
      this.emit('lost');
      this._reconnect();
    }
    async _reconnect() {
      for (let i = 1; i <= 5 && !this.manualClose; i++) {
        this.emit('reconnecting', i);
        await MK.sleep(800 * i);
        if(this.manualClose) break;
        try { await this._open(); if(this.manualClose) await this.disconnect(); return; } catch (e) { /* tekrar dene */ }
      }
      this._closed();
    }
    async disconnect() {
      this.manualClose = true;
      try { if (this.device && this.device.gatt.connected) this.device.gatt.disconnect(); } catch (e) { /* yok say */ }
      this._closed();
    }
  }


  /* ---------- Android uygulaması: yerel Bluetooth LE (Capacitor) ---------- */
  const SVC128 = '0000ffe0-0000-1000-8000-00805f9b34fb';
  const CHR128 = '0000ffe1-0000-1000-8000-00805f9b34fb';
  class CapBleLink extends Link {
    constructor(opts = {}) { super(); this.kind = 'ble'; this.label = 'Bluetooth (BLE)'; this.opts = opts; this.dec = new TextDecoder(); }
    static supported() { return !!(window.MKNative && window.MKNative.isNative()); }
    get ble() { return window.MKNative.BleClient; }
    async connect() {
      await this.ble.initialize();
      let ok = true;
      try { ok = await this.ble.isEnabled(); } catch (e) { /* bazı cihazlarda desteklenmez */ }
      if (!ok) throw new Error('Telefonun Bluetooth\'u kapalı. Açıp tekrar deneyin.');
      const dev = await this.ble.requestDevice({ optionalServices: UART_SERVICES });
      this.deviceId = dev.deviceId;
      this.name = dev.name || 'BLE cihazı';
      await this._open();
    }
    async _open() {
      await this.ble.connect(this.deviceId, () => this._onGattDisconnect());
      let svcs = [];
      try { svcs = await this.ble.getServices(this.deviceId); } catch (e) { /* yok say */ }
      const u = pickUart(svcs) || (svcs.length ? null : { svc: SVC128, notify: CHR128, write: CHR128, noResp: true });
      if (!u) { try { await this.ble.disconnect(this.deviceId); } catch (e) { /* */ } throw new Error(UART_HELP); }
      this.uart = u;
      this.uartInfo = `${shortU(u.svc)} · ${shortU(u.notify)}${u.write !== u.notify ? ' / ' + shortU(u.write) : ''}`;
      await this.ble.startNotifications(this.deviceId, u.svc, u.notify, (dv) => {
        this._onText(this.dec.decode(dv, { stream: true }));
      });
      this.connected = true;
      this._closeEmitted = false;
      this.emit('open');
    }
    async _write(s) {
      const data = enc.encode(s);
      for (let i = 0; i < data.length; i += 20) {
        const chunk = new DataView(data.slice(i, i + 20).buffer);
        const u = this.uart;
        if (u.noResp) await this.ble.writeWithoutResponse(this.deviceId, u.svc, u.write, chunk);
        else await this.ble.write(this.deviceId, u.svc, u.write, chunk);
        await MK.sleep(8); // ucuz HM-10 klonları peş peşe paketlerde bayt kaybedebiliyor
      }
    }
    _onGattDisconnect() {
      if (this.manualClose || !this.connected) { this._closed(); return; }
      this.connected = false;
      this.queue = []; this.rxBuf = '';
      this.emit('lost');
      this._reconnect();
    }
    async _reconnect() {
      for (let i = 1; i <= 5 && !this.manualClose; i++) {
        this.emit('reconnecting', i);
        await MK.sleep(800 * i);
        if(this.manualClose) break;
        try { await this._open(); if(this.manualClose) await this.disconnect(); return; } catch (e) { /* tekrar dene */ }
      }
      this._closed();
    }
    async disconnect() {
      this.manualClose = true;
      try { await this.ble.disconnect(this.deviceId); } catch (e) { /* yok say */ }
      this._closed();
    }
  }

  /* ---------- USB kablo veya klasik Bluetooth COM portu (Web Serial) ---------- */
  class SerialLink extends Link {
    constructor(opts = {}) { super(); this.kind = 'serial'; this.label = 'USB / COM'; this.baud = opts.baud || 9600; }
    static supported() { return !!navigator.serial; }
    async connect() {
      this.port = await navigator.serial.requestPort();
      await this.port.open({ baudRate: this.baud });
      const info = this.port.getInfo ? this.port.getInfo() : {};
      this.name = info.usbVendorId ? `USB ${info.usbVendorId.toString(16)}:${(info.usbProductId || 0).toString(16)}` : 'Seri port';
      this.connected = true;
      this._closeEmitted = false;
      this._readLoop();
      // Arduino seri port açılınca yeniden başlar: hazır olmasını bekle
      await MK.sleep(1800);
      if (this.connected) this.emit('open');
    }
    async _readLoop() {
      const dec = new TextDecoder();
      while (this.port && this.port.readable && this.connected) {
        this.reader = this.port.readable.getReader();
        try {
          for (;;) {
            const { value, done } = await this.reader.read();
            if (done) break;
            if (value) this._onText(dec.decode(value, { stream: true }));
          }
        } catch (e) {
          break;
        } finally {
          try { this.reader.releaseLock(); } catch (e) { /* yok say */ }
        }
      }
      if (!this.manualClose) this._closed();
    }
    async _write(s) {
      const w = this.port.writable.getWriter();
      try { await w.write(enc.encode(s)); } finally { w.releaseLock(); }
    }
    async disconnect() {
      this.manualClose = true;
      this.connected = false;
      try { if (this.reader) await this.reader.cancel(); } catch (e) { /* yok say */ }
      try { await this.port.close(); } catch (e) { /* yok say */ }
      this._closed();
    }
  }

  /* ---------- Simülatör ---------- */
  class SimLink extends Link {
    constructor(sim) { super(); this.kind = 'sim'; this.label = 'Simülatör'; this.sim = sim; this.name = 'Sanal MEBKİT'; }
    static supported() { return true; }
    async connect() {
      this.connected = true;
      this._closeEmitted = false;
      this.sim.attach((line) => {
        const lat = MK.Settings.get('simLatency');
        setTimeout(() => { if (this.connected) this._onText(line + '\n'); }, lat * (0.7 + Math.random() * 0.6));
      });
      this.sim.reboot();
      this.emit('open');
    }
    async _write(s) {
      const lat = MK.Settings.get('simLatency');
      const line = s.trim();
      // BLE sıralı yazma ve bağlantı iptalini simüle et; eski gecikmiş motor mesajı yeni oturuma taşınmaz.
      await MK.sleep(lat*(.7+Math.random()*.6));
      if(this.connected)this.sim.receive(line);
    }
    async disconnect() {
      this.manualClose = true;
      this.sim.detach();
      this._closed();
    }
  }

  MK.BleLink = BleLink;
  MK.CapBleLink = CapBleLink;
  MK.SerialLink = SerialLink;
  MK.SimLink = SimLink;
})(window.MK);
