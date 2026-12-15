---
name: specialist-lighting
description: Layer 2 master specialist for residential wall-mounted lights, commercial LED grids, outdoor/wet bulkheads, and lighting controls — IS 3646 lux, deterministic wall-scoring rubric, glare/shadow avoidance, and fan-strobe rules.
appliesTo: layout
---

# Specialist Skill: Lighting (Layer 2 — Execute After Fans)

Place lighting **immediately after Layer 1 (Fans)** so every fixture coordinates with ceiling fan sweeps, natural daylight windows, doors, wardrobes, and furniture visible in the floor plan image.

---

## 1. Visual Inspection Protocol (Look at the Floor Plan Image FIRST)

For every room, visually check these 6 items before choosing a single light position:
1. **Window Walls**: Mark every wall containing a window or glass balcony door.
2. **Door Wall & Swing**: Mark the door span and which way the door leaf swings open.
3. **Wardrobes / Tall Cabinets**: Mark walls with full-height wardrobes (hatched rectangles) or kitchen upper cabinets—do NOT bury a tube light behind a wardrobe.
4. **Bed / Sofa / Desk / Counter / Mirror**: Identify where the occupant lies down (bed headboard), sits (sofa/desk), cooks (kitchen counter + sink), or grooms (bathroom/dressing mirror).
5. **Ceiling Fan Positions (from Layer 1)**: Ensure lights will not sit where spinning 1200 mm fan blades cast rhythmic shadows onto desks, tables, or counters.
6. **Planned AC Wall**: Note the external wall where Layer 5's `ac_point` will likely go—leave **>= 0.6 m** clear separation on that wall.

---

## 2. Exact Component Selection (`LayoutComponentType`)

Choose the exact fixture matching the building type and ceiling condition:

| Component Key | Default W | Mounting | Best Application |
|---|---|---|---|
| `tube_light` | 18 W | **Wall** (parallel) | **Default residential main light** (4 ft LED batten/tube on wall) for `bedroom`, `living_room`, `dining`, `kitchen`, `office`, `dressing`, `parking`. |
| `bulb` | 9 W | **Wall** (perpendicular) | **Default residential compact light** for `bathroom`, `toilet`, `corridor`, `staircase`, `storage`, `utility`, `pooja`, `foyer`, `balcony`, `veranda`. |
| `led_bulkhead` | 15 W | **Wall** (IP65 weatherproof) | Prefer over `bulb` for **exposed/wet/outdoor** locations (`balcony`, `terrace`, `veranda`, `staircase`, `parking`, basement, outdoor entry porch) when CPWD/commercial specs apply. |
| `led_batten` | 20 W | **Wall** | Commercial/institutional utility areas (`corridor`, `staircase`, `storage`, `parking`, `electrical_shaft`, `substation_room`). |
| `led_panel_2x2` | 36 W | **Ceiling** (grid) | **Commercial/institutional false-ceiling rooms** (`office`, `conference_hall`, `classroom_lab`, `server_it_room`) — ALWAYS size with `layout_suggest_led_grid`. |
| `led_downlight` | 15 W | **Ceiling** (recessed) | False-ceiling residential living rooms, foyers, executive cabins, or corridors **only when false ceiling is specified**. |
| `led_street_light` / `led_flood_light` | 72 W / 150 W | Exterior / Pole | `outdoor_campus`, driveway, gate, yard security lighting. |
| `occupancy_sensor` / `daylight_sensor` / `lighting_timer` | 5 W | Ceiling / Wall | Commercial energy saving: `occupancy_sensor` in corridors/toilets/conference halls; `daylight_sensor` near office windows; `lighting_timer` for outdoor/porch lights. |

### Hard Mounting Rules (NEVER Violate)
1. **Residential rooms without false ceilings**: ALL `tube_light` and `bulb` fixtures MUST be **wall-mounted — NEVER ceiling-mounted**. Pick the highest-scoring `W#` wall from the Tagged Working Plan and place via `roomId` + `wallTag: "W#"` + `offsetRatio` (e.g., `0.5` for a centered single light, `0.3` and `0.7` for a balanced pair). Ceiling is reserved for ceiling fans.
2. **Never pass manual `rotation`** for wall-mounted lights. Auto-seating aligns `tube_light` parallel and `bulb` perpendicular facing into the served room.
3. **3D Elevation Rule on 2D Plans**: Wall-mounted lights (`tube_light`, `bulb`, `led_batten`) sit at **2.2–2.5 m (above the 2.1 m window/door lintel)**, so placing them over a window or door span on a 2D plan IS valid (especially kitchen lights above a counter window, bathroom bulbs above the door, or compact bedrooms). Solid unbroken walls are a mild preference only to avoid curtain-rod clashes.

