import { describe, expect, it } from 'vitest';
import type { CanvasItem } from '../../types';
import { validateConnectionPhase } from '../PhaseCompatibility';

const makeItem = (name: string, props: Record<string, string> = {}): CanvasItem => ({
    uniqueID: `${name.toLowerCase().replace(/\s+/g, '_')}_1`,
    name,
    position: { x: 0, y: 0 },
    size: { width: 100, height: 100 },
    connectionPoints: { in: { x: 50, y: 0 }, out: { x: 50, y: 100 } },
    properties: [props],
    alternativeCompany1: '',
    alternativeCompany2: '',
    locked: false,
    idPoints: {},
    incomer: {},
    outgoing: [],
    accessories: []
});

describe('PhaseCompatibility', () => {
    it('allows 3-phase Source -> Transformer -> VTPN -> HTPN -> SPN DB chain', () => {
        const source = makeItem('Source', { Type: '3-phase', Voltage: '415 V' });
        const vcb = makeItem('VCB Panel', { 'Voltage & Rating': '11 kV 800A' });
        const tx = makeItem('Transformer', { Capacity: '250 kVA' });
        const vtpn = makeItem('VTPN', { Way: '4 way (4+12)' });
        const htpn = makeItem('HTPN', { Way: '4 way (4+12)' });
        const spn = makeItem('SPN DB', { Way: '6 way (2+4)' });

        expect(validateConnectionPhase(source, 'out', tx, 'in').ok).toBe(true);
        expect(validateConnectionPhase(vcb, 'out1', tx, 'in').ok).toBe(true);
        expect(validateConnectionPhase(tx, 'out', vtpn, 'in').ok).toBe(true);
        expect(validateConnectionPhase(vtpn, 'out1', htpn, 'in').ok).toBe(true);
        expect(validateConnectionPhase(htpn, 'out1_Red Phase', spn, 'in').ok).toBe(true);
    });

    it('rejects single-phase Source into 3-phase Transformer and 3-phase VTPN into SPN DB', () => {
        const singleSource = makeItem('Source', { Type: '1-phase', Voltage: '230 V' });
        const tx = makeItem('Transformer');
        const vtpn = makeItem('VTPN');
        const spn = makeItem('SPN DB');

        expect(validateConnectionPhase(singleSource, 'out', tx, 'in').ok).toBe(false);
        expect(validateConnectionPhase(vtpn, 'out1', spn, 'in').ok).toBe(false);
    });

    it('checks MCCB and RCCB pole phase compatibility dynamically', () => {
        const mccbTp = makeItem('MCCB', { Pole: 'TP' });
        const rccb4p = makeItem('RCCB', { Pole: '4P' });
        const rccb2p = makeItem('RCCB', { Pole: '2P' });
        const vtpn = makeItem('VTPN');
        const spn = makeItem('SPN DB');

        expect(validateConnectionPhase(mccbTp, 'out', vtpn, 'in').ok).toBe(true);
        expect(validateConnectionPhase(rccb4p, 'out', vtpn, 'in').ok).toBe(true);
        expect(validateConnectionPhase(rccb2p, 'out', spn, 'in').ok).toBe(true);
        expect(validateConnectionPhase(rccb2p, 'out', vtpn, 'in').ok).toBe(false);
    });

    it('validates new CPWD DSR equipment phase rules (DG Set, APFC Panel, UPS, Lifts, Infrastructure)', () => {
        const dgSet = makeItem('DG Set', { Capacity: '125 kVA' });
        const changeOver = makeItem('Change Over Switch', { Voltage: '415V TPN' });
        const apfc = makeItem('APFC Panel', { Capacity: '50 kVAR' });
        const lift = makeItem('Lifts', { Power: '11000 W' });
        const ups1to1 = makeItem('UPS', { 'Phase Configuration': '1-Ph In / 1-Ph Out Online UPS' });
        const ups3to1 = makeItem('UPS', { 'Phase Configuration': '3-Ph In / 1-Ph Out Online UPS' });
        const ups3to3 = makeItem('UPS', { 'Phase Configuration': '3-Ph In / 3-Ph Out Modular Online UPS' });
        const vtpn = makeItem('VTPN');
        const htpn = makeItem('HTPN');
        const spn = makeItem('SPN DB');
        const tray = makeItem('Cable Tray');
        const lps = makeItem('Lightning Conductor');
        const pole = makeItem('Pole Erection');

        // 3-phase equipment & DG Set
        expect(validateConnectionPhase(dgSet, 'out', changeOver, 'in2').ok).toBe(true);
        expect(validateConnectionPhase(vtpn, 'out1', apfc, 'in').ok).toBe(true);
        expect(validateConnectionPhase(vtpn, 'out1', lift, 'in').ok).toBe(true);
        expect(validateConnectionPhase(htpn, 'out1_Red Phase', apfc, 'in').ok).toBe(false);
        expect(validateConnectionPhase(htpn, 'out1_Red Phase', lift, 'in').ok).toBe(false);

        // UPS 1-Ph vs 3-Ph dynamic rules
        expect(validateConnectionPhase(htpn, 'out1_Red Phase', ups1to1, 'in').ok).toBe(true);
        expect(validateConnectionPhase(ups1to1, 'out', spn, 'in').ok).toBe(true);
        expect(validateConnectionPhase(ups1to1, 'out', vtpn, 'in').ok).toBe(false);
        expect(validateConnectionPhase(vtpn, 'out1', ups3to1, 'in').ok).toBe(true);
        expect(validateConnectionPhase(ups3to1, 'out', spn, 'in').ok).toBe(true);
        expect(validateConnectionPhase(vtpn, 'out1', ups3to3, 'in').ok).toBe(true);
        expect(validateConnectionPhase(ups3to3, 'out', vtpn, 'in').ok).toBe(true);

        // Phase-agnostic infrastructure
        expect(validateConnectionPhase(vtpn, 'out1', tray, 'in').ok).toBe(true);
        expect(validateConnectionPhase(lps, 'out', pole, 'in').ok).toBe(true);

        // Earthing terminals isolate from live power ports
        const earthPit = makeItem('Earthing');
        const earthBus = makeItem('Earth Busbar');
        expect(validateConnectionPhase(dgSet, 'earth_neutral', earthPit, 'in').ok).toBe(true);
        expect(validateConnectionPhase(vtpn, 'earth_left', earthBus, 'earth_tap1').ok).toBe(true);
        expect(validateConnectionPhase(vtpn, 'earth_left', spn, 'in').ok).toBe(false);
    });

    it('blocks Point Switch Board and same-tier DB cascading', () => {
        const psb1 = makeItem('Point Switch Board');
        const psb2 = makeItem('Point Switch Board');
        const spn1 = makeItem('SPN DB', { Way: '6 way (2+4)' });
        const spn2 = makeItem('SPN DB', { Way: '6 way (2+4)' });
        const htpn1 = makeItem('HTPN', { Way: '4 way (4+12)' });
        const htpn2 = makeItem('HTPN', { Way: '4 way (4+12)' });
        const vtpn1 = makeItem('VTPN', { Way: '4 way (4+12)' });
        const vtpn2 = makeItem('VTPN', { Way: '4 way (4+12)' });

        const psbCheck = validateConnectionPhase(psb1, 'out1', psb2, 'in');
        expect(psbCheck.ok).toBe(false);
        expect(psbCheck.error).toContain('Point Switch Board cannot feed another Point Switch Board');
        expect(validateConnectionPhase(spn1, 'out1', spn2, 'in').ok).toBe(false);
        expect(validateConnectionPhase(htpn1, 'out1_Red Phase', htpn2, 'in').ok).toBe(false);
        expect(validateConnectionPhase(vtpn1, 'out1', vtpn2, 'in').ok).toBe(false);
    });
});
