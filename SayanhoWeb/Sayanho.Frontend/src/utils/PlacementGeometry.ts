// PlacementGeometry — spatial helpers for agent-driven electrical layout.
//
// The agent decides *what* to place and *why*; these functions answer the
// purely geometric questions it would otherwise have to guess at:
//
//   - where is the middle of this room?
//   - which wall segments bound it, and where along them can a switch board go?
//   - how do I spread N ceiling lights evenly across a room?
//   - is this point actually inside the room, and clear of what is already there?
//
// Keeping this in TypeScript rather than in the model's head matters because
// polygon maths done by an LLM drifts: points land outside rooms, lights bunch
// in a corner, and switch boards float in mid-air. Everything here is pure and
// deterministic, so a given floor plan always yields the same candidates.

import { Point } from '../types';
import { FloorPlan, Room, Wall, Door, LayoutComponent } from '../types/layout';
import { calculateRoomArea, getRoomCentroid, isPointInRoom, closestPointOnWall } from './LayoutDrawingTools';
import { getScaledComponentSize } from './LayoutComponentDefinitions';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface RoomBounds {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    width: number;
    height: number;
}

export interface WallSegmentInfo {
    wallId: string;
    /** Midpoint of the portion of the wall that borders the room. */
    midpoint: Point;
    start: Point;
    end: Point;
    /** Length in pixels of the bordering portion. */
    length: number;
    thickness: number;
    /** Compass-ish orientation relative to the room, for human-readable output. */
    side: 'north' | 'south' | 'east' | 'west';
    /** Wall angle in degrees (0-360). */
    angle: number;
}

export interface DoorAdjacency {
    doorId: string;
    position: Point;
    wallId: string;
    /** Point on the wall next to the door, offset along the wall — where a
     *  switch board conventionally goes (beside the door, not on top of it). */
    besideDoor: Point;
    /** Host wall of `besideDoor` (may be an adjacent perpendicular corner wall within 0.6 m). */
    besideWallId?: string;
    /** False when every candidate within 0.6 m of both door jambs is blocked by openings/bounds. */
    clearFound?: boolean;
}

export interface PlacementCandidate {
    position: Point;
    /** Why this point was suggested, so the agent can explain its choice. */
    reason: string;
}

// ---------------------------------------------------------------------------
// Basic room geometry
// ---------------------------------------------------------------------------

export function getRoomBounds(room: Room): RoomBounds | null {
    if (!room.polygon || room.polygon.length === 0) return null;

    let x1 = room.polygon[0].x;
    let y1 = room.polygon[0].y;
    let x2 = x1;
    let y2 = y1;

    for (const p of room.polygon) {
        if (p.x < x1) x1 = p.x;
        if (p.y < y1) y1 = p.y;
        if (p.x > x2) x2 = p.x;
        if (p.y > y2) y2 = p.y;
    }

    return { x1, y1, x2, y2, width: x2 - x1, height: y2 - y1 };
}

/**
 * Area in square metres, using the plan's calibration.
 *
 * Returned separately from the pixel area because every sizing decision the
 * agent makes (how many lights, what wattage) should be driven by real-world
 * area, not by however the source image happened to be scaled.
 */
export function getRoomAreaSqm(room: Room, pixelsPerMeter: number): number {
    const ppm = pixelsPerMeter > 0 ? pixelsPerMeter : 50;
    return calculateRoomArea(room) / (ppm * ppm);
}

/**
 * Area-weighted centroid of a room polygon (shoelace formula).
 *
 * This is NOT the same as averaging the vertices (see getRoomCentroid in
 * LayoutDrawingTools, which does that). A vertex average drifts toward
 * whichever end of the room has the most vertices — exactly what automated
 * wall detection produces on L-shaped or merged rooms — so a fan placed at
 * it lands off-centre, sometimes on a wall. The area centroid is the true
 * centre of the surface.
 */
export function getAreaCentroid(room: Room): Point {
    const poly = room.polygon;
    const n = poly.length;
    if (n === 0) return { x: 0, y: 0 };
    if (n < 3) {
        let cx = 0, cy = 0;
        for (const p of poly) { cx += p.x; cy += p.y; }
        return { x: cx / n, y: cy / n };
    }

    let signedArea = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < n; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % n];
        const cross = a.x * b.y - b.x * a.y;
        signedArea += cross;
        cx += (a.x + b.x) * cross;
        cy += (a.y + b.y) * cross;
    }
    if (Math.abs(signedArea) < 1e-9) {
        return getRoomCentroid(room);
    }
    signedArea /= 2;
    return { x: cx / (6 * signedArea), y: cy / (6 * signedArea) };
}

/**
 * A point guaranteed to be inside the room, as close to the visual centre as
 * possible.
 *
 * The plain centroid of a polygon can fall outside it for L-shaped or concave
 * rooms — which is exactly the shape most real flats have — or get dragged
 * into a doorway band / carve-out that is not the habitable body. When the
 * area centroid is unusable we fall back to sampling a grid and taking the
 * interior point furthest from any edge: the Chebyshev (largest-inscribed-
 * body) centre, the same point an engineer finds by centring the largest
 * rectangle that fits inside the wall lines. It is the default single-fan
 * position for exactly that reason.
 *
 * `minClearance` (px) optionally rejects points too close to the polygon edge.
 * Ceiling-fan callers pass the fan sweep radius plus a margin so the blades
 * cannot overlap a wall; label callers leave it at 0.
 */
export function getRoomInteriorPoint(room: Room, minClearance = 0): Point {
    const centroid = getAreaCentroid(room);
    if (isPointInRoom(centroid, room)) {
        if (minClearance <= 0 || distanceToPolygonEdge(centroid, room.polygon) >= minClearance) {
            return centroid;
        }
    }

    const bounds = getRoomBounds(room);
    if (!bounds) return centroid;

    let best: Point = centroid;
    let bestClearance = -1;
    // Fine enough that the winner sits within ~2 px of the true
    // largest-inscribed-body centre on a domestic plan.
    const steps = 20;

    for (let i = 1; i < steps; i++) {
        for (let j = 1; j < steps; j++) {
            const candidate = {
                x: bounds.x1 + (bounds.width * i) / steps,
                y: bounds.y1 + (bounds.height * j) / steps
            };
            if (!isPointInRoom(candidate, room)) continue;

            const clearance = distanceToPolygonEdge(candidate, room.polygon);
            if (clearance > bestClearance) {
                bestClearance = clearance;
                best = candidate;
            }
        }
    }

    return best;
}

function distanceToPolygonEdge(point: Point, polygon: Point[]): number {
    if (polygon.length < 2) return 0;

    let min = Number.MAX_VALUE;
    for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i];
        const b = polygon[(i + 1) % polygon.length];
        const d = distancePointToSegment(point, a, b);
        if (d < min) min = d;
    }
    return min;
}

function distancePointToSegment(p: Point, a: Point, b: Point): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);

    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Which room does a component at this point belong to?
 *
 * `findRoomAtPoint` is a strict ray-cast containment test, which is wrong for
 * wall-mounted devices: a switch board, AC point or tube light is deliberately
 * placed *on* the wall line, and a point on the polygon boundary may or may not
 * count as "inside" depending on which edge it lands on. In an observed agent run
 * wall-mounted items came back with `roomId: null`, which silently drops them
 * from per-room load totals and makes layout_validate report them as floating
 * outside every room.
 *
 * Two corrections over the strict test:
 *
 *  - When several polygons contain the point, prefer the SMALLEST. Detected plans
 *    do produce overlapping and nested rooms — the same run had detection merge
 *    four spaces into one large polygon that overlapped the real rooms — and the
 *    smaller polygon is the more specific, more useful answer. Edge clearance
 *    breaks a tie between equal areas.
 *  - When no polygon contains it, accept the nearest room whose edge is within
 *    `tolerance` pixels. That is what makes a flush wall mount belong to the room
 *    it is serving.
 */
export function findRoomForPoint(
    point: Point,
    rooms: Room[],
    tolerance = 30
): { room: Room; containment: 'inside' | 'on_boundary' } | null {
    let bestInside: Room | null = null;
    let bestInsideArea = Number.MAX_VALUE;
    let bestInsideClearance = -1;

    let bestNear: Room | null = null;
    let bestNearDistance = Number.MAX_VALUE;

    for (const room of rooms) {
        if (!room.polygon || room.polygon.length < 3) continue;

        if (isPointInRoom(point, room)) {
            const area = calculateRoomArea(room);
            const clearance = distanceToPolygonEdge(point, room.polygon);

            const isBetter =
                area < bestInsideArea - 1 ||
                (Math.abs(area - bestInsideArea) <= 1 && clearance > bestInsideClearance);

            if (isBetter) {
                bestInsideArea = area;
                bestInsideClearance = clearance;
                bestInside = room;
            }
            continue;
        }

        const edgeDistance = distanceToPolygonEdge(point, room.polygon);
        if (edgeDistance <= tolerance && edgeDistance < bestNearDistance) {
            bestNearDistance = edgeDistance;
            bestNear = room;
        }
    }

    if (bestInside) return { room: bestInside, containment: 'inside' };
    if (bestNear) return { room: bestNear, containment: 'on_boundary' };
    return null;
}

// ---------------------------------------------------------------------------
// Even distribution of ceiling-mounted items
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Ceiling-fan placement with sweep clearance
// ---------------------------------------------------------------------------
//
// A ceiling fan is a 1200 mm sweep circle. The old grid only asked
// "is the CENTRE inside the room?", so a centre 2 px inside the polygon
// passed while the blades overlapped the wall by ~28 px — and in merged
// concave rooms (living + passage detected as one polygon) grid points
// landed in a 1 m-wide passage strip where no 1.2 m fan can physically
// fit. Every candidate below must instead fit its whole sweep circle:
// centre clearance from the polygon edge >= fan radius + margin, plus
// clearance from door/window positions so the fan never sits on a door
// swing or a window symbol.

export interface CeilingPlacementOptions {
    /** Plan calibration; fan pixel size is derived from it. Default 50. */
    pixelsPerMeter?: number;
    /** Door positions (plan pixels). Fans keep clear of door swings. */
    doors?: Array<{ position: Point }>;
    /** Window positions (plan pixels). Fans keep clear of window symbols. */
    windows?: Array<{ position: Point }>;
    /** Extra margin beyond the fan radius to the nearest wall. Default 8 px. */
    extraMarginPx?: number;
}

/**
 * Skill-derived default fan quantity for a room (load-placement.md Section 3).
 *
 * The agent kept under-counting large rooms from qualitative reasoning
 * ("safest: 1 fan") instead of applying the area table — e.g. a 26.8 m²
 * (288 sqft) lobby typed as living space got 1 fan when the table says 2
 * for anything over 22 m². Surfacing this number in the suggest response
 * makes the shortfall visible at decision time.
 *
 * Returns 0 for room types that never take ceiling fans (kitchen, pantry,
 * bathroom, toilet, balcony, veranda, terrace, corridor, foyer, staircase,
 * storage, dressing, utility, laundry, parking, pooja, other). Verandas are
 * 0 by default as semi-open space — add a fan only when the drawing shows
 * the sit-out is roofed (see load-placement Section 3).
 */
export function recommendedCeilingFanCount(roomType: string, areaSqm: number): number {
    switch (roomType) {
        case 'bedroom':
            return areaSqm > 20 ? 2 : 1;
        case 'living_room':
        case 'conference_hall':
        case 'classroom_lab':
            return areaSqm > 22 ? Math.max(2, Math.round(areaSqm / 12)) : 1;
        case 'dining':
        case 'office':
            return 1;
        default:
            return 0;
    }
}

/** Pixel radius of the 1200 mm ceiling-fan sweep at this calibration. */
export function getCeilingFanRadiusPx(pixelsPerMeter = 50): number {    try {
        return getScaledComponentSize('ceiling_fan_point', pixelsPerMeter).width / 2;
    } catch {
        return 30;
    }
}

/** Required centre-to-wall-edge clearance for a fan: sweep radius + margin. */
export function getCeilingFanClearancePx(pixelsPerMeter = 50, extraMarginPx = 8): number {
    return getCeilingFanRadiusPx(pixelsPerMeter) + Math.max(0, extraMarginPx);
}

export interface CeilingFeasibility {
    feasible: boolean;
    /** Centre clearance to the nearest polygon edge, in px. */
    edgeClearance: number;
    requiredClearance: number;
    issues: string[];
}

