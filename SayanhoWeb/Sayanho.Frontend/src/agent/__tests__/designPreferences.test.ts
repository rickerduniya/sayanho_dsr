import { describe, it, expect, beforeEach, vi } from 'vitest';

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

import {
    DEFAULT_AGENT_DESIGN_PREFERENCES,
    DEFAULT_PRESET_GOALS,
    buildAgentGoalWithPreferences,
    hasCustomAgentPreferences
} from '../designPreferences';
import { ApplicationSettings } from '../../utils/ApplicationSettings';

describe('agent designPreferences & persisted presets', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('returns the unmodified goal when all preferences are at defaults', () => {
        const base = DEFAULT_PRESET_GOALS[0].goal;
        expect(hasCustomAgentPreferences(DEFAULT_AGENT_DESIGN_PREFERENCES)).toBe(false);
        expect(buildAgentGoalWithPreferences(base, DEFAULT_AGENT_DESIGN_PREFERENCES)).toBe(base);
    });

    it('appends customized design preferences and custom notes to the goal prompt', () => {
        const customPrefs = {
            ...DEFAULT_AGENT_DESIGN_PREFERENCES,
            buildingProfile: 'commercial' as const,
            preferredFanType: 'ceiling_fan_point' as const,
            socketRouting: 'always_spn' as const,
            pauseAtMilestones: false,
            customNotes: 'Use Havells FRLS wires'
        };

        expect(hasCustomAgentPreferences(customPrefs)).toBe(true);
        const prompt = buildAgentGoalWithPreferences(DEFAULT_PRESET_GOALS[0].goal, customPrefs);
        expect(prompt).toContain('[USER DESIGN PREFERENCES');
        expect(prompt).toContain('commercial/institutional');
        expect(prompt).toContain('ceiling_fan_point');
        expect(prompt).toContain('dedicated `SPN DB` ways');
        expect(prompt).toContain('Do NOT pause for milestone review');
        expect(prompt).toContain('Use Havells FRLS wires');
    });

    it('persists and resets design preferences and custom preset prompts via ApplicationSettings', () => {
        ApplicationSettings.saveAgentDesignPreferences({
            ...DEFAULT_AGENT_DESIGN_PREFERENCES,
            residentialLighting: 'tube_light',
            includeEstimateSummary: false,
            customNotes: 'Keep AC clear of wardrobe'
        });

        const loadedPrefs = ApplicationSettings.getAgentDesignPreferences();
        expect(loadedPrefs.residentialLighting).toBe('tube_light');
        expect(loadedPrefs.includeEstimateSummary).toBe(false);
        expect(loadedPrefs.customNotes).toBe('Keep AC clear of wardrobe');

        ApplicationSettings.saveAgentCustomPreset('cpwd-full', 'My custom CPWD run goal');
        expect(ApplicationSettings.getAgentCustomPresets()['cpwd-full']).toBe('My custom CPWD run goal');

        ApplicationSettings.resetAgentCustomPreset('cpwd-full');
        expect(ApplicationSettings.getAgentCustomPresets()['cpwd-full']).toBeUndefined();

        const resetPrefs = ApplicationSettings.resetAgentDesignPreferences();
        expect(resetPrefs).toEqual(DEFAULT_AGENT_DESIGN_PREFERENCES);
        expect(ApplicationSettings.getAgentDesignPreferences()).toEqual(DEFAULT_AGENT_DESIGN_PREFERENCES);
    });
});
