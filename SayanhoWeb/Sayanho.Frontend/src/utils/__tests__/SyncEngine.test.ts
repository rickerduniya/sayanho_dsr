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

import { findUpstreamDB } from '../SyncEngine';
import { FloorPlan, LayoutComponent } from '../../types/layout';

const makeComp = (
    id: string,
    type: LayoutComponent['type'],
    x: number,
    y: number,
    roomId?: string
): LayoutComponent => ({
    id,
    type,
    position: { x, y },
    rotation: 0,
    properties: {},
    roomId
});

const basePlan = (components: LayoutComponent[]): FloorPlan => ({
    id: 'plan_sync_test',
    name: 'Sync Test',
    width: 500,
    height: 400,
    pixelsPerMeter: 50,
    isScaleCalibrated: true,
    walls: [],
    rooms: [],
    doors: [],
    windows: [],
    stairs: [],
    components,
    connections: [],
    viewportX: 0,
    viewportY: 0,
    scale: 1
});

describe('SyncEngine discipline-aware upstream DB discovery (Sprint 3)', () => {
    it('routes lighting loads to the same-room switchboard/DB rather than self or higher tiers', () => {
        const ltPanel = makeComp('lt1', 'lt_cubical_panel', 20, 20);
        const spn = makeComp('spn1', 'spn_db', 50, 50, 'r1');
        const sb = makeComp('sb1', 'point_switch_board', 80, 80, 'r1');
        const panel2x2 = makeComp('led1', 'led_panel_2x2', 150, 120, 'r1');
        const facp = makeComp('facp1', 'facp', 60, 60, 'r1');

        const plan = basePlan([ltPanel, spn, sb, panel2x2, facp]);

        // Switchboard is level 6 < led_panel_2x2 (level 7); should pick sb1 over spn1 and never facp1
        expect(findUpstreamDB(panel2x2, plan)?.id).toBe('sb1');
        // SPN DB (level 5) picks lt_cubical_panel (level 4), not itself
        expect(findUpstreamDB(spn, plan)?.id).toBe('lt1');
    });

    it('routes fire alarm detectors strictly to FACP and isolates earthing pits', () => {
        const spn = makeComp('spn1', 'spn_db', 50, 50, 'r1');
        const facp = makeComp('facp1', 'facp', 300, 300, 'r2');
        const smoke = makeComp('sd1', 'smoke_detector', 60, 60, 'r1');
        const earthPit = makeComp('ep1', 'earthing_station', 400, 350);

        const plan = basePlan([spn, facp, smoke, earthPit]);

        // Even though SPN DB is closer & in the same room r1, smoke_detector belongs to fire_alarm -> FACP
        expect(findUpstreamDB(smoke, plan)?.id).toBe('facp1');
        // Earthing pit stays standalone (Earthing & LPS secondary branch)
        expect(findUpstreamDB(earthPit, plan)).toBeNull();
    });
});
