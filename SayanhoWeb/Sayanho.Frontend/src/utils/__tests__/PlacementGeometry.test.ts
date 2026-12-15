// Regression tests for the placement geometry an agent run depends on.
//
// These cover the five defects that real agent runs surfaced:
//
//  1. External-wall classification called perimeter walls "internal" because it
//     counted how many rooms a wall's midpoint was near. A bedroom on the
//     building edge reported zero external walls, leaving its AC point with no
//     legal position.
//  2. Room assignment used a strict point-in-polygon test, so every wall-mounted
//     device — which sits ON the polygon edge by design — came back with no room
//     and vanished from per-room load totals.
//  3. Wall-mount candidates have to land on walls that actually border the room.
//  4. Wall-mounted items hand-placed mid-room bypassed the wall snap and passed
//     validation, which only gated on "inside some room". A 5A board floated
//     mid-office. checkWallSeating closes that gap.
//  5. Switch boards centred on door spans: no wall body there to fix to.
//     checkOpeningClearance flags them, slideClearOfOpenings moves them clear.

import { describe, it, expect } from 'vitest';
import {
    getExternalWalls,
    isWallSegmentExternal,
    getRoomWallSegments,
    getWallMountCandidates,
    getExternalWallMountCandidates,
    getRoomDoorAdjacencies,
    findRoomForPoint,
    checkWallSeating,
    orientComponentOnWall,
    planOpenings,
    checkOpeningClearance,
    slideClearOfOpenings,
    needsOpeningClearance,
    calculateLedFixtureGrid,
    calculateAcTonnageForRoom,
    computeConnectionLengthMeters,
    validateFireAlarmCoverage,
    buildPlanTagMaps,
    summarizeRoomGeometry,
    resolveWallTagPosition,
    resolveDoorTagPosition,
    planOpeningsForType,
    hasClearWallSpan,
    findTouchingExternalWalls,
    getAcWallMountCandidates
} from '../PlacementGeometry';
import { FloorPlan, Room, Wall } from '../../types/layout';

// ---------------------------------------------------------------------------
// Fixture: two rooms side by side inside a 400x200 outer shell.
//
//   (0,0)      (200,0)      (400,0)
//     +-----------+-----------+
//     |           |           |
//     |   LEFT    |   RIGHT   |     <- shared partition at x=200
//     |           |           |
//     +-----------+-----------+
//   (0,200)    (200,200)   (400,200)
//
// Every wall on the outline is a boundary wall. Only x=200 is a partition.
// ---------------------------------------------------------------------------

const wall = (id: string, x1: number, y1: number, x2: number, y2: number): Wall => ({
    id,
    startPoint: { x: x1, y: y1 },
    endPoint: { x: x2, y: y2 },
    thickness: 10
});

const room = (id: string, name: string, pts: Array<[number, number]>): Room => ({
    id,
    name,
    type: 'bedroom',
    polygon: pts.map(([x, y]) => ({ x, y }))
});

function makePlan(): FloorPlan {
    return {
        id: 'plan_test',
        name: 'Test',
        width: 400,
        height: 200,
        pixelsPerMeter: 50,
        isScaleCalibrated: true,
        walls: [
            wall('w_top_left', 0, 0, 200, 0),
            wall('w_top_right', 200, 0, 400, 0),
            wall('w_bottom_left', 0, 200, 200, 200),
            wall('w_bottom_right', 200, 200, 400, 200),
            wall('w_left', 0, 0, 0, 200),
            wall('w_right', 400, 0, 400, 200),
            wall('w_partition', 200, 0, 200, 200)
        ],
        rooms: [
            room('room_left', 'LEFT', [[0, 0], [200, 0], [200, 200], [0, 200]]),
            room('room_right', 'RIGHT', [[200, 0], [400, 0], [400, 200], [200, 200]])
        ],
        doors: [],
        windows: [],
        stairs: [],
        components: [],
        connections: [],
        viewportX: 0,
        viewportY: 0,
        scale: 1
    };
}

const segmentFor = (plan: FloorPlan, r: Room, wallId: string) => {
    const seg = getRoomWallSegments(r, plan.walls).find(s => s.wallId === wallId);
    if (!seg) throw new Error(`no segment for ${wallId} on ${r.name}`);
    return seg;
};

