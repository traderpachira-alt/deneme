# Sheqil

Karo eşleştirme bulmacası: altıgen, kare, üçgen ve baklava tahta düzenleri. Kurallar ve tasarım için: [TASARIM.md](TASARIM.md).

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # dist/
npm run sim        # botlarla denge simülasyonu
npm run sim -- 60 - square   # 60 oyun, kare düzen (hex | square | tri | rhomb)
```

## Simge
`public/` içindeki simgeler `scripts/icon/` ile üretiliyor:

```bash
cd scripts/icon && python3 make_icon.py . && node render_icons.cjs
```

## Ada teması görselleri
"Ada" temasının zemin dokuları, süsleri (çalılar, kayalar, sudaki kayalar, ördek) ve bulutları Pixel Frog'un [Tiny Swords](https://pixelfrog-assets.itch.io/tiny-swords) ücretsiz paketinden alındı. Teşekkürler!
Oyunda paketin yalnızca kullanılan parçaları var (`public/themes/ada/`): dört küçük zemin dokusu ve süslerin tek bir atlası. Bunları yeniden üretmek için:

```bash
python3 scripts/textures/make_textures.py "<Tiny Swords (Free Pack)/Terrain/Tileset>" public/themes/ada
python3 scripts/textures/make_decor.py "<Tiny Swords (Free Pack)/Terrain/Decorations>" public/themes/ada/decor.png src/decor-atlas.ts
```
