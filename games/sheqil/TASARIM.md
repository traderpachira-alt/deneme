# Sheqil: tasarım dokümanı (v0.12)

Tessel'in karo eşleştirme fikrinden esinlenen ama kodu sıfırdan yazılmış bir bulmaca oyunu.
Tessel'den kod, görsel ya da isim alınmadı.

## Çekirdek döngü
1. Altta 3 karo var. Birini seç, döndür, tahtaya koy.
2. Karo her kenarı için bir dilime ayrılıyor (altıgende 6, karede 4, üçgende 3). Her dilimin bir arazi rengi var: Su, Orman, Tarla, Toprak.
3. Komşu karoyla **değen kenarların renkleri aynı olmalı**.
4. Aynı renkli dilimler birleşip bölge oluşturuyor. Bölgenin her kenarı başka bir karoya değince bölge **kapanıyor** ve puan veriyor.
   - **Tahtanın dış sınırı kapatmıyor (v0.3):** Sınıra değen bölge açık kalıyor; oyuncu bölgeyi gerçekten karolarla çevirmek zorunda.
   - Eski kuralda sınır kapalı sayılıyordu. Bu yüzden tahta dolunca her şey kendiliğinden kapanıyordu. Devam edince de yeni halka, puanı alınmış bölgelerin yanında yeniden puan toplayabiliyordu.
   - Devam edilince yeni halka sınırdaki açık bölgeleri kapatma şansı veriyor.
5. Karolar sadece dolu bir karoya komşu hücrelere konabiliyor. İlk karo bunun dışında.

## Tahta düzenleri (v0.4)
Yeni oyun ekranında üç düzenden biri seçiliyor. Adreste `?grid=square` ya da `?grid=tri` ile de açılıyor. Her düzenin rekoru ayrı tutuluyor.

| Düzen | Kenar | Merkez | Orta halka | Dış halka | Toplam hücre | Oyun boyu |
|---|---|---|---|---|---|---|
| Altıgen | 6 | 7 | 30 | 24 | 61 | 60 hamle |
| Kare | 4 | 9 | 16 | 24 | 49 | 48 hamle |
| Üçgen | 3 | 24 | 30 | 42 | 96 | 95 hamle |
| Baklava (v0.6) | 4 | 15 | 33 | 51 | 99 | 98 hamle |
| Kare + üçgen (v0.12) | 4 ve 3 | 13 | 24 | 36 | 73 | 72 hamle |

- **Kare:** Komşu sayısı az olduğu için karolar daha kolay sığıyor ama bölgeler küçük kalıyor. Kısa ve hızlı bir oyun.
- **Üçgen:** 3 dilimli küçük karolar, çok sayıda hamle. Bölgeler sık kapanıyor, zincir ve görevler daha çok devreye giriyor. Merkez, orijin etrafındaki 6 üçgenden oluşan bir altıgen.
- **Baklava:** Her altıgen üç eşkenar dörtgene (60°/120°) bölünmüş. Karo sadece 180° dönebiliyor.
- **Kare + üçgen (v0.12):** Karışık şekilli ilk düzen (kesik kare döşemesi). Kareler ±15° dönük, aralarını eşkenar üçgenler dolduruyor; her köşede 2 kare ve 3 üçgen buluşuyor.
  - Tepsiye gelen karonun şekli, şeklin etrafındaki boş hücrelerden rastgele birine göre seçiliyor. Böylece hem kare hem üçgen karo geliyor ve gelen karonun koyacak bir yeri oluyor.
  - Kare karo üçgen boşluğa, üçgen karo kare boşluğa konmuyor; denenirse "Bu üçgen: üçgen bir boşluğa koy" gibi bir açıklama çıkıyor.
  - Karışık şekiller arasından (altıgen + üçgen, Penrose vb.) sadece bu set alındı.
- **Dönüş kuralı (v0.6):** Bir karo sadece şekli kendi üstüne getiren açılarla dönebiliyor. Her hücrede köşeler şeklin aynı köşesinden başlayarak numaralanıyor. Böylece karo, farklı yöne bakan hücrelere de aynı renk düzeniyle oturuyor; oyuncunun döndürmesine gerek kalmıyor.
- Karolar arası boşluk her kenarda eşit: karo, hücrenin her kenarı içeri kaydırılarak çiziliyor.
- Halkalar köşe paylaşan hücreler üzerinden sayılıyor. Bu yüzden kare tahta kare, üçgen tahta altıgen biçiminde büyüyor.
- **Teknik:** Oyun mantığı artık sadece "bu kenarın komşusu kim, komşunun hangi kenarı değiyor" bilgisini kullanıyor (`src/grid.ts`). Yeni bir düzen eklemek için çokgen hücreleri üretmek yetiyor.
- **Simülasyon** (40–60 oyun, rastgele bot): altıgen ~340, kare ~210, üçgen ~560, baklava ~610 puan. Hepsinde tahta doluyor.

