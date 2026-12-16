# Sheqil

Karo eşleştirme bulmacası: altıgen, kare, üçgen, baklava ve kare + üçgen tahta düzenleri; serbest oyun, günlük meydan okuma ve sefer (seviyeli) modu. Kurallar ve tasarım için: [TASARIM.md](TASARIM.md).

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # dist/
npm run sim        # botlarla denge simülasyonu
npm run sim -- 60 - square   # 60 oyun, kare düzen (hex | square | tri | rhomb | snub)
npx tsx scripts/sim-run.ts 40 8   # sefer: 40 sefer, 8 seviye, seviye geçme oranları
```

## Simge
`public/` içindeki simgeler `scripts/icon/` ile üretiliyor:

```bash
cd scripts/icon && python3 make_icon.py . && node render_icons.cjs
```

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
