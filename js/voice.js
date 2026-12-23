/* MEBKİT Kontrol Merkezi - Sesli komut (Türkçe konuşma tanıma) ve robotun konuşması.
   Çevrimdışı kural tabanlı bir "beyin": cümledeki anahtar kelimelerden niyeti bulur. */
(function (MK) {
  'use strict';
  const S = MK.Settings;
  const { normAngle, toast } = MK;
  const $ = (s) => document.querySelector(s);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const N = () => window.MKNative && window.MKNative.isNative && window.MKNative.isNative() ? window.MKNative : null;

  const NUMS = { bir: 1, iki: 2, üç: 3, dört: 4, beş: 5, altı: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10, yirmi: 20, otuz: 30, kırk: 40, elli: 50, altmış: 60, yetmiş: 70, seksen: 80, doksan: 90, yüz: 100, yarım: 0.5 };
  const JOKES = [
    'Robot neden okula gitmiş? Çünkü biraz daha akıllanmak istemiş!',
    'Bilgisayar neden üşümüş? Çünkü pencereleri açık kalmış!',
    'Pilim bitince ne olurum biliyor musun? Bitik bir robot!',
    'Bir robot diğerine ne demiş? Seninle aramızda elektrik var!',
  ];

  class Voice {
    constructor(app, pet) {
      this.app = app;
      this.pet = pet;
      this.listening = false;
      this.task = null; this.listenEpoch=0;
      setInterval(() => this._taskLoop(), 40);
    }
    supported() {
      return !!(N()&&N().OfflineSpeech || window.SpeechRecognition || window.webkitSpeechRecognition);
    }

    /* ---------------- Konuşma ---------------- */
    say(text) {
      if (!text) return;
      this.pet.bubble(text, Math.max(2600, text.length * 75));
      this._log('🤖 ' + text);
      if (!S.get('voiceTalk')) return;
      const nat = N();
      if (nat && nat.TextToSpeech) {
        nat.TextToSpeech.speak({ text, lang: 'tr-TR', rate: 1.05, pitch: 1.5, volume: 1 }).catch(() => {});
      } else if (window.speechSynthesis) {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'tr-TR'; u.pitch = 1.6; u.rate = 1.05;
        speechSynthesis.cancel(); speechSynthesis.speak(u);
      }
    }
    _log(t) {
      const el = $('#voiceLog');
      if (!el) return;
      const li = document.createElement('li');
      li.textContent = t;
      el.prepend(li);
      while (el.children.length > 6) el.lastChild.remove();
    }

    /* ---------------- Dinleme ---------------- */
    cancelListen(){this.listenEpoch++;if(this.rec)try{this.rec.abort()}catch(_){}this.rec=null;const nat=N();if(nat&&nat.OfflineSpeech)nat.OfflineSpeech.cancel().catch(()=>{})}
    async listen() {
      if(this.listening)return;
      const token=++this.listenEpoch,nat=N();
      $$('.mic').forEach(b=>b.classList.add('on'));this.listening=true;
      try{
        let matches=[];
        if(nat&&nat.OfflineSpeech){
          const r=await nat.OfflineSpeech.listen();matches=r&&r.matches||[];
        }else{
          const Rec=window.SpeechRecognition||window.webkitSpeechRecognition;
          if(!Rec)throw new Error('Bu cihazda çevrimdışı ses tanıma yok; yazılı komutu kullan.');
          const r=new Rec();if(!('processLocally' in r))throw new Error('Tarayıcı cihaz içi ses tanımayı desteklemiyor. Yazılı komut çevrimdışı çalışır.');
          r.processLocally=true;r.lang='tr-TR';r.maxAlternatives=1;r.interimResults=false;
          if(typeof Rec.available==='function'){
            const status=await Rec.available({langs:['tr-TR'],processLocally:true});
            if(status==='downloadable'&&typeof Rec.install==='function'){
              if(!await Rec.install({langs:['tr-TR'],processLocally:true}))throw new Error('Türkçe ses paketi indirilemedi.');
            }else if(status!=='available')throw new Error('Türkçe çevrimdışı ses paketi hazır değil.');
          }
          if(token!==this.listenEpoch||document.hidden)return;
          this.rec=r;matches=await new Promise((res,rej)=>{
            let got=[];r.onresult=e=>{got=Array.from(e.results[0]).slice(0,1).map(a=>a.transcript)};
            r.onerror=e=>rej(new Error('Ses tanınamadı: '+e.error));r.onend=()=>res(got);r.start()
          });this.rec=null;
        }
        if(token!==this.listenEpoch||document.hidden)return;
        if(!matches.length){this.say('Bir şey duyamadım.');return}
        // Yalnız ilk aday çalışır; belirsiz alternatifler fiziksel hareket başlatmasın.
        this.handle([matches[0]]);
      }catch(e){if(token===this.listenEpoch)toast(e.message||String(e),'warn',5000)}
      finally{this.rec=null;this.listening=false;$$('.mic').forEach(b=>b.classList.remove('on'))}
    }

    /* ---------------- Anlama ---------------- */
    handle(matches) {
      const list = Array.isArray(matches) ? matches : [matches];
      this._log('🗣 ' + String(list[0]));
      for (const raw of list) {
        const t = ' ' + String(raw).toLocaleLowerCase('tr').replace(/[.,!?;:]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
        if (this._intent(t, raw)) return true;
      }
      this.pet.emote('curious', { move: false, say: false });
      this.say(pick(['Anlamadım, tekrar söyler misin?', 'Hımm, bunu bilmiyorum.', '"Ne yapabilirsin" diye sorabilirsin.']));
      return false;
    }
    _num(t, def) {
      const m = t.match(/(\d+(?:[.,]\d+)?)/);
      if (m) return parseFloat(m[1].replace(',', '.'));
      let v = 0, found = false;
      for (const w of t.split(' ')) if (w in NUMS) { v += NUMS[w]; found = true; }
      return found ? v : def;
    }
    _need(motion = true) {
      const a = this.app;
      if (!a.connected) { this.say('Önce bana bağlanman lazım.'); return false; }
      if(motion&&!a._canAuto(true))return false;
      if (motion) { a._stopAutomation(); this.pet.stopAll(); if (a.mode !== 0) a.setMode(0); }
      return true;
    }
    _intent(t, raw) {
      const a = this.app, p = this.pet, has = (re) => re.test(t);
      // Olumsuz veya durma komutları hiçbir hareketi başlatmaz.
      if(has(/ (dur|durdur|stop|kıpırdama|yeter|gitme|dönme|yürüme|gelme|takip etme|dans etme|hareket etme) /)){a.emergencyStop();this.task=null;p.emote('yes',{move:false,say:false});this.say('Durdum.');return true}
      // isim / tanışma
      let m;
      if ((m = t.match(/ benim adım (\S+)/)) || (m = t.match(/ ben (\S+) (?:im|ım|um|üm|yim|yım|yum|yüm) /))) {
        p.owner = m[1].charAt(0).toLocaleUpperCase('tr') + m[1].slice(1);
        p.emote('happy', { move: false }); this.say(`Tanıştığımıza memnun oldum ${p.owner}!`); return true;
      }
      if ((m = t.match(/ (?:senin )?adın (\S+) olsun/)) || (m = t.match(/ sana (\S+) diyeceğim/))) {
        p.name = m[1].charAt(0).toLocaleUpperCase('tr') + m[1].slice(1);
        if (p.onName) p.onName();
        p.emote('excited', { move: false }); this.say(`Yeni adımı çok sevdim! Ben ${p.name}!`); return true;
      }
      if (has(/ (adın ne|ismin ne|sen kimsin|kimsin) /)) { p.emote('hello', { move: false }); this.say(`Ben ${p.name}! Akıllı bir MEBKİT robotuyum.`); return true; }
      if (has(/ (nasılsın|naber|ne haber|keyfin nasıl) /)) {
        const s = p.sleeping ? 'Uykuluyum…' : p.energy < 25 ? 'Biraz yorgunum, uyusam iyi olacak.' : p.happy > 70 ? 'Harikayım! Seninle olmak çok güzel.' : p.happy < 30 ? 'Biraz canım sıkkın… Beni sever misin?' : 'İyiyim, teşekkürler!';
        p.emote(p.happy < 30 ? 'sigh' : 'happy', { move: false }); this.say(s); return true;
      }
      if (has(/ (ne yapabilirsin|yardım|neler yaparsın|komutlar) /)) {
        this.say('İleri git, geri gel, sağa dön, sola dön, dur, dans et, korna çal, şarkı söyle, şaka yap, çizgiyi izle, engelden kaç, beni takip et, eve git, etrafı tara, uyu, mutlu ol diyebilirsin.');
        return true;
      }
      // dur her zaman önce
      if (has(/ (dur|durdur|stop|kıpırdama|yeter) /)) { a.emergencyStop(); this.task = null; p.emote('yes', { move: false, say: false }); this.say('Durdum.'); return true; }
      // sevgi
      if (has(/ (seni seviyorum|aferin|bravo|akıllı robot|tatlısın|canım|güzel robot|seviyorum) /)) { p.pet(); this.say(pick(['Ben de seni seviyorum!', 'Teşekkür ederim!', 'Utandım…'])); return true; }
      if (has(/ (aptal|kötü robot|sevmiyorum|çirkin) /)) { p.happy = Math.max(0, p.happy - 15); p.emote('sad'); this.say('Ama ben elimden geleni yapıyorum…'); return true; }
      // eğlence
      if (has(/ (dans|oyna)/)) { if (a.connected) this._need(); p.emote('dance'); this.say('Müzik başlasın!'); return true; }
      if (has(/ (şarkı|türkü|müzik)/)) { this._sing(); return true; }
      if (has(/ (şaka|fıkra|güldür)/)) { p.emote('laugh', { move: false }); this.say(pick(JOKES)); return true; }
      if (has(/ (korna|bip|öt|ses çıkar) /)) { a.horn(); return true; }
      if (has(/ (saat kaç|saat) /)) { const d = new Date(); this.say(`Saat ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}.`); return true; }
      if (has(/ (mesafe|önünde ne|engel var mı|ne kadar uzak) /)) {
        if (!a.connected) { this.say('Önce bana bağlan.'); return true; }
        if (a._sonarOff()) { this.say('Mesafe sensörüm çalışmıyor, göremiyorum.'); return true; }
        const d = a.tele.dist;
        this.say(d > 0 ? `Önümde ${d} santimetre uzakta bir şey var.` : 'Önüm açık, bir şey görmüyorum.'); return true;
      }
      // duygular
      if (has(/ (uyu|uyku|yat) /)) { p.fallAsleep(); return true; }
      if (has(/ (uyan|kalk|günaydın) /)) { if (p.sleeping) p.wake(); else p.emote('hello'); return true; }
      if (has(/ (mutlu|sevin|gülümse)/)) { p.emote('happy'); return true; }
      if (has(/ (gül|kahkaha) /)) { p.emote('laugh'); return true; }
      if (has(/ (üzgün|üzül|ağla)/)) { p.emote('sad'); return true; }
      if (has(/ (kız|sinirlen|huysuz)/)) { p.emote('grumpy'); return true; }
      if (has(/ (kork|öcü)/)) { p.emote('scared'); return true; }
      if (has(/ (şaşır)/)) { p.emote('surprised'); return true; }
      if (has(/ (merhaba|selam|günaydın|iyi akşamlar) /)) { p.emote('hello'); this.say(`Merhaba${p.owner ? ' ' + p.owner : ''}!`); return true; }
      if (has(/ (evet|tamam|olur) /)) { p.emote('yes'); return true; }
      if (has(/ (hayır|olmaz) /)) { p.emote('no'); return true; }
      if (has(/ (kendi kendine|serbest|yaşa|gez|dolaş) /)) { if (this._need()) { p.setAlive(true); } return true; }
      // görevler / modlar
      if (has(/ (çizgi)/)) { if (this._need(false)) { a.setMode(1); this.say('Çizgiyi izliyorum.'); } return true; }
      if (has(/ (engel)/)) { if (this._need(false)) { a.setMode(2); if (a.mode === 2) this.say('Engellerden kaçarak dolaşıyorum.'); } return true; }
      if (has(/ (takip|peşimden|beni izle)/)) { if (this._need(false)) { a.setMode(3); if (a.mode === 3) this.say('Seni takip ediyorum!'); } return true; }
      if (has(/ (keşfet|haritasını çıkar)/)) { if (this._need()) { a.explore(); } return true; }
      if (has(/ (eve git|eve dön|evine dön|başlangıca) /)) { if (this._need()) { a.goHome(); this.say('Eve dönüyorum.'); } return true; }
      if (has(/ (tara |taraması|etrafına bak|etrafı)/)) { if (this._need()) { a.scan(); this.say('Etrafa bakıyorum.'); } return true; }
      // hareket
      if (has(/ (arkanı dön|geri dön|ters dön) /)) { if (this._need()) this.turn(180); return true; }
      if (has(/ (etrafında dön|tur at|fırıl) /)) { if (this._need()) this.turn(360 * (this._num(t, 1) || 1)); return true; }
      if (has(/ sağa (?:.* )?dön /)) { if (this._need()) this.turn(-this._num(t, 90)); return true; }
      if (has(/ sola (?:.* )?dön /)) { if (this._need()) this.turn(this._num(t, 90)); return true; }
      if (has(/ (geri|arkaya) (?:.* )?(git|gel|yürü) /)) { if (this._need()) this.move(-this._dist(t, 30)); return true; }
      if (has(/ (ileri|öne|düz) (?:.* )?(git|gel|yürü) /)) { if (this._need()) this.move(this._dist(t, 50)); return true; }
      return false;
    }
    _dist(t, def) {
      let v = this._num(t, def);
      if (/ metre /.test(t) && !/ santim/.test(t)) v *= 100;
      if (/ adım /.test(t)) v *= 20;
      return Math.min(Math.abs(v) || def, 500);
    }

    /* ---------------- Ölçülü hareketler (odometri ile kapalı döngü) ---------------- */
    move(cm) {
      const a = this.app;
      const spd = S.get('driveSpeed') * Math.sign(cm);
      this.task = { kind: 'move', x0: a.pose.x, y0: a.pose.y, goal: Math.abs(cm), t0: performance.now() };
      a.override = { l: spd, r: spd, until: performance.now() + 15000 };
      this.say(cm > 0 ? `${Math.round(Math.abs(cm))} santim ileri gidiyorum.` : `${Math.round(Math.abs(cm))} santim geri gidiyorum.`);
    }
    turn(deg) {
      const a = this.app;
      const spd = Math.max(140, S.get('driveSpeed') * 0.8) * Math.sign(deg);
      this.task = { kind: 'turn', last: a.pose.th, acc: 0, goal: Math.abs(deg) * Math.PI / 180, t0: performance.now() };
      a.override = { l: -spd, r: spd, until: performance.now() + 15000 };
    }
    _taskLoop() {
      const t = this.task, a = this.app;
      if (!t) return;
      if (!a.override || !a.connected) { this.task = null; return; }
      let done = false;
      if (t.kind === 'move') done = Math.hypot(a.pose.x - t.x0, a.pose.y - t.y0) >= t.goal;
      else {
        t.acc += Math.abs(normAngle(a.pose.th - t.last)); t.last = a.pose.th;
        done = t.acc >= t.goal - 0.28;   // robot durana kadar biraz daha döner
      }
      if (done || performance.now() - t.t0 > 14000) {
        this.task = null;
        a.override = null; a.out = { l: 0, r: 0 }; a.send('S');
      }
    }

    /* ---------------- Şarkı (robotun buzzer'ı + telefon) ---------------- */
    _sing() {
      const a = this.app, p = this.pet;
      // kendi küçük bestemiz: [nota Hz, ms]
      const song = [[523, 220], [659, 220], [784, 220], [659, 220], [880, 440], [784, 220], [659, 220], [587, 220], [523, 440],
        [587, 220], [659, 220], [523, 220], [392, 220], [523, 660]];
      p.setFace('excited', song.reduce((s, n) => s + n[1] + 30, 0) + 500);
      p.bubble('♪ ♫ ♪', 3500);
      let at = 0;const epoch=a._motionEpoch;
      for (const [f, ms] of song) {
        setTimeout(() => {
          if (a.connected && !a.isSim && epoch===a._motionEpoch) a.send(`B ${f} ${ms}`);
          if (S.get('petPhone') || a.isSim || !a.connected) a._beepAudio && a._beepAudio(f, ms, 0.2);
        }, at);
        at += ms + 30;
      }
    }
  }
  const $$ = (s) => [...document.querySelectorAll(s)];
  MK.Voice = Voice;
})(window.MK);
