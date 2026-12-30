# Sheqil

Karo eşleştirme bulmacası: 15 bölüm, beş karo şekli (üçgen, kare, altıgen, baklava, kilim), her bölümde bir hedef puan ve üç yıldız. Kurallar ve tasarım için: [TASARIM.md](TASARIM.md).

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # dist/
npm run sim        # botlarla denge simülasyonu
npm run sim -- 60 - square   # 60 oyun, kare düzen (hex | square | tri | rhomb | snub)
npx tsx scripts/sim-levels.ts 100   # her bölümün skor dağılımı ve yıldız eşikleri
```

## Simge
`public/` içindeki simgeler `scripts/icon/` ile üretiliyor:

```bash
cd scripts/icon && python3 make_icon.py . && node render_icons.cjs
```

## Yazı tipi
Gabarito, The Gabarito Project Authors, [SIL Open Font License 1.1](public/fonts/OFL.txt). Oyunla birlikte sunuluyor (`public/fonts/`), dışarıdan yüklenmiyor.

## Ada teması görselleri
"Ada" temasının zemin dokuları, süsleri (çalılar, kayalar, sudaki kayalar, ördek, ağaçlar, koyun, altın) ve bulutları Pixel Frog'un [Tiny Swords](https://pixelfrog-assets.itch.io/tiny-swords) ücretsiz paketinden alındı. Teşekkürler!
Oyunda paketin yalnızca kullanılan parçaları var (`public/themes/ada/`): dört küçük zemin dokusu ve süslerin tek bir atlası. Bunları yeniden üretmek için:

```bash
python3 scripts/textures/make_textures.py "<Tiny Swords (Free Pack)/Terrain/Tileset>" public/themes/ada
python3 scripts/textures/make_decor.py "<Tiny Swords (Free Pack)/Terrain/Decorations>" public/themes/ada/decor.png src/decor-atlas.ts
```

## Sesler
Sesler [Kenney](https://kenney.nl)'nin CC0 (kamu malı) paketlerinden: Interface Sounds, Impact Sounds ve Music Jingles. Teşekkürler!
Oyunda sadece kullanılan 15 kısa kayıt var (`public/sounds/`, MP3). Paketleri GitHub'daki Godot kopyalarından indirip yeniden üretmek için:

```bash
git clone --depth 1 https://github.com/Calinou/kenney-interface-sounds  /tmp/snd/ifs
git clone --depth 1 https://github.com/Boyquotes/kenney-impact-sounds-for-godot  /tmp/snd/imp
git clone --depth 1 https://github.com/Boyquotes/kenney-music-jingles-for-godot  /tmp/snd/jing
scripts/sounds/make_sounds.sh /tmp/snd
```

Hızlı tahtanın (`hizli.html`) sesleri [Versilian Community Sample Library](https://github.com/sgossner/VCSL)'den, CC0. Teşekkürler! 21 kısa kayıt `public/sounds/hizli/` altında; yeniden üretmek için `scripts/sounds/make_hizli.sh`.
