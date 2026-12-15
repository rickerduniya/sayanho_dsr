import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.hoisted(() => {
    if (typeof (globalThis as any).sessionStorage === 'undefined') {
        const mem = new Map<string, string>();
        (globalThis as any).sessionStorage = {
            getItem: (k: string) => mem.get(k) ?? null,
            setItem: (k: string, v: string) => mem.set(k, v),
            removeItem: (k: string) => mem.delete(k),
            clear: () => mem.clear()
        };
    }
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

import axios from 'axios';
import { getToolsForPhase } from '../toolSets';
import {
    formatConnectionPorts,
    inferBuildingType,
    collectSldHandoffInput,
    buildSldPhaseHandoffMessage,
    SLD_SYSTEM_PROMPT
} from '../buildSldPhaseContext';
import { ChatService } from '../../services/ChatService';
import { layoutAgentTools } from '../../services/LayoutAgentTools';
import { ApplicationSettings } from '../../utils/ApplicationSettings';
import { useLayoutStore } from '../../store/useLayoutStore';
import { useStore } from '../../store/useStore';
import type { CanvasItem, CanvasSheet } from '../../types';
import type { FloorPlan } from '../../types/layout';

const createSingleRoomPlan = (): FloorPlan => ({
    id: 'plan_phase_test',
    name: 'Test 1BHK',
    width: 600,
    height: 400,
    pixelsPerMeter: 50,
    isScaleCalibrated: true,
    walls: [
        { id: 'w1', startPoint: { x: 0, y: 0 }, endPoint: { x: 250, y: 0 }, thickness: 10 },
        { id: 'w2', startPoint: { x: 250, y: 0 }, endPoint: { x: 250, y: 200 }, thickness: 10 },
        { id: 'w3', startPoint: { x: 250, y: 200 }, endPoint: { x: 0, y: 200 }, thickness: 10 },
        { id: 'w4', startPoint: { x: 0, y: 200 }, endPoint: { x: 0, y: 0 }, thickness: 10 }
    ],
    rooms: [
        {
            id: 'room_bed_1',
            name: 'Master Bedroom',
            type: 'bedroom',
            polygon: [
                { x: 0, y: 0 },
                { x: 250, y: 0 },
                { x: 250, y: 200 },
                { x: 0, y: 200 }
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

const emptySheet = (): CanvasSheet => ({
    sheetId: 'default',
    name: 'Sheet 1',
    canvasItems: [],
    storedConnectors: [],
    existingLinePoints: [],
    existingConnections: [],
    scale: 1,
    viewportX: 0,
    viewportY: 0,
    undoStack: [],
    redoStack: []
});

describe('Two-phase SLD handoff (toolSets + buildSldPhaseContext + ChatService)', () => {
    beforeEach(() => {
        useLayoutStore.setState({
            floorPlans: [createSingleRoomPlan()],
            activeFloorPlanId: 'plan_phase_test'
        });
        useStore.setState({
            sheets: [emptySheet()],
            activeSheetId: 'default'
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('filters Gemini and OpenAI tool definitions cleanly by phase', () => {
        const geminiSample = [
            { name: 'load_skill' },
            { name: 'layout_place_components' },
            { name: 'layout_capture_annotated_preview' },
            { name: 'layout_build_sld' },
            { name: 'connect_items' },
            { name: 'apply_sld_operations' },
            { name: 'sld_auto_rate' },
            { name: 'get_cpwd_estimate_summary' },
            { name: 'layout_validate' }
        ];

        const layoutOnly = getToolsForPhase(geminiSample, 'layout').map(t => t.name);
        expect(layoutOnly).toEqual([
            'load_skill',
            'layout_place_components',
            'layout_capture_annotated_preview',
            'layout_build_sld',
            'layout_validate'
        ]);

        const sldOnly = getToolsForPhase(geminiSample, 'sld').map(t => t.name);
        expect(sldOnly).toEqual([
            'load_skill',
            'connect_items',
            'apply_sld_operations',
            'sld_auto_rate',
            'get_cpwd_estimate_summary',
            'layout_validate'
        ]);

        const openAiWrapped = geminiSample.map(fn => ({ type: 'function', function: fn }));
        expect(getToolsForPhase(openAiWrapped, 'sld').map(t => t.function.name)).toEqual(sldOnly);
        expect(getToolsForPhase(geminiSample, 'all')).toHaveLength(geminiSample.length);
    });

    it('compacts sequential port keys and infers residential vs commercial building types accurately', () => {
        expect(formatConnectionPorts(['in'])).toBe('in');
        expect(formatConnectionPorts(['in', 'out1', 'out2', 'out3', 'out4', 'out5', 'out6'])).toBe('in, out1..out6');
        expect(
            formatConnectionPorts([
                'in',
                'out1_Red Phase',
                'out2_Red Phase',
                'out3_Red Phase',
                'out4_Red Phase',
                'earth_left',
                'earth_right'
            ])
        ).toBe('in, out1_Red Phase..out4_Red Phase, earth_left, earth_right');

        // A 3BHK flat with one home office stays residential
        expect(
            inferBuildingType([
                { type: 'bedroom' },
                { type: 'living_room' },
                { type: 'kitchen' },
                { type: 'office' }
            ])
        ).toBe('residential');

        // Pure commercial spaces classify as commercial; combined substation+residential as mixed
        expect(inferBuildingType([{ type: 'office' }, { type: 'conference_hall' }])).toBe('commercial');
        expect(inferBuildingType([{ type: 'bedroom' }, { type: 'substation_room' }])).toBe('mixed');
    });

    it('collects live store state into a room-grouped Phase-2 handoff message', () => {
        const plan = createSingleRoomPlan();
        plan.components = [
            {
                id: 'comp_tube_1',
                type: 'tube_light',
                roomId: 'room_bed_1',
                position: { x: 100, y: 10 },
                rotation: 0,
                properties: { name: 'Bed Tube Light', wattage: 20 }
            } as any,
            {
                id: 'comp_psb_1',
                type: 'point_switch_board',
                roomId: 'room_bed_1',
                position: { x: 50, y: 10 },
                rotation: 0,
                properties: { name: 'BEDROOM-01 PSB' }
            } as any
        ];

        const sheet = emptySheet();
        sheet.canvasItems = [
            {
                uniqueID: 'sld_comp_1797_tubeabcd1',
                name: 'Tube Light',
                position: { x: 0, y: 0 },
                size: { width: 40, height: 40 },
                connectionPoints: { in: { x: 0, y: 0 } },
                properties: [{ Room: 'room_bed_1', RoomName: 'Master Bedroom', Label: 'Bed Tube Light', _layoutComponentId: 'comp_tube_1' }],
                alternativeCompany1: '',
                alternativeCompany2: '',
                locked: false,
                idPoints: {},
                incomer: {},
                outgoing: [],
                accessories: []
            },
            {
                uniqueID: 'sld_comp_1797_psbefgh22',
                name: 'Point Switch Board',
                position: { x: 100, y: 0 },
                size: { width: 60, height: 60 },
                connectionPoints: {
                    in: { x: 0, y: 0 },
                    out1: { x: 1, y: 0 },
                    out2: { x: 2, y: 0 },
                    out3: { x: 3, y: 0 },
                    out4: { x: 4, y: 0 }
                },
                properties: [{ Room: 'room_bed_1', RoomName: 'Master Bedroom', Label: 'BEDROOM-01 PSB', _layoutComponentId: 'comp_psb_1' }],
                alternativeCompany1: '',
                alternativeCompany2: '',
                locked: false,
                idPoints: {},
                incomer: {},
                outgoing: [],
                accessories: []
            }
        ];

        const handoff = collectSldHandoffInput({
            originalGoal: 'Design complete electrical installation',
            plans: [plan],
            activePlanId: plan.id,
            sheets: [sheet],
            activeSheetId: sheet.sheetId,
            userReviewNotes: ['[Loads placed] Use BLDC fans'],
            connectionRulesSkillText: '# Connection Rules Body'
        });

        const msg = buildSldPhaseHandoffMessage(handoff);
        expect(msg).toContain('Master Bedroom (bedroom, roomId: `room_bed_1`)');
        expect(msg).toContain('`sld_comp_1797_tubeabcd1`');
        expect(msg).toContain('"BEDROOM-01 PSB"');
        expect(msg).toContain('ports: in, out1..out4');
        expect(msg).toContain('[Loads placed] Use BLDC fans');
        expect(msg).toContain('# Connection Rules Body');
    });

    it('performs a clean 2-phase reset in ChatService after layout_build_sld succeeds', async () => {
        vi.spyOn(ApplicationSettings, 'getAiSettings').mockReturnValue({
            provider: 'mistral',
            apiKey: 'test-key',
            modelName: 'test-model',
            baseUrl: 'https://example.invalid/v1',
            requestsPerMinute: 0,
            retryOnError: false,
            maxRetryAttempts: 0,
            maxToolTurns: 6,
            maxToolCalls: 20
        } as any);

        const planWithComp = createSingleRoomPlan();
        planWithComp.components = [
            {
                id: 'comp_tube_live',
                type: 'tube_light',
                roomId: 'room_bed_1',
                position: { x: 80, y: 10 },
                rotation: 0,
                properties: { name: 'Bed Tube Light', wattage: 20 }
            } as any
        ];
        useLayoutStore.setState({
            floorPlans: [planWithComp],
            activeFloorPlanId: planWithComp.id
        });

        // Turn 1 builds SLD; Turn 2 runs after the Phase-2 handoff
        vi.spyOn(layoutAgentTools, 'buildSldFromLayout').mockImplementation(async () => {
            const sldItem: CanvasItem = {
                uniqueID: 'sld_comp_1797_abcdef123',
                name: 'Tube Light',
                position: { x: 100, y: 100 },
                size: { width: 40, height: 40 },
                connectionPoints: { in: { x: 0, y: 0 } },
                properties: [{ Room: 'room_bed_1', RoomName: 'Master Bedroom', Label: 'Bed Tube Light', _layoutComponentId: 'comp_tube_live' }],
                alternativeCompany1: '',
                alternativeCompany2: '',
                locked: false,
                idPoints: {},
                incomer: {},
                outgoing: [],
                accessories: []
            };
            useStore.setState({
                sheets: [{ ...emptySheet(), canvasItems: [sldItem] }],
                activeSheetId: 'default'
            });
            return { success: true, createdCount: 1, adoptedCount: 0, linkedCount: 1, sheetItemCount: 1, created: [] };
        });

        const capturedBodies: any[] = [];
        let callIndex = 0;
        vi.spyOn(axios, 'post').mockImplementation(async (_url: string, body: any) => {
            capturedBodies.push(JSON.parse(JSON.stringify(body)));
            callIndex += 1;
            if (callIndex === 1) {
                return {
                    data: {
                        choices: [{
                            message: {
                                content: 'Building SLD from layout.',
                                tool_calls: [{
                                    id: 'call_build_1',
                                    type: 'function',
                                    function: { name: 'layout_build_sld', arguments: '{}' }
                                }]
                            }
                        }]
                    }
                };
            }
            return {
                data: {
                    choices: [{
                        message: {
                            content: 'Phase 2 complete.'
                        }
                    }]
                }
            };
        });

        const service = new ChatService();
        const notes: string[] = [];
        service.reset();
        service.setAgentHooks({
            beforeToolCall: async () => true,
            afterToolCall: () => {},
            onAssistantText: () => {},
            onNote: (m: string) => { notes.push(m); },
            requestReview: async () => ({ approved: true })
        });
        service.setDiagramCallbacks({
            addItem: async () => null,
            deleteItem: () => {},
            calculateNetwork: () => {},
            getSheets: () => useStore.getState().sheets,
            getActiveSheetId: () => useStore.getState().activeSheetId,
            showToast: () => {}
        });
        await service.initializeContext(useStore.getState().sheets);

        await service.sendMessage(
            'Design the complete electrical installation\n\n---\nFloor plan image notes...',
            false,
            ['data:image/png;base64,iVBORw0KGgo=']
        );

        expect(capturedBodies).toHaveLength(2);

        // Request 1 was in layout phase: carries attached floor plan image & layout tools, no SLD wiring tools
        const req1Tools = capturedBodies[0].tools.map((t: any) => t.function.name);
        expect(req1Tools).toContain('layout_place_components');
        expect(req1Tools).toContain('layout_build_sld');
        expect(req1Tools).not.toContain('connect_items');
        expect(req1Tools).not.toContain('apply_sld_operations');
        expect(JSON.stringify(capturedBodies[0].messages)).toContain('image_url');

        // Request 2 was after Phase 2 handoff: 2 messages only, SLD system prompt, zero images, SLD tools only
        const req2 = capturedBodies[1];
        expect(req2.messages).toHaveLength(2);
        expect(req2.messages[0]).toEqual({ role: 'system', content: SLD_SYSTEM_PROMPT });
        expect(req2.messages[1].role).toBe('user');
        expect(typeof req2.messages[1].content).toBe('string');
        expect(req2.messages[1].content).toContain('sld_comp_1797_abcdef123');
        expect(req2.messages[1].content).toContain('Design the complete electrical installation');
        expect(req2.messages[1].content).not.toContain('Floor plan image notes');
        expect(JSON.stringify(req2.messages)).not.toContain('image_url');

        const req2Tools = req2.tools.map((t: any) => t.function.name);
        expect(req2Tools).toContain('connect_items');
        expect(req2Tools).toContain('apply_sld_operations');
        expect(req2Tools).toContain('sld_auto_rate');
        expect(req2Tools).toContain('get_cpwd_estimate_summary');
        expect(req2Tools).not.toContain('layout_place_components');
        expect(req2Tools).not.toContain('layout_capture_annotated_preview');
        expect(req2Tools).not.toContain('layout_build_sld');

        expect(service.getCurrentPhase()).toBe('sld');
        expect(notes.some(n => n.includes('Phase handoff → SLD (2 msgs,'))).toBe(true);
    });
});
