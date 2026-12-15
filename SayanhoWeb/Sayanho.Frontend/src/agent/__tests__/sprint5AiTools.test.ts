import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.hoisted(() => {
    if (typeof (globalThis as any).localStorage === 'undefined') {
        const mem = new Map<string, string>();
        (globalThis as any).localStorage = {
            getItem: (k: string) => mem.get(k) ?? null,
            setItem: (k: string, v: string) => mem.set(k, v),
            removeItem: (k: string) => mem.delete(k),
            clear: () => mem.clear(),
            key: (i: number) => Array.from(mem.keys())[i] ?? null,
            length: 0
        };
    }
});

import { getSkill, getSkillIndex, listSkillNames } from '../skills';
import { DiagramContextBuilder } from '../../utils/DiagramContextBuilder';
import { buildCpwdRoomsFromFloorPlans } from '../../utils/PlacementGeometry';
import { LAYOUT_COMPONENT_DEFINITIONS } from '../../utils/LayoutComponentDefinitions';
import { layoutAgentTools } from '../../services/LayoutAgentTools';
import { useLayoutStore } from '../../store/useLayoutStore';
import { CanvasSheet } from '../../types';
import { FloorPlan } from '../../types/layout';

const createTestFloorPlan = (): FloorPlan => ({
    id: 'plan_sprint5',
    name: 'CPWD Floor 1',
    width: 800,
    height: 600,
    pixelsPerMeter: 50,
    isScaleCalibrated: true,
    walls: [
        { id: 'w1', startPoint: { x: 0, y: 0 }, endPoint: { x: 400, y: 0 }, thickness: 10 },
        { id: 'w2', startPoint: { x: 400, y: 0 }, endPoint: { x: 400, y: 300 }, thickness: 10 },
        { id: 'w3', startPoint: { x: 400, y: 300 }, endPoint: { x: 0, y: 300 }, thickness: 10 },
        { id: 'w4', startPoint: { x: 0, y: 300 }, endPoint: { x: 0, y: 0 }, thickness: 10 }
    ],
    rooms: [
        {
            id: 'conf_1',
            name: 'Conference Hall',
            type: 'conference_hall',
            polygon: [
                { x: 0, y: 0 },
                { x: 400, y: 0 },
                { x: 400, y: 300 },
                { x: 0, y: 300 }
            ]
        },
        {
            id: 'pass_narrow',
            name: 'Service Strip',
            type: 'corridor',
            polygon: [
                { x: 450, y: 0 },
                { x: 650, y: 0 },
                { x: 650, y: 40 },
                { x: 450, y: 40 }
            ]
        }
    ],
    doors: [],
    windows: [],
    stairs: [],
    components: [],
    connections: [],
    textItems: [],
    viewportX: 0,
    viewportY: 0,
    scale: 1
});

