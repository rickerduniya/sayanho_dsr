import axios from 'axios';
import { CanvasSheet, ItemData } from '../types';
import { apiTracer } from '../utils/apiTracer';
import { useStore } from '../store/useStore';
import { stripSheetsForApi, compressPayload, logPayloadStats, filterTextBoxesFromSheets } from '../utils/payloadUtils';

import { CacheService } from './CacheService';
import { API_URL, AUTH_TOKEN_KEY } from '../config/api';
import { serverWake } from './serverWakeService';

// Debug console logging for API (development only).
// Network Monitor tracing via apiTracer stays enabled in all builds (credentials
// are redacted inside apiTracer before storage).
const DEBUG = import.meta.env.DEV;

/**
 * Is this request going to our own backend?
 *
 * The interceptors below are registered on the axios *global* default, so they
 * see every axios call in the app — including third-party LLM calls to
 * OpenRouter, Groq, Mistral, B.AI and OrcaRouter. (Z.ai chat is relayed
 * through our own backend proxy, so those requests are scoped as backend
 * requests below — which is what we want: the session header is harmless
 * there and backend outages correctly escalate.) Three things must therefore
 * be scoped:
 *
 *  1. The Sayanho session token. Attaching it to a third-party host leaks the
 *     token AND overwrites that provider's own Authorization header, which made
 *     every OpenRouter/Groq/Mistral/B.AI request fail with 401 "Missing
 *     Authentication header". Gemini was unaffected only because it passes its
 *     key as a query parameter.
 *  2. Keep-alive activity. An LLM response says nothing about whether our
 *     backend is awake, so it must not reset the idle timer.
 *  3. Cold-start escalation. A failed LLM call must not pop the
 *     "Waking up server" banner for a backend that is perfectly healthy.
 *
 * Relative URLs are ours by definition (the Vite dev proxy and production both
 * serve /api from the same origin).
 */
const isOwnBackendRequest = (url?: string): boolean => {
    const target = (url || '').trim();
    if (!target) return true;
    if (!/^https?:\/\//i.test(target)) return true;

    try {
        const requestOrigin = new URL(target).origin;
        // API_URL may be absolute (dev, and the Render deployment) or relative.
        const apiOrigin = /^https?:\/\//i.test(API_URL)
            ? new URL(API_URL).origin
            : window.location.origin;
        return requestOrigin === apiOrigin;
    } catch {
        return false;
    }
};

// Auth + wake-up tracking. Registered unconditionally: these are required for
// the app to work, unlike the tracing interceptors below which are debug-only.
axios.interceptors.request.use((config) => {
    if (!isOwnBackendRequest(config.url)) return config;

    const token = sessionStorage.getItem(AUTH_TOKEN_KEY);
    if (token) {
        config.headers = config.headers ?? {};
        (config.headers as any).Authorization = `Bearer ${token}`;
    }
    return config;
});

axios.interceptors.response.use(
    (response) => {
        // A real response means the instance is up. Resets the keep-alive idle
        // timer so we only ping when the app is genuinely quiet.
        if (isOwnBackendRequest(response.config?.url)) {
            serverWake.noteActivity();
        }
        return response;
    },
    (error) => {
        if (!isOwnBackendRequest(error.config?.url)) {
            return Promise.reject(error);
        }

        // No `response` means the request never reached the app: the instance
        // was most likely suspended again. Surface the wake-up UI instead of
        // letting the user see a bare failure.
        if (!error.response) {
            serverWake.noteTransportFailure();
        } else {
            serverWake.noteActivity();
        }
        return Promise.reject(error);
    }
);

axios.interceptors.request.use((config) => {
    const rid = apiTracer.nextId();
    const startTime = performance.now();
    (config as any).metadata = { start: startTime, rid };
    const method = (config.method || 'GET').toUpperCase();
    const url = config.url || '';
    const tracePayload = (config as any).tracePayload; // Check for uncompressed payload for tracing
    const body = config.data;
    const size = body instanceof Blob
        ? `blob(${body.size})`
        : (typeof body === 'string' ? `${body.length} chars` : (body ? 'json' : ''));
    if (DEBUG) {
        console.log(`[API][REQ ${rid}] ${method} ${url}`, { params: config.params, size, body: body instanceof Blob ? undefined : body });
    }

    // Add trace entry for request
    apiTracer.addTrace({
        id: rid,
        timestamp: new Date().toISOString(),
        method,
        url,
        requestHeaders: config.headers as Record<string, string>,
        requestBody: tracePayload || (body instanceof Blob ? `[Blob: ${body.size} bytes]` : body),
        requestParams: config.params
    });

    return config;
});

axios.interceptors.response.use(
    (response) => {
        const meta = (response.config as any).metadata || { start: performance.now(), rid: null };
        const dur = Math.round(performance.now() - meta.start);
        const rid = meta.rid;
        const isBlob = response.request?.responseType === 'blob' || response.data instanceof Blob;
        if (DEBUG) {
            console.log(`[API][RES ${rid}] ${response.status} ${response.statusText} in ${dur}ms`, {
                url: response.config.url,
                data: isBlob ? `blob(${(response.data as Blob)?.size ?? '?'} bytes)` : response.data
            });
        }

        if (typeof rid === 'number') {
            apiTracer.updateTrace(rid, {
                duration: dur,
                responseStatus: response.status,
                responseStatusText: response.statusText,
                responseHeaders: response.headers as Record<string, string>,
                responseBody: isBlob
                    ? `[Blob: ${(response.data as Blob)?.size ?? '?'} bytes, type: ${(response.data as Blob)?.type ?? 'unknown'}]`
                    : response.data
            });
        }

        return response;
    },
    (error) => {
        const cfg = error.config || {};
        const meta = (cfg as any).metadata || { start: performance.now(), rid: null };
        const dur = Math.round(performance.now() - meta.start);
        const rid = meta.rid;
        if (DEBUG) {
            console.warn(`[API][ERR ${rid}] in ${dur}ms`, {
                url: cfg.url,
                method: cfg.method,
                message: error.message,
                status: error.response?.status
            });
        }

        if (typeof rid === 'number') {
            apiTracer.updateTrace(rid, {
                duration: dur,
                error: error.message,
                ...(error.response ? {
                    responseStatus: error.response.status,
                    responseStatusText: error.response.statusText,
                    responseHeaders: error.response.headers as Record<string, string>,
                    responseBody: error.response.data
                } : {})
            });
        }

        return Promise.reject(error);
    }
);

const stableStringify = (value: any): string => {
    if (value === null || value === undefined) return String(value);
    if (typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    const keys = Object.keys(value).sort();
    return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify((value as any)[k])}`).join(',')}}`;
};

const hashString = (str: string): string => {
    let hash = 2166136261;
    for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16);
};

