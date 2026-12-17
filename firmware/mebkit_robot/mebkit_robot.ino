/*
  ==========================================================================
   MEBKİT Mobil Robot Platformu - Kontrol Merkezi Robot Yazılımı  v1.7
  ==========================================================================
   Bu yazılım Arduino Uno + MEBKİT motor sürücü kartı için yazılmıştır ve
   bilgisayardaki "MEBKİT Kontrol Merkezi" uygulaması ile HM-10 Bluetooth
   (BLE) modülü veya USB kablo üzerinden haberleşir.

   Pin bağlantıları (Montaj Rehberi, Bağlantı Şeması sayfası):
     Sol Motor   : M1A = D5 , M1B = D6
     Sağ Motor   : M2A = D9 , M2B = D10
     Ultrasonik  : HC-SR04  VCC = 5V, TRIG = D8, ECHO = D7, GND = GND
     Servo       : D11
     Çizgi sens. : L = A0 , C = A1 , R = A2
     Buton       : D12
     Buzzer      : D13
     Bluetooth   : HM-10 (motor sürücü kartındaki HM-10 soketi)

   ÖNEMLİ:
   * HM-10 donanım seri portuna (D0/D1) bağlıysa, Arduino'ya kod YÜKLERKEN
     Bluetooth modülünü soketinden çıkarın, yükleme bitince geri takın.
   * Kartınızda HM-10 soketi başka pinlere (ör. D2/D3) bağlıysa aşağıdaki
     BT_USE_SOFTSERIAL ayarını 1 yapıp pinleri düzenleyin.
   * Servo kütüphanesi (Servo.h) Timer1'i kullandığı için D9/D10 PWM'ini
     (sağ motor) bozar. Bu yüzden servo burada yazılımsal darbe ile sürülür.

   Haberleşme protokolü (her komut bir satır, '\n' ile biter).
   Her komut  #<komut>*<sağlama>  biçiminde gönderilir (ör. "#M 150 150*2A";
   sağlama = komut metninin baytlarının XOR'u, onaltılık). '#' olmayan satırlar
   yok sayılır. Uygulamanın Konsol'u komutları kendisi çerçeveler.
     M <sol> <sag>      Motor hızları (-255..255). Manuel moda geçer.
     S                  Dur (manuel moda geçer)
     V <aci>            Servo açısı (0..180, 90 = ileri)
     U                  Tek mesafe ölçümü  -> "U,<cm>"
     C <a0> <a1> <adim> Radar taraması     -> "C,<aci>,<cm>" ... "C,E"
     B <frekans> <ms>   Buzzer (frekans 0 = aktif buzzer'ı tam güçle aç)
     A <mod> <hiz>      Otonom mod: 0 Manuel, 1 Çizgi İzle, 2 Engelden Kaç, 3 Takip Et
     T <ms>             Telemetri periyodu (0 = kapalı)
     W <ms>             Güvenlik (watchdog) süresi
     K <bayrak> <trim>  Ayar: bit0 Motor1 ters, bit1 Motor2 ters, bit2 sol/sağ değiş,
                        bit3 servo ters, bit4 çizgi sensörü ters,
                        bit5 mesafe sensörü servo üzerinde, bit6 mesafe sensörü kapalı ; trim -40..40 (%)
     Y <no>             Duygu sesi: 0 mutlu 1 üzgün 2 şaşkın 3 meraklı 4 uykulu 5 sevgi
                        6 huysuz 7 merhaba 8 hayır 9 tamam 10 korku 11 gülme 12 heyecan 13 iç çekme
     P <n>              Ping -> "P,<n>"
     I                  Bilgi -> "I,MEBKIT,1.7" ve "I,US,<trig>,<echo>" (ya da "I,US,NONE")
     D                  Ultrasonik sensör pinlerini yeniden ara
     Q                  Ultrasonik teşhis -> "I,USDIAG,<D7>,<D8>,<t8e7 µs>,<t7e8 µs>"
   Telemetri:
     T,<mesafe>,<cizgiBit>,<ortSol>,<ortSag>,<servo>,<mod>,<buton>,<dt_ms>
  ==========================================================================
*/

#include <Arduino.h>

