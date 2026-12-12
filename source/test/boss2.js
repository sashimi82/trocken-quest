// Boss-Paket (Dez. 2026): anpassender Boss, Heilung, Blitz-Wichtel, Alarm-Held, Takt-Kreis, Eltern-Einstellungen
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
(async () => {
  const out = process.argv[2] || '/tmp/shotsBoss';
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
  const shot = async (n, full) => { await page.waitForTimeout(300); await page.screenshot({ path: path.join(out, n + '.png'), fullPage: !!full }); };
  const fail = async (m) => { console.log('FEHLER ' + m); console.log(errors.join('\n')); await shot('zz'); process.exit(1); };
  const dismiss = async () => { for (let i = 0; i < 10; i++) { const c = await page.$('[data-act="cel-next"]'); if (!c) break; console.log('  Feier: ' + await page.textContent('#cel-t')); await c.click(); await page.waitForTimeout(80); } };
  const click = async (sel) => { await dismiss(); try { await page.click(sel, { timeout: 4000 }); } catch (e) { await fail('Klick ' + sel); } await page.waitForTimeout(150); };

  await click('.sheet [data-act="sheet-close"]');
  await ev(() => TQ.actions['demo-seed']({ k: 'mitte' }));
  // Neue Regeln ab 3 Wochen vor heute, damit die Demo sie zeigt
  await ev(() => { const d = TQ.data; d.settings = Object.assign({}, d.settings, { bossV2From: Engine.addDays(Engine.weekStart(TQ.st.today), -21) }); TQ.recompute(); TQ.render(); });
  const b = await ev(() => { const b = TQ.st.boss; return { hp: b.hp, prevHp: b.prevHp, avg: b.avg, heal: b.heal, hpEff: b.hpEff, left: b.left, charge: b.charge, def: b.defeated, mini: b.mini }; });
  console.log('Boss', JSON.stringify(b));
  if (!b.hp || b.hpEff < b.hp) await fail('hpEff');

  // Heute: Alarm-Karte
  await click('.nav [data-v="heute"]');
  if (!await page.$('#a-h')) await fail('Alarm-Karte fehlt');
  if (await page.$('.quest .q-name >> text=Alarm-Held')) await fail('Alarm-Held in normaler Liste');
  await shot('01-heute-alarm');
  await click('[data-act="sheet"][data-kind="alarm"]');
  if (!await page.$eval('[data-act="alarm-done"]', (x) => x.disabled)) await fail('Fertig ohne aufgewacht');
  await click('[data-act="alarm-tick"][data-k="wach"]');
  await click('[data-act="alarm-tick"][data-k="wc"]');
  await shot('02-alarm-sheet');
  const xp0 = await ev(() => TQ.st.xp);
  await click('[data-act="alarm-done"]');
  const xp1 = await ev(() => TQ.st.xp);
  console.log('Alarm-Held XP', xp0, '->', xp1);
  if (xp1 - xp0 < 15) await fail('Alarm-Bonus');
  await dismiss();
  await shot('03-heute-alarm-fertig');

  // Boss: anpassen, Heilung, dann besiegen und Wichtel
  await click('.nav [data-v="boss"]');
  await shot('04-boss', true);
  // Genug Schlagkraft geben
  await ev(() => { for (let i = 0; i < 40; i++) TQ.addEvent({ type: 'quest', questId: 'trinken' }, { quiet: true }); TQ.render(); });
  for (let i = 0; i < 60; i++) {
    const s = await ev(() => ({ def: !!TQ.st.boss.defeated, c: TQ.st.boss.charge }));
    if (s.def) break;
    await ev(() => TQ.actions['boss-hit']({}));
    await page.waitForTimeout(30);
  }
  await dismiss(); await page.waitForTimeout(500); await dismiss();
  const m = await ev(() => TQ.st.boss.mini);
  console.log('Wichtel', JSON.stringify(m));
  if (!m) await fail('Kein Wichtel nach Sieg');
  await shot('05-wichtel', true);
  const holz0 = await ev(() => TQ.st.holz);
  for (let i = 0; i < 10; i++) { const mm = await ev(() => TQ.st.boss.mini); if (!mm || !mm.charge || mm.count >= 1) break; await click('.boss-tap'); await page.waitForTimeout(80); }
  await dismiss(); await page.waitForTimeout(500);
  const m2 = await ev(() => ({ mini: TQ.st.boss.mini, holz: TQ.st.holz }));
  console.log('Nach Wichtel', JSON.stringify(m2), 'Holz vorher', holz0);
  if (m2.mini.count < 1 || m2.holz < holz0 + 3) await fail('Wichtel-Beute');
  await shot('06-wichtel-2', true);

  // Training: Takt-Kreis (C1) und Schritt-Anleitung (A1)
  await ev(() => { TQ.savePrefs({ trainingIntro: true }); TQ.TQTraining = window.TQTraining; window.TQTraining.startSingle('C1'); });
  await page.waitForTimeout(300);
  await click('[data-act="pl-timer"]');
  await page.waitForTimeout(5500);
  const pc = await ev(() => ({ pc: TQ.ui.player.pc, l: document.getElementById('pace-l').textContent }));
  console.log('Takt', JSON.stringify(pc));
  if (!pc.pc || pc.pc.ph < 1) await fail('Takt läuft nicht');
  await ev(() => document.getElementById('pace-dot').scrollIntoView({ block: 'center' }));
  await shot('07-takt');
  await ev(() => TQ.actions['pl-close']());
  await ev(() => window.TQTraining.startSingle('A2'));
  await page.waitForTimeout(300);
  await click('[data-act="st-next"]');
  const step = await ev(() => TQ.ui.player.step);
  if (step !== 1) await fail('Schritt-Anleitung');
  await ev(() => document.querySelector('.stepguide').scrollIntoView({ block: 'center' }));
  await shot('08-schritte');
  await ev(() => TQ.actions['pl-close']());

  // Eltern-Einstellungen
  await ev(() => { TQ.ui.eltTab = 'einstellungen'; TQ.go('eltern'); });
  await page.waitForTimeout(300);
  const has = await ev(() => document.body.textContent.includes('Blitz-Wichtel') && document.body.textContent.includes('Passt sich an'));
  if (!has) {
    // In der Demo eventuell Tab «Einstellungen» öffnen
    const t = await page.$('[data-act="p-tab"][data-t="settings"], [data-t="einst"]');
    if (t) await t.click();
  }
  const sec = await page.$('text=Passt sich an');
  if (sec) { await sec.scrollIntoViewIfNeeded(); await shot('09-eltern-boss'); } else console.log('Hinweis: Eltern-Einstellungen nicht gefunden (Navigation)');
  const ov = await ev(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  console.log('horizontal overflow:', ov);
  console.log(errors.length ? errors.join('\n') : 'Keine Fehler');
  await browser.close();
  if (errors.length) process.exit(1);
})();
