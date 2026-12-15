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
});
