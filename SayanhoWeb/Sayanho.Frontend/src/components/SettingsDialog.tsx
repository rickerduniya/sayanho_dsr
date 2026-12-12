import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { ApplicationSettings, AppSettings } from '../utils/ApplicationSettings';
import { useTheme } from '../context/ThemeContext';
import { useStore } from '../store/useStore';

interface SettingsDialogProps {
    isOpen: boolean;
    onClose: () => void;
    onSave: () => void;
}

/** Default B.AI endpoint, per https://docs.b.ai/llmservice/api/. */
const BAI_DEFAULT_BASE_URL = 'https://api.b.ai/v1';
const BAI_DEFAULT_MODEL = 'gpt-5.6-luna';

/** Default OrcaRouter endpoint, per https://docs.orcarouter.ai/getting-started/quickstart. */
const ORCA_DEFAULT_BASE_URL = 'https://api.orcarouter.ai/v1';
const ORCA_DEFAULT_MODEL = 'openai/gpt-4o-mini';

/** Default Z.ai endpoint, per https://docs.z.ai/api-reference/introduction. */
const ZAI_DEFAULT_BASE_URL = 'https://api.z.ai/api/paas/v4';
const ZAI_DEFAULT_MODEL = 'glm-5.3';
/** GLM Coding Plan keys use this endpoint instead of the general one. */
const ZAI_CODING_BASE_URL = 'https://api.z.ai/api/coding/paas/v4';