describe('external wall classification', () => {
    it('treats the partition between two rooms as internal', () => {
        const plan = makePlan();
        const left = plan.rooms[0];

        expect(isWallSegmentExternal(segmentFor(plan, left, 'w_partition'), left, plan)).toBe(false);
    });

    it('treats every perimeter wall as external, even when it borders two rooms', () => {
        const plan = makePlan();
        const left = plan.rooms[0];
        const right = plan.rooms[1];

        // The old midpoint-counting heuristic failed exactly here: these walls run
        // along the outline past more than one room.
        expect(isWallSegmentExternal(segmentFor(plan, left, 'w_left'), left, plan)).toBe(true);
        expect(isWallSegmentExternal(segmentFor(plan, left, 'w_top_left'), left, plan)).toBe(true);
        expect(isWallSegmentExternal(segmentFor(plan, left, 'w_bottom_left'), left, plan)).toBe(true);
        expect(isWallSegmentExternal(segmentFor(plan, right, 'w_right'), right, plan)).toBe(true);
    });

    it('excludes the partition from the plan-wide external set', () => {
        const external = getExternalWalls(makePlan());

        expect(external.has('w_partition')).toBe(false);
        expect(external.has('w_left')).toBe(true);
        expect(external.has('w_right')).toBe(true);
    });

    it('never offers a partition-wall position for an AC or exhaust fan', () => {
        const plan = makePlan();
        const candidates = getExternalWallMountCandidates(plan.rooms[0], plan, 3);

        expect(candidates.length).toBeGreaterThan(0);
        // No fallback warning: this room really does have boundary walls.
        expect(candidates.some(c => c.reason.includes('WARNING'))).toBe(false);
        // Nothing on the x=200 partition line.
        expect(candidates.every(c => Math.abs(c.position.x - 200) > 1)).toBe(true);
    });

    it('warns rather than silently using a partition when a room is fully internal', () => {
        const plan = makePlan();
        // Wrap both rooms in a third that surrounds them, so LEFT has no outside.
        plan.rooms.push(room('room_shell', 'SHELL', [[-60, -60], [460, -60], [460, 260], [-60, 260]]));

        const candidates = getExternalWallMountCandidates(plan.rooms[0], plan, 2);
        expect(candidates.length).toBeGreaterThan(0);
        expect(candidates.some(c => c.reason.includes('no external wall found'))).toBe(true);
    });
});

describe('room assignment for wall-mounted devices', () => {
    it('assigns a point sitting exactly on the wall line to that room', () => {
        const plan = makePlan();
        // A flush wall mount, dead on the polygon boundary. Ray casting may call
        // this inside or outside depending on which edge it lands on; either is
        // fine, what matters is that it resolves to the right room instead of null.
        const match = findRoomForPoint({ x: 0, y: 100 }, plan.rooms);

        expect(match).not.toBeNull();
        expect(match!.room.id).toBe('room_left');
    });

    it('assigns a point just outside the wall line to the room it serves', () => {
        const plan = makePlan();
        // Snapped slightly past the wall centreline, as happens when the device
        // footprint is centred on a 230mm wall. Strictly outside the polygon.
        const match = findRoomForPoint({ x: -6, y: 100 }, plan.rooms);

        expect(match).not.toBeNull();
        expect(match!.room.id).toBe('room_left');
        expect(match!.containment).toBe('on_boundary');
    });

    it('assigns every wall-mount candidate to the room it came from', () => {
        const plan = makePlan();
        const left = plan.rooms[0];

        for (const candidate of getWallMountCandidates(left, plan.walls, 3)) {
            const match = findRoomForPoint(candidate.position, plan.rooms);
            expect(match, `no room for ${JSON.stringify(candidate.position)}`).not.toBeNull();
        }
    });

    it('still prefers strict containment over a nearby room', () => {
        const plan = makePlan();
        const inside = { x: 100, y: 100 };

        const match = findRoomForPoint(inside, plan.rooms);
        expect(match!.room.id).toBe('room_left');
        expect(match!.containment).toBe('inside');
    });

    it('returns null for a point outside the building', () => {
        const plan = makePlan();
        expect(findRoomForPoint({ x: -500, y: -500 }, plan.rooms)).toBeNull();
    });

    it('picks the smaller room when polygons overlap', () => {
        const plan = makePlan();
        // Detection does produce overlapping and merged polygons; the smaller one
        // is the more specific answer.
        plan.rooms.push(room('room_overlap', 'OVERLAP', [[80, 80], [130, 80], [130, 130], [80, 130]]));

        const match = findRoomForPoint({ x: 105, y: 105 }, plan.rooms);
        expect(match!.room.id).toBe('room_overlap');
    });
});