---

## 3. Complete Quantity & Lux Matrix (IS 3646 / CPWD Part I)

| Room Type | IS 3646 Target Lux | Residential Default | Commercial / False-Ceiling Option |
|---|---|---|---|
| `bedroom` | 100 lux | `1 × tube_light` (`<= 12 m²`) / `2 × tube_light` (`> 12 m²`) | Add `led_downlight` grid only if false ceiling requested |
| `living_room` | 150 lux | `2 × tube_light` (`<= 15 m²`) / `3 × tube_light` (`> 15 m²`) | `led_downlight` perimeter + wall lights if false ceiling |
| `dining` | 150 lux | `1 × tube_light` (`<= 10 m²`) / `2 × tube_light` (`> 10 m²`) | Centered on wall nearest dining table |
| `kitchen` | 200 lux | `1 × tube_light` (`<= 8 m²`) / `2 × tube_light` (`> 8 m²`) | Task light directly on main counter wall |
| `pantry`, `laundry` | 150 lux | `1 × tube_light` | Clear of sink/washing splash |
| `dressing` | 200 lux | `1 × tube_light` | Mounted on mirror/vanity wall |
| `bathroom`, `toilet` | 100 lux | `1 × bulb` (or `led_bulkhead` IP65) | Above door or vanity mirror; NEVER over shower head |
| `office` | 300 lux | `2 × tube_light` (`<= 12 m²`) / `3` (`> 12 m²`) | Call `layout_suggest_led_grid` (`led_panel_2x2`) |
| `conference_hall` | 350 lux | — | Call `layout_suggest_led_grid` (`led_panel_2x2`); keep `>= 1.2 m` clear of projector/TV screen wall |
| `classroom_lab` | 400 lux | — | Call `layout_suggest_led_grid` (`led_panel_2x2`); add 1 dedicated board-wash `led_batten` above chalkboard/whiteboard |
| `server_it_room` | 400 lux | — | Call `layout_suggest_led_grid` (`led_panel_2x2`) aligned over hot/cold aisles (not blocked by rack tops) |
| `corridor` | 75 lux | `1 × bulb` (`<= 6 m²`) / `2 × bulb` (`> 6 m²`) | `led_batten` every 3.5–4.5 m along longest continuous wall |
| `staircase` | 100 lux | `1 × bulb` (or `led_bulkhead`) per landing | High on landing wall, glare-free looking down steps |
| `balcony`, `veranda`, `terrace` | 50–75 lux | `1 × bulb` (or `led_bulkhead`) per ~4 m | **House-side sheltered wall ONLY** — NEVER open parapet |
| `foyer` | 150 lux | `1 × tube_light`/`bulb` inside + `1 × bulb` porch | Facing entry door |
| `storage`, `utility`, `pooja` | 100–150 lux | `1 × bulb` | Facing entry door (in `pooja`, keep clear of diya/incense heat directly below) |
| `parking` | 50 lux | `1 × tube_light` / `led_batten` per car bay | Along structural wall/pillar clear of car doors |
| `substation_room`, `electrical_shaft` | 150–250 lux | `led_batten` (2+ in substation for front & rear of panels) | Clear of HT busbars/cable trays |

---

## 4. Deterministic Wall-Selection Scoring Rubric (For Single & Multi-Light Rooms)

### Case A — Placing **1 `tube_light`** in a Room (e.g., Bedroom `<= 12 m²`, Small Study, Small Dining)
Score every wall of the room visually using this exact table, and pick the **highest-scoring wall**:

| Visual Feature of Wall | Score Adjustment | Reason |
|---|---|---|
| Wall has an unbroken clear span `>= 1.8 m` | **+4** | Fits a 1.2 m (4 ft) tube light cleanly with margins |
| Wall is **perpendicular to the window wall** | **+3** | Throws even cross-room light without window backlighting glare |
| Wall is the **bed headboard wall** (bedrooms) | **+3** | High wall mount (~2.2 m) lights the whole room without shining straight into a lying person's eyes |
| Wall is **opposite the entry door** | **+1** | Welcoming visual focal illumination on entry |
| Wall has a **window** (above 2.1 m lintel) | **-1 (VALID FALLBACK)** | Valid above window lintel (especially kitchen counter windows or compact bedrooms); solid wall mildly preferred for curtain clearance |
| Wall has a **full-height wardrobe/almirah** | **-5 (REJECT)** | Wardrobe blocks light output |
| Wall has the **entry door taking >40% of span** | **-3** | Crowded, poor light distribution |
| Wall is the **planned AC external wall** with tight span | **-2** | Avoids crowding the AC indoor unit (if unavoidable, offset `>= 0.6 m` from AC) |