export const SettingsDialog: React.FC<SettingsDialogProps> = ({ isOpen, onClose, onSave }) => {
    const { colors } = useTheme();
    const { settings: storeSettings, updateSettings, setShowEarthing } = useStore();
    const [activeTab, setActiveTab] = useState<'calculation' | 'image' | 'ai'>('calculation');
    const [settings, setSettings] = useState<AppSettings | null>(null);

    // Which model IDs the entered B.AI key can actually use. Model access is
    // per-credential on B.AI, so a hardcoded list would be wrong for most
    // accounts — GET /v1/models is the only authoritative source.
    const [baiModels, setBaiModels] = useState<string[]>([]);
    const [baiModelsStatus, setBaiModelsStatus] = useState<{ state: 'idle' | 'loading' | 'error' | 'done'; message?: string }>({ state: 'idle' });

    // Same idea as B.AI: OrcaRouter serves a live, per-account catalog behind
    // GET /v1/models (provider-prefixed IDs like openai/gpt-4o-mini, plus the
    // orcarouter/auto router), so the authoritative list comes from the key.
    const [orcaModels, setOrcaModels] = useState<string[]>([]);
    const [orcaModelsStatus, setOrcaModelsStatus] = useState<{ state: 'idle' | 'loading' | 'error' | 'done'; message?: string }>({ state: 'idle' });

    // Same again for Z.ai: GET {base}/models lists the IDs the key can call.
    const [zaiModels, setZaiModels] = useState<string[]>([]);
    const [zaiModelsStatus, setZaiModelsStatus] = useState<{ state: 'idle' | 'loading' | 'error' | 'done'; message?: string }>({ state: 'idle' });

    useEffect(() => {
        if (isOpen) {
            // Load from local storage first to get full settings object (including AI, diversification, etc.)
            // Then overlay store settings to ensure sync
            const loaded = ApplicationSettings.load();
            setSettings({
                ...loaded,
                maxVoltageDropPercentage: storeSettings.maxVoltageDropPercentage,
                safetyMarginPercentage: storeSettings.safetyMarginPercentage,
                voltageDropEnabled: storeSettings.voltageDropEnabled
            });
        }
    }, [isOpen, storeSettings]);

    if (!isOpen || !settings) return null;

    /**
     * List the model IDs an OpenAI-compatible `GET {base}/models` endpoint
     * exposes for a key (B.AI, OrcaRouter, …). Trims a pasted full endpoint or
     * trailing slash so `${base}/models` stays valid.
     */
    const fetchOpenAiModelIds = async (baseUrlRaw: string, apiKey: string, fallbackBaseUrl: string): Promise<string[]> => {
        const baseUrl = (baseUrlRaw || fallbackBaseUrl)
            .trim()
            .replace(/\/+$/, '')
            .replace(/\/(chat\/completions|responses|messages|models)$/i, '');
        const response = await axios.get(`${baseUrl || fallbackBaseUrl}/models`, {
            headers: { Authorization: `Bearer ${apiKey}` }
        });
        return (response.data?.data || [])
            .map((m: any) => (typeof m === 'string' ? m : m?.id))
            .filter((id: any): id is string => typeof id === 'string' && id.length > 0)
            .sort((a: string, b: string) => a.localeCompare(b));
    };

    /**
     * Fetch the model IDs this B.AI key is entitled to (GET /v1/models).
     *
     * Kept as an explicit button rather than an effect: it spends a request on
     * the user's credential, and the key is typed character by character.
     */
    const loadBaiModels = async () => {
        const ai = settings.aiSettings as any;
        const apiKey = (ai?.baiApiKey || '').trim();

        if (!apiKey) {
            setBaiModels([]);
            setBaiModelsStatus({ state: 'error', message: 'Enter the API key first.' });
            return;
        }

        setBaiModelsStatus({ state: 'loading' });
        try {
            const ids = await fetchOpenAiModelIds(ai?.baiBaseUrl || BAI_DEFAULT_BASE_URL, apiKey, BAI_DEFAULT_BASE_URL);

            setBaiModels(ids);
            setBaiModelsStatus(
                ids.length > 0
                    ? { state: 'done', message: `${ids.length} model(s) available.` }
                    : { state: 'error', message: 'The key is valid but no models are enabled on it.' }
            );
        } catch (e: any) {
            const status = e?.response?.status;
            const apiMessage = e?.response?.data?.error?.message || e?.response?.data?.message;
            setBaiModels([]);
            setBaiModelsStatus({
                state: 'error',
                message: status === 401
                    ? 'Key rejected (401). Check that it is a production key.'
                    : status === 403
                        ? 'Key lacks permission (403). Check the account status.'
                        : apiMessage || e?.message || 'Could not reach the B.AI API.'
            });
        }
    };

    /**
     * Fetch the model IDs this OrcaRouter key can call (GET /v1/models).
     *
     * IDs are provider-prefixed (openai/gpt-4o-mini, anthropic/…,
     * google/…, …) plus the orcarouter/auto router — see
     * https://docs.orcarouter.ai/getting-started/models.
     */
    const loadOrcaModels = async () => {
        const ai = settings.aiSettings as any;
        const apiKey = (ai?.orcarouterApiKey || '').trim();

        if (!apiKey) {
            setOrcaModels([]);
            setOrcaModelsStatus({ state: 'error', message: 'Enter the API key first.' });
            return;
        }

        setOrcaModelsStatus({ state: 'loading' });
        try {
            const ids = await fetchOpenAiModelIds(ai?.orcarouterBaseUrl || ORCA_DEFAULT_BASE_URL, apiKey, ORCA_DEFAULT_BASE_URL);

            setOrcaModels(ids);
            setOrcaModelsStatus(
                ids.length > 0
                    ? { state: 'done', message: `${ids.length} model(s) available.` }
                    : { state: 'error', message: 'The key is valid but no models are enabled on it.' }
            );
        } catch (e: any) {
            const status = e?.response?.status;
            const apiMessage = e?.response?.data?.error?.message || e?.response?.data?.message;
            setOrcaModels([]);
            setOrcaModelsStatus({
                state: 'error',
                message: status === 401
                    ? 'Key rejected (401). Check the key on the OrcaRouter dashboard.'
                    : status === 403
                        ? 'Key lacks permission (403). Check the workspace status.'
                        : apiMessage || e?.message || 'Could not reach the OrcaRouter API.'
            });
        }
    };

    /**
     * Fetch the model IDs this Z.ai key can call (GET {base}/models).
     *
     * Model codes are bare GLM IDs (glm-5.3, glm-4.7, glm-4.5-air, …) — see
     * https://docs.z.ai/guides/overview/overview.
     */
    const loadZaiModels = async () => {
        const ai = settings.aiSettings as any;
        const apiKey = (ai?.zaiApiKey || '').trim();

        if (!apiKey) {
            setZaiModels([]);
            setZaiModelsStatus({ state: 'error', message: 'Enter the API key first.' });
            return;
        }

        setZaiModelsStatus({ state: 'loading' });
        try {
            const ids = await fetchOpenAiModelIds(ai?.zaiBaseUrl || ZAI_DEFAULT_BASE_URL, apiKey, ZAI_DEFAULT_BASE_URL);

            setZaiModels(ids);
            setZaiModelsStatus(
                ids.length > 0
                    ? { state: 'done', message: `${ids.length} model(s) available.` }
                    : { state: 'error', message: 'The key is valid but no models are enabled on it.' }
            );
        } catch (e: any) {
            const status = e?.response?.status;
            const apiMessage = e?.response?.data?.error?.message || e?.response?.data?.message;
            setZaiModels([]);
            setZaiModelsStatus({
                state: 'error',
                message: status === 401
                    ? 'Key rejected (401). Check the key on the Z.ai API-keys page.'
                    : status === 403
                        ? 'Key lacks permission (403). Check billing / plan status.'
                        : apiMessage || e?.message || 'Could not reach the Z.ai API.'
            });
        }
    };

    const handleSave = () => {
        if (settings) {
            ApplicationSettings.save(settings);
            // Update store with relevant settings
            updateSettings({
                maxVoltageDropPercentage: settings.maxVoltageDropPercentage,
                safetyMarginPercentage: settings.safetyMarginPercentage,
                voltageDropEnabled: settings.voltageDropEnabled
            });
            setShowEarthing(settings.showEarthing !== false);
            onSave();
            onClose();
        }
    };

    const handleReset = () => {
        if (confirm("Reset all settings to default values?")) {
            // Re-load defaults by clearing storage or just creating a new default object
            // Since ApplicationSettings.load() handles defaults if storage is empty, 
            // we can just manually set defaults here or clear storage. 
            // Let's use the default object structure directly.
            const defaults: AppSettings = {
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
                    baiModelName: BAI_DEFAULT_MODEL,
                    baiBaseUrl: BAI_DEFAULT_BASE_URL,
                    orcarouterApiKey: '',
                    orcarouterModelName: ORCA_DEFAULT_MODEL,
                    orcarouterBaseUrl: ORCA_DEFAULT_BASE_URL,
                    orcarouterReasoningEnabled: false,
                    orcarouterReasoningEffort: 'medium',
                    zaiApiKey: '',
                    zaiModelName: ZAI_DEFAULT_MODEL,
                    zaiBaseUrl: ZAI_DEFAULT_BASE_URL,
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
            setSettings(defaults);
        }
    };

    const updateDiversificationFactor = (key: string, value: number) => {
        setSettings(prev => prev ? ({
            ...prev,
            diversificationFactors: {
                ...prev.diversificationFactors,
                [key]: value
            }
        }) : null);
    };

    return (
        <div data-modal-open="true" className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={onClose}>
            <div
                className="w-[500px] rounded-lg shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
                style={{ backgroundColor: colors.panelBackground, color: colors.text }}
                onClick={e => e.stopPropagation()}
            >
                {/* Header */}
                <div className="px-4 py-3 border-b flex justify-between items-center" style={{ borderColor: colors.border }}>
                    <h2 className="font-semibold text-lg">Application Settings</h2>
                    <button onClick={onClose} className="opacity-60 hover:opacity-100">&times;</button>
                </div>

                {/* Tabs */}
                <div className="flex border-b" style={{ borderColor: colors.border }}>
                    <button
                        className={`px-4 py-2 text-sm font-medium ${activeTab === 'calculation' ? 'border-b-2 border-blue-500 text-blue-500' : 'opacity-70 hover:opacity-100'}`}
                        onClick={() => setActiveTab('calculation')}
                    >
                        Calculation Settings
                    </button>
                    <button
                        className={`px-4 py-2 text-sm font-medium ${activeTab === 'image' ? 'border-b-2 border-blue-500 text-blue-500' : 'opacity-70 hover:opacity-100'}`}
                        onClick={() => setActiveTab('image')}
                    >
                        Save Image Settings
                    </button>
                    <button
                        className={`px-4 py-2 text-sm font-medium ${activeTab === 'ai' ? 'border-b-2 border-blue-500 text-blue-500' : 'opacity-70 hover:opacity-100'}`}
                        onClick={() => setActiveTab('ai')}
                    >
                        AI Settings
                    </button>
                </div>

                {/* Content */}
                <div className="p-6 overflow-y-auto flex-1">
                    {activeTab === 'calculation' ? (
                        <div className="space-y-6">
                            {/* Safety Margin */}
                            <div className="flex items-center justify-between">
                                <label className="font-bold text-sm">Safety Margin (%):</label>
                                <input
                                    type="number"
                                    min="0"
                                    max="100"
                                    step="0.1"
                                    value={settings.safetyMarginPercentage}
                                    onChange={e => setSettings({ ...settings, safetyMarginPercentage: parseFloat(e.target.value) })}
                                    className="w-24 px-2 py-1 rounded border text-right"
                                    style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                />
                            </div>

                            {/* Voltage Drop */}
                            <div className="space-y-3">
                                <label className="font-bold text-sm block">Voltage Drop Consideration:</label>
                                <div className="flex items-center">
                                    <input
                                        type="checkbox"
                                        checked={settings.voltageDropEnabled}
                                        onChange={e => setSettings({ ...settings, voltageDropEnabled: e.target.checked })}
                                        className="mr-2"
                                    />
                                    <span className="text-sm">Enable voltage drop calculation</span>
                                </div>
                                <div className="flex items-center justify-between ml-6">
                                    <span className="text-sm">Max Voltage Drop (%):</span>
                                    <input
                                        type="number"
                                        min="0.1"
                                        max="10"
                                        step="0.1"
                                        value={settings.maxVoltageDropPercentage}
                                        onChange={e => setSettings({ ...settings, maxVoltageDropPercentage: parseFloat(e.target.value) })}
                                        className="w-24 px-2 py-1 rounded border text-right"
                                        style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                    />
                                </div>
                            </div>

                            {/* CPWD DSR 2025 Estimate Parameters */}
                            <div className="space-y-3 border-t pt-3" style={{ borderColor: colors.border }}>
                                <label className="font-bold text-sm block">CPWD DSR 2025 Estimate Parameters:</label>
                                <div className="grid grid-cols-1 gap-2 pl-4">
                                    <div className="flex items-center justify-between">
                                        <span className="text-sm">DSR Cost Index Factor (Delhi Base = 1.00):</span>
                                        <input
                                            type="number"
                                            min="0.5"
                                            max="3.0"
                                            step="0.01"
                                            value={settings.costIndexFactor ?? 1.0}
                                            onChange={e => setSettings({ ...settings, costIndexFactor: parseFloat(e.target.value) || 1.0 })}
                                            className="w-24 px-2 py-1 rounded border text-right"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                        />
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <span className="text-sm">Contingencies (%):</span>
                                        <input
                                            type="number"
                                            min="0"
                                            max="15"
                                            step="0.5"
                                            value={settings.contingencyPercentage ?? 3.0}
                                            onChange={e => setSettings({ ...settings, contingencyPercentage: parseFloat(e.target.value) || 0 })}
                                            className="w-24 px-2 py-1 rounded border text-right"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                        />
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-sm shrink-0">Tax Parity Mode:</span>
                                        <select
                                            value={settings.taxParityMode ?? 'CPWD_TaxInclusive'}
                                            onChange={e => setSettings({ ...settings, taxParityMode: e.target.value as 'CPWD_TaxInclusive' | 'Dept_TaxExclusive' })}
                                            className="min-w-0 max-w-[235px] px-2.5 py-1 rounded border text-xs truncate"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                        >
                                            <option value="CPWD_TaxInclusive">CPWD Tax-Inclusive (18% GST + 1% LWC)</option>
                                            <option value="Dept_TaxExclusive">Dept. SoR Tax-Exclusive</option>
                                        </select>
                                    </div>
                                    <div className="space-y-1">
                                        <span className="text-sm block">Name of Work:</span>
                                        <input
                                            type="text"
                                            value={settings.estimateNameOfWork ?? ''}
                                            onChange={e => setSettings({ ...settings, estimateNameOfWork: e.target.value })}
                                            className="w-full px-2.5 py-1.5 rounded border text-xs"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <span className="text-sm block">Reference / Memo:</span>
                                        <input
                                            type="text"
                                            value={settings.estimateReferenceMemo ?? ''}
                                            onChange={e => setSettings({ ...settings, estimateReferenceMemo: e.target.value })}
                                            className="w-full px-2 py-1 rounded border text-xs"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                        />
                                    </div>
                                </div>
                            </div>
                            {/* Diversification Factors */}
                            <div className="space-y-3">
                                <label className="font-bold text-sm block">Diversification Factors:</label>
                                <div className="grid grid-cols-1 gap-2 pl-4">
                                    {Object.entries(settings.diversificationFactors).map(([key, value]) => (
                                        <div key={key} className="flex items-center justify-between">
                                            <span className="text-sm">{key}:</span>
                                            <input
                                                type="number"
                                                min="0.1"
                                                max="2.0"
                                                step="0.05"
                                                value={value}
                                                onChange={e => updateDiversificationFactor(key, parseFloat(e.target.value))}
                                                className="w-24 px-2 py-1 rounded border text-right"
                                                style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            />
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* SLD Auto-Arrange downstream spacing */}
                            <div className="space-y-3">
                                <label className="font-bold text-sm block">Schematic Auto-Arrange:</label>
                                <div className="pl-4 space-y-2">
                                    <div className="flex items-center justify-between gap-3">
                                        <span className="text-sm">Downstream row gap (× mean width):</span>
                                        <span className="text-sm font-mono w-10 text-right">{(settings.sldDownstreamGapFactor ?? 1.8).toFixed(2)}×</span>
                                    </div>
                                    <input
                                        type="range"
                                        min="1"
                                        max="2"
                                        step="0.05"
                                        value={settings.sldDownstreamGapFactor ?? 1.8}
                                        onChange={e => setSettings({ ...settings, sldDownstreamGapFactor: parseFloat(e.target.value) })}
                                        className="w-full"
                                        aria-label="Downstream row gap factor"
                                    />
                                    <p className="text-xs opacity-70">
                                        Centre-to-centre distance between adjacent bottom-row items.
                                        1.00× packs them touching · 1.80× default · higher spreads them out.
                                    </p>
                                </div>
                            </div>
                        </div>

                    ) : activeTab === 'ai' ? (
                        <div className="space-y-6">
                            <div className="space-y-3">
                                <label className="font-bold text-sm block">Provider:</label>
                                <select
                                    value={settings.aiSettings?.provider || 'gemini'}
                                    onChange={e => setSettings({
                                        ...settings,
                                        aiSettings: { ...settings.aiSettings, provider: e.target.value as any }
                                    })}
                                    className="w-full px-3 py-2 rounded border"
                                    style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                >
                                    <option value="gemini">Gemini</option>
                                    <option value="groq">Groq</option>
                                    <option value="openrouter">OpenRouter</option>
                                    <option value="mistral">Mistral</option>
                                    <option value="bai">B.AI</option>
                                    <option value="orcarouter">OrcaRouter</option>
                                    <option value="zai">Z.ai (GLM)</option>
                                </select>
                            </div>

                            {(settings.aiSettings?.provider || 'gemini') === 'gemini' ? (
                                <>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">Gemini API Key:</label>
                                        <input
                                            type="password"
                                            value={(settings.aiSettings as any)?.geminiApiKey || ''}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, geminiApiKey: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder="AIza..."
                                        />
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">Gemini Model Name:</label>
                                        <input
                                            type="text"
                                            value={(settings.aiSettings as any)?.geminiModelName || 'gemini-2.5-flash'}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, geminiModelName: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder="e.g. gemini-2.5-flash"
                                        />
                                    </div>
                                </>
                            ) : (settings.aiSettings?.provider === 'groq') ? (
                                <>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">Groq API Key:</label>
                                        <input
                                            type="password"
                                            value={(settings.aiSettings as any)?.groqApiKey || ''}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, groqApiKey: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder="gsk_..."
                                        />
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">Groq Model:</label>
                                        <input
                                            type="text"
                                            value={(settings.aiSettings as any)?.groqModelName || 'llama-3.1-8b-instant'}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, groqModelName: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder="e.g. llama-3.1-8b-instant"
                                        />
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">Groq Base URL:</label>
                                        <input
                                            type="text"
                                            value={(settings.aiSettings as any)?.groqBaseUrl || 'https://api.groq.com/openai/v1'}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, groqBaseUrl: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder="https://api.groq.com/openai/v1"
                                        />
                                    </div>
                                </>
                            ) : (settings.aiSettings?.provider === 'openrouter') ? (
                                <>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">OpenRouter API Key:</label>
                                        <input
                                            type="password"
                                            value={(settings.aiSettings as any)?.openrouterApiKey || ''}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, openrouterApiKey: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder="sk-or-..."
                                        />
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">OpenRouter Model:</label>
                                        <input
                                            type="text"
                                            value={(settings.aiSettings as any)?.openrouterModelName || 'openai/gpt-4o-mini'}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, openrouterModelName: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder="e.g. moonshotai/kimi-k2-instruct-0905"
                                        />
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">OpenRouter Base URL:</label>
                                        <input
                                            type="text"
                                            value={(settings.aiSettings as any)?.openrouterBaseUrl || 'https://openrouter.ai/api/v1'}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, openrouterBaseUrl: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder="https://openrouter.ai/api/v1"
                                        />
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">HTTP-Referer (Optional):</label>
                                        <input
                                            type="text"
                                            value={(settings.aiSettings as any)?.openrouterReferer || ''}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, openrouterReferer: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder="https://yourapp.example"
                                        />
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">X-Title (Optional):</label>
                                        <input
                                            type="text"
                                            value={(settings.aiSettings as any)?.openrouterTitle || ''}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, openrouterTitle: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder="Sayanho"
                                        />
                                    </div>

                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">Reasoning tokens:</label>
                                        <div className="flex items-center gap-2">
                                            <input
                                                type="checkbox"
                                                checked={(settings.aiSettings as any)?.openrouterReasoningEnabled ?? true}
                                                onChange={e => setSettings({
                                                    ...settings,
                                                    aiSettings: { ...settings.aiSettings, openrouterReasoningEnabled: e.target.checked }
                                                })}
                                            />
                                            <span className="text-sm">Enable reasoning (OpenRouter reasoning config)</span>
                                        </div>
                                    </div>

                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">Reasoning effort:</label>
                                        <select
                                            value={(settings.aiSettings as any)?.openrouterReasoningEffort || 'medium'}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, openrouterReasoningEffort: e.target.value as any }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                        >
                                            <option value="minimal">minimal</option>
                                            <option value="low">low</option>
                                            <option value="medium">medium</option>
                                            <option value="high">high</option>
                                            <option value="xhigh">xhigh</option>
                                        </select>
                                    </div>

                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">Exclude reasoning from response:</label>
                                        <div className="flex items-center gap-2">
                                            <input
                                                type="checkbox"
                                                checked={(settings.aiSettings as any)?.openrouterReasoningExclude ?? false}
                                                onChange={e => setSettings({
                                                    ...settings,
                                                    aiSettings: { ...settings.aiSettings, openrouterReasoningExclude: e.target.checked }
                                                })}
                                            />
                                            <span className="text-sm">Hide reasoning text (still used internally)</span>
                                        </div>
                                    </div>
                                </>
                            ) : (settings.aiSettings?.provider === 'bai') ? (
                                <>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">B.AI API Key:</label>
                                        <input
                                            type="password"
                                            value={(settings.aiSettings as any)?.baiApiKey || ''}
                                            onChange={e => {
                                                setBaiModels([]);
                                                setBaiModelsStatus({ state: 'idle' });
                                                setSettings({
                                                    ...settings,
                                                    aiSettings: { ...settings.aiSettings, baiApiKey: e.target.value }
                                                });
                                            }}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder="sk-..."
                                        />
                                        <p className="text-xs opacity-70">
                                            Sent from your browser straight to B.AI over HTTPS and stored only in this browser. It is never sent to the Sayanho backend.
                                        </p>
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">B.AI Model:</label>
                                        <input
                                            type="text"
                                            list="bai-model-options"
                                            value={(settings.aiSettings as any)?.baiModelName || BAI_DEFAULT_MODEL}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, baiModelName: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder={`e.g. ${BAI_DEFAULT_MODEL}`}
                                        />
                                        <datalist id="bai-model-options">
                                            {baiModels.map(id => <option key={id} value={id} />)}
                                        </datalist>
                                        <div className="flex items-center gap-3">
                                            <button
                                                type="button"
                                                onClick={loadBaiModels}
                                                disabled={baiModelsStatus.state === 'loading'}
                                                className="px-3 py-1.5 text-xs rounded border disabled:opacity-50"
                                                style={{ borderColor: colors.border, color: colors.text }}
                                            >
                                                {baiModelsStatus.state === 'loading' ? 'Loading…' : 'Fetch available models'}
                                            </button>
                                            {baiModelsStatus.message && (
                                                <span
                                                    className="text-xs"
                                                    style={{ color: baiModelsStatus.state === 'error' ? '#dc2626' : colors.text, opacity: baiModelsStatus.state === 'error' ? 1 : 0.7 }}
                                                >
                                                    {baiModelsStatus.message}
                                                </span>
                                            )}
                                        </div>
                                        {baiModels.length > 0 && (
                                            <select
                                                value=""
                                                onChange={e => {
                                                    if (!e.target.value) return;
                                                    setSettings({
                                                        ...settings,
                                                        aiSettings: { ...settings.aiSettings, baiModelName: e.target.value }
                                                    });
                                                }}
                                                className="w-full px-3 py-2 rounded border"
                                                style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            >
                                                <option value="">— pick from your available models —</option>
                                                {baiModels.map(id => <option key={id} value={id}>{id}</option>)}
                                            </select>
                                        )}
                                        <p className="text-xs opacity-70">
                                            Tool calling is required for the agent, so pick a model that supports functions (for example the GPT, Claude or DeepSeek families).
                                        </p>
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">B.AI Base URL:</label>
                                        <input
                                            type="text"
                                            value={(settings.aiSettings as any)?.baiBaseUrl || BAI_DEFAULT_BASE_URL}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, baiBaseUrl: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder={BAI_DEFAULT_BASE_URL}
                                        />
                                        <p className="text-xs opacity-70">
                                            Requests use the OpenAI-compatible <code>/chat/completions</code> endpoint on this base URL.
                                        </p>
                                    </div>
                                </>
                            ) : (settings.aiSettings?.provider === 'orcarouter') ? (
                                <>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">OrcaRouter API Key:</label>
                                        <input
                                            type="password"
                                            value={(settings.aiSettings as any)?.orcarouterApiKey || ''}
                                            onChange={e => {
                                                setOrcaModels([]);
                                                setOrcaModelsStatus({ state: 'idle' });
                                                setSettings({
                                                    ...settings,
                                                    aiSettings: { ...settings.aiSettings, orcarouterApiKey: e.target.value }
                                                });
                                            }}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder="sk-orca-..."
                                        />
                                        <p className="text-xs opacity-70">
                                            Sent from your browser straight to OrcaRouter over HTTPS and stored only in this browser. It is never sent to the Sayanho backend. Get one on the OrcaRouter dashboard — keys start with <code>sk-orca-</code>.
                                        </p>
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">OrcaRouter Model:</label>
                                        <input
                                            type="text"
                                            list="orca-model-options"
                                            value={(settings.aiSettings as any)?.orcarouterModelName || ORCA_DEFAULT_MODEL}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, orcarouterModelName: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder={`e.g. ${ORCA_DEFAULT_MODEL}`}
                                        />
                                        <datalist id="orca-model-options">
                                            {orcaModels.map(id => <option key={id} value={id} />)}
                                        </datalist>
                                        <div className="flex items-center gap-3">
                                            <button
                                                type="button"
                                                onClick={loadOrcaModels}
                                                disabled={orcaModelsStatus.state === 'loading'}
                                                className="px-3 py-1.5 text-xs rounded border disabled:opacity-50"
                                                style={{ borderColor: colors.border, color: colors.text }}
                                            >
                                                {orcaModelsStatus.state === 'loading' ? 'Loading…' : 'Fetch available models'}
                                            </button>
                                            {orcaModelsStatus.message && (
                                                <span
                                                    className="text-xs"
                                                    style={{ color: orcaModelsStatus.state === 'error' ? '#dc2626' : colors.text, opacity: orcaModelsStatus.state === 'error' ? 1 : 0.7 }}
                                                >
                                                    {orcaModelsStatus.message}
                                                </span>
                                            )}
                                        </div>
                                        {orcaModels.length > 0 && (
                                            <select
                                                value=""
                                                onChange={e => {
                                                    if (!e.target.value) return;
                                                    setSettings({
                                                        ...settings,
                                                        aiSettings: { ...settings.aiSettings, orcarouterModelName: e.target.value }
                                                    });
                                                }}
                                                className="w-full px-3 py-2 rounded border"
                                                style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            >
                                                <option value="">— pick from your available models —</option>
                                                {orcaModels.map(id => <option key={id} value={id}>{id}</option>)}
                                            </select>
                                        )}
                                        <p className="text-xs opacity-70">
                                            Model IDs are provider-prefixed (e.g. <code>openai/gpt-4o-mini</code>, <code>google/gemini-2.5-flash</code>). The agent needs a model that supports function calling — prefer a fixed model over <code>orcarouter/auto</code>, which picks a different model per request and is less reliable at structured tool output.
                                        </p>
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">OrcaRouter Base URL:</label>
                                        <input
                                            type="text"
                                            value={(settings.aiSettings as any)?.orcarouterBaseUrl || ORCA_DEFAULT_BASE_URL}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, orcarouterBaseUrl: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder={ORCA_DEFAULT_BASE_URL}
                                        />
                                        <p className="text-xs opacity-70">
                                            Requests use the OpenAI-compatible <code>/chat/completions</code> endpoint on this base URL.
                                        </p>
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">Reasoning effort:</label>
                                        <div className="flex items-center gap-2">
                                            <input
                                                type="checkbox"
                                                checked={(settings.aiSettings as any)?.orcarouterReasoningEnabled ?? false}
                                                onChange={e => setSettings({
                                                    ...settings,
                                                    aiSettings: { ...settings.aiSettings, orcarouterReasoningEnabled: e.target.checked }
                                                })}
                                            />
                                            <span className="text-sm">Enable reasoning (OrcaRouter reasoning_effort)</span>
                                        </div>
                                        <select
                                            value={(settings.aiSettings as any)?.orcarouterReasoningEffort || 'medium'}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, orcarouterReasoningEffort: e.target.value as any }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                        >
                                            <option value="minimal">minimal</option>
                                            <option value="low">low</option>
                                            <option value="medium">medium</option>
                                            <option value="high">high</option>
                                            <option value="max">max</option>
                                        </select>
                                        <p className="text-xs opacity-70">
                                            One syntax across providers — mapped to thinking budgets upstream. Only reasoning families use it; other models ignore it.
                                        </p>
                                    </div>
                                </>
                            ) : (settings.aiSettings?.provider === 'zai') ? (
                                <>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">Z.ai API Key:</label>
                                        <input
                                            type="password"
                                            value={(settings.aiSettings as any)?.zaiApiKey || ''}
                                            onChange={e => {
                                                setZaiModels([]);
                                                setZaiModelsStatus({ state: 'idle' });
                                                setSettings({
                                                    ...settings,
                                                    aiSettings: { ...settings.aiSettings, zaiApiKey: e.target.value }
                                                });
                                            }}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder="Create one under API Keys on the Z.ai open platform"
                                        />
                                        <p className="text-xs opacity-70">
                                            Stored only in this browser. Chat requests are relayed through your Sayanho backend (Z.ai blocks browser-direct chat calls); the key is forwarded, never stored there. Model fetching goes straight to Z.ai.
                                        </p>
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">Z.ai Model:</label>
                                        <input
                                            type="text"
                                            list="zai-model-options"
                                            value={(settings.aiSettings as any)?.zaiModelName || ZAI_DEFAULT_MODEL}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, zaiModelName: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder={`e.g. ${ZAI_DEFAULT_MODEL}`}
                                        />
                                        <datalist id="zai-model-options">
                                            {zaiModels.map(id => <option key={id} value={id} />)}
                                        </datalist>
                                        <div className="flex items-center gap-3">
                                            <button
                                                type="button"
                                                onClick={loadZaiModels}
                                                disabled={zaiModelsStatus.state === 'loading'}
                                                className="px-3 py-1.5 text-xs rounded border disabled:opacity-50"
                                                style={{ borderColor: colors.border, color: colors.text }}
                                            >
                                                {zaiModelsStatus.state === 'loading' ? 'Loading…' : 'Fetch available models'}
                                            </button>
                                            {zaiModelsStatus.message && (
                                                <span
                                                    className="text-xs"
                                                    style={{ color: zaiModelsStatus.state === 'error' ? '#dc2626' : colors.text, opacity: zaiModelsStatus.state === 'error' ? 1 : 0.7 }}
                                                >
                                                    {zaiModelsStatus.message}
                                                </span>
                                            )}
                                        </div>
                                        {zaiModels.length > 0 && (
                                            <select
                                                value=""
                                                onChange={e => {
                                                    if (!e.target.value) return;
                                                    setSettings({
                                                        ...settings,
                                                        aiSettings: { ...settings.aiSettings, zaiModelName: e.target.value }
                                                    });
                                                }}
                                                className="w-full px-3 py-2 rounded border"
                                                style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            >
                                                <option value="">— pick from your available models —</option>
                                                {zaiModels.map(id => <option key={id} value={id}>{id}</option>)}
                                            </select>
                                        )}
                                        <p className="text-xs opacity-70">
                                            Bare GLM codes (e.g. <code>glm-5.3</code>, <code>glm-4.7</code>, <code>glm-4.5-air</code>). The agent needs a model that supports function calling — the GLM-5 / GLM-4.7 / GLM-4.5 families do. For floor-plan images use a multimodal model such as <code>glm-5.3-flash</code>.
                                        </p>
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">Z.ai Base URL:</label>
                                        <input
                                            type="text"
                                            value={(settings.aiSettings as any)?.zaiBaseUrl || ZAI_DEFAULT_BASE_URL}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, zaiBaseUrl: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder={ZAI_DEFAULT_BASE_URL}
                                        />
                                        <p className="text-xs opacity-70">
                                            Requests use the OpenAI-compatible <code>/chat/completions</code> endpoint on this base URL. GLM Coding Plan keys must use <code>{ZAI_CODING_BASE_URL}</code> instead.
                                        </p>
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">Thinking mode:</label>
                                        <div className="flex items-center gap-2">
                                            <input
                                                type="checkbox"
                                                checked={(settings.aiSettings as any)?.zaiThinkingEnabled ?? true}
                                                onChange={e => setSettings({
                                                    ...settings,
                                                    aiSettings: { ...settings.aiSettings, zaiThinkingEnabled: e.target.checked }
                                                })}
                                            />
                                            <span className="text-sm">Enable chain-of-thought (Z.ai thinking type)</span>
                                        </div>
                                        <p className="text-xs opacity-70">
                                            Supported on GLM-4.5 and above. <code>glm-5.3</code> and <code>glm-5.3-flash</code> force thinking on — disabling it errors on those models.
                                        </p>
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">Reasoning effort (GLM-5.2+ only):</label>
                                        <div className="flex items-center gap-2">
                                            <input
                                                type="checkbox"
                                                checked={(settings.aiSettings as any)?.zaiReasoningEffortEnabled ?? false}
                                                onChange={e => setSettings({
                                                    ...settings,
                                                    aiSettings: { ...settings.aiSettings, zaiReasoningEffortEnabled: e.target.checked }
                                                })}
                                            />
                                            <span className="text-sm">Send reasoning_effort</span>
                                        </div>
                                        <select
                                            value={(settings.aiSettings as any)?.zaiReasoningEffort || 'max'}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, zaiReasoningEffort: e.target.value as any }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                        >
                                            <option value="low">low — light thinking</option>
                                            <option value="high">high — enhanced thinking</option>
                                            <option value="max">max — deep thinking (default)</option>
                                        </select>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">Mistral API Key:</label>
                                        <input
                                            type="password"
                                            value={(settings.aiSettings as any)?.mistralApiKey || ''}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, mistralApiKey: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder=""
                                        />
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">Mistral Model:</label>
                                        <input
                                            type="text"
                                            value={(settings.aiSettings as any)?.mistralModelName || 'mistral-small-latest'}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, mistralModelName: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder="e.g. mistral-small-latest"
                                        />
                                    </div>
                                    <div className="space-y-3">
                                        <label className="font-bold text-sm block">Mistral Base URL:</label>
                                        <input
                                            type="text"
                                            value={(settings.aiSettings as any)?.mistralBaseUrl || 'https://api.mistral.ai/v1'}
                                            onChange={e => setSettings({
                                                ...settings,
                                                aiSettings: { ...settings.aiSettings, mistralBaseUrl: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 rounded border"
                                            style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                            placeholder="https://api.mistral.ai/v1"
                                        />
                                    </div>
                                </>
                            )}

                            <div className="space-y-3">
                                <label className="font-bold text-sm block">Requests per minute:</label>
                                <input
                                    type="number"
                                    min="1"
                                    max="600"
                                    step="1"
                                    value={(settings.aiSettings as any)?.requestsPerMinute ?? 30}
                                    onChange={e => setSettings({
                                        ...settings,
                                        aiSettings: { ...settings.aiSettings, requestsPerMinute: Math.max(1, Math.min(600, parseInt(e.target.value || '1', 10))) }
                                    })}
                                    className="w-full px-3 py-2 rounded border"
                                    style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                />
                            </div>

                            <div className="space-y-3">
                                <label className="font-bold text-sm block">Retry on error:</label>
                                <div className="flex items-center gap-2">
                                    <input
                                        type="checkbox"
                                        checked={(settings.aiSettings as any)?.retryOnError ?? true}
                                        onChange={e => setSettings({
                                            ...settings,
                                            aiSettings: { ...settings.aiSettings, retryOnError: e.target.checked }
                                        })}
                                    />
                                    <span className="text-sm">Retry when the API says “retry after … seconds”</span>
                                </div>
                            </div>

                            <div className="space-y-3">
                                <label className="font-bold text-sm block">Max retry attempts:</label>
                                <input
                                    type="number"
                                    min="0"
                                    max="10"
                                    step="1"
                                    value={(settings.aiSettings as any)?.maxRetryAttempts ?? 2}
                                    onChange={e => setSettings({
                                        ...settings,
                                        aiSettings: { ...settings.aiSettings, maxRetryAttempts: Math.max(0, Math.min(10, parseInt(e.target.value || '0', 10))) }
                                    })}
                                    className="w-full px-3 py-2 rounded border"
                                    style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                />
                            </div>

                            <div className="space-y-3">
                                <label className="font-bold text-sm block">Max tool turns:</label>
                                <input
                                    type="number"
                                    min="1"
                                    max="100"
                                    step="1"
                                    value={(settings.aiSettings as any)?.maxToolTurns ?? 24}
                                    onChange={e => setSettings({
                                        ...settings,
                                        aiSettings: { ...settings.aiSettings, maxToolTurns: Math.max(1, Math.min(100, parseInt(e.target.value || '1', 10))) }
                                    })}
                                    className="w-full px-3 py-2 rounded border"
                                    style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                />
                            </div>

                            <div className="space-y-3">
                                <label className="font-bold text-sm block">Max tool calls:</label>
                                <input
                                    type="number"
                                    min="1"
                                    max="300"
                                    step="1"
                                    value={(settings.aiSettings as any)?.maxToolCalls ?? 60}
                                    onChange={e => setSettings({
                                        ...settings,
                                        aiSettings: { ...settings.aiSettings, maxToolCalls: Math.max(1, Math.min(300, parseInt(e.target.value || '1', 10))) }
                                    })}
                                    className="w-full px-3 py-2 rounded border"
                                    style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                />
                            </div>

                            <div className="space-y-3">
                                <label className="font-bold text-sm block">Legacy Base URL (Unused):</label>
                                <input
                                    type="text"
                                    value={(settings.aiSettings as any)?.baseUrl || ''}
                                    onChange={e => setSettings({
                                        ...settings,
                                        aiSettings: { ...settings.aiSettings, baseUrl: e.target.value }
                                    })}
                                    className="w-full px-3 py-2 rounded border"
                                    style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                    placeholder=""
                                />
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-6">
                            {/* Color Mode */}
                            <div className="space-y-3">
                                <label className="font-bold text-sm block">Image Color Mode:</label>
                                <div className="pl-4 space-y-2">
                                    <div className="flex items-center">
                                        <input
                                            type="radio"
                                            name="colorMode"
                                            checked={settings.saveImageInColor}
                                            onChange={() => setSettings({ ...settings, saveImageInColor: true })}
                                            className="mr-2"
                                        />
                                        <span className="text-sm">Color</span>
                                    </div>
                                    <div className="flex items-center">
                                        <input
                                            type="radio"
                                            name="colorMode"
                                            checked={!settings.saveImageInColor}
                                            onChange={() => setSettings({ ...settings, saveImageInColor: false })}
                                            className="mr-2"
                                        />
                                        <span className="text-sm">Black and White</span>
                                    </div>
                                </div>
                            </div>

                            {/* Display Options */}
                            <div className="space-y-3">
                                <label className="font-bold text-sm block">Display Options:</label>
                                <div className="pl-4 space-y-2">
                                    <div className="flex items-center">
                                        <input
                                            type="checkbox"
                                            checked={settings.showCurrentValues}
                                            onChange={e => setSettings({ ...settings, showCurrentValues: e.target.checked })}
                                            className="mr-2"
                                        />
                                        <span className="text-sm">Show current values</span>
                                    </div>
                                    <div className="flex items-center">
                                        <input
                                            type="checkbox"
                                            checked={settings.showCableSpecs}
                                            onChange={e => setSettings({ ...settings, showCableSpecs: e.target.checked })}
                                            className="mr-2"
                                        />
                                        <span className="text-sm">Show cable specifications</span>
                                    </div>
                                    <div className="flex items-center">
                                        <input
                                            type="checkbox"
                                            checked={settings.showEarthing !== false}
                                            onChange={e => setSettings({ ...settings, showEarthing: e.target.checked })}
                                            className="mr-2"
                                        />
                                        <span className="text-sm">Show earthing network (dashed green)</span>
                                    </div>
                                </div>
                            </div>

                            {/* Connector Spec Text Font Size */}
                            <div className="flex items-center justify-between">
                                <label className="font-bold text-sm">Connector Spec Text Font Size:</label>
                                <input
                                    type="number"
                                    min="6"
                                    max="20"
                                    step="1"
                                    value={settings.connectorSpecTextFontSize}
                                    onChange={e => setSettings({ ...settings, connectorSpecTextFontSize: parseInt(e.target.value) })}
                                    className="w-24 px-2 py-1 rounded border text-right"
                                    style={{ backgroundColor: colors.canvasBackground, borderColor: colors.border, color: colors.text }}
                                />
                            </div>
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="px-4 py-3 border-t flex justify-end space-x-3" style={{ borderColor: colors.border, backgroundColor: colors.panelBackground }}>
                    <button
                        onClick={handleReset}
                        className="px-4 py-2 text-sm rounded hover:bg-gray-200 dark:hover:bg-gray-700 mr-auto"
                        style={{ color: colors.text }}
                    >
                        Reset to Defaults
                    </button>
                    <button
                        onClick={onClose}
                        className="px-4 py-2 text-sm rounded hover:bg-gray-200 dark:hover:bg-gray-700"
                        style={{ color: colors.text }}
                    >
                        Cancel
                    </button>
                    <button
                        onClick={handleSave}
                        className="px-4 py-2 text-sm rounded bg-blue-600 text-white hover:bg-blue-700"
                    >
                        OK
                    </button>
                </div>
            </div>

        </div>
    );
};
