---
name: specialist-plug-sockets
description: Layer 4 master specialist for 6A (avg_5a_switch_board), 16A (power_socket_16a), and 32A (industrial_socket_32a) socket ergonomics across all room/building types, plus the Dual-Topology circuit rule (SPN DB vs. Point Switch Board internal bars).
appliesTo: layout+sld
---

# Specialist Skill: Plug Points & Power Sockets (Layer 4)

Plug sockets determine daily building usability more than almost any other fitting. Place them where **real furniture and appliances sit** in the floor plan image, and select the right circuit topology before Phase 4 board sizing.

---

## 1. Visual Inspection Protocol (Look at the Floor Plan Image FIRST)

Scan each room in the floor plan image for these exact appliance & furniture anchors:
1. **Bedroom**: Bed headboard wall (left/right nightstands), opposite wall (TV/ironing/study table).
2. **Living Room**: Sofa seating wall vs. **opposite wall** (primary TV/media console + router), corner side tables.
3. **Window Sills (3D Elevation Rule)**: `avg_5a_switch_board` and `power_socket_16a` mounted at **0.3–0.75 m (below the 0.9 m window sill)** ARE valid on window spans in a 2D plan (common under bedroom desks, living room windows, or kitchen counters). Never place sockets on **door** spans (doors go down to 0.0 m floor).
4. **Kitchen**: L-shaped or straight **countertop**, **sink** (double-bowl rectangle — keep sockets `>= 0.6 m` away!), **gas stove/hob** (never put a socket directly above flames!), and **refrigerator alcove**.
5. **Dining**: Sideboard/buffet wall or fridge/water-purifier corner.
6. **Office / Study / Server Room**: Desk walls, printer corner, server rack perimeter.
7. **Utility / Laundry**: Washing machine / dryer corner (away from floor drain).

---

## 2. Exact Component Selection (`LayoutComponentType`)

| Component Key | Default W | Duty / Rating | Typical Appliances | Upstream Circuit Rule |
|---|---|---|---|---|
| `avg_5a_switch_board` | 150 W | **6A / 5A Light-Duty Socket** | Phone/laptop chargers, TV, Wi-Fi router, set-top box, table lamp, mosquito repellent, desk fan, computer workstation. | **SPN DB way (Preferred)** OR **Point Switch Board internal bars (Permitted Fallback)** — see Section 4. |
| `power_socket_16a` | 1500 W | **16A Heavy Power Socket** | Refrigerator, microwave, OTG/oven, mixer-grinder, RO purifier, washing machine, iron, room heater, dishwasher. | **Dedicated Power Sub-Circuit ONLY** (max **2 × 16A points or 3000 W** per IS 732 power sub-circuit from HTPN / Power DB). **NEVER off a Point Switch Board.** |
| `industrial_socket_32a` | 2000 W | **20A / 32A Industrial Socket** | Heavy commercial kitchen equipment, workshop machinery, server PDU, EV slow charger, heavy HVAC. | Dedicated circuit from HTPN / VTPN / LT Panel. **NEVER off a Point Switch Board.** |

---

## 3. Complete Room-by-Room Placement Matrix (All Building Types)

> **Direct Placement Rule**: Identify the target furniture/counter wall `W#` on the Tagged Working Plan and pass `roomId` + `wallTag: "W#"` + `offsetRatio` (`0.0–1.0`) directly to `layout_place_components` (never guess raw pixel coordinates).