// ======================= AYARLAR =========================================
#define BT_USE_SOFTSERIAL 0     // 0: HM-10 donanım seri portta (D0/D1)  1: SoftwareSerial
#define BT_RX_PIN 2             // SoftwareSerial kullanılırsa: Arduino RX (HM-10 TXD)
#define BT_TX_PIN 3             // SoftwareSerial kullanılırsa: Arduino TX (HM-10 RXD)
#define BT_BAUD 9600            // HM-10 varsayılan hızı

#define BTN_ACTIVE_LOW 1        // Buton basılınca LOW okuyorsa 1, HIGH okuyorsa 0
#define LINE_BLACK_HIGH 1       // Çizgi sensörü siyah çizgide HIGH veriyorsa 1

const int SERVO_MIN_US = 544;   // 0 derece darbe genişliği
const int SERVO_MAX_US = 2400;  // 180 derece darbe genişliği
const int OBSTACLE_CM  = 25;    // Engelden kaç modunda dönüş mesafesi
const int FOLLOW_CM    = 20;    // Takip modunda korunacak mesafe
// =========================================================================

#if BT_USE_SOFTSERIAL
  #include <SoftwareSerial.h>
  SoftwareSerial btSerial(BT_RX_PIN, BT_TX_PIN);
  #define LINK btSerial
#else
  #define LINK Serial
#endif

const uint8_t PIN_M1A = 5, PIN_M1B = 6;    // Sol motor
const uint8_t PIN_M2A = 9, PIN_M2B = 10;   // Sağ motor
const uint8_t PIN_TRIG = 8, PIN_ECHO = 7;
// TRIG/ECHO kabloları ters takılırsa yazılım bunu kendisi fark edip pinleri değiştirir.
uint8_t pinTrig = PIN_TRIG, pinEcho = PIN_ECHO;
uint16_t sonarMiss = 0;
bool sonarOk = false;
uint8_t echoBusy = 0;   // bir kez yankı alındıysa pin sırası sabitlenir
const uint8_t PIN_SERVO = 11;
const uint8_t PIN_BTN = 12;
const uint8_t PIN_BUZZ = 13;
const uint8_t PIN_LINE_L = A0, PIN_LINE_C = A1, PIN_LINE_R = A2;

enum { MODE_MANUAL = 0, MODE_LINE = 1, MODE_AVOID = 2, MODE_FOLLOW = 3 };

// ---------------- Durum ----------------
int curL = 0, curR = 0;               // mantıksal motor komutları
uint8_t cfgFlags = 6;   // Varsayılan: sol/sağ değiş + Motor 2 ters. Uygulama bağlanınca kendi ayarını gönderir.
unsigned long buzzOffAt = 0;
int cfgTrim = 0;
uint8_t mode = MODE_MANUAL;
int modeSpeed = 150;
int servoAngle = 90;
int lastDist = 0;
unsigned long lastCmdMs = 0, lastTeleMs = 0, lastSonarMs = 0;
unsigned int teleMs = 100, watchdogMs = 700;

// telemetri ortalaması için birikimler
long accL = 0, accR = 0;
unsigned long accT = 0, lastAccMs = 0;

// buton
bool btnPrev = false;
unsigned long btnChangeMs = 0;

// çizgi izleme
int8_t lastTurn = 0;

// engelden kaçma durum makinesi
enum { AV_FWD, AV_BACK, AV_TURN };
uint8_t avState = AV_FWD;
unsigned long avUntil = 0, avStart = 0;

char rxBuf[48];
uint8_t rxLen = 0;

// =========================================================================
//  Motorlar
// =========================================================================
void driveOne(uint8_t pa, uint8_t pb, int spd) {
  spd = constrain(spd, -255, 255);
  if (spd > 0)      { analogWrite(pa, spd); digitalWrite(pb, LOW); }
  else if (spd < 0) { digitalWrite(pa, LOW); analogWrite(pb, -spd); }
  else              { digitalWrite(pa, LOW); digitalWrite(pb, LOW); }
}

void applyMotors() {
  long l = curL, r = curR;
  if (cfgTrim > 0)      l = l * (100 - cfgTrim) / 100;   // sol yavaşlat
  else if (cfgTrim < 0) r = r * (100 + cfgTrim) / 100;   // sağ yavaşlat
  if (cfgFlags & 4) { long t = l; l = r; r = t; }         // sol/sağ değiş
  if (cfgFlags & 1) l = -l;                               // Motor 1 ters
  if (cfgFlags & 2) r = -r;                               // Motor 2 ters
  driveOne(PIN_M1A, PIN_M1B, (int)l);
  driveOne(PIN_M2A, PIN_M2B, (int)r);
}

