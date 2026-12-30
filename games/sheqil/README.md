# Sheqil

Üçgen parçaları altıgen tahtaya yerleştir; aynı renkten dört ya da daha çok üçgen birleşince patlar ve yer açılır. Hiçbir parça sığmayınca tur biter, tek rekor var. Kurallar ve tasarım için: [TASARIM.md](TASARIM.md).

| Sayfa | Adres | Kod |
|---|---|---|
| Oyun | `index.html` | `src/hizli/` |
| Önceki oyun, 15 bölüm (geliştirilmiyor) | `bolumler.html` | `src/main.ts` ve `src/` altındaki diğer dosyalar |

İki sayfa ortak dosyalar kullanıyor (`src/grid.ts`, `src/tiles.ts`, `src/palette.ts`, `src/style.css`); bunları değiştirince ikisini de dene.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # dist/
npx tsx scripts/sim-hizli.ts 30 usual   # oyunun denge simülasyonu (quick | usual | careful)

# önceki oyun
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

## Ada teması görselleri (önceki oyun)
"Ada" temasının zemin dokuları, süsleri (çalılar, kayalar, sudaki kayalar, ördek, ağaçlar, koyun, altın) ve bulutları Pixel Frog'un [Tiny Swords](https://pixelfrog-assets.itch.io/tiny-swords) ücretsiz paketinden alındı. Teşekkürler!
Oyunda paketin yalnızca kullanılan parçaları var (`public/themes/ada/`): dört küçük zemin dokusu ve süslerin tek bir atlası. Bunları yeniden üretmek için:

```bash
python3 scripts/textures/make_textures.py "<Tiny Swords (Free Pack)/Terrain/Tileset>" public/themes/ada
python3 scripts/textures/make_decor.py "<Tiny Swords (Free Pack)/Terrain/Decorations>" public/themes/ada/decor.png src/decor-atlas.ts
```

## Sesler
Oyunun sesleri [Versilian Community Sample Library](https://github.com/sgossner/VCSL)'den, CC0. Teşekkürler! 21 kısa kayıt `public/sounds/hizli/` altında; yeniden üretmek için `scripts/sounds/make_hizli.sh`.

Önceki oyunun sesleri [Kenney](https://kenney.nl)'nin CC0 (kamu malı) paketlerinden: Interface Sounds, Impact Sounds ve Music Jingles. Teşekkürler!
Yalnızca kullanılan 15 kısa kayıt var (`public/sounds/`, MP3). Paketleri GitHub'daki Godot kopyalarından indirip yeniden üretmek için:

```bash
git clone --depth 1 https://github.com/Calinou/kenney-interface-sounds  /tmp/snd/ifs
git clone --depth 1 https://github.com/Boyquotes/kenney-impact-sounds-for-godot  /tmp/snd/imp
git clone --depth 1 https://github.com/Boyquotes/kenney-music-jingles-for-godot  /tmp/snd/jing
scripts/sounds/make_sounds.sh /tmp/snd
```
