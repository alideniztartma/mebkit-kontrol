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
 send("HELLO\n");assert(Serial.tx.find("MEBO 3\n")!=std::string::npos);
 send("DRIVE 160 100\n");assert(actualLeft==160&&actualRight==100);
 advance(500);send("PING\n");advance(101);stopped(); // ping never renews manual
 send("DRIVE 100 100\n");send("DRIVE 255 255 bad\n");advance(601);stopped();
 send("DRIVE 100 100\n");send("DRIVE 120 120AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n");advance(601);stopped();
 analog[A1]=700;send("MODE LINE\n");advance(20);assert(actualLeft==120&&actualRight==120);
 advance(500);send("PING\n");advance(500);assert(mode==Mode::Line);advance(101);stopped();
 send("PING\n");stopped();
 send("DRIVE 100 100\n");gpio[BUTTON]=LOW;loop();stopped();send("DRIVE 100 100\n");stopped();gpio[BUTTON]=HIGH;loop();stopped();
 echo(10);send("DRIVE 120 120\n");assert(!actualLeft&&!actualRight);advance(100);send("DRIVE 120 120\n");assert(!actualLeft&&!actualRight);
 send("DRIVE -100 -100\n");assert(actualLeft==-100&&actualRight==-100);
 send("HELLO\n");stopped();echo(25);
 send("DRIVE 80 80\n");assert(actualLeft==80&&actualRight==80);
 send("CONFIG 600 1 1 1\n");assert(lineThreshold==500);send("STOP\n");stopped();
 send("CONFIG 600 1 1 1\n");assert(lineThreshold==600&&leftInvert&&rightInvert&&lineInvert);
 send("SONAR 0\n");stopped();assert(distance==-1&&!sonarEnabled);
 send("MODE AVOID\n");stopped();send("MODE FOLLOW\n");stopped();
 send("DRIVE 100 -100\n");assert(actualLeft==100&&actualRight==-100&&duty[LEFT_B]==100&&duty[RIGHT_A]==100);
 send("STOP\n");stopped();
 send("SONAR 1\n");echo(40);send("MODE FOLLOW\n");assert(actualLeft>0&&actualRight>0);
 advance(65);advance(31);assert(actualLeft==0&&actualRight==0);advance(601);stopped();
 send("MODE AVOID\n");echo(20);assert(actualLeft*actualRight<0);send("STOP\n");stopped();
 assert(Serial.tx.find("TEL ")!=std::string::npos);
 std::cout<<"Mebo 3 protocol, motor polarity, button, sonar, lease and obstacle simulation passed\n";
}
