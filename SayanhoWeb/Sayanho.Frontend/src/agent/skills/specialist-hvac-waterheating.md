---
name: specialist-hvac-waterheating
description: Layer 5 master specialist for dedicated heavy appliances — ac_point / split_ac / window_ac / cassette_ac (external wall, drainage, comfort throw, tonnage) and geyser_point (bathroom wet-zone clearance, plumbing separation, dry-zone control).
appliesTo: layout
---

# Specialist Skill: AC & Geyser Points (Layer 5 — Dedicated Power Circuits)

AC and Geyser points are **dedicated high-current circuits**—they **NEVER** connect to a `Point Switch Board` or `SPN DB`. Each takes its own dedicated breaker way directly from an `HTPN` (or 3-phase `VTPN` / `LT Cubical Panel` for 3-phase `cassette_ac`).

---

## 1. Visual Inspection Protocol (Look at the Floor Plan Image FIRST)

Before placing any AC or Geyser, scan the floor plan image for:
1. **True External Perimeter Walls**: Identify every wall facing outdoors (where an outdoor condenser unit can mount and copper piping + gravity condensate drain can exit cleanly).
2. **Bed Headboard & Pillows (Bedrooms)**: Locate where people's heads rest—never aim AC throw directly down onto pillows!
3. **Entry Door Location**: Never aim AC throw straight at the open entry door (short-circuits cold air out into the corridor).
4. **Windows & 3D Elevation**: Split ACs (`ac_point`, `split_ac`) mount high at **2.2–2.5 m (above the 2.1 m window lintel)**—placing them above a window span on an external wall IS completely valid in Indian construction (just note curtain-rod clearance). `window_ac` mounts directly in the window opening.
5. **Already-Placed Layer 2 `tube_light` and Layer 1 `exhaust_fan`**: Leave `>= 0.6 m` clearance from `tube_light` (for ACs) and `>= 0.6 m` separation from `exhaust_fan` (for geysers).
6. **Bathroom Shower / Tap Plumbing Wall**: Identify the wet shower corner vs. the dry vanity/door wall.

---

## 2. Air Conditioning (`ac_point`, `split_ac`, `window_ac`, `cassette_ac`)

### A. Exact Component Selection & Tonnage Guide

| Component Key | Default W | Phase | Mounting | When to Choose |
|---|---|---|---|---|
| `ac_point` | 1600 W | 1-Phase | External Wall | **Default residential AC power point** (20A/25A metal-clad industrial socket + starter/MCB) when only electrical point wiring is specified. |
| `split_ac` | 1600 W | 1-Phase | External Wall | Use for 1.0–2.0 TR rooms when AC equipment supply/tonnage is specified (call `layout_suggest_ac_sizing`). |
| `window_ac` | 1600 W | 1-Phase | External Wall (window cutout) | Only when the user or drawing explicitly specifies a window AC sleeve. |
| `cassette_ac` | 3200 W | 3-Phase | **Ceiling** (center) | Commercial halls, `conference_hall`, `classroom_lab`, large `office`, or rooms where `layout_suggest_ac_sizing` recommends `>= 2.5 TR`. Fed from 3-phase `VTPN` / `LT Cubical Panel` (never 1-Ph SPN DB). |

**Quick Residential Tonnage Reference** (use `layout_suggest_ac_sizing` for commercial/exact heat load):
- `<= 12 m²` (~130 sq ft): `1.0 TR` (1-Ph)
- `12–18 m²` (~130–195 sq ft): `1.5 TR` (1-Ph)
- `18–26 m²` (~195–280 sq ft): `2.0 TR` (1-Ph)
- `> 26 m²` or high-occupancy commercial: `2 × 1.5/2.0 TR split_ac` OR 3-phase `cassette_ac`.

