# Sheqil: tasarım dokümanı (v0.20)

Tessel'in karo eşleştirme fikrinden esinlenen ama kodu sıfırdan yazılmış bir bulmaca oyunu.
Tessel'den kod, görsel ya da isim alınmadı.

## Oyun: hızlı tahta (`index.html`)
Bir deneme olarak başladı, v0.15'te ana oyun oldu.
İlk deneme "boşalan tahta" idi (bütün dilimleri kapanan karo kalkıyordu). Karoların kalkması beğenildi ama yer yavaş açılıyor, boşluğa yalnızca aynı karo giriyor, tur bitmiyordu; o deneme kaldırıldı, kodu 76cc6b6 commit'inde. Oyunun kodu `src/hizli/` altında.
- **Yavaşlığın nedeni üçgen değil, iki kural:** her hamlede tek karo konması ve renk eşleme zorunluluğu. Simülasyonda aynı kurallarla kare de hızlanmadı (patlayan hamle karede %12, üçgende %40-50). Parçalı kuralda üçgen kareden daha gergin: parçalar yukarı ya da aşağı baktığı için sığacak yer daha az.
- **Kural:** 2-6 üçgenlik, en çok iki renkli parçalar sığdığı her yere konur, renk engeli yok. Parçaya dokununca 60° döner; sürüklerken ikinci parmak, sağ tuş, tekerlek ya da R döndürür. Yalnızca döndürülünce sığan parçanın köşesinde dönme işareti çıkar. Aynı renkten 4 ya da daha çok üçgen birleşince hepsi kalkar. Üç parçanın hiçbiri hiçbir yönde sığmayınca tur biter. Değiştirme, görev ve özel karo yok.
- **Puan:** üçgen başına 3 (dilim başına 1), 6 ve üstü üçgende ×2. Kombo yapısı önceki oyunla aynı: aynı hamlede ek grup +5, seri başına +2 (en çok 10).
- **Döndürmenin bedeli:** İlk halinden farklı duran parçayla yapılan hamle yarım puan verir (yukarı yuvarlanır). İlk haline ya da aynı görünen bir yöne çevrilirse tam puan. Seri etkilenmez. Döndürme her zaman açıktır, kapatma ayarı denendi ve kaldırıldı.
  - Gösterimi: tepside ve sürüklerken "½" işareti ve sönük renk; patlamada tam puan yazısı ortadan kesilip yerine yarısı çıkar, ışık ve puan topları azalır. İlk döndürmede bir kez "Döndürünce yarım puan" yazar. İlk haline dönen parça parlar ve çan çalar.
- **Joker:** Tek üçgenlik parça yalnızca joker olarak gelir: 100, 250, 450, 700, 1000... puanda birer tane (`JOKER_FIRST`, `JOKER_GAP`, `JOKER_MORE`), istenen an kullanılır, birikir.
  - Her boş üçgene oturur, yön aramaz. En büyük grubu kuracağı komşu rengi alır; puanı ve seriye etkisi sıradan hamle gibidir.
  - Elde joker varken tur bitmez. Hiçbir parça sığmıyorsa kutusu parlar ve "Jokerini kullan!" yazar.
  - Tahtanın boş köşesinde durur (telefonda sağ alt, yatayda sol alt); altında sıradaki baraj yazar.
- **Ekranlar** (`src/hizli/ui.ts`, `style.css`):
  - Giriş: arkada tahta kendi kendine sessizce oynar; logo, rekor, "Oyna", altında ses, müzik ve yardım. Yarım tur varsa "Devam et" ve "Yeni oyun" (tur yalnızca sayfa açıkken bekler, kaydedilmez).
  - Oyun: ortada skor, solda rekor (seri başlayınca altındaki yazının yerini seri işareti alır), sağda duraklat.
  - Duraklatma, yardım ve tur sonu alttan açılan kart. Ana düğme altın rengi ve hep en altta, başparmağın yakınında. Turu silen düğmeler bir kez daha sorar.
  - Düğmeler alt kenar üzerinde durur, basınca iner. Yardım resimleri oyunun kendi çizim koduyla yapılır.
