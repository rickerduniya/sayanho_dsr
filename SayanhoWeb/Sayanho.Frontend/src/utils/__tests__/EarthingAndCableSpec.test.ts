import { describe, expect, it, vi } from 'vitest';
import type { CanvasItem, Connector } from '../../types';

vi.hoisted(() => {
    const store = new Map<string, string>();
    if (typeof (globalThis as any).localStorage === 'undefined') {
        (globalThis as any).localStorage = {
            getItem: (k: string) => store.get(k) ?? null,
            setItem: (k: string, v: string) => { store.set(k, String(v)); },
            removeItem: (k: string) => { store.delete(k); },
            clear: () => { store.clear(); }
        };
    }
    if (typeof (globalThis as any).alert === 'undefined') {
        (globalThis as any).alert = () => {};
    }
});

import { formatConnectorSpecText } from '../ConnectorUtils';
import { calculateGeometry } from '../GeometryCalculator';
import { DefaultRulesEngine } from '../DefaultRulesEngine';
import { useStore } from '../../store/useStore';
import {
    allowsMultipleEarthConnections,
    isEarthingConnector,
    isEarthingPort,
    normalizeEarthingDirection,
    validateConnectionPhase
} from '../PhaseCompatibility';

const makeItem = (name: string, props: Record<string, string> = {}, outgoing: Record<string, string>[] = []): CanvasItem => ({
    uniqueID: `${name.toLowerCase().replace(/\s+/g, '_')}_1`,
    name,
    position: { x: 0, y: 0 },
    size: { width: 100, height: 100 },
    connectionPoints: {},
    properties: [props],
    alternativeCompany1: '',
    alternativeCompany2: '',
    locked: false,
    idPoints: {},
    incomer: {},
    outgoing,
    accessories: []
});

describe('Cable Spec Formatting & Earthing Conductor Spec', () => {
    it('omits "1.1 kV LT" from normal LT cable labels and always displays Size', () => {
        const cableConn: Connector = {
            sourceItem: makeItem('VTPN'),
            sourcePointKey: 'out1',
            targetItem: makeItem('HTPN'),
            targetPointKey: 'in',
            materialType: 'Cable',
            properties: {
                Conductor: 'Aluminium',
                Armoured: 'Armoured',
                'Voltage Grade': '1.1 kV LT',
                Core: '4 Core',
                Size: '25 sq.mm.',
                Company: 'Havells'
            }
        };

        const text = formatConnectorSpecText(cableConn);
        expect(text).toBe('Al,Ar,4 C,25 sq.mm., Cable');
        expect(text).not.toMatch(/1\.1\s*kV|LT/i);
    });

    it('preserves HV voltage grade (11 kV) along with Core and Size on HT feeders', () => {
        const hvConn: Connector = {
            sourceItem: makeItem('VCB Panel'),
            sourcePointKey: 'out1',
            targetItem: makeItem('Transformer'),
            targetPointKey: 'in',
            materialType: 'Cable',
            properties: {
                Conductor: 'Aluminium',
                Armoured: 'Armoured',
                'Voltage Grade': '11 kV (E)',
                Core: '3 Core',
                Size: '185 sq.mm.'
            }
        };

        const text = formatConnectorSpecText(hvConn);
        expect(text).toBe('Al,Ar,11 kV (E),3 C,185 sq.mm., Cable');
    });

    it('formats System (Neutral) and Body (Protective) Earthing labels clearly', () => {
        const bodyConn: Connector = {
            sourceItem: makeItem('VCB Panel'),
            sourcePointKey: 'earth_left',
            targetItem: makeItem('Earth Busbar'),
            targetPointKey: 'earth_tap1',
            materialType: 'Earthing',
            properties: {
                Type: 'Surface / Recess Earth Strip (GI)',
                'Size / Spec': '25x5 mm GI Strip',
                'Earthing Role': 'Body Earthing (Protective)'
            }
        };
        const neutralConn: Connector = {
            sourceItem: makeItem('Transformer'),
            sourcePointKey: 'earth_neutral',
            targetItem: makeItem('Earthing'),
            targetPointKey: 'in',
            materialType: 'Earthing',
            properties: {
                Type: 'Surface / Recess Earth Strip (Copper)',
                'Size / Spec': '25x5 mm Copper Strip',
                'Earthing Role': 'System Earthing (Neutral)'
            }
        };

        expect(formatConnectorSpecText(bodyConn)).toBe('25x5 mm GI Strip, Earth');
        expect(formatConnectorSpecText(neutralConn)).toBe('25x5 mm Copper Strip, Sys Earth');
        expect(isEarthingConnector(bodyConn)).toBe(true);
        expect(isEarthingConnector(neutralConn)).toBe(true);
    });
});

