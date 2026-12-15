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

import { normalizeSldOperation, isNormalizeError, prepareSldBatchOperations } from '../sldOperations';
import { validateSldItemPropertyKeys } from '../../services/ChatService';
import { AgentController } from '../AgentController';

const CONNECT = {
    sourceItemId: 'a',
    sourcePointKey: 'out1',
    targetItemId: 'b',
    targetPointKey: 'in',
    materialType: 'Wiring'
};

describe('normalizeSldOperation', () => {
    it('accepts the nested args shape', () => {
        const r = normalizeSldOperation({ tool: 'connect_items', args: CONNECT });
        expect(isNormalizeError(r)).toBe(false);
        if (isNormalizeError(r)) return;
        expect(r.tool).toBe('connect_items');
        expect(r.args).toEqual(CONNECT);
    });

    it('accepts the params shape the agent actually tried first', () => {
        // Verbatim from the observed run — this shape silently produced an
        // empty-argument call and failed with a message about the payload.
        const r = normalizeSldOperation({
            tool: 'add_item_to_diagram',
            params: { itemName: 'Source', x: 700, y: 20 }
        });
        expect(isNormalizeError(r)).toBe(false);
        if (isNormalizeError(r)) return;
        expect(r.args).toEqual({ itemName: 'Source', x: 700, y: 20 });
    });

    it('accepts the flat shape the agent tried second', () => {
        const r = normalizeSldOperation({ tool: 'add_item_to_diagram', itemName: 'HTPN', x: 700, y: 120 });
        expect(isNormalizeError(r)).toBe(false);
        if (isNormalizeError(r)) return;
        expect(r.args).toEqual({ itemName: 'HTPN', x: 700, y: 120 });
    });

    it('accepts "arguments" and "parameters" as containers', () => {
        for (const key of ['arguments', 'parameters']) {
            const r = normalizeSldOperation({ tool: 'connect_items', [key]: CONNECT });
            expect(isNormalizeError(r)).toBe(false);
            if (isNormalizeError(r)) continue;
            expect(r.args).toEqual(CONNECT);
        }
    });

    it('reads the tool name from name or type as well as tool', () => {
        for (const key of ['tool', 'name', 'type']) {
            const r = normalizeSldOperation({ [key]: 'auto_arrange' });
            expect(isNormalizeError(r)).toBe(false);
            if (isNormalizeError(r)) continue;
            expect(r.tool).toBe('auto_arrange');
        }
    });

    it('does not leak wrapper keys into the arguments', () => {
        const r = normalizeSldOperation({ tool: 'set_item_properties', itemId: 'x', properties: { Way: '2+10 way' } });
        expect(isNormalizeError(r)).toBe(false);
        if (isNormalizeError(r)) return;
        expect(r.args).not.toHaveProperty('tool');
        expect(r.args).toEqual({ itemId: 'x', properties: { Way: '2+10 way' } });
    });

    it('rejects a missing tool name with an actionable message', () => {
        const r = normalizeSldOperation({ itemName: 'Source' });
        expect(isNormalizeError(r)).toBe(true);
        if (!isNormalizeError(r)) return;
        expect(r.error).toContain('"tool"');
    });

    it('rejects nesting', () => {
        const r = normalizeSldOperation({ tool: 'apply_sld_operations', operations: [] });
        expect(isNormalizeError(r)).toBe(true);
    });

    it('rejects non-objects', () => {
        expect(isNormalizeError(normalizeSldOperation(null))).toBe(true);
        expect(isNormalizeError(normalizeSldOperation('connect_items'))).toBe(true);
        expect(isNormalizeError(normalizeSldOperation([{ tool: 'x' }]))).toBe(true);
    });

    it('treats an array-valued args container as flat arguments', () => {
        const r = normalizeSldOperation({ tool: 'auto_arrange', args: ['nonsense'] });
        expect(isNormalizeError(r)).toBe(false);
        if (isNormalizeError(r)) return;
        expect(r.args).toEqual({});
    });
});

describe('prepareSldBatchOperations & property key validation & telemetry', () => {
    it('sorts contiguous index-based delete_connector operations descending while preserving tuple deletes and order', () => {
        const prepared = prepareSldBatchOperations([
            { tool: 'set_item_properties', itemId: 'spn1', properties: { Way: '12 way (2+10)' } },
            { tool: 'delete_connector', connectorIndex: 1 },
            { tool: 'delete_connector', connectorIndex: 5 },
            { tool: 'delete_connector', connectorIndex: 2 },
            { tool: 'delete_connector', sourceItemId: 'a', sourcePointKey: 'out1', targetItemId: 'b' },
            { tool: 'connect_items', ...CONNECT }
        ]);

        expect(prepared.every(p => p.ok)).toBe(true);
        const tools = prepared.map(p => (p.ok ? p.op.tool : 'err'));
        expect(tools).toEqual([
            'set_item_properties',
            'delete_connector',
            'delete_connector',
            'delete_connector',
            'delete_connector',
            'connect_items'
        ]);
        const indices = prepared.slice(1, 4).map(p => (p.ok ? p.op.args.connectorIndex : -1));
        expect(indices).toEqual([5, 2, 1]);
    });

    it('rejects unknown "Ways" typo on SPN DB and allows valid Way/Company keys', () => {
        const dbRows = [{ Item: 'SPN DB', Way: '12 way (2+10)', Company: 'CPWD Approved Make', Rate: '2871', GS: 'DSR 2025: 2.3.3' }];
        const err = validateSldItemPropertyKeys('SPN DB', { Ways: '2+10' }, { Way: '6 way (2+4)' }, dbRows);
        expect(err).toContain("Unknown property 'Ways' for SPN DB");
        expect(err).toContain('Way');

        expect(validateSldItemPropertyKeys('SPN DB', { Way: '12 way (2+10)' }, { Way: '6 way (2+4)' }, dbRows)).toBeNull();
    });

    it('records failed actions accurately in AgentController when failedCount > 0 or success === false', async () => {
        const ctrl = new AgentController();
        ctrl.beginRun('test');
        const hooks = ctrl.createHooks();

        await hooks.beforeToolCall('layout_place_components', { components: [] });
        hooks.afterToolCall('layout_place_components', { success: false, placedCount: 1, failedCount: 1, failed: [{ error: 'Unknown key(s): xunit' }] });

        await hooks.beforeToolCall('validate_diagram', {});
        hooks.afterToolCall('validate_diagram', { isValid: true, errors: [], warnings: [] });

        const events = ctrl.getSnapshot().events.filter(e => e.kind === 'tool');
        expect(events[0].ok).toBe(false);
        expect(events[1].ok).toBe(true);
    });
});
