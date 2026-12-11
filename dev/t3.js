/* Test 1.2.0: Admin/Nicht-Admin, Boost beenden, Temperaturen im Wochenplan. Aufruf: Server auf repo\ starten, dann `node t3.js` */
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch(); const errs = [];
  const open = async (user) => {
    const p = await (await b.newContext({ viewport: { width: 400, height: 900 } })).newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    await p.clock.install({ time: new Date('2026-12-02T18:15:00') });
    await p.goto('http://127.0.0.1:8765/dev/vorschau.html');
    if (user) await p.evaluate((u) => { window.mockHass.user = u; }, user);
    await p.clock.runFor(1200);
    return p;
  };
  const plan = async (p, id) => { await p.locator(`${id} [data-a=tab][data-v=plan]`).click(); await p.clock.runFor(600); };
  const editorOpen = (p) => p.locator('[data-homematic-heating-card] .bigbar').count();

  /* 1. Admin und fehlende Benutzerangabe: Bearbeiten möglich */
  for (const user of [{ is_admin: true }, null]) {
    const p = await open(user); await plan(p, '#cs');
    assert.ok(/Tag antippen/.test(await p.locator('#cs .tl .hintline').innerText()), 'Admin: Bearbeiten-Hinweis');
    assert.strictEqual(await p.locator('#cs [data-a=rcopen]').count(), 1, 'Admin: Raum kopieren sichtbar');
    await p.locator('#cs [data-a=day][data-v=WEDNESDAY]').click(); await p.clock.runFor(300);
    assert.strictEqual(await editorOpen(p), 1, 'Admin: Tageseditor öffnet');
    await p.context().close();
  }

  /* 2. Nicht-Admin: nur ansehen, Temperatur regeln geht weiter */
  const n = await open({ is_admin: false }); await plan(n, '#cs');
  assert.ok(/Nur ansehen/.test(await n.locator('#cs .tl .hintline').innerText()), 'Nicht-Admin: Hinweis');
  assert.strictEqual(await n.locator('#cs [data-a=rcopen]').count(), 0, 'Nicht-Admin: kein Raum kopieren');
  await n.locator('#cs [data-a=day][data-v=WEDNESDAY]').click(); await n.clock.runFor(300);
  assert.strictEqual(await editorOpen(n), 0, 'Nicht-Admin: kein Tageseditor');
  assert.ok(/Admin-Konto/.test(await n.locator('#cs .msg').innerText()), 'Nicht-Admin: Meldung');
  await n.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/noadmin.png` : undefined, fullPage: true });
  await n.locator('#cs [data-a=tab][data-v=ctl]').click(); await n.locator('#cs [data-a=tplus1]').click(); await n.clock.runFor(4000);
  assert.ok(await n.evaluate(() => mockHass.calls.some((c) => c.s === 'set_temperature')), 'Nicht-Admin: Temperatur wird gesendet');
  await n.context().close();

  /* 3. Boost nochmal antippen beendet Boost, sonst nach 4 s zurück auf Auto */
  const o = await open({ is_admin: true });
  await o.evaluate(() => { mockHass.states['climate.wohnzimmer'].attributes.preset_mode = 'boost'; mockHass.states['climate.wohnzimmer'].last_updated = 'boost'; });
  await o.clock.runFor(1200);
  await o.locator('#cs [data-a=mode][data-v=boost]').click(); await o.clock.runFor(300);
  let calls = await o.evaluate(() => mockHass.calls.map((c) => [c.s, c.data.preset_mode || c.data.hvac_mode]));
  assert.deepStrictEqual(calls.pop(), ['set_preset_mode', 'none'], 'Boost: Preset none');
  await o.clock.runFor(4500);
  calls = await o.evaluate(() => mockHass.calls.map((c) => [c.s, c.data.preset_mode || c.data.hvac_mode]));
  assert.deepStrictEqual(calls.pop(), ['set_hvac_mode', 'auto'], 'Boost: Rückfall auf Auto');
  await o.context().close();

  /* 4. Wochenplan: Temperaturen sichtbar (in beiden Stilen) */
  const w = await open({ is_admin: true });
  for (const [btn, id, name] of [['#b1', '#cs', 'plan-std'], ['#b2', '#cj', 'plan-hud']]) {
    await w.click(btn); await w.locator(`${id} [data-a=room][data-v="2"]`).click(); await plan(w, id);
    const r = await w.locator(id).evaluate((el) => {
      const q = (s) => [...el.shadowRoot.querySelectorAll(s)];
      const vis = (e) => getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden';
      return { fills: q('.barw .fill').length, labelled: q('.barw').reduce((s, bw) => s + [...bw.querySelectorAll('.fl,.pin')].filter(vis).length, 0), gaps: q('.barw .gap').filter(vis).length };
    });
    console.log(name, JSON.stringify(r));
    assert.strictEqual(r.labelled, r.fills, 'jeder Balken hat genau eine sichtbare Temperatur');
    assert.ok(r.gaps > 0, 'Grundtemperatur sichtbar');
    if (process.env.SHOTS) await w.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
  }

  assert.deepStrictEqual(errs, [], 'keine Seitenfehler');
  console.log('Alle 1.2.0-Tests bestanden');
  await b.close();
})().catch((e) => { console.error('FEHLER:', e.message); process.exit(1); });