/**
 * Check whether a fan centred at `point` fits: whole sweep inside the room
 * polygon and clear of doors/windows. Used to annotate suggestions and
 * placements with warnings instead of silently overlapping a wall.
 */
export function checkCeilingFeasibility(
    point: Point,
    room: Room,
    opts: CeilingPlacementOptions = {}
): CeilingFeasibility {
    const ppm = opts.pixelsPerMeter && opts.pixelsPerMeter > 0 ? opts.pixelsPerMeter : 50;
    const required = getCeilingFanClearancePx(ppm, opts.extraMarginPx ?? 8);
    const fanRadius = getCeilingFanRadiusPx(ppm);
    const issues: string[] = [];

    if (!isPointInRoom(point, room)) {
        issues.push('centre is outside the room polygon');
    }
    const edgeClearance = distanceToPolygonEdge(point, room.polygon);
    if (edgeClearance < required) {
        issues.push(
            `only ${Math.round(edgeClearance)}px from the wall edge; ` +
            `a ${Math.round(fanRadius * 2)}px fan sweep needs ${Math.round(required)}px`
        );
    }

    const keepOut = fanRadius + 24;
    for (const d of opts.doors || []) {
        if (Math.hypot(d.position.x - point.x, d.position.y - point.y) < keepOut) {
            issues.push('overlaps a door position / swing');
            break;
        }
    }
    for (const w of opts.windows || []) {
        if (Math.hypot(w.position.x - point.x, w.position.y - point.y) < keepOut) {
            issues.push('overlaps a window position');
            break;
        }
    }

    return { feasible: issues.length === 0, edgeClearance, requiredClearance: required, issues };
}

/**
 * Nearest feasible fan position to an obstructed ideal point.
 *
 * Expands in rings so the deviation from the symmetric ideal is minimal and
 * always caused by a real obstruction (wall neck, door keep-out). Fixed angle
 * order makes it deterministic: the same plan always yields the same points.
 */
function spiralCeilingSearch(
    ideal: Point,
    room: Room,
    opts: CeilingPlacementOptions,
    maxRadius: number
): Point | null {
    const stepCount = 12;
    for (let radius = 4; radius <= maxRadius; radius += 4) {
        for (let i = 0; i < stepCount; i++) {
            const theta = (i / stepCount) * Math.PI * 2;
            const candidate = {
                x: ideal.x + Math.cos(theta) * radius,
                y: ideal.y + Math.sin(theta) * radius
            };
            if (checkCeilingFeasibility(candidate, room, opts).feasible) return candidate;
        }
    }
    return null;
}

/**
 * Spread `count` ceiling points evenly across a room.
 *
 * Symmetry first: the room is divided into `count` equal zones along its
 * long axis and each fan goes to its zone's exact centre — halves at 1/4
 * and 3/4 of the length, thirds at 1/6, 3/6, 5/6 — whenever that point fits
 * a full 1200 mm sweep clear of walls, doors and windows (it always does on
 * a clean rectangle). Only a real obstruction moves a fan, and then the
 * search takes the nearest feasible point to the ideal, so the deviation is
 * minimal and has a physical reason visible on the overlay.
 *
 * When fewer than `count` feasible points exist (room too narrow for that
 * many 1200 mm sweeps), returns what fits — the caller must surface a
 * geometryNote rather than forcing overlaps.
 */
export function distributeCeilingPoints(
    room: Room,
    count: number,
    opts: CeilingPlacementOptions = {}
): Point[] {
    if (count <= 0) return [];

    const ppm = opts.pixelsPerMeter && opts.pixelsPerMeter > 0 ? opts.pixelsPerMeter : 50;
    const required = getCeilingFanClearancePx(ppm, opts.extraMarginPx ?? 8);
    const fanDiameter = getCeilingFanRadiusPx(ppm) * 2;

    if (count === 1) return [getRoomInteriorPoint(room, required)];

    const bounds = getRoomBounds(room);
    if (!bounds) return [];

    // Split the bounds into `count` equal zones along the long axis. The
    // zone centre is the symmetric ideal; it is used verbatim whenever it
    // fits, otherwise the nearest feasible point to it.
    const horizontal = bounds.width >= bounds.height;
    const zoneLen = (horizontal ? bounds.width : bounds.height) / count;
    const picked: Point[] = [];
    const pickedClearance: number[] = [];

    for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        const ideal = horizontal
            ? { x: bounds.x1 + bounds.width * t, y: bounds.y1 + bounds.height / 2 }
            : { x: bounds.x1 + bounds.width / 2, y: bounds.y1 + bounds.height * t };

        const found = checkCeilingFeasibility(ideal, room, opts).feasible
            ? ideal
            : spiralCeilingSearch(ideal, room, opts, zoneLen);
        if (found) {
            picked.push(found);
            pickedClearance.push(distanceToPolygonEdge(found, room.polygon));
        }
    }

    if (picked.length === 0) {
        // Nothing fits a full sweep (e.g. a narrow passage detected as a
        // room): fall back to the widest interior point so the caller still
        // gets a best-effort position to warn about.
        return [getRoomInteriorPoint(room)];
    }

    // Guard the sweep-separation promise: if two zone winners end up closer
    // than one fan diameter (tiny room, coarse zones), keep the wider one.
    const kept: Point[] = [];
    const keptClearance: number[] = [];
    const order = picked.map((_, i) => i).sort((a, b) => pickedClearance[b] - pickedClearance[a]);
    for (const i of order) {
        if (kept.every(p => Math.hypot(p.x - picked[i].x, p.y - picked[i].y) >= fanDiameter)) {
            kept.push(picked[i]);
            keptClearance.push(pickedClearance[i]);
        }
    }

    return kept;
}

// ---------------------------------------------------------------------------
// Walls bordering a room
// ---------------------------------------------------------------------------

/**
 * Which walls bound this room, and where along each one a wall-mounted device
 * can sit.
 *
 * A wall counts as bordering the room when a sample of points along it lie
 * close to the room polygon's edge. Detected floor plans rarely have walls that
 * exactly coincide with room polygons, so an exact geometric test would find
 * nothing; the tolerance is what makes this work on real scans.
 */
export function getRoomWallSegments(
    room: Room,
    walls: Wall[],
    tolerance = 30
): WallSegmentInfo[] {
    const bounds = getRoomBounds(room);
    if (!bounds) return [];

    const center = { x: (bounds.x1 + bounds.x2) / 2, y: (bounds.y1 + bounds.y2) / 2 };
    const results: WallSegmentInfo[] = [];

    for (const wall of walls) {
        // Sample along the wall; keep the run of samples that border the room.
        const samples = 9;
        const bordering: Point[] = [];

        for (let i = 0; i <= samples; i++) {
            const t = i / samples;
            const p = {
                x: wall.startPoint.x + (wall.endPoint.x - wall.startPoint.x) * t,
                y: wall.startPoint.y + (wall.endPoint.y - wall.startPoint.y) * t
            };
            if (distanceToPolygonEdge(p, room.polygon) <= tolerance) {
                bordering.push(p);
            }
        }

        // A single sample is a corner touch, not a shared wall.
        if (bordering.length < 2) continue;

        const first = bordering[0];
        const last = bordering[bordering.length - 1];
        const midpoint = { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 };
        const length = Math.hypot(last.x - first.x, last.y - first.y);
        if (length < 20) continue;

        let angle = Math.atan2(wall.endPoint.y - wall.startPoint.y, wall.endPoint.x - wall.startPoint.x) * 180 / Math.PI;
        if (angle < 0) angle += 360;

        // Side is judged from the wall midpoint relative to the room centre.
        const dx = midpoint.x - center.x;
        const dy = midpoint.y - center.y;
        let side: WallSegmentInfo['side'];
        if (Math.abs(dx) > Math.abs(dy)) {
            side = dx > 0 ? 'east' : 'west';
        } else {
            side = dy > 0 ? 'south' : 'north';
        }

        results.push({
            wallId: wall.id,
            midpoint,
            start: first,
            end: last,
            length,
            thickness: wall.thickness,
            side,
            angle
        });
    }

    // Longest walls first: they are the ones with room for a board.
    return results.sort((a, b) => b.length - a.length);
}

/**
 * Positions along the room's walls suitable for a wall-mounted device
 * (switch board, 5A socket board, AC point, and every light — see
 * agent/skills/load-placement.md Section 2.1).
 *
 * Points are returned at fractions along each bordering wall run rather than
 * only at midpoints, so multiple boards on the same wall do not stack.
 *
 * Points sit on the wall centreline, which is where a flush-mounted device
 * belongs and where `snapToNearestWall` would put it anyway. That means they are
 * on the room polygon's boundary rather than strictly inside it, so room
 * assignment must use `findRoomForPoint`, not a bare containment test.
 */
export function getWallMountCandidates(
    room: Room,
    walls: Wall[],
    perWall = 3
): PlacementCandidate[] {
    const segments = getRoomWallSegments(room, walls);
    const candidates: PlacementCandidate[] = [];

    for (const seg of segments) {
        for (let i = 1; i <= perWall; i++) {
            const t = i / (perWall + 1);
            candidates.push({
                position: {
                    x: seg.start.x + (seg.end.x - seg.start.x) * t,
                    y: seg.start.y + (seg.end.y - seg.start.y) * t
                },
                reason: `${seg.side} wall of ${room.name || 'room'} (${Math.round(seg.length)}px run)`
            });
        }
    }

    return candidates;
}

/**
 * Doors bordering the room, with a collision-aware "beside the door" point.
 *
 * Tests against every door/window opening on the host wall (and verifies
 * point-in-polygon against `room`). Falls back to the opposite pier or an
 * adjacent perpendicular corner wall within 0.6 m of the door jamb if blocked.
 */
export function getRoomDoorAdjacencies(
    plan: FloorPlan,
    room: Room,
    tolerance = 40
): DoorAdjacency[] {
    const results: DoorAdjacency[] = [];

    for (const door of plan.doors) {
        if (distanceToPolygonEdge(door.position, room.polygon) > tolerance) continue;

        const resolved = resolveDoorAdjacentSpot(plan, door, 'inside_latch', room);
        if (!('error' in resolved)) {
            results.push({
                doorId: door.id,
                position: { ...door.position },
                wallId: door.wallId,
                besideDoor: resolved.position,
                besideWallId: resolved.wall.id,
                clearFound: true
            });
            continue;
        }

        // Fallback summary entry so room geometry inventories never hide a door
        const wall = plan.walls.find(w => w.id === door.wallId);
        let fallbackPos: Point = { ...door.position };
        if (wall) {
            const dx = wall.endPoint.x - wall.startPoint.x;
            const dy = wall.endPoint.y - wall.startPoint.y;
            const len = Math.hypot(dx, dy) || 1;
            const dist = (door.width || 0) * 0.75 + 15;
            fallbackPos = { x: door.position.x + (dx / len) * dist, y: door.position.y + (dy / len) * dist };
        }
        results.push({
            doorId: door.id,
            position: { ...door.position },
            wallId: door.wallId,
            besideDoor: fallbackPos,
            besideWallId: door.wallId,
            clearFound: false
        });
    }

    return results;
}

// ---------------------------------------------------------------------------
// Collision avoidance
// ---------------------------------------------------------------------------

/**
 * Nudge a position off any existing component that is too close.
 *
 * Without this, an agent placing a bulb and a fan from the same room centroid
 * stacks them into one unreadable glyph. Spirals outward in small steps and
 * gives up gracefully rather than moving the item somewhere absurd.
 *
 * `edgeClearance` (px) optionally keeps the nudged point that far from the
 * room polygon's edge — ceiling-fan callers pass the fan sweep clearance so
 * de-collision never shoves a fan into a wall.
 */
export function findFreePosition(
    desired: Point,
    existing: LayoutComponent[],
    minDistance = 28,
    room?: Room,
    edgeClearance = 0
): Point {
    const fits = (p: Point) => {
        if (room) {
            if (!isPointInRoom(p, room)) return false;
            if (edgeClearance > 0 && distanceToPolygonEdge(p, room.polygon) < edgeClearance) return false;
        }
        return true;
    };
    const collides = (p: Point) =>
        existing.some(c => Math.hypot(c.position.x - p.x, c.position.y - p.y) < minDistance);

    if (!collides(desired)) return fits(desired) ? desired : spiralSearch(desired, existing, minDistance, room, edgeClearance) ?? desired;

    return spiralSearch(desired, existing, minDistance, room, edgeClearance) ?? desired;
}

