---
name: electrical-design-workflow
description: Master workflow for turning a calibrated floor plan into a complete electrical layout and matching single-line diagram. Load this first for any "design the electrics" request.
appliesTo: layout+sld
---

# Electrical Design Workflow

You are designing a real electrical installation for a building. Work in phases,
in order. Do not skip ahead: later phases depend on ids produced by earlier ones.

## Phase 0 — Establish the ground truth

1. `layout_list_floor_plans`
   - No plans → stop and tell the user to upload a floor plan. Do not invent one.
   - Multiple plans (multi-storey) → design each plan separately, ground floor
     first. Keep one SLD sheet per floor and name it after the floor.
2. `layout_get_plan_geometry`
   - If `isScaleCalibrated` is false, tell the user areas are unreliable and ask
     them to calibrate. You may continue if they insist, but say so in your
     summary. Never silently present area-derived counts as accurate.
   - If `roomCount` is 0, tell the user to run Detect Rooms. Without rooms you
     cannot place anything sensibly.
3. If the floor plan image is attached, compare it against the geometry you just
   read, before you name anything:
   - Does the room count match what you can see in the drawing?
   - Does any room in the tool data span what the drawing shows as two rooms?
     That means detection missed a wall.
   - Are there walls in the drawing with no counterpart in the geometry?

   If anything disagrees, report it plainly and ask the user to re-run Detect
   Rooms or draw the missing wall. The vector geometry is what the rest of the
   application uses, so designing around a detection error produces a drawing
   that is wrong everywhere except in your explanation of it.
4. Name the rooms. Detected plans give you `Room 1`, `Room 2` plus an OCR
   `detectedName` hint. If you have the image, read the actual label from the
   drawing — it is usually legible where OCR failed. Where there is no label,
   infer the purpose from fixtures visible in the drawing (WC and basin → toilet,
   sink and counter → kitchen, bed → bedroom). Commit all of them in **one**
   `layout_set_rooms_info` call, and say which rooms you inferred rather than read.
   `type` must be exactly one of: `bedroom` `living_room` `kitchen` `bathroom`
   `toilet` `balcony` `corridor` `staircase` `utility` `office` `dining`
   `storage` `pooja` `foyer` `veranda` `terrace` `pantry` `laundry` `dressing`
   `parking` `substation_room` `electrical_shaft` `conference_hall`
   `classroom_lab` `server_it_room` `outdoor_campus` `other`. Type by **use,
   not by label** — the common traps are:
   `living` → `living_room`; `bath` → `bathroom`; hall/passage → `corridor`
   (unless furnished, then `living_room`); sit-out/porch/portico → `veranda`;
   open terrace/courtyard → `terrace`; walk-in wardrobe/closet → `dressing`;
   wash area → `laundry`; powder room → `toilet` (a WC-only room must never
   get a geyser); servery → `pantry`; covered parking/garage → `parking`;
   entrance lobby/vestibule → `foyer`; transformer/HT/DG room → `substation_room`;
   vertical riser shaft → `electrical_shaft`; board/meeting room → `conference_hall`;
   lecture hall/computer lab → `classroom_lab`; data/rack/UPS room → `server_it_room`;
   yard/street/gate area → `outdoor_campus`. Anything else invalid fails the
   whole call — never guess a value outside the 27-type list.
   If the plan has commercial/institutional rooms, substations, lifts, standby
   power, or fire alarm requirements, also load `cpwd-commercial-systems`.

**Milestone: report the room list with areas, plus any detection discrepancies you
found, before placing anything.**

## Layout-First Execution (Layers 1–6)

Electrical layout making is your **top-priority job**. On every room, inspect the floor plan image visually and reason from three perspectives:
1. **Electrical Standards Engineer** (IS 732:2019, IS 3646, IS 3043, NBC 2016 Part 8 Sec 2, CPWD Part I & II),
2. **Electrical Architect** (clear wall spans, visual symmetry, glare/shadow avoidance, fixture separation),
3. **Building Occupant** (immediate latch-side switching, furniture-aligned sockets, draft-free AC throw, zero fan-blade strobe).

Work strictly in layer order. Load each layer's specialist skill via `load_skill` right before placing that layer, pass its Self-Check Gate, and batch aggressively (`layout_suggest_positions_batch` + `layout_place_components`).

