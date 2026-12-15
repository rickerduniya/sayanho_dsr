import { describe, it, expect, vi } from 'vitest';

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

import { NetworkAnalyzer } from '../NetworkAnalyzer';
import { DiagramContextBuilder, makeShortId } from '../DiagramContextBuilder';
import { LAYOUT_COMPONENT_DEFINITIONS } from '../LayoutComponentDefinitions';
import { CanvasItem, CanvasSheet, Connector } from '../../types';

const makeItem = (id: string, name: string, props: Record<string, string>, cpKeys: string[] = ['in', 'out']): CanvasItem => ({
    uniqueID: id,
    name,
    position: { x: 0, y: 0 },
    size: { width: 60, height: 60 },
    connectionPoints: Object.fromEntries(cpKeys.map(k => [k, { x: 0, y: 0 }])) as any,
    properties: [props],
    alternativeCompany1: '',
    alternativeCompany2: '',
    locked: false,
    idPoints: {},
    incomer: {},
    outgoing: [],
    accessories: []
});

const makeConn = (source: CanvasItem, sourceKey: string, target: CanvasItem, targetKey: string, extra?: Partial<Connector>): Connector => ({
    sourceItem: source,
    sourcePointKey: sourceKey,
    targetItem: target,
    targetPointKey: targetKey,
    materialType: 'Cable',
    properties: {},
    length: 10,
    ...extra
});