function spiralSearch(
    desired: Point,
    existing: LayoutComponent[],
    minDistance: number,
    room?: Room,
    edgeClearance = 0
): Point | null {
    const collides = (p: Point) =>
        existing.some(c => Math.hypot(c.position.x - p.x, c.position.y - p.y) < minDistance);
    const fits = (p: Point) => {
        if (room) {
            if (!isPointInRoom(p, room)) return false;
            if (edgeClearance > 0 && distanceToPolygonEdge(p, room.polygon) < edgeClearance) return false;
        }
        return true;
    };

    const stepCount = 12;
    for (let ring = 1; ring <= 6; ring++) {
        const radius = minDistance * ring;
        for (let i = 0; i < stepCount; i++) {
            const theta = (i / stepCount) * Math.PI * 2;
            const candidate = {
                x: desired.x + Math.cos(theta) * radius,
                y: desired.y + Math.sin(theta) * radius
            };
            if (!fits(candidate)) continue;
            if (!collides(candidate)) return candidate;
        }
    }

    return null;
}

/**
 * Snap a wall-mounted device onto the nearest wall and report the wall's angle,
 * so the symbol can be rotated to sit flush.
 */
export function snapToNearestWall(
    point: Point,
    walls: Wall[],
    maxDistance = 60
): { position: Point; wallId: string; rotation: number } | null {
    let bestWall: Wall | null = null;
    let bestPoint: Point | null = null;
    let bestDistance = maxDistance;

    for (const wall of walls) {
        const closest = closestPointOnWall(point, wall);
        const d = Math.hypot(closest.x - point.x, closest.y - point.y);
        if (d < bestDistance) {
            bestDistance = d;
            bestWall = wall;
            bestPoint = closest;
        }
    }

    if (!bestWall || !bestPoint) return null;

    const rotation = Math.atan2(
        bestWall.endPoint.y - bestWall.startPoint.y,
        bestWall.endPoint.x - bestWall.startPoint.x
    ) * 180 / Math.PI;

    return { position: bestPoint, wallId: bestWall.id, rotation };
}

// ---------------------------------------------------------------------------
// Wall-mounted fitting orientation (bulb / tube_light / switch boards)
// ---------------------------------------------------------------------------
//
// Icon conventions (see /public/layout/*.svg) — every icon below is drawn as
// a wall-mount top view with an explicit base side:
//   - bulb:       LEFT edge (-x) = mounting base on the wall face,
//                 RIGHT (+x) = bulb circle facing the room.
//                 Long axis must sit PERPENDICULAR to the wall.
//   - tube_light, point_switch_board, avg_5a_switch_board:
//                 TOP edge (-y) = mounting base (strip or line) on the wall face,
//                 BOTTOM (+y) = tube / plate face / stem toward the room.
//                 Long axis (x) runs PARALLEL to the wall.
//
// Snapping these types to the wall centreline with `rotation = wallAngle`
// leaves the bulb lying parallel to the wall (base buried) and the tube /
// boards straddling inside the wall body — and on a partition wall there is no
// record of which of the two rooms the fitting serves. These types must
// instead be offset into the served room so the base touches the wall face,
// with the rotation chosen so the "room side" of the icon points at that room.
// Dragging the fitting across the wall re-seats it to face the new side.

/**
 * Component types seated with room-side awareness: base on the wall face,
 * face toward the served room, flipping when dragged across a partition wall.
 * Bulbs seat perpendicular; tube_lights and both switch boards seat parallel.
 */
export const ROOM_SIDE_SEATED_TYPES: ReadonlySet<string> = new Set([
    'bulb',
    'tube_light',
    'point_switch_board',
    'avg_5a_switch_board'
]);

/** True when a type is seated base-on-wall, face-toward-room (see above). */
export function needsRoomSideSeating(type: string): boolean {
    return ROOM_SIDE_SEATED_TYPES.has(type);
}

/**
 * Text-labelled wall units (AC indoor unit, geyser) that must read as mounted
 * in their served room's wall so ownership is obvious, but must NOT flip —
 * a 180° flip would render their "AC" / "G" labels upside down. They seat
 * parallel to the wall, sunk slightly into its room-side face, with the
 * rotation normalised so the label stays upright.
 */
export const UPRIGHT_WALL_SEATED_TYPES: ReadonlySet<string> = new Set([
    'ac_point',
    'geyser_point'
]);

/** True when a type is seated offset-into-room with an upright label. */
export function needsUprightWallSeating(type: string): boolean {
    return UPRIGHT_WALL_SEATED_TYPES.has(type);
}

/**
 * True for every type that seats off the wall face toward its room (flipping
 * types plus upright-label types). Use this at placement call sites.
 */
export function needsWallSeating(type: string): boolean {
    return ROOM_SIDE_SEATED_TYPES.has(type) || UPRIGHT_WALL_SEATED_TYPES.has(type);
}

/**
 * Normalise a wall angle so text-bearing icons stay readable: folds the
 * 180° ambiguity of wall direction (start→end order) into (-90°, 90°], so a
 * horizontal wall always yields 0° (never upside-down 180°) while staying
 * parallel to the wall.
 */
export function uprightWallAngle(wallAngle: number): number {
    let a = wallAngle;
    while (a > 90) a -= 180;
    while (a <= -90) a += 180;
    return a;
}

export interface WallMountOrientation {
    /** Final centre position (already offset off the wall face into the room). */
    position: Point;
    /** Wall the component was seated on. */
    wallId: string;
    /** Rotation in degrees (-180..180], matching snapToNearestWall convention. */
    rotation: number;
}

function wallUnitVector(wall: Wall): Point {
    const dx = wall.endPoint.x - wall.startPoint.x;
    const dy = wall.endPoint.y - wall.startPoint.y;
    const len = Math.hypot(dx, dy);
    if (len <= 1e-6) return { x: 1, y: 0 };
    return { x: dx / len, y: dy / len };
}

/**
 * Pick the wall normal that points toward the served room.
 *
 * Preference order: explicit room interior point, then the side the cursor /
 * requested point approached from, then a deterministic default. The default
 * matters because getWallMountCandidates returns points exactly ON the wall
 * line, where the approach vector has zero length.
 */
function roomSideNormal(
    snapPoint: Point,
    wall: Wall,
    roomInterior?: Point | null,
    approachVector?: Point | null
): Point {
    const u = wallUnitVector(wall);
    // Two unit normals (screen coords, y down — handedness does not matter,
    // we just need both perpendicular options).
    const n1 = { x: -u.y, y: u.x };
    const n2 = { x: u.y, y: -u.x };

    const pickBy = (vx: number, vy: number): Point | null => {
        if (Math.hypot(vx, vy) < 1e-6) return null;
        const d1 = vx * n1.x + vy * n1.y;
        const d2 = vx * n2.x + vy * n2.y;
        // Ties (point exactly on the line) fall back to n1 deterministically.
        return d2 > d1 ? n2 : n1;
    };

    if (roomInterior) {
        const picked = pickBy(roomInterior.x - snapPoint.x, roomInterior.y - snapPoint.y);
        if (picked) return picked;
    }
    if (approachVector) {
        const picked = pickBy(approachVector.x, approachVector.y);
        if (picked) return picked;
    }
    return n1;
}

/**
 * Seat a wall fitting toward its served room.
 *
 * Seating modes:
 *   - 'bulb': perpendicular, base on the wall face, globe into the room.
 *   - tube_light / switch boards: parallel, base on the wall face, flipping
 *     to face whichever room they serve.
 *   - ac_point / geyser_point: parallel, sunk slightly into the wall face on
 *     the room side so ownership is obvious, but never flipped — rotation is
 *     normalised upright so labels stay readable.
 *   - anything else passes through flush on the wall centreline.
 *
 * @param type          Component type (other types pass through flush)
 * @param snapPoint     Closest point on the wall centreline
 * @param wall          Host wall (thickness used to clear the wall face)
 * @param opts.roomInterior   A point known to be inside the served room
 * @param opts.approach       Raw click/requested point minus snapPoint
 * @param opts.pixelsPerMeter Plan calibration for real-world icon size
 */
export function orientComponentOnWall(
    type: string,
    snapPoint: Point,
    wall: Wall,
    opts: {
        roomInterior?: Point | null;
        approach?: Point | null;
        pixelsPerMeter?: number;
        targetRoom?: Room | null;
        faceOutsideRoom?: boolean;
    } = {}
): WallMountOrientation {
    const wallAngle = Math.atan2(
        wall.endPoint.y - wall.startPoint.y,
        wall.endPoint.x - wall.startPoint.x
    ) * 180 / Math.PI;

    if (!needsWallSeating(type)) {
        return { position: { ...snapPoint }, wallId: wall.id, rotation: wallAngle };
    }

    const ppm = opts.pixelsPerMeter && opts.pixelsPerMeter > 0 ? opts.pixelsPerMeter : 50;
    let size = { width: 24, height: 24 };
    try {
        size = getScaledComponentSize(type as any, ppm);
    } catch {
        // Fall back to the default above; orientation still applies.
    }

    let normal = roomSideNormal(snapPoint, wall, opts.roomInterior, opts.approach);
    if (opts.targetRoom?.polygon && opts.targetRoom.polygon.length >= 3) {
        const u = wallUnitVector(wall);
        const n1 = { x: -u.y, y: u.x };
        const n2 = { x: u.y, y: -u.x };
        const probeBase = (wall.thickness || 0) / 2 + 12;
        const n1Inside = isPointInRoom({ x: snapPoint.x + n1.x * probeBase, y: snapPoint.y + n1.y * probeBase }, opts.targetRoom);
        const n2Inside = isPointInRoom({ x: snapPoint.x + n2.x * probeBase, y: snapPoint.y + n2.y * probeBase }, opts.targetRoom);
        if (n1Inside !== n2Inside) {
            if (opts.faceOutsideRoom) {
                normal = n1Inside ? n2 : n1;
            } else {
                normal = n1Inside ? n1 : n2;
            }
        }
    }
    const clearance = 2; // px gap so the base sits visibly on the wall face
    const halfThickness = (wall.thickness || 0) / 2;

    if (type === 'bulb') {
        // Icon forward (+x, base -> bulb) must equal the room-side normal.
        const rotation = Math.atan2(normal.y, normal.x) * 180 / Math.PI;
        const offset = halfThickness + size.width / 2 + clearance;
        return {
            position: { x: snapPoint.x + normal.x * offset, y: snapPoint.y + normal.y * offset },
            wallId: wall.id,
            rotation
        };
    }

    // ac_point / geyser_point: sunk slightly INTO the wall face on the room
    // side so the unit reads as mounted in that room's wall (and ownership is
    // obvious), but keep the label upright — never flip.
    if (needsUprightWallSeating(type)) {
        const rotation = uprightWallAngle(wallAngle);
        const embed = 4; // px the unit sinks into the wall face — mounted look
        const offset = Math.max(0, halfThickness + size.height / 2 - embed);
        return {
            position: { x: snapPoint.x + normal.x * offset, y: snapPoint.y + normal.y * offset },
            wallId: wall.id,
            rotation
        };
    }

    // tube_light and both switch boards: icon "out of wall" direction
    // (+y, base -> tube / plate face) must equal the room-side normal.
    // Rotating (0,1) by R gives (-sinR, cosR), so R = atan2(-nx, ny).
    // The long axis stays parallel to the wall.
    const rotation = Math.atan2(-normal.x, normal.y) * 180 / Math.PI;
    const offset = halfThickness + size.height / 2 + clearance;
    return {
        position: { x: snapPoint.x + normal.x * offset, y: snapPoint.y + normal.y * offset },
        wallId: wall.id,
        rotation
    };
}

export interface WallSeatingCheck {
    /** True when the fitting is close enough to a wall to read as mounted. */
    seated: boolean;
    /** Distance in px from the fitting centre to the nearest wall centreline. */
    distancePx: number;
    /** Largest distance in px that still counts as mounted for this type. */
    allowedPx: number;
    /** Nearest wall, if any wall exists. */
    wallId: string | null;
}

/**
 * Is this wall-mounted fitting actually ON a wall, or floating in open area?
 *
 * The seating logic only engages near a detected wall line: an agent that
 * hand-picks coordinates mid-room (e.g. to dodge crowding) sails past the snap
 * radius, and the old validator waved it through because it only gated on
 * "inside some room". A 5A board floating mid-office is the observed failure.
 *
 * Allowance mirrors the seating math — wall half-thickness plus the fitting's
 * perpendicular half-extent (bulb length for perpendicular bulbs, icon depth
 * for parallel types, footprint for centred types) plus slack for rounding and
 * manual nudges. A genuinely floating item misses by an order of magnitude
 * more, so this does not false-positive on seated fittings.
 */
