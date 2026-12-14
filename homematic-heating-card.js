/*
 * Homematic Heating Card – eine Karte für alles: Temperatur regeln, Wochenplan, Raumübersicht.
 * Für Homematic(IP) Local (OpenCCU). Stil: Glas (Standard) oder HUD (style: hud).
 *
 *   type: custom:homematic-heating-card
 *   rooms:
 *     - entity: climate.wohnzimmer
 *       name: Wohnzimmer
 *       window: binary_sensor.fenster_wohnzimmer      (optional)
 *       shower: input_boolean.dusche_aktiv         (optional)
 *       hints:                                                (optional, erster Treffer gewinnt)
 *         - entity: input_boolean.bad_fenster_offen
 *           state: "on"
 *           icon: "🪟"
 *           short: Fenster offen
 *           text: Abgesenkt, weil ein Fenster offen ist.
 *   away_text: Abgesenkt auf {t}°, weil niemand zu Hause ist.   (optional)
 *   send_delay: 3                                                (Sekunden, optional)
 */

const JHK_VERSION = '1.2.1';
const NO_ADMIN = 'Wochenpläne ändern geht nur mit einem Admin-Konto.';

const DAYS = [
  { key: 'MONDAY', short: 'Mo', long: 'Montag', js: 1 },
  { key: 'TUESDAY', short: 'Di', long: 'Dienstag', js: 2 },
  { key: 'WEDNESDAY', short: 'Mi', long: 'Mittwoch', js: 3 },
  { key: 'THURSDAY', short: 'Do', long: 'Donnerstag', js: 4 },
  { key: 'FRIDAY', short: 'Fr', long: 'Freitag', js: 5 },
  { key: 'SATURDAY', short: 'Sa', long: 'Samstag', js: 6 },
  { key: 'SUNDAY', short: 'So', long: 'Sonntag', js: 0 },
];
const WEEKDAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'];
const WEEKEND = ['SATURDAY', 'SUNDAY'];
const MAX_SLOTS = 13;
const STEP = 10;

