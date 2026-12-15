import {
    AgentDesignPreferences,
    DEFAULT_AGENT_DESIGN_PREFERENCES
} from '../agent/designPreferences';

const SETTINGS_KEY = 'sayanho_app_settings';

export interface AppSettings {
    safetyMarginPercentage: number;
    voltageDropEnabled: boolean;
    maxVoltageDropPercentage: number;
    maxLightingVoltageDropPercentage?: number;
    maxPowerVoltageDropPercentage?: number;
    costIndexFactor?: number;
    contingencyPercentage?: number;
    taxParityMode?: 'CPWD_TaxInclusive' | 'Dept_TaxExclusive';
    estimateNameOfWork?: string;
    estimateReferenceMemo?: string;
    diversificationFactors: Record<string, number>;
    saveImageInColor: boolean;
    showCurrentValues: boolean;
    showCableSpecs: boolean;
    showEarthing: boolean;
    connectorSpecTextFontSize: number;
    sldDownstreamGapFactor: number;
    agentDesignPreferences?: AgentDesignPreferences;
    agentCustomPresets?: Record<string, string>;
    aiSettings: {
        provider: 'gemini' | 'groq' | 'openrouter' | 'mistral' | 'bai' | 'orcarouter' | 'zai';
        geminiApiKey: string;
        geminiModelName: string;
        groqApiKey: string;
        groqModelName: string;
        groqBaseUrl: string;
        openrouterApiKey: string;
        openrouterModelName: string;
        openrouterBaseUrl: string;
        openrouterReferer: string;
        openrouterTitle: string;
        openrouterReasoningEnabled: boolean;
        openrouterReasoningEffort: 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';
        openrouterReasoningExclude: boolean;
        mistralApiKey: string;
        mistralModelName: string;
        mistralBaseUrl: string;
        baiApiKey: string;
        baiModelName: string;
        baiBaseUrl: string;
        orcarouterApiKey: string;
        orcarouterModelName: string;
        orcarouterBaseUrl: string;
        orcarouterReasoningEnabled: boolean;
        orcarouterReasoningEffort: 'minimal' | 'low' | 'medium' | 'high' | 'max';
        zaiApiKey: string;
        zaiModelName: string;
        zaiBaseUrl: string;
        zaiThinkingEnabled: boolean;
        zaiReasoningEffortEnabled: boolean;
        zaiReasoningEffort: 'low' | 'high' | 'max';
        requestsPerMinute: number;
        maxRetryAttempts: number;
        retryOnError: boolean;
        maxToolTurns: number;
        maxToolCalls: number;
        apiKey?: string;
        modelName?: string;
        baseUrl?: string;
        extraHeaders?: Record<string, string>;
    };
}

const DEFAULT_SETTINGS: AppSettings = {
    safetyMarginPercentage: 25.0,
    voltageDropEnabled: true,
    maxVoltageDropPercentage: 5.0,
    maxLightingVoltageDropPercentage: 3.0,
    maxPowerVoltageDropPercentage: 5.0,
    costIndexFactor: 1.0,
    contingencyPercentage: 3.0,
    taxParityMode: 'CPWD_TaxInclusive',
    estimateNameOfWork: 'Electrical Installation Works as per CPWD DSR (E&M) 2025 & IS 732:2019',
    estimateReferenceMemo: 'Ref: CPWD DSR (E&M) 2025 & Departmental Supplementary SoR 2026',
    diversificationFactors: {
        "Bulb": 1.0,
        "Tube Light": 1.0,
        "LED Panel": 1.0,
        "LED Tube": 1.0,
        "Street Light": 1.0,
        "Ceiling Fan": 1.0,
        "BLDC Ceiling Fan": 1.0,
        "Exhaust Fan": 1.0,
        "Split AC": 1.0,
        "Cassette AC": 1.0,
        "Air Conditioning": 1.0,
        "Geyser": 1.0,
        "Water Heater": 1.0,
        "Pump": 1.0,
        "Call Bell": 1.0,
        "Fire Alarm System": 1.0
    },
    saveImageInColor: true,
    showCurrentValues: true,
    showCableSpecs: true,
    showEarthing: true,
    connectorSpecTextFontSize: 10,
    sldDownstreamGapFactor: 1.8,
    aiSettings: {
        provider: 'gemini',
        geminiApiKey: '',
        geminiModelName: 'gemini-2.5-flash',
        groqApiKey: '',
        groqModelName: 'llama-3.1-8b-instant',
        groqBaseUrl: 'https://api.groq.com/openai/v1',
        openrouterApiKey: '',
        openrouterModelName: 'openai/gpt-4o-mini',
        openrouterBaseUrl: 'https://openrouter.ai/api/v1',
        openrouterReferer: '',
        openrouterTitle: '',
        openrouterReasoningEnabled: true,
        openrouterReasoningEffort: 'medium',
        openrouterReasoningExclude: false,
        mistralApiKey: '',
        mistralModelName: 'mistral-small-latest',
        mistralBaseUrl: 'https://api.mistral.ai/v1',
        baiApiKey: '',
        baiModelName: 'gpt-5.6-luna',
        baiBaseUrl: 'https://api.b.ai/v1',
        orcarouterApiKey: '',
        orcarouterModelName: 'openai/gpt-4o-mini',
        orcarouterBaseUrl: 'https://api.orcarouter.ai/v1',
        orcarouterReasoningEnabled: false,
        orcarouterReasoningEffort: 'medium',
        zaiApiKey: '',
        zaiModelName: 'glm-5.3',
        zaiBaseUrl: 'https://api.z.ai/api/paas/v4',
        zaiThinkingEnabled: true,
        zaiReasoningEffortEnabled: false,
        zaiReasoningEffort: 'max',
        requestsPerMinute: 30,
        maxRetryAttempts: 2,
        retryOnError: true,
        maxToolTurns: 24,
        maxToolCalls: 60
    }
};

