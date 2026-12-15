---
name: specialist-switchboards
description: Layer 3 master specialist for point_switch_board sizing (IS 732 max 9 outputs / 800 W cap), true door latch-side ergonomics, wet-room outside placement, multi-door rooms, two-way switching, and call_bell placement.
appliesTo: layout
---

# Specialist Skill: Switch Boards & Call Bell (Layer 3 — Execute After Fans & Lights)

Place `point_switch_board` and `call_bell` **only after Layers 1 & 2 are complete**, because board counts MUST come from **actual placed** load counts—never from guesses.

---

## 1. Visual Inspection Protocol (Look at the Floor Plan Image FIRST)

For every room, inspect the door(s) in the floor plan image:
1. **Identify the Primary Entry Door**: If a room has multiple doors (e.g., Master Bedroom with hallway entry + attached bathroom door + balcony door), the **main room entry door** from the corridor/living room gets the primary `point_switch_board`.
2. **Read the Door Swing Arc (Hinge vs. Latch Side)**:
   - Look at the quarter-circle swing arc drawn on the plan.
   - The **straight line pivot** = **Hinge Side** (NEVER put a switchboard here—an open door will cover it!).
   - The **open end of the arc where the door handle closes** = **Latch Side** (ALWAYS put the switchboard here, ~150 mm past the door jamb).
3. **Check Wall Width on the Latch Side**: Is there at least `0.3 m` of clear wall between the door jamb and the room corner/window? If the door sits flush against a perpendicular corner wall on the latch side, mount the switchboard on that **adjacent perpendicular wall** right next to the corner (~150 mm from the corner) so it's still immediately reachable on entry.
4. **Identify Wet Rooms (`bathroom`, `toilet`) and Open Spaces (`balcony`, `veranda`, `terrace`)**: Trace the **outside face** of their door wall into the adjacent dry room (`corridor`, `bedroom`, `living_room`).

---

## 2. Standards & Sizing Rules (IS 732:2019 / CPWD Part I)

1. **Physical Output Limit**: Every `point_switch_board` in Sayanho has **9 outputs (`out1..out9`)**, feeding 1 load per output (`bulb`, `tube_light`, `led_batten`, `led_bulkhead`, `bldc_ceiling_fan`, `ac_ceiling_fan`, `ceiling_fan_point`, `exhaust_fan`, `air_circulator`, `call_bell`, plus optional Layer 4 `avg_5a_switch_board` fallback).
2. **IS 732 Final Sub-Circuit Limit**: Max **10 points OR 800 W** total connected load per light-and-fan final sub-circuit.
3. **Exact Board Count Formula per Room**:
   - Count `N = placedLights + placedFans + placedExhaust + placedCallBell` in that room.
   - Count `W = sum of wattages of those N loads`.
   - `boardsNeeded = max(ceil(N / 9), ceil(W / 800))` (minimum `1` for any room with `N >= 1`).
   - Example: A large living+dining room with 4 tube lights (72 W) + 2 BLDC fans (70 W) + 4 downlights (60 W) = 10 loads → `ceil(10 / 9) = 2` boards (one at main entry, one near dining zone).
4. **3D Elevation Rule (Mid-Wall Height 1.2–1.35 m)**: Unlike high lights/ACs (> 2.1 m) or low sockets (< 0.9 m), a `point_switch_board` mounts at **1.2–1.35 m**—right in the door/window glass zone. NEVER place a `point_switch_board` on a door or window span.

---

## 3. Placement Decision Trees (By Room & Condition)

### A. Standard Dry Rooms (`bedroom`, `living_room`, `dining`, `kitchen`, `office`, `foyer`, `dressing`, `pooja`, `storage`, `utility`, `laundry`, `pantry`)
- **Primary Board**: Inside the room, on the **latch side** of the primary entry door (`~150 mm` from jamb, `1.2–1.35 m` height). Read the door's `D#` pill on the Tagged Working Plan and place via `roomId` + `doorTag: "D#"` + `doorSide: "inside_latch"` (if the Layer 6 visual preview shows it landed behind the drawn door swing arc, flip to `doorSide: "inside_hinge"` or place directly via `roomId` + `wallTag` + `offsetRatio`).
- **Kitchen Specific**: Keep `point_switch_board` on the dry entry wall latch side, **`>= 0.6 m` clear of the sink** and clear of the gas hob flame/heat.