const pad = (n) => String(n).padStart(2, '0');
const toMin = (s) => { if (s === '24:00') return 1440; const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
const toStr = (m) => (m >= 1440 ? '24:00' : `${pad(Math.floor(m / 60))}:${pad(m % 60)}`);
const clone = (o) => JSON.parse(JSON.stringify(o));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (t) => (t == null || Number.isNaN(Number(t)) ? '–' : Number(t).toLocaleString('de-AT', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const pct = (m) => (m / 1440) * 100;
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const todayKey = () => DAYS.find((d) => d.js === new Date().getDay()).key;
const hhmm = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

function normDay(d) {
  return {
    base: Number(d?.base_temperature),
    periods: (d?.periods || []).map((p) => ({ s: toMin(p.starttime), e: toMin(p.endtime), t: Number(p.temperature) })).sort((a, b) => a.s - b.s),
  };
}
function denormDay(d) {
  return { base_temperature: d.base, periods: [...d.periods].sort((a, b) => a.s - b.s).map((p) => ({ starttime: toStr(p.s), endtime: toStr(p.e), temperature: p.t })) };
}
const normProfile = (p) => Object.fromEntries(DAYS.map((d) => [d.key, normDay(p?.[d.key])]));
/* Ein Profil gilt nur als gelesen, wenn alle sieben Tage mit Grundtemperatur und brauchbaren Zeiträumen vorliegen.
   Homematic(IP) Local liefert ohne Daten ein leeres Profil statt eines Fehlers; das darf nie als Plan angezeigt oder gesendet werden. */
const isNum = (n) => n !== '' && n != null && typeof n !== 'boolean' && Number.isFinite(Number(n));
const isTime = (s) => /^\d{1,2}:\d{2}$/.test(String(s)) && toMin(s) <= 1440;
function parseProfile(p) {
  if (!p || typeof p !== 'object') return null;
  for (const d of DAYS) {
    const day = p[d.key];
    if (!day || typeof day !== 'object' || !isNum(day.base_temperature)) return null;
    if (day.periods != null && !Array.isArray(day.periods)) return null;
    for (const q of day.periods || []) if (!q || !isTime(q.starttime) || !isTime(q.endtime) || !isNum(q.temperature)) return null;
  }
  return normProfile(p);
}
const denormProfile = (p) => Object.fromEntries(DAYS.map((d) => [d.key, denormDay(p[d.key])]));
const sameDay = (a, b) => JSON.stringify(denormDay(a)) === JSON.stringify(denormDay(b));

function segments(day) {
  const segs = []; let cur = 0;
  [...day.periods].sort((a, b) => a.s - b.s).forEach((p) => {
    if (p.s > cur) segs.push({ s: cur, e: p.s, t: day.base, base: true });
    segs.push({ s: p.s, e: p.e, t: p.t, base: false }); cur = Math.max(cur, p.e);
  });
  if (cur < 1440) segs.push({ s: cur, e: 1440, t: day.base, base: true });
  return segs;
}
function validateDay(day, minT, maxT) {
  const errs = []; const ps = [...day.periods].sort((a, b) => a.s - b.s); let slots = 0; let cur = 0;
  ps.forEach((p, i) => {
    if (!(p.e > p.s)) errs.push(`Zeitraum ${i + 1}: Ende muss nach dem Beginn liegen.`);
    if (p.s % STEP || p.e % STEP) errs.push(`Zeitraum ${i + 1}: Zeiten bitte im ${STEP}-Minuten-Raster.`);
    if (i > 0 && p.s < ps[i - 1].e) errs.push(`Zeitraum ${i} und ${i + 1} überschneiden sich.`);
    if (p.t < minT || p.t > maxT) errs.push(`Zeitraum ${i + 1}: Temperatur zwischen ${fmt(minT)} und ${fmt(maxT)} °C.`);
    if (p.s > cur) slots += 1; slots += 1; cur = Math.max(cur, p.e);
  });
  if (cur < 1440) slots += 1;
  if (day.base < minT || day.base > maxT) errs.push(`Grundtemperatur zwischen ${fmt(minT)} und ${fmt(maxT)} °C.`);
  if (slots > MAX_SLOTS) errs.push(`Zu viele Schaltpunkte (${slots} von max. ${MAX_SLOTS}).`);
  return errs;
}
/* Programmwert jetzt + nächster Schaltpunkt */
function programNow(profile) {
  if (!profile) return null;
  const k = todayKey(); const m = nowMin();
  const segs = segments(profile[k]);
  const i = segs.findIndex((s) => m >= s.s && m < s.e);
  const cur = segs[i] || segs[0];
  let next = segs[i + 1];
  if (!next) { const ki = DAYS.findIndex((d) => d.key === k); next = segments(profile[DAYS[(ki + 1) % 7].key])[0]; next = { ...next, s: 1440 }; }
  return { t: cur.t, until: cur.e, nextT: next.t, comfort: !cur.base };
}
function timeSel(min, kind, i) {
  const h = Math.floor(min / 60); const m = min % 60; const maxH = kind === 'e' ? 24 : 23;
  const hs = Array.from({ length: maxH + 1 }, (_, x) => `<option value="${x}" ${x === h ? 'selected' : ''}>${pad(x)}</option>`).join('');
  const ms = Array.from({ length: 60 / STEP }, (_, x) => x * STEP).filter((x) => !(h === 24 && x > 0)).map((x) => `<option value="${x}" ${x === m ? 'selected' : ''}>${pad(x)}</option>`).join('');
  return `<span class="tsel"><select data-c="${kind}h" data-v="${i}" aria-label="Stunde">${hs}</select><b>:</b><select data-c="${kind}m" data-v="${i}" aria-label="Minute">${ms}</select></span>`;
}
const hot = (t) => t >= 21;

class HomematicHeatingCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._room = 0; this._tab = 'ctl';
    this._profile = {}; this._loaded = {}; this._drafts = {};
    this._sel = null; this._copy = new Set(); this._roomCopy = null; this._confirm = false;
    this._busy = false; this._msg = null; this._lastSig = '';
    this._pending = {}; this._timers = {};
    this._listen(this.shadowRoot);
    this.shadowRoot.addEventListener('input', (e) => this._onInput(e));
    this.shadowRoot.addEventListener('touchstart', (e) => {
      this._touch = e.target.closest('.swipe') ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    }, { passive: true });
    this.shadowRoot.addEventListener('touchend', (e) => {
      if (!this._touch) return; const t = e.changedTouches[0]; const dx = t.clientX - this._touch.x; const dy = t.clientY - this._touch.y; this._touch = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { this._noClickUntil = Date.now() + 400; this._stepRoom(dx < 0 ? 1 : -1); }
    }, { passive: true });
  }

  _listen(root) {
    root.addEventListener('click', (e) => this._onClick(e));
    root.addEventListener('change', (e) => this._onChange(e));
    root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (this._sel || this._roomCopy)) { this._sel = null; this._copy.clear(); this._roomCopy = null; this._render(); } });
    root.addEventListener('pointerdown', (e) => this._dragStart(e));
  }

  /* Startkonfiguration für den Karten-Auswahldialog: erste passende Thermostat-Entität */
  static getStubConfig(hass) {
    const ids = Object.keys(hass?.states || {}).filter((id) => id.startsWith('climate.'));
    const first = ids.find((id) => hass.states[id]?.attributes?.schedule_data) || ids[0];
    return { rooms: first ? [{ entity: first }] : [] };
  }

  /* Visueller Editor (ha-form). Fehlen die HA-Bausteine, bleibt der YAML-Editor. */
  static async getConfigElement() {
    await HomematicHeatingCard._loadEditorDeps();
    return document.createElement('homematic-heating-card-editor');
  }

  static async _loadEditorDeps() {
    if (customElements.get('ha-form') && customElements.get('ha-entity-picker')) return;
    try {
      const helpers = await window.loadCardHelpers?.();
      const c = await helpers?.createCardElement({ type: 'entities', entities: [] });
      await c?.constructor?.getConfigElement?.();
    } catch (e) { /* weiter, Editor zeigt dann einen Hinweis */ }
    try { await Promise.race([customElements.whenDefined('ha-form'), new Promise((r) => setTimeout(r, 3000))]); } catch (e) { /* weiter */ }
  }

  getCardSize() { return 10; }

  setConfig(config) {
    const rooms = config?.rooms || config?.entities;
    if (!Array.isArray(rooms) || !rooms.length) throw new Error('Bitte mindestens einen Raum unter "rooms" angeben.');
    this._config = {
      style: config.style || 'auto',
      away_text: config.away_text || 'Abgesenkt auf {t}° (Abwesenheitsmodus).',
      send_delay: Number(config.send_delay ?? 3),
      rooms: rooms.map((r) => (typeof r === 'string' ? { entity: r } : r)),
    };
    this._detectStyle();
    this._render();
  }

  _detectStyle() {
    let node = this; let inHud = false;
    for (let i = 0; i < 12 && node; i += 1) {
      const host = node.getRootNode && node.getRootNode().host; if (!host) break;
      node = host;
    }
    const st = this._config?.style || 'auto';
    this._hud = st === 'hud' || (st !== 'standard' && inHud);
  }
  connectedCallback() {
    this._detectStyle();
    this._render();
    if (!this._tick) this._tick = setInterval(() => { if (!this._dragging) this._render(); }, 60000);
    if (typeof ResizeObserver !== 'undefined') {
      if (!this._ro) this._ro = new ResizeObserver(() => { if (!this._dragging) this._fit(); });
      this._ro.observe(this);
    }
    requestAnimationFrame(() => this._fit());
  }
  disconnectedCallback() { this._syncPortal(''); clearInterval(this._tick); this._tick = null; this._ro?.disconnect(); }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    const ids = this._config.rooms.flatMap((r) => [r.entity, r.window, r.shower, ...(r.hints || []).map((h) => h.entity)]).filter(Boolean);
    const sig = ids.map((id) => hass.states[id]?.last_updated || 'x').join('|');
    if (sig !== this._lastSig) { this._lastSig = sig; if (!this._dragging) this._render(); }
  }

  /* ---------- Daten ---------- */
  get _r() { return this._config.rooms[this._room]; }
  _st(i = this._room) { return this._hass?.states[this._config.rooms[i].entity]; }
  _activeProfile(st) { return st?.attributes?.current_schedule_profile || 'P1'; }
  _selProfile(i = this._room) { const r = this._config.rooms[i]; return this._profile[r.entity] || this._activeProfile(this._st(i)); }
  _key(i = this._room) { return `${this._config.rooms[i].entity}|${this._selProfile(i)}`; }
  _devProfile(i = this._room) {
    const st = this._st(i); if (!st) return null; const prof = this._selProfile(i);
    if (prof === this._activeProfile(st)) return parseProfile(st.attributes.schedule_data);
    return this._loaded[this._key(i)] || null;
  }
  _activeDevProfile(i) { const st = this._st(i); return parseProfile(st?.attributes?.schedule_data); }
  _working(i = this._room) { return this._drafts[this._key(i)] || this._devProfile(i); }
  _ensureDraft() { const k = this._key(); if (!this._drafts[k]) { const d = this._devProfile(); if (d) this._drafts[k] = clone(d); } return this._drafts[k]; }
  _dirtyDays(i = this._room) {
    const dr = this._drafts[this._key(i)]; const dev = this._devProfile(i); if (!dr || !dev) return [];
    return DAYS.filter((d) => !sameDay(dr[d.key], dev[d.key])).map((d) => d.key);
  }
  _limits(i = this._room) { const a = this._st(i)?.attributes || {}; return { minT: Number(a.min_temp ?? 5), maxT: Number(a.max_temp ?? 30), step: Number(a.target_temp_step || 0.5) }; }
  _on(id, state = 'on') { const s = this._hass?.states[id]; return !!s && s.state === state; }

  /* Zustand eines Raums für Kachel + Hinweis */
  _status(i) {
    const r = this._config.rooms[i]; const st = this._st(i); if (!st) return null;
    const a = st.attributes; const prog = programNow(this._activeDevProfile(i));
    const pending = this._pending[r.entity];
    const target = pending ?? a.temperature;
    const icons = [];
    if (a.hvac_action === 'heating') icons.push('🔥');
    let hint = null;
    for (const h of r.hints || []) {
      if (this._on(h.entity, h.state || 'on')) {
        const s = this._hass.states[h.entity];
        hint = { icon: h.icon || 'ℹ️', short: h.short || 'Automation', text: h.text, since: hhmm(s.last_changed) }; break;
      }
    }
    if (!hint && r.window && this._on(r.window)) {
      hint = { icon: '🪟', short: 'Fenster offen', text: 'Fenster offen – die Heizung ist über OpenCCU auf Fenster-Auf-Temperatur abgesenkt.', since: hhmm(this._hass.states[r.window].last_changed) };
    }
    if (!hint && a.preset_mode === 'away') hint = { icon: '🏠', short: 'Abwesend', text: this._config.away_text.replace('{t}', fmt(a.temperature)) };
    if (hint && !icons.includes(hint.icon)) icons.push(hint.icon);
    if (r.shower && this._on(r.shower)) icons.push('🚿');
    let mode = 'auto';
    if (st.state === 'off') mode = 'off'; else if (a.preset_mode === 'boost') mode = 'boost'; else if (st.state === 'heat') mode = 'manual';
    let short; let line;
    const until = prog ? toStr(prog.until) : '';
    if (hint) { short = hint.short; }
    else if (mode === 'off') short = 'Aus';
    else if (mode === 'boost') short = 'Boost';
    else if (mode === 'manual') short = 'Manuell';
    else if (prog && Math.abs(Number(target) - prog.t) < 0.05) short = `Programm bis ${until}`;
    else short = 'Abweichend';
    if (hint) line = '';
    else if (mode === 'off') line = 'Heizung aus (Frostschutz). Zurück mit „Auto“.';
    else if (mode === 'boost') line = 'Boost aktiv – Ventil kurz voll offen, danach automatisch zurück. Zum vorzeitigen Beenden „Boost“ nochmal antippen.';
    else if (mode === 'manual') line = `Manuell ${fmt(target)}° dauerhaft – Wochenprogramm pausiert. Zurück mit „Auto“.`;
    else if (prog && Math.abs(Number(target) - prog.t) < 0.05) line = `Wochenprogramm ${fmt(prog.t)}° · bis ${until}, dann ${fmt(prog.nextT)}°.`;
    else if (prog) line = `Abweichend vom Programm (${fmt(prog.t)}°) · nächster Schaltpunkt ${until} → ${fmt(prog.nextT)}°.`;
    else line = '';
    return { st, a, prog, target, icons, hint, mode, short, line };
  }

  async _loadProfile() {
    const st = this._st(); const prof = this._selProfile();
    if (!st || prof === this._activeProfile(st) || this._loaded[this._key()]) return;
    const addr = String(st.attributes.address || '').split(':')[0];
    const key = this._key(); this._busy = true; this._render();
    try {
      const res = await this._hass.callWS({ type: 'call_service', domain: 'homematicip_local', service: 'get_schedule_profile', service_data: { device_address: addr, profile: prof }, return_response: true });
      const parsed = parseProfile(res?.response);
      if (parsed) { this._loaded[key] = parsed; this._msg = null; }
      else this._msg = { type: 'err', text: `Profil ${prof} konnte nicht gelesen werden: keine oder unvollständige Daten. Bearbeiten und Senden sind gesperrt.` };
    } catch (err) { this._msg = { type: 'err', text: `Profil ${prof} konnte nicht gelesen werden: ${err.message || err}` }; }
    this._busy = false; this._render();
  }
  /* set_schedule_profile ist in Home Assistant nur Administratoren erlaubt */
  _canEdit() { return this._hass?.user?.is_admin !== false; }

  async _saveSchedule() {
    const st = this._st(); const dr = this._drafts[this._key()]; if (!st || !dr || !this._devProfile()) return;
    const addr = String(st.attributes.address || '').split(':')[0]; const prof = this._selProfile();
    this._busy = true; this._confirm = false; this._render();
    try {
      await this._hass.callService('homematicip_local', 'set_schedule_profile', { device_address: addr, profile: prof, simple_profile_data: denormProfile(dr) });
      if (prof !== this._activeProfile(st)) this._loaded[this._key()] = clone(dr);
      delete this._drafts[this._key()];
      this._toast('ok', `✓ Programm ${prof} an ${this._r.name || st.attributes.friendly_name} gesendet`);
    } catch (err) { this._toast('err', `Übertragen fehlgeschlagen: ${err.message || err}`, 8000); }
    this._busy = false; this._render();
  }
  _toast(type, text, ms = 4000) {
    this._msg = { type, text }; clearTimeout(this._msgT);
    this._msgT = setTimeout(() => { this._msg = null; if (!this._dragging) this._render(); }, ms);
  }

  /* Temperatur: nach X Sekunden ohne weitere Änderung senden */
  _setTarget(v) {
    const r = this._r; const { minT, maxT, step } = this._limits();
    const val = Math.max(minT, Math.min(maxT, Math.round(v / step) * step));
    this._pending[r.entity] = val;
    clearTimeout(this._timers[r.entity]);
    this._timers[r.entity] = setTimeout(() => this._sendTarget(r), this._config.send_delay * 1000);
    return val;
  }
  async _sendTarget(r) {
    const val = this._pending[r.entity]; if (val == null) return;
    try {
      await this._hass.callService('climate', 'set_temperature', { entity_id: r.entity, temperature: val });
      this._toast('ok', `✓ ${fmt(val)}° an ${r.name || this._hass.states[r.entity]?.attributes.friendly_name} gesendet`);
    } catch (err) { this._toast('err', `Senden fehlgeschlagen: ${err.message || err}`, 8000); }
    /* Nur löschen, wenn inzwischen nichts Neues gewählt wurde; sonst ginge der neue Wert verloren. */
    if (this._pending[r.entity] === val) delete this._pending[r.entity];
    if (!this._dragging) this._render();
  }
  async _setMode(m) {
    const r = this._r; const map = { auto: ['climate', 'set_hvac_mode', { hvac_mode: 'auto' }], manual: ['climate', 'set_hvac_mode', { hvac_mode: 'heat' }], off: ['climate', 'set_hvac_mode', { hvac_mode: 'off' }], boost: ['climate', 'set_preset_mode', { preset_mode: 'boost' }] };
    const names = { auto: 'Auto', manual: 'Manuell', off: 'Aus', boost: 'Boost' };
    /* Boost nochmal antippen = Boost beenden (Preset „none“; bleibt Boost aktiv, zurück auf Auto). */
    if (m === 'boost' && this._st()?.attributes?.preset_mode === 'boost') {
      try {
        await this._hass.callService('climate', 'set_preset_mode', { entity_id: r.entity, preset_mode: 'none' });
        this._toast('ok', `✓ ${r.name || ''}: Boost beendet`);
        setTimeout(async () => {
          if (this._st(this._config.rooms.indexOf(r))?.attributes?.preset_mode !== 'boost') return;
          try { await this._hass.callService('climate', 'set_hvac_mode', { entity_id: r.entity, hvac_mode: 'auto' }); } catch (err) { this._toast('err', `Boost konnte nicht beendet werden: ${err.message || err}`, 8000); }
        }, 4000);
      } catch (err) { this._toast('err', `Boost konnte nicht beendet werden: ${err.message || err}`, 8000); }
      this._render(); return;
    }
    const [d, s, data] = map[m];
    try { await this._hass.callService(d, s, { entity_id: r.entity, ...data }); this._toast('ok', `✓ ${r.name || ''}: ${names[m]}`); }
    catch (err) { this._toast('err', `Modus konnte nicht gesetzt werden: ${err.message || err}`, 8000); }
    this._render();
  }
  _stepRoom(dir) { const n = this._config.rooms.length; if (n < 2) return; this._selectRoom((this._room + dir + n) % n); }
  _selectRoom(i) { this._room = i; this._sel = null; this._copy.clear(); this._confirm = false; this._render(); this._loadProfile(); }
  _copyToRooms() {
    const src = this._working(); if (!src) return; const names = [];
    this._roomCopy.forEach((idx) => { const st = this._st(idx); if (!st) return; this._drafts[this._key(idx)] = clone(src); names.push(this._config.rooms[idx].name || st.attributes.friendly_name); });
    const from = this._r.name || this._st().attributes.friendly_name; const first = [...this._roomCopy][0];
    this._roomCopy = null; if (first !== undefined) { this._room = first; this._sel = null; this._confirm = false; }
    this._toast('info', `Wochenplan von ${from} auf ${names.join(', ')} kopiert – noch nicht gesendet.`, 7000);
  }

  /* ---------- Ereignisse ---------- */
  _onClick(e) {
    if (this._noClickUntil && Date.now() < this._noClickUntil) return;
    if (e.target.classList?.contains('overlay')) { this._sel = null; this._copy.clear(); this._roomCopy = null; this._render(); return; }
    const el = e.target.closest('[data-a]'); if (!el || el.disabled) return;
    const a = el.dataset.a; const v = el.dataset.v;
    const needDraft = ['addp', 'delp', 'tplus', 'tminus', 'bplus', 'bminus', 'docopy'];
    if (needDraft.includes(a) && !this._ensureDraft()) return;
    const draft = this._drafts[this._key()]; const { minT, maxT } = this._limits();
    const clampT = (t) => Math.max(minT, Math.min(maxT, Math.round(t * 2) / 2));
    switch (a) {
      case 'room': this._selectRoom(Number(v)); return;
      case 'tab': this._tab = v; break;
      case 'tminus1': case 'tplus1': {
        const s = this._status(this._room); const val = this._setTarget(Number(s.target) + (a === 'tplus1' ? 1 : -1) * this._limits().step);
        this._render(); return void val;
      }
      case 'mode': this._setMode(v); return;
      case 'day': if (!this._canEdit()) { this._toast('info', NO_ADMIN); break; } this._sel = v; this._copy.clear(); break;
      case 'close': this._sel = null; this._copy.clear(); break;
      case 'addp': {
        const day = draft[this._sel]; const ps = day.periods.sort((x, y) => x.s - y.s); const last = ps.length ? ps[ps.length - 1].e : 360;
        const s = Math.min(last, 1440 - 60); day.periods.push({ s, e: Math.min(s + 120, 1440), t: clampT(20.5) }); break;
      }
      case 'delp': draft[this._sel].periods.splice(Number(v), 1); break;
      case 'tplus': case 'tminus': { const p = draft[this._sel].periods[Number(v)]; p.t = clampT(p.t + (a === 'tplus' ? 0.5 : -0.5)); break; }
      case 'bplus': case 'bminus': { const d = draft[this._sel]; d.base = clampT(d.base + (a === 'bplus' ? 0.5 : -0.5)); break; }
      case 'ct': if (this._copy.has(v)) this._copy.delete(v); else if (v !== this._sel) this._copy.add(v); break;
      case 'cset': { const set = v === 'wd' ? WEEKDAYS : v === 'we' ? WEEKEND : DAYS.map((d) => d.key); this._copy = new Set(set.filter((d) => d !== this._sel)); break; }
      case 'docopy': {
        this._copy.forEach((d) => { draft[d] = clone(draft[this._sel]); }); const n = this._copy.size; this._copy.clear();
        this._toast('info', `${DAYS.find((d) => d.key === this._sel).long} auf ${n} ${n === 1 ? 'Tag' : 'Tage'} kopiert – noch nicht gesendet.`, 6000); break;
      }
      case 'reset': delete this._drafts[this._key()]; this._confirm = false; break;
      case 'rcopen': this._roomCopy = new Set(); this._sel = null; break;
      case 'rcclose': this._roomCopy = null; break;
      case 'rct': { const n = Number(v); if (this._roomCopy.has(n)) this._roomCopy.delete(n); else this._roomCopy.add(n); break; }
      case 'rcdo': if (this._roomCopy?.size) this._copyToRooms(); break;
      case 'ask': this._confirm = true; break;
      case 'cancel': this._confirm = false; break;
      case 'save': this._saveSchedule(); return;
      case 'msgx': this._msg = null; break;
      default: return;
    }
    this._render();
  }
  _onInput(e) {
    if (e.target.dataset?.c !== 'slider') return;
    const val = this._setTarget(Number(e.target.value));
    const v = this.shadowRoot.querySelector('.val .num'); if (v) v.textContent = fmt(val);
    const i = this.shadowRoot.querySelector('.ctl .info'); if (i) i.innerHTML = `<span class="sending"></span>Wird in ${this._config.send_delay} s gesendet …`;
  }
  _onChange(e) {
    const el = e.target; const a = el.dataset?.c; if (!a || a === 'slider') { if (a === 'slider') this._render(); return; }
    if (a === 'profile') { this._profile[this._r.entity] = el.value; this._sel = null; this._confirm = false; this._render(); this._loadProfile(); return; }
    const draft = this._ensureDraft(); if (!draft) return; const day = draft[this._sel]; const i = Number(el.dataset.v);
    if (['sh', 'sm', 'eh', 'em'].includes(a)) {
      const p = day.periods[i]; const f = a[0]; let h = Math.floor(p[f] / 60); let m = p[f] % 60;
      if (a[1] === 'h') h = Number(el.value); else m = Number(el.value); if (h >= 24) { h = 24; m = 0; }
      p[f] = h * 60 + m; day.periods.sort((x, y) => x.s - y.s);
    }
    this._render();
  }

  /* Griffe auf der großen Zeitleiste ziehen */
  _dragStart(e) {
    const hd = e.target.closest('.handle'); if (!hd) return;
    const draft = this._ensureDraft(); if (!draft) return;
    const bar = hd.closest('.bigbar'); const rect = bar.getBoundingClientRect();
    const i = Number(hd.dataset.i); const f = hd.dataset.f; const day = draft[this._sel];
    const ps = [...day.periods].sort((x, y) => x.s - y.s); const p = ps[i];
    const lo = f === 's' ? (i > 0 ? ps[i - 1].e : 0) : p.s + STEP;
    const hi = f === 's' ? p.e - STEP : (i < ps.length - 1 ? ps[i + 1].s : 1440);
    this._dragging = true; hd.setPointerCapture?.(e.pointerId); e.preventDefault();
    const tip = bar.querySelector('.tip'); const fill = bar.querySelector(`.fill[data-i="${i}"]`);
    const move = (ev) => {
      let m = Math.round((((ev.clientX - rect.left) / rect.width) * 1440) / STEP) * STEP; m = Math.max(lo, Math.min(hi, m));
      p[f] = m; hd.style.left = `${pct(m)}%`;
      if (tip) { tip.style.left = `${pct(m)}%`; tip.textContent = toStr(m); tip.style.display = 'block'; }
      if (fill) { fill.style.left = `${pct(p.s)}%`; fill.style.width = `${pct(p.e - p.s)}%`; }
      const lab = this._portal?.shadowRoot.querySelector(`.per[data-i="${i}"] .tm`); if (lab) lab.innerHTML = `${toStr(p.s)}<span>–</span>${toStr(p.e)}`;
    };
    const up = () => { hd.removeEventListener('pointermove', move); hd.removeEventListener('pointerup', up); hd.removeEventListener('pointercancel', up); this._dragging = false; day.periods = ps; this._render(); };
    hd.addEventListener('pointermove', move); hd.addEventListener('pointerup', up); hd.addEventListener('pointercancel', up);
  }

  _syncPortal(html) {
    if (!html) { if (this._portal) { this._portal.remove(); this._portal = null; } return; }
    if (!this._portal) {
      this._portal = document.createElement('div'); this._portal.setAttribute('data-homematic-heating-card', '');
      this._portal.attachShadow({ mode: 'open' }); this._listen(this._portal.shadowRoot); document.body.appendChild(this._portal);
    }
    this._portal.shadowRoot.innerHTML = `<style>${HomematicHeatingCard.css}</style><div class="portal ${this._hud ? 'hud' : 'std'}">${html}</div>`;
  }

  /* ---------- Darstellung ---------- */
  _bar(day, { big = false, today = false, labels = true, editIdx = null } = {}) {
    const segs = segments(day); const sorted = [...day.periods].sort((a, b) => a.s - b.s);
    let h = `<div class="${big ? 'bigbar' : 'bar'}">`; let pins = '';
    segs.forEach((s) => {
      const w = pct(s.e - s.s);
      if (s.base) {
        if (!big && labels) h += `<i class="gap" style="left:${pct(s.s)}%;width:${w}%"><span>${fmt(s.t)}°</span></i>`;
        return;
      }
      const idx = sorted.findIndex((p) => p.s === s.s && p.e === s.e);
      if (big) {
        h += `<i class="fill ${hot(s.t) ? 'hot' : ''}" data-i="${idx}" style="left:${pct(s.s)}%;width:${w}%">${labels && w > 9 ? `${fmt(s.t)}°` : ''}</i>`;
      } else {
        h += `<i class="fill ${hot(s.t) ? 'hot' : ''}" data-i="${idx}" style="left:${pct(s.s)}%;width:${w}%">${labels ? `<span class="fl">${fmt(s.t)}°</span>` : ''}</i>`;
        if (labels) pins += `<span class="pin" style="left:${pct((s.s + s.e) / 2)}%">${fmt(s.t)}°</span>`;
      }
    });
    if (big && editIdx == null) {
      sorted.forEach((p, i) => { h += `<span class="handle" data-i="${i}" data-f="s" style="left:${pct(p.s)}%"></span><span class="handle" data-i="${i}" data-f="e" style="left:${pct(p.e)}%"></span>`; });
      h += '<span class="tip"></span>';
    }
    if (today) h += `<span class="now" style="left:${pct(nowMin())}%" title="Jetzt: ${toStr(nowMin())}"></span>`;
    h += '</div>';
    return big ? h : `<div class="barw"><div class="lane">${pins}</div>${h}</div>`;
  }

  /* Beschriftungen an die tatsächliche Breite anpassen: passt die Temperatur nicht in den Balken,
     steht sie klein darüber; Grundtemperatur nur in Lücken mit genug Platz. */
  _fit() {
    this.shadowRoot.querySelectorAll('.barw').forEach((bw) => {
      const bar = bw.querySelector('.bar'); const W = bar.clientWidth; if (!W) return;
      const fills = [...bar.querySelectorAll('.fill')]; const pins = [...bw.querySelectorAll('.pin')]; let any = false;
      fills.forEach((f, i) => {
        const fl = f.querySelector('.fl'); const pin = pins[i]; if (!fl) return;
        const fits = f.clientWidth >= fl.offsetWidth + 8;
        fl.style.visibility = fits ? '' : 'hidden';
        if (pin) {
          pin.style.display = fits ? 'none' : 'block';
          if (!fits) {
            any = true; const half = pin.offsetWidth / 2; const mid = f.offsetLeft + f.offsetWidth / 2;
            pin.style.left = `${Math.max(half, Math.min(W - half, mid))}px`;
          }
        }
      });
      bw.classList.toggle('hp', any);
      bar.querySelectorAll('.gap').forEach((g) => { const sp = g.firstElementChild; g.style.visibility = sp && g.clientWidth >= sp.offsetWidth + 6 ? '' : 'hidden'; });
    });
  }
  _scale(hours) { return `<div class="scale">${hours.map((x) => `<i style="left:${(x / 24) * 100}%;${x === 0 ? 'transform:none' : x === 24 ? 'transform:translateX(-100%)' : ''}">${x}</i>`).join('')}</div>`; }

  _tiles() {
    return `<div class="rooms ${this._config.rooms.length > 3 ? 'scroll' : ''}">${this._config.rooms.map((r, i) => {
      const s = this._status(i); const name = r.name || s?.a.friendly_name || r.entity;
      if (!s) return `<button class="rt" data-a="room" data-v="${i}"><div class="n">${esc(name)}</div><div class="t">–</div><div class="s">nicht verfügbar</div></button>`;
      const pend = this._dirtyDays(i).length;
      const cls = [i === this._room ? 'on' : '', s.hint ? 'cool' : '', pend ? 'pend' : ''].join(' ');
      return `<button class="rt ${cls}" data-a="room" data-v="${i}"><div class="n"><span class="nm">${esc(name)}</span></div>
        <div class="t">${fmt(s.a.current_temperature)}°<span class="ic">${s.icons.map(esc).join('')}</span></div><div class="s">Soll ${fmt(s.target)}°</div><div class="s2">${esc(s.short)}</div></button>`;
    }).join('')}</div>`;
  }

  _ctlView(s) {
    const { minT, maxT, step } = this._limits(); const a = s.a; const r = this._r;
    const locked = !!s.hint || s.mode === 'off';
    const pending = this._pending[r.entity] != null;
    const progPos = s.prog ? ((s.prog.t - minT) / (maxT - minT)) * 100 : null;
    const banner = s.hint ? `<div class="banner"><span class="bi">${esc(s.hint.icon)}</span><div><b>${esc(s.hint.short)}${s.hint.since ? ` <small>seit ${esc(s.hint.since)}</small>` : ''}</b><br>${esc(s.hint.text)}</div></div>` : '';
    const prog = s.prog;
    return `${banner}
      <div class="ctl glass ${locked ? 'locked' : ''}">
        <div class="lab">Raum jetzt ${fmt(a.current_temperature)}°${a.current_humidity != null ? ` · ${esc(a.current_humidity)} % Luftfeuchte` : ''}</div>
        <div class="set"><button class="rb" data-a="tminus1" ${locked ? 'disabled' : ''} aria-label="Kälter">−</button>
          <div class="val"><span class="num">${fmt(s.target)}</span><small>°</small></div>
          <button class="rb p" data-a="tplus1" ${locked ? 'disabled' : ''} aria-label="Wärmer">+</button></div>
        <div class="gwrap">${progPos != null ? `<b class="pmark" style="left:${Math.max(0, Math.min(100, progPos))}%"></b>` : ''}
          <input type="range" data-c="slider" min="${minT}" max="${maxT}" step="${step}" value="${Number(s.target)}" ${locked ? 'disabled' : ''} aria-label="Solltemperatur"></div>
        <div class="gl"><span>${fmt(minT)}°</span><span>${prog ? `Programm ${fmt(prog.t)}°` : ''}</span><span>${fmt(maxT)}°</span></div>
        ${!pending && !s.line ? '' : `<div class="info">${pending ? `<span class="sending"></span>Wird in ${this._config.send_delay} s gesendet …` : `<span class="dot ${s.mode}"></span>${esc(s.line)}`}</div>`}
      </div>
      <div class="modes">${[['auto', 'Auto'], ['manual', 'Manuell'], ['boost', 'Boost'], ['off', 'Aus']].map(([k, l]) => `<button class="${s.mode === k ? 'on' : ''}" data-a="mode" data-v="${k}">${l}</button>`).join('')}</div>
      ${this._activeDevProfile(this._room) ? `<div class="today glass swipe"><div class="h"><b>Heute</b><span>${prog ? `als Nächstes: ${toStr(prog.until)} → ${fmt(prog.nextT)}°` : ''}</span></div>
        ${this._bar(this._activeDevProfile(this._room)[todayKey()], { today: true })}${this._scale([0, 6, 12, 18, 24])}</div>` : ''}`;
  }

  _planView(st) {
    const a = st.attributes; const active = this._activeProfile(st); const selP = this._selProfile();
    const profiles = (a.available_profiles || ['P1']).slice().sort(); const work = this._working();
    const dirty = this._dirtyDays(); const { minT, maxT } = this._limits();
    if (!work) {
      /* Auswahl bleibt sichtbar, damit man zu einem lesbaren Profil zurückwechseln kann */
      return `<div class="tl glass swipe"><div class="wk-h"><label class="psel">Programm <select data-c="profile">${profiles.map((p) => `<option value="${esc(p)}" ${p === selP ? 'selected' : ''}>${esc(p)}${p === active ? ' (aktiv)' : ''}</option>`).join('')}</select></label></div>
        <div class="empty">${this._busy ? 'Lese Profil …' : 'Programm nicht verfügbar – Daten fehlen oder sind unvollständig. Bearbeiten und Senden sind gesperrt.'}</div></div>`;
    }
    const invalid = DAYS.filter((d) => validateDay(work[d.key], minT, maxT).length).map((d) => d.key);
    const tk = todayKey();
    const rows = DAYS.map((d) => `<div class="tl-row ${dirty.includes(d.key) ? 'dirty' : ''} ${invalid.includes(d.key) ? 'bad' : ''}" data-a="day" data-v="${d.key}">
        <span class="l ${d.key === tk ? 't' : ''}">${d.short}</span>${this._bar(work[d.key], { today: d.key === tk && selP === active })}</div>`).join('');
    const names = dirty.map((k) => DAYS.find((d) => d.key === k).short).join(', ');
    let foot = '';
    if (dirty.length) {
      foot = this._confirm
        ? `<div class="foot confirm"><div><b>Jetzt übertragen?</b><small>Geänderte Tage: ${names} · Programm ${esc(selP)} wird per Funk an ${esc(this._r.name || a.friendly_name)} gesendet.</small></div>
            <div class="btns"><button class="btn g" data-a="cancel">Abbrechen</button><button class="btn p" data-a="save">Senden</button></div></div>`
        : `<div class="foot"><div><b>${names} geändert</b><small>noch nicht gesendet</small></div>
            <div class="btns"><button class="btn g" data-a="reset">Verwerfen</button><button class="btn p" data-a="ask" ${invalid.length ? 'disabled' : ''}>Übertragen…</button></div></div>`;
    }
    return `<div class="tl glass swipe">
        <div class="wk-h"><label class="psel">Programm <select data-c="profile">${profiles.map((p) => `<option value="${esc(p)}" ${p === selP ? 'selected' : ''}>${esc(p)}${p === active ? ' (aktiv)' : ''}</option>`).join('')}</select></label>
          ${this._config.rooms.length > 1 && this._canEdit() ? '<button class="lnk" data-a="rcopen">⧉ Raum kopieren</button>' : ''}</div>
        <div class="tl-scale"><span></span>${this._scale([0, 6, 12, 18, 24])}</div>${rows}
        <div class="hintline">${this._canEdit() ? 'Tag antippen → bearbeiten' : `🔒 Nur ansehen – ${NO_ADMIN}`}</div></div>${foot}`;
  }

  _editor(work) {
    const dd = DAYS.find((d) => d.key === this._sel); const day = work[this._sel]; const { minT, maxT } = this._limits();
    const errs = validateDay(day, minT, maxT); const ps = [...day.periods].sort((x, y) => x.s - y.s);
    return `<div class="overlay"><div class="sheet" role="dialog" aria-modal="true" aria-label="${dd.long} bearbeiten"><div class="grab"></div>
      <div class="edit-h"><div><div class="t">${dd.long}</div><div class="s">${esc(this._r.name || '')} · Griffe ziehen oder Zeit antippen</div></div><button class="done" data-a="close">Fertig</button></div>
      ${this._bar(day, { big: true })}${this._scale([0, 3, 6, 9, 12, 15, 18, 21, 24])}
      ${ps.map((p, i) => `<div class="per glass" data-i="${i}"><span class="d ${hot(p.t) ? 'hot' : ''}"></span>
         <span class="tm" hidden>${toStr(p.s)}<span>–</span>${toStr(p.e)}</span>${timeSel(p.s, 's', i)}<span class="dash">–</span>${timeSel(p.e, 'e', i)}
         <div class="step"><button data-a="tminus" data-v="${i}">−</button><b>${fmt(p.t)}°</b><button data-a="tplus" data-v="${i}">+</button></div>
         <button class="del" data-a="delp" data-v="${i}" title="Zeitraum löschen">✕</button></div>`).join('') || '<div class="hintline">Keine Zeiträume – ganztägig Grundtemperatur.</div>'}
      <div class="base glass"><span>Grundtemperatur</span><div class="step"><button data-a="bminus">−</button><b>${fmt(day.base)}°</b><button data-a="bplus">+</button></div></div>
      <button class="add" data-a="addp">＋ Zeitraum hinzufügen</button>
      ${errs.length ? `<div class="msg err">${errs.map(esc).join('<br>')}</div>` : ''}
      <div class="cp">Diesen Tag kopieren auf</div>
      <div class="cpd">${DAYS.map((d) => `<button class="${this._copy.has(d.key) ? 'on' : ''} ${d.key === this._sel ? 'src' : ''}" data-a="ct" data-v="${d.key}" ${d.key === this._sel ? 'disabled' : ''}>${d.short}</button>`).join('')}</div>
      <div class="cpq"><button class="chip" data-a="cset" data-v="wd">Mo–Fr</button><button class="chip" data-a="cset" data-v="we">Sa–So</button><button class="chip" data-a="cset" data-v="all">Alle</button>
        <button class="btn p sm" data-a="docopy" ${this._copy.size && !errs.length ? '' : 'disabled'}>Kopieren</button></div>
    </div></div>`;
  }
  _roomCopyDlg() {
    const from = this._r.name || this._st().attributes.friendly_name;
    return `<div class="overlay"><div class="sheet small" role="dialog" aria-modal="true"><div class="grab"></div>
      <div class="edit-h"><div><div class="t">Wochenplan kopieren</div><div class="s">von ${esc(from)} · gesendet wird erst mit „Übertragen…“</div></div><button class="done g" data-a="rcclose">Abbrechen</button></div>
      <div class="cpr">${this._config.rooms.map((r, i) => (i === this._room ? '' : `<button class="${this._roomCopy.has(i) ? 'on' : ''}" data-a="rct" data-v="${i}">${esc(r.name || this._st(i)?.attributes.friendly_name || r.entity)}<small>${esc(this._selProfile(i))}</small></button>`)).join('')}</div>
      <div class="cpq"><button class="btn p" style="margin-left:auto" data-a="rcdo" ${this._roomCopy.size ? '' : 'disabled'}>Kopieren</button></div>
    </div></div>`;
  }

  _render() {
    if (!this._config) return;
    const root = this.shadowRoot; const hass = this._hass; let body = ''; let overlay = '';
    if (!hass) body = '<div class="empty">Lade …</div>';
    else {
      const st = this._st();
      if (!st) body = `${this._tiles()}<div class="empty">Entität ${esc(this._r.entity)} nicht gefunden.</div>`;
      else {
        const s = this._status(this._room);
        body = `${this._tiles()}
          <div class="seg"><button class="${this._tab === 'ctl' ? 'on' : ''}" data-a="tab" data-v="ctl">Regeln</button><button class="${this._tab === 'plan' ? 'on' : ''}" data-a="tab" data-v="plan">Wochenplan${this._dirtyDays().length ? ' •' : ''}</button></div>
          ${this._msg ? `<div class="msg ${this._msg.type}"><span>${esc(this._msg.text)}</span><button class="x" data-a="msgx">✕</button></div>` : ''}
          ${this._tab === 'ctl' ? this._ctlView(s) : this._planView(st)}`;
        const work = this._working();
        if (work && this._sel && this._tab === 'plan') overlay += this._editor(work);
        if (work && this._roomCopy) overlay += this._roomCopyDlg();
      }
    }
    root.innerHTML = `<style>${HomematicHeatingCard.css}</style><div class="card ${this._hud ? 'hud' : 'std'} ${this._busy ? 'busy' : ''}">${body}</div>`;
    this._syncPortal(this.isConnected ? overlay : '');
    this._fit();
  }
}

