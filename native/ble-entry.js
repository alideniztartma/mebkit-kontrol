/* Android (Capacitor) için yerel Bluetooth LE köprüsü.
   build-web.mjs bu dosyayı www/js/native-ble.js olarak paketler. */
import { Capacitor } from '@capacitor/core';
import { BleClient } from '@capacitor-community/bluetooth-le';

window.MKNative = {
  isNative: () => Capacitor.isNativePlatform(),
  BleClient,
};
