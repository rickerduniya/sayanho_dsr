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
            clear: () => mem.clear()
        };
    }
    if (typeof (globalThis as any).window === 'undefined') {
        (globalThis as any).window = { location: { origin: 'http://localhost:3000' } };
    }
});

import axios from 'axios';
import { apiTracer, tracedFetch } from '../apiTracer';
import { api, clearApiPropertiesCache } from '../../services/api';

describe('apiTracer & Network Monitor tracing', () => {
    beforeEach(() => {
        apiTracer.clearTraces();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('redacts credentials on addTrace and notifies listeners on updateTrace', () => {
        let notifications = 0;
        const listener = () => { notifications += 1; };
        apiTracer.addListener(listener);

        try {
            const id = apiTracer.nextId();
            apiTracer.addTrace({
                id,
                timestamp: '2026-12-16T00:00:00.000Z',
                method: 'POST',
                url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini:generateContent?key=secret1234',
                requestHeaders: {
                    Authorization: 'Bearer super_secret_token_9999',
                    'Content-Type': 'application/json'
                },
                requestBody: { apiKey: 'raw-key', prompt: 'hello' }
            });

            expect(notifications).toBe(1);
            const afterAdd = apiTracer.getTraces()[0];
            expect(afterAdd.url).toContain('key=[redacted]');
            expect(afterAdd.requestHeaders?.Authorization).toBe('Bearer [redacted, …9999]');
            expect(afterAdd.requestBody.apiKey).toBe('[redacted]');
            expect(afterAdd.requestBody.prompt).toBe('hello');

            apiTracer.updateTrace(id, {
                duration: 42,
                responseStatus: 200,
                responseStatusText: 'OK',
                responseHeaders: { 'set-cookie': 'sid=abcde1234', 'content-type': 'application/json' },
                responseBody: { token: 'jwt_secret_value', ok: true }
            });

            expect(notifications).toBe(2);
            const afterUpdate = apiTracer.getTraces()[0];
            expect(afterUpdate.duration).toBe(42);
            expect(afterUpdate.responseStatus).toBe(200);
            expect(afterUpdate.responseHeaders?.['set-cookie']).toBe('[redacted, …1234]');
            expect(afterUpdate.responseBody.token).toBe('[redacted]');
            expect(afterUpdate.responseBody.ok).toBe(true);
            // Existing redacted request header must stay intact across updateTrace
            expect(afterUpdate.requestHeaders?.Authorization).toBe('Bearer [redacted, …9999]');
        } finally {
            apiTracer.removeListener(listener);
        }
    });

    it('records fetch traffic via tracedFetch without consuming caller response body', async () => {
        const mockPayload = { rooms: [{ id: 'r1' }] };
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(mockPayload), {
            status: 200,
            statusText: 'OK',
            headers: { 'content-type': 'application/json' }
        })));

        const res = await tracedFetch('https://example.test/predict', {
            method: 'POST',
            headers: { 'x-api-key': 'test-secret-abcd' },
            body: JSON.stringify({ file: 'plan.png' })
        });

        expect(await res.json()).toEqual(mockPayload);
        const traces = apiTracer.getTraces();
        expect(traces.length).toBe(1);
        expect(traces[0].method).toBe('POST');
        expect(traces[0].responseStatus).toBe(200);
        expect(traces[0].requestHeaders?.['x-api-key']).toBe('[redacted, …abcd]');
        expect(traces[0].responseBody).toEqual(mockPayload);
    });

    it('registers axios tracing interceptors unconditionally in services/api', async () => {
        const res = await axios.get('https://example.test/ping', {
            adapter: async (config) => ({
                data: { pong: true },
                status: 200,
                statusText: 'OK',
                headers: { 'content-type': 'application/json' },
                config
            })
        });

        expect(res.data).toEqual({ pong: true });
        const traces = apiTracer.getTraces();
        expect(traces.length).toBe(1);
        expect(traces[0].url).toBe('https://example.test/ping');
        expect(traces[0].responseStatus).toBe(200);
        expect(traces[0].responseBody).toEqual({ pong: true });
    });

    it('caches /api/properties/* and /api/items/properties promises across concurrent & repeated calls', async () => {
        clearApiPropertiesCache();
        (globalThis as any).sessionStorage.clear();

        let matCalls = 0;
        let itemCalls = 0;
        const origAdapter = axios.defaults.adapter;
        axios.defaults.adapter = async (config) => {
            const url = config.url || '';
            if (url.includes('/properties/')) {
                matCalls += 1;
                return {
                    data: { properties: [{ Conductor: 'Copper', Core: '2 Core' }], alternativeCompany1: '', alternativeCompany2: '', laying: {} },
                    status: 200, statusText: 'OK', headers: {}, config
                };
            }
            if (url.includes('/items/properties')) {
                itemCalls += 1;
                return {
                    data: { properties: [{ Way: '12 way (2+10)' }], alternativeCompany1: '', alternativeCompany2: '' },
                    status: 200, statusText: 'OK', headers: {}, config
                };
            }
            return { data: {}, status: 200, statusText: 'OK', headers: {}, config };
        };

        try {
            const [m1, m2, m3] = await Promise.all([
                api.getMaterialProperties('Cable'),
                api.getMaterialProperties('Cable'),
                api.getMaterialProperties('Cable')
            ]);
            const m4 = await api.getMaterialProperties('Cable');
            expect(matCalls).toBe(1);
            expect(m1.properties[0].Core).toBe('2 Core');
            expect(m4).toEqual(m2);

            const [i1, i2] = await Promise.all([
                api.getItemProperties('SPN DB', 2),
                api.getItemProperties('SPN DB', 2)
            ]);
            const i3 = await api.getItemProperties('SPN DB', 2);
            expect(itemCalls).toBe(1);
            expect(i1.properties[0].Way).toBe('12 way (2+10)');
            expect(i3).toEqual(i2);
        } finally {
            axios.defaults.adapter = origAdapter;
            clearApiPropertiesCache();
        }
    });
});
