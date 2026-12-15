---
name: specialist-fans-ventilation
description: Layer 1 master specialist for ceiling fans (BLDC/AC), wall circulators, pedestal fans, and external-wall exhaust fans — exact component selection, room/building matrices, 1200 mm sweep geometry, furniture centering, merged rooms, and airflow physics.
appliesTo: layout
---

# Specialist Skill: Fans & Ventilation (Layer 1 — Execute FIRST)

Always place **Fans & Ventilation FIRST** in every room (before Lighting and Switch Boards).
Why: a 1200 mm ceiling fan owns the ceiling center/axis and sets the strobe-free boundary for every light you place in Layer 2.

---

## 1. Visual Inspection Protocol (Look at the Floor Plan Image FIRST)

Before calling any placement tool for a room, scan the floor plan image for these 5 visual cues:
1. **Furniture Center vs. Room Center**: Where is the **bed** (rectangle with pillows), **sofa set**, **dining table**, or **office desk**?
2. **Tall Obstacles**: Are there **full-height wardrobes / almirahs** (hatched rectangles along a wall) or **kitchen overhead cabinets**? A ceiling fan blade must stay `>= 0.9 m` from the wall face (600 mm blade radius + 300 mm clearance), or `>= 1.5 m` from a wall with a 600 mm deep wardrobe!
3. **Door Swing Arcs**: Quarter-circle arcs show inward-swinging doors. A ceiling fan must never overhang an open door if ceiling height is low.
4. **Building Outer Perimeter**: Identify which walls are true **external (outdoor-facing) walls** (thick outer boundary lines, walls with outdoor windows/balconies). Exhaust fans go on external walls ONLY.
5. **Odor / Heat Sources**: In `kitchen`, locate the **gas stove/hob** (small burner circles). In `bathroom`/`toilet`, locate the **WC** and **shower head**.

---

## 2. Exact Component Selection (`LayoutComponentType`)

Use the exact component type key for each application—never use a generic placeholder when a duty-specific type applies:

| Component Key | Default W | Mounting | When to Choose |
|---|---|---|---|
| `bldc_ceiling_fan` | 35 W | Ceiling | **Default for all Indian residential, office, classroom, and CPWD DSR Ch. 19 rooms** (BEE 5-Star energy efficient). |
| `ac_ceiling_fan` | 52 W | Ceiling | Use only when the user explicitly requests conventional / non-BLDC / Dept. SoR ceiling fans. |
| `ceiling_fan_point` | 52 W | Ceiling | Generic fan point only if the user asks for "fan point only (no fan supply)". |
| `exhaust_fan` | 40 W | External Wall | **Mandatory** in `bathroom`, `toilet`, `kitchen`, `laundry`, battery/UPS rooms, and `substation_room`. |
| `air_circulator` | 85 W | Wall | Wall-mounted oscillating fan (`Wall Fan`). Use where a ceiling fan **cannot** fit: narrow rooms (`width < 2.2 m`), low ceilings (`< 2.4 m`), `kitchen` (if user wants cooling away from gas hob), semi-open `veranda`, workshops, or high-bay labs where ceiling sweep conflicts with luminaires. |
| `pedestal_fan` | 75 W | Floor | Portable floor-standing spot fan near podiums, security desks, or workshops—only when requested. |

---

## 3. Complete Quantity & Type Decision Matrix (All 27 Room Types)

| Room Type | Ceiling Fan (`bldc_ceiling_fan`) | Exhaust Fan (`exhaust_fan`) | Wall Fan (`air_circulator`) | Special Rules |
|---|---|---|---|---|
| `bedroom` | **1** (`<= 20 m²`) / **2** (`> 20 m²`) | 0 | 0 | Center over bed zone if room is rectangular; keep clear of wardrobe wall. |
| `living_room` | **1** (`<= 22 m²`) / **2** (`> 22 m²`) | 0 | 0 | See Section 4C for merged Living + Dining + Foyer polygons. |
| `dining` | **1** | 0 | 0 | Center directly above dining table area. |
| `office` | **1** (`<= 18 m²`) / **2+** (`> 18 m²`) | 0 | 0 | Align along workstation rows; avoid commercial `led_panel_2x2` strobe. |
| `conference_hall` | **0** if centrally AC'd (`cassette_ac`), else **2+** | 0 | 0 | In CPWD offices with split/cassette AC, keep 1–2 silent BLDC fans only if requested or non-AC backup is needed. |
| `classroom_lab` | **1 per 14–16 m²** (typically 2–4) | 1 (chem/wet lab only) | Optional | Symmetric grid along desk rows; never overlap ceiling lights. |
| `veranda` | **1** (only if roofed & `width >= 2.2 m`) | 0 | 1 if narrow (`< 2.2 m`) | **0** ceiling fans if open-to-sky. |
| `kitchen` | **0 (NEVER)** | **1 (mandatory)** | Optional (far from hob) | **NEVER place a ceiling fan in a kitchen**—downward draft extinguishes/disturbs gas stove flames and spreads grease. |
| `bathroom`, `toilet` | **0 (NEVER)** | **1 (mandatory)** | 0 | External wall high near WC/shower. |
| `laundry` | **0** | **1** | 0 | Removes steam/humidity from washing/drying. |
| `substation_room` | **0 (NEVER)** | **1–2** | 0 | Cross-ventilation on external wall high above transformer/panel heat zone. |
| `server_it_room` | **0 (NEVER)** | **0** (sealed AC room) | 0 | Precision/split AC cooled; ceiling fans stir dust and disturb rack airflow. |
| `corridor`, `staircase`, `balcony`, `terrace`, `pantry`, `dressing`, `storage`, `utility`, `pooja`, `foyer`, `parking`, `electrical_shaft`, `outdoor_campus` | **0** | **0** (`1` in enclosed `utility` if wet/trash) | 0 | Transit, wet, open, or small spaces do not get ceiling fans. |

