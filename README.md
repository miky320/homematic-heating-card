# Homematic Heating Card

> **🇩🇪 Privatprojekt – bitte lesen**
> Das ist ein Hobbyprojekt. Ich entwickle nur, wenn ich Zeit habe. Es gibt **keinen Support, keine Zeitzusagen und keine Garantie.** Getestet habe ich die Karte ausschließlich an meiner eigenen Anlage (Home Assistant, Homematic IP Local, Thermostate HmIP-eTRV). Die Nutzung erfolgt **auf eigene Verantwortung**. Mach vor dem Einbau ein Backup deiner Dashboard-Konfiguration. Fehlerberichte sind willkommen, Antworten können aber dauern.
>
> **🇬🇧 Private project – please read**
> This is a hobby project. I work on it when I have time. There is **no support, no promised timelines and no warranty.** I have only tested it on my own setup (Home Assistant, Homematic IP Local, HmIP-eTRV thermostats). Use it **at your own risk**. Back up your dashboard configuration before installing. Bug reports are welcome, but replies may take a while.

<p align="center">
  <img src="images/rules.png" width="260" alt="Rules / Regeln">
  <img src="images/hint.png" width="260" alt="Hint / Hinweis">
  <img src="images/schedule.png" width="260" alt="Weekly schedule / Wochenplan">
</p>
<p align="center">
  <img src="images/hud-rules.png" width="260" alt="HUD style, rules">
  <img src="images/hud-schedule.png" width="260" alt="HUD style, schedule">
</p>

*Screenshots with example data (HUD style: `style: hud`).*

<p align="center">
  <img src="images/editor.png" width="320" alt="Visual editor / Visueller Editor">
</p>

*Visual editor (dark theme), example data. Rendered with a stand-in for Home Assistant's form fields, so the real editor looks slightly different. / Visueller Editor (dunkles Design), Beispieldaten. Mit einem Nachbau der Home-Assistant-Eingabefelder erzeugt, der echte Editor sieht etwas anders aus.*

---

## Deutsch

Eine Lovelace-Karte für Home Assistant, mit der du Heizkörper-Thermostate der Integration **Homematic(IP) Local** in einer Karte bedienst: Temperatur regeln, Wochenplan bearbeiten und alle Räume im Überblick.

### Funktionen
- **Raumkacheln** mit Ist- und Solltemperatur, Zustand und Symbolen (🔥 heizt, 🪟 Fenster offen, 🚿 Duschphase, 🏠 abwesend). Bei mehr als drei Räumen scrollbar.
- **Regeln:** Solltemperatur mit −/+ und Regler (wird kurz nach der letzten Änderung gesendet), Modi Auto · Manuell · Boost · Aus (Boost nochmal antippen beendet ihn), „Heute“-Zeitleiste, Klartext-Hinweise bei Absenkungen.
- **Wochenplan:** Zeitleisten Mo–So, Zeiträume und Temperaturen bearbeiten, Tage und Räume kopieren, Profile P1–P6, alles in einem Funkbefehl senden (`homematicip_local.set_schedule_profile`). **Ändern geht nur mit einem Admin-Konto** (Vorgabe von Home Assistant für diese Aktion); andere Benutzer sehen den Plan schreibgeschützt.
- **Visueller Editor:** Räume, Stil, Sendeverzögerung und Abwesenheitstext lassen sich im Dashboard-Editor einstellen, ohne YAML. Hinweise (`hints`) bearbeitest du weiterhin im YAML; sie bleiben beim Speichern erhalten.
- Stil „Glas“ (Standard) oder optional `hud`.
- Die Oberfläche ist derzeit **nur auf Deutsch**.

### Voraussetzungen
- Home Assistant mit der Integration **Homematic(IP) Local**
- `climate`-Entitäten mit dem Attribut `schedule_data` (für den Wochenplan)