- **Güncelleme** (`src/hizli/update.ts`): iPhone ana ekrandaki oyunu günlerce bellekte tutar ve geri dönünce yeniden yüklemez. Sayfa açılışta ve her dönüşte yayındaki sürüme bakar; farklıysa yalnızca kaybolacak bir tur yokken yenilenir (giriş ekranında, "Tekrar oyna" veya "Ana ekran"da). Numara `game.json` içindeki `version`; her yayında artırılmalı.
- **Ses** (`src/hizli/sound.ts`): gerçek enstrüman kayıtları (marimba, el çanı, vibrafon, arp, kütük davul), ortak bir oda yankısı. Müzik ve efektler aynı tonda (do majör pentatonik); seride her patlama gamda bir basamak yukarıdan başlar. Parçayı almak ve sürüklemek sessiz.
  - Müzik kayıt değil, sekiz akor üstüne canlı kurulan eşlik. Seri uzadıkça ritim katılır, patlamada kısa süre geri çekilir, giriş ekranında ve tur bitince boğuklaşır. Patlamalardan yaklaşık 13 dB kısık (`MUSIC`).
- **Zorluk:** Oyuncu kendi hatasıyla kaybetmeli, dayatılan parçayla değil; ama tahta da boş kalmamalı. Tur uzunluğunu ve doluluğu parça boyundan çok renkler belirler.
  - **Sabit parça takımı** (`SHAPES`): baklava (2), yamuk (3), üçgen ve şerit (4), uzun şerit (5), altıgen (6). Her şeklin iki sabit renk düzeni var: temiz iki blok ve sırayla dizili. Parça hep yatık gelir (düz ya da ters). Amaç, oyuncunun parçayı aramadan tanıması: 60 turda görülen farklı görünüm 339'dan 17'ye indi.
  - Turları bitiren, sırayla dizili düzenlerdir: 15-80. hamleler arasında artıp parçaların yarısına çıkar (`MIX`). Büyük şekiller 10-90. hamleler arasında çoğalır.
  - Tepside her zaman en çok 3 üçgenlik bir parça bulunur (`SMALL`). İki üçgenlik garanti denendi: parçaların %55'i baklava oluyordu.
  - Tur, ortada takımdan büyük bir şekille açılır.
- Botlarla (`npx tsx scripts/sim-hizli.ts 30 usual`) tur ortancası, hamle ve puan: aceleci 54 ve 346, olağan 96 ve 668, dikkatli 129 ve 1067. Patlayan hamle oranı %45, %58 ve %61. Botlar hamlelerin yaklaşık %80'inde döndürüyor.
- **Joker:** Tek üçgenlik parça yalnızca joker olarak gelir: 100, 250, 450, 700, 1000... puanda birer tane (`JOKER_FIRST`, `JOKER_GAP`, `JOKER_MORE`), istenen an kullanılır, birikir.
  - Her boş üçgene oturur, yön aramaz. En büyük grubu kuracağı komşu rengi alır; puanı ve seriye etkisi sıradan hamle gibidir.
  - Elde joker varken tur bitmez. Hiçbir parça sığmıyorsa kutusu parlar ve "Jokerini kullan!" yazar.
  - Tahtanın boş köşesinde durur (telefonda sağ alt, yatayda sol alt); altında sıradaki baraj yazar.
- **Ekranlar** (`src/hizli/ui.ts`, `style.css`):
  - Giriş: arkada tahta kendi kendine sessizce oynar; logo, rekor, "Oyna", altında ses, müzik ve yardım. Yarım tur varsa "Devam et" ve "Yeni oyun" (tur yalnızca sayfa açıkken bekler, kaydedilmez).
  - Oyun: ortada skor, solda rekor (seri başlayınca altındaki yazının yerini seri işareti alır), sağda duraklat.
  - Duraklatma, yardım ve tur sonu alttan açılan kart. Ana düğme altın rengi ve hep en altta, başparmağın yakınında. Turu silen düğmeler bir kez daha sorar.
  - Düğmeler alt kenar üzerinde durur, basınca iner. Yardım resimleri oyunun kendi çizim koduyla yapılır.
