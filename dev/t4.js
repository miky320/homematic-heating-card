/* Test 1.2.1: Escaping, unvollständige Profile, Temperatur während des Sendens. Aufruf: Server auf repo\ starten, dann `node t4.js` */
const { chromium } = require('playwright');
const assert = require('assert');
const EVIL = '<img src=x onerror="window.__x=1">';
(async () => {
  const b = await chromium.launch(); const errs = [];
  const open = async () => {
    const p = await (await b.newContext({ viewport: { width: 400, height: 900 } })).newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    await p.clock.install({ time: new Date('2026-12-02T18:15:00') });
    await p.goto('http://127.0.0.1:8765/dev/vorschau.html');
    await p.clock.runFor(1200);
    return p;
  };
  const bump = (p) => p.evaluate(() => { Object.values(mockHass.states).forEach((s) => { s.last_updated = String(Math.random()); }); });
  const inShadow = (p, sel) => p.evaluate((s) => [document.getElementById('cs'), ...document.querySelectorAll('[data-homematic-heating-card]')].reduce((n, h) => n + (h.shadowRoot ? h.shadowRoot.querySelectorAll(s).length : 0), 0), sel);

  /* 1. Escaping: Hinweis-Symbol, Luftfeuchte, Solltemperatur, Profilnamen */
  const x = await open();
  await x.evaluate((evil) => {
    const c = JSON.parse(JSON.stringify(CFG)); c.rooms.forEach((r) => (r.hints || []).forEach((h) => { h.icon = evil; }));
    document.getElementById('cs').setConfig(c);
    const a = mockHass.states['climate.bad'].attributes; a.current_humidity = evil; a.temperature = evil;
    a.available_profiles = ['P1', evil]; a.current_schedule_profile = evil;
  }, EVIL);
  await bump(x); await x.clock.runFor(1200);
  await x.locator('#cs [data-a=room][data-v="2"]').click(); await x.clock.runFor(300);
  await x.locator('#cs [data-a=tab][data-v=plan]').click(); await x.clock.runFor(300);
  await x.locator('#cs [data-a=tab][data-v=ctl]').click(); await x.clock.runFor(300);
  assert.strictEqual(await inShadow(x, 'img'), 0, 'kein eingeschleustes img-Element');
  assert.strictEqual(await x.evaluate(() => window.__x), undefined, 'Schadcode wurde nicht ausgeführt');
  assert.ok((await x.locator('#cs .banner').innerText()).includes('<img'), 'Symbol erscheint als Text');
  await x.context().close();

  /* 2. Leeres oder unvollständiges Profil: nicht anzeigen, nicht bearbeiten, nicht senden */
  const p = await open();
  const wz = '#cs';
  await p.locator(`${wz} [data-a=tab][data-v=plan]`).click(); await p.clock.runFor(300);
  assert.strictEqual(await p.locator(`${wz} .tl-row`).count(), 7, 'aktives Profil vollständig: 7 Tage');
  for (const [name, response] of [['leer', {}], ['null', null], ['nur Montag', { MONDAY: { base_temperature: 18, periods: [] } }], ['ohne Grundtemperatur', Object.fromEntries(['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'].map((k) => [k, { periods: [] }]))]]) {
    await p.evaluate((r) => { mockHass.callWS = async () => ({ response: r }); }, response); await p.clock.runFor(600);
    await p.locator(`${wz} select[data-c=profile]`).selectOption('P2'); await p.clock.runFor(600);
    assert.strictEqual(await p.locator(`${wz} .tl-row`).count(), 0, `${name}: keine Tage angezeigt`);
    assert.ok(/nicht gelesen|unvollständig/.test(await p.locator(`${wz} .msg`).innerText()), `${name}: Fehlermeldung`);
    assert.strictEqual(await p.locator(`${wz} [data-a=ask]`).count(), 0, `${name}: kein Senden`);
    await p.locator(`${wz} select[data-c=profile]`).selectOption('P1'); await p.clock.runFor(300);
  }
  assert.ok(!(await p.evaluate(() => mockHass.calls.some((c) => c.s === 'set_schedule_profile'))), 'es wurde nichts gesendet');
  /* vollständiges Profil lädt weiterhin */
  await p.evaluate(() => { const full = mockHass.states['climate.wohnzimmer'].attributes.schedule_data; mockHass.callWS = async () => ({ response: full }); }); await p.clock.runFor(600);
  await p.locator(`${wz} select[data-c=profile]`).selectOption('P3'); await p.clock.runFor(600);
  assert.strictEqual(await p.locator(`${wz} .tl-row`).count(), 7, 'vollständiges Profil: 7 Tage');
  /* aktives Profil ohne Daten */
  await p.evaluate(() => { mockHass.states['climate.wohnzimmer'].attributes.schedule_data = {}; Object.values(mockHass.states).forEach((s) => { s.last_updated = String(Math.random()); }); });
  await p.locator(`${wz} select[data-c=profile]`).selectOption('P1'); await p.clock.runFor(1200);
  assert.strictEqual(await p.locator(`${wz} .tl-row`).count(), 0, 'aktives Profil leer: keine Tage');
  await p.context().close();

  /* 3. Neue Temperatur während des Sendens geht nicht verloren */
  const t = await open();
  await t.evaluate(() => { window.sent = []; mockHass.callService = function (d, s, data) { this.calls.push({ d, s, data }); if (s === 'set_temperature') window.sent.push(data.temperature); return new Promise((r) => setTimeout(r, 1000)); }; }); await t.clock.runFor(600);
  await t.locator('#cs [data-a=tplus1]').click(); await t.clock.runFor(3100);
  await t.locator('#cs [data-a=tplus1]').click(); await t.clock.runFor(1500);
  await t.clock.runFor(3500);
  const sent = await t.evaluate(() => window.sent);
  assert.strictEqual(sent.length, 2, `zwei Sendungen (waren: ${JSON.stringify(sent)})`);
  assert.ok(sent[1] > sent[0], 'zweiter Wert ist der neuere');
  await t.context().close();

  assert.deepStrictEqual(errs, [], 'keine Seitenfehler');
  console.log('Alle 1.2.1-Tests bestanden');
  await b.close();
})().catch((e) => { console.error('FEHLER:', e.message); process.exit(1); });