void accumulate() {
  unsigned long now = millis();
  unsigned long dt = now - lastAccMs;
  lastAccMs = now;
  accL += (long)curL * (long)dt;
  accR += (long)curR * (long)dt;
  accT += dt;
}

void setMotors(int l, int r) {
  accumulate();                 // önceki hızın süresini kaydet
  curL = constrain(l, -255, 255);
  curR = constrain(r, -255, 255);
  applyMotors();
}

// =========================================================================
//  Sensörler
// =========================================================================
// HC-SR04 ölçümü MEBKİT'in kendi "Engelden Kaçan Robot" kodundaki yöntemle yapılır:
//   Trig 5 ms LOW, 10 ms HIGH, sonra LOW; Echo'nun HIGH kalma süresi / 58 = cm.
// Bazı sensörler (kartla gelenler dahil) 10 µs'lik kısa tetik darbesine cevap vermiyor,
// uzun darbe ise hepsinde çalışıyor.
const unsigned int TRIG_HIGH_US = 10000;   // fabrika kodundaki _delay_ms(10)

// Echo LOW olana kadar en çok ms milisaniye bekle
bool waitLow(uint8_t pin, unsigned int ms) {
  unsigned long t0 = millis();
  while (digitalRead(pin) == HIGH) { if (millis() - t0 >= ms) return false; }
  return true;
}

// Ham Echo süresi (µs), 0 = cevap yok. timeoutUs: darbenin başlaması + bitmesi için toplam süre
unsigned long echoPulse(uint8_t trig, uint8_t echo, unsigned long timeoutUs) {
  digitalWrite(trig, LOW);  delayMicroseconds(2000);
  digitalWrite(trig, HIGH); delayMicroseconds(TRIG_HIGH_US);
  digitalWrite(trig, LOW);
  return pulseIn(echo, HIGH, timeoutUs);
}

// Dönüş: cm (2..400), 0 = yankı yok, -1 = sensör hâlâ önceki ölçümle meşgul
int readDistance() {
  // Ucuz HC-SR04 kopyaları önlerinde engel yokken Echo'yu 200 ms'ye kadar HIGH tutabilir.
  if (digitalRead(pinEcho) == HIGH) return -1;
  unsigned long d = echoPulse(pinTrig, pinEcho, 30000UL);
  if (d == 0) return 0;             // yankı yok (menzil dışı)
  int cm = (int)(d / 58UL);
  if (cm < 2 || cm > 400) return 0;
  return cm;
}

void sonarPins() {
  pinMode(pinEcho, INPUT);
  pinMode(pinTrig, OUTPUT);
  digitalWrite(pinTrig, LOW);
}

void restoreAuxPins() {
  pinMode(PIN_BTN, BTN_ACTIVE_LOW ? INPUT_PULLUP : INPUT);
  pinMode(PIN_BUZZ, OUTPUT); digitalWrite(PIN_BUZZ, LOW);
  if (cfgFlags & 32) pinMode(PIN_SERVO, OUTPUT);
}