## Halkalar (bölge sistemi)
Altıgen düzende:
| Bölge | Halka | Dilim değeri |
|---|---|---|
| Merkez | 0–1 (7 hücre) | 1 |
| Orta halka | 2–3 (30 hücre) | 1 |
| Dış halka | 4 (24 hücre) | 1 |
| Ek halkalar (devam) | 5, 6, … | ×½ |

- **Halka çarpanları kaldırıldı (v0.12):** Eskiden merkez ×3, orta halka ×2 değerindeydi. Halkalar zaten sırayla açıldığı için oyuncu dışarı kaçamıyor; çarpan ayrıca bir şey katmıyordu. Artık halkalar sadece karonun nereye konabileceğini belirliyor. Devam halkaları ×½ olarak kaldı.
- **Halkalar sırayla açılıyor.** Bir halka, içindeki bölge %75 dolunca açılıyor. Böylece kötü karoyu uzak bir köşeye atıp merkezi korumak mümkün olmuyor.
- **Bölge puanı (v0.12):** bölgedeki her renk dilimi (karonun bir kenarına düşen üçgen parça) ayrı sayılıyor ve 1 puan veriyor (devam halkalarında ½); altın karodaki ve ×2 hücredeki dilimler 2 kat. Tamamı sarı bir üçgen bölgeye 3 dilim katıyor, tek sarı dilimi olan üçgen 1 dilim, yani ilki 3 kat puan getiriyor. Sonuç yukarı yuvarlanıyor.
  - Eskiden (v0.9'a kadar) bölgeye değen her karo, bölgeye kaç dilim kattığına bakılmadan tek karo sayılıyordu. 5 karonun birer dilimiyle kurulan küçük bir bölge, 5 tam karoluk bölgeyle aynı puanı alıyordu.
  - **Büyük bölge ×2:** bölge en az 2 tam karo kadar dilim içeriyorsa (altıgende 12, karede ve baklavada 8, üçgende 6 dilim).
  - Puan ölçeği v0.10'da ve halka çarpanları kalkınca v0.11'de yine değişti; rekorlar ikisinde de sıfırlandı (şimdiki anahtarlar: `sheqil.best3.<düzen>`). "Tek bölgeden N+ puan al" görevinin hedefi kenar sayısıyla büyüyor (altıgende 30/45/60, üçgende 15/22/30).
  - Simülasyonda (v0.11, ortalama skor, rastgele / açgözlü bot): altıgen 303 / 232, kare 170 / 127, üçgen 415 / 332, baklava 515 / 395, kare + üçgen 244 / 210. Hepsinde tahta doluyor. v0.11.1'deki karo değişikliğinden sonraki değerler "Değiştirme ve yardımcı karo" bölümünde.
- **Devam:** Tahta dolunca oyuncu ya bitiriyor ya da devam ediyor. Devam ederse düzen kalıyor ve dışına ×½ değerli yeni bir halka ekleniyor.

## Değiştirme ve yardımcı karo
- Simülasyonda şu çıktı: çok komşulu hücreler çoğu zaman hiç dolmayan deliklere dönüşüyordu ve hiçbir oyunda tahta dolmadı.
- **Çözüm:**
  - Yeni gelen her karonun %35 ihtimalle "yardımcı karo" olması. Yardımcı karo, en çok sıkışmış boş hücrelerden birine uyacak şekilde üretiliyor ve rastgele döndürülmüş olarak geliyor.
  - **v0.11.1:** Yardımcı karo artık sıradan bir rastgele karodan başlıyor: o hücrenin komşu renklerine en çok uyan yöne çevriliyor, sonra sadece komşuya değen kenarlar komşunun rengine boyanıyor. Eskiden serbest kenarlar yandaki rengi uzatıyordu. Oyunun başında hücreler çoğu zaman tek bir karoya değdiği için yardımcı karoların yarısı tek renk çıkıyordu (ilk 10 karonun %14'ü altıgende, %35'i üçgende).
- **Karo üretimi:** Karo önce kaç renk parçasından oluşacağını seçiyor, sonra parçaların boyunu ve rengini (yan yana parçalar farklı renk). Tek renk ihtimali v0.11.1'de düşürüldü: altıgende %10 → %6, karede ve baklavada %12 → %7, üçgende %20 → %12. Simülasyonda tek renkli karo oranı artık oyun boyunca altıgende %3–5, üçgende %9–11.
  - Karolarda renk geçişi artınca daha çok bölge kapanıyor (altıgende oyun başına 22 → 32) ve skorlar yükseldi: rastgele / açgözlü bot ortalaması altıgen 423 / 317, kare 227 / 187, üçgen 544 / 579, baklava 600 / 541, kare + üçgen 349 / 333. Tahta yine her oyunda doluyor.
  - "Değiştir" seçili karoyu atıp yenisini getiriyor, bedeli −3 puan.
  - Hiçbir karo sığmıyorsa değiştirme ücretsiz ve yeni karonun sığması garanti.
- **Sonuç:** Bu ayarlarla simüle edilen 150 oyunun tamamında tahta doldu (`npm run sim`).

## Faz 2: zincir, görevler, özel karolar
### Zincir
- Tek karoyla birden fazla bölge kapatmak, her ek bölge için **+5** puan veriyor.
- Art arda bölge kapatan her hamle seriyi bir artırıyor. Seri bonusu: seri başına **+2**, hamle başına en fazla +10. Bölge kapatmayan hamle seriyi sıfırlıyor.
- Seri 2 ve üzerindeyken skorun altında "Seri N" görünüyor.
- İlk denemede çarpan kullandım (×1.5, ×2 gibi). Simülasyonda bu, oyun sonundaki toplu kapanışlarda patladı: puanın yarısından fazlası bonustan geliyordu. Sabit bonusla bu oran %30 civarına indi.

### Görevler
- Ekranda her zaman 3 görev var: geniş ekranda sağ üstte, dik ekranda skorun altında.
- Görev türleri:
  - N+ karolu belirli renkte bölge kapat
  - Tek hamlede 2–3 bölge kapat
  - Art arda N hamlede bölge kapat
  - Tek bölgeden N+ puan al
  - N tane belirli renkte bölge kapat
- Biten görevin yerine hemen yenisi geliyor. Ödül bir özel karo. Özel karo yuvası doluysa (3) ödül +5 puan oluyor.
- Simülasyonda botlar oyun başına 11–14 görev bitiriyor.

### Özel karolar
Görev ödülü olarak geliyor ve normal karo gibi sürükleniyor.
- **Joker:** Her boş yere sığıyor. Renkleri komşularına uyuyor; boş kenarlar komşu renkleri uzatıyor. Hayalet, karonun oraya oturunca alacağı renkleri gösteriyor.
- **Altın karo:** Normal bir karo, altın çerçeveli. Bulunduğu hücre bölge puanında 2 kat sayılıyor.

## His ve geri bildirim
- Yerleştirmede karo zıplayarak oturuyor. **v0.12:** Karonun çevresinden dışa doğru genişleyen bir halka ve köşelerinden küçük bir toz bulutu çıkıyor. Komşu karoya değen her kenar kısa bir an parlıyor; böylece hangi kenarların eşleştiği görülüyor.
- Bölge kapanınca beyaz parlama, parçacıklar ve yükselen puan yazısı çıkıyor. Büyük bölgeler ekranı hafifçe sallıyor. **v0.12:** Parlama bütün bölgede aynı anda değil, yeni karodan başlayıp bölge boyunca dalga gibi yayılıyor.
- **Hamle önizlemesi (v0.12):** Tutulan karo bir yere oturunca, o hamlenin kapatacağı bölgeler kendi renklerinde nabız gibi parlıyor ve üstte hamlenin getireceği puan (zincir bonusları dahil) yazıyor. Kapatmayan hamlede önizleme yok.
- **Zincir parıltısı (v0.12):** Zincir ya da seri bonusu alınınca ekranın kenarları yeşil bir ışıkla parlıyor; ne kadar uzun zincir, o kadar güçlü.
- **Skor sayacı (v0.12):** Skor bir anda değişmiyor, yeni değere doğru sayarak yükseliyor.
- **Tepsi (v0.12):** Yeni gelen karo tepsiye küçükten büyüyerek, hafif zıplayarak giriyor.
- **Titreşim (v0.12):** Destekleyen telefonlarda (Android) karo konunca kısa, bölge kapanınca iki vuruşlu bir titreşim. Ses kapalıyken titreşim de yok. iPhone tarayıcıları titreşime izin vermiyor.
- Sistemde "hareketi azalt" açıksa tepsi ve skor animasyonları kapanıyor.
- **Sesler (v0.12):** Kenney'nin CC0 ses paketlerinden kısa kayıtlar (`public/sounds/`, toplam ~100 KB):
  - Karo yerleşince hafif bir tahta "tık" sesi (5 çeşit, perdesi her seferinde biraz oynuyor).
  - Seçme, döndürme, hayaletin yerine oturması, değiştirme ve hata için kısa arayüz sesleri.
  - Bölge kapanınca çelik davul notalarından yükselen bir dizi. Tek bir nota kaydı her rengin pentatonik dizisine göre perdelendiriliyor; bölge büyüdükçe dizi uzuyor, zincirde her bölge biraz gecikmeyle çalıyor.
  - Görev, halka açılması, hedef/rekor ve sefer kaybı için kısa müzik parçaları (pizzicato ve çelik davul).
  - Bir kayıt yüklenemezse o olay eski WebAudio sentezine düşüyor; oyun hiç sessiz kalmıyor. Ses, iOS'un istediği gibi ilk dokunuşta açılıyor.
- Bir halka açılınca üstte bir bildirim şeridi beliriyor.
- Renk körleri için arazilere desen eklenebiliyor (dalga, ağaç, çizgi, nokta). Varsayılan olarak kapalı, menüden açılıyor.

## Kontroller
- **Başlangıç:** Oyun, merkezde rastgele bir karoyla başlıyor. Yeni karolar dolu bir karoya komşu olmak zorunda.
- **Sürükle-bırak:** Alttaki karoyu tutup tahtaya sürükle. Tuttuğun sürece karonun sığdığı her yer soluk bir hayalet olarak görünüyor. **v0.12:** Bu öneriler menüdeki "Uygun yerleri göster" anahtarıyla kapatılabiliyor (`sheqil.hints`). Kapalıyken sadece karonun bırakılınca oturacağı yer görünüyor; karo yine yakındaki uygun yere yapışıyor ve kendiliğinden dönüyor. Her hayalet, mevcut yönüne en yakın uyan yönde çiziliyor. Bir hayalete yaklaşınca karo oraya yapışıyor (o hayalet koyulaşıyor), bırakınca o yönde yerleşiyor. Boş yere bırakılan karo yerine dönüyor.
- **Döndürme:** Döndür düğmesi yok, çünkü karo bırakılırken sığdığı yöne kendiliğinden dönüyor. Yine de seçili karoya dokunmak, R tuşu ya da fare tekerleği elle döndürüyor.
- **Kamera:** Oyun merkezdeki karoya yakından başlıyor. Karolar eklendikçe kamera yavaşça uzaklaşıyor ve her zaman şekli, yanındaki boş hücrelerle birlikte çerçeveliyor.
- **Uzun basma:** Uzun basmak metin seçimi, kopyalama ya da görsel tarama menüsü açmıyor.
- **Dokunmatik:** Sürüklenen karo parmağın biraz üstünde duruyor, böylece parmak karoyu kapatmıyor.
- **Görünüm:** Siyaha yakın sade bir arka plan, düz renkli karolar ve karolar arasında koyu boşluklar var. Köşeler yuvarlatılmış.
  - Izgara ve boş hücreler çizilmiyor. Uygun yerler sadece bir karo sürüklenirken hayalet olarak beliriyor. Halka sınırları çok silik.
  - Karolar geniş ekranda sağdaki panelde, dik ekranda altta duruyor. Skor sol üstte küçük bir kutuda.
- **Temalar (v0.9):** Menüdeki "Görünüm" bölümünden seçiliyor, seçim tarayıcıda saklanıyor (`sheqil.theme`).
  - **Sade:** düz, canlı renkler (varsayılan).
  - **Ada:** Tiny Swords (Pixel Frog) zemin dokuları. Su → deniz, Orman → yeşil çimen, Tarla → sarı ekin, Toprak → kahverengi toprak. Dokular dünyaya sabitlendiği için aynı renkli komşu karolar tek bir çayır gibi kesintisiz görünüyor. Açık bölgeler yine koyulaştırılıyor.
  - **Süsler:** Yerleşen karoların yaklaşık yarısında, karonun en uzun renk dilimine oturan bir süs var: Orman'da çalılar (rüzgârda sallanıyor), Su'da köpüklü kayalar ve arada bir lastik ördek, Toprak'ta kayalar, Tarla'da sarı çalı ya da küçük taş. Süs, hücreden seçildiği için karo yerinde kaldıkça değişmiyor; açık bölgelerde karo gibi o da koyulaşıyor.
  - **Bulutlar:** Tahtanın üstünden yavaşça bulutlar geçiyor. Sadece gölgeleri çiziliyor ve sadece karoların üstüne düşüyor, böylece hiçbir karoyu kapatmıyor. Karo sürüklenirken neredeyse kayboluyorlar.
  - Dokular `public/themes/ada/` içinde 64×64 piksellik dört küçük parça. `scripts/textures/make_textures.py` paketin çimen karosundan kırpıp renklendirerek üretiyor. Süs ve bulut kareleri tek bir atlasta (`decor.png`); `scripts/textures/make_decor.py` üretiyor ve kare bilgilerini `src/decor-atlas.ts` dosyasına yazıyor. Paketin kendisi depoda yok.
- **Menü (v0.9):** Hem masaüstünde hem telefonda sağ üstte (masaüstünde solda) tek menü düğmesi var. Menüde oyun özeti (skor, rekor, karo sayısı), görünüm seçimi, ses ve renk körü desenleri anahtarları ile Nasıl oynanır, Yeni oyun ve Oyunu bitir satırları var. Telefonda alttan açılan bir sayfa, masaüstünde ortada bir kart. Klavyede M tuşu açıyor.
- **Tohum:** Adres çubuğundaki `?seed=` değeri aynı karo sırasını veriyor. Günlük meydan okuma da bunu kullanıyor.

## Tahta özellikleri (v0.12)
Serbest oyunda kapalı; günlük meydan okumada ve seferde açılıyor.
- **Kayalar:** Üstüne karo konmayan hücreler. Kayaya bakan kenar bölgeyi kapatıyor (tahta sınırının tersine), bu yüzden kayaların yanı küçük bölge kapatmak için iyi bir yer. Kayalar merkez halkada çıkmıyor ve birbirine değmiyor. Ada temasında Tiny Swords kayası, Sade'de çizilmiş bir taş.
- **×2 hücreler:** Kesik altın çerçeveli hücreler. Buraya konan karonun dilimleri bölge puanında 2 kat sayılıyor; karo konunca köşesinde küçük bir "×2" etiketi kalıyor.
- **Tahta şekilleri:** tam, elmas, çiçek ve geniş. Şekil dışındaki hücreler hiç yok sayılıyor.

## Oyun türleri (v0.12)
Açılış ekranı artık bir ana ekran: üstte Günlük ve Sefer kartları, altında serbest oyun için beş şekil.
- **Serbest oyun:** Eskisi gibi; şekil seçilir, tahta dolunca bitir ya da devam et.
- **Günlük meydan okuma:** Herkese o gün aynı tahta (tohum `daily-YYYY-AA-GG`). Düzen günden güne sırayla değişiyor; 2–4 kaya, 2–4 ×2 hücre, yarı yarıya farklı bir tahta şekli. Devam yok, tahta dolunca biter. Günün en iyi skoru saklanıyor (`sheqil.daily.<tarih>`) ve bitiş ekranından paylaşılabiliyor.
- **Sefer (roguelite):** Arka arkaya seviyeler.
  - Her seviyede bir puan hedefi ve sınırlı sayıda karo var (boş hücrelerin yarısı). Karolar bitince seviye biter; hedefe ulaşıldıysa sonraki seviyeye geçilir, ulaşılmadıysa sefer biter.
  - Düzenler her seferde karışık sırayla dönüyor. Kaya sayısı seviyeyle artıyor (en fazla 8), ×2 hücre sayısı da. 3. seviyeden sonra tahta şekli değişebiliyor.
  - Hedef: karo sayısı × düzenin karo başı ortalama puanı × seviye katsayısı (1. seviyede 0,32, her seviyede +0,06, en fazla 0,9), 5'e yuvarlanmış.
  - Geçilen her seviyeden sonra üç güçlendirmeden biri seçiliyor: Cepte joker, Bol karo (+4), Ucuz değiş tokuş (1 puan), Zincir ustası (+5 zincir), Geniş gönül (büyük bölge eşiği 1,5 karo), Usta göz (daha çok yardımcı karo).
  - Sefer tarayıcıda saklanıyor (`sheqil.run.current`), yarıda bırakılıp devam edilebiliyor. En iyi sefer: geçilen seviye ve toplam puan (`sheqil.run.best`).
  - Simülasyonda (`npx tsx scripts/sim-run.ts`) açgözlü bot seviyelerin %73–87'sini, rastgele bot %25–65'ini geçiyor. Karo başı ortalama puan v0.11.1'de skorlar yükselince yeniden ayarlandı (altıgen 6,4, kare 4,6, üçgen 5,3, baklava 5,9, kare + üçgen 4,9).

## Manzaralar (v0.12)
Ada temasında kapanan bölgeler küçük birer manzaraya dönüşüyor: Orman bölgelerinde ağaçlar, Tarla'da koyunlar, Toprak'ta altın yığınları, Su'da ördek ve kayalar. Bölge büyüdükçe daha çok (en fazla 3) süs çıkıyor; her biri küçük bir zıplamayla beliriyor ve hafifçe hareket ediyor. Karo sürüklenirken soluklaşıyorlar. Görseller yine Tiny Swords paketinden.

## Yol haritası
1. **v0.1:** altıgen tahta, halkalar, sırayla açılma, puanlama, devam, değiştirme, geri bildirim efektleri.
2. **v0.2:** zincir bonusları, görevler, özel karolar (joker, altın; silgi v0.5'te kaldırıldı).
3. **v0.3:** tahtanın sınırı bölge kapatmıyor.
4. **v0.4:** kare ve üçgen tahta düzenleri, düzen başına rekor.
5. **v0.5:** silgi kaldırıldı. Mobil arayüz baştan düzenlendi:
   - Üst çubukta skor, yardım ve tek bir menü düğmesi. Ses, yeni oyun ve bitir menünün içinde. Dokunma alanları 44 px.
   - Görevler eşit boyda üç kart, en fazla iki satır.
   - Alt panelde üç eşit karo yuvası ve yanında uzun "Değiştir" düğmesi.
   - Kartlar telefonda alttan açılan sayfa olarak geliyor, dışına dokununca kapanıyor.
   - Karo tutulunca küçülmek yerine büyüyor (tepside hafif büyüme, sürüklenen kopya tepsidekinden %18 büyük).
6. **v0.6:** baklava, beşgen ve uçurtma düzenleri (beşgen ve uçurtma v0.8'de kaldırıldı).
7. **v0.7:**
   - Her açılışta şekil seçimi (ilk ziyarette önce kurallar). Seçim ekranında şekiller oyunun renkleriyle dolu karolar.
   - Karo uymayan bir yere bırakılınca nedeni gösteriliyor: hücre kırmızı çerçeveyle işaretleniyor, rengi uyuşmayan kenarlar kalın kırmızı çiziliyor ve kısa bir açıklama çıkıyor (renk uymuyor / halka kapalı / karoya değmiyor).
8. **v0.8:** beşgen ve uçurtma kaldırıldı; dört düzen kaldı: altıgen, kare, üçgen, baklava.
9. **v0.9:** yeni menü tasarımı ve seçilebilir temalar (Sade, Tiny Swords dokulu Ada: süsler ve bulut gölgeleriyle).
10. **v0.10:** puan karo başına değil, renk dilimi başına; büyük bölge eşiği dilim sayısıyla.
11. **v0.11:** halka çarpanları kalktı; kare + üçgen düzeni; kayalar, ×2 hücreler ve tahta şekilleri; günlük meydan okuma; sefer (seviyeler, hedefler, güçlendirmeler); Ada temasında manzaralar; Kenney seslerine geçiş.
12. **v0.12 (bu sürüm):** hamle önizlemesi, yerleştirme ve zincir efektleri, sayan skor, tepsi animasyonu, titreşim; uygun yer önerileri açılıp kapatılabiliyor.

## Ayarlanabilir değerler
- `src/game.ts` dosyasının başında: `CONTINUE_VALUE`, `UNLOCK_THRESHOLD`, `BIG_AREA`, `DISCARD_COST`, `HELPER_CHANCE`, `MULTI_BONUS`, `STREAK_BONUS`, `STREAK_BONUS_MAX`, `QUEST_FALLBACK_POINTS`.
- Görev hedefleri `src/quests.ts` dosyasında.
- Günlük ve sefer ayarları, seviye hedefleri ve güçlendirmeler `src/modes.ts` dosyasında.
- Düzenlerin halkaları ve hücre boyları `src/grid.ts` dosyasında (`ZONES`).