### B. Rooms That Get AC
- **Standard**: `bedroom` (1), `living_room` (1; 2 if `> 28 m²`), `office` (1+), `conference_hall`, `classroom_lab` (if AC'd), `server_it_room` (**2** redundant split ACs for N+1 server cooling!).
- **Optional**: `dining` (only if separate from AC'd living room or requested).
- **NEVER**: `kitchen`, `bathroom`, `toilet`, `corridor`, `staircase`, `balcony`, `veranda`, `terrace`, `storage`, `utility`, `laundry`, `parking`, `substation_room`.

### C. 3-Tier Wall-Selection Priority for Split AC / `ac_point`
Score walls visually in strict tier order (or call `layout_suggest_positions_batch` with `purpose: "ac"`):
1. **Tier 1 (Preferred) — External Boundary Wall with Clear Span**: Place via `roomId` + `wallTag: "W#"` + `offsetRatio` on an outdoor-facing wall with clear wall span (short copper line + direct external ODU drop + zero wall chasing). `window_ac` ALWAYS requires Tier 1.
2. **Tier 2 (Permitted Fallback) — Internal Wall Touching an External Wall**: ONLY when every external wall of that room has **no clear span** (`>= 1.1 m` clear of full-span windows/doors and `>= 1.5 m` from any existing AC), you may place `split_ac` / `ac_point` on an internal wall segment that directly touches/intersects an external wall—mount it near that external corner (`<= 2.5 m`) so refrigerant & condensate piping exits cleanly to the ODU on the exterior wall.
3. **Tier 3 (Blocked)**: Placing on an internal wall while an external wall still has clear space, or placing on an internal partition that does not touch any external wall (unless the room is a completely windowless core room, in which case flag concealed drain/copper routing).
   - Also use `roomId` + `wallTag` + `offsetRatio` for `geyser_point` (`>= 0.6 m` away from `exhaust_fan` and shower head).
2. **Throw-Axis Comfort (Bedrooms)**:
   - **Priority 1**: External wall **perpendicular to the bed** (airflow sweeps across the foot/middle of the bed without blasting sleepers' faces).
   - **Priority 2**: External wall **opposite the bed** (only if room length `>= 3.5 m` so airflow diffuses gently).
   - **Avoid**: Directly above the bed headboard (dripping condensate risk + cold draft on neck) or aimed straight at the entry door.
3. **Throw-Axis Comfort (Living / Office)**:
   - Place on an external wall that sweeps across the sofa/desk zone without blowing straight out the main door or colliding with the TV screen.
4. **Clearances**:
   - **>= 0.6 m** clear of any Layer 2 `tube_light` on the same wall.
   - Above a **window lintel (> 2.1 m)** on an external wall is valid when solid external wall span is tight (maintain vertical clearance above curtain rod).
   - Never pass manual `rotation` (auto-seating aligns flush facing into the room).

---

## 3. Water Heating (`geyser_point`)

### A. Quantities
- **1 `geyser_point`** (2000 W, 15–25 L storage geyser) per `bathroom` (room with shower/bathing area).
- **0** in WC-only `toilet` (powder room) or `kitchen` (instant 3 L geyser) **unless explicitly requested by the user**.

### B. Wet-Zone & Plumbing Placement Rules (IS 732 / CPWD Part I)
1. **Plumbing Wall Proximity**: Mount high near ceiling (`~2.0–2.2 m`) on the **shower/plumbing wall** close to hot/cold water risers (short hot-water pipe = faster hot water and less heat loss).
2. **Splash & Fixture Clearances**:
   - Keep **>= 0.6 m horizontal clearance** from the direct shower-head spray cone (IS 732 wet-zone safety).
   - Mount on a **separate wall segment** from `exhaust_fan` (**>= 0.6 m** separation) and clear of the bathroom `bulb`.
3. **Dry-Zone Isolation Switch**: Note in the schedule that the 20A DP switch with neon indicator sits **outside** the bathroom alongside the outside `point_switch_board`.

---

## 4. Worked Examples (Good vs. Bad)
- **GOOD**: 15 m² Master Bedroom with external walls on North (has window) and East (solid external wall), bed headboard on South, door on West → `ac_point` placed on **East external wall** (perpendicular to bed, `> 0.6 m` clear of any tube light, doesn't blow straight out the West door if positioned slightly North of door axis).
- **BAD**: `ac_point` placed on an internal partition wall while external walls still have clear unobstructed space, or on an internal wall isolated from every exterior wall.
- **BAD**: `geyser_point` placed in a WC-only powder room (`toilet`) without user request, or stacked 0.2 m next to the `exhaust_fan`.

---

## 5. Layer 5 Self-Check Gate (Verify Before Moving to Layer 6)
- [ ] Every `ac_point` / `split_ac` sits on a visually confirmed external boundary wall (or explicitly flagged if room has zero external walls)?
- [ ] Zero ACs crowding a Layer 2 `tube_light` (`< 0.6 m`) (above-window-lintel AC on an external wall is valid)?
- [ ] Every `bathroom` has `1 × geyser_point` clear of shower spray and `>= 0.6 m` separated from `exhaust_fan`?
- [ ] **Zero** unrequested `geyser_point` in WC-only `toilet` rooms?
- [ ] Zero ACs or geysers planned on a `Point Switch Board` or `SPN DB` (all dedicated HTPN/VTPN circuits)?