// Bir pin çiftini dene: Echo'da herhangi bir darbe görülürse sensör orada.
// (Önünde engel olmasa bile HC-SR04 Echo'yu bir süre HIGH yapar.)
unsigned long diagPulse(uint8_t trig, uint8_t echo) {
  pinMode(echo, INPUT); pinMode(trig, OUTPUT); digitalWrite(trig, LOW);
  waitLow(echo, 300);
  unsigned long w = echoPulse(trig, echo, 300000UL);
  waitLow(echo, 300);
  delay(20);
  return w;
}
// Hızlı deneme (en çok ~45 ms): tetikten sonra Echo LOW'dan HIGH'a geçiyor mu?
// Robot bu sırada komutları kaçırmasın diye uzun beklemeler YOK.
bool quickPulse(uint8_t trig, uint8_t echo) {
  pinMode(echo, INPUT); pinMode(trig, OUTPUT); digitalWrite(trig, LOW);
  if (!waitLow(echo, 3)) return false;          // Echo takılı kalmış: sensör değil
  digitalWrite(trig, HIGH); delayMicroseconds(TRIG_HIGH_US); digitalWrite(trig, LOW);
  unsigned long t0 = micros();
  while (micros() - t0 < 30000UL) if (digitalRead(echo) == HIGH) return true;
  return false;
}
bool tryPair(uint8_t t, uint8_t e) {
  for (uint8_t k = 0; k < 2; k++) { if (quickPulse(t, e)) return true; delay(5); }
  return false;
}
void printUs() {
  LINK.print(F("I,US,"));
  if (sonarOk) { LINK.print(pinTrig); LINK.print(','); LINK.println(pinEcho); }
  else LINK.println(F("NONE"));
}
// Sensörü D8/D7'de ara (kartın ULTRASONIC soketi); kablolar ters takıldıysa D7/D8'i dene
bool sonarDetect() {
  bool ok = false;
  if (tryPair(PIN_TRIG, PIN_ECHO)) { pinTrig = PIN_TRIG; pinEcho = PIN_ECHO; ok = true; }
  else if (tryPair(PIN_ECHO, PIN_TRIG)) { pinTrig = PIN_ECHO; pinEcho = PIN_TRIG; ok = true; }
  else { pinTrig = PIN_TRIG; pinEcho = PIN_ECHO; }
  restoreAuxPins();
  sonarPins();
  sonarOk = ok;
  printUs();
  return ok;
}

// Teşhis: D7/D8'in boştaki durumu ve iki yönde ölçülen ham Echo süreleri (µs)
//   -> "I,USDIAG,<D7 boşta>,<D8 boşta>,<trig8-echo7 µs>,<trig7-echo8 µs>"
void sonarDiag() {
  pinMode(7, INPUT); pinMode(8, INPUT); delay(5);
  int i7 = digitalRead(7), i8 = digitalRead(8);
  unsigned long a = diagPulse(8, 7);
  delay(60);
  unsigned long b = diagPulse(7, 8);
  LINK.print(F("I,USDIAG,")); LINK.print(i7); LINK.print(','); LINK.print(i8); LINK.print(',');
  LINK.print(a); LINK.print(','); LINK.println(b);
  restoreAuxPins();
  sonarPins();
}

// Ölçüm gelirse sensör var demektir: uygulamaya bildir. Hiç gelmiyorsa robot dururken
// ara sıra tekrar ara (kablo sonradan takılmış olabilir).
void sonarAutoDetect(int d) {
  if (d > 0) {
    sonarMiss = 0;
    if (!sonarOk) { sonarOk = true; printUs(); }
    return;
  }
  if (sonarOk) return;
  if (++sonarMiss >= 250 && curL == 0 && curR == 0 && mode == MODE_MANUAL) {   // ~15 sn
    sonarMiss = 0;
    sonarDetect();
  }
}

int readDistanceSafe() {
  waitLow(pinEcho, 250);
  int d = readDistance();
  return d < 0 ? 0 : d;
}
int readDistanceMedian() {
  int a = readDistanceSafe(); delay(30);
  int b = readDistanceSafe(); delay(30);
  int c = readDistanceSafe();
  if (a > b) { int t = a; a = b; b = t; }
  if (b > c) { int t = b; b = c; c = t; }
  if (a > b) { int t = a; a = b; b = t; }
  return b;
}

uint8_t readLine() {
  bool inv = (cfgFlags & 16) != 0;
  bool hi = LINE_BLACK_HIGH ? !inv : inv;
  uint8_t l = digitalRead(PIN_LINE_L) == (hi ? HIGH : LOW);
  uint8_t c = digitalRead(PIN_LINE_C) == (hi ? HIGH : LOW);
  uint8_t r = digitalRead(PIN_LINE_R) == (hi ? HIGH : LOW);
  return (l << 2) | (c << 1) | r;
}

bool buttonDown() {
  bool v = digitalRead(PIN_BTN) == HIGH;
  return BTN_ACTIVE_LOW ? !v : v;
}

