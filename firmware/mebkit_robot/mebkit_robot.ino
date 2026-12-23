/*
  ==========================================================================
   MEBKİT Mobil Robot Platformu - Kontrol Merkezi Robot Yazılımı  v2.0
  ==========================================================================
   Bu yazılım Arduino Uno + MEBKİT motor sürücü kartı için yazılmıştır ve
   bilgisayardaki "MEBKİT Kontrol Merkezi" uygulaması ile HM-10 Bluetooth
   (BLE) modülü veya USB kablo üzerinden haberleşir.

   Pin bağlantıları (Montaj Rehberi, Bağlantı Şeması sayfası):
     Sol Motor   : M1A = D5 , M1B = D6
     Sağ Motor   : M2A = D9 , M2B = D10
     Ultrasonik  : HC-SR04  VCC = 5V, TRIG = D8, ECHO = D7, GND = GND
     D11         : kullanılmıyor (servo yok)
     Çizgi sens. : L = A0 , C = A1 , R = A2
     Buton       : D12
     Buzzer      : D13
     Bluetooth   : HM-10 (motor sürücü kartındaki HM-10 soketi)

   ÖNEMLİ:
   * HM-10 donanım seri portuna (D0/D1) bağlıysa, Arduino'ya kod YÜKLERKEN
     Bluetooth modülünü soketinden çıkarın, yükleme bitince geri takın.
   * Bu sürüm D0/D1 donanım seri portu için doğrulanmıştır; SoftwareSerial alternatifini kullanmayın.
   * Servo yok: D11 boş bırakılır. Sabit D8/D7 bağlantısı kullanılır.

   Haberleşme protokolü (her komut bir satır, '\n' ile biter):
     M <sol> <sag>      Motor hızları (-255..255). Manuel moda geçer.
     S                  Dur (manuel moda geçer)
     V <aci>            Uyumluluk için kabul edilir (sabit sensör 90°)
     U                  Tek mesafe ölçümü  -> "U,<cm>"
     C <a0> <a1> <adim> Sabit ön ölçüm   -> "C,90,<cm>", "C,E"
     B <frekans> <ms>   Buzzer (frekans 0 = aktif buzzer'ı tam güçle aç)
     A <mod> <hiz>      Otonom mod: 0 Manuel, 1 Çizgi İzle, 2 Engelden Kaç, 3 Takip Et
     T <ms>             Telemetri periyodu (0 = kapalı)
     W <ms>             Güvenlik süresi (200..5000 ms); M manuel, P otonom canlılık
     K <bayrak> <trim>  Ayar: bit0 Motor1 ters, bit1 Motor2 ters, bit2 sol/sağ değiş,
                        bit3 servo ters, bit4 çizgi sensörü ters,
                        bit5 servo (yok, yok sayılır), bit6 mesafe sensörü yok; trim -40..40 (%)
     Y <no>             Duygu sesi: 0 mutlu 1 üzgün 2 şaşkın 3 meraklı 4 uykulu 5 sevgi
                        6 huysuz 7 merhaba 8 hayır 9 tamam 10 korku 11 gülme 12 heyecan 13 iç çekme
     P <n>              Ping -> "P,<n>"
     I                  Bilgi -> "I,MEBKIT,2.0" ve "I,US,<trig>,<echo>" (ya da "I,US,NONE")
     D                  Sabit pinlerde yeni ölçüm iste
     Q                  Ultrasonik teşhis -> "I,USDIAG,<D7>,<D8>,<t8e7 µs>,0" (ters pinler sürülmez)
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
bool sonarOk = false;
bool frontBlocked = false;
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
const int servoAngle = 90; // telemetry compatibility
int lastDist = 0;
unsigned long lastCmdMs = 0, lastTeleMs = 0, lastSonarMs = 0;
unsigned int teleMs = 100, watchdogMs = 700;

// telemetri ortalaması için birikimler
long accL = 0, accR = 0;
unsigned long accT = 0, lastAccMs = 0;

// buton
bool btnPrev = false;


// çizgi izleme
int8_t lastTurn = 0;

// engelden kaçma durum makinesi
enum { AV_FWD, AV_TURN };
uint8_t avState = AV_FWD;
unsigned long avStart = 0;

char rxBuf[48];
uint8_t rxLen = 0;
bool rxDiscard = false;
unsigned long rxLastMs = 0;
bool manualArmed = false;

// =========================================================================
//  Motorlar
// =========================================================================
void driveOne(uint8_t pa, uint8_t pb, int spd) {
  spd = constrain(spd, -255, 255);
  if (spd > 0)      { digitalWrite(pb, LOW); analogWrite(pa, spd); }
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
  if (dt > 5000) dt = 5000;
  if (accT >= 5000) {accL=accR=0;accT=0;}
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
// HC-SR04: >=10 us TRIG, >=60 ms between samples. No pin auto-swapping:
 // driving an unknown ECHO output as an output risks electrical contention.
enum { US_IDLE, US_WAIT };
uint8_t usState = US_IDLE;
unsigned long usStarted = 0;
volatile bool usArmed = false, echoRiseSeen = false, echoDone = false;
volatile unsigned long echoRise = 0, echoWidth = 0;
uint8_t usRequest = 0; // bit0 U, bit1 C, bit2 D, bit3 Q
uint8_t diag7 = 0, diag8 = 0;

void echoEdge(bool high) {
  if (!usArmed || echoDone) return;
  unsigned long t = micros();
  if (high) { echoRise=t; echoRiseSeen=true; }
  else if (echoRiseSeen) {echoWidth=t-echoRise;echoDone=true;}
}
#if defined(__AVR_ATmega328P__)
ISR(PCINT2_vect) { echoEdge((PIND & _BV(PD7)) != 0); }
#else
bool echoPrev = false;
#endif
void printUs() {
  if (sonarOk) LINK.println(F("I,US,8,7"));
  else LINK.println(F("I,US,NONE"));
}
void finishSonar(unsigned long width) {
  bool old=sonarOk;
  lastDist=width>=116 && width<=23200 ? (int)(width/58UL) : 0;
  if(lastDist>0){sonarOk=true;if(lastDist<=12)frontBlocked=true;else if(lastDist>=15)frontBlocked=false;}
  usState=US_IDLE;
  if (old!=sonarOk && !usRequest) printUs();
  if (usRequest & 1) { LINK.print(F("U,")); LINK.println(lastDist); }
  if (usRequest & 2) { LINK.print(F("C,90,")); LINK.println(lastDist);LINK.println(F("C,E")); }
  if (usRequest & 4) printUs();
  if (usRequest & 8) {
    LINK.print(F("I,USDIAG,"));LINK.print(diag7);LINK.print(',');LINK.print(diag8);LINK.print(',');LINK.print(width);LINK.println(F(",0"));
  }
  usRequest=0;
}
void sonarLoop() {
#if !defined(__AVR_ATmega328P__)
  bool hi=digitalRead(PIN_ECHO)==HIGH;
  if (hi!=echoPrev){echoPrev=hi;echoEdge(hi);}
#endif
  unsigned long now=micros();
  if(cfgFlags&64){noInterrupts();usArmed=false;interrupts();sonarOk=false;lastDist=0;frontBlocked=false;usState=US_IDLE;if(usRequest)finishSonar(0);return;}
  if (usState==US_WAIT) {
    noInterrupts();
    bool done=echoDone;
    unsigned long width=echoWidth;
    bool timeout=now-usStarted>=30000UL;
    if(done||timeout)usArmed=false;
    interrupts();
    if(done||timeout)finishSonar(done?width:0);
    return;
  }
  if (millis()-lastSonarMs<60) return;
  lastSonarMs=millis();
  if (digitalRead(PIN_ECHO)==HIGH) {finishSonar(0);return;}
  noInterrupts();echoRiseSeen=false;echoDone=false;echoWidth=0;usArmed=true;interrupts();
  usStarted=micros();usState=US_WAIT;
  digitalWrite(PIN_TRIG,HIGH);delayMicroseconds(12);digitalWrite(PIN_TRIG,LOW);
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

void beep(int f, int ms) {
  if (f <= 0) {                      // aktif buzzer: düz HIGH = en yüksek ses
    noTone(PIN_BUZZ);
    digitalWrite(PIN_BUZZ, HIGH);
    buzzOffAt = millis() + (unsigned long)ms;
    if (buzzOffAt == 0) buzzOffAt = 1;
  } else tone(PIN_BUZZ, f, ms);
}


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
// =========================================================================
//  Otonom modlar
// =========================================================================
void setMode(int m, int spd) {
  mode = constrain(m, 0, 3);
  modeSpeed = constrain(spd, 60, 255);
  avState = AV_FWD;
  lastTurn = 0;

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
    else                   setMotors(0, 0);
  }
}

void runAvoid() {
  unsigned long now=millis();
  int s=modeSpeed;
  if (!lastDist) {setMotors(0,0);avState=AV_FWD;return;}
  if(avState==AV_FWD) {
    if(lastDist<OBSTACLE_CM) {setMotors(0,0);avState=AV_TURN;avStart=now;int dir=random(2)?1:-1;setMotors(-dir*s,dir*s);}
    else setMotors(s,s);
  } else if(avState==AV_TURN) {
    if ((now-avStart>=250 && lastDist>OBSTACLE_CM+15)||now-avStart>=1800) {setMotors(0,0);avState=AV_FWD;}
  }
}
void runFollow() {
  int d = lastDist;
  if (d == 0 || d > 80) { setMotors(0, 0); return; }
  int err = d - FOLLOW_CM;
  int v = constrain(err * 8, -modeSpeed, modeSpeed);
  if (err < 3) v = 0;
  else if (v > 0 && v < 70) v = 70;
  else if (v < 0 && v > -70) v = -70;
  setMotors(v, v);
}

// =========================================================================
//  Komutlar
// =========================================================================
void haltRobot() {mode=MODE_MANUAL;manualArmed=false;setMotors(0,0);}
void silence() {sndSeg=-1;buzzOffAt=0;noTone(PIN_BUZZ);digitalWrite(PIN_BUZZ,LOW);}
bool validArgs(char cmd,long* a,int n) {
  switch(cmd){
    case 'M': return n==2&&a[0]>=-255&&a[0]<=255&&a[1]>=-255&&a[1]<=255;
    case 'S':case 'U':case 'I':case 'D':case 'Q':return n==0;
    case 'V':return n==1&&a[0]>=0&&a[0]<=180;
    case 'Y':return n==1&&a[0]>=0&&a[0]<SND_COUNT;
    case 'B':return n>=1&&n<=2&&a[0]>=0&&a[0]<=10000&&(n==1||(a[1]>=1&&a[1]<=5000));
    case 'A':return n>=1&&n<=2&&a[0]>=0&&a[0]<=3&&(n==1||(a[1]>=60&&a[1]<=255));
    case 'T':return n==1&&a[0]>=0&&a[0]<=1000;
    case 'W':return n==1&&a[0]>=200&&a[0]<=5000;
    case 'K':return n==2&&a[0]>=0&&a[0]<=127&&a[1]>=-40&&a[1]<=40;
    case 'P':return n==1&&a[0]>=0&&a[0]<=999999;
    case 'C':return n<=3&&(n<1||(a[0]>=0&&a[0]<=180))&&(n<2||(a[1]>=0&&a[1]<=180))&&(n<3||(a[2]>=1&&a[2]<=180));
    default:return false;
  }
}
void handleCommand(char* s) {
  char cmd=toupper((unsigned char)s[0]);long a[4]={0};int n=0;char* p=s+1;
  if (*p && *p!=' '&&*p!='\t'&&*p!=',') return;
  while(*p) {
    while(*p==' '||*p==','||*p=='\t')p++;
    if(!*p)break;
    if(n>=4)return;
    char* e;long v=strtol(p,&e,10);
    if(e==p||(*e&&*e!=' '&&*e!='\t'&&*e!=','))return;
    a[n++]=v;p=e;
  }
  if(!validArgs(cmd,a,n))return;
  switch(cmd) {
    case 'M': if(buttonDown()){haltRobot();break;}mode=MODE_MANUAL;manualArmed=true;lastCmdMs=millis();
      if(a[0]+a[1]>0&&frontBlocked) setMotors(0,0);else setMotors(a[0],a[1]);break;
    case 'S':haltRobot();silence();break;
    case 'V':break;
    case 'U':usRequest|=1;break;
    case 'C':haltRobot();usRequest|=2;break;
    case 'Y':silence();playSound(a[0]);break;
    case 'B':silence();beep(a[0],n>1?a[1]:150);break;
    case 'A':if(buttonDown()){haltRobot();break;}manualArmed=false;lastCmdMs=millis();setMode(a[0],n>1?a[1]:modeSpeed);break;
    case 'T':teleMs=a[0]?max(100L,a[0]):0;break;
    case 'W':watchdogMs=a[0];break;
    case 'K':haltRobot();cfgFlags=(uint8_t)a[0]&87;cfgTrim=a[1];break;
    case 'P':if(mode!=MODE_MANUAL)lastCmdMs=millis();
#if !BT_USE_SOFTSERIAL
      if(LINK.availableForWrite()<16)break;
#endif
      LINK.print(F("P,"));LINK.println(a[0]);break;
    case 'I':haltRobot();silence();LINK.println(F("I,MEBKIT,2.0"));printUs();break;
    case 'D':haltRobot();sonarOk=false;usRequest|=4;break;
    case 'Q':haltRobot();diag7=digitalRead(PIN_ECHO);diag8=digitalRead(PIN_TRIG);usRequest|=8;break;
  }
}
void pollLink() {
  if(rxLen&&millis()-rxLastMs>150){rxLen=0;rxDiscard=true;}
  for(uint8_t k=0;k<32&&LINK.available();k++) {
    char c=LINK.read();rxLastMs=millis();
    if(c=='\n'||c=='\r'){
      if(rxLen&&!rxDiscard){rxBuf[rxLen]=0;handleCommand(rxBuf);}
      rxLen=0;rxDiscard=false;
    } else if(c=='\t'||(c>=32&&c<=126)) {
      if(!rxDiscard&&rxLen<sizeof(rxBuf)-1)rxBuf[rxLen++]=c;else rxDiscard=true;
    } else {rxDiscard=true;rxLen=0;}
  }
}
void sendTelemetry() {
  accumulate();
  int avgL = accT ? (int)(accL / (long)accT) : curL;
  int avgR = accT ? (int)(accR / (long)accT) : curR;
  int logicalServo = servoAngle;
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
  pinMode(PIN_TRIG,OUTPUT);digitalWrite(PIN_TRIG,LOW);pinMode(PIN_ECHO,INPUT);
#if defined(__AVR_ATmega328P__)
  PCICR|=_BV(PCIE2);PCMSK2|=_BV(PCINT23);
#endif
  LINK.println(F("I,MEBKIT,2.0"));
  lastAccMs=millis();
}

void loop() {
  pollLink();
  unsigned long now=millis();
  if (buzzOffAt&&(long)(now-buzzOffAt)>=0){digitalWrite(PIN_BUZZ,LOW);buzzOffAt=0;}
  soundLoop();
  sonarLoop();
  bool b=buttonDown();
  if(b){haltRobot();if(!btnPrev){beep(1200,200);LINK.println(F("E,BTN"));}btnPrev=true;}
  else btnPrev=false;
  if ((manualArmed||mode!=MODE_MANUAL)&&now-lastCmdMs>=watchdogMs) {haltRobot();silence();}
  if(!b) switch(mode) {
    case MODE_LINE:if(frontBlocked)setMotors(0,0);else runLine();break;
    case MODE_AVOID:runAvoid();break;
    case MODE_FOLLOW:runFollow();break;
    default:if(curL+curR>0&&frontBlocked)haltRobot();break;
  }
  if(teleMs&&now-lastTeleMs>=teleMs){
#if !BT_USE_SOFTSERIAL
    if (LINK.availableForWrite()<48) return;
#endif
    lastTeleMs=now;sendTelemetry();
  }
}
