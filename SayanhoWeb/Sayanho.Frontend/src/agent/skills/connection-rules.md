---
name: connection-rules
description: Exact wiring rules for the single-line diagram — what connects to what, which point keys to use, and the order to do it in. Load during Phase 5 of the design workflow.
appliesTo: sld
---

# SLD Connection Rules

## Before you connect anything

Use the exact `connectionPointKeys` / `ports` shown in your Phase-2 handoff inventory (or call `get_diagram_state_json` after adding new items, resizing a board's `Way`, or inspecting existing connectors). Point keys are **not** guessable:

- A `Point Switch Board` exposes `in`, `out1` … `out9`.
- An `SPN DB` exposes `in`, `out1` … `outN` where N comes from its Way (`2+N`).
- An `HTPN` exposes `in` plus phase-suffixed outputs:
  `out1_Red Phase`, `out2_Red Phase`, …, `out1_Yellow Phase`, …, `out1_Blue Phase`, …
- A `VTPN` exposes `in`, `out1` … `outN`.
- A `Source` exposes only `out`.
- A `Main Switch` exposes `in`, `out`.
- A `Change Over Switch` exposes `in1`, `in2`, `out`.
- Every end load (`Bulb`, `Tube Light`, `Ceiling Fan`, `Exhaust Fan`, `AC Point`,
  `Geyser Point`, `Call Bell`) exposes only `in`.
- An `Avg. 5A Switch Board` exposes only `in`.

Keys are case-sensitive and vary with the item's properties. If you change a
board's Way, its output keys change — re-read the state.

## The one inviolable rule

**One connector per connection point key.** Never attach two connectors to the
same key on the same item. If you run out of outputs, add another board; do not
double up. `connect_items` will reject a duplicate, and if you find yourself
retrying, the answer is a new board, not a different key.

## Single-phase vs 3-phase (enforced by `connect_items`)

`connect_items` rejects a single→3-phase or 3-phase→single mismatch with an
error that names the correct feeders — read it and pick the suggested feeder
instead of retrying. Rules per connection point (`unknown`/unconfigured stays
permissive so half-configured boards don't deadlock):

- OUT (what the point supplies): Source `Type` (`1-phase` = single,
  `3-phase` = three); HTPN ways always single; VTPN always 3-phase; SPN DB
  always single; Busbar per-tap `Phase` (`R/Y/B` = single, `ALL` = 3-phase;
  `Bars: 2` = whole chamber single); LT Panel per-outgoing `Pole`
  (`DP/SP/1P/2P` = single, `TP/FP/TPN/3P/4P` = 3-phase); Main/Change-Over
  Switch `Voltage` (`DP/230V` = single, `TPN/FP/415V` = 3-phase); switch
  boards/loads single; Portal/Text unknown.
- IN (what the point requires): HTPN incomer always 3-phase (4-pole FP);
  VTPN 3-phase; SPN DB single; Busbar by `Bars` (`2` = single, else 3-phase);
  LT Panel per-section `Incomer{N}_Pole/Type`; switches by `Voltage`; end
  loads and switch boards single.
- Changing a wired board's `Type`/`Bars`/`Voltage`/`Pole` (via
  `set_item_properties` / `update_item_fields`) is likewise blocked with an
  error listing the now-incompatible connections — rewire first.

## Connection map

Same-type distribution boards never feed each other: an SPN DB cannot feed
another SPN DB, an HTPN cannot feed another HTPN, and a VTPN cannot feed
another VTPN. If you run out of ways, add another board of the same type fed
from its proper upstream parent (SPN DB ← HTPN, HTPN ← VTPN or Source,
VTPN ← Source) — never daisy-chain the same type.

Work strictly downstream-to-upstream **within each group**, but build the groups
in this order so that every parent exists before its children need it.

### 1. Loads → Point Switch Board

Lights, fans and the call bell connect to a Point Switch Board output.

```
Bulb.in        ← PointSwitchBoard.outN
Tube Light.in  ← PointSwitchBoard.outN
Ceiling Fan.in ← PointSwitchBoard.outN
Exhaust Fan.in ← PointSwitchBoard.outN
Call Bell.in   ← PointSwitchBoard.outN
```

Use the board **in the same room** as the load. Fill outputs `out1` upward, one
load per output. A board has 9 outputs; a room needing more needs a second board.

**Hard Rule**: Loads never connect directly to an SPN DB. Bathroom and kitchen `Exhaust Fan` fixtures always connect to their room's `Point Switch Board`, never directly to an `SPN DB`.

### 2. Point Switch Board → SPN DB

```
PointSwitchBoard.in ← SPN_DB.outN
```

One board per SPN DB way.

### 3. Avg. 5A Switch Board → SPN DB (or Point Switch Board Internal Bars)

- **Primary (Preferred — Dedicated SPN DB Way)**:
```
Avg5ASwitchBoard.in ← SPN_DB.outN
```
  Use a dedicated `SPN DB` way whenever an SPN DB is nearby and has spare outgoing ways.

- **Permitted Fallback (Point Switch Board Internal Bars)**:
```
Avg5ASwitchBoard.in ← PointSwitchBoard.outN
```
  A light-duty 6A/5A `Avg. 5A Switch Board` **may** connect to a free output / internal bus bar of the room's `Point Switch Board` when **no spare outgoing way exists in the SPN DB** or **no SPN DB is nearby**—provided the `Point Switch Board` stays within **<= 9 physical outputs** and **<= 800 W / 10 points** total sub-circuit load (IS 732). **Never** connect 16A power sockets, AC, or geyser points to a Point Switch Board.

### 4. Dedicated appliances → HTPN

AC and geyser points are dedicated circuits and bypass the SPN DB entirely.

```
AC Point.in     ← HTPN.outN_<Phase>
Geyser Point.in ← HTPN.outN_<Phase>
```

Choose the phase to keep the three phases balanced — see `board-sizing`.

### 5. SPN DB → HTPN

```
SPN_DB.in ← HTPN.outN_<Phase>
```

The SPN DB is single-phase: it takes one phase from the HTPN. It is usually the
largest single block, so assign its phase first and balance the appliances around
it.

### 6. HTPN → VTPN (only with multiple HTPNs)

```
HTPN.in ← VTPN.outN
```

With a single HTPN, skip the VTPN entirely.

### 7. Top of the chain

With a VTPN:
```
VTPN.in ← Source.out
```

Without a VTPN:
```
HTPN.in ← Source.out
```

Optionally insert isolation if the user wants it:
```
Main Switch.in ← Source.out
HTPN.in        ← Main Switch.out
```

## Material type

`connect_items` takes `materialType`:

| `materialType` | Use For |
|---|---|
| `"Cable"` | `Source → VTPN`, `Source → HTPN`, `VTPN → HTPN`, `HTPN → SPN DB`, `HTPN → AC / Geyser / 16A Socket` (or `"Wiring"` for residential 4 sq.mm sub-main conduit wiring if requested) |
| `"Wiring"` | `SPN DB → Point Switch Board`, `SPN DB → Avg. 5A Switch Board`, and `Point Switch Board → Lights / Fans / Exhaust Fans / Call Bell` |
| `"Earthing"` | System (Neutral) and Body (Protective) earthing links (`earth_left`, `earth_right`, `earth_neutral`, `Earthing`, `Earth Busbar`; DSR Ch. 5) |

If unsure, `"Cable"` for upstream board/dedicated heavy-appliance feeders, `"Wiring"` for SPN-to-switchboard/socket sub-mains and final load circuits, and `"Earthing"` for any earth/equipotential link.

### Removing wrong connectors safely
When calling `delete_connector` (directly or inside `apply_sld_operations`), prefer endpoint tuple matching `{ sourceItemId, sourcePointKey, targetItemId }` so deletions are immune to array index shifts. If you pass `connectorIndex`, consecutive deletions in `apply_sld_operations` are automatically executed in descending order.

## Recommended execution order

Connect parents before children so you never hold a dangling reference:

1. Source → (Main Switch) → VTPN or HTPN
2. HTPN → SPN DB(s)
3. HTPN → AC Points, Geyser Points
4. SPN DB → Point Switch Boards
5. SPN DB → 5A boards
6. Point Switch Boards → lights, fans, call bell

Batch with `apply_sld_operations` where you can — one call per group above is a
good granularity. Set `stopOnError: true` so a bad key does not cascade.

## After wiring

1. `validate_diagram` — structural check.
2. `analyze_diagram` — currents and totals.
3. `get_phase_balance` — confirm the three phases are within ~10 %.
4. `auto_arrange` — tidy the sheet into readable tiers.

Fix every error. Report every remaining warning; do not describe a diagram with
unfed loads as complete.

## Common mistakes to avoid

- Wiring a bulb straight to an SPN DB way. It goes via a Point Switch Board.
- Hanging a 16A power socket, AC, or geyser off a Point Switch Board (only light-duty 5A/6A sockets may tap a PSB internal bar when no spare SPN DB way/nearby SPN DB exists, and only within <= 9 outputs / 800 W).
- Putting an AC or geyser on a Point Switch Board. They are dedicated HTPN
  circuits.
- Using `out1` on an HTPN. HTPN outputs are always phase-suffixed.
- Feeding an SPN DB from another SPN DB, an HTPN from another HTPN, or a VTPN
  from another VTPN. Same-type boards never feed each other.
- Adding a VTPN for a single-HTPN dwelling.
- Reusing a point key because the first attempt failed for another reason.


---

## Extended SLD Connection Keys & Rules (CPWD Commercial, Equipment & Separated Fans)

When checking dynamic multi-way port names (`out1_Red Phase`, `in1`, etc.), inspect your Phase-2 inventory or call `get_diagram_state_json` rather than guessing.

| Item Name | Input Key(s) | Output Key(s) | Upstream Feeder Rule |
|---|---|---|---|
| `LED Light`, `BLDC Fan`, `Ceiling Fan`, `Exhaust Fan`, `Wall Fan`, `Pedestal Fan` | `in` (1-Ph) | — | Prefer a `Point Switch Board` (`out1..outN`), or `SPN DB` / `Lighting Controls` way for dedicated corridor/high-bay LED circuits |
| `Lighting Controls` | `in` (1-Ph) | `out` (1-Ph) | Feed from `SPN DB` / `Point Switch Board` way; `out` feeds controlled `LED Light` fixtures |
| `Pole Erection` | `in` (1-Ph) | `out` (1-Ph, optional loop) | Feed outdoor lighting circuit from `SPN DB` / `Lighting Controls` / `Main Switch` (weatherproof feeder) |
| `Lifts` | `in` (3-Ph `ALL`) | — | Dedicated TP outgoing feeder from `LT Cubical Panel` or `VTPN` (never `SPN DB` or `HTPN`) |
| `VCB Panel` | `in` (HT / Source), `earth_left`, `earth_right` | `out1`, `out2` | HT intake from utility `Source`; `out1` feeds `Transformer (in)`; dual body earth `earth_left`/`earth_right` → `Earth Busbar`/`Earthing` |
| `Transformer` | `in`, `earth_left`, `earth_right` | `out` (415 V 3-Ph), `earth_neutral` | Fed by `VCB Panel`; `out` feeds `LT Cubical Panel`; `earth_neutral` → Neutral `Earthing` (`Cu Strip`); body `earth_left`/`earth_right` → `Earth Busbar`/`Earthing` |
| `DG Set` | `earth_left`, `earth_right` | `out` (415 V 3-Ph), `earth_neutral` | `out` → standby `Change Over Switch`; `earth_neutral` → Neutral `Earthing` (`Cu Strip`); body `earth_left`/`earth_right` → `Earth Busbar`/`Earthing` |
| `APFC Panel` | `in` (3-Ph `ALL`), `earth_left`, `earth_right` | — | Dedicated TP feeder from `LT Cubical Panel` or `Busbar Chamber` (`ALL` tap); body earth `earth_left`/`earth_right` → `Earth Busbar`/`Earthing` |
| `UPS` | `in` (1-Ph or 3-Ph per rating), `earth_left`, `earth_right` | `out` (clean 1-Ph or 3-Ph) | `in` from essential `HTPN`/`LT Panel`; `out` feeds critical IT `SPN DB` / `FACP`; body earth → `Earth Busbar`/`Earthing` |
| `Rising Mains` | `in` (3-Ph), `earth_left`, `earth_right` | `out1`..`out4` (floor tap-offs) | Fed from `LT Cubical Panel`; each `out*` feeds floor `VTPN`/`HTPN`; twin earth risers via `earth_left`/`earth_right` |
| `LT Cubical Panel` | `in1`, `in2`, `earth_left`, `earth_right` | Dynamic `out*` ways | Check `get_diagram_state_json` for exact SP/TP keys; bond both `earth_left` and `earth_right` to `Earth Busbar` or `Earthing` |
| `MCCB`, `RCCB`, `MCB Isolator`, `MCB` | `in` | `out` | Series protection link matching upstream/downstream phase (`DP`/`SP` = 1-Ph, `TP`/`TPN`/`FP` = 3-Ph) |
| `SPN DB`, `HTPN`, `VTPN`, `Busbar Chamber`, `Main Switch`, `Change Over Switch` | `in*`, `earth_left`, `earth_right` | `out*` | All enclosures expose CPWD-green `earth_left`/`earth_right` lugs for direct or loop connection (`6 SWG GI` / `25x5mm Strip`) to `Earth Busbar` or `Earthing` |
| `Lightning Conductor` | `in` | `out` | Route roof arrestor `out` → `Earthing (in)` dedicated LPS earth pit (`materialType: "Earthing"`) |
| `Earth Busbar` | `earth_tap1..tap6`, `earth_left`, `earth_right` | `earth_out1`, `earth_out2` | Main Earthing Terminal Bar (`50x5mm Cu Strip`, DSR 5.20). Collects equipment body earth leads on `earth_tap*`, bonds via `earth_out1`/`earth_out2` to dual `Earthing` pits |
| `Earthing` | `in`, `earth_left`, `earth_right` | — (multi-termination allowed) | CPWD Plate/Pipe Earth Pit receiving System (`earth_neutral`), Body (`earth_left`/`earth_right` / `Earth Busbar`), and LPS (`Lightning Conductor`) connections |
| `Cable Tray` | `in` | `out` | Structural cable containment node along corridor/shaft runs |
| `Fire Alarm System` | `in` (230 V 1-Ph) | `out1`, `out2` | Feed FACP `in` from essential/UPS 1-Ph way; loop `out1`/`out2` to zone detectors/hooters if present |

**Tip:** Always confirm dynamic multi-way port names (`out1_Red Phase`, `in1`, etc.) from your Phase-2 inventory or `get_diagram_state_json` rather than guessing.
