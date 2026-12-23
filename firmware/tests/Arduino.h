#pragma once
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <cctype>
#include <algorithm>
#include <string>
#include <deque>
#include <iostream>
using std::min;using std::max;
#define HIGH 1
#define LOW 0
#define INPUT 0
#define OUTPUT 1
#define INPUT_PULLUP 2
#define A0 14
#define A1 15
#define A2 16
#define A3 17
#define PROGMEM
#define F(x) x
#define memcpy_P memcpy
inline unsigned long tick=0;
inline int pins[20]{},pwm[20]{};
inline unsigned long millis(){return tick/1000;}
inline unsigned long micros(){return tick;}
inline void delayMicroseconds(unsigned int t){tick+=t;}
inline void pinMode(int p,int m){if(m==INPUT_PULLUP)pins[p]=1;}
inline void digitalWrite(int p,int v){pins[p]=v;pwm[p]=0;}
inline int digitalRead(int p){return pins[p];}
inline void analogWrite(int p,int v){pwm[p]=v;pins[p]=v>0;}
inline int analogRead(int){return 1;}
inline void randomSeed(unsigned long){}
inline long random(long n){return n?0:0;}
inline void tone(int,int,unsigned long=0){}
inline void noTone(int){}
inline void noInterrupts(){}
inline void interrupts(){}
template<class T,class U,class V> T constrain(T a,U b,V c){return a<b?b:a>c?c:a;}
struct FakeSerial {
 std::deque<char> in;std::string out;
 void begin(int){}
 int available(){return in.size();}
 int availableForWrite(){return 64;}
 int read(){int c=in.front();in.pop_front();return c;}
 void print(const char* s){out+=s;}
 void print(char c){out+=c;}
 template<class T> void print(T v){out+=std::to_string(v);}
 template<class T> void println(T v){print(v);out+='\n';}
 void feed(const std::string& s){for(char c:s)in.push_back(c);}
};
inline FakeSerial Serial;
