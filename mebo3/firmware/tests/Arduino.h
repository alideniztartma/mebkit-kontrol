#pragma once
#include <stdint.h>
#include <string>
#include <deque>
#include <cstdlib>
#define HIGH 1
#define LOW 0
#define INPUT 0
#define OUTPUT 1
#define INPUT_PULLUP 2
#define A0 14
#define A1 15
#define A2 16
#define F(s) s
inline unsigned long clockUs=0;
inline int gpio[20]{}, analog[20]{}, duty[20]{};
inline unsigned long millis(){return clockUs/1000;}
inline unsigned long micros(){return clockUs;}
inline void delayMicroseconds(unsigned int n){clockUs+=n;}
inline void pinMode(int p,int m){if(m==INPUT_PULLUP)gpio[p]=HIGH;}
inline void digitalWrite(int p,int v){gpio[p]=v;duty[p]=0;}
inline int digitalRead(int p){return gpio[p];}
inline int analogRead(int p){return analog[p];}
inline void analogWrite(int p,int v){duty[p]=v;gpio[p]=v>0;}
inline void noTone(int){}
inline void tone(int,int){}
inline void noInterrupts(){}
inline void interrupts(){}
inline int constrain(int x,int a,int b){return x<a?a:x>b?b:x;}
struct Port{
 std::deque<char> rx;std::string tx;
 void begin(int){}
 int available(){return rx.size();}
 int availableForWrite(){return 64;}
 int read(){char x=rx.front();rx.pop_front();return x;}
 void print(const char*s){tx+=s;}
 void print(char c){tx+=c;}
 void print(int n){tx+=std::to_string(n);}
 template<class T>void println(T v){print(v);tx+='\n';}
 void feed(const char*s){for(;*s;++s)rx.push_back(*s);}
};
inline Port Serial;