| Room Type | `avg_5a_switch_board` (6A) | `power_socket_16a` (16A) | Exact Ergonomic Position |
|---|---|---|---|
| `bedroom` | **1** (`<= 14 m²`) / **2** (`> 14 m²`) | Optional (1 for iron/heater if requested) | Primary: **bedside headboard wall** (low, ~0.5–0.6 m height). Secondary: **opposite wall** (TV/desk/iron). |
| `living_room` | **1** (`<= 15 m²`) / **2** (`> 15 m²`) | Optional (1 near TV/home-theatre if heavy) | Primary: **TV/media wall opposite sofa**. Secondary: near sofa corner (phone/laptop charging) or dining edge. |
| `kitchen` | **1–2** (light counter appliances) | **1–2** (fridge, microwave, mixer, chimney, RO) | Countertop sockets at `1.0–1.2 m` height, **`>= 0.6 m` horizontally clear of sink** and **NEVER above gas hob**. Fridge 16A socket behind fridge alcove (~0.6 m height). |
| `dining` | **1** | Optional (1 if fridge/microwave here) | Near dining table / sideboard wall (kettle, toaster, charger). |
| `office` | **1–2** (1 per 2 workstations) | Optional (printer/shredder) | Along desk wall (~0.75 m or under-desk), clear of chair swing. |
| `conference_hall` | **2** (wall/table zones) | 0 | Near display/projector wall + side credenza/table zone. |
| `classroom_lab` | **1–2** (computer lab: 1 per 2 desks) | 0 (or 16A for lab equipment) | Teacher's podium wall + perimeter bench walls (UPS-fed in computer labs). |
| `server_it_room` | **2+** (UPS-fed) | **2+** (`power_socket_16a` / `industrial_socket_32a` UPS-fed) | Along server rack walls; feed from `UPS` → critical IT `SPN DB`. |
| `pooja` | **1** | 0 | Low side wall (electronic bell, decorative lamp), clear of open diya flame. |
| `dressing` | **1** | Optional (16A hair dryer/iron) | Beside mirror/vanity wall (`~1.0 m` height). |
| `utility`, `laundry` | **0** | **1** (washing machine) | Dry wall (`~1.0–1.2 m` height), `>= 0.6 m` away from tap/floor drain. |
| `pantry` | **1** | **1** (kettle/coffee maker/microwave) | Above counter, `>= 0.6 m` clear of sink. |
| `bathroom`, `toilet` | **0 (PROHIBITED)** | **0 (PROHIBITED)** | **Zero** general 5A/16A sockets inside wet rooms (only isolated shaver socket outside Zone 2 if explicitly requested). |
| `balcony`, `veranda`, `terrace` | **0** | **0** | Zero unless weatherproof IP55 utility socket is explicitly requested (sheltered wall only). |
| `corridor`, `staircase`, `storage`, `foyer`, `parking` | **0** (1 utility 6A in long corridor/foyer only if requested) | **0** (EV 16A/32A in `parking` only if requested) | Avoid unrequested sockets in transit zones. |

---

## 4. Dual-Topology Circuit Connection Rule (CRITICAL — Layout & SLD)

Light-duty 6A/5A sockets (`avg_5a_switch_board`) have **two valid wiring paths** in real Indian electrical practice. Choose deliberately:

### Option A — Dedicated SPN DB Outgoing Way (Primary / Preferred)
```
Avg5ASwitchBoard.in ← SPN_DB.outN
```
- **When to use**: Default choice whenever an `SPN DB` is nearby and has spare outgoing ways. Gives independent MCB protection and clean fault isolation.

### Option B — Point Switch Board Internal Bars (Permitted Fallback)
```
Avg5ASwitchBoard.in ← PointSwitchBoard.outN
```
- **When to use**:
  1. **No spare outgoing way** is available in the `SPN DB` (and adding a larger/second DB is not justified), **OR**
  2. **No `SPN DB` is nearby** (e.g., remote room, retrofit, staircase/veranda utility socket, or single light-duty bedside/desk 6A socket integrated on the room's switchboard).
- **Hard Safety Gate (IS 732 / CPWD Part I — NEVER Violate)**:
  - Total loads on that `Point Switch Board` (including the 5A socket) MUST stay **<= 9 physical outputs (`out1..out9`)** AND **<= 800 W / 10 points** total connected load.
  - **NEVER** connect `power_socket_16a`, `industrial_socket_32a`, `ac_point`, or `geyser_point` to a `Point Switch Board`.
- **Reporting**: Explicitly note in your Layer 6 board schedule which 5A boards take their own `SPN DB` way vs. which tap a `Point Switch Board` internal bar (so Phase 4 `board-sizing` counts SPN DB ways accurately!).

---

## 5. Worked Examples (Good vs. Bad)
- **GOOD**: Small 2BHK flat with a 2+8 SPN DB where all 8 ways are full (7 room PSBs + 1 kitchen 5A) → Bedroom 2's light-duty bedside `avg_5a_switch_board` (150 W) taps `out5` (internal bar) of Bedroom 2's `point_switch_board` (which only has 1 fan + 1 tube light = 53 W; total = 203 W <= 800 W, 3 outputs <= 9). Completely compliant!
- **BAD**: Kitchen `avg_5a_switch_board` placed directly above the sink or gas stove → Electrocution and heat hazard.
- **BAD**: `avg_5a_switch_board` placed inside `bathroom` → Violates IS 732 wet-room prohibition.

---

## 6. Layer 4 Self-Check Gate (Verify Before Moving to Layer 5)
- [ ] **Zero** `avg_5a_switch_board` or `power_socket_16a` inside `bathroom` or `toilet`?
- [ ] Every kitchen counter socket is `>= 0.6 m` clear of the sink and clear of the gas hob?
- [ ] Every bedroom/living/office socket aligns with an actual furniture zone (bedside, TV wall, desk) visible in the image?
- [ ] Any socket using the PSB internal-bar fallback keeps its host PSB `<= 9` outputs and `<= 800 W`, and **zero** 16A sockets are on a PSB?
