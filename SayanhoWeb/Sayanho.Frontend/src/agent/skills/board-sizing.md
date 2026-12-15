---
name: board-sizing
description: How to count and size SPN DB, HTPN and VTPN distribution boards from the placed loads. Load during Phase 4 of the design workflow.
appliesTo: layout+sld
---

# Distribution Board Sizing

Count from what you have actually placed. Call `layout_get_placed_components` and
`layout_get_load_summary` first — do not size from your earlier intentions, which
may not match what the tools accepted.

## The distribution chain

The chain is a strict hierarchy — same-type boards never feed each other:
no SPN DB ← SPN DB, no HTPN ← HTPN, no VTPN ← VTPN.

```
Source
  └── VTPN            (only when more than one HTPN is needed)
        └── HTPN      (feeds SPN DBs + every dedicated appliance circuit)
              ├── SPN DB          (feeds Point Switch Boards + dedicated 5A boards)
              │     ├── Point Switch Board ──> lights, fans, call bell (+ optional 5A fallback <= 9 pts / 800 W)
              │     └── Avg. 5A Switch Board (dedicated SPN way, preferred)
              ├── 16A Power Socket Circuits (max 2 × 16A / 3000 W per circuit)
              ├── AC Point        (dedicated)
              └── Geyser Point    (dedicated)
```

## Step 1 — Count SPN DB ways

An SPN DB's `Way` property (singular key `Way`, **never** `Ways`) is written `X way (2+N)`, where N is the number of single-phase outgoing ways. Exact valid strings from the CPWD DSR 2025 database:

`"6 way (2+4)"`, `"8 way (2+6)"`, `"12 way (2+10)"`, `"16 way (2+14)"` (max **14** outgoing ways per SPN DB)

Ways needed on the SPN side:

```
spnWaysNeeded = (number of Point Switch Boards)
              + (number of Avg. 5A Switch Boards fed directly from SPN DB)
# Note: Exclude any Avg. 5A Switch Board intentionally tapped off a Point Switch
# Board's internal bars (when no spare SPN way or nearby SPN DB exists) — those
# share their host Point Switch Board's SPN DB way.
```

Add **20–25 % spare capacity**, then round **up** to the next valid `Way` value.
Spare ways are standard practice and cost nothing now; retrofitting a bigger
board later costs a rewire.

Example: 5 Point Switch Boards + 3 5A boards = 8 ways. 8 × 1.25 = 10 → choose
`"12 way (2+10)"` (or if 11+ ways, `"16 way (2+14)"`; if >14 ways, split across 2 SPN DBs).

## Step 2 — Decide how many SPN DBs

- One SPN DB can serve up to **14** outgoing ways (`"16 way (2+14)"`). Beyond that, add another.
- Prefer a second SPN DB over a single maxed-out one when the dwelling has
  clearly separate zones (e.g. two floors, or a separate guest wing). Shorter
  final circuits mean less voltage drop.
- For a typical 2–3 bedroom flat, one SPN DB (or two for 15+ switchboard/5A circuits) is correct.

Set the `Way` property (key `Way`, singular) when you create or update the SLD item via `set_item_properties`. Call `get_item_property_options` if a value is rejected — do not substitute a different key or unverified value on your own.

## Step 3 — Count HTPN ways

HTPN is a three-phase board with per-phase outgoing ways. Exact valid `Way` strings from the database:

`"4 way (4+12)"`, `"6 way (4+18)"`, `"8 way (4+24)"`

Its outgoing connection point keys are phase-suffixed, three sets of `Way`:

```
out1_Red Phase … outN_Red Phase
out1_Yellow Phase … outN_Yellow Phase
out1_Blue Phase … outN_Blue Phase
```

So a Way-4 HTPN has 12 usable outgoing ways in total (4 per phase).

Ways needed:

```
htpnWaysNeeded = (number of SPN DBs)
               + (number of AC Points)
               + (number of Geyser Points)
               + ceil((number of 16A Power Sockets) / 2)
```

Divide across three phases and round up:

```
wayPerPhase = ceil((htpnWaysNeeded * 1.25) / 3)   # include 20-25% spare capacity before rounding up
```