// Yazılımsal servo: Timer1 (D9/D10 PWM) bozulmasın diye Servo.h kullanılmaz.
void servoWrite(int angle) {
  angle = constrain(angle, 0, 180);
  if (!(cfgFlags & 32)) { servoAngle = angle; return; }   // servo yok (MEBKİT varsayılanı): D11'e dokunma
  pinMode(PIN_SERVO, OUTPUT);
  int delta = abs(angle - servoAngle);
  unsigned int ms = 120 + delta * 4;
  int us = map(angle, 0, 180, SERVO_MIN_US, SERVO_MAX_US);
  unsigned long t0 = millis();
  while (millis() - t0 < ms) {
    digitalWrite(PIN_SERVO, HIGH);
    delayMicroseconds(us);
    digitalWrite(PIN_SERVO, LOW);
    delay(18);
  }
  servoAngle = angle;
}

// Servo ters takılıysa (bayrak bit3) sol/sağ açıları değiştir
int physAngle(int logicalAngle) {
  return (cfgFlags & 8) ? 180 - logicalAngle : logicalAngle;
}

int lookAt(int logicalAngle) {
  servoWrite(physAngle(logicalAngle));
  delay(60);
  int d = readDistanceMedian();
  return d == 0 ? 400 : d;
}

void beep(int f, int ms) {
  if (f <= 0) {                      // aktif buzzer: düz HIGH = en yüksek ses
    noTone(PIN_BUZZ);
    digitalWrite(PIN_BUZZ, HIGH);
    buzzOffAt = millis() + (unsigned long)ms;
    if (buzzOffAt == 0) buzzOffAt = 1;
  } else tone(PIN_BUZZ, f, ms);
}
bool sonarOnServo() { return (cfgFlags & 32) != 0; }

// -------------------------------------------------------------------------
//  Duygu sesleri: robotun kendine özgü "konuşması" (kayan frekanslı cıvıltılar)
//  Her parça: başlangıç Hz, bitiş Hz, süre ms (Hz = 0 -> sessizlik).
//  Çalma işi loop() içinde, robotu bekletmeden yapılır.  Komut: Y <no>
// -------------------------------------------------------------------------
struct SndSeg { uint16_t f0, f1, ms; };
const SndSeg SND[] PROGMEM = {
  // 0 mutlu
  {900,1800,80},{0,0,30},{1200,2400,90},{0,0,30},{2000,2600,60},{2600,3300,70},
  // 1 üzgün
  {1400,900,350},{0,0,70},{1100,600,550},
  // 2 şaşkın
  {600,2900,160},{0,0,40},{2900,2900,60},
  // 3 meraklı (soru sorar gibi)
  {1000,1500,110},{0,0,60},{1100,1950,220},
  // 4 uykulu (esneme)
  {800,550,450},{0,0,200},{650,400,700},
  // 5 sevgi
  {1500,1950,110},{1950,1500,110},{0,0,70},{1500,1950,110},{1950,1500,110},{0,0,70},{2100,2700,180},
  // 6 huysuz
  {420,300,130},{0,0,50},{420,300,130},{0,0,50},{360,240,260},
  // 7 merhaba
  {1200,2100,70},{0,0,40},{2100,1300,70},{0,0,40},{1600,2700,130},
  // 8 hayır
  {1500,1000,120},{0,0,60},{1500,950,160},
  // 9 tamam / evet
  {1000,1500,80},{0,0,35},{1500,2300,110},
  // 10 korku (titreme)
  {2600,2600,35},{2000,2000,35},{2600,2600,35},{2000,2000,35},{2600,2600,35},{2000,2000,35},{2700,1600,200},
  // 11 gülme
  {1900,1400,60},{0,0,35},{1900,1400,60},{0,0,35},{1950,1400,60},{0,0,35},{2100,1500,90},
  // 12 heyecan
  {1000,1400,50},{1400,1800,50},{1800,2200,50},{2200,2600,50},{0,0,40},{2600,3400,120},
  // 13 hıh (iç çekme)
  {700,1000,150},{1000,600,500},
};
const uint8_t SND_START[] = { 0, 6, 9, 12, 15, 18, 25, 30, 35, 38, 41, 48, 55, 61 };
const uint8_t SND_COUNT = sizeof(SND_START);
const uint8_t SND_TOTAL = sizeof(SND) / sizeof(SND[0]);
int8_t sndSeg = -1;  uint8_t sndEnd = 0;
unsigned long sndSegStart = 0, sndLastUpd = 0;
uint16_t sndF0 = 0, sndF1 = 0, sndMs = 0;

