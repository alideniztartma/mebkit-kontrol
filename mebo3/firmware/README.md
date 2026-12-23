# Mebo 3.1 — Arduino Uno

Sıfırdan yazılmış okul robotu firmware'i. 1.x/2.x protokolüne bağımlı değildir. Arduino IDE'de `mebo3_robot/mebo3_robot.ino` dosyasını açıp Arduino Uno ve doğru seri portu seçin. Bluetooth modülü D0/D1'e bağlıysa yükleme sırasında modülü çıkarın. İlk motor testi tekerlekler havadayken ve düşük hızla yapılmalıdır.

| Bağlantı | Uno |
|---|---|
| Sol motor sürücü | D6 ileri, D5 geri |
| Sağ motor sürücü | D9 ileri, D10 geri |
| HC-SR04 | TRIG D8, ECHO D7 |
| Çizgi sensörü | A0 sol, A1 orta, A2 sağ |
| Durdurma düğmesi | D12 (INPUT_PULLUP, basınca LOW) |
| Buzzer | D13 (aktif, HIGH açar) |
| BLE (HM-10/BT05) | D0/D1, 9600 baud |

Servo yok. D11 boş. Okulun çalışan örneklerine göre pozitif motor komutu D6/D9, çizgi sensörleri INPUT_PULLUP ve beyaz çizgi LOW. Varsayılan eşik 500, çizgi tersliği açık, motor terslikleri kapalıdır. PWM zamanlayıcısının standart bölücüsü korunur; millis, mikrosaniye ve watchdog zamanlaması değişmez. Yine de fiziksel kartta doğrulayın. Motor değerleri verilen PWM komutlarını temsil eder, fiziksel hız veya odometri değildir.

### Yeni protokol
Her komut ASCII ve LF ile biter. `?\n` motoru durdurur ve `MEBO 3.1` döndürür; diğer komutlardan önce gönderilir. Bu güvenli sorgu eski tek harfli F/B/R/L programında hareket başlatmaz. `HELLO` yalnız 3.1 firmware içinde eski 3.0 uygulamasıyla uyumluluk için tanınır; eski okul firmwareine asla gönderilmemelidir. `STOP` ve `S` her zaman kabul edilir. `DRIVE l r` [-255..255], yalnız manuel süreyi yeniler. `PING` -> `PONG`, yalnız aktif otonom süreyi yeniler. Her iki süre 600 ms; uygulama en geç 150–200 ms'de bir ilgili komutu göndermelidir. Süre dolduğunda robot IDLE durumuna geçer. Ping tek başına tekrar hareket başlatamaz. Fiziksel BLE bağlantı durum pini olmadığı için kopma, komut süresi dolunca algılanır; yeniden bağlantıda ? ile durdurun ve eski hareket komutlarını yeniden oynatmayın.

- `MODE IDLE|LINE|AVOID|FOLLOW`: açıkça mod seçer. LINE çizgiyi kaybederse durur. AVOID engelde yerinde dönmeyi dener; arka tarafı ölçemediği için geri gitmez. FOLLOW yalnız öne yaklaşır. AVOID/FOLLOW yankı bilinmiyorsa durur; sensör kapalıysa başlamaz.
- `SONAR 0|1`: durdurur, sensörü açıkça devre dışı bırakır/açar. Manuel/çizgi kullanımında geçerli yakın ölçüm <=15 cm fren uygular, >=19 cm ölçüm freni bırakır. Bilinmeyen ölçüm yakın engel frenini kaldırmaz. Hiç geçerli yakın ölçüm olmamışsa manuel sürüş mümkündür; mesafenin bilinmemesi güvenli alan garantisi değildir.
- `CONFIG threshold invertLine invertLeft invertRight`: yalnız IDLE iken kabul edilir. Eşik 0..1023, terslikler 0/1. Beyaz çizgi algısı varsayılan raw<threshold (invertLine=1). Ayarlar RAM'dedir; yeniden açılışta uygulamanın gönderdiği kalibrasyon tekrar uygulanmalıdır.
- `HORN`: 180 ms buzzer. D12 basılıyken hareket engellenir; bırakıldığında eski komut devam etmez.
- `TEL cm a0 a1 a2 left right mode sonar brake` yaklaşık 5 Hz. Bilinmeyen mesafe -1. Motor değerleri mantıksal PWM çıkışı; sonar/brake 0 veya 1. Çizgi değerleri ham 0–1023.
- `OK`, `ERR <reason>` komut sonuçları; DRIVE normalde sessiz, PING yanıtı PONG. Hatalı veya taşan seri satırlar işlenmez. Yanıtlar UART tamponu doluysa hareket döngüsünü bekletmez.

TRIG 12 mikrosaniye, ölçüm aralığı 65 ms, Echo kesme tabanlı ve 30 ms zaman aşımı. Motor sürüşünde karşı yön pini önce LOW edilir. Sonar pini otomatik yer değiştirmez.

### Testler
```sh
g++ -std=c++17 -Wall -Wextra -Itests tests/protocol_test.cpp -o /tmp/mebo3-test
/tmp/mebo3-test
```
Host simülasyonu: komut ayrıştırma, iki ayrı watchdog, yeniden bağlantı, fiziki durdurma, engel freni, ters motor yönleri, yalnız dururken ayarlama, sensorsüz otonom red, takipte bilinmeyen mesafede durma ve telemetri testleri geçti.

Resmi Arduino AVR Core 1.8.8 ve AVR GCC 7.3.0 ile ATmega328P 16MHz hedefinde derlendi/bağlandı, uyarı yok. Flash 7.822 bayt (%23,9); statik RAM 541 bayt (%26,4). `mebo3_robot.hex` hazırdır. Fiziksel robotta BLE gecikmesi, motor ve çizgi polaritesi, sensör güvenilirliği ve fren mesafesi henüz doğrulanmadı. Tekerlekler havada ve ardından gözetimli düşük hızlı denemelerle kontrol edin.
