# Changelog

## 1.1.1

Maintenance release, no change to the card's behaviour.

- Added the HACS validation workflow (`hacs/action`)
- README: screenshot of the visual editor

## 1.1.0

- Visual editor: the card can now be added and configured in the dashboard editor (rooms, style, send delay, away text) without writing YAML
- Rooms can be added, removed and reordered in the editor; the card offers a starter configuration with the first `climate` entity found
- `hints` and any other keys are kept when saving from the editor (hints are still edited in YAML)
- No change to the card's behaviour or to existing YAML configurations

## 1.0.0

First public version.

- Room tiles with actual and target temperature, status and symbols
- Rules view: target temperature with -/+ and slider (sent after a short delay), modes Auto / Manual / Boost / Off, "Today" timeline, plain-text hints
- Weekly schedule view: timelines Mon–Sun, edit periods and temperatures, copy days and rooms, profiles P1–P6, send in one command (`homematicip_local.set_schedule_profile`)
- Glass style (default) and optional `hud` style
- User interface text is German only
