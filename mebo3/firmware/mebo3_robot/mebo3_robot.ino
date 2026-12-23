/* Mebo 3.1 — independent firmware for the Arduino Uno school robot.
   No legacy protocol, servo, encoder or IMU. UART: 9600, ASCII/LF. */
#include <Arduino.h>
#include <stdlib.h>
#include <string.h>

namespace Mebo {
// Verified against the school's working F/B motor test: positive = D6 / D9.
constexpr uint8_t LEFT_A=6, LEFT_B=5, RIGHT_A=9, RIGHT_B=10;
constexpr uint8_t TRIGGER=8, ECHO=7, BUTTON=12, BUZZER=13;
constexpr uint16_t LEASE_MS=600, TELEMETRY_MS=200, SAMPLE_MS=65;
constexpr uint8_t BRAKE_CM=15, CLEAR_CM=19;
enum class Mode : uint8_t { Idle, Manual, Line, Avoid, Follow };
Mode mode=Mode::Idle;
bool session=false, sonarEnabled=true, blocked=false;
bool leftInvert=false,rightInvert=false,lineInvert=true; // white line is LOW
int lineThreshold=500;
int targetLeft=0,targetRight=0,actualLeft=0,actualRight=0;
int lineL=0,lineC=0,lineR=0,distance=-1;
unsigned long renewed=0,lastTele=0,lastSample=0,lastLine=0,hornUntil=0;
bool turnActive=false;
unsigned long turnStarted=0;
bool turnLeft=false;
bool buttonHeld=false;
char input[56]; uint8_t inputLength=0; bool discard=false;
unsigned long partialAt=0;

const char* modeName() {
  switch(mode) {
    case Mode::Manual:return "MANUAL";
    case Mode::Line:return "LINE";
    case Mode::Avoid:return "AVOID";
    case Mode::Follow:return "FOLLOW";
    default:return "IDLE";
  }
}
bool autonomous(){return mode==Mode::Line||mode==Mode::Avoid||mode==Mode::Follow;}
void reply(const char* s){if(Serial.availableForWrite()>=int(strlen(s)+2))Serial.println(s);}
void outputPair(uint8_t a,uint8_t b,int speed){
  if(speed>0){digitalWrite(b,LOW);analogWrite(a,speed);}
  else if(speed<0){digitalWrite(a,LOW);analogWrite(b,-speed);}
  else {digitalWrite(a,LOW);digitalWrite(b,LOW);}
}
void motors(int l,int r){
  if(l==actualLeft&&r==actualRight)return;
  actualLeft=l; actualRight=r;
  outputPair(LEFT_A,LEFT_B,leftInvert?-l:l);
  outputPair(RIGHT_A,RIGHT_B,rightInvert?-r:r);
}
void hornOff(){hornUntil=0;digitalWrite(BUZZER,LOW);}
void stop(){
  mode=Mode::Idle;targetLeft=targetRight=0;turnActive=false;motors(0,0);hornOff();
}

volatile bool waitingEcho=false, rising=false, pulseReady=false;
volatile unsigned long riseUs=0,widthUs=0;
bool measuring=false; unsigned long triggeredUs=0;
#if !defined(__AVR_ATmega328P__)
bool previousEcho=false;
#endif
void captureEcho(bool high){
  if(!waitingEcho||pulseReady)return;
  if(high){riseUs=micros();rising=true;}
  else if(rising){widthUs=micros()-riseUs;pulseReady=true;}
}
void finishSample(unsigned long width){
  measuring=false;
  distance=width>=116UL&&width<=23200UL?int(width/58UL):-1;
  if(distance>=0&&distance<=BRAKE_CM)blocked=true;
  else if(distance>=CLEAR_CM)blocked=false;
}
void sonarTask(){
#if !defined(__AVR_ATmega328P__)
  bool pin=digitalRead(ECHO)==HIGH;
  if(pin!=previousEcho){previousEcho=pin;captureEcho(pin);}
#endif
  if(!sonarEnabled)return;
  if(measuring){
    noInterrupts();
    bool ready=pulseReady;
    unsigned long pulse=widthUs;
    bool timeout=micros()-triggeredUs>=30000UL;
    if(ready||timeout)waitingEcho=false;
    interrupts();
    if(ready||timeout)finishSample(ready?pulse:0);
    return;
  }
  unsigned long now=millis();
  if(now-lastSample<SAMPLE_MS)return;
  lastSample=now;
  if(digitalRead(ECHO)==HIGH){finishSample(0);return;}
  noInterrupts();waitingEcho=true;rising=false;pulseReady=false;widthUs=0;interrupts();
  measuring=true;triggeredUs=micros();
  digitalWrite(TRIGGER,HIGH);delayMicroseconds(12);digitalWrite(TRIGGER,LOW);
}
void setSonar(bool on){
  noInterrupts();waitingEcho=false;interrupts();
  measuring=false;sonarEnabled=on;distance=-1;blocked=false;
}
bool onLine(int raw){return lineInvert?raw<lineThreshold:raw>=lineThreshold;}
void readLineSensors(unsigned long now){
  if(now-lastLine<15)return;
  lastLine=now;lineL=analogRead(A0);lineC=analogRead(A1);lineR=analogRead(A2);
}
void driveTask(unsigned long now){
  if(mode==Mode::Idle){motors(0,0);return;}
  if(mode==Mode::Manual){
    if(sonarEnabled&&blocked&&targetLeft+targetRight>0)motors(0,0);
    else motors(targetLeft,targetRight);
    return;
  }
  if(mode==Mode::Line){
    if(sonarEnabled&&blocked){motors(0,0);return;}
    bool l=onLine(lineL),c=onLine(lineC),r=onLine(lineR);
    if(c&&l==r)motors(120,120);
    else if(l&&!r)motors(35,120);
    else if(r&&!l)motors(120,35);
    else if(c)motors(100,100);
    else motors(0,0); // no blind searching after losing the line
    return;
  }
  if(!sonarEnabled||distance<0){motors(0,0);turnActive=false;return;}
  if(mode==Mode::Follow){
    if(blocked||distance<23||distance>80){motors(0,0);return;}
    int v=constrain((distance-20)*5,60,115);motors(v,v);return;
  }
  // Avoid, fixed forward sensor: pause/pivot only; never blindly reverse.
  if(turnActive){
    if(now-turnStarted>=350&&distance>=32){
      turnActive=false;motors(0,0);
    }else if(now-turnStarted>=1400){
      turnActive=false;motors(0,0);mode=Mode::Idle;reply("ERR BLOCKED");
    }else motors(turnLeft?-90:90,turnLeft?90:-90);
  }else if(distance<=27||blocked){
    turnLeft=!turnLeft;turnActive=true;turnStarted=now;
    motors(turnLeft?-90:90,turnLeft?90:-90);
  }else motors(100,100);
}
bool parseInt(const char* s,int low,int high,int& out){
  if(!s||!*s)return false;
  char* end=nullptr;long a=strtol(s,&end,10);
  if(*end||a<low||a>high)return false;
  out=int(a);return true;
}
void command(char* line){
  char* token[6];uint8_t count=0;
  char* save=nullptr;
  for(char* x=strtok_r(line," \t",&save);x;x=strtok_r(nullptr," \t",&save)){
    if(count==6){reply("ERR ARGS");return;}token[count++]=x;
  }
  if(!count)return;
  const char* cmd=token[0];
  if(count==1&&(!strcmp(cmd,"STOP")||!strcmp(cmd,"S"))){stop();reply("OK");return;}
  if(count==1&&(!strcmp(cmd,"?")||!strcmp(cmd,"HELLO"))){stop();session=true;reply("MEBO 3.1");return;}
  if(count==1&&!strcmp(cmd,"PING")){
    if(autonomous()&&!buttonHeld)renewed=millis();
    reply("PONG");return;
  }
  if(!session){reply("ERR PROBE");return;}
  if(!strcmp(cmd,"DRIVE")){
    int l,r;if(count!=3||!parseInt(token[1],-255,255,l)||!parseInt(token[2],-255,255,r)){reply("ERR ARGS");return;}
    if(buttonHeld){stop();reply("ERR BUTTON");return;}
    turnActive=false;targetLeft=l;targetRight=r;mode=Mode::Manual;renewed=millis();return;
  }
  if(!strcmp(cmd,"MODE")){
    if(count!=2){reply("ERR ARGS");return;}
    Mode requested;
    if(!strcmp(token[1],"IDLE"))requested=Mode::Idle;
    else if(!strcmp(token[1],"LINE"))requested=Mode::Line;
    else if(!strcmp(token[1],"AVOID"))requested=Mode::Avoid;
    else if(!strcmp(token[1],"FOLLOW"))requested=Mode::Follow;
    else {reply("ERR MODE");return;}
    if(requested!=Mode::Idle&&buttonHeld){stop();reply("ERR BUTTON");return;}
    if((requested==Mode::Avoid||requested==Mode::Follow)&&!sonarEnabled){stop();reply("ERR SONAR");return;}
    stop();mode=requested;renewed=millis();reply("OK");return;
  }
  if(count==1&&!strcmp(cmd,"HORN")){
    if(buttonHeld){reply("ERR BUTTON");return;}
    digitalWrite(BUZZER,HIGH);hornUntil=millis()+180;reply("OK");return;
  }
  if(!strcmp(cmd,"SONAR")){
    int on;
    if(count!=2||!parseInt(token[1],0,1,on)){reply("ERR ARGS");return;}
    stop();setSonar(on!=0);reply("OK");return;
  }
  if(!strcmp(cmd,"CONFIG")){
    int t,i,l,r;
    if(mode!=Mode::Idle){reply("ERR MOVING");return;}
    if(count!=5||!parseInt(token[1],0,1023,t)||!parseInt(token[2],0,1,i)||!parseInt(token[3],0,1,l)||!parseInt(token[4],0,1,r)){reply("ERR ARGS");return;}
    lineThreshold=t;lineInvert=i;leftInvert=l;rightInvert=r;reply("OK");return;
  }
  reply("ERR CMD");
}
void serialTask(){
  if(inputLength&&millis()-partialAt>=180){discard=true;inputLength=0;}
  for(uint8_t i=0;i<32&&Serial.available();++i){
    char ch=char(Serial.read());partialAt=millis();
    if(ch=='\n'){
      if(!discard&&inputLength){input[inputLength]='\0';command(input);}
      else if(discard)reply("ERR FRAME");
      inputLength=0;discard=false;
    }else if(ch=='\r'){continue;}
    else if(ch=='\t'||(ch>=32&&ch<=126)){
      if(!discard&&inputLength<sizeof(input)-1)input[inputLength++]=ch;
      else discard=true;
    }else{discard=true;inputLength=0;}
  }
}
void safetyTask(unsigned long now){
  bool down=digitalRead(BUTTON)==LOW;
  if(down){if(!buttonHeld){stop();reply("ERR BUTTON");}buttonHeld=true;stop();}
  else buttonHeld=false;
  if(mode!=Mode::Idle&&now-renewed>=LEASE_MS){stop();reply("ERR TIMEOUT");}
  if(hornUntil&&(long)(now-hornUntil)>=0)hornOff();
}
void telemetry(unsigned long now){
  if(now-lastTele<TELEMETRY_MS||Serial.availableForWrite()<58)return;
  lastTele=now;
  Serial.print(F("TEL "));Serial.print(distance);Serial.print(' ');Serial.print(lineL);Serial.print(' ');Serial.print(lineC);Serial.print(' ');Serial.print(lineR);Serial.print(' ');Serial.print(actualLeft);Serial.print(' ');Serial.print(actualRight);Serial.print(' ');Serial.print(modeName());Serial.print(' ');Serial.print(sonarEnabled?1:0);Serial.print(' ');Serial.println(sonarEnabled&&blocked?1:0);
}
} // namespace
#if defined(__AVR_ATmega328P__)
ISR(PCINT2_vect){Mebo::captureEcho((PIND&_BV(PD7))!=0);}
#endif
void setup(){
  using namespace Mebo;
  const uint8_t outputs[]={LEFT_A,LEFT_B,RIGHT_A,RIGHT_B,TRIGGER,BUZZER};for(uint8_t pin:outputs){pinMode(pin,OUTPUT);digitalWrite(pin,LOW);}
  pinMode(ECHO,INPUT);pinMode(BUTTON,INPUT_PULLUP);
  pinMode(A0,INPUT_PULLUP);pinMode(A1,INPUT_PULLUP);pinMode(A2,INPUT_PULLUP);
  lineL=analogRead(A0);lineC=analogRead(A1);lineR=analogRead(A2);
  // Keep standard Timer0/Timer1 prescalers: changing Timer0 breaks Arduino timing.

#if defined(__AVR_ATmega328P__)
  PCICR|=_BV(PCIE2);PCMSK2|=_BV(PCINT23);
#endif
  Serial.begin(9600);
}
void loop(){
  using namespace Mebo;
  safetyTask(millis());
  sonarTask();
  serialTask();
  unsigned long now=millis();
  safetyTask(now);readLineSensors(now);driveTask(now);telemetry(now);
}
