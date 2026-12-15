# deneme

## Oyunlar
Her oyun `games/<ad>/` klasöründe ayrı bir proje. Her push'ta GitHub Actions hepsini derleyip tek bir GitHub Pages sitesinde yayınlıyor:

- `https://traderpachira-alt.github.io/deneme/` oyun listesi
- `https://traderpachira-alt.github.io/deneme/sheqil/` Sheqil

### Yeni oyun eklemek
1. `games/<ad>/` klasörünü aç.
2. İçine `package.json` koy. `"build"` script'i çıktıyı `dist/` klasörüne yazmalı ve göreli yol kullanmalı (Vite için `base: './'`).
3. İçine `game.json` koy: `{ "title": "...", "description": "...", "status": "..." }`.
4. Push et. Workflow (`.github/workflows/pages.yml`) yeni oyunu kendiliğinden bulur ve listeye ekler.

Yerelde tüm siteyi derlemek için:
```bash
node scripts/build-site.mjs
```

## Diğer
- `tiny-swords-arastirma/`: Tiny Swords tarzı mancınık sprite üreticisi ve araştırma notları.
