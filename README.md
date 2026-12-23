# MEBKİT Kontrol Merkezi

MEBKİT Mobil Robot Platformu (Arduino Uno + MEBKİT motor sürücü kartı + HM-10 Bluetooth) için Türkçe Android/web kontrol, haritalama ve navigasyon uygulaması.

**Mebo 2.0 test sürümü**: Gösterişli ama sade arayüz, her sekmede erişilen DUR, daha dayanıklı firmware ve gerçek cihaz-içi ses tanıma. 1.4 ana sürümünü değiştirmeden ayrı test dalı hazırlanmıştır. Fiziksel robot üzerinde test edilmemiştir.

## Hızlı başlangıç

1. **Robot yazılımını yükle (bir kere):**
   `firmware/mebkit_robot/mebkit_robot.ino` dosyasını Arduino IDE ile aç → Kart: **Arduino Uno** → **HM-10 modülünü soketinden çıkar** → Yükle → modülü geri tak.
2. **Uygulamayı aç:**
   - Windows: `Baslat.bat` dosyasına çift tıkla.
   - macOS / Linux: `./baslat.sh`
   - Python yoksa `index.html` dosyasını **Google Chrome** veya **Microsoft Edge** ile aç.
3. Robotun güç anahtarlarını aç, uygulamada **Bluetooth** butonuna bas, listeden HM-10 modülünü seç (genelde `HMSoft`, `MLT-BT05`, `BT05` gibi görünür).
4. Robot yoksa **Simülatör** ile her özelliği deneyebilirsin.

> Chrome/Edge adres çubuğundaki “Uygulamayı yükle” simgesiyle programı ayrı pencerede açılan bir masaüstü uygulaması olarak kurabilirsin (localhost üzerinden açıldığında).

## Özellikler

| | |
|---|---|
| **Karakter (Mebo)** | Canlı robot yüzü (mutlu, üzgün, kızgın, şaşkın, aşık, uykulu…), robotun buzzer'ından ve telefondan çıkan duygu sesleri, dans, mutluluk ve enerji, sevildikçe öğrenme (sevdiğin hareketleri daha sık yapar, en sevdiği yeri hatırlar), kendi kendine yaşama (dolaşır, etrafa bakar, sıkılır, yorulunca uyur) |
| **Sesli komut** | “ileri git”, “50 santim geri gel”, “sağa dön”, “dans et”, “şarkı söyle”, “şaka yap”, “adın ne”, “benim adım …”, “çizgiyi izle”, “eve git”… Android 12+ ve yerel Türkçe ses paketi varsa cihaz içi konuşma tanıma; destekleyen web tarayıcısında yerel tanıma. Yoksa aynı Türkçe komutları yazılı çalıştır (V tuşu veya mikrofon) |
| **Sürüş** | W A S D ve ok tuşları, Shift turbo, ekrandaki joystick ve tuşlar, oyun kolu desteği, yumuşak hızlanma, hız ayarı (Z / X) |
| **Güvenlik** | Çarpışma freni (önde engel varken ileri gitmez), Boşluk ile acil dur, bağlantı koparsa robot kendini durdurur, robot üzerindeki buton acil stop |
| **Harita** | Robotun gittiği yol (odometri) ve ultrasonik sensör ölçümleriyle canlı doluluk haritası, yakınlaştırma / kaydırma, robotu takip |
| **Haritadan komut** | “Git” aracıyla (veya sağ tıkla) haritaya tıkla → robot A* algoritmasıyla engellerin etrafından dolaşan yolu planlar ve gider; yolda yeni engel görürse yeniden planlar |
| **Rota / Devriye** | Sırayla gidilecek noktalar ekle, tek sefer veya sürekli devriye |
| **Otomatik keşif** | Robot çevreyi tarar, haritadaki bilinmeyen bölgelere kendi gider ve haritayı kendisi çıkarır |
| **Eve dön** | Ev noktasını belirle, tek tuşla (G) geri dön |
| **Otonom modlar** | Çizgi izleme, engelden kaçma, takip etme (robotun üzerinde çalışır) |
| **Sonar radar** | Servo yok: robot yerinde yaklaşık bir tur döner ve öndeki sensörle 360° tahmini radar çıkarır |
| **Makrolar** | Bir hareketi kaydet, istediğin zaman tekrar oynat |
| **Telemetri** | Mesafe göstergesi, çizgi sensörleri, motor güçleri, konum, hız, toplam yol, gecikme |
| **Kalibrasyon** | Trim, ölü bölge, hız ve dönüş ölçümüyle odometriyi kendi robotuna göre ayarla |
| **Kayıt** | Haritayı JSON olarak kaydet / yükle, PNG resmi olarak dışa aktar, otomatik kaydetme, elle geri yükleme |
| **Konsol** | Robota ham komut gönder, gelen veriyi izle |