- **Güncelleme** (`src/hizli/update.ts`): iPhone ana ekrandaki oyunu günlerce bellekte tutar ve geri dönünce yeniden yüklemez. Sayfa açılışta ve her dönüşte yayındaki sürüme bakar; farklıysa yalnızca kaybolacak bir tur yokken yenilenir (giriş ekranında, "Tekrar oyna" veya "Ana ekran"da). Numara `game.json` içindeki `version`; her yayında artırılmalı.
- **Ses** (`src/hizli/sound.ts`): gerçek enstrüman kayıtları (marimba, el çanı, vibrafon, arp, kütük davul), ortak bir oda yankısı. Müzik ve efektler aynı tonda (do majör pentatonik); seride her patlama gamda bir basamak yukarıdan başlar. Parçayı almak ve sürüklemek sessiz.
  - Müzik kayıt değil, sekiz akor üstüne canlı kurulan eşlik. Seri uzadıkça ritim katılır, patlamada kısa süre geri çekilir, giriş ekranında ve tur bitince boğuklaşır. Patlamalardan yaklaşık 13 dB kısık (`MUSIC`).
- **Zorluk:** Oyuncu kendi hatasıyla kaybetmeli, dayatılan parçayla değil; ama tahta da boş kalmamalı. Tur uzunluğunu ve doluluğu parça boyundan çok renkler belirler.
  - Büyük parçalar önce iki temiz renk bloğudur, dağınık renkler sonra yavaşça gelir. Turları bitiren budur; hiç olmazsa botlar neredeyse hiç kaybetmiyor.
  - Parçalar 10-90. hamleler arasında büyür, renkler 15-80 arasında dağılır. Tek renkli ve tek üçgenlik parça yoktur.
  - **Beşinci renk:** Tur dört renkle başlar, 400 puanda leylak katılır (`FIFTH_AT`). "Yeni renk!" yazısı çıkar, onu getiren parça tepside parlar ve leylağı mutlaka taşır. Payı diğerlerinin dörtte birinden başlar, 80 hamlede eşitlenir. Leylak ölçülerek seçildi: üç yaygın renk körlüğünde de diğer dörtten ayrı kalır (`src/hizli/colors.ts`).
  - Tepside her zaman en çok 2 üçgenlik bir parça bulunur; tur, tahta gerçekten dolunca biter.
- Botlarla (`npx tsx scripts/sim-hizli.ts 30 usual`) tur ortancası, hamle ve puan: aceleci 46 ve 176, olağan 95 ve 578, dikkatli 113 ve 759; tur başına kullanılan joker 0,9, 3 ve 3,8. Jokersiz olağan 80 hamle. Botlar yarım puana rağmen hamlelerin %70-80'inde döndürüyor: yarım puanlık patlama patlamamaktan iyidir. Olağan botta 15-100. hamlelerin %2'sinde tahtanın beşte birinden azı dolu; dikkatli botta %43'ünde.

# Önceki oyun: 15 bölüm (`bolumler.html`)
Buradan "Yol haritası"na kadar olan bölümler önceki oyunu anlatır. Duruyor ama geliştirilmiyor.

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
Beş düzen var; v0.13'ten beri hangisiyle oynanacağını bölüm belirliyor (bkz. Bölümler). Eskiden açılışta seçiliyordu ve her düzenin ayrı rekoru vardı.

| Düzen | Kenar | Merkez | Orta halka | Dış halka | Toplam hücre | Oyun boyu |
|---|---|---|---|---|---|---|
| Altıgen | 6 | 7 | 30 | 24 | 61 | 60 hamle |
| Kare | 4 | 9 | 16 | 24 | 49 | 48 hamle |
| Üçgen | 3 | 24 | 30 | 42 | 96 | 95 hamle |
| Baklava (v0.6) | 4 | 15 | 33 | 51 | 99 | 98 hamle |
| Kilim (v0.11) | 4 ve 3 | 13 | 24 | 36 | 73 | 72 hamle |

- **Kare:** Komşu sayısı az olduğu için karolar daha kolay sığıyor ama bölgeler küçük kalıyor. Kısa ve hızlı bir oyun.
- **Üçgen:** 3 dilimli küçük karolar, çok sayıda hamle. Bölgeler sık kapanıyor, zincir ve görevler daha çok devreye giriyor. Merkez, orijin etrafındaki 6 üçgenden oluşan bir altıgen.
- **Baklava:** Her altıgen üç eşkenar dörtgene (60°/120°) bölünmüş. Karo sadece 180° dönebiliyor.
- **Kilim (v0.11, eski adı "Kare + üçgen"):** Karışık şekilli ilk düzen (kesik kare döşemesi). Kareler ±15° dönük, aralarını eşkenar üçgenler dolduruyor; her köşede 2 kare ve 3 üçgen buluşuyor.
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

