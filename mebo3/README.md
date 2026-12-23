# Mebo 3 · Bağımsız okul robotu kontrolü

Mebo 3.1, eski 1.x veya 2.x uygulamasından kod kopyalanmadan oluşturulan yeni bir web, Android ve Arduino Uno projesidir. Önceki uygulamalarla protokol uyumlu değildir; 3.0 yerine 3.1 firmware yükle. Yeni Android/Web **ve** yeni Arduino yazılımı birlikte kullanılmalıdır. Android test paketi ayrı kurulur.

## Kolay indirme ve kurulum

- [Android APK ve tek paket kurulum](https://github.com/alideniztartma/mebkit-kontrol/actions/workflows/mebo3-test.yml): en son başarılı çalışmayı aç, Artifacts bölümünde **Mebo-3.1-TEST** veya APK + Arduino + web içeren **Mebo-3.1-Kurulum** paketini indir. GitHub oturumu gerekebilir; uygulama eski sürümün yanına kurulur.
- [Arduino .ino dosyası](https://raw.githubusercontent.com/alideniztartma/mebkit-kontrol/moon/mebo-3-clean-test/mebo3/firmware/mebo3_robot/mebo3_robot.ino)
- [Önceden derlenmiş Uno HEX](https://raw.githubusercontent.com/alideniztartma/mebkit-kontrol/moon/mebo-3-clean-test/mebo3/firmware/mebo3_robot.hex)

## İlk kurulum

1. Arduino IDE'de `firmware/mebo3_robot/mebo3_robot.ino` aç. Kart: Arduino Uno. BLE modülünün D0/D1 bağlantılarını yükleme sırasında sök; yükleme bitince güç kapalıyken geri tak.
2. İlk gerçek denemede robotu tekerlekleri yere değmeyecek şekilde sabitle. Motor yönlerini düşük hızda tek tek doğrula; ardından fiziksel DUR (D12) ve bağlantı kesilmesi testini yap. Güvenli açık zeminde gözetimle kullan.
3. Android'de Mebo 3.1 TEST'i kur. Bluetooth'u aç, uygulama taramasında HM-10/BT05'i seç; Android 12+ yakın cihaz izinleri, eski Android sürümleri için konum izni gerekir. BLE bağlantısı ve **MEBO 3.1** protokol doğrulaması tamamlanınca sür.
4. Web: `web/` klasörünü HTTPS üzerinden aç veya kendi bilgisayarında `python3 -m http.server 8000 --directory web` ile servis et ve `http://localhost:8000` adresini aç. Web Bluetooth destekleyen tarayıcı gerekir (ör. uyumlu Android/masaüstü Chrome). Simülatör BLE olmadan çalışır.

## Donanım

| İsim | Pin |
| --- | --- |
| Sol motor H köprüsü | İleri D6, geri D5 (PWM) |
| Sağ motor H köprüsü | İleri D9, geri D10 (PWM) |
| HC-SR04 TRIG/ECHO | D8/D7 |
| Çizgi sensörleri sol/orta/sağ (beyaz LOW) | A0/A1/A2 |
| DUR butonu (aktif düşük, dahili pull-up) | D12 |
| Aktif buzzer HIGH/LOW | D13 |
| BLE UART | Uno TX D1 -> modül RX; Uno RX D0 <- modül TX, 9600 baud |

Elektriksel yönler ve polariteler Ali’nin çalışan Robotzade/MEBKİT test programlarıyla eşleştirildi. PWM’nin Arduino zamanlayıcı ayarı değiştirilmez; süre denetimi ve ultrasonik ölçümler gerçek zamanı korur. Motorları Arduino'nun 5 V pininden besleme; sürücü kartının uygun beslemesini kullan ve ortak GND'yi doğrula. Modülün RX girişinin 5 V toleranslı olduğundan emin ol; değilse uygun seviye dönüştürücü kullan. MEBKİT kartının IN+/IN- PWM davranışını ve motor yönünü gerçek kartta doğrula. HC-SR04 tetik darbesi 12 mikrosaniyedir (10 milisaniye değil). Servo yok.

## Protokol

ASCII, LF satır sonu, 9600 baud. Önce güvenli `?\n` sorgusu -> `MEBO 3.1`. Eski Bluetooth örneği F/B/R/L karakterlerine hareket verdiğinden uygulama HELLO göndermez.
- `DRIVE -80 80` (iki motor -255..255; düzenli yeniden iletim)
- `STOP`, `HORN`, `PING` -> `PONG`
- `MODE LINE|AVOID|FOLLOW|IDLE` (otonom mod yalnızca bağlantı devam ederken)
- `SONAR 0|1`, `CONFIG <eşik> <çizgi ters 0/1> <sol ters 0/1> <sağ ters 0/1>`
- `TEL <cm veya -1> <A0> <A1> <A2> <sol gerçek> <sağ gerçek> <IDLE|MANUAL|LINE|AVOID|FOLLOW> <sonar 0/1> <fren 0/1>`

Konnektör HM10/BT05 FFE0 hizmetinde FFE1 veya FFE2 yazma/bildirim karakteristiğini seçer. Yazma türü olarak yanıtsız (WN) destekleniyorsa tercih edilir; ilk güvenli sorguda diğer yazma türü de destekleniyorsa denenir. Hareket komutu tekrar oynatılmaz. Benzer isimli Bluetooth Classic HC-05/HC-06 modüller BLE değildir. Android WebView yalnızca paket içindeki dosyaları açar, internet izni yoktur. BLE yazma kuyruğu sınırlı; DUR bekleyen sürüşleri siler, arka plana geçiş bağlantıyı kapatır. Arduino bağımsız süre denetimine sahiptir.

## Fiziksel sınırlar

Ön ultrasonik sensör düşme, arka/yan engel veya insan/nesne ayrımı yapmaz. Fiziksel test şart. 360° tarama, robotun kendi gövdesini döndürerek yaklaşık taramadır; mutlak açı ölçümü yoktur. Enkoder/IMU olmadığı için konum ve A* rota uygulaması ancak yaklaşık, kontrollü zeminde çalışabilir; gerçek SLAM veya güvenli otonom navigasyon değildir. Android çevrimdışı konuşma tanıma Android 12+ ve cihazda yüklü Türkçe dil modelini gerektirir. Model yoksa yazılı komut kullan.

## Derleme

- Arduino: Arduino AVR Boards, Uno.
- Android: JDK 17, Gradle 8.9, Android SDK 35. Proje kökünde `gradle -p android assembleDebug`.
- Web: bağımlılıksız statik dosyalar.
- Firmware host: `g++ -std=c++17 -I firmware/tests firmware/tests/protocol_test.cpp -o /tmp/mebo-test && /tmp/mebo-test`.
