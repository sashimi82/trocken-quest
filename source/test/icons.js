// Erzeugt die App-Symbole (Held mittig) aus der Figur im Spiel: node test/icons.js <zielordner>
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const out = process.argv[2];
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file://' + path.resolve(__dirname, '../dist/demo.html'));
  await p.waitForTimeout(500);
  for (const size of [180, 192, 512]) {
    const data = await p.evaluate((size) => {
      const W = window.World;
      const tmp = document.createElement('canvas'); tmp.width = tmp.height = 1024;
      const t = tmp.getContext('2d'); t.imageSmoothingEnabled = false;
      W.drawHero(t, 512, 900, 700, 0, TQ.st.settings.heroColor, {});
      const d = t.getImageData(0, 0, 1024, 1024).data;
      let x0 = 1024, y0 = 1024, x1 = 0, y1 = 0;
      for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) if (d[(y * 1024 + x) * 4 + 3] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      const c = document.createElement('canvas'); c.width = c.height = size;
      const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
      g.fillStyle = '#161925'; g.fillRect(0, 0, size, size);
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      const s = (size * 0.74) / bh;                 // Figur füllt 74 % der Höhe, genau in der Mitte
      const w = bw * s, h = bh * s;
      g.drawImage(tmp, x0, y0, bw, bh, Math.round((size - w) / 2), Math.round((size - h) / 2), Math.round(w), Math.round(h));
      return c.toDataURL('image/png');
    }, size);
    fs.writeFileSync(path.join(out, 'icon-' + size + '.png'), Buffer.from(data.split(',')[1], 'base64'));
  }
  await b.close();
})();
