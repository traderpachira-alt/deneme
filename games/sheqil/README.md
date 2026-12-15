# Sheqil

Karo eşleştirme bulmacası: altıgen, kare, üçgen, baklava, beşgen ve uçurtma tahta düzenleri. Kurallar ve tasarım için: [TASARIM.md](TASARIM.md).

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # dist/
npm run sim        # botlarla denge simülasyonu
npm run sim -- 60 - square   # 60 oyun, kare düzen (hex | square | tri | rhomb | cairo | kite)
```

## Simge
`public/` içindeki simgeler `scripts/icon/` ile üretiliyor:

```bash
cd scripts/icon && python3 make_icon.py . && node render_icons.cjs
```