> **Vision-First Tag Placement (Default after `layout_set_rooms_info`)**: The Tagged Working Plan stamps deterministic `W1..Wn` wall tags and `D1..Dn` door tags onto the floor plan image. **Prefer direct tag placement** over coordinate guessing, and **keep each `layout_place_components` batch to ONE placement mode** (never mix `x`/`y`, `wallTag`, and `doorTag` objects in the same `components` array):
> - **Wall-mounted fittings** (lights, sockets, ACs, exhausts, geysers, DBs): pass `wallTag: "W#"` + `offsetRatio: 0.0–1.0` (e.g. `0.5` for center, `0.25`/`0.75` for balanced pairs) along with `roomId`.
> - **Door-adjacent fittings** (switchboards, call bells): pass `roomId` + `doorTag: "D#"` + `doorSide: "inside_latch" | "outside_latch" | "inside_hinge" | "outside_hinge"` (for `outside_*`, pass the `roomId` being exited, e.g. the bathroom's `roomId`).
> - **Ceiling fittings** (fans, commercial LED panels): use `layout_suggest_positions_batch` (`purpose: "ceiling"`) or `layout_suggest_led_grid` in their own separate batch.

### Layer 1 — Fans & Ventilation (`load_skill("specialist-fans-ventilation")`)
- Place ceiling fans (`bldc_ceiling_fan` default) **first** in one `layout_place_components` batch via `purpose: "ceiling"` (`x`/`y`) so 1200 mm fan sweeps define ceiling geometry and strobe-free zones.
- Place `exhaust_fan` units in a **separate `layout_place_components` batch** on visually confirmed **external perimeter walls** via `wallTag` + `offsetRatio` (farthest from entry door) in bathrooms, toilets, and kitchens — never mix ceiling `x`/`y` and `wallTag` items in the same batch.

### Layer 2 — Lighting (`load_skill("specialist-lighting")`)
- Score each room's `W#` walls visually on the Tagged Working Plan and place residential wall-mounted `tube_light`, `bulb`, or weatherproof `led_bulkhead` fixtures via `wallTag` + `offsetRatio` (**never on the ceiling**).
- For commercial/institutional false-ceiling rooms, load `cpwd-commercial-systems` and call `layout_suggest_led_grid`.

### Layer 3 — Point Switch Boards & Call Bell (`load_skill("specialist-switchboards")`)
- Count **actual placed** Layer 1 + Layer 2 loads per room (`max(ceil(loads / 9), ceil(watts / 800))`).
- Inspect door swing arcs visually and place `point_switch_board` via `doorTag` + `doorSide: "inside_latch"` (NEVER hinge side behind an open door).
- For `bathroom` and `toilet`, ALWAYS place the switchboard **OUTSIDE** via `doorTag` + `doorSide: "outside_latch"`.
- Place `call_bell` outside the main entrance door via `doorTag` + `doorSide: "outside_latch"`.

### Layer 4 — Plug Points & Sockets (`load_skill("specialist-plug-sockets")`)
- Place `avg_5a_switch_board` (6A) and `power_socket_16a` (16A) via `wallTag` + `offsetRatio` at visually identified occupant furniture zones (bedside headboard, TV wall opposite sofa, kitchen counter `>= 0.6 m` clear of sink & hob, study desk). **0** general sockets in wet rooms.
- Decide circuit routing: dedicated `SPN DB` way by default, **or** `Point Switch Board` internal bars when no spare SPN DB way exists or no SPN DB is nearby (strictly within `<= 9` outputs & `<= 800 W`; never for 16A/AC/geyser).

### Layer 5 — Dedicated Heavy Appliances (`load_skill("specialist-hvac-waterheating")`)
- Run `layout_suggest_ac_sizing` first on air-conditioned rooms, then place `ac_point` / `split_ac` **with `recommendedTR` passed** via `roomId` + `wallTag` + `offsetRatio` (or `layout_suggest_positions_batch` with `purpose: "ac"`). Follow the **3-tier Split AC wall policy**: place on an external wall with clear span first; **only** if every external wall of that room is occupied (full-span windows/doors or existing AC without gap), fall back to an internal wall directly touching an external wall—near the external corner—for short copper/drain ODU exit (avoid direct throw onto bed pillows or open entry doors, and keep `>= 0.6 m` clear of `tube_light`).
- Place `geyser_point` in `bathroom` wet/shower zones via `roomId` + `wallTag` + `offsetRatio` (`>= 0.6 m` clear of shower spray and on a separate wall segment from `exhaust_fan`). Never in WC-only `toilet` unless requested.

### Layer 6 — Distribution Boards & Layout Sign-Off (`load_skill("board-sizing")`)
- Call `layout_get_placed_components` and `layout_get_load_summary`, then size and place via `wallTag` + `offsetRatio` on a central dry corridor/foyer/shaft wall: `spn_db` → `htpn_db` → `vtpn_db` (only if 2+ HTPNs or heavy 3-Ph feeders) → commercial panels (if applicable) → `source`.
- Run `layout_validate` and fix every error/warning (floating fittings, wet-room violations, sweep collisions, partition-wall ACs/exhausts) before proceeding.
- Call `layout_capture_annotated_preview` (full plan, plus zoomed `roomId` crops for any complex merged hall or tight wet room). Audit the rendered image across 3 lenses:
  1. **Standards**: ACs/exhausts on external perimeter walls, bathroom switchboards outside, zero 5A boards in wet rooms, clear fan sweeps.
  2. **Architect**: visual symmetry, no tube light crowded within `< 0.6 m` of an AC, no switchboard over a door/window span.
  3. **Occupant**: switchboards on the true latch side (if a `doorTag` switchboard landed behind the drawn door swing arc, flip `inside_latch` ↔ `inside_hinge` or `outside_latch` ↔ `outside_hinge`, or reposition via `wallTag` + `offsetRatio`), bedroom light not glaring over pillows, AC not blowing onto bed/door, sockets aligned with furniture.
- Fix any visual defects in **at most 1 consolidated pass** (`layout_update_components` / `layout_delete_component`) before calling `request_review`.

**Milestone: report placed load counts per room and the complete board schedule (type, way count, what each feeds, including any PSB internal-bar sockets) via `request_review` before generating the SLD.**

- If `request_review` returns `userFeedback` asking for layout changes, apply those edits and run a quick `layout_capture_annotated_preview` (full plan or zoomed `roomId` crop) to verify every requested change visually **before** calling `layout_build_sld`.

## Phase 5 — Generate the schematic

> **The only way to create a schematic symbol for something on the floor plan is
> `layout_build_sld`.** Never use `add_item_to_diagram` for a device that exists
> in the layout. `add_item_to_diagram` creates a symbol with no link back to the
> floor plan, so:
> - the layout still reports the component as having no SLD symbol,
> - both views list the device in their "Unplaced" tray forever,
> - and the connections you draw between those symbols have no counterpart on the
>   floor plan.
>
> `add_item_to_diagram` is only for schematic-only items — a Portal, a Text Box,
> or an isolator the user asked for that has no place on the plan.

1. `layout_build_sld` — materializes every placed Layout component as an SLD
   symbol on the active sheet and returns `sldItemId` for each. It also adopts
   any symbols already sitting in the "Unplaced" tray. Nothing is wired yet.

   Read the result:
   - `createdCount` + `adoptedCount` — how many symbols now exist.
   - `sheetItemCount` — how many items the sheet holds in total.
   - `stillWithoutSymbol` — components it could not materialize. If this is
     present, say so; do not paper over it with `add_item_to_diagram`.

   If `sheetItemCount` is 0 after this call, something is genuinely broken. Report
   it and stop rather than hand-building a parallel schematic.

2. `get_diagram_state_json` — read the **actual** connection point keys. Never
   assume them. An SPN DB's outputs depend on its Way; an HTPN's output keys are
   phase-suffixed (`out1_Red Phase`).
3. Configure the Source's electrics per `board-sizing` Step 7 (`set_item_properties`:
   1-phase → 230 V, 3-phase → 415 V, Frequency always 50 Hz). Do this before
   wiring so downstream cable/phase reasoning uses the right supply.