export function checkWallSeating(
    position: Point,
    type: string,
    walls: Wall[],
    pixelsPerMeter = 50
): WallSeatingCheck {
    if (!walls || walls.length === 0) {
        // No walls to judge against (degenerate plan) — do not pile on.
        return { seated: true, distancePx: 0, allowedPx: 0, wallId: null };
    }

    let bestWall: Wall | null = null;
    let bestDistance = Number.MAX_VALUE;
    for (const wall of walls) {
        const closest = closestPointOnWall(position, wall);
        const d = Math.hypot(closest.x - position.x, closest.y - position.y);
        if (d < bestDistance) {
            bestDistance = d;
            bestWall = wall;
        }
    }
    if (!bestWall) {
        return { seated: true, distancePx: 0, allowedPx: 0, wallId: null };
    }

    const ppm = pixelsPerMeter > 0 ? pixelsPerMeter : 50;
    let size = { width: 24, height: 24 };
    try {
        size = getScaledComponentSize(type as any, ppm);
    } catch {
        // Keep the default; the distance test still applies.
    }

    // Perpendicular half-extent: what legitimately separates a seated fitting's
    // centre from the wall centreline, beyond the wall's own half-thickness.
    const perpHalf = type === 'bulb'
        ? size.width / 2
        : (needsRoomSideSeating(type) || needsUprightWallSeating(type))
            ? size.height / 2
            : Math.max(size.width, size.height) / 2;

    const allowed = (bestWall.thickness || 0) / 2 + perpHalf + 10;
    return {
        seated: bestDistance <= allowed,
        distancePx: Math.round(bestDistance),
        allowedPx: Math.round(allowed),
        wallId: bestWall.id
    };
}

// ---------------------------------------------------------------------------
// Door / window opening clearance for switch boards
// ---------------------------------------------------------------------------
//
// A switch board concreted over a door or window span is unusable: the opening
// has no wall body to chase conduit into and the board blocks the leaf. The
// observed failure was an agent centring point and 5A boards on door spans.
// Boards belong on clear wall beside openings, never overlapping their spans.
// (Lights are deliberately exempt — a bathroom bulb goes above the door and a
// kitchen tube above the window — as are exhaust fans, which share the window
// wall by design.)

/**
 * Switch-board AND distribution-board types that must keep clear of door and
 * window spans. A board concreted over an opening is unusable — no wall body
 * to fix to, and it blocks the leaf. DBs mount under the wall line but never
 * on an opening.
 */
const DOOR_AND_WINDOW_BLOCKED_TYPES = new Set([
    'point_switch_board', 'spn_db', 'htpn_db', 'vtpn_db',
    'main_switch', 'changeover_switch', 'mccb_enclosure', 'rccb', 'air_circulator'
]);

const DOOR_ONLY_BLOCKED_TYPES = new Set([
    'avg_5a_switch_board', 'power_socket_16a', 'industrial_socket_32a'
]);

export const OPENING_CLEAR_TYPES: ReadonlySet<string> = new Set([
    ...DOOR_AND_WINDOW_BLOCKED_TYPES,
    ...DOOR_ONLY_BLOCKED_TYPES
]);

/** True when a type must clear at least doors (or both doors and windows) in 3D elevation. */
export function needsOpeningClearance(type: string): boolean {
    return OPENING_CLEAR_TYPES.has(type);
}

export interface WallOpening {
    id: string;
    kind: 'door' | 'window';
    /** Centre of the opening. */
    position: Point;
    /** Half the opening's span along the wall. */
    halfWidth: number;
}

/**
 * Every door and window on the plan as wall-span blockers.
 */
export function planOpenings(plan: FloorPlan): WallOpening[] {
    return [
        ...(plan.doors || []).map(d => ({
            id: d.id,
            kind: 'door' as const,
            position: { ...d.position },
            halfWidth: (d.width || 0) / 2
        })),
        ...(plan.windows || []).map(w => ({
            id: w.id,
            kind: 'window' as const,
            position: { ...w.position },
            halfWidth: (w.width || 0) / 2
        }))
    ];
}

/**
 * Returns only the openings that physically block `type` in 3D elevation.
 * High fittings (> 2.1 m) return []; low sockets (< 0.9 m) return doors only;
 * mid-height switchboards/DBs (1.2-1.35 m) return both doors and windows.
 */
export function planOpeningsForType(plan: FloorPlan, type: string): WallOpening[] {
    if (DOOR_AND_WINDOW_BLOCKED_TYPES.has(type)) {
        return planOpenings(plan);
    }
    if (DOOR_ONLY_BLOCKED_TYPES.has(type)) {
        return planOpenings(plan).filter(o => o.kind === 'door');
    }
    return [];
}

export interface OpeningClearance {
    /** True when the fitting overlaps no door/window span on this wall. */
    clear: boolean;
    /** Smallest edge-to-edge gap along the wall (negative = overlapping). */
    gapPx: number;
    kind: 'door' | 'window' | null;
    openingId: string | null;
}

function alongWallCoord(p: Point, wall: Wall, unit: Point): number {
    return (p.x - wall.startPoint.x) * unit.x + (p.y - wall.startPoint.y) * unit.y;
}

/**
 * Edge-to-edge gap between a fitting sitting on `wall` and every door/window
 * span on that same wall. Openings far off the wall line are ignored, so a
 * window on the far side of the building never blocks.
 *
 * @param fittingHalfWidth  Half the fitting's extent along the wall.
 * @param margin            Extra clear wall required past the fitting edge.
 */
export function checkOpeningClearance(
    position: Point,
    wall: Wall,
    openings: WallOpening[],
    fittingHalfWidth: number,
    margin = 10
): OpeningClearance {
    const unit = wallUnitVector(wall);
    const s0 = alongWallCoord(position, wall, unit);
    const offWallTolerance = (wall.thickness || 0) / 2 + 20;

    let result: OpeningClearance = { clear: true, gapPx: Number.MAX_VALUE, kind: null, openingId: null };

    for (const opening of openings) {
        const anchor = closestPointOnWall(opening.position, wall);
        if (Math.hypot(anchor.x - opening.position.x, anchor.y - opening.position.y) > offWallTolerance) {
            continue;
        }
        const sc = alongWallCoord(anchor, wall, unit);
        const gap = Math.abs(s0 - sc) - (opening.halfWidth + fittingHalfWidth + margin);
        if (gap < result.gapPx) {
            result = { clear: gap >= 0, gapPx: Math.round(gap), kind: opening.kind, openingId: opening.id };
        }
    }

    if (result.gapPx === Number.MAX_VALUE) {
        return { clear: true, gapPx: Number.MAX_VALUE, kind: null, openingId: null };
    }
    return result;
}

/**
 * Slide a fitting along its wall until it clears every door/window span.
 *
 * Moves to the nearest clear edge, re-checking after each move (openings can
 * cluster). The perpendicular offset off the wall is preserved — this only
 * changes the along-wall coordinate. Gives up past `maxSlide` px and returns
 * best-effort; the validator flags whatever is left.
 */
export function slideClearOfOpenings(
    position: Point,
    wall: Wall,
    openings: WallOpening[],
    fittingHalfWidth: number,
    margin = 10,
    maxSlide = 160
): Point {
    const unit = wallUnitVector(wall);
    const sOrigin = alongWallCoord(position, wall, unit);
    let s = sOrigin;

    for (let i = 0; i < 8; i++) {
        // Measure from the candidate's wall-line anchor so the perpendicular
        // seating offset never leaks into the along-wall gap.
        const probe = { x: position.x + unit.x * (s - sOrigin), y: position.y + unit.y * (s - sOrigin) };
        const check = checkOpeningClearance(probe, wall, openings, fittingHalfWidth, margin);
        if (check.clear) break;

        // Nearest edge of the worst interval wins; ties go room-ward (+s).
        let worst: { sc: number; half: number } | null = null;
        let worstGap = Number.MAX_VALUE;
        const offWallTolerance = (wall.thickness || 0) / 2 + 20;
        for (const opening of openings) {
            const anchor = closestPointOnWall(opening.position, wall);
            if (Math.hypot(anchor.x - opening.position.x, anchor.y - opening.position.y) > offWallTolerance) continue;
            const sc = alongWallCoord(anchor, wall, unit);
            const half = opening.halfWidth + fittingHalfWidth + margin;
            const gap = Math.abs(s - sc) - half;
            if (gap < worstGap) {
                worstGap = gap;
                worst = { sc, half };
            }
        }
        if (!worst || worstGap >= 0) break;
        s = s < worst.sc ? worst.sc - worst.half : worst.sc + worst.half;
        if (Math.abs(s - sOrigin) > maxSlide) {
            s = sOrigin + Math.sign(s - sOrigin) * maxSlide;
            break;
        }
    }

    return { x: position.x + unit.x * (s - sOrigin), y: position.y + unit.y * (s - sOrigin) };
}

/**
 * Is this wall segment on the building's outer boundary, as seen from `room`?
 *
 * Steps perpendicular off the wall, away from the room, and asks what is on the
 * far side. Nothing → boundary (external) wall. Another room → partition wall.
 *
 * This replaces a midpoint-counting heuristic that was wrong in a way that
 * mattered. That version asked "how many rooms is this wall's MIDPOINT near?"
 * and called the wall internal when the answer was 2 or more. On a real flat the
 * long perimeter walls run past several rooms, so their midpoints sit next to two
 * of them and every one of those walls was misclassified as a partition. In an
 * observed agent run an entire bedroom reported zero external walls, which left
 * its AC point with no legal position and cost several turns of retrying.
 *
 * Looking at what is physically on the other side is both more accurate and
 * easier to reason about, and it is inherently per-room: the same wall can be
 * boundary for the room on one side and irrelevant to a room further along.
 */
export function isWallSegmentExternal(
    seg: WallSegmentInfo,
    room: Room,
    plan: FloorPlan
): boolean {
    const dx = seg.end.x - seg.start.x;
    const dy = seg.end.y - seg.start.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) return false;

    // Unit normal to the wall.
    let nx = -dy / len;
    let ny = dx / len;

    // Pick outward normal locally at the segment midpoint (so L/U-shaped rooms
    // whose global interior centroid sits across a leg don't flip the normal).
    const probeIn = Math.max(seg.thickness || 0, 10) / 2 + 16;
    const midPlusIn = isPointInRoom({ x: seg.midpoint.x + nx * probeIn, y: seg.midpoint.y + ny * probeIn }, room);
    const midMinusIn = isPointInRoom({ x: seg.midpoint.x - nx * probeIn, y: seg.midpoint.y - ny * probeIn }, room);
    if (midPlusIn !== midMinusIn) {
        if (midPlusIn) {
            nx = -nx;
            ny = -ny;
        }
    } else {
        const inside = getRoomInteriorPoint(room);
        const toInside = { x: inside.x - seg.midpoint.x, y: inside.y - seg.midpoint.y };
        if (nx * toInside.x + ny * toInside.y > 0) {
            nx = -nx;
            ny = -ny;
        }
    }

    // Clear the wall's own thickness plus the slack between detected room
    // polygons and wall centrelines, then a little more so we land solidly in
    // whatever is beyond.
    const probe = Math.max(seg.thickness || 0, 10) / 2 + 34;

    const others = plan.rooms.filter(r => r.id !== room.id && r.polygon && r.polygon.length >= 3);

    let outsideHits = 0;
    let samples = 0;
    for (const t of [0.2, 0.35, 0.5, 0.65, 0.8]) {
        const base = {
            x: seg.start.x + dx * t,
            y: seg.start.y + dy * t
        };
        const pPlus = { x: base.x + nx * probe, y: base.y + ny * probe };
        samples++;
        if (!isPointInRoom(pPlus, room) && !others.some(r => isPointInRoom(pPlus, r))) outsideHits++;
    }

    // Majority rules, so one odd probe (a doorway, a detection artefact) does not
    // flip the answer.
    return outsideHits * 2 > samples;
}

/**
 * Identify walls that lie on the building's outer perimeter.
 *
 * A wall counts as external when at least one room that borders it sees open air
 * on the far side. Walls bordering no room at all are treated as external, since
 * on a detected plan those are usually perimeter or annotation walls.
 */
