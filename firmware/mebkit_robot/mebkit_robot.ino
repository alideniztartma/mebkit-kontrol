/*
  ==========================================================================
   MEBKİT Mobil Robot Platformu - Kontrol Merkezi Robot Yazılımı  v1.0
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

   Haberleşme protokolü (her komut bir satır, '\n' ile biter):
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
                        bit5 mesafe sensörü servo üzerinde ; trim -40..40 (%)
     P <n>              Ping -> "P,<n>"
     I                  Bilgi -> "I,MEBKIT,1.3" ve "I,US,<trig>,<echo>" (ya da "I,US,NONE")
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
uint8_t sonarMiss = 0;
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
// HC-SR04: Vcc 5V, Trig'e 10 µs darbe, Echo darbe süresi / 58 = cm (2–400 cm).
// Ölçümler arasında en az 60 ms bırakılmalı (önceki ses dalgasının yankısı karışmasın).
// Echo LOW olana kadar en çok ms milisaniye bekle
bool waitLow(uint8_t pin, unsigned int ms) {
  unsigned long t0 = millis();
  while (digitalRead(pin) == HIGH) { if (millis() - t0 >= ms) return false; }
  return true;
}

// Dönüş: cm (2..400), 0 = yankı yok, -1 = sensör hâlâ önceki ölçümle meşgul
int readDistance() {
  // Ucuz HC-SR04 kopyaları önlerinde engel yokken Echo'yu 200 ms'ye kadar HIGH tutabilir.
  // O sırada tetiklemek işe yaramaz: bekle, sonra ölç.
  if (digitalRead(pinEcho) == HIGH) return -1;
  digitalWrite(pinTrig, LOW);  delayMicroseconds(4);
  digitalWrite(pinTrig, HIGH); delayMicroseconds(10);
  digitalWrite(pinTrig, LOW);
  unsigned long d = pulseIn(pinEcho, HIGH, 30000UL);   // ~5 m'ye kadar bekle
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

// -------------------------------------------------------------------------
//  HC-SR04 pin bulma
//  Kartlara göre ultrasonik soketi farklı pinlere gidebilir. Robot açılınca
//  boştaki pinlerden her biri sırayla TRIG yapılır; tetiklemeden hemen sonra
//  LOW'dan HIGH'a geçen pin ECHO'dur (HC-SR04 yankı beklerken ECHO'yu HIGH yapar).
// -------------------------------------------------------------------------
const uint8_t US_CAND[] = { 8, 7, 12, 13, 11, 4, 3, 2, A3, A4, A5 };
const uint8_t US_N = sizeof(US_CAND);
bool usCandidate(uint8_t p) {
#if BT_USE_SOFTSERIAL
  if (p == BT_RX_PIN || p == BT_TX_PIN) return false;
#else
  (void)p;
#endif
  return true;
}
void restoreAuxPins() {
  pinMode(PIN_BTN, BTN_ACTIVE_LOW ? INPUT_PULLUP : INPUT);
  pinMode(PIN_BUZZ, OUTPUT); digitalWrite(PIN_BUZZ, LOW);
  if (cfgFlags & 32) pinMode(PIN_SERVO, OUTPUT);
}
// trig pinini tetikle, yükselen kenar veren aday pini döndür (yoksa 255)
uint8_t usProbe(uint8_t trig, uint8_t waitPin) {
  for (uint8_t i = 0; i < US_N; i++) if (US_CAND[i] != trig && usCandidate(US_CAND[i])) pinMode(US_CAND[i], INPUT_PULLUP);
  pinMode(trig, OUTPUT); digitalWrite(trig, LOW);
  if (waitPin != 255) waitLow(waitPin, 300);   // önceki ölçümün yankısı bitsin
  delay(2);
  uint16_t wasHigh = 0;
  for (uint8_t i = 0; i < US_N; i++) if (US_CAND[i] != trig && digitalRead(US_CAND[i]) == HIGH) wasHigh |= (1 << i);
  digitalWrite(trig, HIGH); delayMicroseconds(10); digitalWrite(trig, LOW);
  uint8_t found = 255;
  unsigned long t0 = micros();
  while (found == 255 && micros() - t0 < 3000UL) {
    for (uint8_t i = 0; i < US_N; i++) {
      uint8_t c = US_CAND[i];
      if (c == trig || (wasHigh & (1 << i)) || !usCandidate(c)) continue;
      if (digitalRead(c) == HIGH) { found = c; break; }
    }
  }
  if (found != 255) waitLow(found, 300);       // yankı süresinin bitmesini bekle
  else delay(45);
  delay(10);
  return found;
}
bool sonarDetect() {
  bool ok = false;
  for (uint8_t i = 0; i < US_N && !ok; i++) {
    uint8_t t = US_CAND[i];
    if (!usCandidate(t)) continue;
    uint8_t e = usProbe(t, 255);
    if (e == 255) continue;
    if (usProbe(t, e) != e || usProbe(t, e) != e) continue;   // 3 kez aynı sonucu ver
    pinTrig = t; pinEcho = e; ok = true;
  }
  if (!ok) { pinTrig = PIN_TRIG; pinEcho = PIN_ECHO; }
  for (uint8_t i = 0; i < US_N; i++) if (usCandidate(US_CAND[i])) pinMode(US_CAND[i], INPUT);
  restoreAuxPins();
  sonarPins();
  sonarOk = ok;
  LINK.print(F("I,US,"));
  if (ok) { LINK.print(pinTrig); LINK.print(','); LINK.println(pinEcho); }
  else LINK.println(F("NONE"));
  return ok;
}

// Teşhis: D7/D8'in boştaki durumu ve iki yönde ölçülen ham Echo süreleri (µs)
//   -> "I,USDIAG,<D7 boşta>,<D8 boşta>,<trig8-echo7 µs>,<trig7-echo8 µs>"
unsigned long diagPulse(uint8_t trig, uint8_t echo) {
  pinMode(echo, INPUT); pinMode(trig, OUTPUT); digitalWrite(trig, LOW);
  waitLow(echo, 300); delay(2);
  digitalWrite(trig, HIGH); delayMicroseconds(10); digitalWrite(trig, LOW);
  unsigned long w = pulseIn(echo, HIGH, 250000UL);
  waitLow(echo, 300);
  return w;
}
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

// Sensör bulunamadıysa, robot dururken ara sıra tekrar ara (kablo sonradan takılmış olabilir)
void sonarAutoDetect(int d) {
  if (d > 0) { sonarOk = true; sonarMiss = 0; return; }
  if (sonarOk) return;
  if (++sonarMiss >= 80 && curL == 0 && curR == 0 && mode == MODE_MANUAL) {   // ~5 sn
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
    case 'B': if (n > 0) beep((int)a[0], n > 1 ? (int)a[1] : 150); break;
    case 'A': setMode((int)a[0], n > 1 ? (int)a[1] : modeSpeed); break;
    case 'T': teleMs = (unsigned int)a[0]; break;
    case 'W': watchdogMs = (unsigned int)max(200L, a[0]); break;
    case 'K': cfgFlags = (uint8_t)a[0]; cfgTrim = constrain((int)a[1], -40, 40); applyMotors(); break;
    case 'P': LINK.print(F("P,")); LINK.println(a[0]); break;
    case 'I': LINK.println(F("I,MEBKIT,1.3")); LINK.print(F("I,US,"));
              if (sonarOk) { LINK.print(pinTrig); LINK.print(','); LINK.println(pinEcho); } else LINK.println(F("NONE"));
              break;
    case 'D': setMotors(0, 0); sonarDetect(); break;
    case 'Q': setMotors(0, 0); sonarDiag(); break;
    default:  LINK.println(F("E,CMD")); break;
  }
}

void pollLink() {
  while (LINK.available()) {
    char c = LINK.read();
    if (c == '\n' || c == '\r') {
      if (rxLen) { rxBuf[rxLen] = 0; handleCommand(rxBuf); rxLen = 0; }
    } else if (rxLen < sizeof(rxBuf) - 1) {
      rxBuf[rxLen++] = c;
    }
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
  LINK.println(F("I,MEBKIT,1.3"));
  sonarDetect();                   // ultrasonik sensörün pinlerini bul
  beep(1800, 80); delay(120);
  beep(sonarOk ? 2400 : 900, sonarOk ? 80 : 300);   // sensör yoksa kalın uzun bip
  lastAccMs = millis();
}

void loop() {
  unsigned long now = millis();
  pollLink();

  if (buzzOffAt && (long)(now - buzzOffAt) >= 0) { digitalWrite(PIN_BUZZ, LOW); buzzOffAt = 0; }

  // Mesafe örnekleme (~16 Hz)
  if (now - lastSonarMs >= 60) {     // HC-SR04 için önerilen en kısa ölçüm aralığı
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
