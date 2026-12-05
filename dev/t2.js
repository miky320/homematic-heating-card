/* Test des visuellen Editors (Playwright). Aufruf: Server auf repo\ starten, dann `node t2.js` */
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 420, height: 900 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://127.0.0.1:8765/dev/editor-test.html'); await p.waitForFunction(() => window.ready);
  const set = (cfg) => p.evaluate((c) => editor.setConfig(c), cfg);
  const last = () => p.evaluate(() => window.emitted[window.emitted.length - 1]);
  const forms = () => p.locator('#host homematic-heating-card-editor ha-form');
  const typeIn = async (formIdx, name, val) => { const i = forms().nth(formIdx).locator(`input[data-name="${name}"]`); await i.fill(val); };

  /* 1. Aufbau: 1 Formular Allgemein + 1 pro Raum */
  await set({ type: 'custom:homematic-heating-card', rooms: [{ entity: 'climate.a', name: 'A', hints: [{ entity: 'x.y' }], extra: 1 }, 'climate.b'] });
  assert.strictEqual(await forms().count(), 3, 'Allgemein + 2 Räume');
  assert.strictEqual(await forms().nth(1).locator('input[data-name=name]').inputValue(), 'A');
  assert.strictEqual(await forms().nth(2).locator('input[data-name=entity]').inputValue(), 'climate.b', 'String-Raum wird als Entität angezeigt');

  /* 2. Raum ändern: Hinweise und fremde Schlüssel bleiben erhalten, type bleibt */
  await typeIn(1, 'name', 'Wohnzimmer');
  let c = await last();
  assert.strictEqual(c.type, 'custom:homematic-heating-card');
  assert.strictEqual(c.rooms[0].name, 'Wohnzimmer');
  assert.deepStrictEqual(c.rooms[0].hints, [{ entity: 'x.y' }], 'hints bleiben');
  assert.strictEqual(c.rooms[0].extra, 1, 'unbekannte Schlüssel bleiben');
  assert.deepStrictEqual(c.rooms[1], { entity: 'climate.b' }, 'zweiter Raum unverändert');

  /* 3. Feld leeren entfernt den Schlüssel */
  await typeIn(1, 'name', '');
  c = await last(); assert.ok(!('name' in c.rooms[0]), 'leerer Name wird entfernt');

  /* 4. Allgemein: Vorgabewerte werden nicht ungefragt geschrieben, geänderte schon */
  await typeIn(0, 'away_text', 'Weg {t}');
  c = await last(); assert.strictEqual(c.away_text, 'Weg {t}');
  assert.ok(!('send_delay' in c), 'send_delay (Vorgabe 3) nicht geschrieben');
  assert.ok(!('style' in c), 'style (Vorgabe) nicht geschrieben');
  await typeIn(0, 'send_delay', '5'); c = await last(); assert.strictEqual(c.send_delay, 5);
  await typeIn(0, 'style', 'hud'); c = await last(); assert.strictEqual(c.style, 'hud');

  /* 5. Raum hinzufügen, verschieben, entfernen */
  await p.locator('#host homematic-heating-card-editor').evaluate((el) => el.shadowRoot.querySelector('button.add').click());
  c = await last(); assert.strictEqual(c.rooms.length, 3); assert.strictEqual(await forms().count(), 4);
  await p.locator('#host homematic-heating-card-editor').evaluate((el) => el.shadowRoot.querySelectorAll('.room')[1].querySelector('[data-a=up]').click());
  c = await last(); assert.strictEqual(c.rooms[0].entity, 'climate.b', 'Raum nach oben geschoben'); assert.strictEqual(c.rooms[1].entity, 'climate.a');
  await p.locator('#host homematic-heating-card-editor').evaluate((el) => el.shadowRoot.querySelectorAll('.room')[0].querySelector('[data-a=del]').click());
  c = await last(); assert.strictEqual(c.rooms.length, 2); assert.strictEqual(c.rooms[0].entity, 'climate.a');

  /* 6. Alter Schlüssel "entities" wird zu "rooms" */
  await set({ entities: ['climate.q'] }); await typeIn(1, 'name', 'Q'); c = await last();
  assert.ok(!('entities' in c) && c.rooms[0].entity === 'climate.q' && c.rooms[0].name === 'Q');

  /* 7. Startkonfiguration der Karte */
  const stub = await p.evaluate(() => ({ withClimate: HomematicHeatingCard.getStubConfig(mockHass), none: HomematicHeatingCard.getStubConfig({ states: {} }) }));
  assert.ok(stub.withClimate.rooms.length === 1 && stub.withClimate.rooms[0].entity.startsWith('climate.'));
  assert.deepStrictEqual(stub.none, { rooms: [] });

  /* 8. Ohne ha-form: Hinweis statt Absturz */
  const msg = await p.evaluate(() => { const orig = customElements.get; const e = document.createElement('homematic-heating-card-editor'); const g = customElements.get.bind(customElements); customElements.get = (n) => (n === 'ha-form' ? undefined : g(n)); e.setConfig({ rooms: [] }); customElements.get = g; return e.shadowRoot.textContent; });
  assert.ok(/YAML-Editor/.test(msg), 'Hinweis ohne ha-form');

  assert.deepStrictEqual(errs, [], 'keine Seitenfehler');
  console.log('Alle Editor-Tests bestanden');
  await b.close();
})().catch((e) => { console.error('FEHLER:', e.message); process.exit(1); });