describe('CPWD Body & System Earthing Ports and Geometry', () => {
    it('adds left-center and right-center body earthing terminals across VCB, panels, switches, and DBs', () => {
        const staticNames = [
            'VCB Panel', 'Transformer', 'DG Set', 'Main Switch', 'Change Over Switch',
            'APFC Panel', 'UPS', 'Rising Mains', 'Earthing', 'Earth Busbar'
        ];
        for (const name of staticNames) {
            const geom = DefaultRulesEngine.getItemGeometry(name);
            expect(geom, `Missing geometry for ${name}`).toBeDefined();
            const hMid = Math.round(geom!.size.height / 2);
            expect(geom!.connectionPoints.earth_left).toEqual({ x: 0, y: hMid });
            expect(geom!.connectionPoints.earth_right).toEqual({ x: geom!.size.width, y: hMid });
        }

        // System Neutral Earthing ports on Transformer and DG Set
        expect(DefaultRulesEngine.getItemGeometry('Transformer')!.connectionPoints.earth_neutral).toBeDefined();
        expect(DefaultRulesEngine.getItemGeometry('DG Set')!.connectionPoints.earth_neutral).toBeDefined();
    });

    it('calculates dynamic earth_left / earth_right on DBs, Busbar Chamber, LT Cubical Panel, and Earth Busbar', () => {
        for (const dbName of ['HTPN', 'VTPN', 'SPN DB']) {
            const geom = calculateGeometry(makeItem(dbName, { Way: dbName === 'SPN DB' ? '6 way (2+4)' : '4 way (4+12)' }));
            expect(geom).not.toBeNull();
            const hMid = Math.round(geom!.size.height / 2);
            expect(geom!.connectionPoints.earth_left).toEqual({ x: 0, y: hMid });
            expect(geom!.connectionPoints.earth_right).toEqual({ x: geom!.size.width, y: hMid });
        }

        const ltPanel = makeItem('LT Cubical Panel', { 'Incomer Count': '1', 'Cable Alley': 'Both' }, [
            { Section: '1', Type: 'MCCB', 'Current Rating': '100 A', Pole: 'TP' }
        ]);
        const ltGeom = calculateGeometry(ltPanel);
        expect(ltGeom!.connectionPoints.earth_left).toEqual({ x: 0, y: Math.round(ltGeom!.size.height / 2) });
        expect(ltGeom!.connectionPoints.earth_right).toEqual({ x: ltGeom!.size.width, y: Math.round(ltGeom!.size.height / 2) });

        const earthBus = calculateGeometry(makeItem('Earth Busbar', { Length: '1', Taps: '6' }));
        expect(earthBus!.size).toEqual({ width: 240, height: 60 });
        expect(earthBus!.connectionPoints.earth_tap1).toEqual({ x: 30, y: 0 });
        expect(earthBus!.connectionPoints.earth_tap6).toEqual({ x: 210, y: 0 });
        expect(earthBus!.connectionPoints.earth_out1).toEqual({ x: 60, y: 60 });
        expect(earthBus!.connectionPoints.earth_out2).toEqual({ x: 180, y: 60 });
    });

    it('isolates earthing ports from live power ports and normalizes Equipment -> Earth Busbar -> Earthing direction', () => {
        const tx = makeItem('Transformer');
        const vcb = makeItem('VCB Panel');
        const htpn = makeItem('HTPN');
        const spn = makeItem('SPN DB');
        const bus = makeItem('Earth Busbar');
        const pit = makeItem('Earthing');
        const lps = makeItem('Lightning Conductor');

        // Valid earthing paths (neutral, direct body, via busbar, loop, LPS)
        expect(validateConnectionPhase(tx, 'earth_neutral', pit, 'in').ok).toBe(true);
        expect(validateConnectionPhase(vcb, 'earth_left', bus, 'earth_tap1').ok).toBe(true);
        expect(validateConnectionPhase(htpn, 'earth_right', spn, 'earth_left').ok).toBe(true);
        expect(validateConnectionPhase(bus, 'earth_out1', pit, 'in').ok).toBe(true);
        expect(validateConnectionPhase(lps, 'out', pit, 'in').ok).toBe(true);

        // Reject mixing earthing port with live power ports
        expect(validateConnectionPhase(vcb, 'earth_left', spn, 'in').ok).toBe(false);
        expect(validateConnectionPhase(tx, 'out', pit, 'in').ok).toBe(false);

        // Direction normalization regardless of user click order
        const norm1 = normalizeEarthingDirection({ item: pit, pointKey: 'in' }, { item: tx, pointKey: 'earth_neutral' });
        expect(norm1.source.item.name).toBe('Transformer');
        expect(norm1.target.item.name).toBe('Earthing');

        const norm2 = normalizeEarthingDirection({ item: bus, pointKey: 'earth_tap2' }, { item: spn, pointKey: 'earth_right' });
        expect(norm2.source.item.name).toBe('SPN DB');
        expect(norm2.target.item.name).toBe('Earth Busbar');

        // Multi-termination permission on pits and busbar rails
        expect(isEarthingPort(vcb, 'earth_left')).toBe(true);
        expect(allowsMultipleEarthConnections(pit, 'in')).toBe(true);
        expect(allowsMultipleEarthConnections(bus, 'earth_out1')).toBe(true);
        expect(allowsMultipleEarthConnections(spn, 'in')).toBe(false);
    });

    it('persists earthing connectors in useStore.addConnector even when ports are earth_left / earth_neutral / earth_tap*', () => {
        const tx = {
            ...makeItem('Transformer'),
            uniqueID: 'tx_store_1',
            connectionPoints: { in: { x: 70, y: 0 }, out: { x: 70, y: 140 }, earth_left: { x: 0, y: 70 }, earth_right: { x: 140, y: 70 }, earth_neutral: { x: 140, y: 108 } }
        };
        const bus = {
            ...makeItem('Earth Busbar'),
            uniqueID: 'bus_store_1',
            connectionPoints: { earth_tap1: { x: 30, y: 0 }, earth_out1: { x: 60, y: 60 }, earth_left: { x: 0, y: 30 }, earth_right: { x: 240, y: 30 } }
        };
        const pit = {
            ...makeItem('Earthing'),
            uniqueID: 'pit_store_1',
            connectionPoints: { in: { x: 30, y: 0 }, earth_left: { x: 0, y: 35 }, earth_right: { x: 60, y: 35 } }
        };
        const spn = {
            ...makeItem('SPN DB'),
            uniqueID: 'spn_store_1',
            connectionPoints: { in: { x: 50, y: 0 }, earth_left: { x: 0, y: 50 }, earth_right: { x: 100, y: 50 } }
        };

        useStore.setState({
            sheets: [{
                sheetId: 'sheet_earth_test',
                name: 'Earth Test',
                canvasItems: [tx, bus, pit, spn],
                storedConnectors: [],
                existingLinePoints: [],
                existingConnections: [],
                scale: 1,
                viewportX: 0,
                viewportY: 0,
                undoStack: [],
                redoStack: []
            }],
            activeSheetId: 'sheet_earth_test'
        });

        const store = useStore.getState();
        // Neutral click clicked pit -> tx should normalize to tx -> pit and persist
        store.addConnector({
            sourceItem: pit,
            sourcePointKey: 'in',
            targetItem: tx,
            targetPointKey: 'earth_neutral',
            materialType: 'Earthing',
            properties: { Type: 'Surface / Recess Earth Strip (Copper)', 'Size / Spec': '25x5 mm Copper Strip' },
            currentValues: { Current: '0 A', R_Current: '0 A', Y_Current: '0 A', B_Current: '0 A', Phase: '' },
            alternativeCompany1: '',
            alternativeCompany2: '',
            laying: {},
            accessories: [],
            length: 5
        });
        // Body earth tx -> bus -> pit
        store.addConnector({
            sourceItem: tx,
            sourcePointKey: 'earth_left',
            targetItem: bus,
            targetPointKey: 'earth_tap1',
            materialType: 'Earthing',
            properties: { Type: 'Surface / Recess Earth Strip (GI)', 'Size / Spec': '25x5 mm GI Strip' },
            currentValues: { Current: '0 A', R_Current: '0 A', Y_Current: '0 A', B_Current: '0 A', Phase: '' },
            alternativeCompany1: '',
            alternativeCompany2: '',
            laying: {},
            accessories: [],
            length: 5
        });
        // Mixed power/earth should be blocked
        store.addConnector({
            sourceItem: tx,
            sourcePointKey: 'earth_right',
            targetItem: spn,
            targetPointKey: 'in',
            materialType: 'Earthing',
            properties: {},
            currentValues: { Current: '0 A', R_Current: '0 A', Y_Current: '0 A', B_Current: '0 A', Phase: '' },
            alternativeCompany1: '',
            alternativeCompany2: '',
            laying: {},
            accessories: [],
            length: 5
        });

        const stored = useStore.getState().getCurrentSheet()!.storedConnectors;
        expect(stored).toHaveLength(2);
        expect(stored[0].sourceItem.uniqueID).toBe('tx_store_1');
        expect(stored[0].targetItem.uniqueID).toBe('pit_store_1');
        expect(stored[0].materialType).toBe('Earthing');
        expect(stored[1].sourceItem.uniqueID).toBe('tx_store_1');
        expect(stored[1].targetItem.uniqueID).toBe('bus_store_1');
    });
});