describe('Audit Regression Suite (Physics, DiagramContext, Catalog)', () => {
    it('calculates balanced 3-phase current using sqrt(3)*415*PF and sums line current via max(R,Y,B)', () => {
        const source = makeItem('src', 'Source', { Type: '3-phase', Voltage: '415 V' }, ['out']);
        const htpn = makeItem('htpn', 'HTPN', { Way: '4 way' }, ['in', 'out1_Red Phase', 'out1_Yellow Phase', 'out1_Blue Phase']);
        const l1 = makeItem('l1', 'LED Light', { Power: '230 W' }, ['in']);
        const l2 = makeItem('l2', 'LED Light', { Power: '230 W' }, ['in']);
        const l3 = makeItem('l3', 'LED Light', { Power: '230 W' }, ['in']);

        const cMain = makeConn(source, 'out', htpn, 'in');
        const cR = makeConn(htpn, 'out1_Red Phase', l1, 'in');
        const cY = makeConn(htpn, 'out1_Yellow Phase', l2, 'in');
        const cB = makeConn(htpn, 'out1_Blue Phase', l3, 'in');

        const sheet: CanvasSheet = {
            sheetId: 's1',
            name: 'SLD',
            canvasItems: [source, htpn, l1, l2, l3],
            storedConnectors: [cMain, cR, cY, cB],
            existingLinePoints: [],
            existingConnections: [],
            scale: 1,
            viewportX: 0,
            viewportY: 0,
            undoStack: [],
            redoStack: []
        };

        new NetworkAnalyzer([sheet]).analyzeNetwork();

        // Each LED phase draw at PF 0.90 = 230 / (230 * 0.90) = 1.11 A
        const mainCurrent = parseFloat((cMain.currentValues?.['Current'] || '0').split(' ')[0]);
        expect(mainCurrent).toBeCloseTo(1.11, 1);

        // 3-phase 11.4 kW Lift at 415V, PF 0.85 => 11400 / (sqrt(3)*415*0.85) = 18.67 A (and R=Y=B=18.67 A)
        const lift = makeItem('lift', 'Lifts', { 'Capacity & Stops': '11.4 kW' }, ['in']);
        const cLift = makeConn(source, 'out', lift, 'in');
        const sheet3ph: CanvasSheet = { ...sheet, canvasItems: [source, lift], storedConnectors: [cLift] };
        new NetworkAnalyzer([sheet3ph]).analyzeNetwork();

        const liftCurr = parseFloat((cLift.currentValues?.['Current'] || '0').split(' ')[0]);
        const liftRCurr = parseFloat((cLift.currentValues?.['R_Current'] || '0').split(' ')[0]);
        expect(liftCurr).toBeCloseTo(18.67, 1);
        expect(liftRCurr).toBeCloseTo(18.67, 1);
    });

    it('validates cross-sheet Portals without false warnings and checks phase compatibility', () => {
        const pOut = makeItem('p1', 'Portal', { NetId: 'N1', Direction: 'out' }, ['in']);
        const pIn = makeItem('p2', 'Portal', { NetId: 'N1', Direction: 'in' }, ['out']);
        const spn = makeItem('spn', 'SPN DB', { Way: '2+4' }, ['in', 'out1']);
        const vtpn = makeItem('vtpn', 'VTPN', { Way: '4' }, ['in', 'out1']);

        const badConn = makeConn(spn, 'out1', vtpn, 'in');

        const s1: CanvasSheet = {
            sheetId: 's1', name: 'Sheet 1', canvasItems: [pOut, spn, vtpn], storedConnectors: [badConn],
            existingLinePoints: [], existingConnections: [], scale: 1, viewportX: 0, viewportY: 0, undoStack: [], redoStack: []
        };
        const s2: CanvasSheet = {
            sheetId: 's2', name: 'Sheet 2', canvasItems: [pIn], storedConnectors: [],
            existingLinePoints: [], existingConnections: [], scale: 1, viewportX: 0, viewportY: 0, undoStack: [], redoStack: []
        };

        const validation = DiagramContextBuilder.validateDiagram([s1, s2]);
        expect(validation.warnings.filter(w => w.includes('Portal NetId N1'))).toHaveLength(0);
        expect(validation.isValid).toBe(false);
        expect(validation.errors.some(e => e.includes('Phase incompatibility'))).toBe(true);
    });

    it('recommends cable sizes using full per-conductor current without dividing 3-phase current by sqrt(3)', () => {
        const rec1 = DiagramContextBuilder.getCableRecommendation(30, '1-phase');
        const rec3 = DiagramContextBuilder.getCableRecommendation(30, '3-phase');
        expect(rec3.minSize).toBe(rec1.minSize);
        expect(rec3.current).toBe(30);
    });

    it('aligns component catalog ids for air_circulator and changeover_switch', () => {
        expect(LAYOUT_COMPONENT_DEFINITIONS.air_circulator).toBeDefined();
        expect(LAYOUT_COMPONENT_DEFINITIONS.changeover_switch).toBeDefined();
    });

    it('flags unpowered_item branches in validateDiagram and counts Avg. 5A Switch Board load at 150 W', () => {
        const source = makeItem('src', 'Source', { Type: '1-phase', Voltage: '230 V' }, ['out']);
        const spn = makeItem('spn', 'SPN DB', { Way: '6 way (2+4)' }, ['in', 'out1', 'out2']);
        const psbFed = makeItem('psb1', 'Point Switch Board', {}, ['in', 'out1']);
        const lightFed = makeItem('l1', 'Tube Light', { Power: '18 W' }, ['in']);
        const sock5a = makeItem('s5a', 'Avg. 5A Switch Board', {}, ['in']);
        const orphanPsb = makeItem('psb2', 'Point Switch Board', {}, ['in', 'out1']);
        const orphanBulb = makeItem('b1', 'Bulb', { Power: '9 W' }, ['in']);

        const cSrcSpn = makeConn(source, 'out', spn, 'in');
        const cSpnPsb = makeConn(spn, 'out1', psbFed, 'in');
        const cSpn5a = makeConn(spn, 'out2', sock5a, 'in', { materialType: 'Wiring' });
        const cPsbL1 = makeConn(psbFed, 'out1', lightFed, 'in', { materialType: 'Wiring' });
        // Unfed downstream link (orphanPsb is not wired from SPN DB)
        const cOrphan = makeConn(orphanPsb, 'out1', orphanBulb, 'in', { materialType: 'Wiring' });

        const sheet: CanvasSheet = {
            sheetId: 's_unpowered',
            name: 'Floor 1',
            canvasItems: [source, spn, psbFed, lightFed, sock5a, orphanPsb, orphanBulb],
            storedConnectors: [cSrcSpn, cSpnPsb, cSpn5a, cPsbL1, cOrphan],
            existingLinePoints: [], existingConnections: [], scale: 1, viewportX: 0, viewportY: 0, undoStack: [], redoStack: []
        };

        new NetworkAnalyzer([sheet]).analyzeNetwork();
        const analysis = DiagramContextBuilder.getLoadAnalysis([sheet]);
        // Fed R-phase: 18 W Tube Light + 150 W Avg. 5A Switch Board = 168 W; plus 9 W unfed bulb = 177 W total
        expect(analysis.perPhase.R.power).toBeCloseTo(168, 1);
        expect(analysis.totalPower).toBeCloseTo(177, 1);
        expect(analysis.perPhase.R.items).toContain('Avg. 5A Switch Board');

        const validation = DiagramContextBuilder.validateDiagram([sheet]);
        expect(validation.isValid).toBe(false);
        expect(validation.errors.some(e => e.includes('unpowered_item') && e.includes('psb2'))).toBe(true);
        expect(validation.errors.some(e => e.includes('unpowered_item') && e.includes('b1'))).toBe(true);
        expect(validation.errors.some(e => e.includes('s5a'))).toBe(false);

        // Also flag connected loads whose analyzed phase is "Unknown"
        const unknownConn = makeConn(spn, 'out3', orphanBulb, 'in', {
            materialType: 'Wiring',
            currentValues: { Phase: 'Unknown', Current: '0 A' }
        });
        const unknownValidation = DiagramContextBuilder.validateDiagram([{
            ...sheet,
            canvasItems: [source, spn, orphanBulb],
            storedConnectors: [cSrcSpn, unknownConn]
        }]);
        expect(unknownValidation.isValid).toBe(false);
        expect(unknownValidation.errors.some(e => e.includes('unpowered_item') && e.includes('Phase "Unknown"'))).toBe(true);
    });

    it('generates distinct random-suffix shortIds, preserves Label/RoomName in SLD state, and warns on empty PSB & 0% spare ways', () => {
        expect(makeShortId('sld_comp_1797372539112_ce6ifafvb')).toBe('ce6ifafv');
        expect(makeShortId('sld_comp_1797372521211_7cia1hkoe')).toBe('7cia1hko');
        expect(makeShortId('src')).toBe('src');

        const source = makeItem('sld_comp_1_srca11111', 'Source', { Type: '1-phase', Voltage: '230 V' }, ['out']);
        const spn = makeItem('sld_comp_2_spnb22222', 'SPN DB', { Way: '6 way (2+4)', Label: 'Main SPN', RoomName: 'Foyer' }, ['in', 'out1']);
        const psb = makeItem('sld_comp_3_psbc33333', 'Point Switch Board', { Label: 'BATH-01 SB (Outside)', RoomName: 'Living' }, ['in', 'out1']);
        const unwiredGeyser = makeItem('sld_comp_4_geyd44444', 'Geyser Point', { Label: 'BATH-02 Geyser', RoomName: 'Bath-02' }, ['in']);

        const c1 = makeConn(source, 'out', spn, 'in');
        const c2 = makeConn(spn, 'out1', psb, 'in', { materialType: 'Wiring' });

        const sheet: CanvasSheet = {
            sheetId: 's_shortid',
            name: 'Ground Floor',
            canvasItems: [source, spn, psb, unwiredGeyser],
            storedConnectors: [c1, c2],
            existingLinePoints: [], existingConnections: [], scale: 1, viewportX: 0, viewportY: 0, undoStack: [], redoStack: []
        };

        const fullState = DiagramContextBuilder.getDiagramStateJson([sheet], 's_shortid', 'active');
        expect(fullState.sheets[0].items.map(i => i.shortId)).toEqual(['srca1111', 'spnb2222', 'psbc3333', 'geyd4444']);
        const spnState = fullState.sheets[0].items.find(i => i.shortId === 'spnb2222')!;
        expect(spnState.label).toBe('Main SPN');
        expect(spnState.roomName).toBe('Foyer');
        expect(spnState.freePointKeys).toEqual([]);
        expect(spnState.connectedTo.length).toBe(2);

        const unwiredOnly = DiagramContextBuilder.getDiagramStateJson([sheet], 's_shortid', 'active', { unconnectedOnly: true });
        expect(unwiredOnly.sheets[0].items.map(i => i.shortId)).toEqual(['geyd4444']);

        const val = DiagramContextBuilder.validateDiagram([sheet]);
        expect(val.errors.some(e => e.includes('Geyser Point "BATH-02 Geyser" (geyd4444) in Bath-02'))).toBe(true);
        expect(val.warnings.some(w => w.includes('empty_psb') && w.includes('"BATH-01 SB (Outside)" (psbc3333)'))).toBe(true);
        expect(val.warnings.some(w => w.includes('zero_spare_ways') && w.includes('"Main SPN" (spnb2222)'))).toBe(true);
    });
});