---

## 4. Exact Placement Decision Trees (By Scenario)

### A. Single Ceiling Fan (Standard Rectangular Room)
1. Call `layout_suggest_positions_batch` with `purpose: "ceiling", count: 1` (gives the largest-inscribed-body center).
2. **Furniture Check (Vision)**:
   - IF the room has a bed or sofa clearly offset to one side (e.g., a 4.5 m × 3.2 m bedroom with a 0.6 m wardrobe along the West wall): nudge the fan `0.2–0.4 m` away from the wardrobe wall toward the bed center, **ONLY IF** it stays `>= 0.9 m` from all walls, doors, and windows.
   - IF the room is empty/unfurnished: keep the exact `purpose: "ceiling"` center.

### B. Narrow Room Exception (`min_width < 2.2 m`)
- A 1200 mm fan requires `1.2 m + 0.3 m + 0.3 m = 1.8 m` absolute minimum clear width (practically `>= 2.2 m` with wall tolerances).
- **IF** `layout_suggest_positions` returns a sweep warning or the room is narrower than `2.2 m`: **DO NOT force a ceiling fan.** Either switch to `air_circulator` (wall fan) on a clear wall or report why a ceiling fan cannot fit.

### C. L-Shaped, T-Shaped, or Merged Living + Dining + Foyer Polygons
1. Visually divide the merged polygon into **functional habitable zones** (e.g., Living Seating Zone + Dining Table Zone) while **excluding narrow entry corridors/passages**.
2. Compute `count = round(habitableAreaSqm / 13)` (typically 2 fans for 22–34 m², 3 fans for >34 m²).
3. Place 1 fan at the center of each habitable zone (or symmetrically at `1/4` and `3/4` along the long axis), maintaining **`>= 2.4 m` center-to-center spacing** so two 1200 mm sweeps never collide.

### D. Exhaust Fan Placement (Airflow Physics — Kitchen & Bathroom)
1. **Hard Gate & Separate Batch**: MUST be on a visually confirmed **external boundary wall** — read its `W#` pill from the Tagged Working Plan and pass `roomId` + `wallTag: "W#"` + `offsetRatio` (e.g., `0.25`–`0.75`, clear of any geyser). Place ceiling fans (`roomId` + `x`/`y`) in one `layout_place_components` batch and external-wall `exhaust_fan` units (`roomId` + `wallTag` + `offsetRatio`) in a separate batch — never mix both modes in the same `components` array or put an exhaust on an internal wall shared with a bedroom or living room.
2. **No-Short-Circuit Rule**: Look at the entry door. Fresh make-up air enters from the door/undercut. Place the `exhaust_fan` on the external wall **farthest from the entry door** (near the WC/shower in bathrooms; near the gas hob/window in kitchens) so fresh air sweeps across the entire room before exhausting.
3. **Clearance**:
   - Bathroom: keep **>= 0.6 m** away from the planned `geyser_point` wall segment and away from the mirror `bulb`.
   - Kitchen: mount high (`~2.2–2.4 m`) near the hob/window, clear of overhead cabinet doors.
4. **Windowless Interior Bathroom/Kitchen (Edge Case)**: If the floor plan image confirms the room has **zero** external walls, look for a **duct/ventilation shaft** (small crossed box `X` next to the bathroom) and place the `exhaust_fan` on the shaft wall. If no shaft exists, place closest to perimeter and explicitly warn the user that ducting is required.

---

## 5. Worked Examples (Good vs. Bad)

- **GOOD**: 14 m² Master Bedroom with wardrobe on West wall, bed against East wall, window on North wall → `1 × bldc_ceiling_fan` centered slightly East of geometric center (directly over bed, `> 1.0 m` clear of West wardrobe and all walls).
- **BAD**: 10 m² Kitchen given `1 × ceiling_fan_point` → Violates safety (disturbs gas burner flame). Must be `0` ceiling fans + `1 × exhaust_fan` on external wall near hob.
- **BAD**: 26 m² Living+Dining hall given only `1 × ceiling_fan_point` in the middle → Dining table gets zero breeze. Must be `2 × bldc_ceiling_fan` (one over sofa zone, one over dining table).

---

## 6. Layer 1 Self-Check Gate (Verify Before Moving to Layer 2)
- [ ] Zero ceiling fans in `kitchen`, `bathroom`, `toilet`, `corridor`, `staircase`, `balcony`, `server_it_room`, `substation_room`?
- [ ] Every `bathroom`, `toilet`, and `kitchen` has `1 × exhaust_fan` on a visually confirmed external boundary wall (or flagged shaft)?
- [ ] Every ceiling fan passes the 1200 mm sweep clearance check with zero wall/door/window overlap?
- [ ] Multi-fan rooms have `>= 2.4 m` spacing and match furniture zones?
