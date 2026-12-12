---
name: load-placement
description: Compact Indian residential electrical placement guide — quantities, positions, boundary wall rules, door-latch conventions, fan sweeps, wet-zone clearances, and validation gates. Load during Phase 1–3 of the design workflow.
appliesTo: layout
---

# Load Placement Rules — Indian Residential Electrical Design

Defaults match CPWD General Specifications & IS 732:2019 (user instructions override defaults). Always compute quantities from `areaSqm` returned by `layout_get_plan_geometry`; flag uncalibrated plans (`scale` fallback 50 px/m) or disagreements with drawing text.

## Absolute Rules (Hard Constraints)

1. **All residential lights go on walls, NEVER the ceiling** (`tube_light`, `bulb` -> `purpose: "wall"`, except false ceilings / commercial rooms using `cpwd-commercial-systems` LED grids). Ceiling is reserved for ceiling fans (`purpose: "ceiling"`).
2. **`ac_point` and `exhaust_fan` go on boundary (external) walls ONLY** (`purpose: "external_wall"` verified via `isExternal` & drawing outline/windows). If a room has no external wall, place closest to perimeter/shaft and flag explicitly — never leave a partition-wall placement unflagged.
3. **Never pass manual `rotation`** for wall-mounted items (`tube_light`, `bulb`, switch boards, `ac_point`, `geyser_point`); auto-seating aligns them flush facing into the served room (`bulb` perpendicular, `tube_light` parallel).
4. **Clear wall spans only**: never center a switch board or DB over a door or window span.
5. **Wet rooms**: bathroom/toilet `point_switch_board` goes **OUTSIDE** next to the door latch side; **0** `avg_5a_switch_board` in wet rooms/balconies/corridors/staircases/parking.

## Component Reference Tables

### Lighting (`tube_light` wall parallel, `bulb` wall bracket perpendicular)
- `bedroom`: 1 `tube_light` (<=12 m2, opposite bed) / 2 (>12 m2, bed + opposite wall)
- `living_room`: 2 `tube_light` (<=15 m2, opposite long walls) / 3 (>15 m2)
- `kitchen`, `pantry`, `laundry`, `dressing`: 1–2 `tube_light` (above counter / mirror wall; 0.6 m clear of sink)
- `dining`: 1–2 `tube_light` near dining table wall
- `office`: 2 `tube_light` (<=12 m2) / 3 (>12 m2)
- `bathroom` / `toilet`: 1 `bulb` (wall above door or facing WC; off exhaust wall segment)
- `corridor`: 1 `bulb` (<=6 m2) / 2 (>6 m2), longest wall
- `balcony`, `veranda`, `terrace`: 1 `bulb` per ~4 m on house-side sheltered wall (never open parapet)
- `foyer`: 1 `tube_light`/`bulb` facing entry + 1 porch `bulb`
- `staircase`: 1 `bulb` per landing; `storage`/`utility`/`pooja`: 1 `bulb` facing entry door; `parking`: 1 `tube_light` per bay

### Fans (Place FIRST in each room)
- **Ceiling fans** (`bldc_ceiling_fan` 35W BEE 5-Star preferred, `ac_ceiling_fan` 52W, `ceiling_fan_point`): `purpose: "ceiling"`, 1200 mm blade sweep clear of walls/doors/windows, placed at inscribed-rectangle center (or furniture offset when image shows bed/sofa).
  - Counts: `bedroom` 1 (2 if >20 m2); `living_room`/furnished hall 1 (2 if >22 m2); `dining` 1; `office` 1; roofed `veranda` 1 (0 if open); **0** in `kitchen`, `bathroom`, `toilet`, `corridor`, `staircase`, `balcony`, `terrace`, `pantry`, `laundry`, `dressing`, `storage`, `utility`, `pooja`, `foyer`, `parking`.
  - **Multi-fan / merged polygons**: place symmetrically along long axis (1/4 & 3/4, etc.); for merged living+dining+office polygons use `round(habitableArea / 13)` fans (excluding corridors) and explain zones.
- **`air_circulator` (`Wall Fan`, 55–85W)**: `purpose: "wall"` in workshops, corridors, semi-open verandas, kitchens where ceiling sweep conflicts.
- **`pedestal_fan` (60–85W)**: floor-standing portable circulator near desks/task zones.
- **`exhaust_fan` (40W)**: 1 mandatory in `bathroom`, `toilet`, `kitchen` via `purpose: "external_wall"` (near window/cooking zone, separate segment from geyser/light); 0 elsewhere.

### Switch Boards, Sockets & Dedicated Appliances
- **`point_switch_board`** (`purpose: "beside_door"`, max 9 outputs): 1 per room with lights/fans on the **latch side** (~15 cm from opening frame, NEVER hinge side). For `bathroom`/`toilet`, place on outside corridor/bedroom wall. `balcony`: inside adjacent room near door.
- **`avg_5a_switch_board`** (`purpose: "wall"`): 1 in `bedroom` (bedside headboard low), `living_room` (TV wall opposite sofa; +1 if combined dining), `kitchen` (above counter >=0.6 m from sink, 1.0–1.2 m high), `dining` (near table), `office` (1–2 at desk), `pooja` (low side wall), `dressing` (mirror wall); 0 in wet/transit/outdoor rooms unless requested.
- **`ac_point`**: 1 in `bedroom`, `living_room`, `office` (optional `dining`); `purpose: "external_wall"` ONLY, opposite door / headboard wall in bedrooms / near window in living room.
- **`geyser_point`**: 1 in `bathroom` (`purpose: "wall"` near shower zone, away from exhaust fan); `toilet`/`kitchen` only if requested.
- **`call_bell`**: 1 total per dwelling outside main entrance door on latch side.
- **Distribution & Source** (size via `board-sizing` skill): `spn_db` on central corridor longest clear wall; `htpn_db` & `source` near main entrance/service riser.

## Execution Protocol & Validation Checklist

1. Call `layout_get_plan_geometry` first; confirm `isExternal` walls, door swings (hinge -> latch), furniture zones.
2. Call `layout_suggest_positions_batch` across rooms, then place per room with `layout_place_components` (fan -> lights -> exhaust -> switch board -> 5A -> AC -> geyser). Use contextual labels (`"M.Bed Fan"`, `"Kitchen Exhaust"`, `"Toilet 1 Light"`).
3. Run `layout_validate` and inspect every `placementWarning`, `quantityNote`, and `geometryNote` — fix all floating wall fittings, door-span overlaps, sweep collisions, and partition-wall ACs/exhausts before proceeding to `layout_build_sld`.