const inFlightRequests = new Map<string, Promise<any>>();
const propertiesCache = new Map<string, Promise<any>>();

const coalesceRequest = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    const existing = inFlightRequests.get(key);
    if (existing) return existing;
    const p = fn().finally(() => {
        inFlightRequests.delete(key);
    });
    inFlightRequests.set(key, p);
    return p;
};

export function clearApiPropertiesCache(): void {
    propertiesCache.clear();
}

let memoryItemsCatalog: ItemData[] | null = null;

type CpwdEstimatePayloadOptions = {
    options?: {
        nameOfWork?: string;
        referenceMemo?: string;
        costIndexFactor?: number;
        contingencyPercentage?: number;
        taxParityMode?: string;
    };
    rooms?: Array<{
        floorName: string;
        roomName: string;
        roomType: string;
        areaSqm: number;
        areaSqft: number;
        components: Array<{ type: string; name: string; count: number; wattage: number }>;
    }>;
};

async function postCpwdEstimateRequest(
    sheets: CanvasSheet[],
    cpwdRequest: CpwdEstimatePayloadOptions | undefined,
    mode: 'workbook' | 'summary'
) {
    const electricalSheets = filterTextBoxesFromSheets(sheets);
    const optimizedSheets = stripSheetsForApi(electricalSheets);
    const useCpwdEndpoint = Boolean(cpwdRequest) || mode === 'summary';
    const payload = useCpwdEndpoint
        ? { sheets: optimizedSheets, options: cpwdRequest?.options, rooms: cpwdRequest?.rooms }
        : optimizedSheets;

    logPayloadStats(electricalSheets, payload, mode === 'summary' ? 'generateEstimateSummary' : 'generateEstimate');
    const compressed = await compressPayload(payload);

    const endpoint = mode === 'summary'
        ? `${API_URL}/estimate/cpwd/summary`
        : `${API_URL}/estimate${useCpwdEndpoint ? '/cpwd' : ''}`;

    const response = await axios.post(endpoint, compressed, {
        headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Encoding': 'gzip'
        },
        ...(mode === 'workbook' ? { responseType: 'blob' as const } : {}),
        tracePayload: payload
    } as any);

    return response.data;
}