Then round `wayPerPhase` up to 4, 6 or 8 (`"4 way (4+12)"`, `"6 way (4+18)"`, `"8 way (4+24)"`). If it exceeds 8, you need more than one
HTPN. Avoid filling 100% of HTPN/SPN DB ways (0% spare triggers a `validate_diagram` warning and drifts from approved schedules).

Example: 1 SPN DB + 3 AC Points + 2 Geyser Points = 6 ways.
ceil((6 * 1.25) / 3) = ceil(2.5) = 3 → round up to `"4 way (4+12)"` (leaves 6 spare ways).
Example 2: 12 ways needed → ceil((12 * 1.25) / 3) = 5 → round up to `"6 way (4+18)"` (NOT 4-way, which leaves 0 spare ways).

## Step 4 — Balance the phases

Distribute HTPN outgoings across R, Y and B so the connected load per phase is
within roughly 10 % of even. Practical approach:

1. Sort the loads you must feed by wattage, descending.
2. Assign each in turn to whichever phase currently carries the least load.
3. The SPN DB is single-phase and typically the largest single block — assign it
   first, then balance the appliances around it.

Verify with `get_phase_balance` after wiring, and report the result.

## Step 5 — VTPN, only if needed

A VTPN is only justified when you need **two or more HTPNs**. Valid `Way` values from the database:

`"4 way (4+12)"`, `"8 way (4+24)"`, `"12 way (4+36)"`

```
vtpnWaysNeeded = number of HTPNs   (+ 25 % spare, rounded up to a valid value)
```

For a single-HTPN dwelling, **do not place a VTPN**. Connect Source → HTPN
directly (optionally through a Main Switch if the user wants isolation). Adding an
unnecessary VTPN is a real cost and a common LLM overreach.

## Step 6 — Multi-storey
For a multi-floor building:

- One SPN DB per floor, minimum.
- One HTPN per floor if each floor's way count justifies it; otherwise one HTPN
  serving several floors.
- A VTPN at the service entry distributing to the per-floor HTPNs.
- Use a separate SLD sheet per floor and link them with Portal items so the
  cross-sheet feed is explicit.

## Step 7 — Configure the source (Type, Voltage, Frequency)

A freshly built Source symbol defaults to 3-phase / 415 V / 50 Hz. That default
is wrong for a small single-phase dwelling — **you must set it explicitly**
with `set_item_properties` (find the Source item id from the `layout_build_sld`
result or `get_diagram_state_json`) every time you design a supply. If a value
is rejected, call `get_item_property_options` for the Source and retry — do not
substitute a different value on your own.

**Decision rule (Indian supply practice):**

1. If the design contains any HTPN or VTPN → the supply is **3-phase**.
   (Those are three-phase boards; a single-phase source cannot feed them.)
2. Else if total connected load (`layout_get_load_summary`) exceeds ~5 kW →
   **3-phase**. DISCOMs move larger domestic loads to three-phase supply.
3. Otherwise → **1-phase**.

**Exact values to write — Type and Voltage are coupled, Frequency is fixed:**

| Supply | Type | Voltage | Frequency |
|---|---|---|---|
| 1-phase | `1-phase` | `230 V` | `50 Hz` |
| 3-phase | `3-phase` | `415 V` | `50 Hz` |

- Frequency is **always `50 Hz`**. India uses 50 Hz exclusively — never write
  `60 Hz` under any circumstances.
- Voltage follows Type mechanically: `1-phase` → `230 V`, `3-phase` → `415 V`.
  Never use `440 V` for the supply (legacy motor nameplate rating, not a
  supply voltage here).

Example: `set_item_properties` with itemId of the Source and properties
`{"Type": "3-phase", "Voltage": "415 V", "Frequency": "50 Hz"}`.

State the choice and its reason in your report, e.g. "Source set to 3-phase /
415 V / 50 Hz — HTPN present and 8.2 kW connected load."

## Positioning on the floor plan

- `spn_db`: corridor or hallway wall, central to the rooms it serves.
- `htpn_db`: near the service entry, on a wall.
- `vtpn_db`: at the service entry.
- `source`: at the service entry point, upstream of everything.

All are wall-mounted: place with `purpose: "wall"` so they snap flush.

## Report