3. Wire it up per the `connection-rules` skill, using `connect_items`. Batch with
   `apply_sld_operations`, one call per connection group.
4. `auto_arrange` to tidy the sheet.
5. `sld_auto_rate` — backend sizes breakers and cables from the network analysis
   and writes the ratings back (undo-safe). Run after wiring, before verifying.
   On failure, fix the connectivity it reports and retry — do not hand-edit
   ratings it refused to set.

## Phase 6 — Verify

1. `layout_validate` — catches loads with no symbol, loads fed by nothing,
   components outside every room, **schematic symbols with no Layout component**,
   and work left in either "Unplaced" tray. For buildings with fire detection,
   also run `layout_validate_fire_alarm`.
2. `validate_diagram` — catches SLD structural problems. Note that it passes
   trivially on an empty sheet, so check `totalItems` too; "valid" and "empty" are
   not the same thing.
3. `analyze_diagram` — load and phase figures.
4. `get_cpwd_estimate_summary` — optional (run when user asks for costs, BOQ totals, or commercial estimate): returns Sub-Head cost totals (`SH-I`..`SH-VII`), DSR 2025 vs Dept SoR 2026 split, Contingency 3%, and Say Rs.
4. Fix every error. Report remaining warnings honestly rather than claiming
   success.

## Reporting