export class ApplicationSettings {
    static load(): AppSettings {
        try {
            if (typeof localStorage === 'undefined') {
                return { ...DEFAULT_SETTINGS };
            }
            const stored = localStorage.getItem(SETTINGS_KEY);
            if (stored) {
                const parsed = JSON.parse(stored);

                // Migration: Auto-update legacy/invalid model names
                if (parsed.aiSettings) {
                    const legacyApiKey = parsed.aiSettings.apiKey;
                    const legacyModelName = parsed.aiSettings.modelName;
                    const legacyBaseUrl = parsed.aiSettings.baseUrl;

                    if (!parsed.aiSettings.provider) parsed.aiSettings.provider = 'gemini';
                    if (!parsed.aiSettings.geminiApiKey && legacyApiKey) parsed.aiSettings.geminiApiKey = legacyApiKey;
                    if (!parsed.aiSettings.geminiModelName && legacyModelName) parsed.aiSettings.geminiModelName = legacyModelName;
                    if (!parsed.aiSettings.groqBaseUrl && legacyBaseUrl) parsed.aiSettings.groqBaseUrl = legacyBaseUrl;
                    if (!parsed.aiSettings.openrouterBaseUrl && legacyBaseUrl) parsed.aiSettings.openrouterBaseUrl = legacyBaseUrl;

                    if (parsed.aiSettings.geminiModelName === 'gemini-1.5-flash' || parsed.aiSettings.geminiModelName === 'gemini-1.5-flash-latest') {
                        parsed.aiSettings.geminiModelName = 'gemini-2.5-flash';
                    }
                }

                // Migration: Auto-update legacy max voltage drop to IS 732:2019 (3% lighting / 5% power)
                let mv = parsed.maxVoltageDropPercentage;
                if (typeof mv === 'string') mv = parseFloat(mv);

                if (
                    typeof mv === 'number' &&
                    (Math.abs(mv - 3.0) < 0.1 || Math.abs(mv - 7.0) < 0.1) &&
                    parsed.maxLightingVoltageDropPercentage === undefined
                ) {
                    parsed.maxVoltageDropPercentage = 5.0;
                    parsed.maxLightingVoltageDropPercentage = 3.0;
                    parsed.maxPowerVoltageDropPercentage = 5.0;
                    const migrated = {
                        ...DEFAULT_SETTINGS,
                        ...parsed,
                        maxVoltageDropPercentage: 5.0,
                        maxLightingVoltageDropPercentage: 3.0,
                        maxPowerVoltageDropPercentage: 5.0
                    };
                    try {
                        localStorage.setItem(SETTINGS_KEY, JSON.stringify(migrated));
                    } catch (e) {
                        console.error("Failed to save migrated settings", e);
                    }
                }

                // Merge with defaults to ensure all keys exist
                return {
                    ...DEFAULT_SETTINGS,
                    ...parsed,
                    diversificationFactors: {
                        ...DEFAULT_SETTINGS.diversificationFactors,
                        ...(parsed.diversificationFactors || {})
                    },
                    agentDesignPreferences: {
                        ...DEFAULT_AGENT_DESIGN_PREFERENCES,
                        ...(parsed.agentDesignPreferences || {})
                    },
                    agentCustomPresets: {
                        ...(parsed.agentCustomPresets || {})
                    },
                    aiSettings: {
                        ...DEFAULT_SETTINGS.aiSettings,
                        ...(parsed.aiSettings || {})
                    }
                };
            }
        } catch (e) {
            console.error("Failed to load settings", e);
        }
        return { ...DEFAULT_SETTINGS };
    }