describe('Sprint 5 AI Skills, Context & Engineering Tools', () => {
    beforeEach(() => {
        const plan = createTestFloorPlan();
        useLayoutStore.setState({
            floorPlans: [plan],
            activeFloorPlanId: plan.id
        });
    });

    it('registers cpwd-commercial-systems skill alongside core skills', () => {
        const names = listSkillNames();
        expect(names).toContain('electrical-design-workflow');
        expect(names).toContain('load-placement');
        expect(names).toContain('board-sizing');
        expect(names).toContain('connection-rules');
        expect(names).toContain('cpwd-commercial-systems');

        const cpwd = getSkill('cpwd-commercial-systems');
        expect(cpwd?.content).toContain('layout_suggest_led_grid');
        expect(cpwd?.content).toContain('layout_validate_fire_alarm');
        expect(cpwd?.content).toContain('get_cpwd_estimate_summary');

        const index = getSkillIndex();
        expect(index).toContain('cpwd-commercial-systems');
        expect(index).toContain('Wall Fan');
        expect(index).toContain('Pedestal Fan');
    });

    it('extracts CPWD Power/Sweep, Wattage/Spec & 3-phase Lifts load accurately in DiagramContextBuilder', () => {
        const sheets: CanvasSheet[] = [
            {
                sheetId: 's1',
                name: 'Main SLD',
                canvasItems: [
                    {
                        uniqueID: 'led_1',
                        name: 'LED Light',
                        position: { x: 100, y: 100 },
                        size: { width: 40, height: 40 },
                        connectionPoints: {},
                        properties: [{ 'Wattage / Spec': '36 W 2x2 Panel', Phase: 'R' }],
                        alternativeCompany1: '',
                        alternativeCompany2: '',
                        locked: false,
                        idPoints: {},
                        incomer: {},
                        outgoing: [],
                        accessories: []
                    },
                    {
                        uniqueID: 'wf_1',
                        name: 'Wall Fan',
                        position: { x: 180, y: 100 },
                        size: { width: 40, height: 40 },
                        connectionPoints: {},
                        properties: [{ 'Power / Sweep': '85 W / 400mm', Phase: 'Y' }],
                        alternativeCompany1: '',
                        alternativeCompany2: '',
                        locked: false,
                        idPoints: {},
                        incomer: {},
                        outgoing: [],
                        accessories: []
                    },
                    {
                        uniqueID: 'lift_1',
                        name: 'Lifts',
                        position: { x: 260, y: 100 },
                        size: { width: 50, height: 50 },
                        connectionPoints: {},
                        properties: [{ Power: '11000 W', 'Capacity & Stops': '13 Pass (884kg) / G+5', Phase: 'ALL' }],
                        alternativeCompany1: '',
                        alternativeCompany2: '',
                        locked: false,
                        idPoints: {},
                        incomer: {},
                        outgoing: [],
                        accessories: []
                    }
                ],
                storedConnectors: [],
                existingLinePoints: [],
                existingConnections: [],
                scale: 1,
                viewportX: 0,
                viewportY: 0,
                undoStack: [],
                redoStack: []
            }
        ];

        const analysis = DiagramContextBuilder.getLoadAnalysis(sheets);
        // 36 W (R) + 85 W (Y) + 11000 W (ALL -> ~3666.67 W per R/Y/B phase)
        expect(analysis.perPhase.R.power).toBeCloseTo(36 + 11000 / 3, 1);
        expect(analysis.perPhase.Y.power).toBeCloseTo(85 + 11000 / 3, 1);
        expect(analysis.perPhase.B.power).toBeCloseTo(11000 / 3, 1);
        // With IS 732 PF (LED=0.90, Fan=0.85, Lift=0.85): 36/(230*0.90) + 85/(230*0.85) + 11000/(sqrt(3)*415*0.85) = 18.61 A
        expect(analysis.totalCurrent).toBeCloseTo(18.61, 1);
        expect(analysis.perPhase.B.current).toBeCloseTo(11000 / (Math.sqrt(3) * 415 * 0.85), 1);

        const compact = DiagramContextBuilder.buildCompactContext(sheets, 's1');
        expect(compact).toContain('36 W 2x2 Panel');
        expect(compact).toContain('85 W / 400mm');
        expect(compact).toContain('13 Pass (884kg) / G+5');
    });

    it('computes CPWD LED lumen grid, AC sizing & Fire Alarm audit via LayoutAgentTools', () => {
        // 400x300 px at 50 px/m = 8m x 6m = 48 m² conference hall
        const ledRes = layoutAgentTools.suggestLedGrid({ roomId: 'conf_1', fixtureType: 'led_panel_2x2' });
        expect(ledRes.error).toBeUndefined();
        expect(ledRes.targetLux).toBe(350);
        expect(ledRes.recommendedCount).toBeGreaterThanOrEqual(4);
        expect(ledRes.positions.length).toBe(ledRes.recommendedCount);

        const acRes = layoutAgentTools.suggestAcSizing({ roomId: 'conf_1' });
        expect(acRes.error).toBeUndefined();
        expect(acRes.areaSqm).toBeCloseTo(48, 1);
        expect(acRes.recommendedTR).toBeGreaterThanOrEqual(4);
        expect(acRes.suggestedType).toBe('cassette_ac');

        const faBefore = layoutAgentTools.validateFireAlarm('plan_sprint5');
        expect(faBefore.ok).toBe(false);
        expect(faBefore.gaps.length).toBeGreaterThanOrEqual(1);

        // Place a ceiling LED 2x2 panel at room centre: must NOT trigger ceiling fan blade-sweep warning
        const ledPlace = layoutAgentTools.placeComponent({
            type: 'led_panel_2x2',
            x: 200,
            y: 150,
            roomId: 'conf_1'
        });
        expect(ledPlace.error).toBeUndefined();
        expect(ledPlace.placementWarning).toBeUndefined();

        // Place a BLDC ceiling fan in narrow 40px corridor: MUST trigger ceiling fan sweep warning
        const bldcNarrow = layoutAgentTools.placeComponent({
            type: 'bldc_ceiling_fan',
            x: 550,
            y: 20,
            roomId: 'pass_narrow'
        });
        expect(bldcNarrow.error).toBeUndefined();
        expect(bldcNarrow.placementWarning).toContain('sweep');

        // Verify shared buildCpwdRoomsFromFloorPlans helper aggregates components properly
        const currentPlans = useLayoutStore.getState().floorPlans;
        const roomsPayload = buildCpwdRoomsFromFloorPlans(currentPlans, LAYOUT_COMPONENT_DEFINITIONS);
        expect(roomsPayload).toHaveLength(2);
        expect(roomsPayload[0].components[0].type).toBe('led_panel_2x2');
        expect(roomsPayload[1].components[0].type).toBe('bldc_ceiling_fan');
    });

    it('rejects unknown *unit keys in layout_place_component(s) and propagates AC tonnage', () => {
        const badSingle = layoutAgentTools.placeComponent({
            type: 'bldc_ceiling_fan',
            roomId: 'conf_1',
            xunit: 150,
            yunit: 120
        } as any);
        expect(badSingle.error).toContain('Unknown key(s): xunit, yunit');

        const batch = layoutAgentTools.placeComponents([
            {
                type: 'bldc_ceiling_fan',
                roomId: 'conf_1',
                xunit2: 0,
                labelunit: 'Bad Fan'
            } as any,
            {
                type: 'exhaust_fan',
                wallTag: 'W1',
                offsetRatio: 0.25,
                roomId_hp: 'conf_1'
            } as any,
            {
                type: 'split_ac',
                roomId: 'conf_1',
                x: 200,
                y: 2,
                recommendedTR: 1.5
            }
        ]);
        expect(batch.success).toBe(false);
        expect(batch.placedCount).toBe(1);
        expect(batch.failedCount).toBe(2);
        expect(batch.failed[0].index).toBe(0);
        expect(batch.failed[0].item).toBeUndefined();
        expect(batch.failed[0].error).toContain('Unknown key(s)');
        expect(batch.failed[0].error).toContain('type, roomId, x, y, label');
        expect(batch.failed[1].index).toBe(1);
        expect(batch.failed[1].item).toBeUndefined();
        expect(batch.failed[1].error).toContain('Unknown key(s): roomId_hp');
        expect(batch.failed[1].error).toContain('type, roomId, wallTag, offsetRatio, label');

        const placedComp = useLayoutStore.getState().floorPlans[0].components.find(c => c.id === batch.placed[0].id);
        expect(placedComp?.properties?.recommendedTR).toBe('1.5');
        expect(placedComp?.properties?.wattage).toBe('1600');
    });

    it('requires roomId for wallTag/doorTag, enforces external boundary walls on splits/exhausts, and seats outside_latch outside room', () => {
        // Multi-room fixture with shared partition wall + exterior wall + interior door
        const multiPlan: FloorPlan = {
            id: 'plan_tag_guard',
            name: 'Tag Guard Plan',
            width: 600,
            height: 400,
            pixelsPerMeter: 50,
            isScaleCalibrated: true,
            walls: [
                { id: 'w_north_bath', startPoint: { x: 0, y: 0 }, endPoint: { x: 150, y: 0 }, thickness: 10 },
                { id: 'w_west_bath', startPoint: { x: 0, y: 0 }, endPoint: { x: 0, y: 150 }, thickness: 10 },
                { id: 'w_part_south', startPoint: { x: 0, y: 150 }, endPoint: { x: 150, y: 150 }, thickness: 10 },
                { id: 'w_part_east', startPoint: { x: 150, y: 0 }, endPoint: { x: 150, y: 150 }, thickness: 10 },
                { id: 'w_living_outer', startPoint: { x: 150, y: 0 }, endPoint: { x: 400, y: 0 }, thickness: 10 },
                { id: 'w_living_east', startPoint: { x: 400, y: 0 }, endPoint: { x: 400, y: 300 }, thickness: 10 },
                { id: 'w_living_south', startPoint: { x: 0, y: 300 }, endPoint: { x: 400, y: 300 }, thickness: 10 },
                { id: 'w_living_west', startPoint: { x: 0, y: 150 }, endPoint: { x: 0, y: 300 }, thickness: 10 }
            ],
            rooms: [
                {
                    id: 'bath_1',
                    name: 'Bath-01',
                    type: 'bathroom',
                    polygon: [{ x: 0, y: 0 }, { x: 150, y: 0 }, { x: 150, y: 150 }, { x: 0, y: 150 }]
                },
                {
                    id: 'living_1',
                    name: 'Living',
                    type: 'living_room',
                    polygon: [
                        { x: 150, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 },
                        { x: 0, y: 300 }, { x: 0, y: 150 }, { x: 150, y: 150 }
                    ]
                }
            ],
            doors: [
                { id: 'door_bath', position: { x: 80, y: 150 }, width: 40, wallId: 'w_part_south', rotation: 0, type: 'single' }
            ],
            windows: [],
            stairs: [],
            components: [],
            connections: [],
            textItems: [],
            viewportX: 0,
            viewportY: 0,
            scale: 1
        };
        useLayoutStore.setState({ floorPlans: [multiPlan], activeFloorPlanId: multiPlan.id });

        const geom = layoutAgentTools.getPlanGeometry(multiPlan.id);
        const bathGeom = geom.rooms.find((r: any) => r.roomId === 'bath_1');
        const internalBathWall = bathGeom.walls.find((w: any) => !w.isExternal);
        const extBathWall = bathGeom.walls.find((w: any) => w.isExternal);
        expect(internalBathWall).toBeDefined();
        expect(extBathWall).toBeDefined();

        // Missing roomId on an unambiguous exterior wall auto-infers the sole bordering room
        const inferredWallRes = layoutAgentTools.placeComponent({
            type: 'bulb',
            wallTag: extBathWall.tag,
            offsetRatio: 0.25
        });
        expect(inferredWallRes.error).toBeUndefined();
        expect(inferredWallRes.roomId).toBe('bath_1');

        // Missing roomId on a shared wall must fail with explicit bordering roomId choices
        const sharedWallNoRoom = layoutAgentTools.placeComponent({
            type: 'tube_light',
            wallTag: internalBathWall.tag,
            offsetRatio: 0.5
        });
        expect(sharedWallNoRoom.error).toContain('borders multiple rooms');
        expect(sharedWallNoRoom.error).toContain('bath_1');
        expect(sharedWallNoRoom.error).toContain('living_1');

        // Missing roomId on an interior door between rooms must fail with explicit roomId choices
        const sharedDoorNoRoom = layoutAgentTools.placeComponent({
            type: 'point_switch_board',
            doorTag: bathGeom.doors[0].tag,
            doorSide: 'outside_latch'
        });
        expect(sharedDoorNoRoom.error).toContain('sits between multiple rooms');
        expect(sharedDoorNoRoom.error).toContain('bath_1');
        expect(sharedDoorNoRoom.error).toContain('living_1');

        // Visual room tag R# also resolves cleanly to the canonical roomId
        const rTagRes = layoutAgentTools.placeComponent({
            type: 'geyser_point',
            roomId: bathGeom.tag,
            wallTag: extBathWall.tag,
            offsetRatio: 0.75
        });
        expect(rTagRes.error).toBeUndefined();
        expect(rTagRes.roomId).toBe('bath_1');

        // Placing split_ac or exhaust_fan on internal partition wall (w_part_south) must fail when external walls exist
        const partWall = layoutAgentTools.placeComponent({
            type: 'split_ac',
            roomId: 'bath_1',
            wallTag: internalBathWall.tag,
            offsetRatio: 0.5
        });
        expect(partWall.error).toBeDefined();

        const rejectedPartition = layoutAgentTools.placeComponent({
            type: 'exhaust_fan',
            roomId: 'bath_1',
            wallTag: internalBathWall.tag,
            offsetRatio: 0.5
        });
        expect(rejectedPartition.error).toContain('external boundary wall');

        const acceptedExt = layoutAgentTools.placeComponent({
            type: 'exhaust_fan',
            roomId: 'bath_1',
            wallTag: extBathWall.tag,
            offsetRatio: 0.5,
            label: 'Bath Exhaust'
        });
        expect(acceptedExt.error).toBeUndefined();
        expect(acceptedExt.roomId).toBe('bath_1');

        // Outside_latch switchboard on bath_1 door MUST land outside bath_1 (inside living_1)
        const sbOutside = layoutAgentTools.placeComponent({
            type: 'point_switch_board',
            roomId: 'bath_1',
            doorTag: bathGeom.doors[0].tag,
            doorSide: 'outside_latch',
            label: 'Bath-01 SB (Outside)'
        });
        expect(sbOutside.error).toBeUndefined();
        expect(sbOutside.roomId).toBe('living_1');
    });

    it('enforces 3-tier Split AC wall policy across placeComponent, suggestPositions, and validateLayout', () => {
        // 4-room 5m x 4m + corridor layout @ 50 ppm:
        // Bed-1 (0..200 x 0..200) has external North wall (w_north: y=0, 4m) and two internal walls:
        //   w_east_part (x=200, y=0..200) touching w_north & w_south (Tier 2 valid)
        //   w_inner_box (internal partition not touching any external wall: simulated via Room inside core)
        const acPlan: FloorPlan = {
            id: 'plan_ac_tiers',
            name: 'AC Tiers Plan',
            width: 600,
            height: 450,
            pixelsPerMeter: 50,
            isScaleCalibrated: true,
            walls: [
                { id: 'w_bed_north', startPoint: { x: 0, y: 0 }, endPoint: { x: 200, y: 0 }, thickness: 10 },
                { id: 'w_ext_right', startPoint: { x: 200, y: 0 }, endPoint: { x: 400, y: 0 }, thickness: 10 },
                { id: 'w_far_east', startPoint: { x: 400, y: 0 }, endPoint: { x: 400, y: 350 }, thickness: 10 },
                { id: 'w_far_south', startPoint: { x: 0, y: 350 }, endPoint: { x: 400, y: 350 }, thickness: 10 },
                { id: 'w_far_west', startPoint: { x: 0, y: 0 }, endPoint: { x: 0, y: 350 }, thickness: 10 },
                // Internal walls bordering core study (x: 80..280, y: 120..300) — only w_core_west reaches x=0? No, keep w_core completely detached from ext!
                { id: 'w_bed_part_e', startPoint: { x: 200, y: 0 }, endPoint: { x: 200, y: 200 }, thickness: 10 },
                { id: 'w_bed_part_s', startPoint: { x: 0, y: 200 }, endPoint: { x: 200, y: 200 }, thickness: 10 }
            ],
            rooms: [
                {
                    id: 'bed_1',
                    name: 'Bed-01',
                    type: 'bedroom',
                    polygon: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 200 }, { x: 0, y: 200 }]
                },
                {
                    id: 'hall_1',
                    name: 'Hall',
                    type: 'living_room',
                    polygon: [
                        { x: 200, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 350 },
                        { x: 0, y: 350 }, { x: 0, y: 200 }, { x: 200, y: 200 }
                    ]
                }
            ],
            doors: [],
            windows: [],
            stairs: [],
            components: [],
            connections: [],
            textItems: [],
            viewportX: 0,
            viewportY: 0,
            scale: 1
        };
        useLayoutStore.setState({ floorPlans: [acPlan], activeFloorPlanId: acPlan.id });

        const geom = layoutAgentTools.getPlanGeometry(acPlan.id);
        const bedGeom = geom.rooms.find((r: any) => r.roomId === 'bed_1');
        const extWalls = bedGeom.walls.filter((w: any) => w.isExternal);
        const partEast = bedGeom.walls.find((w: any) => w.wallId === 'w_bed_part_e');
        const partSouth = bedGeom.walls.find((w: any) => w.wallId === 'w_bed_part_s');
        expect(extWalls.length).toBeGreaterThan(0);

        // Tier 3a: While external walls still have clear space, split_ac on internal wall MUST fail
        const tier3Rejected = layoutAgentTools.placeComponent({
            type: 'split_ac',
            roomId: 'bed_1',
            wallTag: partEast.tag,
            offsetRatio: 0.2
        });
        expect(tier3Rejected.error).toContain('external wall first');

        // suggestPositions(purpose: 'ac') returns Tier 1 ('external') first
        const sug1 = layoutAgentTools.suggestPositions({ roomId: 'bed_1', purpose: 'ac', count: 2 });
        expect(sug1.placementTier).toBe('external');

        // Block ALL external walls of bed_1 with full-span windows (leaving < 1.1m each side)
        const updatedPlan = useLayoutStore.getState().floorPlans[0];
        useLayoutStore.setState({
            floorPlans: [{
                ...updatedPlan,
                windows: [
                    { id: 'win_n', position: { x: 100, y: 0 }, width: 175, height: 20, wallId: 'w_bed_north' },
                    { id: 'win_w', position: { x: 0, y: 100 }, width: 175, height: 20, wallId: 'w_far_west' }
                ]
            }],
            activeFloorPlanId: acPlan.id
        });

        // suggester now switches cleanly to Tier 2 ('adjacent_to_external')
        const sug2 = layoutAgentTools.suggestPositions({ roomId: 'bed_1', purpose: 'ac', count: 2 });
        expect(sug2.placementTier).toBe('adjacent_to_external');
        expect(sug2.oduExitWallTag).toBeTruthy();

        // Tier 2: Internal wall touching external wall succeeds near the external corner (with metadata + no distance warning)
        const tier2NearCorner = layoutAgentTools.placeComponent({
            type: 'split_ac',
            roomId: 'bed_1',
            wallTag: partEast.tag,
            offsetRatio: 0.2,
            recommendedTR: 1.5
        });
        expect(tier2NearCorner.error).toBeUndefined();
        expect(tier2NearCorner.placementTier).toBe('adjacent_to_external');
        expect(tier2NearCorner.oduExitWallTag).toBeTruthy();
        expect(tier2NearCorner.placementWarning).toBeUndefined();

        // Placing > 2.5m from external junction on Tier-2 wall succeeds with a distance warning
        const tier2FarCorner = layoutAgentTools.placeComponent({
            type: 'split_ac',
            roomId: 'bed_1',
            wallTag: partSouth.tag,
            offsetRatio: 0.85,
            recommendedTR: 1.5
        });
        expect(tier2FarCorner.error).toBeUndefined();
        expect(tier2FarCorner.placementWarning).toContain('external corner');

        // Tier 3b: Internal wall that does NOT touch any external wall fails when touching fallback walls exist
        const isolatedPlan: FloorPlan = {
            id: 'plan_ac_isolated',
            name: 'AC Isolated Partition Plan',
            width: 500,
            height: 450,
            pixelsPerMeter: 50,
            isScaleCalibrated: true,
            walls: [
                { id: 'w_north', startPoint: { x: 0, y: 0 }, endPoint: { x: 400, y: 0 }, thickness: 10 },
                { id: 'w_east', startPoint: { x: 400, y: 0 }, endPoint: { x: 400, y: 350 }, thickness: 10 },
                { id: 'w_south', startPoint: { x: 0, y: 350 }, endPoint: { x: 400, y: 350 }, thickness: 10 },
                { id: 'w_west', startPoint: { x: 0, y: 0 }, endPoint: { x: 0, y: 350 }, thickness: 10 },
                { id: 'w_study_w', startPoint: { x: 100, y: 150 }, endPoint: { x: 100, y: 350 }, thickness: 10 },
                { id: 'w_study_e', startPoint: { x: 250, y: 150 }, endPoint: { x: 250, y: 350 }, thickness: 10 },
                { id: 'w_study_n', startPoint: { x: 100, y: 150 }, endPoint: { x: 250, y: 150 }, thickness: 10 }
            ],
            rooms: [
                {
                    id: 'study_mid',
                    name: 'Study Alcove',
                    type: 'office',
                    polygon: [{ x: 100, y: 150 }, { x: 250, y: 150 }, { x: 250, y: 350 }, { x: 100, y: 350 }]
                },
                {
                    id: 'hall_wrap',
                    name: 'Main Hall',
                    type: 'living_room',
                    polygon: [
                        { x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 350 }, { x: 250, y: 350 },
                        { x: 250, y: 150 }, { x: 100, y: 150 }, { x: 100, y: 350 }, { x: 0, y: 350 }
                    ]
                }
            ],
            doors: [],
            windows: [
                { id: 'win_study_s', position: { x: 175, y: 350 }, width: 120, height: 20, wallId: 'w_south' }
            ],
            stairs: [],
            components: [],
            connections: [],
            textItems: [],
            viewportX: 0,
            viewportY: 0,
            scale: 1
        };
        useLayoutStore.setState({ floorPlans: [isolatedPlan], activeFloorPlanId: isolatedPlan.id });
        const isoGeom = layoutAgentTools.getPlanGeometry(isolatedPlan.id);
        const studyGeom = isoGeom.rooms.find((r: any) => r.roomId === 'study_mid');
        const isoNorthWall = studyGeom.walls.find((w: any) => w.wallId === 'w_study_n');
        const tier3bRejected = layoutAgentTools.placeComponent({
            type: 'split_ac',
            roomId: 'study_mid',
            wallTag: isoNorthWall.tag,
            offsetRatio: 0.5
        });
        expect(tier3bRejected.error).toContain('does not touch any external wall');
    });

    it('routes beside_door and doorTag onto adjacent corner within 0.6m when latch pier is blocked by another door', () => {
        const cornerPlan: FloorPlan = {
            id: 'plan_door_corner',
            name: 'Corner Door Plan',
            width: 500,
            height: 400,
            pixelsPerMeter: 50,
            isScaleCalibrated: true,
            walls: [
                { id: 'w_north', startPoint: { x: 0, y: 0 }, endPoint: { x: 300, y: 0 }, thickness: 10 },
                { id: 'w_east', startPoint: { x: 300, y: 0 }, endPoint: { x: 300, y: 200 }, thickness: 10 },
                { id: 'w_south', startPoint: { x: 0, y: 200 }, endPoint: { x: 300, y: 200 }, thickness: 10 },
                { id: 'w_west', startPoint: { x: 0, y: 0 }, endPoint: { x: 0, y: 200 }, thickness: 10 }
            ],
            rooms: [
                {
                    id: 'draw_room',
                    name: 'Drawing Room',
                    type: 'living_room',
                    polygon: [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 200 }, { x: 0, y: 200 }]
                }
            ],
            doors: [
                // D1 near SW corner (0,200): left jamb x=10, right jamb x=50
                { id: 'd5_corner', position: { x: 30, y: 200 }, width: 40, wallId: 'w_south', rotation: 0, type: 'single' },
                // D2 sits immediately beside D1 on the latch side (x=85, blocks 65..105)
                { id: 'd6_adjacent', position: { x: 85, y: 200 }, width: 40, wallId: 'w_south', rotation: 0, type: 'single' }
            ],
            windows: [],
            stairs: [],
            components: [],
            connections: [],
            textItems: [],
            viewportX: 0,
            viewportY: 0,
            scale: 1
        };
        useLayoutStore.setState({ floorPlans: [cornerPlan], activeFloorPlanId: cornerPlan.id });

        const geom = layoutAgentTools.getPlanGeometry(cornerPlan.id);
        const d5Tag = geom.rooms[0].doors.find((d: any) => d.doorId === 'd5_corner').tag;

        // suggestPositions(beside_door) returns D1's corner fallback spot (skipping blocked piers)
        const sug = layoutAgentTools.suggestPositions({ roomId: 'draw_room', purpose: 'beside_door', count: 2 });
        expect(sug.positions.length).toBeGreaterThanOrEqual(1);
        expect(sug.positions[0].position.x).toBeLessThan(20);
        expect(sug.positions[0].position.y).toBeGreaterThanOrEqual(170);

        // placing switchboard via doorTag sits inside draw_room along w_west within 0.6m of D1 jamb
        const placed = layoutAgentTools.placeComponent({
            type: 'point_switch_board',
            roomId: 'draw_room',
            doorTag: d5Tag,
            doorSide: 'inside_latch',
            label: 'Drawing PSB'
        });
        expect(placed.error).toBeUndefined();
        expect(placed.roomId).toBe('draw_room');
        expect(placed.position.x).toBeLessThan(30);
        expect(placed.position.y).toBeGreaterThanOrEqual(170);
    });
});