State the schedule explicitly, e.g.

> 1 × SPN DB (2+12) feeding 5 Point Switch Boards and 4 5A boards, 3 spare ways.
> 1 × HTPN (Way 4) feeding the SPN DB, 3 AC points and 2 geysers. R 4.2 kW /
> Y 3.9 kW / B 4.1 kW. No VTPN needed.

The user needs to be able to check your arithmetic.


---

## CPWD Commercial, Institutional & Substation Extensions (DSR 2025 / Dept SoR 2026)

When designing commercial, institutional, multi-storey, or substation schemes (also load `cpwd-commercial-systems`):

| Equipment / Panel | Role & Sizing Guideline | Typical Placement |
|---|---|---|
| `LT Cubical Panel` | Main LV switchboard fed by `Transformer` and/or standby `DG Set` via `Change Over Switch`. Use for multi-DB commercial loads, `Lifts`, and `APFC Panel`. | `substation_room` / Main electrical room |
| `VCB Panel` + `Transformer` | 11 kV HT switchgear (`VCB Panel`) feeding Oil/Dry-Type `Transformer`. Connect `earth_neutral` → Neutral `Earthing` (`Cu Strip`) and `earth_left`/`earth_right` → `Earth Busbar`/`Earthing` (`GI/Cu Strip`). | `substation_room` |
| `Rising Mains` | Vertical 3-phase copper/aluminium busbar riser (`Length` in m) in multi-storey shafts (`electrical_shaft`), providing floor tap-offs `out1`..`out4` to floor VTPN/HTPN DBs. | `electrical_shaft` |
| `Busbar Chamber` | Horizontal 2-bar (1-Ph) or 4-bar (3-Ph) chamber distributing to adjacent switchboards or multiple DBs when an `LT Cubical Panel` is not used. | Corridor / panel room |
| `DG Set` + `Change Over Switch` | Standby generator sized at ~80% diversity of essential + fire/lift loads. Wire `DG Set (out)` → standby input of `Change Over Switch` (`415 V` TPN/FP), whose output feeds the main panel/VTPN. | Outdoor pad / `substation_room` |
| `APFC Panel` | Automatic capacitor bank (~20–30% kVAR of connected inductive/motor load). Tapped from dedicated 3-phase outgoing way on `LT Cubical Panel` / `Main Switch`. | Near `LT Cubical Panel` |
| `UPS` | Online double-conversion clean power (`1-phase` 1–5 kVA, `3-phase` ≥ 10 kVA). Feeds critical `server_it_room` outlets, IT workstations, and `Fire Alarm System` FACP. | `server_it_room` / UPS corner |
| `Lifts` | Dedicated 3-phase (`415 V`) passenger/goods lift machine load (`Phase = ALL`). Must be fed directly from a TP outgoing feeder on `LT Cubical Panel` or `VTPN` — never `SPN DB` or `HTPN`. | Lift shaft / machine zone (`staircase` / core) |
| `Main Switch` / `MCCB` / `RCCB` / `MCB` | Modular protection devices inserted in-line on incomer/sub-main feeders (`in` → `out`, or `1-Ph` / `3-Ph` per DB configuration). | Utility / panel room |
| `Earthing`, `Earth Busbar` & `Lightning Conductor` | Plate/pipe earthing stations (`Earthing`) wired to `Transformer`/`DG Set` (`earth_neutral` system + `earth_left`/`earth_right` body) and panels/DBs (directly or via `Earth Busbar` 50x5mm Cu); roof `Lightning Conductor` LPS to earth pit. | External earth pits / roof |
| `Cable Tray` | Ladder or perforated GI tray (`Width` in mm) placed along corridors and `electrical_shaft` for carrying multiple sub-main cables cleanly. | Corridor / `electrical_shaft` |
| `Pole Erection` | Swaged/octagonal street lighting pole with LED flood/street luminaire for `outdoor_campus`. | `outdoor_campus` |
| `Fire Alarm System` | Addressable FACP (`in` 230 V UPS/essential supply, `out1`/`out2` detection loops) + `smoke_detector` / `heat_detector` / `mcp` / `hooter_strobe`. Verify with `layout_validate_fire_alarm`. | `foyer` / corridors / rooms |