    static save(settings: AppSettings): void {
        try {
            if (typeof localStorage === 'undefined') return;
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        } catch (e) {
            console.error("Failed to save settings", e);
        }
    }

    static update(partial: Partial<AppSettings>): void {
        const current = this.load();
        this.save({ ...current, ...partial });
    }

    static getSafetyMarginPercentage(): number {
        return this.load().safetyMarginPercentage;
    }

    static getDiversificationFactor(loadType: string): number {
        const settings = this.load();
        return settings.diversificationFactors[loadType] || 1.0;
    }

    static getPowerFactor(loadType?: string): number {
        if (!loadType) return 0.85;
        const lower = loadType.toLowerCase();
        if (lower.includes('apfc')) return 0.99;
        if (lower.includes('bulb') || lower.includes('geyser') || lower.includes('water heater') || lower.includes('heater')) return 1.0;
        if (lower.includes('led') || lower.includes('tube light') || lower.includes('batten') || lower.includes('downlighter') || lower.includes('street light') || lower.includes('flood light') || lower.includes('highbay') || lower.includes('bulkhead') || lower.includes('lighting') || lower.includes('bldc')) return 0.90;
        return 0.85;
    }

    static getVoltageDropEnabled(): boolean {
        return this.load().voltageDropEnabled;
    }

    static getMaxVoltageDropPercentage(): number {
        return this.load().maxVoltageDropPercentage;
    }

    static getSaveImageInColor(): boolean {
        return this.load().saveImageInColor;
    }

    static getShowCurrentValues(): boolean {
        return this.load().showCurrentValues;
    }

    static getShowCableSpecs(): boolean {
        return this.load().showCableSpecs;
    }

    static getShowEarthing(): boolean {
        return this.load().showEarthing !== false;
    }

    static getConnectorSpecTextFontSize(): number {
        return this.load().connectorSpecTextFontSize;
    }

    /**
     * Downstream-row spacing factor for SLD auto-arrange: adjacent tier-0
     * centres sit ((w1+w2)/2) * factor apart. Clamped to [1, 3] — below 1.0
     * items would overlap; above 3.0 is wasted canvas. Old stored settings
     * without the key fall back to the 1.8 default via the load() merge.
     */
    static getSldDownstreamGapFactor(): number {
        const raw = this.load().sldDownstreamGapFactor;
        if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1.8;
        return Math.min(3, Math.max(1, raw));
    }

