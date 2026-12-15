const { chromium } = require('playwright');
const fs = require('fs');
const dir = './';
const pub = '../../public/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  const shot = async (svgFile, size, out) => {
    const svg = fs.readFileSync(dir + svgFile, 'utf8');
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
    await p.screenshot({ path: pub + out, omitBackground: true });
  };
  await shot('icon-apple.svg', 180, 'apple-touch-icon.png');
  await shot('icon-full.svg', 512, 'icon-maskable-512.png');
  await shot('icon-any.svg', 192, 'icon-192.png');
  await shot('icon-any.svg', 512, 'icon-512.png');
  await b.close();
})();
