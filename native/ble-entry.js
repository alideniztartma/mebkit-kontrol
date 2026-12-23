/* Android (Capacitor) için yerel köprü: Bluetooth LE, konuşma tanıma, metin okuma.
   build-web.mjs bu dosyayı www/js/native-ble.js olarak paketler. */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { BleClient } from '@capacitor-community/bluetooth-le';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { TextToSpeech } from '@capacitor-community/text-to-speech';

window.MKNative = {
  isNative: () => Capacitor.isNativePlatform(),
  BleClient,
  SpeechRecognition,
  OfflineSpeech: registerPlugin('OfflineSpeech'),
  TextToSpeech,
};