**Tie-breaker**: Pick the **longest uninterrupted clear wall** away from the window.

### Case B — Placing **2 `tube_light`** Fixtures (`bedroom > 12 m²`, `living_room <= 15 m²`, `office <= 12 m²`)
1. Place on **two opposite clear long walls** (symmetry + eliminates shadows from any direction).
2. In a master bedroom: **Wall 1 = headboard wall**, **Wall 2 = opposite TV/study wall** (staggered `>= 0.6 m` from the AC).
3. In a living room: **Wall 1 = sofa-back wall**, **Wall 2 = opposite TV/media wall** (avoid direct glare reflection on the TV screen by offsetting slightly high or to the sides of the TV center).

### Case C — Placing **3+ `tube_light`** Fixtures (`living_room > 15 m²`, Merged Living + Dining)
- Distribute by functional zone: e.g., **2 opposite lights in the Living seating zone + 1 light on the Dining table wall** (never cluster all 3 on one wall).

### Case D — Task & Wet Rooms (Shadow-Free Geometry)
1. **Kitchen**: Mount `tube_light` on the **main countertop wall** (or on both legs of an L-shaped counter if `> 8 m²`), at least **`>= 0.6 m` horizontally clear of the sink** and clear of stove chimney ducting. Why: a light behind the cook casts their body shadow onto the chopping board!
2. **Dressing Room**: Mount `tube_light` on the **mirror/vanity wall** (not behind the user).
3. **Bathroom / Toilet**: Mount `bulb` (or `led_bulkhead`) on the wall **above the entry door** OR **above the washbasin mirror**. NEVER directly over the shower head, and on a **different wall segment** from `exhaust_fan` and `geyser_point`.
4. **Balcony / Veranda / Terrace**: Mount strictly on the **sheltered house-side wall** (under roof overhang) — NEVER on the outer open parapet railing.
5. **Conference Hall / Classroom**: Keep front-row ceiling panels or wall lights `>= 1.2 m` away from the projection screen so the projected image isn't washed out; never mount a bare tube light directly facing seated viewers at eye level.

---

## 5. Fan-Strobe & Cross-Layer Clearance Rules
- **Fan-Strobe Avoidance**: If using ceiling `led_panel_2x2` or `led_downlight` in a room that ALSO has a ceiling fan (Layer 1), place ceiling lights **outside the 600 mm fan blade radius** (`>= 0.9 m` from the fan hub) so spinning blades never chop the light beam into strobe flicker.
- **AC Separation**: Keep wall `tube_light` **>= 0.6 m** away from any `ac_point` / `split_ac` on the same wall.

---

## 6. Worked Examples (Good vs. Bad)
- **GOOD**: 11 m² Bedroom (Window on North, Door on South, Wardrobe on West, Bed headboard on East) → Wall scores: East (+4+3+3 = +10) beats North (-1) → `1 × tube_light` on **East (headboard) wall**. (If East also had a wardrobe, mounting above the North window lintel is a valid fallback.)
- **GOOD**: Kitchen where main counter runs under the North window → `1 × tube_light` mounted above the North window lintel lights the counter with zero body shadow.
- **BAD**: Kitchen `tube_light` placed on the empty wall opposite the cooking counter → Cook's body blocks the light and casts a dark shadow on the counter.

---

## 7. Layer 2 Self-Check Gate (Verify Before Moving to Layer 3)
- [ ] Every residential `tube_light` and `bulb` is wall-mounted (zero floating ceiling bulbs/tubes)?
- [ ] Zero lights placed on open balcony parapets or blocked behind wardrobes (above-window-lintel / above-door-lintel is valid when appropriate)?
- [ ] Every kitchen/dressing light sits on the counter/mirror wall (shadow-free, `>= 0.6 m` from sink)?
- [ ] Every bathroom/toilet `bulb` is off the exhaust/geyser wall segment?
- [ ] All commercial ceiling LED grids are clear of ceiling fan blade sweeps (`>= 0.9 m` from fan hub)?