void sndLoad(uint8_t i) {
  SndSeg g; memcpy_P(&g, &SND[i], sizeof g);
  sndF0 = g.f0; sndF1 = g.f1; sndMs = g.ms;
  sndSegStart = millis(); sndLastUpd = 0;
  if (!sndF0) noTone(PIN_BUZZ);
}
void playSound(int id) {
  if (id < 0 || id >= SND_COUNT) return;
  buzzOffAt = 0;
  sndSeg = SND_START[id];
  sndEnd = (id + 1 < SND_COUNT) ? SND_START[id + 1] : SND_TOTAL;
  sndLoad(sndSeg);
}
void soundLoop() {
  if (sndSeg < 0) return;
  unsigned long t = millis() - sndSegStart;
  if (t >= sndMs) {
    if (++sndSeg >= sndEnd) { sndSeg = -1; noTone(PIN_BUZZ); digitalWrite(PIN_BUZZ, LOW); return; }
    sndLoad(sndSeg); t = 0;
  }
  if (!sndF0) return;
  if (sndLastUpd && millis() - sndLastUpd < 6) return;
  sndLastUpd = millis();
  long f = (long)sndF0 + ((long)sndF1 - (long)sndF0) * (long)t / (long)sndMs;
  tone(PIN_BUZZ, (unsigned int)f);
}

// =========================================================================
//  Radar taraması
// =========================================================================
void doScan(int a0, int a1, int step) {
  mode = MODE_MANUAL;
  setMotors(0, 0);
  a0 = constrain(a0, 0, 180);
  a1 = constrain(a1, 0, 180);
  if (step < 2) step = 15;
  if (a1 < a0) { int t = a0; a0 = a1; a1 = t; }
  for (int a = a0; a <= a1; a += step) {
    servoWrite(a);
    delay(40);
    int d = readDistanceMedian();
    LINK.print(F("C,")); LINK.print(physAngle(a)); LINK.print(','); LINK.println(d);
  }
  servoWrite(physAngle(90));
  LINK.println(F("C,E"));
  lastCmdMs = millis();
}

// =========================================================================
//  Otonom modlar
// =========================================================================
void setMode(int m, int spd) {
  mode = constrain(m, 0, 3);
  modeSpeed = constrain(spd, 60, 255);
  avState = AV_FWD;
  lastTurn = 0;
  if (mode != MODE_LINE && servoAngle != 90) servoWrite(90);
  setMotors(0, 0);
}

void runLine() {
  uint8_t b = readLine();
  bool L = b & 4, C = b & 2, R = b & 1;
  int s = modeSpeed;
  if (L && C && R)        { setMotors(s, s); }
  else if (C && !L && !R) { setMotors(s, s); lastTurn = 0; }
  else if (L && C)        { setMotors(s * 50 / 100, s);  lastTurn = -1; }
  else if (R && C)        { setMotors(s, s * 50 / 100);  lastTurn = 1; }
  else if (L)             { setMotors(0, s); lastTurn = -1; }
  else if (R)             { setMotors(s, 0); lastTurn = 1; }
  else {                  // çizgi kayboldu: son dönüş yönünde ara
    if (lastTurn < 0)      setMotors(-s * 30 / 100, s * 80 / 100);
    else if (lastTurn > 0) setMotors(s * 80 / 100, -s * 30 / 100);
    else                   setMotors(s * 60 / 100, s * 60 / 100);
  }
}

void runAvoid() {
  unsigned long now = millis();
  int s = modeSpeed;
  switch (avState) {
    case AV_FWD:
      if (lastDist > 0 && lastDist < OBSTACLE_CM) {
        setMotors(-s, -s);
        avUntil = now + 300;
        avState = AV_BACK;
      } else setMotors(s, s);
      break;
    case AV_BACK:
      if (now >= avUntil) {
        setMotors(0, 0);
        int dir;
        if (sonarOnServo()) {
          int dl = lookAt(160);
          int dr = lookAt(20);
          servoWrite(physAngle(90));
          dir = (dl >= dr) ? 1 : -1;          // 1 = sola dön
        } else {
          dir = random(2) ? 1 : -1;           // sabit sensör: rastgele yöne dön, önü açılınca dur
        }
        setMotors(-dir * s, dir * s);
        avStart = millis();
        avUntil = avStart + 350 + random(250);
        avState = AV_TURN;
      }
      break;
    case AV_TURN:
      if (sonarOnServo()) { if (now >= avUntil) avState = AV_FWD; }
      else {
        // önü yeterince açılana kadar dön (en az 250 ms, en çok 2 sn)
        bool clear = lastDist == 0 || lastDist > OBSTACLE_CM + 15;
        if ((now - avStart > 250 && clear) || now - avStart > 2000) avState = AV_FWD;
      }
      break;
  }
}

