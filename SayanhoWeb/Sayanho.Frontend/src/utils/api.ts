import { apiTracer } from './apiTracer';
import { CacheService } from '../services/CacheService';
import { API_URL } from '../config/api';

const API_BASE_URL = API_URL;

export interface PropertyResponse {
    properties: Record<string, string>[];
    alternativeCompany1: string;
    alternativeCompany2: string;
}

let __fetchReqId = 10000; // Start from 10000 to distinguish from axios requests
const inFlightPropertyFetches = new Map<string, Promise<PropertyResponse>>();

export const fetchProperties = async (itemName: string): Promise<PropertyResponse> => {
    // Check Cache
    const cacheKey = CacheService.generateKey('fetchProperties', { itemName });
    const cached = CacheService.get<PropertyResponse>(cacheKey);
    if (cached) return cached;

    const existing = inFlightPropertyFetches.get(cacheKey);
    if (existing) return existing;

    const promise = (async (): Promise<PropertyResponse> => {
    const reqId = ++__fetchReqId;
    const url = `${API_BASE_URL}/properties/${encodeURIComponent(itemName)}`;
    const startTime = performance.now();

    // Add trace entry for request
    apiTracer.addTrace({
        id: reqId,
        timestamp: new Date().toISOString(),
        method: 'GET',
        url,
        requestHeaders: {},
        requestBody: null,
        requestParams: { itemName }
    });

    try {
        const response = await fetch(url);
        const duration = Math.round(performance.now() - startTime);

        if (!response.ok) {
            // Update trace with error
            const traces = apiTracer.getTraces();
            const traceEntry = traces.find(t => t.id === reqId);
            if (traceEntry) {
                traceEntry.duration = duration;
                traceEntry.responseStatus = response.status;
                traceEntry.responseStatusText = response.statusText;
                traceEntry.error = `Failed to fetch properties: ${response.statusText}`;
            }
            throw new Error(`Failed to fetch properties: ${response.statusText}`);
        }

        const data = await response.json();

        // Update trace with successful response
        const traces = apiTracer.getTraces();
        const traceEntry = traces.find(t => t.id === reqId);
        if (traceEntry) {
            traceEntry.duration = duration;
            traceEntry.responseStatus = response.status;
            traceEntry.responseStatusText = response.statusText;
            traceEntry.responseBody = data;
        }

        // Save to Cache
        CacheService.set(cacheKey, data);

        return data;
    } catch (error) {
        const duration = Math.round(performance.now() - startTime);

        // Update trace with error
        const traces = apiTracer.getTraces();
        const traceEntry = traces.find(t => t.id === reqId);
        if (traceEntry) {
            traceEntry.duration = duration;
            traceEntry.error = error instanceof Error ? error.message : String(error);
        }

        console.error('Error fetching properties:', error);
        throw error;
    }
    })();

    inFlightPropertyFetches.set(cacheKey, promise);
    try {
        return await promise;
    } finally {
        inFlightPropertyFetches.delete(cacheKey);
    }
};
