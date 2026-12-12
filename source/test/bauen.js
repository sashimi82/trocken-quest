// Freies Bauen, Wochen-Bauprojekte, Seekarte und neue Inseln (Dez. 2026)
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
(async () => {
  const out = process.argv[2] || '/tmp/shotsBau';
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, timezoneId: 'Europe/Zurich', locale: 'de-CH' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g|ERR_/.test(m.text())) errors.push('console: ' + m.text()); });
  await page.goto('file://' + path.resolve(__dirname, '../dist/demo.html'));
  await page.waitForTimeout(700);
  const ev = (fn, a) => page.evaluate(fn, a);
  const shot = async (n, full) => { await page.waitForTimeout(350); await page.screenshot({ path: path.join(out, n + '.png'), fullPage: !!full }); };
  const fail = async (m) => { console.log('FEHLER ' + m); console.log(errors.join('\n')); await shot('zz'); await browser.close(); process.exit(1); };
  const dismiss = async () => { for (let i = 0; i < 10; i++) { const c = await page.$('[data-act="cel-next"]'); if (!c) break; console.log('  Feier: ' + await page.textContent('#cel-t')); await c.click(); await page.waitForTimeout(80); } };
  const click = async (sel) => { await dismiss(); try { await page.click(sel, { timeout: 4000 }); } catch (e) { await fail('Klick ' + sel); } await page.waitForTimeout(150); };
  const shotGame = async (n) => { await page.waitForTimeout(400); await page.locator('#game').screenshot({ path: path.join(out, n + '-game.png') }); };
  const tapTile = async (x, y, h) => { const p = await ev(([x, y]) => window.Game.screenOf(x, y), [x, y]); await ev(([lx, ly]) => window.Game.tapAt(lx, ly), [p.x, p.y + (h || 0)]); await page.waitForTimeout(120); };

  await click('.sheet [data-act="sheet-close"]');
  await ev(() => TQ.actions['demo-seed']({ k: 'weit' }));
  await page.waitForTimeout(300);
  await ev(() => TQ.savePrefs({ islandTime: { day: TQ.st.today, sec: 0 } }));
  await ev(() => { TQ.ui.islandSec = 0; TQ.setDemoTime ? TQ.setDemoTime('tag') : null; });
  await click('.nav [data-v="insel"]');
  await page.waitForTimeout(500);
  await ev(() => window.Game.setPhase('tag'));
  const b0 = await ev(() => ({ on: TQ.st.bau.on, n: TQ.st.bau.n, now: TQ.st.bau.projectNow && TQ.st.bau.projectNow.id, holz: TQ.st.holz, stein: TQ.st.stein, kristall: TQ.st.kristall, avail: TQ.st.bau.projects.filter((p) => p.available).map((p) => p.id) }));
  console.log('Start', JSON.stringify(b0));
  if (!b0.on || b0.now !== 'anlegestelle') await fail('Bauen nicht aktiv');
  // genug Material für den Test
  await ev(() => { const d = TQ.st.today; const evs = []; for (let i = 0; i < 6; i++) evs.push({ id: 'r' + i, ts: new Date().toISOString(), day: d, by: 'kind', type: 'collect', res: i % 2 ? 'stein' : 'holz', n: 999 }); TQ.addEventsRaw(evs); TQ.render(); });
  await shot('01-insel-projekt', true);

  await click('[data-act="build-on"]');
  await page.waitForTimeout(400);
  await shot('02-baumodus'); await shotGame('02');
  // freien Block setzen (9,8) zweimal → Turm aus 2 Brettern
  const n0 = await ev(() => TQ.st.bau.placed.length);
  await tapTile(9, 8); await tapTile(9, 8);
  await click('[data-act="build-block"][data-id="stone"]');
  await tapTile(10, 8);
  const n1 = await ev(() => TQ.st.bau.placed.length);
  console.log('Blöcke', n0, '->', n1);
  if (n1 - n0 < 2) await fail('Setzen klappt nicht');
  // reservierter Platz
  await tapTile(5, 7);
  if ((await ev(() => TQ.st.bau.placed.length)) !== n1) await fail('reservierter Platz bebaut');
  // Abbauen
  await click('[data-act="build-mode"][data-m="del"]');
  await tapTile(10, 8);
  const n2 = await ev(() => TQ.st.bau.placed.length);
  console.log('nach Abbauen', n2);
  if (n2 !== n1 - 1) await fail('Abbauen');
  await click('[data-act="build-mode"][data-m="set"]');
  await shot('03-baumodus-bloecke', true);
  // Projekt automatisch fertig bauen
  await click('[data-act="build-auto"]');
  await page.waitForTimeout(300);
  await dismiss();
  const d1 = await ev(() => ({ done: !!TQ.st.bau.projects[0].done, airship: TQ.st.bau.airship, now: TQ.st.bau.projectNow && TQ.st.bau.projectNow.id }));
  console.log('Anlegestelle', JSON.stringify(d1));
  if (!d1.done) await fail('Anlegestelle nicht fertig');
  await click('[data-act="build-auto"]');   // Leuchtturm
  await dismiss();
  await click('[data-act="build-off"]');
  await ev(() => { window.Game.toggleZoom(); TQ.render(); });
  await page.waitForTimeout(400);
  await ev(() => window.scrollTo(0, 0));
  await shotGame('04');
  await ev(() => { window.Game.toggleZoom(); TQ.render(); });

  // Seekarte und neue Insel
  await click('[data-act="panel"][data-kind="vorrat"]');
  await click('[data-act="panel"][data-kind="karte"]');
  await shot('05-seekarte');
  await click('[data-act="discover"][data-id="pilz"]');
  await page.waitForTimeout(500);
  await dismiss();
  const sc = await ev(() => window.Game.scene());
  if (sc !== 'pilz') await fail('Nicht auf der Pilzinsel: ' + sc);
  await page.waitForTimeout(600);
  await shotGame('06');
  const k0 = await ev(() => TQ.st.kristall);
  await tapTile(4, 6, -10);
  await page.waitForTimeout(2500);
  await dismiss();
  const k1 = await ev(() => ({ k: TQ.st.kristall, gift: TQ.st.bau.islands[0].gift }));
  console.log('Geschenk', k0, JSON.stringify(k1));
  if (!k1.gift) await fail('Geschenk nicht geöffnet');
  await click('[data-act="cave-leave"]');
  await page.waitForTimeout(400);
  if ((await ev(() => window.Game.scene())) !== 'insel') await fail('zurück');
  // Erweitern und Pilzblöcke
  await click('[data-act="build-on"]');
  await click('[data-act="expand"]');
  const n = await ev(() => TQ.st.bau.yMin);
  if (n !== -2) await fail('Erweitern: ' + n);
  await click('[data-act="build-block"][data-id="mushRed"]');
  await tapTile(3, -1); await tapTile(4, -2);
  await shot('07-erweitert', true); await ev(() => { window.Game.toggleZoom(); }); await shotGame('07'); await ev(() => { window.Game.toggleZoom(); });
  // Andere Inseln ansehen (Vorschau): Sand und Vulkan
  await ev(() => { const d = TQ.st.today; TQ.addEventsRaw([{ id: 'w1', ts: new Date().toISOString(), day: d, type: 'discover', island: 'sand' }]); });
  await click('[data-act="build-off"]');
  // Abend: Leuchtsteine
  await ev(() => { window.Game.setPhase('abend'); TQ.render(); });
  await page.waitForTimeout(400);
  await ev(() => { window.Game.toggleZoom(); TQ.render(); });
  await shotGame('08');
  for (const id of ['sand', 'vulkan']) {
    await ev((id) => { TQ.st.bau.islands.forEach((i) => { i.discovered = i.discovered || { day: TQ.st.today }; }); window.Game.setPhase('tag'); window.Game.travel(id); }, id);
    await page.waitForTimeout(700);
    await shotGame('09-' + id);
    await ev(() => window.Game.leave());
  }
  const ov = await ev(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  console.log('horizontal overflow:', ov);
  console.log(errors.length ? errors.join('\n') : 'Keine Fehler');
  await browser.close();
  if (errors.length) process.exit(1);
})();