HomematicHeatingCard.css = `
:host{display:block}
*{box-sizing:border-box}
button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0}
button:disabled{opacity:.4;cursor:default}
.std{--fg:#eef1f8;--mut:#9aa3b8;--line:rgba(255,255,255,.09);--glass:rgba(255,255,255,.06);--warm1:#ffb067;--warm2:#ff6a3d;--hot2:#ff3d5e;--cool:#3d8bff;--acc:#ff9a4d;
  font-family:var(--paper-font-body1_-_font-family,Inter,'Segoe UI',Roboto,system-ui,sans-serif);color:var(--fg)}
.card.std{position:relative;overflow:hidden;border-radius:var(--ha-card-border-radius,22px);padding:14px;
  background:radial-gradient(circle at 10% 20%,#ff8a3d22,transparent 45%),radial-gradient(circle at 95% 70%,#3d8bff22,transparent 45%),linear-gradient(165deg,#1b2033,#141826 50%,#1a1424);
  border:1px solid var(--line);box-shadow:var(--ha-card-box-shadow,0 10px 30px rgba(0,0,0,.35))}
.card.busy{opacity:.7;pointer-events:none}
.glass{background:var(--glass);border:1px solid var(--line);border-radius:18px;backdrop-filter:blur(12px)}
.empty{padding:20px;text-align:center;color:var(--mut)}
/* Raumkacheln */
.rooms{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}
.rooms.scroll{display:flex;overflow-x:auto;scroll-snap-type:x proximity;scrollbar-width:none}.rooms.scroll .rt{flex:0 0 calc((100% - 14px)/3);scroll-snap-align:start}
.rt{text-align:left;padding:9px 9px 8px;border-radius:16px;background:rgba(255,255,255,.05);border:1px solid var(--line);min-width:0;transition:all .15s}
.rt .n{display:flex;justify-content:space-between;gap:4px;font-size:11.5px;font-weight:700;color:#c8cee0}
.rt .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rt .t .ic{font-size:12px;margin-left:4px;vertical-align:4px;letter-spacing:1px}
.rt .t{font-size:22px;font-weight:300;margin-top:2px;line-height:1.1}
.rt .s,.rt .s2{font-size:10.5px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rt.on{background:linear-gradient(160deg,#ff9a4d2e,#ff6a3d12);border-color:#ff9a4d88;box-shadow:0 0 18px #ff7a3d2e}.rt.on .n{color:#ffc79a}
.rt.cool{border-color:#3d8bff77;background:linear-gradient(160deg,#3d8bff26,#3d8bff0a)}
.rt.cool.on{border-color:#6fb6ff;box-shadow:0 0 18px #3d8bff44}.rt.cool.on .n{color:#bcd8ff}
.rt.pend{box-shadow:inset 0 -3px 0 #ffb547}
.seg{display:flex;margin:10px 0 0;padding:3px;border-radius:999px;background:rgba(255,255,255,.06)}
.seg button{flex:1;font-size:12.5px;font-weight:700;padding:7px 0;border-radius:999px;color:var(--mut)}
.seg button.on{background:rgba(255,255,255,.12);color:#fff}
.msg{display:flex;justify-content:space-between;gap:8px;align-items:center;margin-top:10px;padding:10px 12px;border-radius:14px;font-size:12.5px;background:rgba(76,175,80,.15);color:#b7e8bd}
.msg.err{background:rgba(244,67,54,.16);color:#f4a7a1}.msg.info{background:rgba(61,139,255,.16);color:#b9d3ff}.msg .x{opacity:.7}
/* Regeln */
.banner{display:flex;gap:10px;margin-top:10px;padding:11px 12px;border-radius:16px;background:linear-gradient(135deg,#3d8bff2e,#3d8bff10);border:1px solid #3d8bff77;font-size:12.5px;line-height:1.45;color:#d6e4ff}
.banner b{color:#fff}.banner small{color:#a9c4f5;font-weight:400}.banner .bi{font-size:18px}
.ctl{margin-top:10px;padding:14px 12px 12px;text-align:center}
.ctl.locked .set,.ctl.locked .gwrap,.ctl.locked .gl{opacity:.45}
.lab{font-size:12px;color:var(--mut)}
.set{display:flex;align-items:center;justify-content:space-between;margin:6px 2px}
.rb{width:52px;height:52px;border-radius:50%;font-size:28px;font-weight:300;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);line-height:1}
.rb.p{background:linear-gradient(135deg,#ff9a4d,#ff6a3d);color:#1a1020;border:0;box-shadow:0 6px 20px #ff6a3d55}
.val{font-size:52px;font-weight:250;letter-spacing:-1.5px;line-height:1}.val small{font-size:20px;color:#aab2c6;margin-left:2px}
.gwrap{position:relative;margin:12px 2px 2px;height:22px}
.gwrap input{position:absolute;inset:0;width:100%;margin:0;-webkit-appearance:none;appearance:none;background:transparent;height:22px}
.gwrap input::-webkit-slider-runnable-track{height:8px;border-radius:4px;background:linear-gradient(90deg,#6fb6ff,#3d8bff 35%,#ffb067 62%,#ff3d5e)}
.gwrap input::-moz-range-track{height:8px;border-radius:4px;background:linear-gradient(90deg,#6fb6ff,#3d8bff 35%,#ffb067 62%,#ff3d5e)}
.gwrap input::-webkit-slider-thumb{-webkit-appearance:none;width:24px;height:24px;margin-top:-8px;border-radius:50%;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.6)}
.gwrap input::-moz-range-thumb{width:22px;height:22px;border:0;border-radius:50%;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.6)}
.pmark{position:absolute;top:3px;width:2px;height:16px;background:#ffffffaa;transform:translateX(-1px);pointer-events:none}
.gl{display:flex;justify-content:space-between;font-size:10.5px;color:#7f879c;margin-top:2px}
.info{font-size:12px;color:#c4cad9;margin-top:8px;text-align:left;line-height:1.45;min-height:34px}
.info .dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#ffb067;margin-right:6px}
.info .dot.manual{background:#ffd54f}.info .dot.off{background:#9aa3b8}.info .dot.boost{background:#ff3d5e}
.sending{display:inline-block;width:12px;height:12px;margin-right:7px;vertical-align:-2px;border-radius:50%;border:2px solid #ffb067;border-top-color:transparent;animation:spin 1s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.modes{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:10px}
.modes button{font-size:12px;font-weight:700;padding:9px 0;border-radius:12px;background:rgba(255,255,255,.06);color:#aab2c6;border:1px solid rgba(255,255,255,.07)}
.modes button.on{background:#ff9a4d2a;color:#ffc79a;border-color:#ff9a4d88}
.today{margin-top:10px;padding:11px 12px 8px}
.today .h,.wk-h{display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--mut);margin-bottom:8px;gap:8px}.today .h b{color:var(--fg)}
/* Zeitleisten */
.bar{position:relative;height:28px;border-radius:9px;background:#3d8bff2a;overflow:hidden}
.bigbar{position:relative;height:50px;border-radius:14px;background:#3d8bff2a;margin:30px 4px 4px;touch-action:none}
.fill{position:absolute;top:0;bottom:0;border-radius:8px;background:linear-gradient(90deg,var(--warm1),var(--warm2));box-shadow:0 0 12px #ff7a3d44;display:flex;align-items:center;justify-content:center;font-style:normal;font-size:10.5px;font-weight:800;color:#2a1208;white-space:nowrap;overflow:hidden}
.fill.hot{background:linear-gradient(90deg,#ff7a3d,var(--hot2))}
.lane{position:relative;height:0}.barw.hp .lane{height:13px}
.pin{display:none;position:absolute;bottom:1px;transform:translateX(-50%);font-size:10.5px;font-weight:800;line-height:12px;color:var(--warm1);white-space:nowrap;pointer-events:none}
.gap{position:absolute;top:0;bottom:0;display:flex;align-items:center;justify-content:center;font-style:normal;font-size:10px;font-weight:600;color:#8fb4ff;white-space:nowrap;overflow:hidden;pointer-events:none}
.gap span{display:inline-block}
.bigbar .fill{border-radius:12px;font-size:12px}
.now{position:absolute;top:-2px;bottom:-2px;width:3px;margin-left:-1px;border-radius:2px;background:#fff;box-shadow:0 0 10px #fff}
.handle{position:absolute;top:50%;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;background:#fff;border:4px solid #ff7a3d;box-shadow:0 2px 10px rgba(0,0,0,.5);touch-action:none;cursor:ew-resize;z-index:2}
.tip{display:none;position:absolute;top:-30px;transform:translateX(-50%);background:#fff;color:#1a1020;font-weight:800;font-size:12.5px;padding:3px 9px;border-radius:10px;z-index:3}
.scale{position:relative;height:14px;font-size:10px;color:#7f879c;margin-top:3px}.scale i{position:absolute;transform:translateX(-50%);font-style:normal}
.tl{margin-top:10px;padding:12px 12px 8px}
.tl-scale{display:grid;grid-template-columns:28px 1fr}.tl-scale .scale{margin:0 0 4px}
.tl-row{display:grid;grid-template-columns:28px 1fr;align-items:end;margin:5px 0;cursor:pointer;border-radius:10px}
.tl-row .l{padding-bottom:6px}
.tl-row:hover .bar{box-shadow:0 0 0 1px #ffffff33}
.tl-row .l{font-size:12px;font-weight:700;color:#aab2c6;position:relative}.tl-row .l.t{color:var(--acc)}
.tl-row.dirty .l::after{content:'•';color:#ffb547;margin-left:2px}.tl-row.bad .l::after{content:'!';color:#ff6b6b;margin-left:2px}
.psel{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--fg);font-weight:600}
select{background:rgba(255,255,255,.08);color:var(--fg);border:1px solid var(--line);border-radius:9px;padding:4px 6px;font:inherit;color-scheme:dark}
.lnk{font-size:12px;color:#ffb27a;font-weight:600}
.hintline{font-size:11px;color:#7f879c;text-align:center;margin-top:6px}
.foot{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px;padding:10px 12px;border-radius:16px;background:rgba(255,181,71,.10);border:1px solid #ffb54766;font-size:13px}
.foot b{color:#ffc27a}.foot small{display:block;color:#a6adc0;font-size:11.5px;margin-top:2px}
.foot.confirm{border-color:#ffb547aa;box-shadow:0 0 24px #ffb54726}
.btns{display:flex;gap:6px;margin-left:auto}
.btn{font-size:13px;font-weight:700;padding:9px 14px;border-radius:999px;white-space:nowrap}
.btn.p{color:#1a1020;background:linear-gradient(90deg,#ff9a4d,#ff6a3d)}.btn.g{color:#d6dbea;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.12)}
.btn.sm{padding:7px 12px;font-size:12px}
/* Bearbeiten (Fenster) */
.portal{font-family:var(--paper-font-body1_-_font-family,Inter,'Segoe UI',Roboto,system-ui,sans-serif)}
.overlay{position:fixed;inset:0;z-index:9999;display:flex;align-items:flex-end;justify-content:center;background:rgba(5,6,12,.6)}
.sheet{width:min(100%,520px);max-height:92vh;overflow:auto;padding:12px 16px 18px;border-radius:26px 26px 0 0;background:linear-gradient(180deg,#22283c,#181c2b);box-shadow:0 -20px 50px rgba(0,0,0,.5);color:var(--fg)}
@media (min-width:700px){.overlay{align-items:center}.sheet{border-radius:26px}}
.grab{width:42px;height:5px;border-radius:3px;background:#ffffff33;margin:0 auto 10px}
.edit-h{display:flex;justify-content:space-between;align-items:center;gap:10px}
.edit-h .t{font-size:17px;font-weight:700}.edit-h .s{font-size:11.5px;color:var(--mut);margin-top:2px}
.done{font-size:13px;font-weight:800;color:#1a1020;background:linear-gradient(90deg,#ff9a4d,#ff6a3d);padding:8px 14px;border-radius:999px}
.done.g{color:#d6dbea;background:rgba(255,255,255,.08)}
.per{display:flex;align-items:center;gap:3px;padding:7px 8px;margin-top:7px}
.per .d{width:10px;height:10px;border-radius:50%;background:#ff7a3d;box-shadow:0 0 8px #ff7a3d;flex:none}.per .d.hot{background:#ff3d5e}
.tsel{display:inline-flex;align-items:center;gap:2px}.tsel b{opacity:.6}
.tsel select{appearance:none;-webkit-appearance:none;text-align:center;min-width:32px;padding:5px 2px;font-weight:600;font-size:13px}
.dash{opacity:.5}
.step{margin-left:auto;display:flex;align-items:center;gap:6px;background:rgba(255,255,255,.07);border-radius:999px;padding:3px}
.step button{width:24px;height:24px;border-radius:50%;background:rgba(255,255,255,.1);font-size:16px;line-height:1}
.step b{font-size:13px;min-width:36px;text-align:center}
.del{flex:none;width:20px;height:24px;color:#ff9d9d;opacity:.8;font-size:12px}
.base{display:flex;justify-content:space-between;align-items:center;padding:8px 10px;margin-top:7px;font-size:13px;color:#c8cee0}.base .step{margin:0}
.add{display:block;width:100%;margin-top:7px;text-align:center;font-size:13px;color:#ffb27a;padding:9px;border:1px dashed #ff9a4d66;border-radius:14px}
.sheet .msg{margin-top:8px}
.cp{margin-top:12px;font-size:12px;color:var(--mut)}
.cpd{display:flex;gap:5px;margin-top:7px}.cpd button{flex:1;padding:8px 0;border-radius:10px;font-size:12px;font-weight:700;background:rgba(255,255,255,.06);color:#8f97ad}
.cpd button.on{background:#ff9a4d33;color:#ffb27a;box-shadow:inset 0 0 0 1px #ff9a4d88}.cpd button.src{opacity:.35}
.cpq{display:flex;gap:6px;margin-top:8px;align-items:center}.cpq .btn{margin-left:auto}
.chip{font-size:11.5px;padding:6px 10px;border-radius:999px;background:rgba(255,255,255,.07);color:#cfd5e4;border:1px solid rgba(255,255,255,.08)}
.cpr{display:flex;flex-direction:column;gap:6px;margin-top:12px}
.cpr button{display:flex;justify-content:space-between;padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.06);border:1px solid var(--line);font-weight:600;text-align:left}
.cpr button.on{background:#ff9a4d2a;border-color:#ff9a4d88;color:#ffc79a}.cpr small{opacity:.6;font-weight:400}
.sheet.small{max-width:420px}
/* ---------- HUD ---------- */
.hud{--fg:#d6f7ff;--mut:#8fc4d2;--line:#53e0ff33;--glass:#04101a99;--c:#53e0ff;--warn:#ffb547;--warm1:#ffcf7a;--warm2:#ffb547;--hot2:#ff8a3d;--acc:#53e0ff;
  font-family:'Bahnschrift','Roboto Condensed',Roboto,sans-serif;font-weight:300;color:var(--fg)}
.card.hud{padding:0;background:transparent;border:0;box-shadow:none}
.hud .glass{border-radius:0;background:linear-gradient(135deg,#0c2b3a99,#04101a99);border-color:var(--line);position:relative}
.hud .rt{border-radius:0;background:#53e0ff0a;border-color:var(--line)}
.hud .rt .n{color:var(--fg);font-weight:400;letter-spacing:.5px;text-transform:uppercase;font-size:10px}
.hud .rt .t{color:var(--c);text-shadow:0 0 10px #53e0ff88}
.hud .rt.on{background:#53e0ff1f;border-color:var(--c);box-shadow:0 0 16px var(--line),inset 0 0 14px var(--line)}.hud .rt.on .n{color:#fff}
.hud .rt.cool{border-color:var(--warn);background:#ffb5470d}.hud .rt.cool .s2{color:var(--warn)}
.hud .rt.cool.on{box-shadow:0 0 16px #ffb54744}
.hud .seg{border-radius:0;background:transparent;gap:6px;padding:0}
.hud .seg button{border-radius:0;border:1px solid var(--line);background:#53e0ff0d;letter-spacing:4px;text-transform:uppercase;font-size:11px;font-weight:400;color:var(--fg)}
.hud .seg button.on{background:var(--line);border-color:var(--c);box-shadow:0 0 14px var(--line),inset 0 0 12px var(--line);color:#fff}
.hud .msg{border-radius:0;background:transparent;border:1px solid currentColor;color:#4dff88}.hud .msg.info{color:var(--c)}.hud .msg.err{color:#ff5468}
.hud .banner{border-radius:0;background:#ffb5470d;border-color:var(--warn);color:var(--fg)}.hud .banner b{color:var(--warn);letter-spacing:1px}.hud .banner small{color:var(--mut)}
.hud .lab,.hud .gl,.hud .hintline{color:var(--mut);letter-spacing:1px}
.hud .val{color:var(--fg);font-weight:200;text-shadow:0 0 22px var(--c)}.hud .val small{color:var(--c)}
.hud .rb{border-radius:0;background:#53e0ff0d;border-color:var(--line);color:var(--c)}
.hud .rb.p{background:#ffb5471f;border:1px solid var(--warn);color:var(--warn);box-shadow:0 0 14px #ffb54744}
.hud .gwrap input::-webkit-slider-runnable-track{border-radius:0;background:linear-gradient(90deg,#53e0ff55,#53e0ff 40%,#ffb547 65%,#ff8a3d)}
.hud .gwrap input::-moz-range-track{border-radius:0;background:linear-gradient(90deg,#53e0ff55,#53e0ff 40%,#ffb547 65%,#ff8a3d)}
.hud .gwrap input::-webkit-slider-thumb{border-radius:0;background:#031019;border:2px solid var(--c);box-shadow:0 0 12px var(--c)}
.hud .gwrap input::-moz-range-thumb{border-radius:0;background:#031019;border:2px solid var(--c);box-shadow:0 0 12px var(--c)}
.hud .info{color:var(--fg)}.hud .info .dot{border-radius:0;background:var(--warn)}
.hud .modes button{border-radius:0;letter-spacing:3px;text-transform:uppercase;font-size:10.5px;font-weight:400;background:#53e0ff0d;border-color:var(--line);color:var(--fg)}
.hud .modes button.on{background:#ffb5471f;border-color:var(--warn);color:var(--warn);box-shadow:0 0 14px #ffb54733}
.hud .today .h b,.hud .wk-h .psel{color:var(--c);letter-spacing:4px;font-weight:400;text-transform:uppercase;font-size:11px}
.hud .bar,.hud .bigbar{border-radius:0;background:#53e0ff14;border:1px solid var(--line)}
.hud .fill{border-radius:0;box-shadow:0 0 10px #ffb54766;color:#1a1004}
.hud .pin{color:var(--warn);font-weight:400}.hud .gap{color:var(--mut);font-weight:400}
.hud .now{background:var(--c);box-shadow:0 0 10px var(--c)}
.hud .scale{color:var(--c);opacity:.7}
.hud .tl-row .l{color:var(--fg);font-weight:400;letter-spacing:2px}.hud .tl-row .l.t{color:var(--c);text-shadow:0 0 8px var(--c)}
.hud select{border-radius:0;background:#051724;border-color:var(--line);color:var(--fg)}
.hud .lnk{color:var(--c);letter-spacing:1px}
.hud .foot{border-radius:0;background:#ffb5470d;border-color:var(--warn)}.hud .foot b{color:var(--warn);letter-spacing:2px;text-transform:uppercase;font-size:12px;font-weight:400}
.hud .btn{border-radius:0;letter-spacing:2px;text-transform:uppercase;font-size:11px;font-weight:400}
.hud .btn.p{background:#ffb5471f;border:1px solid var(--warn);color:var(--warn)}.hud .btn.g{background:#53e0ff0d;border-color:var(--line);color:var(--fg)}
.portal.hud .overlay{background:#01060ce6}
.hud .sheet{border-radius:0;background:#051724;border:1px solid var(--line);box-shadow:0 0 40px var(--line);position:relative}
.hud .sheet::before,.hud .sheet::after{content:'';position:absolute;width:14px;height:14px;border:2px solid var(--c)}
.hud .sheet::before{top:-1px;left:-1px;border-right:0;border-bottom:0}.hud .sheet::after{bottom:-1px;right:-1px;border-left:0;border-top:0}
.hud .grab{background:var(--line)}
.hud .edit-h .t{color:var(--c);letter-spacing:5px;text-transform:uppercase;font-weight:400;font-size:13px}
.hud .done{border-radius:0;background:#53e0ff1f;border:1px solid var(--c);color:var(--c);letter-spacing:3px;text-transform:uppercase;font-weight:400;font-size:11px}
.hud .done.g{background:#53e0ff0d;border-color:var(--line);color:var(--fg)}
.hud .per,.hud .base{border-left:2px solid var(--line)}
.hud .per .d{border-radius:0;background:var(--warn);box-shadow:0 0 8px var(--warn)}
.hud .step{border-radius:0;background:transparent;border:1px solid var(--line)}
.hud .step button{border-radius:0;background:#53e0ff0d;color:var(--c)}.hud .step b{color:var(--c);font-weight:400}
.hud .handle{border-radius:0;background:#031019;border-color:var(--c);box-shadow:0 0 12px var(--c)}
.hud .tip{border-radius:0;background:#031019;color:var(--c);border:1px solid var(--c)}
.hud .add{border-radius:0;border-color:var(--line);color:var(--c);letter-spacing:2px}
.hud .cp{color:var(--c);letter-spacing:3px;text-transform:uppercase;font-size:10.5px}
.hud .cpd button,.hud .chip,.hud .cpr button{border-radius:0;background:#53e0ff0d;border:1px solid var(--line);color:var(--fg);letter-spacing:1px}
.hud .cpd button.on,.hud .cpr button.on{background:var(--line);border-color:var(--c);color:#fff;box-shadow:0 0 12px var(--line)}
.hud .del{color:#ff5468}
`;