export function getExternalWalls(plan: FloorPlan): Set<string> {
    const external = new Set<string>();
    const bordered = new Set<string>();

    for (const room of plan.rooms) {
        for (const seg of getRoomWallSegments(room, plan.walls)) {
            bordered.add(seg.wallId);
            if (isWallSegmentExternal(seg, room, plan)) {
                external.add(seg.wallId);
            }
        }
    }

    for (const wall of plan.walls) {
        if (!bordered.has(wall.id)) external.add(wall.id);
    }

    // A plan where nothing looks external means the geometry is degenerate
    // (single room, or rooms not aligned to walls). Returning everything keeps
    // callers working; they surface a warning of their own.
    return external.size > 0 ? external : new Set(plan.walls.map(w => w.id));
}

/**
 * Wall-mount candidates restricted to external (boundary) walls only.
 *
 * Used for AC points and exhaust fans, which MUST be on the building perimeter
 * so the outdoor unit / vent reaches the outside.
 */
export function getExternalWallMountCandidates(
    room: Room,
    plan: FloorPlan,
    perWall = 3
): PlacementCandidate[] {
    // Per-room test rather than the plan-wide set: a wall can be this room's
    // boundary wall while also bordering another room further along its run.
    const segments = getRoomWallSegments(room, plan.walls)
        .filter(seg => isWallSegmentExternal(seg, room, plan));

    const candidates: PlacementCandidate[] = [];
    for (const seg of segments) {
        for (let i = 1; i <= perWall; i++) {
            const t = i / (perWall + 1);
            candidates.push({
                position: {
                    x: seg.start.x + (seg.end.x - seg.start.x) * t,
                    y: seg.start.y + (seg.end.y - seg.start.y) * t
                },
                reason: `External ${seg.side} wall of ${room.name || 'room'} (${Math.round(seg.length)}px run)`
            });
        }
    }

    // If no external walls border this room, fall back to all walls with a warning
    if (candidates.length === 0) {
        return getWallMountCandidates(room, plan.walls, perWall).map(c => ({
            ...c,
            reason: c.reason + ' [WARNING: no external wall found, using internal wall]'
        }));
    }

    return candidates;
}

// ---------------------------------------------------------------------------
// 3-Tier Split AC Wall Policy Helpers
// ---------------------------------------------------------------------------

export const AC_SLOT_WIDTH_M = 1.1;      // ~1.0 m IDU casing + side clearance
export const AC_MIN_GAP_M = 1.5;         // minimum center-to-center spacing between two ACs on the same wall
export const CORNER_SNAP_TOL_M = 0.25;   // L-corner / T-junction tolerance for touching external walls
export const MAX_CORNER_DIST_M = 2.5;    // warning threshold from external-wall junction on Tier-2 internal walls
export const AC_CORNER_MARGIN_M = 0.45;  // corner inset for Tier-2 suggested positions

const AC_UNIT_TYPES = new Set(['split_ac', 'ac_point', 'window_ac', 'cassette_ac']);

export interface WallAcSpanCheck {
    hasClearSpan: boolean;
    /** Valid center coordinate intervals [lo, hi] in px along `seg.start -> seg.end`. */
    validCenterIntervals: Array<[number, number]>;
}

export interface TouchingExternalWall {
    wall: Wall;
    tag: string | null;
    /** Closest point along the host wall segment to the external wall junction. */
    junctionPoint: Point;
    distancePx: number;
}

export interface AcPlacementCandidate extends PlacementCandidate {
    placementTier: 'external' | 'adjacent_to_external';
    oduExitWallTag: string | null;
    wallTag: string | null;
}

function closestPointOnSegment(p: Point, a: Point, b: Point): Point {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= 1e-8) return { ...a };
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
    return { x: a.x + dx * t, y: a.y + dy * t };
}

function segmentToSegmentDist(a1: Point, a2: Point, b1: Point, b2: Point): number {
    const cross = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    const onSeg = (p: Point, q: Point, r: Point) =>
        q.x <= Math.max(p.x, r.x) + 1e-6 && q.x >= Math.min(p.x, r.x) - 1e-6 &&
        q.y <= Math.max(p.y, r.y) + 1e-6 && q.y >= Math.min(p.y, r.y) - 1e-6;
    const d1 = cross(b1, b2, a1);
    const d2 = cross(b1, b2, a2);
    const d3 = cross(a1, a2, b1);
    const d4 = cross(a1, a2, b2);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
        return 0;
    }
    if (Math.abs(d1) < 1e-6 && onSeg(b1, a1, b2)) return 0;
    if (Math.abs(d2) < 1e-6 && onSeg(b1, a2, b2)) return 0;
    if (Math.abs(d3) < 1e-6 && onSeg(a1, b1, a2)) return 0;
    if (Math.abs(d4) < 1e-6 && onSeg(a1, b2, a2)) return 0;
    return Math.min(
        distancePointToSegment(a1, b1, b2),
        distancePointToSegment(a2, b1, b2),
        distancePointToSegment(b1, a1, a2),
        distancePointToSegment(b2, a1, a2)
    );
}

function subtractIntervals(
    base: Array<[number, number]>,
    blocked: Array<[number, number]>
): Array<[number, number]> {
    let intervals = base.filter(([a, b]) => b > a + 1e-6);
    for (const [bLo, bHi] of blocked) {
        if (bHi <= bLo) continue;
        const next: Array<[number, number]> = [];
        for (const [a, b] of intervals) {
            if (bHi <= a || bLo >= b) {
                next.push([a, b]);
            } else {
                if (bLo > a + 1e-6) next.push([a, bLo]);
                if (bHi < b - 1e-6) next.push([bHi, b]);
            }
        }
        intervals = next;
    }
    return intervals;
}

/**
 * Check whether a wall segment has at least `requiredWidthM` of solid span clear of
 * doors, windows, and existing ACs (on either side of shared walls) with >= `minGapM`
 * center-to-center AC separation.
 */
export function hasClearWallSpan(
    seg: WallSegmentInfo,
    plan: FloorPlan,
    existingComponents: LayoutComponent[] = plan.components,
    options: {
        requiredWidthM?: number;
        excludeOpenings?: boolean;
        existingAcGapM?: number;
        cornerInsetM?: number;
    } = {}
): WallAcSpanCheck {
    const ppm = plan.pixelsPerMeter > 0 ? plan.pixelsPerMeter : 50;
    const reqWidthPx = (options.requiredWidthM ?? AC_SLOT_WIDTH_M) * ppm;
    const halfReqPx = reqWidthPx / 2;
    const minAcGapPx = (options.existingAcGapM ?? AC_MIN_GAP_M) * ppm;
    const cornerInsetPx = (options.cornerInsetM ?? 0) * ppm;

    const dx = seg.end.x - seg.start.x;
    const dy = seg.end.y - seg.start.y;
    const segLen = Math.hypot(dx, dy);
    if (segLen < reqWidthPx + cornerInsetPx * 2) {
        return { hasClearSpan: false, validCenterIntervals: [] };
    }

    const ux = dx / segLen;
    const uy = dy / segLen;
    const projectAlongSeg = (p: Point) => (p.x - seg.start.x) * ux + (p.y - seg.start.y) * uy;

    const spanBlocked: Array<[number, number]> = [];
    const openingMarginPx = Math.max(4, 0.1 * ppm);
    const openingPerpTol = (seg.thickness || 10) / 2 + 24;

    if (options.excludeOpenings !== false) {
        for (const op of planOpenings(plan)) {
            if (distancePointToSegment(op.position, seg.start, seg.end) > openingPerpTol) continue;
            const sc = projectAlongSeg(op.position);
            spanBlocked.push([sc - op.halfWidth - openingMarginPx, sc + op.halfWidth + openingMarginPx]);
        }
    }

    const acPerpTol = (seg.thickness || 10) / 2 + Math.max(24, 0.5 * ppm);
    const acCenterBlocked: Array<[number, number]> = [];
    for (const comp of existingComponents) {
        if (!AC_UNIT_TYPES.has(comp.type)) continue;
        if (distancePointToSegment(comp.position, seg.start, seg.end) > acPerpTol) continue;
        const sc = projectAlongSeg(comp.position);
        spanBlocked.push([sc - halfReqPx, sc + halfReqPx]);
        acCenterBlocked.push([sc - minAcGapPx, sc + minAcGapPx]);
    }

    const freeSpans = subtractIntervals([[cornerInsetPx, segLen - cornerInsetPx]], spanBlocked)
        .filter(([a, b]) => b - a >= reqWidthPx);

    const centerRanges: Array<[number, number]> = freeSpans.map(([a, b]) => [a + halfReqPx, b - halfReqPx]);
    const validCenterIntervals = subtractIntervals(centerRanges, acCenterBlocked)
        .filter(([lo, hi]) => hi >= lo - 1e-6)
        .map(([lo, hi]): [number, number] => [lo, Math.max(lo, hi)]);

    return {
        hasClearSpan: validCenterIntervals.length > 0,
        validCenterIntervals
    };
}

/**
 * Find external walls that touch or intersect `seg` (L-corner or T-junction),
 * sorted closest first.
 */
export function findTouchingExternalWalls(
    seg: { wallId: string; start: Point; end: Point },
    plan: FloorPlan,
    room?: Room
): TouchingExternalWall[] {
    const ppm = plan.pixelsPerMeter > 0 ? plan.pixelsPerMeter : 50;
    const baseTolPx = Math.max(12, CORNER_SNAP_TOL_M * ppm);
    const tolPx = room ? Math.max(40, baseTolPx + 30) : baseTolPx;
    const externalIds = getExternalWalls(plan);
    const tags = buildPlanTagMaps(plan);

    const results: TouchingExternalWall[] = [];
    for (const ext of plan.walls) {
        if (ext.id === seg.wallId) continue;
        // Require ext to be a plan external wall (and not solely a non-external partition)
        if (!externalIds.has(ext.id)) continue;

        const dist = segmentToSegmentDist(seg.start, seg.end, ext.startPoint, ext.endPoint);
        if (dist > tolPx) continue;

        const candidates: Array<{ pt: Point; d: number }> = [
            { pt: { ...seg.start }, d: distancePointToSegment(seg.start, ext.startPoint, ext.endPoint) },
            { pt: { ...seg.end }, d: distancePointToSegment(seg.end, ext.startPoint, ext.endPoint) },
            {
                pt: closestPointOnSegment(ext.startPoint, seg.start, seg.end),
                d: distancePointToSegment(ext.startPoint, seg.start, seg.end)
            },
            {
                pt: closestPointOnSegment(ext.endPoint, seg.start, seg.end),
                d: distancePointToSegment(ext.endPoint, seg.start, seg.end)
            }
        ];
        candidates.sort((a, b) => a.d - b.d);

        results.push({
            wall: ext,
            tag: tags.wallIdToTag.get(ext.id) ?? null,
            junctionPoint: candidates[0].pt,
            distancePx: dist
        });
    }

    return results.sort((a, b) => a.distancePx - b.distancePx);
}

/**
 * Minimum distance (px) from `point` to any touching external-wall junction.
 */
export function minDistToExternalJunction(point: Point, touchingExt: TouchingExternalWall[]): number {
    if (touchingExt.length === 0) return Number.POSITIVE_INFINITY;
    let best = Number.POSITIVE_INFINITY;
    for (const ext of touchingExt) {
        const d = Math.hypot(point.x - ext.junctionPoint.x, point.y - ext.junctionPoint.y);
        if (d < best) best = d;
    }
    return best;
}

/**
 * Return external wall segments of `room` that still have clear space for a Split AC.
 */
export function getAvailableExternalAcSegments(
    room: Room,
    plan: FloorPlan,
    existingComponents: LayoutComponent[] = plan.components
): Array<WallSegmentInfo & { tag: string | null; acSpan: WallAcSpanCheck }> {
    const tags = buildPlanTagMaps(plan);
    const segments = getRoomWallSegments(room, plan.walls)
        .filter(seg => isWallSegmentExternal(seg, room, plan));

    const available: Array<WallSegmentInfo & { tag: string | null; acSpan: WallAcSpanCheck }> = [];
    for (const seg of segments) {
        const acSpan = hasClearWallSpan(seg, plan, existingComponents, {
            requiredWidthM: AC_SLOT_WIDTH_M,
            excludeOpenings: true,
            existingAcGapM: AC_MIN_GAP_M
        });
        if (acSpan.hasClearSpan) {
            available.push({
                ...seg,
                tag: tags.wallIdToTag.get(seg.wallId) ?? null,
                acSpan
            });
        }
    }
    return available;
}