## Android uygulaması (APK)

Telefonda Bluetooth'u en sağlam şekilde kullanmak için APK sürümünü kullan (tarayıcı gerekmez).

1. Repoda **Releases → "MEBKİT Kontrol (Android APK)"** sayfasından `MEBKIT-Kontrol.apk` dosyasını telefona indir.
2. Aç ve kur (Android "bilinmeyen kaynaklardan yükleme" izni isteyebilir).
3. İlk açılışta Bluetooth ve konum izinlerini ver (Android, Bluetooth cihaz taraması için konum izni ister).
4. **Bluetooth** butonuna bas, listeden HM-10 modülünü seç.

APK'yı kendin derlemek istersen: `npm install && npm run build:web && npx cap sync android && cd android && ./gradlew assembleDebug` (JDK 21 ve Android SDK gerekir). Her `main` push'unda GitHub Actions APK'yı otomatik derler. `moon/mebo-2-0-test` test dalında ayrı Mebo TEST paketini derler, ana APK yayınına dokunmaz.

## Önemli notlar

- **HM-10 bir BLE (Bluetooth Low Energy) modülüdür**; Windows’ta COM portu olarak görünmez. Bu yüzden uygulama tarayıcının Web Bluetooth özelliğini kullanır (Chrome / Edge, Windows 10/11 ve macOS’ta çalışır; Linux’ta `chrome://flags` içinden *Experimental Web Platform features* açılması gerekebilir).
- HC-05 / HC-06 gibi klasik Bluetooth modülleri veya USB kablo için **USB / COM** butonunu kullan (aynı protokol, 9600 baud).
- Robotta tekerlek enkoderi olmadığı için konum, motor komutları ve kalibrasyon değerlerinden hesaplanır (dead reckoning). Uzun sürüşlerde küçük kaymalar birikir. **Ayarlar → Kalibrasyon** adımlarını yapmak doğruluğu ciddi artırır; robotu ev noktasına koyup **Konumu Sıfırla** ile hatayı sıfırlayabilirsin.
- Robot ileri yerine geri gidiyorsa / yanlış yöne dönüyorsa: **Ayarlar → Motorlar** bölümünden motor yönünü ters çevir (kodu değiştirmeye gerek yok).
- Bu donanımda HM-10/BT05 D0/D1, 9600 baud. Arduino yüklerken modülü çıkar. HC-SR04 tetik sinyali datasheet gereği 10 **mikrosaniye** düzeyindedir (firmware 12 µs kullanır), 10 ms değil. TRIG D8, ECHO D7 sabittir; sensör pini otomatik değiştirilmez.
- **Güvenlik:** Tekerlekler yerden kaldırılmışken motor yönlerini ve D12 durdurmayı dene. Eski 1.4 yalnız manuel kontrol için desteklenir; firmware 2.0 otonom haberleşme zaman aşımı gereklidir. Arka/yan sensör olmadığı için dönüş, geri gitme ve harita görevlerini gözetim altında ve düşük hızda dene. Ölçüm yoksa boş alan garanti edilmez; harita yaklaşık konuma dayanır.

## Pinler (Montaj Rehberi → Bağlantı Şeması)

