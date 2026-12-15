# Mancınık (Tiny Swords tarzında)

Tiny Swords (Pixel Frog) birimlerinin yanında kullanılmak üzere çizilmiş, özgün bir mancınık sprite seti.
Tiny Swords dosyası içermez; tamamen `make_catapult.py` ile üretilir.

- Kare boyutu: 192×192 (Tiny Swords birimleriyle aynı)
- Takımlar: Blue, Red, Yellow, Purple, Black (`sprites/<Renk> Catapult/`)
- `Catapult_Idle.png` 4 kare · `Catapult_Move.png` 4 kare · `Catapult_Fire.png` 11 kare (5. karede taş çıkar)
- `sprites/Rock.png`: dönen taş mermisi, 4 kare × 32×32
- `mancinik_atis.gif`, `mancinik_hareket.gif`: önizleme animasyonları
- Sağa bakar; sola bakması için yatay çevir.

Yeniden üretmek için:

```bash
python3 make_catapult.py sprites
```

Gerekenler: Python 3 ve Pillow.
