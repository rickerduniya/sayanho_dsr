---
name: cpwd-commercial-systems
description: CPWD DSR 2025 & IS 3646 commercial/institutional design rules: lumen-method LED grids (layout_suggest_led_grid), AC tonnage sizing (layout_suggest_ac_sizing), substation/DG/UPS/APFC/Lifts, IS 2189 Fire Alarm, and CPWD BOQ estimate summary.
appliesTo: layout+sld
---

# CPWD Commercial, Institutional & Substation Systems Skill

Load this skill whenever the building includes commercial/institutional spaces (`conference_hall`, `classroom_lab`, `server_it_room`, `substation_room`, `electrical_shaft`, `outdoor_campus`), addressable lighting/HVAC sizing, standby power (`DG Set`, `UPS`, `APFC Panel`, `VCB Panel`, `Transformer`, `Lifts`), fire detection (`IS 2189`), or CPWD DSR 2025 cost estimation.

---

## 1. CPWD Illumination & Lumen Grid (`layout_suggest_led_grid`)

Do **not** guess luminaire counts in commercial rooms. Call `layout_suggest_led_grid` with `roomId` and `fixtureType`:
- **`led_panel_2x2`** (`36W`, recessed/ceiling grid): `office` (`300 lux`), `conference_hall` (`350 lux`), `classroom_lab` & `server_it_room` (`400 lux`).
- **`led_batten_4ft`** (`20W`): `corridor`, `staircase`, `storage`, `utility`, `parking`, `electrical_shaft`, `substation_room`.
- **`led_downlight`** (`12W–18W`): `foyer`, false-ceiling cabins, executive waiting areas.

Place every returned grid point with `layout_place_components` — ceiling LED grids sit inside the room polygon without `purpose: "wall"`. Keep ceiling panels `>= 0.9 m` clear of any Layer 1 ceiling fan hub to prevent blade-strobe flicker (see `specialist-lighting`).

---

## 2. Energy-Efficient & Duty-Specific Fans

Use exact SLD / Layout items rather than generic placeholders:
- **`bldc_ceiling_fan` (`BLDC Fan`, 35W)** — CPWD DSR Ch. 19 preferred default for offices, classrooms, bedrooms, living/dining areas. Ceiling-mounted; subject to the 1200 mm blade sweep check.
- **`ac_ceiling_fan` (`Ceiling Fan`, 52–75W)** — Dept. SoR conventional ceiling fan when specified.
- **`exhaust_fan` (`Exhaust Fan`, 40–65W)** — Mandatory on external boundary walls for `bathroom`, `toilet`, `kitchen`, `laundry`, battery/UPS rooms, and `substation_room`.
- **`air_circulator` (`Wall Fan`, 55–85W)** — Wall-mounted oscillating air circulator (`purpose: "wall"`) for workshops, corridors, high-bay labs, semi-open verandas, and kitchens where ceiling sweep interferes with luminaires.
- **`pedestal_fan` (`Pedestal Fan`, 60–85W)** — Floor-standing portable/spot air circulator placed near task zones or podiums.

---

## 3. Unitary HVAC & Lifts (`layout_suggest_ac_sizing`)

- Call `layout_suggest_ac_sizing` per air-conditioned room (`bedroom`, `office`, `conference_hall`, `classroom_lab`, `server_it_room`, `living_room`).
- Use `split_ac` for 1.0–2.0 TR single-phase rooms (`external_wall`) and 3-phase `cassette_ac` / heavy unitary HVAC when recommended `TR >= 2.5` or central hall cooling is needed.
- **Lifts (`Lifts`)**: Dedicated 3-phase (`415 V`) passenger/goods lift machine feeder direct from `LT Cubical Panel` or `VTPN` (never off `SPN DB` or `HTPN`).

---

## 4. Substation, Rising Mains & Power Quality Architecture

Typical CPWD commercial / multi-storey chain:
1. **HT Intake & Transformation**: `VCB Panel` (11 kV) → `Transformer` (with `Earthing`) → `LT Cubical Panel` / `Main Switch`.
2. **Standby Power**: `DG Set` → `Change Over Switch` (415 V TPN/FP interlock) → `LT Cubical Panel` / Main Switch; feeds essential DBs, `Lifts`, emergency lighting, `UPS`, and `FACP`.
3. **Power Factor Compensation**: Connect `APFC Panel` (~20–30% kVAR of inductive/motor kVA) from a dedicated `LT Cubical Panel` outgoing way.
4. **Vertical & Floor Distribution**: `Rising Mains` (`electrical_shaft`, up to 4 tap-offs) or `Busbar Chamber` → per-floor `VTPN` / `HTPN` / `SPN DB`.
5. **Clean Power**: `UPS` (`1-phase` up to 5 kVA for domestic/small IT; `3-phase` ≥ 10 kVA for `server_it_room`, labs, critical workstations).
6. **Containment, Earthing & Protection (IS 3043 / CPWD DSR Ch. 5)**:
   - **System (Neutral) Earthing**: Wire `Transformer (earth_neutral)` and `DG Set (earth_neutral)` directly to dedicated neutral `Earthing` stations (`Copper Plate 600x600x3mm` + `25x5mm Cu Strip`, min 2 pits).
   - **Body (Protective) Earthing**: Every panel/DB (`VCB Panel`, `LT Cubical Panel`, `VTPN`, `HTPN`, `SPN DB`, `Busbar Chamber`, `Main Switch`, `Change Over Switch`, `APFC Panel`, `UPS`, `Rising Mains`, `Transformer`, `DG Set`) has dual side earth terminals (`earth_left`, `earth_right`). Bond them with GI/Copper strips or 6 SWG GI wire (`materialType: "Earthing"`) directly to `Earthing` pits, loop-connected, or via **`Earth Busbar`** (`earth_tap*` → `earth_out1`/`earth_out2` → `Earthing`).
   - `Cable Tray` (`perforated`/`ladder`), `Lightning Conductor` (roof LPS → `Earthing`), and `Pole Erection` for `outdoor_campus`.

---

## 5. Addressable Fire Detection & Alarm — IS 2189 (`layout_validate_fire_alarm`)

When FDA coverage is requested or for commercial/institutional buildings:
- **`facp`** (Fire Alarm Control Panel): 1 near main entrance `foyer`, security room, or `substation_room` (fed via essential/UPS 230 V circuit).
- **`smoke_detector`** (Optical, 7.5 m radius): habitable rooms, `office`, `conference_hall`, `classroom_lab`, `server_it_room`, `corridor`.
- **`heat_detector`** (ROR / fixed temp, 5.3 m radius): `kitchen`, `substation_room`, DG enclosure (where steam/dust would trigger optical smoke).
- **`mcp`** & **`hooter_strobe`**: beside exit doors / `staircase` landings.
- Run **`layout_validate_fire_alarm`** after placing FDA devices to confirm zero uncovered required rooms.

---

## 6. Cost & BOQ Verification (`get_cpwd_estimate_summary`)

After `layout_build_sld`, wiring (`apply_sld_operations`), `sld_auto_rate`, and `validate_diagram`, call **`get_cpwd_estimate_summary`** whenever the user asks for costs, BOQ totals, DSR vs Dept SoR splits, or a complete commercial proposal. Report Sub-Head totals (`SH-I` to `SH-VII`), Contingency %, Grand Total, and **Say Rs.** accurately from the tool output.