- **Halka çarpanları kaldırıldı (v0.11):** Eskiden merkez ×3, orta halka ×2 değerindeydi. Halkalar zaten sırayla açıldığı için oyuncu dışarı kaçamıyor; çarpan ayrıca bir şey katmıyordu. Artık halkalar sadece karonun nereye konabileceğini belirliyor. Devam halkaları ×½ olarak kaldı.
- **Halkalar sırayla açılıyor.** Bir halka, içindeki bölge %75 dolunca açılıyor. Böylece kötü karoyu uzak bir köşeye atıp merkezi korumak mümkün olmuyor.
- **Bölge puanı (v0.11):** bölgedeki her renk dilimi (karonun bir kenarına düşen üçgen parça) ayrı sayılıyor ve 1 puan veriyor (devam halkalarında ½); altın karodaki ve ×2 hücredeki dilimler 2 kat. Tamamı sarı bir üçgen bölgeye 3 dilim katıyor, tek sarı dilimi olan üçgen 1 dilim, yani ilki 3 kat puan getiriyor. Sonuç yukarı yuvarlanıyor.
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
- **Sesler (v0.11):** Kenney'nin CC0 ses paketlerinden kısa kayıtlar (`public/sounds/`, toplam ~100 KB):
  - Karo yerleşince hafif bir tahta "tık" sesi (5 çeşit, perdesi her seferinde biraz oynuyor).
  - Seçme, döndürme, hayaletin yerine oturması, değiştirme ve hata için kısa arayüz sesleri.
  - Bölge kapanınca çelik davul notalarından yükselen bir dizi. Tek bir nota kaydı her rengin pentatonik dizisine göre perdelendiriliyor; bölge büyüdükçe dizi uzuyor, zincirde her bölge biraz gecikmeyle çalıyor.
  - Görev, halka açılması, hedef/rekor ve sefer kaybı için kısa müzik parçaları (pizzicato ve çelik davul).
  - Bir kayıt yüklenemezse o olay eski WebAudio sentezine düşüyor; oyun hiç sessiz kalmıyor. Ses, iOS'un istediği gibi ilk dokunuşta açılıyor.
- Bir halka açılınca üstte bir bildirim şeridi beliriyor.
- Renk körleri için arazilere desen eklenebiliyor (dalga, ağaç, çizgi, nokta). Varsayılan olarak kapalı, menüden açılıyor.

## Arayüz: karo atölyesi (v0.14)
Arayüzün bütün parçaları oyunun kendi malzemesinden türüyor: karolar, dört arazi rengi ve karo geometrisi.