| Parça | Pin |
|---|---|
| Sol motor | M1A D5, M1B D6 |
| Sağ motor | M2A D9, M2B D10 |
| Ultrasonik | TRIG D8, ECHO D7 |
| Servo | Yok (D11 kullanılmaz) |
| Çizgi sensörü | L A0, C A1, R A2 |
| Buton / Buzzer | D12 / D13 |

## Haberleşme protokolü

Her komut bir satırdır (`\n` ile biter).

| Komut | Anlamı |
|---|---|
| `M <sol> <sağ>` | Motor hızları −255…255 |
| `S` | Dur |
| `V <açı>` | Eski protokol uyumluluğu; fiziksel çıkış yok |
| `C <a0> <a1> <adım>` | Sabit sensörden tek merkez ölçümü; 360° tarama uygulamanın kontrollü robot dönüşüyle yapılır |
| `A <mod> <hız>` | 0 Manuel, 1 Çizgi İzle, 2 Engelden Kaç, 3 Takip Et |
| `B <frekans> <ms>` | Buzzer |
| `Y <no>` | Duygu sesi: 0 mutlu, 1 üzgün, 2 şaşkın, 3 meraklı, 4 uykulu, 5 sevgi, 6 huysuz, 7 merhaba, 8 hayır, 9 tamam, 10 korku, 11 gülme, 12 heyecan, 13 iç çekme |
| `D` / `Q` | Mesafe sensörünü yeniden ara / sensör teşhisi |
| `K <bayrak> <trim>` | Motor ve çizgi yönleri, bit6 mesafe sensörü kapatma; hareketi durdurur |
| `T <ms>` / `W <ms>` | Telemetri periyodu / güvenlik süresi |
| `P <n>` / `I` | Ping / bilgi |

2.0: Manuel hareket yalnız geçerli M komutlarıyla, otonom yalnız P heartbeat ile sürer. Bağlantı kopunca varsayılan 700 ms içinde durur. S/I/K/D/Q hareketi durdurur. Sabit mesafe sensörü 12 cm altında ileri sürüşü keser; ölçüm yoksa güvenli boşluk garanti değildir. Ayrıntılı test ve protokol: [firmware/README.md](firmware/README.md).

Robot telemetrisi: `T,<mesafe>,<çizgi>,<ortSol>,<ortSağ>,<servo>,<mod>,<buton>,<dt_ms>`

## Dosyalar

```
index.html            Uygulama
css/style.css         Arayüz stili
js/util.js            Ayarlar, simgeler, yardımcılar
js/links.js           Bluetooth (BLE), USB/COM ve simülatör bağlantıları
js/sim.js             Robot simülatörü (sanal dünya + robot yazılımı taklidi)
js/grid.js            Doluluk haritası, A* yol planlama, keşif sınırları
js/map.js             Harita çizimi ve etkileşim
js/widgets.js         Radar ve joystick
js/pet.js             Karakter: yüz, duygular, sesler, kendi kendine yaşama, öğrenme
js/voice.js           Sesli komut ve robotun konuşması
js/app.js             Sürüş, odometri, navigasyon, keşif, makro, kalibrasyon
firmware/…/*.ino      Arduino Uno robot yazılımı
serve.py, Baslat.bat  Yerel başlatıcılar
```

## Test ve kurulum

- Arduino Uno, ATmega328P 16 MHz için gerçek AVR derlemesi ve host protokol testleri geçti (11.710 bayt flash, 376 bayt statik RAM).
- Chromium: 320×640, 390×844, 430×932 ve 1280×800; simülatör, 5 sekme, acil dur, yeniden bağlantı, otonom heartbeat, sensör kesilmesi ve harita yükleme.
- Web: `python3 serve.py` ile localhost aç. Web Bluetooth yalnız destekleyen güvenli bağlamda çalışır; Android için APK önerilir. Yazılı komutlar ağsız çalışır. Cihazın Türkçe ses paketini hazırla.
- APK test paketini mevcut MEBKİT ile yan yana kurabilirsin. Gerçek Bluetooth, donanım kutupları ve ses paketi ancak cihaz üzerinde doğrulanabilir.