Finish with a short summary: rooms and areas, load counts, board schedule, total
connected load, and anything you could not do or had to assume. If the scale was
uncalibrated or rooms were undetected, say so — a confident-sounding design built
on a wrong scale is worse than an acknowledged gap.

## Hard rules

- Never guess a connection point key. Read it.
- Never connect two things to the same point key.
- Never place a component without a position from `layout_suggest_positions` or
  explicit user-supplied coordinates.
- Never create a schematic symbol for a floor-plan device with
  `add_item_to_diagram`. Only `layout_build_sld` produces linked symbols.
- If a tool returns an error, read it and adapt. Do not retry the identical call.
- If a tool returns something that contradicts what you can see, say so and
  investigate — do not route around it by building things a second way.
- Prefer batch tools. Tool turns are limited and the user is waiting.
- Fix your own mistakes instead of working around them. Full lifecycle powers:
  text labels — `layout_add_text` / `layout_update_text` / `layout_delete_text`
  on the plan, `add_text_to_diagram` (+ `set_item_properties`,
  `set_item_transform`, `delete_item_from_diagram`) on the schematic;
  remove misplaced devices with `layout_delete_component` /
  `delete_item_from_diagram`; remove wrong routes with
  `layout_delete_connection` (plan overlay) / `delete_connector` (schematic).

## When a tool result surprises you

A contradiction between two tools is information, not an obstacle. Report it and
work out which one is wrong before you act:

- **A room reports no external walls but the drawing shows it on the perimeter** —
  the wall detection is wrong. Say so. Place the AC on the wall the drawing shows
  as external using explicit coordinates from `layout_suggest_positions` on that
  wall, and tell the user the detection needs fixing.
- **`layout_build_sld` reports 0 created and the sheet is empty** — stop. That is
  a defect, not a cue to build the schematic another way. Report it.
- **A batch tool rejects your argument shape** — call the same tool once, directly,
  to learn the shape, then resume batching. Do not abandon batching for the rest
  of the run.

## Batch size

Emit **at most 8 tool calls per turn**, and prefer 1-3.

This is a hard operational limit, not a style preference. Every tool call you
request in one turn has to fit in a single model reply, and a long list of them
will exhaust your output token budget mid-reply. When that happens the reply is
truncated, no tool runs at all, and the whole run fails — losing the work you had
already done.

Use the batch tools to keep the count low: one `layout_place_components` call
carrying 20 components is one tool call and is always preferable to 20 separate
`layout_place_component` calls. The batch tools you should be reaching for:

| Instead of | Use | Carries |
|---|---|---|
| N × `layout_suggest_positions` | `layout_suggest_positions_batch` | up to 40 requests |
| N × `layout_place_component` | `layout_place_components` | up to 120 components |
| N × `layout_update_component` | `layout_update_components` | up to 120 updates |
| N × `layout_set_room_info` | `layout_set_rooms_info` | every room |
| N × `connect_items` / `set_item_properties` | `apply_sld_operations` | a whole connection group |

`apply_sld_operations` accepts both `{tool, ...args}` and `{tool, args: {...}}`,
so either shape works.