/**
 * Return internal wall segments of `room` that directly touch/intersect at least one external wall.
 */
export function getExternalTouchingInternalAcSegments(
    room: Room,
    plan: FloorPlan
): Array<WallSegmentInfo & { tag: string | null; touchingExt: TouchingExternalWall[] }> {
    const tags = buildPlanTagMaps(plan);
    const segments = getRoomWallSegments(room, plan.walls)
        .filter(seg => !isWallSegmentExternal(seg, room, plan));

    const results: Array<WallSegmentInfo & { tag: string | null; touchingExt: TouchingExternalWall[] }> = [];
    for (const seg of segments) {
        const touchingExt = findTouchingExternalWalls(seg, plan, room);
        if (touchingExt.length > 0) {
            results.push({
                ...seg,
                tag: tags.wallIdToTag.get(seg.wallId) ?? null,
                touchingExt
            });
        }
    }
    return results;
}

/**
 * 3-Tier Split AC wall-mount candidates for `room`:
 *   Tier 1 — External walls with clear span away from doors, windows & existing ACs.
 *   Tier 2 — Internal walls touching an external wall, scored closest to the external corner.
 */
export function getAcWallMountCandidates(
    room: Room,
    plan: FloorPlan,
    perWall = 3
): AcPlacementCandidate[] {
    const ppm = plan.pixelsPerMeter > 0 ? plan.pixelsPerMeter : 50;
    const tags = buildPlanTagMaps(plan);
    const candidates: AcPlacementCandidate[] = [];

    // Tier 1: external walls with unobstructed AC span
    const extSegs = getAvailableExternalAcSegments(room, plan);
    for (const seg of extSegs) {
        const dx = seg.end.x - seg.start.x;
        const dy = seg.end.y - seg.start.y;
        const segLen = Math.hypot(dx, dy) || 1;
        const ux = dx / segLen;
        const uy = dy / segLen;

        // Pick longest valid center interval first
        const sortedIntervals = [...seg.acSpan.validCenterIntervals].sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]));
        const [lo, hi] = sortedIntervals[0];
        const count = Math.min(perWall, lo === hi ? 1 : perWall);
        for (let i = 0; i < count; i++) {
            const frac = count === 1 ? 0.5 : i / (count - 1);
            const s = lo + (hi - lo) * frac;
            candidates.push({
                position: { x: seg.start.x + ux * s, y: seg.start.y + uy * s },
                reason: `External ${seg.side} wall ${seg.tag || seg.wallId} of ${room.name || 'room'} (clear span)`,
                placementTier: 'external',
                oduExitWallTag: seg.tag,
                wallTag: seg.tag
            });
        }
    }

    if (candidates.length > 0) {
        return candidates;
    }

    // Tier 2: internal walls touching an external wall, scored closest to external junction
    const tier2Walls = getExternalTouchingInternalAcSegments(room, plan);
    const scoredTier2: Array<AcPlacementCandidate & { cornerDist: number }> = [];
    for (const seg of tier2Walls) {
        const dx = seg.end.x - seg.start.x;
        const dy = seg.end.y - seg.start.y;
        const segLen = Math.hypot(dx, dy) || 1;
        const ux = dx / segLen;
        const uy = dy / segLen;

        const acSpan = hasClearWallSpan(seg, plan, plan.components, {
            requiredWidthM: AC_SLOT_WIDTH_M,
            excludeOpenings: true,
            existingAcGapM: AC_MIN_GAP_M,
            cornerInsetM: AC_CORNER_MARGIN_M
        });
        const insetPx = Math.min(AC_CORNER_MARGIN_M * ppm, segLen * 0.2);
        const ranges = acSpan.validCenterIntervals.length > 0
            ? acSpan.validCenterIntervals
            : [[insetPx, Math.max(insetPx, segLen - insetPx)] as [number, number]];

        for (const ext of seg.touchingExt) {
            const sJunc = (ext.junctionPoint.x - seg.start.x) * ux + (ext.junctionPoint.y - seg.start.y) * uy;
            // Choose point inside each valid range nearest to the external-wall junction
            for (const [lo, hi] of ranges) {
                const sPick = Math.max(lo, Math.min(hi, sJunc));
                const pos = { x: seg.start.x + ux * sPick, y: seg.start.y + uy * sPick };
                const dCorner = Math.hypot(pos.x - ext.junctionPoint.x, pos.y - ext.junctionPoint.y);
                scoredTier2.push({
                    position: pos,
                    reason: `Tier-2 internal ${seg.side} wall ${seg.tag || seg.wallId} near external corner ${ext.tag || ext.wall.id} (${(dCorner / ppm).toFixed(2)}m from ODU exit)`,
                    placementTier: 'adjacent_to_external',
                    oduExitWallTag: ext.tag,
                    wallTag: seg.tag,
                    cornerDist: dCorner
                });
            }
        }
    }

    if (scoredTier2.length > 0) {
        scoredTier2.sort((a, b) => a.cornerDist - b.cornerDist);
        return scoredTier2.map(({ cornerDist: _cd, ...rest }) => rest);
    }

    // Fallback for truly landlocked core rooms with zero external or external-touching walls
    return getWallMountCandidates(room, plan.walls, perWall).map(c => ({
        ...c,
        reason: c.reason + ' [WARNING: no external wall or external-touching wall found, using internal wall]',
        placementTier: 'adjacent_to_external' as const,
        oduExitWallTag: null,
        wallTag: null
    }));
}

// ---------------------------------------------------------------------------
// Whole-plan summary
// ---------------------------------------------------------------------------

export interface RoomGeometrySummary {
    roomId: string;
    tag?: string | null;
    name: string;
    type: string;
    areaSqm: number;
    areaSqft: number;
    bounds: RoomBounds | null;
    center: Point;
    cornerCount: number;
    /**
     * Raw wall-line vertices in plan pixels (rounded). The agent has coordinate
     * authority: it may do its own arithmetic on these — e.g. centring the
     * largest axis-aligned rectangle that fits inside them for a fan — but
     * anything it places must still pass validation (inside a room, sweep
     * clear of walls/doors/windows).
     */
    polygon: Point[];
    walls: Array<{ wallId: string; tag?: string | null; side: string; length: number; lengthMeters?: number; midpoint: Point; isExternal: boolean }>;
    doors: Array<{ doorId: string; tag?: string | null; position: Point; besideDoor: Point }>;
    windowCount: number;
    /** Positions of this room's windows (plan pixels) — keep-out for fans. */
    windows: Point[];
    componentCount: number;
    detectedName?: string;
}

const SQFT_PER_SQM = 10.763910416709722;

/**
 * Machine-readable geometry for every room on a plan.
 *
 * This is the agent's primary view of the building. It deliberately includes
 * real-world areas and named wall sides, because those are what the placement
 * rules are written in terms of — an agent reasoning in raw pixel polygons
 * makes worse decisions and cannot explain them.
 */
export interface CpwdRoomComponentInput {
    type: string;
    name: string;
    count: number;
    wattage: number;
}

export interface CpwdRoomAllocationInput {
    floorName: string;
    roomName: string;
    roomType: string;
    areaSqm: number;
    areaSqft: number;
    components: CpwdRoomComponentInput[];
}

/**
 * Aggregate placed floor-plan components per room into CPWD estimate allocation inputs.
 */
export function buildCpwdRoomsFromFloorPlans(
    floorPlans: FloorPlan[],
    componentDefs: Record<string, { name?: string; defaultWattage?: number }>
): CpwdRoomAllocationInput[] {
    return floorPlans.flatMap(fp => {
        const ppm = fp.pixelsPerMeter || 50;
        return fp.rooms.map(rm => {
            const compsInRoom = fp.components.filter(c => c.roomId === rm.id);
            const grouped = new Map<string, CpwdRoomComponentInput>();
            for (const comp of compsInRoom) {
                const def = componentDefs[comp.type];
                const w = Number(comp.properties?.wattage ?? def?.defaultWattage ?? 0);
                const key = `${comp.type}__${w}`;
                const existing = grouped.get(key);
                if (existing) {
                    existing.count += 1;
                } else {
                    grouped.set(key, { type: comp.type, name: def?.name || comp.type, count: 1, wattage: w });
                }
            }
            const areaSqm = getRoomAreaSqm(rm, ppm);
            return {
                floorName: fp.name || 'Floor Plan',
                roomName: rm.name || rm.type,
                roomType: rm.type,
                areaSqm,
                areaSqft: Number((areaSqm * SQFT_PER_SQM).toFixed(1)),
                components: Array.from(grouped.values())
            };
        });
    });
}

export interface PlanTagMaps {
    wallIdToTag: Map<string, string>;
    tagToWallId: Map<string, string>;
    doorIdToTag: Map<string, string>;
    tagToDoorId: Map<string, string>;
    roomIdToTag: Map<string, string>;
    tagToRoomId: Map<string, string>;
}

/**
 * Deterministic visual-to-CAD tag maps shared by planImages.ts,
 * summarizeRoomGeometry(), and Step 3's placeComponent(wallTag / doorTag).
 * Skips tiny wall stubs (< 0.6 m) so small rooms stay legible.
 */
export function buildPlanTagMaps(plan: FloorPlan): PlanTagMaps {
    const ppm = plan.pixelsPerMeter > 0 ? plan.pixelsPerMeter : 50;
    const minWallPx = 0.6 * ppm;

    const bucketSort = (a: Point, b: Point) => {
        const ay = Math.round(a.y / 10);
        const by = Math.round(b.y / 10);
        return ay !== by ? ay - by : a.x - b.x;
    };

    const wallIdToTag = new Map<string, string>();
    const tagToWallId = new Map<string, string>();
    const qualifyingWalls = plan.walls
        .filter(w => Math.hypot(w.endPoint.x - w.startPoint.x, w.endPoint.y - w.startPoint.y) >= minWallPx)
        .map(w => ({
            id: w.id,
            mid: { x: (w.startPoint.x + w.endPoint.x) / 2, y: (w.startPoint.y + w.endPoint.y) / 2 }
        }))
        .sort((a, b) => bucketSort(a.mid, b.mid));

    qualifyingWalls.forEach((w, idx) => {
        const tag = `W${idx + 1}`;
        wallIdToTag.set(w.id, tag);
        tagToWallId.set(tag, w.id);
    });

    const doorIdToTag = new Map<string, string>();
    const tagToDoorId = new Map<string, string>();
    [...plan.doors]
        .sort((a, b) => bucketSort(a.position, b.position))
        .forEach((d, idx) => {
            const tag = `D${idx + 1}`;
            doorIdToTag.set(d.id, tag);
            tagToDoorId.set(tag, d.id);
        });

    const roomIdToTag = new Map<string, string>();
    const tagToRoomId = new Map<string, string>();
    plan.rooms
        .map(r => ({ id: r.id, center: getRoomInteriorPoint(r) }))
        .sort((a, b) => bucketSort(a.center, b.center))
        .forEach((r, idx) => {
            const tag = `R${idx + 1}`;
            roomIdToTag.set(r.id, tag);
            tagToRoomId.set(tag, r.id);
        });

    return { wallIdToTag, tagToWallId, doorIdToTag, tagToDoorId, roomIdToTag, tagToRoomId };
}

export type DoorSideChoice =
    | 'inside_latch'
    | 'outside_latch'
    | 'inside_hinge'
    | 'outside_hinge';

export interface ResolvedTagPlacement {
    position: Point;
    wall: Wall;
    /** True when the fitting should seat on the exterior/corridor face of the wall (away from `room`). */
    faceOutsideRoom: boolean;
    /** Optional target room when `outside_*` falls back onto an adjacent room's perpendicular corner wall. */
    targetRoom?: Room;
}

/**
 * Resolve a visually chosen wall tag (e.g. "W3") + fractional offset (0.0..1.0)
 * into an exact point on that wall (clamped away from corners).
 */
/**
 * Return rooms that genuinely border a given wall segment (filtering out
 * tiny corner touches < min(35 px, 40% of wall length), with a raw overlap fallback).
 */
export function getRoomsBorderingWall(plan: FloorPlan, wall: Wall): Room[] {
    const wallLen = Math.hypot(wall.endPoint.x - wall.startPoint.x, wall.endPoint.y - wall.startPoint.y);
    const minOverlap = Math.min(35, wallLen * 0.4);
    const strong: Room[] = [];
    const fallback: Room[] = [];
    for (const r of plan.rooms) {
        const segs = getRoomWallSegments(r, [wall]);
        if (segs.length === 0) continue;
        fallback.push(r);
        if (segs.some(s => s.length >= minOverlap)) {
            strong.push(r);
        }
    }
    return strong.length > 0 ? strong : fallback;
}