describe('wall-seating check', () => {
    it('flags a 5A board hand-placed mid-room as floating', () => {
        const plan = makePlan();
        // The observed defect: (800,255)-style hand coordinates dodge crowding
        // but land far from any wall line. Here, dead centre of LEFT.
        const check = checkWallSeating({ x: 100, y: 100 }, 'avg_5a_switch_board', plan.walls, 50);

        expect(check.seated).toBe(false);
        expect(check.distancePx).toBeGreaterThan(check.allowedPx);
    });

    it('accepts the same board seated by the seating logic', () => {
        const plan = makePlan();
        const partition = plan.walls.find(w => w.id === 'w_partition')!;
        const seated = orientComponentOnWall(
            'avg_5a_switch_board',
            { x: 200, y: 100 },
            partition,
            { roomInterior: { x: 100, y: 100 }, pixelsPerMeter: 50 }
        );

        const check = checkWallSeating(seated.position, 'avg_5a_switch_board', plan.walls, 50);
        expect(check.seated).toBe(true);
    });

    it('accepts a perpendicular bulb and a centred DB', () => {
        const plan = makePlan();
        const top = plan.walls.find(w => w.id === 'w_top_left')!;
        const bulb = orientComponentOnWall(
            'bulb',
            { x: 100, y: 0 },
            top,
            { roomInterior: { x: 100, y: 100 }, pixelsPerMeter: 50 }
        );

        expect(checkWallSeating(bulb.position, 'bulb', plan.walls, 50).seated).toBe(true);
        // Centred types (DBs, switches) live on the centreline itself.
        expect(checkWallSeating({ x: 100, y: 0 }, 'spn_db', plan.walls, 50).seated).toBe(true);
    });

    it('passes through when the plan has no walls to judge against', () => {
        const check = checkWallSeating({ x: 100, y: 100 }, 'bulb', [], 50);

        expect(check.seated).toBe(true);
        expect(check.wallId).toBeNull();
    });
});