void runFollow() {
  int d = lastDist;
  if (d == 0 || d > 80) { setMotors(0, 0); return; }
  int err = d - FOLLOW_CM;
  int v = constrain(err * 8, -modeSpeed, modeSpeed);
  if (abs(err) < 3) v = 0;
  else if (v > 0 && v < 70) v = 70;
  else if (v < 0 && v > -70) v = -70;
  setMotors(v, v);
}

// =========================================================================
//  Komutlar
// =========================================================================
void handleCommand(char* s) {
  char cmd = toupper(s[0]);
  long a[4] = {0, 0, 0, 0};
  int n = 0;
  char* p = s + 1;
  while (*p && n < 4) {
    while (*p == ' ' || *p == ',' || *p == '\t') p++;
    if (!*p) break;
    char* e;
    long v = strtol(p, &e, 10);
    if (e == p) break;
    a[n++] = v;
    p = e;
  }
  lastCmdMs = millis();

  switch (cmd) {
    case 'M': mode = MODE_MANUAL; setMotors((int)a[0], (int)a[1]); break;
    case 'S': mode = MODE_MANUAL; setMotors(0, 0); break;
    case 'V': servoWrite(physAngle((int)a[0])); break;
    case 'U': LINK.print(F("U,")); LINK.println(readDistanceMedian()); break;
    case 'C': doScan(n > 0 ? a[0] : 0, n > 1 ? a[1] : 180, n > 2 ? a[2] : 15); break;
    case 'Y': playSound((int)a[0]); break;
    case 'B': sndSeg = -1; if (n > 0) beep((int)a[0], n > 1 ? (int)a[1] : 150); break;
    case 'A': setMode((int)a[0], n > 1 ? (int)a[1] : modeSpeed); break;
    case 'T': teleMs = (unsigned int)a[0]; break;
    case 'W': watchdogMs = (unsigned int)max(200L, a[0]); break;
    case 'K': cfgFlags = (uint8_t)a[0]; cfgTrim = constrain((int)a[1], -40, 40); applyMotors(); break;
    case 'P': LINK.print(F("P,")); LINK.println(a[0]); break;
    case 'I': LINK.println(F("I,MEBKIT,1.7")); printUs();
              break;
    case 'D': setMotors(0, 0); sonarDetect(); break;
    case 'Q': setMotors(0, 0); sonarDiag(); break;
    default:  LINK.println(F("E,CMD")); break;
  }
}

// -------------------------------------------------------------------------
//  Güvenli komut çerçevesi:  #<komut>*<XOR sağlama, hex>
//  Bluetooth hattına parazit (bozuk bayt) karışsa ya da robotun kendi çıktısı
//  geri dönse bile yalnızca '#' ile başlayan ve sağlaması tutan komutlar uygulanır.
//  Uygulamanın Konsol'undan yazılan komutlar otomatik olarak çerçevelenir.
// -------------------------------------------------------------------------
unsigned int dropCount = 0;
unsigned long lastDropMs = 0;
void processLine(char* buf) {
  char* s = strrchr(buf, '#');             // son '#' sonrası: önündeki çöp atılır
  if (!s) { dropCount++; return; }
  s++;
  char* star = strchr(s, '*');
  if (!star) { dropCount++; return; }      // sağlamasız satır: parazit olabilir
  {
    *star = 0;
    uint8_t x = 0;
    for (char* q = s; *q; q++) x ^= (uint8_t)*q;
    char* e;
    long cs = strtol(star + 1, &e, 16);
    if (e == star + 1 || cs != x) { dropCount++; return; }
  }
  if (!*s) { dropCount++; return; }
  handleCommand(s);
}
void pollLink() {
  while (LINK.available()) {
    char c = LINK.read();
    if (c == '\n' || c == '\r') {
      if (rxLen) { rxBuf[rxLen] = 0; processLine(rxBuf); rxLen = 0; }
    } else if (c < 32 || c > 126) {
      // yazdırılamayan bayt: parazit
    } else if (rxLen < sizeof(rxBuf) - 1) {
      rxBuf[rxLen++] = c;
    } else { rxLen = 0; dropCount++; }      // çok uzun satır: çöp
  }
  if (dropCount && millis() - lastDropMs > 3000) {
    lastDropMs = millis();
    LINK.print(F("I,DROP,")); LINK.println(dropCount);
    dropCount = 0;
  }
}