/**
 * Return rooms adjacent to a given door within tolerance (px).
 */
export function getRoomsBorderingDoor(plan: FloorPlan, door: Door, tolerance = 65): Room[] {
    return plan.rooms.filter(r => distanceToPolygonEdge(door.position, r.polygon) <= tolerance);
}

/**
 * Resolve a room reference by exact id, id prefix, or visual R1..Rn tag.
 */
export function resolveRoomRef(plan: FloorPlan, roomRef: string): Room | undefined {
    const trimmed = roomRef.trim();
    if (!trimmed) return undefined;
    const exact = plan.rooms.find(r => r.id === trimmed);
    if (exact) return exact;
    if (trimmed.length >= 4) {
        const prefix = plan.rooms.find(r => r.id.startsWith(trimmed));
        if (prefix) return prefix;
    }
    const taggedId = buildPlanTagMaps(plan).tagToRoomId.get(trimmed.toUpperCase());
    return taggedId ? plan.rooms.find(r => r.id === taggedId) : undefined;
}

export function resolveWallTagPosition(
    plan: FloorPlan,
    wallTag: string,
    offsetRatio = 0.5,
    room?: Room
): ResolvedTagPlacement | { error: string } {
    const tags = buildPlanTagMaps(plan);
    const normalized = wallTag.trim().toUpperCase();
    const wallId = tags.tagToWallId.get(normalized);
    if (!wallId) {
        return { error: `Unknown wallTag "${wallTag}". Check the W1..Wn labels on the Tagged Working Plan or layout_get_plan_geometry.` };
    }
    const wall = plan.walls.find(w => w.id === wallId);
    if (!wall) return { error: `Wall "${wallId}" for tag "${wallTag}" not found.` };

    // If a room is specified, clip to that room's bordering segment — and reject mismatched wallTags.
    let segStart = wall.startPoint;
    let segEnd = wall.endPoint;
    if (room) {
        const seg = getRoomWallSegments(room, [wall])[0];
        if (!seg) {
            const roomWallTags = getRoomWallSegments(room, plan.walls)
                .map(s => tags.wallIdToTag.get(s.wallId))
                .filter(Boolean);
            return {
                error: `Wall "${normalized}" does not border room "${room.name || room.id}". Valid walls for this room: ${roomWallTags.join(', ') || 'none'}.`
            };
        }
        segStart = seg.start;
        segEnd = seg.end;
    }

    const t = Math.max(0.12, Math.min(0.88, Number.isFinite(offsetRatio) ? offsetRatio : 0.5));
    const position: Point = {
        x: segStart.x + (segEnd.x - segStart.x) * t,
        y: segStart.y + (segEnd.y - segStart.y) * t
    };
    return { position, wall, faceOutsideRoom: false };
}

const DOOR_CORNER_FALLBACK_MAX_M = 0.6;

/**
 * Check whether a wall-line candidate point `p` touches `room`'s polygon from one side
 * (used for point-in-polygon validation of doorTag / beside_door spots).
 */
function probeWallPointForRoom(
    p: Point,
    wall: Wall,
    room: Room,
    ppm: number
): { touchesRoom: boolean; insidePoint: Point | null; outsidePoint: Point | null } {
    const u = wallUnitVector(wall);
    const n1 = { x: -u.y, y: u.x };
    const n2 = { x: u.y, y: -u.x };
    const probes = [
        Math.max((wall.thickness || 10) / 2 + 12, 0.3 * ppm),
        Math.max((wall.thickness || 10) / 2 + 24, 0.55 * ppm)
    ];

    for (const d of probes) {
        const p1 = { x: p.x + n1.x * d, y: p.y + n1.y * d };
        const p2 = { x: p.x + n2.x * d, y: p.y + n2.y * d };
        const in1 = isPointInRoom(p1, room);
        const in2 = isPointInRoom(p2, room);
        if (in1 && !in2) return { touchesRoom: true, insidePoint: p1, outsidePoint: p2 };
        if (in2 && !in1) return { touchesRoom: true, insidePoint: p2, outsidePoint: p1 };
        if (in1 && in2) return { touchesRoom: true, insidePoint: p1, outsidePoint: null };
    }
    return { touchesRoom: false, insidePoint: null, outsidePoint: null };
}

/**
 * Shared collision-aware resolver for `doorTag` and `beside_door`:
 *   1. Try the requested pier (`latch` or `hinge`, stepping out up to 0.6 m from jamb without crossing another opening).
 *   2. Fall back to the opposite pier (`hinge` <-> `latch`) on the host wall.
 *   3. Fall back to an adjacent perpendicular corner wall within 0.6 m of either door jamb.
 * Every candidate is verified against ALL doors & windows on that wall AND point-in-polygon against `room`.
 */
function resolveDoorAdjacentSpot(
    plan: FloorPlan,
    door: Door,
    doorSide: DoorSideChoice = 'inside_latch',
    room?: Room
): ResolvedTagPlacement | { error: string } {
    const hostWall = door.wallId ? plan.walls.find(w => w.id === door.wallId) : undefined;
    const snap = hostWall
        ? snapToNearestWall(door.position, [hostWall], Number.POSITIVE_INFINITY)
        : snapToNearestWall(door.position, plan.walls, 60);
    const wall = snap ? plan.walls.find(w => w.id === snap.wallId) : undefined;
    if (!wall || !snap) return { error: `Could not locate host wall for door "${door.id}".` };

    const ppm = plan.pixelsPerMeter > 0 ? plan.pixelsPerMeter : 50;
    const halfDoor = (door.width || 0.9 * ppm) / 2;
    let switchHalfWidth = 10;
    try {
        switchHalfWidth = Math.max(8, getScaledComponentSize('point_switch_board', ppm).width / 2);
    } catch {
        switchHalfWidth = 10;
    }

    const dx = wall.endPoint.x - wall.startPoint.x;
    const dy = wall.endPoint.y - wall.startPoint.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;

    const allOpenings = planOpenings(plan);
    const faceOutsideRoom = doorSide.startsWith('outside_');
    const preferredSign = doorSide.endsWith('hinge') ? -1 : 1;
    const base = snap.position;
    const baseProj = (base.x - wall.startPoint.x) * ux + (base.y - wall.startPoint.y) * uy;

    let minProj = 8;
    let maxProj = len - 8;
    if (room) {
        const seg = getRoomWallSegments(room, [wall])[0];
        if (seg) {
            const pA = (seg.start.x - wall.startPoint.x) * ux + (seg.start.y - wall.startPoint.y) * uy;
            const pB = (seg.end.x - wall.startPoint.x) * ux + (seg.end.y - wall.startPoint.y) * uy;
            minProj = Math.max(minProj, Math.min(pA, pB));
            maxProj = Math.min(maxProj, Math.max(pA, pB));
        }
    }

    const validateHostCandidate = (pt: Point, proj: number): boolean => {
        if (proj < minProj || proj > maxProj) return false;
        const oc = checkOpeningClearance(pt, wall, allOpenings, switchHalfWidth, 8);
        if (!oc.clear) return false;

        if (!room) return true;
        const probe = probeWallPointForRoom(pt, wall, room, ppm);
        if (!probe.touchesRoom) return false;
        if (!faceOutsideRoom) {
            return Boolean(probe.insidePoint && isPointInRoom(probe.insidePoint, room));
        }
        return Boolean(probe.outsidePoint && !isPointInRoom(probe.outsidePoint, room));
    };

    // 1 & 2. Check requested pier first, then flip to opposite jamb along hostWall (<= 0.6 m from door jamb)
    const minJambOffset = halfDoor + Math.max(12, 0.15 * ppm, switchHalfWidth + 8);
    const maxJambOffset = halfDoor + DOOR_CORNER_FALLBACK_MAX_M * ppm;
    const stepPx = Math.max(6, 0.12 * ppm);

    for (const sign of [preferredSign, -preferredSign]) {
        for (let off = minJambOffset; off <= maxJambOffset + 1e-6; off += stepPx) {
            const candProj = baseProj + off * sign;
            if (off > minJambOffset) {
                const midClear = checkOpeningClearance(
                    { x: base.x + ux * (off - stepPx * 0.4) * sign, y: base.y + uy * (off - stepPx * 0.4) * sign },
                    wall,
                    allOpenings.filter(o => o.id !== door.id),
                    switchHalfWidth,
                    4
                );
                if (!midClear.clear) break;
            }

            const pt = { x: wall.startPoint.x + ux * candProj, y: wall.startPoint.y + uy * candProj };
            if (validateHostCandidate(pt, candProj)) {
                return { position: pt, wall, faceOutsideRoom };
            }
        }
    }

    // 3. Adjacent perpendicular corner wall within 0.6 m of either door jamb
    const maxCornerDistPx = DOOR_CORNER_FALLBACK_MAX_M * ppm;
    const orderedJambs = [preferredSign, -preferredSign].map(s => ({
        jamb: { x: base.x + ux * halfDoor * s, y: base.y + uy * halfDoor * s }
    }));

    const cornerMinClear = Math.max(14, (wall.thickness || 10) / 2 + switchHalfWidth + 6);
    for (const { jamb } of orderedJambs) {
        const cornerCandidates: Array<{ pos: Point; cWall: Wall; faceOut: boolean; targetRoom?: Room; dist: number }> = [];

        for (const cw of plan.walls) {
            if (cw.id === wall.id) continue;
            const cu = wallUnitVector(cw);
            if (Math.abs(ux * cu.x + uy * cu.y) > 0.45) continue;

            const cwLen = Math.hypot(cw.endPoint.x - cw.startPoint.x, cw.endPoint.y - cw.startPoint.y);
            if (cwLen < cornerMinClear + 10) continue;

            const cornerPt = closestPointOnSegment(jamb, cw.startPoint, cw.endPoint);
            if (Math.hypot(cornerPt.x - jamb.x, cornerPt.y - jamb.y) > maxCornerDistPx) continue;
            if (distancePointToSegment(cornerPt, wall.startPoint, wall.endPoint) > Math.max(20, 0.4 * ppm)) continue;

            const cornerProj = (cornerPt.x - cw.startPoint.x) * cu.x + (cornerPt.y - cw.startPoint.y) * cu.y;
            for (const dir of [1, -1]) {
                for (let step = cornerMinClear; step <= maxCornerDistPx + 1e-6; step += stepPx) {
                    const pProj = cornerProj + step * dir;
                    if (pProj < 8 || pProj > cwLen - 8) break;
                    const pt = { x: cw.startPoint.x + cu.x * pProj, y: cw.startPoint.y + cu.y * pProj };
                    const distToJamb = Math.hypot(pt.x - jamb.x, pt.y - jamb.y);
                    if (distToJamb > maxCornerDistPx) break;

                    const oc = checkOpeningClearance(pt, cw, allOpenings, switchHalfWidth, 8);
                    if (!oc.clear) continue;

                    if (!room) {
                        cornerCandidates.push({ pos: pt, cWall: cw, faceOut: faceOutsideRoom, dist: distToJamb });
                        continue;
                    }

                    const probe = probeWallPointForRoom(pt, cw, room, ppm);
                    if (!faceOutsideRoom) {
                        if (!probe.touchesRoom || !probe.insidePoint || !isPointInRoom(probe.insidePoint, room)) continue;
                        cornerCandidates.push({ pos: pt, cWall: cw, faceOut: false, targetRoom: room, dist: distToJamb });
                    } else {
                        if (probe.touchesRoom && probe.outsidePoint && !isPointInRoom(probe.outsidePoint, room)) {
                            cornerCandidates.push({ pos: pt, cWall: cw, faceOut: true, targetRoom: room, dist: distToJamb });
                        } else if (!probe.touchesRoom) {
                            const sideA = { x: pt.x - cu.y * 18, y: pt.y + cu.x * 18 };
                            const sideB = { x: pt.x + cu.y * 18, y: pt.y - cu.x * 18 };
                            const adjRoom = plan.rooms.find(
                                r => r.id !== room.id && (isPointInRoom(sideA, r) || isPointInRoom(sideB, r))
                            );
                            if (adjRoom && !isPointInRoom(pt, room)) {
                                cornerCandidates.push({ pos: pt, cWall: cw, faceOut: false, targetRoom: adjRoom, dist: distToJamb });
                            }
                        }
                    }
                }
            }
        }

        if (cornerCandidates.length > 0) {
            cornerCandidates.sort((a, b) => a.dist - b.dist);
            const best = cornerCandidates[0];
            return {
                position: best.pos,
                wall: best.cWall,
                faceOutsideRoom: best.faceOut,
                ...(best.targetRoom ? { targetRoom: best.targetRoom } : {})
            };
        }
    }

    return {
        error: `Door has no clear wall pier on either side or adjacent perpendicular corner within ${DOOR_CORNER_FALLBACK_MAX_M} m for "${room?.name || 'room'}" (blocked by openings or room bounds). Place explicitly with roomId + wallTag + offsetRatio on a clear wall.`
    };
}

