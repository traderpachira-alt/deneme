# Sheqil: tasarım dokümanı (v0.1)

Tessel'in karo eşleştirme fikrinden esinlenen ama kodu sıfırdan yazılmış bir bulmaca oyunu.
Tessel'den kod, görsel ya da isim alınmadı.

## Çekirdek döngü
1. Altta 3 karo var. Birini seç, döndür, tahtaya koy.
2. Karo altıgen ve 6 üçgen dilimden oluşuyor. Her dilimin bir arazi rengi var: Su, Orman, Tarla, Toprak.
3. Komşu karoyla **değen kenarların renkleri aynı olmalı**.
4. Aynı renkli dilimler birleşip bölge oluşturuyor. Bölgenin boş hücreye bakan kenarı kalmayınca bölge **kapanıyor** ve puan veriyor. Tahtanın dış sınırı kapalı sayılıyor.
5. Karolar sadece dolu bir karoya komşu hücrelere konabiliyor. İlk karo bunun dışında.

## Halkalar (bölge sistemi)
| Bölge | Halka | Karo değeri |
|---|---|---|
| Merkez | 0–1 (7 hücre) | ×3 |
| Orta halka | 2–3 (30 hücre) | ×2 |
| Dış halka | 4 (24 hücre) | ×1 |
| Ek halkalar (devam) | 5, 6, … | ×½ |

- **Halkalar sırayla açılıyor.** Bir halka, içindeki bölge %75 dolunca açılıyor. Böylece kötü karoyu uzak bir köşeye atıp merkezi korumak mümkün olmuyor.
- **Bölge puanı:** içindeki karoların halka değerleri toplanıyor. **4 ve üzeri karolu bölgelerde puan ×2**. Sonuç yukarı yuvarlanıyor.
- **Devam:** Tahta dolunca oyuncu ya bitiriyor ya da devam ediyor. Devam ederse düzen kalıyor ve dışına ×½ değerli yeni bir halka ekleniyor.

## Değiştirme ve yardımcı karo
- Simülasyonda şu çıktı: çok komşulu hücreler çoğu zaman hiç dolmayan deliklere dönüşüyordu ve hiçbir oyunda tahta dolmadı.
- **Çözüm:**
  - Yeni gelen her karonun %35 ihtimalle "yardımcı karo" olması. Yardımcı karo, en çok sıkışmış boş hücrelerden birine uyacak şekilde üretiliyor ve rastgele döndürülmüş olarak geliyor.
  - "Değiştir" seçili karoyu atıp yenisini getiriyor, bedeli −3 puan.
  - Hiçbir karo sığmıyorsa değiştirme ücretsiz ve yeni karonun sığması garanti.
- **Sonuç:** Bu ayarlarla simüle edilen 150 oyunun tamamında tahta doldu (`npm run sim`).

## His ve geri bildirim
- Yerleştirmede karo zıplayarak oturuyor.
- Bölge kapanınca beyaz parlama, parçacıklar ve yükselen puan yazısı çıkıyor. Büyük bölgeler ekranı hafifçe sallıyor.
- Sesler WebAudio ile üretiliyor. Her rengin kendine ait bir pentatonik notası var.
- Bir halka açılınca üstte bir bildirim şeridi beliriyor.
- Renk körleri için arazilere desen eklenebiliyor (dalga, ağaç, çizgi, nokta). Varsayılan olarak kapalı, yardım penceresinden açılıyor.

## Kontroller
- **Başlangıç:** Oyun, merkezde rastgele bir karoyla başlıyor. Yeni karolar dolu bir karoya komşu olmak zorunda.
- **Sürükle-bırak:** Alttaki karoyu tutup tahtaya sürükle. Tuttuğun sürece karonun sığdığı her yer soluk bir hayalet olarak görünüyor. Her hayalet, mevcut yönüne en yakın uyan yönde çiziliyor. Bir hayalete yaklaşınca karo oraya yapışıyor (o hayalet koyulaşıyor), bırakınca o yönde yerleşiyor. Boş yere bırakılan karo yerine dönüyor.
- **Döndürme:** Döndür düğmesi yok, çünkü karo bırakılırken sığdığı yöne kendiliğinden dönüyor. Yine de seçili karoya dokunmak, R tuşu ya da fare tekerleği elle döndürüyor.
- **Kamera:** Oyun merkezdeki karoya yakından başlıyor. Karolar eklendikçe kamera yavaşça uzaklaşıyor ve her zaman şekli, yanındaki boş hücrelerle birlikte çerçeveliyor.
- **Uzun basma:** Uzun basmak metin seçimi, kopyalama ya da görsel tarama menüsü açmıyor.
- **Dokunmatik:** Sürüklenen karo parmağın biraz üstünde duruyor, böylece parmak karoyu kapatmıyor.
- **Görünüm:** Siyaha yakın sade bir arka plan, düz renkli karolar ve karolar arasında koyu boşluklar var. Köşeler yuvarlatılmış.
  - Tam ızgara çizilmiyor. Sadece şeklin yanındaki boş hücreler koyu gri yer tutucu olarak görünüyor; kilitli halkadakiler daha koyu.
  - Karolar geniş ekranda sağdaki panelde, dik ekranda altta duruyor. Skor sol üstte küçük bir kutuda.
- **Tohum:** Adres çubuğundaki `?seed=` değeri aynı karo sırasını veriyor. İleride günlük meydan okumada kullanılacak.

## Yol haritası
1. **v0.1 (bu sürüm):** altıgen tahta, halkalar, sırayla açılma, puanlama, devam, değiştirme, geri bildirim efektleri.
2. Görevler, zincirleme kapanış çarpanı, özel karolar (joker, bomba, tohum, kilit).
3. Tahta özellikleri (×2 hücreler, engeller, farklı tahta şekilleri), roguelite seviye yapısı, günlük meydan okuma, kapanan bölgelerin küçük manzaralara dönüşmesi.

## Ayarlanabilir değerler
`src/game.ts` dosyasının başında: `BASE_ZONES`, `CONTINUE_VALUE`, `UNLOCK_THRESHOLD`, `BIG_REGION`, `DISCARD_COST`, `HELPER_CHANCE`.