describe('switch-board opening clearance', () => {
    // Door centred at (200,100), width 40, on the x=200 partition wall.
    const planWithDoor = () => {
        const plan = makePlan();
        plan.doors = [{
            id: 'd1', position: { x: 200, y: 100 }, width: 40,
            wallId: 'w_partition', rotation: 90, type: 'single'
        }];
        return plan;
    };

    it('covers switchboards, sockets, switchgear, and distribution boards, nothing else', () => {
        expect(needsOpeningClearance('point_switch_board')).toBe(true);
        expect(needsOpeningClearance('avg_5a_switch_board')).toBe(true);
        expect(needsOpeningClearance('power_socket_16a')).toBe(true);
        expect(needsOpeningClearance('industrial_socket_32a')).toBe(true);
        expect(needsOpeningClearance('spn_db')).toBe(true);
        expect(needsOpeningClearance('htpn_db')).toBe(true);
        expect(needsOpeningClearance('vtpn_db')).toBe(true);
        expect(needsOpeningClearance('main_switch')).toBe(true);
        expect(needsOpeningClearance('mccb_enclosure')).toBe(true);
        expect(needsOpeningClearance('rccb')).toBe(true);
        expect(needsOpeningClearance('air_circulator')).toBe(true);
        expect(needsOpeningClearance('tube_light')).toBe(false);
        expect(needsOpeningClearance('bulb')).toBe(false);
        expect(needsOpeningClearance('ac_point')).toBe(false);
    });

    it('flags a board centred on a door span', () => {
        const plan = planWithDoor();
        const partition = plan.walls.find(w => w.id === 'w_partition')!;
        // Seated on the LEFT face of the partition, dead level with the door.
        const check = checkOpeningClearance({ x: 186, y: 100 }, partition, planOpenings(plan), 7);

        expect(check.clear).toBe(false);
        expect(check.kind).toBe('door');
        expect(check.gapPx).toBeLessThan(0);
    });

    it('slides the board along the wall until clear, keeping its wall offset', () => {
        const plan = planWithDoor();
        const partition = plan.walls.find(w => w.id === 'w_partition')!;
        const moved = slideClearOfOpenings({ x: 186, y: 100 }, partition, planOpenings(plan), 7);

        // Perpendicular seating offset untouched; only the along-wall coord moves.
        expect(moved.x).toBe(186);
        const after = checkOpeningClearance(moved, partition, planOpenings(plan), 7);
        expect(after.clear).toBe(true);
        // Door half (20) + board half (7) + margin (10) = nearest clear edge.
        expect(Math.abs(moved.y - 100)).toBe(37);
    });

    it('leaves an already-clear board exactly where it is', () => {
        const plan = planWithDoor();
        const partition = plan.walls.find(w => w.id === 'w_partition')!;
        const moved = slideClearOfOpenings({ x: 186, y: 160 }, partition, planOpenings(plan), 7);

        expect(moved).toEqual({ x: 186, y: 160 });
    });

    it('clears a wide distribution board fully off the span', () => {
        const plan = planWithDoor();
        const partition = plan.walls.find(w => w.id === 'w_partition')!;
        // SPN DB centred on the wall line, dead level with the door, half-width
        // 62px as at a real calibration (min display pixels hide this at 50ppm).
        const check = checkOpeningClearance({ x: 200, y: 100 }, partition, planOpenings(plan), 62);
        expect(check.clear).toBe(false);

        const moved = slideClearOfOpenings({ x: 200, y: 100 }, partition, planOpenings(plan), 62);
        expect(checkOpeningClearance(moved, partition, planOpenings(plan), 62).clear).toBe(true);
        // Door half (20) + DB half (62) + margin (10) = nearest clear edge.
        expect(Math.abs(moved.y - 100)).toBe(92);
        expect(moved.x).toBe(200);
    });

    it('ignores openings on other walls', () => {
        const plan = planWithDoor();
        plan.windows = [{
            id: 'win1', position: { x: 100, y: 0 }, width: 60, height: 20,
            wallId: 'w_top_left'
        }];
        const partition = plan.walls.find(w => w.id === 'w_partition')!;
        // Same overlapped point as the door test — the far window must not matter,
        // and with no door it must read clear.
        const planNoDoor = makePlan();
        planNoDoor.windows = plan.windows;
        const check = checkOpeningClearance({ x: 186, y: 100 }, partition, planOpenings(planNoDoor), 7);

        expect(check.clear).toBe(true);
    });
});

