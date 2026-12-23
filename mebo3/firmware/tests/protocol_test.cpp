#include "Arduino.h"
#include <cassert>
#include <iostream>
#include "../mebo3_robot/mebo3_robot.ino"
using namespace Mebo;
static void advance(unsigned long ms){clockUs+=ms*1000;loop();}
static void send(const char*s){Serial.feed(s);while(Serial.available())loop();}
static void stopped(){assert(mode==Mode::Idle&&actualLeft==0&&actualRight==0);}
static void echo(int cm){
  // wait for an actual trigger to be active
  for(int i=0;i<5&&!measuring;++i)advance(65);
  assert(measuring);clockUs+=100;gpio[ECHO]=HIGH;loop();
  clockUs+=cm*58;gpio[ECHO]=LOW;loop();assert(distance==cm);
}
int main(){
 setup();stopped();send("DRIVE 100 100\n");stopped();
 send("?\n");assert(Serial.tx.find("MEBO 3.1\n")!=std::string::npos);
 send("DRIVE 160 100\n");assert(actualLeft==160&&actualRight==100);
 assert(duty[6]==160&&duty[5]==0&&duty[9]==100&&duty[10]==0);
 send("DRIVE -160 -100\n");assert(duty[5]==160&&duty[6]==0&&duty[10]==100&&duty[9]==0);
 send("DRIVE 160 100\n");
 advance(500);send("PING\n");advance(101);stopped(); // ping never renews manual
 send("DRIVE 100 100\n");send("DRIVE 255 255 bad\n");advance(601);stopped();
 send("DRIVE 100 100\n");send("DRIVE 120 120AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n");advance(601);stopped();
 analog[A0]=1023;analog[A1]=0;analog[A2]=1023;send("MODE LINE\n");advance(20);assert(actualLeft==120&&actualRight==120);assert(duty[6]==120&&duty[5]==0&&duty[9]==120&&duty[10]==0);
 advance(500);send("PING\n");advance(500);assert(mode==Mode::Line);advance(101);stopped();
 send("PING\n");stopped();
 send("DRIVE 100 100\n");gpio[BUTTON]=LOW;loop();stopped();send("DRIVE 100 100\n");stopped();gpio[BUTTON]=HIGH;loop();stopped();
 echo(10);send("DRIVE 120 120\n");assert(!actualLeft&&!actualRight);advance(100);send("DRIVE 120 120\n");assert(!actualLeft&&!actualRight);
 send("DRIVE -100 -100\n");assert(actualLeft==-100&&actualRight==-100);
 send("?\n");stopped();echo(25);
 send("DRIVE 80 80\n");assert(actualLeft==80&&actualRight==80);
 send("CONFIG 600 1 1 1\n");assert(lineThreshold==500);send("STOP\n");stopped();
 send("CONFIG 600 1 1 1\n");assert(lineThreshold==600&&leftInvert&&rightInvert&&lineInvert);
 send("SONAR 0\n");stopped();assert(distance==-1&&!sonarEnabled);
 send("MODE AVOID\n");stopped();send("MODE FOLLOW\n");stopped();
 send("DRIVE 100 -100\n");assert(actualLeft==100&&actualRight==-100&&duty[LEFT_B]==100&&duty[RIGHT_A]==100);
 send("S\n");stopped();
 // Legacy raw movement bytes never execute; active buzzer is simply HIGH, then LOW.
 send("F\nB\nR\nL\n");stopped();
 send("HORN\n");assert(gpio[13]==HIGH);advance(181);assert(gpio[13]==LOW);
 send("SONAR 1\n");echo(40);send("MODE FOLLOW\n");assert(actualLeft>0&&actualRight>0);
 advance(65);advance(31);assert(actualLeft==0&&actualRight==0);advance(601);stopped();
 send("MODE AVOID\n");echo(20);assert(actualLeft*actualRight<0);send("STOP\n");stopped();
 Serial.tx.clear();advance(201);
 assert(Serial.tx.find("TEL ")!=std::string::npos);
 assert(Serial.tx.find("1023 0 1023 0 0 IDLE 1 ")!=std::string::npos);
 std::cout<<"Mebo 3.1 protocol, motor polarity, button, sonar, lease and obstacle simulation passed\n";
}