    static getAiSettings() {
        const ai = this.load().aiSettings;
        const provider = ai.provider || 'gemini';
        const common = {
            requestsPerMinute: typeof ai.requestsPerMinute === 'number' ? ai.requestsPerMinute : DEFAULT_SETTINGS.aiSettings.requestsPerMinute,
            maxRetryAttempts: typeof ai.maxRetryAttempts === 'number' ? ai.maxRetryAttempts : DEFAULT_SETTINGS.aiSettings.maxRetryAttempts,
            retryOnError: typeof ai.retryOnError === 'boolean' ? ai.retryOnError : DEFAULT_SETTINGS.aiSettings.retryOnError,
            maxToolTurns: typeof ai.maxToolTurns === 'number' ? ai.maxToolTurns : DEFAULT_SETTINGS.aiSettings.maxToolTurns,
            maxToolCalls: typeof ai.maxToolCalls === 'number' ? ai.maxToolCalls : DEFAULT_SETTINGS.aiSettings.maxToolCalls
        };
        if (provider === 'groq') {
            return {
                provider,
                apiKey: ai.groqApiKey || '',
                modelName: ai.groqModelName || 'llama-3.1-8b-instant',
                baseUrl: ai.groqBaseUrl || 'https://api.groq.com/openai/v1',
                ...common
            };
        }
        if (provider === 'openrouter') {
            const extraHeaders: Record<string, string> = {};
            if ((ai.openrouterReferer || '').trim()) extraHeaders['HTTP-Referer'] = ai.openrouterReferer.trim();
            if ((ai.openrouterTitle || '').trim()) extraHeaders['X-Title'] = ai.openrouterTitle.trim();
            return {
                provider,
                apiKey: ai.openrouterApiKey || '',
                modelName: ai.openrouterModelName || 'openai/gpt-4o-mini',
                baseUrl: ai.openrouterBaseUrl || 'https://openrouter.ai/api/v1',
                reasoning: {
                    enabled: typeof ai.openrouterReasoningEnabled === 'boolean' ? ai.openrouterReasoningEnabled : DEFAULT_SETTINGS.aiSettings.openrouterReasoningEnabled,
                    effort: (ai.openrouterReasoningEffort || DEFAULT_SETTINGS.aiSettings.openrouterReasoningEffort) as any,
                    exclude: typeof ai.openrouterReasoningExclude === 'boolean' ? ai.openrouterReasoningExclude : DEFAULT_SETTINGS.aiSettings.openrouterReasoningExclude
                },
                ...(Object.keys(extraHeaders).length > 0 ? { extraHeaders } : {}),
                ...common
            };
        }
        if (provider === 'mistral') {
            return {
                provider,
                apiKey: ai.mistralApiKey || '',
                modelName: ai.mistralModelName || 'mistral-small-latest',
                baseUrl: ai.mistralBaseUrl || 'https://api.mistral.ai/v1',
                ...common
            };
        }
        if (provider === 'bai') {
            return {
                provider,
                apiKey: ai.baiApiKey || '',
                modelName: ai.baiModelName || 'gpt-5.6-luna',
                baseUrl: ai.baiBaseUrl || 'https://api.b.ai/v1',
                ...common
            };
        }
        if (provider === 'orcarouter') {
            return {
                provider,
                apiKey: ai.orcarouterApiKey || '',
                modelName: ai.orcarouterModelName || 'openai/gpt-4o-mini',
                baseUrl: ai.orcarouterBaseUrl || 'https://api.orcarouter.ai/v1',
                reasoningEffort: {
                    enabled: typeof ai.orcarouterReasoningEnabled === 'boolean' ? ai.orcarouterReasoningEnabled : DEFAULT_SETTINGS.aiSettings.orcarouterReasoningEnabled,
                    effort: (ai.orcarouterReasoningEffort || DEFAULT_SETTINGS.aiSettings.orcarouterReasoningEffort) as any
                },
                ...common
            };
        }
        if (provider === 'zai') {
            return {
                provider,
                apiKey: ai.zaiApiKey || '',
                modelName: ai.zaiModelName || 'glm-5.3',
                baseUrl: ai.zaiBaseUrl || 'https://api.z.ai/api/paas/v4',
                thinking: {
                    enabled: typeof ai.zaiThinkingEnabled === 'boolean' ? ai.zaiThinkingEnabled : DEFAULT_SETTINGS.aiSettings.zaiThinkingEnabled
                },
                reasoningEffort: {
                    enabled: typeof ai.zaiReasoningEffortEnabled === 'boolean' ? ai.zaiReasoningEffortEnabled : DEFAULT_SETTINGS.aiSettings.zaiReasoningEffortEnabled,
                    effort: (ai.zaiReasoningEffort || DEFAULT_SETTINGS.aiSettings.zaiReasoningEffort) as any
                },
                ...common
            };
        }
        return {
            provider: 'gemini' as const,
            apiKey: ai.geminiApiKey || '',
            modelName: ai.geminiModelName || 'gemini-2.5-flash',
            baseUrl: '',
            ...common
        };
    }

    static getAgentDesignPreferences(): AgentDesignPreferences {
        return {
            ...DEFAULT_AGENT_DESIGN_PREFERENCES,
            ...(this.load().agentDesignPreferences || {})
        };
    }

    static saveAgentDesignPreferences(prefs: AgentDesignPreferences): void {
        this.update({ agentDesignPreferences: { ...DEFAULT_AGENT_DESIGN_PREFERENCES, ...prefs } });
    }

    static resetAgentDesignPreferences(): AgentDesignPreferences {
        const defaults = { ...DEFAULT_AGENT_DESIGN_PREFERENCES };
        this.update({ agentDesignPreferences: defaults });
        return defaults;
    }

    static getAgentCustomPresets(): Record<string, string> {
        return { ...(this.load().agentCustomPresets || {}) };
    }

    static saveAgentCustomPreset(presetId: string, goal: string): void {
        const current = this.getAgentCustomPresets();
        current[presetId] = goal;
        this.update({ agentCustomPresets: current });
    }

    static resetAgentCustomPreset(presetId: string): void {
        const current = this.getAgentCustomPresets();
        delete current[presetId];
        this.update({ agentCustomPresets: current });
    }
}