describe('CPWD / IS 3646 / IS 2189 layout engineering helpers (Sprint 3)', () => {
    it('calculates LED fixture grid from CPWD room target lux and bounds', () => {
        const office = room('r_office', 'Office', [[0, 0], [300, 0], [300, 200], [0, 200]]);
        office.type = 'office'; // 6m x 4m = 24 sqm @ 50ppm; 300 lux target
        const grid = calculateLedFixtureGrid(office, 50, 'led_panel_2x2');
        expect(grid.targetLux).toBe(300);
        // 24 * 300 / (3600 * 0.65 * 0.80) = 3.84 -> 4 panels
        expect(grid.recommendedCount).toBe(4);
        expect(grid.points.length).toBe(4);
    });

    it('estimates AC tonnage and suggests cassette unit for conference halls', () => {
        const conf = room('r_conf', 'Conference Hall', [[0, 0], [350, 0], [350, 250], [0, 250]]);
        conf.type = 'conference_hall'; // 7m x 5m = 35 sqm -> ~2.6 TR -> 3.0 TR cassette
        const ac = calculateAcTonnageForRoom(conf, 50);
        expect(ac.recommendedTR).toBe(3.0);
        expect(ac.suggestedType).toBe('cassette_ac');
    });

    it('converts layout polyline length in pixels to calibrated meters + vertical drop', () => {
        const meters = computeConnectionLengthMeters([{ x: 0, y: 0 }, { x: 250, y: 0 }], 50, 1.5);
        expect(meters).toBe(6.5);
    });

    it('checks IS 2189 smoke/heat coverage against room corners', () => {
        const plan = makePlan();
        // LEFT room is 4m x 4m (200x200 at 50ppm); single central smoke detector covers 7.5m radius
        plan.components.push({
            id: 'sd_1',
            type: 'smoke_detector',
            position: { x: 100, y: 100 },
            rotation: 0,
            properties: {},
            roomId: 'room_left'
        });
        const audit = validateFireAlarmCoverage(plan);
        expect(audit.totalRoomsNeedingDetection).toBe(2);
        expect(audit.coveredRooms).toBe(1);
        expect(audit.gaps.length).toBe(1);
        expect(audit.gaps[0].roomId).toBe('room_right');
    });

    it('builds deterministic W1/D1/R1 tag maps skipping walls under 0.6 m and exposes matching tags in summarizeRoomGeometry', () => {
        const plan = makePlan();
        // 20 px at 50 ppm = 0.4 m (< 0.6 m threshold) — should be skipped by buildPlanTagMaps
        plan.walls.push(wall('w_stub', 0, 0, 20, 0));
        plan.doors.push({
            id: 'door_left',
            position: { x: 100, y: 200 },
            width: 45,
            wallId: 'w_bottom_left',
            rotation: 0,
            type: 'single'
        });

        const maps = buildPlanTagMaps(plan);
        expect(maps.wallIdToTag.has('w_stub')).toBe(false);
        expect(maps.wallIdToTag.size).toBe(7);
        expect(maps.tagToWallId.get(maps.wallIdToTag.get('w_left')!)).toBe('w_left');
        expect(maps.doorIdToTag.get('door_left')).toBe('D1');
        expect(maps.tagToDoorId.get('D1')).toBe('door_left');
        expect(maps.roomIdToTag.get('room_left')).toBe('R1');
        expect(maps.roomIdToTag.get('room_right')).toBe('R2');

        const summary = summarizeRoomGeometry(plan);
        const leftSummary = summary.find(r => r.roomId === 'room_left')!;
        expect(leftSummary.tag).toBe('R1');

        const stubSummary = leftSummary.walls.find(w => w.wallId === 'w_stub')!;
        expect(stubSummary.tag).toBeNull();
        expect(stubSummary.lengthMeters).toBe(0.4);

        const leftWallSummary = leftSummary.walls.find(w => w.wallId === 'w_left')!;
        expect(leftWallSummary.tag).toBe(maps.wallIdToTag.get('w_left'));
        expect(leftWallSummary.lengthMeters).toBe(4);

        const doorSummary = leftSummary.doors.find(d => d.doorId === 'door_left')!;
        expect(doorSummary.tag).toBe('D1');
    });

    it('resolves wallTag midpoints and rejects unknown wall tags', () => {
        const plan = makePlan();
        const res = resolveWallTagPosition(plan, 'W1', 0.5);
        expect('error' in res).toBe(false);
        if (!('error' in res)) {
            expect(res.wall.id).toBe('w_top_left');
            expect(res.position).toEqual({ x: 100, y: 0 });
            expect(res.faceOutsideRoom).toBe(false);
        }

        const bad = resolveWallTagPosition(plan, 'W99', 0.5);
        expect('error' in bad).toBe(true);
    });

    it('resolves doorTag outside_latch with faceOutsideRoom true and offset past the jamb', () => {
        const plan = makePlan();
        plan.doors.push({
            id: 'door_left',
            position: { x: 100, y: 200 },
            width: 45,
            wallId: 'w_bottom_left',
            rotation: 0,
            type: 'single'
        });

        const res = resolveDoorTagPosition(plan, 'D1', 'outside_latch');
        expect('error' in res).toBe(false);
        if (!('error' in res)) {
            expect(res.faceOutsideRoom).toBe(true);
            expect(res.wall.id).toBe('w_bottom_left');
            // Offset >= halfDoor (22.5) + min jamb clearance (12) = 34.5 px along w_bottom_left
            expect(Math.hypot(res.position.x - 100, res.position.y - 200)).toBeGreaterThanOrEqual(34.5);
            expect(res.position.y).toBe(200);
        }
    });

    it('filters openings by 3D-elevation mounting height in planOpeningsForType', () => {
        const plan = makePlan();
        plan.doors.push({
            id: 'd1',
            position: { x: 200, y: 100 },
            width: 40,
            wallId: 'w_partition',
            rotation: 90,
            type: 'single'
        });
        plan.windows.push({
            id: 'win1',
            position: { x: 100, y: 0 },
            width: 60,
            height: 20,
            wallId: 'w_top_left'
        });

        expect(planOpeningsForType(plan, 'ac_point')).toEqual([]);
        expect(planOpeningsForType(plan, 'tube_light')).toEqual([]);

        const lowSocketOpenings = planOpeningsForType(plan, 'avg_5a_switch_board');
        expect(lowSocketOpenings.length).toBe(1);
        expect(lowSocketOpenings[0].kind).toBe('door');
        expect(lowSocketOpenings[0].id).toBe('d1');

        const switchboardOpenings = planOpeningsForType(plan, 'point_switch_board');
        expect(switchboardOpenings.length).toBe(2);
        expect(switchboardOpenings.map(o => o.kind).sort()).toEqual(['door', 'window']);
    });

    it('validates roomId against wallTag and doorTag geometry and rejects non-bordering tags', () => {
        const plan = makePlan();
        const rightRoom = plan.rooms.find(r => r.id === 'room_right')!;
        const leftRoom = plan.rooms.find(r => r.id === 'room_left')!;
        const maps = buildPlanTagMaps(plan);
        const leftWallTag = maps.wallIdToTag.get('w_left')!;
        const topLeftTag = maps.wallIdToTag.get('w_top_left')!;

        // w_left (x=0) does NOT border room_right (x: 200..400)
        const mismatch = resolveWallTagPosition(plan, leftWallTag, 0.5, rightRoom);
        expect('error' in mismatch).toBe(true);
        if ('error' in mismatch) {
            expect(mismatch.error).toContain('does not border room');
        }

        // Valid wallTag + roomId resolves cleanly on that room's segment
        const okWall = resolveWallTagPosition(plan, topLeftTag, 0.5, leftRoom);
        expect('error' in okWall).toBe(false);

        // Door belonging only to room_left must reject room_right
        plan.doors.push({
            id: 'door_left_only',
            position: { x: 100, y: 200 },
            width: 45,
            wallId: 'w_bottom_left',
            rotation: 0,
            type: 'single'
        });
        const doorMismatch = resolveDoorTagPosition(plan, 'D1', 'outside_latch', rightRoom);
        expect('error' in doorMismatch).toBe(true);
        if ('error' in doorMismatch) {
            expect(doorMismatch.error).toContain('does not border room');
        }
    });

    it('implements 3-tier Split AC interval subtraction, junction detection, and Tier-2 corner fallback', () => {
        const plan = makePlan(); // room_left (0..200 x 0..200) @ 50 px/m (4m x 4m); w_partition at x=200 touches top & bottom ext walls
        const leftRoom = plan.rooms.find(r => r.id === 'room_left')!;
        const leftSegs = getRoomWallSegments(leftRoom, plan.walls);
        const topSeg = leftSegs.find(s => s.wallId === 'w_top_left')!;
        const partSeg = leftSegs.find(s => s.wallId === 'w_partition')!;

        // 1. A wide 3.5m window on the 4m top wall leaves < 1.1m on each side -> not clear
        plan.windows.push({
            id: 'w_full_top',
            position: { x: 100, y: 0 },
            width: 175,
            height: 20,
            wallId: 'w_top_left'
        });
        expect(hasClearWallSpan(topSeg, plan).hasClearSpan).toBe(false);

        // 2. An existing AC centered on w_left (4m) still leaves >= 1.5m room for another if placed near corner;
        // block all remaining external walls with windows/existing AC to trigger Tier 2
        plan.windows.push({ id: 'w_full_bot', position: { x: 100, y: 200 }, width: 175, height: 20, wallId: 'w_bottom_left' });
        plan.components.push({
            id: 'ac_west',
            type: 'split_ac',
            roomId: 'room_left',
            position: { x: 5, y: 100 },
            rotation: 90,
            properties: {}
        } as any);
        // Make w_left short enough by blocking upper/lower half with windows so no >=1.5m clear AC gap remains
        plan.windows.push({ id: 'w_left_1', position: { x: 0, y: 30 }, width: 55, height: 20, wallId: 'w_left' });
        plan.windows.push({ id: 'w_left_2', position: { x: 0, y: 170 }, width: 55, height: 20, wallId: 'w_left' });

        // w_partition touches external walls (w_top_left, w_bottom_left, etc.) at both ends
        const touching = findTouchingExternalWalls(partSeg, plan, leftRoom);
        expect(touching.length).toBeGreaterThan(0);

        // suggester must fall back to Tier 2 ('adjacent_to_external') near an external corner
        const candidates = getAcWallMountCandidates(leftRoom, plan, 2);
        expect(candidates.length).toBeGreaterThan(0);
        expect(candidates[0].placementTier).toBe('adjacent_to_external');
        expect(candidates[0].oduExitWallTag).toBeTruthy();
        expect(Math.abs(candidates[0].position.x - 200)).toBeLessThan(15);
    });

    it('makes doorTag and beside_door collision-aware across all wall openings with <=0.6m corner fallback', () => {
        const plan = makePlan(); // room_left (0..200 x 0..200) @ 50 px/m
        const leftRoom = plan.rooms.find(r => r.id === 'room_left')!;
        const wBot = plan.walls.find(w => w.id === 'w_bottom_left')!;
        expect(wBot).toBeDefined();

        // Scenario A: D5 centered at x=80 on w_bottom_left; D6 at x=135 blocks latch pier -> flips to hinge pier (left)
        plan.doors.push(
            { id: 'd5', position: { x: 80, y: 200 }, width: 40, wallId: 'w_bottom_left', rotation: 0, type: 'single' },
            { id: 'd6', position: { x: 135, y: 200 }, width: 40, wallId: 'w_bottom_left', rotation: 0, type: 'single' }
        );
        const mapsA = buildPlanTagMaps(plan);
        const d5Tag = mapsA.doorIdToTag.get('d5')!;
        const hingeFlip = resolveDoorTagPosition(plan, d5Tag, 'inside_latch', leftRoom);
        expect('error' in hingeFlip).toBe(false);
        if (!('error' in hingeFlip)) {
            expect(hingeFlip.wall.id).toBe('w_bottom_left');
            expect(hingeFlip.position.x).toBeLessThan(80 - 20);
        }

        // Scenario B: Put D5 near the left corner (x=30, jamb at x=10 = 0.2m from corner x=0), and window blocking latch pier (x=90)
        plan.doors = [
            { id: 'd5', position: { x: 30, y: 200 }, width: 40, wallId: 'w_bottom_left', rotation: 0, type: 'single' }
        ];
        plan.windows.push({ id: 'win_block_latch', position: { x: 90, y: 200 }, width: 65, height: 20, wallId: 'w_bottom_left' });

        const cornerFallback = resolveDoorTagPosition(plan, 'D1', 'inside_latch', leftRoom);
        expect('error' in cornerFallback).toBe(false);
        if (!('error' in cornerFallback)) {
            // Must land on adjacent perpendicular corner wall w_left within 0.6m (30px) of jamb (10,200)
            expect(cornerFallback.wall.id).toBe('w_left');
            expect(cornerFallback.position.x).toBe(0);
            expect(Math.hypot(cornerFallback.position.x - 10, cornerFallback.position.y - 200)).toBeLessThanOrEqual(30);
        }

        const adj = getRoomDoorAdjacencies(plan, leftRoom);
        expect(adj).toHaveLength(1);
        expect(adj[0].clearFound).toBe(true);
        expect(adj[0].besideWallId).toBe('w_left');

        // Scenario C: Also block w_left within 0.6m of the corner -> must fail rather than jumping across the room
        plan.windows.push({ id: 'win_block_corner', position: { x: 0, y: 170 }, width: 50, height: 20, wallId: 'w_left' });
        const allBlocked = resolveDoorTagPosition(plan, 'D1', 'inside_latch', leftRoom);
        expect('error' in allBlocked).toBe(true);
        const adjBlocked = getRoomDoorAdjacencies(plan, leftRoom);
        expect(adjBlocked[0].clearFound).toBe(false);
    });
});