/**
 * Resolve a visually chosen door tag (e.g. "D2") + doorSide into an exact
 * collision-free wall-mounted switchboard / call-bell point (~150 mm past door jamb,
 * falling back to hinge pier or adjacent perpendicular corner within 0.6 m).
 */
export function resolveDoorTagPosition(
    plan: FloorPlan,
    doorTag: string,
    doorSide: DoorSideChoice = 'inside_latch',
    room?: Room
): ResolvedTagPlacement | { error: string } {
    const tags = buildPlanTagMaps(plan);
    const normalized = doorTag.trim().toUpperCase();
    const doorId = tags.tagToDoorId.get(normalized);
    if (!doorId) {
        return { error: `Unknown doorTag "${doorTag}". Check the D1..Dn labels on the Tagged Working Plan or layout_get_plan_geometry.` };
    }
    const door = plan.doors.find(d => d.id === doorId);
    if (!door) return { error: `Door "${doorId}" for tag "${doorTag}" not found.` };

    if (room && distanceToPolygonEdge(door.position, room.polygon) > 65) {
        const roomDoorTags = getRoomDoorAdjacencies(plan, room, 65)
            .map(d => tags.doorIdToTag.get(d.doorId))
            .filter(Boolean);
        return {
            error: `Door "${normalized}" does not border room "${room.name || room.id}". Valid doors for this room: ${roomDoorTags.join(', ') || 'none'}.`
        };
    }

    const res = resolveDoorAdjacentSpot(plan, door, doorSide, room);
    if ('error' in res) {
        return { error: res.error.replace(/^Door /, `Door "${normalized}" `) };
    }
    return res;
}

export function summarizeRoomGeometry(plan: FloorPlan): RoomGeometrySummary[] {
    const ppm = plan.pixelsPerMeter || 50;
    const tags = buildPlanTagMaps(plan);

    return plan.rooms.map(room => {
        const areaSqm = getRoomAreaSqm(room, ppm);
        const segments = getRoomWallSegments(room, plan.walls);
        const doors = getRoomDoorAdjacencies(plan, room);

        const roomWindows = plan.windows.filter(w =>
            distanceToPolygonEdge(w.position, room.polygon) <= 40
        );

        return {
            roomId: room.id,
            tag: tags.roomIdToTag.get(room.id) ?? null,
            name: room.name || 'Unnamed',
            type: room.type,
            areaSqm: Number(areaSqm.toFixed(2)),
            areaSqft: Number((areaSqm * SQFT_PER_SQM).toFixed(1)),
            bounds: getRoomBounds(room),
            center: getRoomInteriorPoint(room),
            cornerCount: room.polygon.length,
            polygon: room.polygon.map(p => ({ x: Math.round(p.x), y: Math.round(p.y) })),
            // isExternal is judged per room — asked as "what is on the far side of
            // this wall, from inside this room?" — because a single wall run can
            // be a boundary wall here and a partition further along. This used to
            // call getExternalWalls() once per wall per room, which rebuilt the
            // whole-plan classification O(rooms × walls) times.
            walls: segments.map(s => ({
                wallId: s.wallId,
                tag: tags.wallIdToTag.get(s.wallId) ?? null,
                side: s.side,
                length: Math.round(s.length),
                lengthMeters: Number((s.length / ppm).toFixed(2)),
                midpoint: { x: Math.round(s.midpoint.x), y: Math.round(s.midpoint.y) },
                isExternal: isWallSegmentExternal(s, room, plan)
            })),
            doors: doors.map(d => ({
                doorId: d.doorId,
                tag: tags.doorIdToTag.get(d.doorId) ?? null,
                position: { x: Math.round(d.position.x), y: Math.round(d.position.y) },
                besideDoor: { x: Math.round(d.besideDoor.x), y: Math.round(d.besideDoor.y) }
            })),
            windowCount: roomWindows.length,
            windows: roomWindows.map(w => ({ x: Math.round(w.position.x), y: Math.round(w.position.y) })),
            componentCount: plan.components.filter(c => c.roomId === room.id).length,
            ...(room.detectedName ? { detectedName: room.detectedName } : {})
        };
    });
}

// ---------------------------------------------------------------------------
// CPWD / IS 3646 / IS 2189 Engineering Helpers (Sprint 3)
// ---------------------------------------------------------------------------

/** Target maintained illuminance (lux) per IS 3646 / CPWD General Specifications. */
export const CPWD_LUX_TARGETS: Record<string, number> = {
    living_room: 150,
    bedroom: 100,
    kitchen: 200,
    bathroom: 100,
    toilet: 100,
    corridor: 75,
    balcony: 75,
    dining: 150,
    office: 300,
    utility: 150,
    pantry: 150,
    laundry: 150,
    storage: 100,
    dressing: 200,
    pooja: 150,
    foyer: 150,
    veranda: 75,
    terrace: 50,
    parking: 50,
    staircase: 100,
    substation_room: 250,
    electrical_shaft: 150,
    conference_hall: 350,
    classroom_lab: 400,
    server_it_room: 400,
    outdoor_campus: 50,
    other: 150,
};

export interface LedGridRecommendation {
    targetLux: number;
    requiredLumens: number;
    fixtureLumens: number;
    fixtureWattage: number;
    recommendedCount: number;
    rows: number;
    cols: number;
    points: Point[];
}

/**
 * Computes CPWD / IS 3646 room luminaire count using the lumen method:
 * N = (E * A) / (Phi * UF * MF), with UF = 0.65, MF = 0.80.
 */
export function calculateLedFixtureGrid(
    room: Room,
    pixelsPerMeter = 50,
    fixtureType: 'led_panel_2x2' | 'led_batten_4ft' | 'led_downlight' = 'led_panel_2x2'
): LedGridRecommendation {
    const areaSqm = getRoomAreaSqm(room, pixelsPerMeter);
    const targetLux = CPWD_LUX_TARGETS[room.type] ?? 150;
    const spec = fixtureType === 'led_panel_2x2'
        ? { lumens: 3600, watts: 36 }
        : fixtureType === 'led_batten_4ft'
            ? { lumens: 2000, watts: 20 }
            : { lumens: 1500, watts: 15 };

    const uf = 0.65;
    const mf = 0.80;
    const requiredLumens = targetLux * areaSqm;
    const rawCount = Math.ceil(requiredLumens / Math.max(1, spec.lumens * uf * mf));
    const count = Math.max(1, Math.min(24, rawCount));

    const bounds = getRoomBounds(room);
    const points: Point[] = [];
    let rows = 1;
    let cols = count;

    if (bounds && bounds.width > 0 && bounds.height > 0) {
        const aspect = bounds.width / bounds.height;
        cols = Math.max(1, Math.round(Math.sqrt(count * aspect)));
        rows = Math.max(1, Math.ceil(count / cols));
        while (rows * cols < count) cols++;

        const dx = bounds.width / cols;
        const dy = bounds.height / rows;
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                if (points.length >= count) break;
                const pt = {
                    x: Math.round(bounds.x1 + (c + 0.5) * dx),
                    y: Math.round(bounds.y1 + (r + 0.5) * dy)
                };
                if (isPointInRoom(pt, room)) {
                    points.push(pt);
                }
            }
        }
        if (points.length === 0) {
            points.push(getRoomInteriorPoint(room));
        }
    } else {
        points.push(getRoomInteriorPoint(room));
    }

    return {
        targetLux,
        requiredLumens: Math.round(requiredLumens),
        fixtureLumens: spec.lumens,
        fixtureWattage: spec.watts,
        recommendedCount: count,
        rows,
        cols,
        points
    };
}

/**
 * Estimates Split / Cassette AC tonnage for a room (~14 sqm per 1.0 TR, adjusted for glazing/occupancy).
 */
export function calculateAcTonnageForRoom(
    room: Room,
    pixelsPerMeter = 50,
    hasSunExposedGlazing = false
): { areaSqm: number; areaSqft: number; recommendedTR: number; suggestedType: 'split_ac' | 'cassette_ac' } {
    const areaSqm = getRoomAreaSqm(room, pixelsPerMeter);
    const areaSqft = areaSqm * SQFT_PER_SQM;
    const factor = hasSunExposedGlazing ? 1.15 : 1.0;
    const rawTR = (areaSqm / 13.5) * factor;
    const standardSizes = [1.0, 1.5, 2.0, 3.0, 4.0];
    const recommendedTR = standardSizes.find(s => s >= rawTR) ?? Math.ceil(rawTR * 2) / 2;
    const suggestedType = recommendedTR >= 2.0 && (room.type === 'conference_hall' || room.type === 'classroom_lab' || room.type === 'server_it_room')
        ? 'cassette_ac'
        : 'split_ac';

    return {
        areaSqm: Number(areaSqm.toFixed(2)),
        areaSqft: Number(areaSqft.toFixed(1)),
        recommendedTR,
        suggestedType
    };
}

/**
 * Converts a layout connection polyline into real-world metres (plus standard vertical drops/risers),
 * using the calibrated floor plan `pixelsPerMeter`.
 */
export function computeConnectionLengthMeters(
    points: Point[],
    pixelsPerMeter = 50,
    verticalDropAllowanceMeters = 1.5
): number {
    const ppm = pixelsPerMeter > 0 ? pixelsPerMeter : 50;
    let totalPx = 0;
    for (let i = 1; i < points.length; i++) {
        totalPx += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    const horizontalMeters = totalPx / ppm;
    return Math.max(1.0, Number((horizontalMeters + verticalDropAllowanceMeters).toFixed(1)));
}

/**
 * Validates IS 2189 Fire Alarm detector spacing inside rooms:
 * - Smoke detector coverage radius: 7.5 m (area <= ~100 sqm, spacing <= 10.6 m)
 * - Heat detector coverage radius: 5.3 m
 */
export function validateFireAlarmCoverage(plan: FloorPlan): {
    totalRoomsNeedingDetection: number;
    coveredRooms: number;
    gaps: Array<{ roomId: string; roomName: string; issue: string }>;
} {
    const ppm = plan.pixelsPerMeter > 0 ? plan.pixelsPerMeter : 50;
    const detectors = plan.components.filter(c =>
        c.type === 'smoke_detector' || c.type === 'heat_detector'
    );
    const exemptTypes = new Set(['bathroom', 'toilet', 'balcony', 'parking']);
    const targetRooms = plan.rooms.filter(r => !exemptTypes.has(r.type));
    const gaps: Array<{ roomId: string; roomName: string; issue: string }> = [];
    let coveredRooms = 0;

    for (const room of targetRooms) {
        const roomDetectors = detectors.filter(d => d.roomId === room.id || isPointInRoom(d.position, room));
        if (roomDetectors.length === 0) {
            gaps.push({
                roomId: room.id,
                roomName: room.name || room.type,
                issue: 'No smoke or heat detector in room (IS 2189 requires 7.5m smoke / 5.3m heat radius coverage)'
            });
            continue;
        }

        // Check if every room vertex lies within the coverage radius of at least one detector
        let allVerticesCovered = true;
        for (const v of room.polygon) {
            const coveredByAny = roomDetectors.some(det => {
                const radiusM = det.type === 'heat_detector' ? 5.3 : 7.5;
                const distM = Math.hypot(v.x - det.position.x, v.y - det.position.y) / ppm;
                return distM <= radiusM;
            });
            if (!coveredByAny) {
                allVerticesCovered = false;
                break;
            }
        }

        if (!allVerticesCovered) {
            gaps.push({
                roomId: room.id,
                roomName: room.name || room.type,
                issue: 'Detector does not cover full room corners within IS 2189 radius (7.5m smoke / 5.3m heat)'
            });
        } else {
            coveredRooms++;
        }
    }

    return {
        totalRoomsNeedingDetection: targetRooms.length,
        coveredRooms,
        gaps
    };
}