### Installation (HACS)
1. HACS öffnen und nach **Homematic Heating Card** suchen.
2. Installieren bzw. herunterladen und den Browser-Cache leeren (Strg+Umschalt+R).
3. Im Dashboard-Editor „Karte hinzufügen“ → „Homematic Heating Card“ wählen (oder YAML verwenden).

Wird die Karte (noch) nicht gefunden, kann sie als benutzerdefiniertes Repository eingetragen werden: HACS → Menü (⋮) → **Benutzerdefinierte Repositories** → `https://github.com/miky320/homematic-heating-card`, Kategorie **Dashboard**.

### Beispiel
```yaml
type: custom:homematic-heating-card
rooms:
  - entity: climate.wohnzimmer
    name: Wohnzimmer
    window: binary_sensor.fenster_wohnzimmer      # optional
  - entity: climate.bad
    name: Bad
    shower: input_boolean.dusche_aktiv            # optional
    hints:                                        # optional, erster Treffer gewinnt
      - entity: input_boolean.bad_fenster_offen
        state: "on"
        icon: "🪟"
        short: Fenster offen
        text: Abgesenkt, weil ein Fenster offen ist.
away_text: "Abgesenkt auf {t}°, weil niemand zu Hause ist."   # optional
send_delay: 3                                     # Sekunden, optional
style: standard                                   # standard | hud, optional
```

---

## English

A Lovelace card for Home Assistant to control radiator thermostats of the **Homematic(IP) Local** integration in a single card: set the temperature, edit the weekly schedule and see all rooms at a glance.

### Features
- **Room tiles** with actual and target temperature, state and symbols (🔥 heating, 🪟 window open, 🚿 shower phase, 🏠 away). Scrollable with more than three rooms.
- **Rules:** target temperature with −/+ and slider (sent shortly after the last change), modes Auto · Manual · Boost · Off (tap Boost again to end it), "Today" timeline, plain-text hints for setbacks.
- **Weekly schedule:** timelines Mon–Sun, edit periods and temperatures, copy days and rooms, profiles P1–P6, send everything in one radio command (`homematicip_local.set_schedule_profile`). **Changing schedules requires an admin account** (Home Assistant restricts this action); other users see the schedule read-only.
- **Visual editor:** set rooms, style, send delay and away text in the dashboard editor, no YAML needed. Hints (`hints`) are still edited in YAML; they are preserved when saving.
- "Glass" style (default) or optional `hud`.
- The user interface is currently **German only**.

### Requirements
- Home Assistant with the **Homematic(IP) Local** integration
- `climate` entities with a `schedule_data` attribute (for the weekly schedule)

### Installation (HACS)
1. Open HACS and search for **Homematic Heating Card**.
2. Install / download it and hard-reload your browser (Ctrl+Shift+R).
3. In the dashboard editor choose "Add card" → "Homematic Heating Card" (or use YAML).

If it is not found (yet), add it as a custom repository: HACS → menu (⋮) → **Custom repositories** → `https://github.com/miky320/homematic-heating-card`, category **Dashboard**.

### Example
Only `type` and `rooms` (with `entity`) are required; everything else is optional.

```yaml
type: custom:homematic-heating-card
rooms:
  - entity: climate.wohnzimmer
    name: Living room
    window: binary_sensor.fenster_wohnzimmer      # optional: window contact
  - entity: climate.bad
    name: Bathroom
    shower: input_boolean.dusche_aktiv            # optional: shows the shower symbol
    hints:                                        # optional, first match wins
      - entity: input_boolean.bad_fenster_offen
        state: "on"
        icon: "🪟"
        short: Window open
        text: Lowered because a window is open.
away_text: "Lowered to {t}° because nobody is home."   # optional
send_delay: 3                                     # seconds before sending, optional
style: standard                                   # standard | hud, optional
```

Note: the card's own texts (tiles, buttons, default hints) are German; only the texts you set yourself (`name`, `short`, `text`, `away_text`) can be in any language.

---

## License / Lizenz
MIT – see [LICENSE](LICENSE).