void sendTelemetry() {
  accumulate();
  int avgL = accT ? (int)(accL / (long)accT) : curL;
  int avgR = accT ? (int)(accR / (long)accT) : curR;
  int logicalServo = (cfgFlags & 8) ? 180 - servoAngle : servoAngle;
  LINK.print('T');
  LINK.print(','); LINK.print(lastDist);
  LINK.print(','); LINK.print(readLine());
  LINK.print(','); LINK.print(avgL);
  LINK.print(','); LINK.print(avgR);
  LINK.print(','); LINK.print(logicalServo);
  LINK.print(','); LINK.print(mode);
  LINK.print(','); LINK.print(buttonDown() ? 1 : 0);
  LINK.print(','); LINK.println(accT);
  accL = accR = 0; accT = 0;
}

// =========================================================================
void setup() {
  pinMode(PIN_M1A, OUTPUT); pinMode(PIN_M1B, OUTPUT);
  pinMode(PIN_M2A, OUTPUT); pinMode(PIN_M2B, OUTPUT);
  pinMode(PIN_BUZZ, OUTPUT);
  pinMode(PIN_BTN, BTN_ACTIVE_LOW ? INPUT_PULLUP : INPUT);
  pinMode(PIN_LINE_L, INPUT); pinMode(PIN_LINE_C, INPUT); pinMode(PIN_LINE_R, INPUT);
  setMotors(0, 0);

  LINK.begin(BT_BAUD);
  randomSeed(analogRead(A3));
  servoAngle = 90;                 // MEBKİT'te servo yok; ayarlarda açılırsa kullanılır
  LINK.println(F("I,MEBKIT,1.7"));
  sonarDetect();                   // ultrasonik sensörün pinlerini bul
  if (sonarOk) playSound(7);        // merhaba!
  else { beep(1800, 80); delay(120); beep(900, 300); }   // sensör yoksa kalın uzun bip
  lastAccMs = millis();
}

void loop() {
  unsigned long now = millis();
  pollLink();

  if (buzzOffAt && (long)(now - buzzOffAt) >= 0) { digitalWrite(PIN_BUZZ, LOW); buzzOffAt = 0; }

  // Mesafe örnekleme (~16 Hz)
  soundLoop();

  // Çizgi izlerken ölçüm yapılmaz (ölçüm 15-45 ms sürer, çizgiyi kaçırtır)
  if (cfgFlags & 64) lastDist = 0;   // sensör kapalı (uygulama ayarı)
  else if (mode != MODE_LINE && now - lastSonarMs >= 60) {     // HC-SR04 için önerilen en kısa ölçüm aralığı
    lastSonarMs = now;
    int d = readDistance();
    if (d >= 0) { lastDist = d; echoBusy = 0; sonarAutoDetect(d); }
    else if (++echoBusy > 6) { lastDist = 0; echoBusy = 0; }   // uzun süre meşgul: yankı yok say
  }

  // Robot üzerindeki buton: acil durdurma
  bool b = buttonDown();
  if (b != btnPrev && now - btnChangeMs > 40) {
    btnChangeMs = now;
    btnPrev = b;
    if (b) {
      mode = MODE_MANUAL;
      setMotors(0, 0);
      beep(1200, 200);
      LINK.println(F("E,BTN"));
    }
  }

  switch (mode) {
    case MODE_LINE:   runLine();   break;
    case MODE_AVOID:  runAvoid();  break;
    case MODE_FOLLOW: runFollow(); break;
    default:
      // Güvenlik: bağlantı koparsa robot durur
      if ((curL || curR) && millis() - lastCmdMs > watchdogMs) setMotors(0, 0);
      break;
  }

  if (teleMs && millis() - lastTeleMs >= teleMs) {
    lastTeleMs = millis();
    sendTelemetry();
  }
}
