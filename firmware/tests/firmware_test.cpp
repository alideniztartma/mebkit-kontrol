#include "Arduino.h"
#include <cassert>
#include "../mebkit_robot/mebkit_robot.ino"
void advance(unsigned long ms){tick+=ms*1000;loop();}
void send(const char*s){Serial.feed(s);while(Serial.available())loop();}
void closeEcho(unsigned long width){tick+=100; pins[PIN_ECHO]=1;loop();tick+=width;pins[PIN_ECHO]=0;loop();}
int main(){
 setup();assert(curL==0&&curR==0);
 send("M 100 100\n");assert(curL==100&&curR==100);
 advance(500);send("P 9\n");advance(201);assert(!curL&&!curR&&mode==0);
 send("M 100 100\n");send("M 255 255 bad\n");advance(701);assert(!curL&&!curR);
 send("M 100 100\n");send("M 100 100XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX\n");advance(701);assert(!curL&&!curR);
 send("A 1 150\n");pins[PIN_LINE_C]=1;advance(100);assert(curL==150);
 send("P 10\n");advance(500);assert(curL==150);advance(201);assert(mode==0&&!curL&&!curR);
 send("M 120 120\n");send("I\n");assert(!curL&&!curR&&mode==0);
 send("M 80 80\n");pins[PIN_BTN]=0;loop();assert(!curL&&!curR);send("M 80 80\n");assert(!curL);pins[PIN_BTN]=1;loop();assert(!curL);
 advance(31);advance(60);if(usState!=US_WAIT)advance(60);assert(usState==US_WAIT);closeEcho(580);assert(lastDist==10);
 send("M 100 100\n");assert(!curL&&!curR);send("M -100 -100\n");assert(curL==-100&&curR==-100);
 send("Q\n");assert(!curL&&!curR);advance(60);advance(31);advance(60);advance(31);assert(Serial.out.find("I,USDIAG,")!=std::string::npos);
 send("K 70 0\n");assert(cfgFlags&64);assert(lastDist==0);send("M 100 100\n");assert(curL==100);
 send("S\n");assert(!curL&&!curR);
 std::cout<<"Firmware protocol, timeout, collision, button, no-sonar and diagnostic tests passed\n";
}