export const api = {
    getItems: async (): Promise<ItemData[]> => {
        if (memoryItemsCatalog) return memoryItemsCatalog;

        return coalesceRequest('memory_items_catalog', async () => {
            const response = await axios.get(`${API_URL}/items`);
            memoryItemsCatalog = response.data;
            return response.data;
        });
    },

    getItemProperties: async (name: string, condition: number = 1): Promise<{
        properties: Record<string, string>[];
        alternativeCompany1: string;
        alternativeCompany2: string;
    }> => {
        const memKey = `itemProps:${name}:${condition}`;
        const existingMem = propertiesCache.get(memKey);
        if (existingMem) return existingMem;

        const cacheKey = CacheService.generateKey('properties', { name, condition });
        const cached = CacheService.get<{
            properties: Record<string, string>[];
            alternativeCompany1: string;
            alternativeCompany2: string;
        }>(cacheKey);
        if (cached) {
            const resolved = Promise.resolve(cached);
            propertiesCache.set(memKey, resolved);
            return resolved;
        }

        const req = axios.get(`${API_URL}/items/properties`, {
            params: { name, condition }
        }).then((response) => {
            CacheService.set(cacheKey, response.data);
            return response.data;
        }).catch((err) => {
            propertiesCache.delete(memKey);
            throw err;
        });

        propertiesCache.set(memKey, req);
        return req;
    },

    getMaterialProperties: async (materialType: string): Promise<{
        properties: Record<string, string>[];
        alternativeCompany1: string;
        alternativeCompany2: string;
        laying?: Record<string, string> | null;
    }> => {
        const memKey = `props:${materialType}`;
        const existingMem = propertiesCache.get(memKey);
        if (existingMem) return existingMem;

        const cacheKey = CacheService.generateKey('materialProperties', { materialType });
        const cached = CacheService.get<{
            properties: Record<string, string>[];
            alternativeCompany1: string;
            alternativeCompany2: string;
            laying?: Record<string, string> | null;
        }>(cacheKey);
        if (cached) {
            const resolved = Promise.resolve(cached);
            propertiesCache.set(memKey, resolved);
            return resolved;
        }

        const req = axios.get(`${API_URL}/properties/${encodeURIComponent(materialType)}`).then((response) => {
            const normalized = {
                properties: response.data?.properties ?? response.data?.Properties ?? [],
                alternativeCompany1: response.data?.alternativeCompany1 ?? response.data?.AlternativeCompany1 ?? '',
                alternativeCompany2: response.data?.alternativeCompany2 ?? response.data?.AlternativeCompany2 ?? '',
                laying: response.data?.laying ?? response.data?.Laying ?? null
            };
            CacheService.set(cacheKey, normalized);
            return normalized;
        }).catch((err) => {
            propertiesCache.delete(memKey);
            throw err;
        });

        propertiesCache.set(memKey, req);
        return req;
    },

    getDiagrams: async () => {
        const response = await axios.get(`${API_URL}/diagram`);
        return response.data;
    },

    getDiagram: async (id: string): Promise<CanvasSheet[]> => {
        const response = await axios.get(`${API_URL}/diagram/${encodeURIComponent(id)}`);
        // Handle multi-sheet project structure (check both cases)
        if (response.data.CanvasSheets) {
            return response.data.CanvasSheets;
        }
        if (response.data.canvasSheets) {
            return response.data.canvasSheets;
        }
        // Handle legacy single sheet (wrap in array)
        return [response.data];
    },

    saveDiagram: async (sheets: CanvasSheet[], projectName: string, explicitProjectId: string | null = null): Promise<any> => {
        // Optimize payload: strip undoStack, redoStack, svgContent, use IDs for connectors
        const optimizedSheets = stripSheetsForApi(sheets, true);

        // Determine Project ID:
        // 1. If explicit (overwrite existing), use it.
        // 2. If null (new project), send null/empty (Backend will generate).
        // Legacy fallback: previously used sheets[0].sheetId. We avoid this for "Save As".

        const projectData = {
            projectId: explicitProjectId || '',
            name: projectName,
            canvasSheets: optimizedSheets
        };

        // Log payload reduction for debugging
        logPayloadStats({ canvasSheets: sheets }, projectData, 'saveDiagram');

        // Compress the payload
        const compressed = await compressPayload(projectData);
        console.log(`[Payload] saveDiagram: compressed to ${(compressed.size / 1024).toFixed(1)}KB`);

        const response = await axios.post(`${API_URL}/diagram`, compressed, {
            headers: {
                'Content-Type': 'application/octet-stream',
                'Content-Encoding': 'gzip'
            },
            tracePayload: projectData // Pass uncompressed data for tracing
        } as any);
        return response.data;
    },

    analyzeNetwork: async (sheet: CanvasSheet): Promise<CanvasSheet> => {
        const response = await axios.post(`${API_URL}/analysis`, sheet);
        return response.data;
    },

    autoRate: async (sheets: CanvasSheet[]): Promise<{
        sheets: CanvasSheet[];
        log: string;
        success: boolean;
        message: string;
    }> => {
        const settings = useStore.getState().settings;
        // Filter out text boxes - they're not electrical components
        const electricalSheets = filterTextBoxesFromSheets(sheets);
        const optimizedSheets = stripSheetsForApi(electricalSheets);
        const payload = { sheets: optimizedSheets, settings };

        logPayloadStats({ sheets: electricalSheets, settings }, payload, 'autoRate');

        const compressed = await compressPayload(payload);
        console.log(`[Payload] autoRate: compressed to ${(compressed.size / 1024).toFixed(1)}KB`);

        const response = await axios.post(`${API_URL}/analysis/auto-rate`, compressed, {
            headers: {
                'Content-Type': 'application/octet-stream',
                'Content-Encoding': 'gzip'
            },
            tracePayload: payload // Pass uncompressed data for tracing
        } as any);
        return response.data;
    },

    initializeItem: async (name: string, properties: Record<string, string>[]): Promise<{
        incomer: Record<string, string>;
        outgoing: Record<string, string>[];
        accessories: Record<string, string>[];
        properties?: Record<string, string>[];
    }> => {
        const propsStr = stableStringify(properties);
        const cacheKey = CacheService.generateKey('initializeItem', { name, h: hashString(propsStr) });
        const cached = CacheService.get<{
            incomer: Record<string, string>;
            outgoing: Record<string, string>[];
            accessories: Record<string, string>[];
        }>(cacheKey);
        if (cached) return cached;

        const response = await axios.post(`${API_URL}/item-initialization/initialize`, {
            name,
            properties
        });
        CacheService.set(cacheKey, response.data);
        return response.data;
    },

    getIconUrl: (iconName: string): string => {
        // Icons are served from /api/icons/{iconName}
        return `${API_URL}/icons/${iconName}`;
    },

    deleteProject: async (projectId: string): Promise<void> => {
        await axios.delete(`${API_URL}/diagram/${encodeURIComponent(projectId)}`);
    },

    generateEstimate: async (
        sheets: CanvasSheet[],
        cpwdRequest?: {
            options?: {
                nameOfWork?: string;
                referenceMemo?: string;
                costIndexFactor?: number;
                contingencyPercentage?: number;
                taxParityMode?: string;
            };
            rooms?: Array<{
                floorName: string;
                roomName: string;
                roomType: string;
                areaSqm: number;
                areaSqft: number;
                components: Array<{ type: string; name: string; count: number; wattage: number }>;
            }>;
        }
    ) => {
        return postCpwdEstimateRequest(sheets, cpwdRequest, 'workbook');
    },

    generateEstimateSummary: async (
        sheets: CanvasSheet[],
        cpwdRequest?: {
            options?: {
                nameOfWork?: string;
                referenceMemo?: string;
                costIndexFactor?: number;
                contingencyPercentage?: number;
                taxParityMode?: string;
            };
            rooms?: Array<{
                floorName: string;
                roomName: string;
                roomType: string;
                areaSqm: number;
                areaSqft: number;
                components: Array<{ type: string; name: string; count: number; wattage: number }>;
            }>;
        }
    ) => {
        return postCpwdEstimateRequest(sheets, cpwdRequest, 'summary');
    },

    downloadVoltageDropReport: async (sheets: CanvasSheet[]) => {
        const settings = useStore.getState().settings;
        // Filter out text boxes - they're not electrical components
        const electricalSheets = filterTextBoxesFromSheets(sheets);
        const optimizedSheets = stripSheetsForApi(electricalSheets);
        const payload = { sheets: optimizedSheets, settings };

        logPayloadStats({ sheets: electricalSheets, settings }, payload, 'downloadVoltageDropReport');

        const compressed = await compressPayload(payload);
        console.log(`[Payload] downloadVoltageDropReport: compressed to ${(compressed.size / 1024).toFixed(1)}KB`);

        const response = await axios.post(`${API_URL}/report/voltage-drop`, compressed, {
            headers: {
                'Content-Type': 'application/octet-stream',
                'Content-Encoding': 'gzip'
            },
            responseType: 'blob',
            tracePayload: payload // Pass uncompressed data for tracing
        } as any);
        return response.data;
    },

    /**
     * Wait for the backend to be awake. Delegates to the shared wake service so
     * callers share a single probe cycle and the status banner stays in sync.
     *
     * Previously this hit `${API_URL}/` which has no matching route and always
     * 404'd, so it reported failure even when the server was up.
     */
    checkHealth: async (): Promise<boolean> => {
        return serverWake.ensureAwake();
    }
};