- **Zemin:** Her şeklin kendi koyu tonu var (`src/palette.ts`): üçgen lacivert, kare mürdüm, altıgen koyu yeşil, baklava koyu kızıl, kilim zeytin. Tahtanın arkası düz; boş hücreler çizilmiyor.
- **Renk rolleri:** Parlak renkler yalnızca karolarda. Yazı ve ana düğme "kâğıt" (#f7f1e6), ilerleme ve yıldız altın (#f5cf74).
- **Yazı tipi:** Gabarito (SIL OFL), `public/fonts/`; tahtadaki yazılar da bununla.
- **Harita (ana ekran):** 15 bölüm, kenarları birbirine oturan tek bir mozaik (`src/mosaic.ts`). Her yıldız bölümün karosundan bir parça boyar. Bölüme dokununca seçilir, ikinci dokunuşta ya da "Oyna" ile başlar. Oyun sürerken menüden açılırsa "Devam et" ile tahtaya dönülür.
- **Hedef çubuğu (`src/goal.ts`):** Üç parça, her birinin sonunda bir yıldız. İlk parça (hedefe kadar) hep en geniş; parçalar puanla orantılı değil, üç yıldız da okunsun diye.
- **Görevler:** Simge, görevin ödülü (ortası boş karo joker, sarı karo altın). Telefonda iki kısa satır; dokununca tam metin çıkar.
- **Bölüm sonu:** Skor sayarak yükselir, çubuk dolar, geçilen her yıldız karonun bir parçasını boyar. "Hareketi azalt" açıksa doğrudan sonuç görünür.
- **Köşeler:** 3 px (çubuk), 9 px (düğme), 16 px (panel).
- **Kısa ekran (tarayıcı çubukları açıkken):** Karolar ve Değiştir tek satıra iner, tahtaya yer kalır.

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
- **Menü (v0.9):** Hem masaüstünde hem telefonda sağ üstte (masaüstünde solda) tek menü düğmesi var. **v0.14:** Üstte Harita, Yeniden başla ve Bölümü bitir düğmeleri (yalnızca oyun sürerken), altta görünüm, anahtarlar ve Nasıl oynanır. Telefonda alttan açılan bir sayfa, masaüstünde ortada bir kart. Klavyede M tuşu açıyor.
- **Tohum:** Adres çubuğundaki `?seed=` değeri aynı karo sırasını veriyor. Günlük meydan okuma da bunu kullanıyor.

## Bölümler (v0.13)
Oyun artık tek bir yapı: **15 bölümlük bir yol.** Günlük meydan okuma, sefer (güçlendirmeli seviyeler) ve serbest şekil seçimi kaldırıldı. Amaç sadelik ve net bir rekabet hissi: her bölümün bir hedefi ve yıldızları var.
- **Şekil sırası (kolaydan zora):** Üçgen → Kare → Altıgen → Baklava → Kilim. Her şekilde 3 bölüm, toplam 15.
  - Üçgen en kolay: 3 kenarlı karolar, hamlelerin çoğu bölge kapatıyor.
  - Altıgen: 6 dilimli karolar, bölgeleri kapatmak daha çok planlama istiyor.
  - Baklava: karo sadece 180° dönüyor.
  - Kilim: iki şekil ve şekle göre boşluk; en karmaşığı.
- **Bir şeklin 3 bölümü:**
  1. Küçük tahta: sadece iç iki halka (altıgende 37 hücre).
  2. Tam tahta.
  3. Tam tahta, 3 kaya ve 2 tane ×2 hücre.
- **Hedef ve yıldızlar:** Tahta dolunca bölüm biter. Hedef puana (★) ulaşılırsa sonraki bölüm açılır. Daha yüksek iki eşik ★★ ve ★★★ veriyor. Skor kutusunun yanında sıradaki eşik yazıyor (Hedef → ★★ için → ★★★ için → Rekor) ve her eşik geçilince bir bildirim çıkıyor.
- **Tekrar oynama:** Açık her bölüm istendiği kadar yeniden oynanabiliyor; her denemede karo sırası farklı. Bölüm başına en iyi skor saklanıyor (`sheqil.levels`). Bölüm haritasının üstünde toplam yıldız (en fazla 45) ve bütün bölümlerin en iyi skorlarının toplamı var.
- **Devam yok:** Bölümlerde tahta dolunca ×½ halka açılmıyor.
- **Hedeflerin belirlenmesi** (`npx tsx scripts/sim-levels.ts`): Her bölüm, rastgele ve açgözlü botla 100'er kez oynatıldı. İkisinden ortancası yüksek olanın skor dağılımı kullanıldı:
  - ★ (hedef) 1. bölümde %30'luk dilimde, her bölümde 3 puan yükseliyor, 15. bölümde %72'lik dilimde.
  - ★★ hedefin 20 puan üstündeki dilimde.
  - ★★★ %97'lik dilimde.
  - Rastgele botun bölümü geçme oranı 1. bölümde %77, 15. bölümde %12. Hamle önizlemesini kullanan bir oyuncunun botlardan iyi oynaması bekleniyor.

| Bölüm | Şekil | Tahta | ★ | ★★ | ★★★ |
|---|---|---|---|---|---|
| 1 | Üçgen | Küçük | 240 | 270 | 400 |
| 2 | Üçgen | Tam | 530 | 570 | 730 |
| 3 | Üçgen | Kayalar, ×2 | 575 | 610 | 735 |
| 4 | Kare | Küçük | 70 | 80 | 140 |
| 5 | Kare | Tam | 220 | 240 | 340 |
| 6 | Kare | Kayalar, ×2 | 220 | 240 | 325 |
| 7 | Altıgen | Küçük | 195 | 220 | 290 |
| 8 | Altıgen | Tam | 420 | 480 | 570 |
| 9 | Altıgen | Kayalar, ×2 | 425 | 475 | 560 |
| 10 | Baklava | Küçük | 215 | 245 | 320 |
| 11 | Baklava | Tam | 640 | 680 | 780 |
| 12 | Baklava | Kayalar, ×2 | 645 | 690 | 740 |
| 13 | Kilim | Küçük | 145 | 175 | 190 |
| 14 | Kilim | Tam | 390 | 420 | 465 |
| 15 | Kilim | Kayalar, ×2 | 415 | 450 | 540 |

- Eşikler ve bölüm tanımları `src/levels.ts` dosyasında.
- Eski kayıtlar (düzen rekorları, günlük, sefer) ilk açılışta siliniyor.

### Tahta özellikleri
Her şeklin 3. bölümünde kullanılıyor.
- **Kayalar:** Üstüne karo konmayan hücreler. Kayaya bakan kenar bölgeyi kapatıyor (tahta sınırının tersine), bu yüzden kayaların yanı küçük bölge kapatmak için iyi bir yer. Kayalar merkez halkada çıkmıyor ve birbirine değmiyor. Ada temasında Tiny Swords kayası, Sade'de çizilmiş bir taş.
- **×2 hücreler:** Kesik altın çerçeveli hücreler. Buraya konan karonun dilimleri bölge puanında 2 kat sayılıyor; karo konunca köşesinde küçük bir "×2" etiketi kalıyor.
- Tahta şekilleri (elmas, çiçek, geniş) kodda duruyor ama bölümlerde kullanılmıyor.

### Kaldırılanlar (v0.13)
Günlük meydan okuma (herkese aynı tahta), sefer (sınırlı karo, seviye hedefi, güçlendirme seçimi) ve açılışta şekil seçimi. Tasarımları v0.11 sürümünde.

## Manzaralar (v0.11)
Ada temasında kapanan bölgeler küçük birer manzaraya dönüşüyor: Orman bölgelerinde ağaçlar, Tarla'da koyunlar, Toprak'ta altın yığınları, Su'da ördek ve kayalar. Bölge büyüdükçe daha çok (en fazla 3) süs çıkıyor; her biri küçük bir zıplamayla beliriyor ve hafifçe hareket ediyor. Karo sürüklenirken soluklaşıyorlar. Görseller yine Tiny Swords paketinden.

# Ortak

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
12. **v0.12:** hamle önizlemesi, yerleştirme ve zincir efektleri, sayan skor, tepsi animasyonu, titreşim; uygun yer önerileri açılıp kapatılabiliyor.
13. **v0.13:** günlük, sefer ve serbest şekil seçimi kaldırıldı; yerine 5 şekil × 3 bölümlük, hedefli ve yıldızlı tek bir yol geldi.
14. **v0.14:** yeni arayüz (karo atölyesi): mozaik harita, hedef çubuğu, boyanan karolu bölüm sonu, şekle göre zemin rengi, Gabarito yazı tipi; Kare + üçgen'in adı Kilim oldu.
15. **v0.15:** hızlı tahta ana oyun oldu; 15 bölümlük oyun `bolumler.html` adresine taşındı.
16. **v0.16:** giriş ekranı, yeni skor alanı, duraklatma, resimli yardım ve tur sonu kartı; müzik %30 kısıldı.
17. **v0.17:** daha zor: 400 puanda beşinci renk katılıyor, tek renkli küçük parçalar kalktı, karışık renkler daha erken geliyor. Rekorlar duruyor.
18. **v0.18:** açık kalan sayfa yeni sürümü kendisi bulup yenileniyor; sürüm numarası giriş ekranında.
19. **v0.19:** tek üçgenlik parçalar tepsiden kalktı, puan barajlarında joker olarak geliyor.
20. **v0.20 (bu sürüm):** beşinci renk kalktı; parçalar rastgele değil, altı sabit şekilden geliyor.

## Ayarlanabilir değerler
- Oyunun değerleri `src/hizli/rules.ts` dosyasının başında. Aşağıdakiler önceki oyunun.
- `src/game.ts` dosyasının başında: `CONTINUE_VALUE`, `UNLOCK_THRESHOLD`, `BIG_AREA`, `DISCARD_COST`, `HELPER_CHANCE`, `MULTI_BONUS`, `STREAK_BONUS`, `STREAK_BONUS_MAX`, `QUEST_FALLBACK_POINTS`.
- Görev hedefleri `src/quests.ts` dosyasında.
- Bölümler, şekil sırası ve yıldız eşikleri `src/levels.ts` dosyasında.
- Düzenlerin halkaları ve hücre boyları `src/grid.ts` dosyasında (`ZONES`).
