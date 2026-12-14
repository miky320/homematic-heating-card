# Changelog

## 1.2.1

Fixes from the HACS review.

- Security: hint icons, humidity, the thermostat's target temperature and the profile names are now escaped (or converted to numbers) before they are put into the page. Markup in one of these values can no longer run as HTML on the dashboard.
- A schedule profile that is missing or incomplete (Homematic(IP) Local returns an empty profile without an error when it has no data) is now treated as not loaded: the card says so, and editing and sending are disabled. Before, it was shown as 18° all day and could overwrite the other days when an administrator sent a change. The profile selector stays available so you can switch to a profile that can be read.
- A target temperature picked while the previous one is still being sent is no longer lost.

## 1.2.0

- Users without an admin account now see the weekly schedule read-only, with a note: Home Assistant only allows administrators to change schedules, so saving used to fail with "Unauthorized". Changing the target temperature and mode is not affected by this restriction.
- Weekly schedule: temperatures of short periods are shown above the bar, and the base temperature is shown in the gaps
- Tap "Boost" again to end boost early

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
