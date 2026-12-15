// Builds every game under games/<name>/ and assembles one static site in _site/:
//   _site/index.html      landing page listing the games (from each games/<name>/game.json)
//   _site/<name>/         that game's build output (dist/)
// A game folder needs: package.json with a "build" script that writes dist/, and game.json.
// Usage: node scripts/build-site.mjs            (all games)
//        node scripts/build-site.mjs sheqil     (only the named games)
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const gamesDir = join(root, 'games');
const out = join(root, '_site');
const only = process.argv.slice(2);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const games = [];
for (const name of readdirSync(gamesDir).sort()) {
  const dir = join(gamesDir, name);
  if (!existsSync(join(dir, 'package.json')) || !existsSync(join(dir, 'game.json'))) continue;
  if (only.length && !only.includes(name)) continue;
  const meta = JSON.parse(readFileSync(join(dir, 'game.json'), 'utf8'));
  console.log(`\n=== ${name} ===`);
  const run = (cmd) => execSync(cmd, { cwd: dir, stdio: 'inherit' });
  run(existsSync(join(dir, 'package-lock.json')) ? 'npm ci' : 'npm install');
  run('npm run build');
  cpSync(join(dir, 'dist'), join(out, name), { recursive: true });
  games.push({ name, ...meta });
}

const esc = (s = '') => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const cards = games
  .map(
    (g) => `      <a class="card" href="./${esc(g.name)}/">
        <h2>${esc(g.title)}</h2>
        <p>${esc(g.description)}</p>
        <span>${esc(g.status ?? '')}</span>
      </a>`,
  )
  .join('\n');

writeFileSync(
  join(out, 'index.html'),
  `<!doctype html>
<html lang="tr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Oyunlar</title>
    <style>
      body { margin: 0; min-height: 100vh; font-family: system-ui, sans-serif; background: #0d1e2e; color: #e9f0f6; }
      main { max-width: 760px; margin: 0 auto; padding: 40px 20px; }
      h1 { color: #f6c453; margin: 0 0 24px; }
      .grid { display: grid; gap: 16px; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); }
      .card { display: block; text-decoration: none; color: inherit; background: #13283b; border: 3px solid #0a1724;
              border-radius: 16px; padding: 18px; box-shadow: 0 5px 0 #0a1724; transition: transform .12s, border-color .12s; }
      .card:hover { transform: translateY(-3px); border-color: #f6c453; }
      .card h2 { margin: 0 0 6px; color: #f6c453; }
      .card p { margin: 0 0 10px; line-height: 1.4; }
      .card span { font-size: 12px; color: #8fa6bb; text-transform: uppercase; letter-spacing: 1px; }
    </style>
  </head>
  <body>
    <main>
      <h1>Oyunlar</h1>
      <div class="grid">
${cards}
      </div>
    </main>
  </body>
</html>
`,
);
console.log(`\nSite ready in _site/ with ${games.length} game(s): ${games.map((g) => g.name).join(', ')}`);