/* ---------- Visueller Editor ---------- */
const ED_LABELS = {
  style: 'Stil',
  send_delay: 'Sendeverzögerung in Sekunden',
  away_text: 'Text bei Abwesenheit ({t} = Temperatur)',
  entity: 'Thermostat',
  name: 'Name',
  window: 'Fensterkontakt (optional)',
  shower: 'Duschphase-Schalter (optional)',
};
const ED_GENERAL = [
  { name: 'style', selector: { select: { mode: 'dropdown', options: [{ value: 'standard', label: 'Glas (Standard)' }, { value: 'hud', label: 'HUD' }] } } },
  { name: 'send_delay', selector: { number: { min: 0, max: 30, step: 1, mode: 'box' } } },
  { name: 'away_text', selector: { text: {} } },
];
const ED_ROOM = [
  { name: 'entity', required: true, selector: { entity: { domain: 'climate' } } },
  { name: 'name', selector: { text: {} } },
  { name: 'window', selector: { entity: { domain: 'binary_sensor' } } },
  { name: 'shower', selector: { entity: { domain: ['input_boolean', 'binary_sensor', 'switch'] } } },
];
const ED_GENERAL_KEYS = ['style', 'send_delay', 'away_text'];
const ED_ROOM_KEYS = ['entity', 'name', 'window', 'shower'];
const edClean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null));
const edPick = (o, keys) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
const edOmit = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

class HomematicHeatingCardEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._cfg = {}; this._hass = null; this._struct = null; this._forms = [];
  }

  setConfig(config) { this._cfg = config || {}; this._render(); }
  set hass(hass) { this._hass = hass; this._forms.forEach((f) => { f.hass = hass; }); }

  _rooms() {
    const r = this._cfg.rooms || this._cfg.entities;
    return Array.isArray(r) ? r.map((x) => (typeof x === 'string' ? { entity: x } : x)) : [];
  }

  _emit(cfg) {
    this._cfg = cfg;
    this.dispatchEvent(new CustomEvent('config-changed', { detail: { config: cfg }, bubbles: true, composed: true }));
  }

  _setRooms(rooms) {
    const cfg = { ...this._cfg, rooms }; delete cfg.entities;
    this._emit(cfg); this._struct = null; this._render();
  }

  _onGeneral(v) {
    const num = v.send_delay === '' || v.send_delay === undefined ? undefined : Number(v.send_delay);
    const next = { ...v, send_delay: num };
    /* angezeigte Vorgabewerte nicht ungefragt in die Konfiguration schreiben */
    if (!('send_delay' in this._cfg) && num === 3) delete next.send_delay;
    if (!('style' in this._cfg) && next.style === 'standard') delete next.style;
    this._emit(edClean({ ...edOmit(this._cfg, ED_GENERAL_KEYS), ...edPick(next, ED_GENERAL_KEYS) }));
  }

  _onRoom(i, v) {
    const rooms = this._rooms().slice();
    rooms[i] = edClean({ ...edOmit(rooms[i], ED_ROOM_KEYS), ...edPick(v, ED_ROOM_KEYS) });
    const cfg = { ...this._cfg, rooms }; delete cfg.entities;
    this._emit(cfg);
  }

  _move(i, d) {
    const rooms = this._rooms().slice(); const j = i + d;
    if (j < 0 || j >= rooms.length) return;
    [rooms[i], rooms[j]] = [rooms[j], rooms[i]]; this._setRooms(rooms);
  }

  _render() {
    const rooms = this._rooms();
    const root = this.shadowRoot;
    const haveForm = !!customElements.get('ha-form');
    const struct = `${haveForm}|${rooms.length}`;
    if (this._struct !== struct) { this._build(rooms, haveForm); this._struct = struct; }
    this._update(rooms);
  }

  _build(rooms, haveForm) {
    const root = this.shadowRoot; this._forms = [];
    root.innerHTML = `<style>
      :host{display:block}
      .room{border:1px solid var(--divider-color,#8884);border-radius:12px;padding:12px;margin:12px 0}
      .rh{display:flex;align-items:center;gap:8px;margin-bottom:8px;font-weight:600}
      .rh span{flex:1}
      button{font:inherit;cursor:pointer;border:1px solid var(--divider-color,#8884);background:var(--card-background-color,transparent);color:var(--primary-text-color,inherit);border-radius:8px;padding:4px 10px}
      button:disabled{opacity:.4;cursor:default}
      button.add{width:100%;padding:10px;margin-top:4px}
      .note{margin:8px 0;font-size:12px;color:var(--secondary-text-color,#888)}
      h4{margin:16px 0 4px}
    </style>`;
    if (!haveForm) {
      const m = document.createElement('div'); m.className = 'note';
      m.textContent = 'Der grafische Editor konnte nicht geladen werden. Bitte den YAML-Editor verwenden.';
      root.appendChild(m);
      customElements.whenDefined('ha-form').then(() => { this._struct = null; this._render(); });
      return;
    }
    const mk = (schema, onChange) => {
      const f = document.createElement('ha-form');
      f.schema = schema; f.computeLabel = (s) => ED_LABELS[s.name] || s.name;
      f.addEventListener('value-changed', (e) => { e.stopPropagation(); onChange(e.detail.value); });
      if (this._hass) f.hass = this._hass;
      this._forms.push(f); return f;
    };
    const gh = document.createElement('h4'); gh.textContent = 'Allgemein'; root.appendChild(gh);
    root.appendChild(mk(ED_GENERAL, (v) => this._onGeneral(v)));
    const rh = document.createElement('h4'); rh.textContent = 'Räume'; root.appendChild(rh);
    rooms.forEach((r, i) => {
      const box = document.createElement('div'); box.className = 'room';
      const head = document.createElement('div'); head.className = 'rh';
      head.innerHTML = `<span>Raum ${i + 1}</span><button data-a="up" aria-label="Nach oben">↑</button><button data-a="down" aria-label="Nach unten">↓</button><button data-a="del" aria-label="Raum entfernen">✕</button>`;
      head.querySelector('[data-a=up]').disabled = i === 0;
      head.querySelector('[data-a=down]').disabled = i === rooms.length - 1;
      head.querySelector('[data-a=up]').addEventListener('click', () => this._move(i, -1));
      head.querySelector('[data-a=down]').addEventListener('click', () => this._move(i, 1));
      head.querySelector('[data-a=del]').addEventListener('click', () => this._setRooms(this._rooms().filter((_, k) => k !== i)));
      box.appendChild(head);
      box.appendChild(mk(ED_ROOM, (v) => this._onRoom(i, v)));
      if (Array.isArray(r.hints) && r.hints.length) {
        const n = document.createElement('div'); n.className = 'note';
        n.textContent = `${r.hints.length} Hinweis(e) (hints) bleiben erhalten und werden im YAML-Editor gepflegt.`; box.appendChild(n);
      }
      root.appendChild(box);
    });
    const add = document.createElement('button'); add.className = 'add'; add.textContent = '+ Raum hinzufügen';
    add.addEventListener('click', () => this._setRooms([...this._rooms(), {}]));
    root.appendChild(add);
  }

  _update(rooms) {
    if (!this._forms.length) return;
    const g = this._cfg;
    this._forms[0].data = { style: g.style === 'hud' ? 'hud' : 'standard', send_delay: g.send_delay ?? 3, away_text: g.away_text || '' };
    rooms.forEach((r, i) => { const f = this._forms[i + 1]; if (f) f.data = { entity: r.entity || '', name: r.name || '', window: r.window || '', shower: r.shower || '' }; });
  }
}

if (!customElements.get('homematic-heating-card-editor')) {
  customElements.define('homematic-heating-card-editor', HomematicHeatingCardEditor);
}

if (!customElements.get('homematic-heating-card')) {
  customElements.define('homematic-heating-card', HomematicHeatingCard);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: 'homematic-heating-card', name: 'Homematic Heating Card', description: 'Temperatur regeln, Wochenplan und Raumübersicht in einer Karte (Homematic IP Local).' });
  console.info(`%c HOMEMATIC-HEATING-CARD %c ${JHK_VERSION} `, 'background:#ff7a3d;color:#fff;font-weight:700', 'background:#333;color:#fff');
}