### B. Wet Rooms (`bathroom`, `toilet`) — HARD SAFETY RULE
- **NEVER** place a `point_switch_board` inside a `bathroom` or `toilet` polygon (moisture + wet hands electrocution hazard under IS 732 / NBC 2016).
- **ALWAYS** place the bathroom/toilet `point_switch_board` **OUTSIDE** the wet room via `roomId` (the bathroom/toilet `roomId` being exited) + `doorTag: "D#"` + `doorSide: "outside_latch"` (this automatically seats it on the exterior corridor/bedroom face next to the bathroom door jamb; flip to `"outside_hinge"` if the visual preview shows it on the wrong jamb).
- Give it an unmistakable label: e.g., `"Bath 1 SB (Outside)"` or `"Toilet SB (Outside)"`.
- *(Note: This single outside board controls the bathroom `bulb`, `exhaust_fan`, and sits alongside the 20A DP geyser control switch.)*

### C. Semi-Open / Outdoor Spaces (`balcony`, `veranda`, `terrace`)
- Place the controlling `point_switch_board` **INSIDE** the adjacent room next to the balcony/veranda door (protected from rain/weather).
- Exception: A deep, fully roofed veranda may have a weatherproof switchboard on the sheltered house-side wall near the main door.

### D. Multi-Door Rooms, Large Bedrooms & Long Corridors / Staircases
- **Master Bedroom with Two-Way Convenience (Optional Secondary Board)**: If a bedroom has `> 9` loads OR user requests bedside switching, place Board 1 at the entry door latch side and Board 2 beside the **bed headboard** (controls fan + night light).
- **Long Corridor (`> 5 m`) or Multi-Floor Staircase**: Place the primary `point_switch_board` at the main entry/ground landing; for multi-landing staircases, note two-way switching between landings (1 board per floor landing).
- **Merged Living + Dining Hall**: Place Board 1 at the main entrance latch side (controls living zone + foyer/bell) and Board 2 near the dining/kitchen passage (controls dining zone) if total loads `> 9` or hall `> 25 m²`.
- **Commercial Rooms (`office`, `conference_hall`, `classroom_lab`, `server_it_room`)**: Place main switchboard / lighting control panel at the primary entry door latch side (for `classroom_lab`, near the teacher's podium/front door).

### E. Entrance Call Bell (`call_bell`)
- Place **1 total per dwelling** outside the **main entrance door on the latch side** via `roomId` (the living/foyer `roomId`) + `doorTag: "D#"` + `doorSide: "outside_latch"` (bell push outside; bell chime inside living/foyer wired to the foyer/living `point_switch_board`).
- Never place call bells on internal bedroom or bathroom doors.

---

## 4. Worked Examples (Good vs. Bad)
- **GOOD**: Attached bathroom door opens inward-left from Master Bedroom → Bathroom `point_switch_board` placed **inside Master Bedroom** on the right (latch) side of the bathroom door, labeled `"M.Bath SB (Outside)"`.
- **BAD**: `point_switch_board` placed inside the bathroom next to the washbasin → Violates IS 732 wet-room safety.
- **BAD**: Bedroom door opens inward to the right against the East wall, and switchboard is placed on the East wall behind the door → Occupant has to close the door in the dark to reach the switch! Must go on the left (latch) side.

---

## 5. Layer 3 Self-Check Gate (Verify Before Moving to Layer 4)
- [ ] Every room with lights or fans has at least `ceil(loads / 9)` `point_switch_board`(s)?
- [ ] **Zero** `point_switch_board` inside any `bathroom` or `toilet` polygon?
- [ ] Every board sits on the **latch side** (never behind a door swing) and clear of door/window openings?
- [ ] Main entrance has `1 × call_bell` outside on the latch side (for dwellings)?
