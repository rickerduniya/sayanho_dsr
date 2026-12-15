export interface AgentDesignPreferences {
    buildingProfile: 'auto' | 'residential' | 'commercial';
    preferredFanType: 'bldc_ceiling_fan' | 'ceiling_fan_point';
    residentialLighting: 'mixed' | 'tube_light' | 'bulb';
    commercialFixture: 'led_panel_2x2' | 'led_batten_4ft' | 'led_downlight';
    socketRouting: 'spn_first_psb_fallback' | 'always_spn' | 'prefer_psb';
    preferredAcType: 'auto' | 'ac_point' | 'split_ac';
    pauseAtMilestones: boolean;
    includeEstimateSummary: boolean;
    customNotes: string;
}

export const DEFAULT_AGENT_DESIGN_PREFERENCES: AgentDesignPreferences = {
    buildingProfile: 'auto',
    preferredFanType: 'bldc_ceiling_fan',
    residentialLighting: 'mixed',
    commercialFixture: 'led_panel_2x2',
    socketRouting: 'spn_first_psb_fallback',
    preferredAcType: 'auto',
    pauseAtMilestones: true,
    includeEstimateSummary: true,
    customNotes: ''
};

export interface PresetGoal {
    id: string;
    label: string;
    goal: string;
}

/**
 * Ready-made goals phrased the way the workflow skill expects.
 * Users can edit and save overrides for each preset in ApplicationSettings.
 */
export const DEFAULT_PRESET_GOALS: PresetGoal[] = [
    {
        id: 'cpwd-full',
        label: 'Design complete CPWD electrical system (Residential / Commercial)',
        goal: 'Design the complete electrical installation for the loaded floor plan(s) per CPWD DSR 2025: classify all rooms cleanly, place luminaires (use layout_suggest_led_grid for commercial/office/conference/classroom/server rooms or wall lights for residential), prefer BEE BLDC or duty-specific fans (Ceiling/Exhaust/Wall/Pedestal), place 5A boards, HVAC (layout_suggest_ac_sizing) & geyser points, add point switch boards & distribution boards (SPN DB, HTPN, VTPN, or LT Panel/DG/UPS/APFC/Lifts if commercial), build and wire the SLD, run sld_auto_rate, validate everything, and finish with get_cpwd_estimate_summary. Follow electrical-design-workflow and cpwd-commercial-systems skills and pause for review at milestones.'
    },
    {
        id: 'loads-only',
        label: 'Place loads only (Lighting, Fans & HVAC)',
        goal: 'Place only the electrical loads on the floor plan: light points (wall-mounted residential or lumen-grid LEDs via layout_suggest_led_grid), separated fans (BLDC/Ceiling, Exhaust on wet/kitchen boundary walls, Wall/Pedestal where needed), 5A socket boards, AC points (check tonnage with layout_suggest_ac_sizing), geyser points, and the call bell. Do not place distribution boards, point switch boards, or generate the SLD yet.'
    },
    {
        id: 'boards-sld',
        label: 'Add boards, substation/standby & wire SLD',
        goal: 'The loads are already placed on the floor plan. Add point switch boards, size and place distribution boards (SPN DB, HTPN, VTPN) plus any required commercial/standby panels (LT Cubical Panel, DG Set, UPS, APFC Panel) and the Source, then run layout_build_sld, wire everything cleanly, run sld_auto_rate, validate both views, and summarize the CPWD BOQ cost.'
    },
    {
        id: 'fire-qa',
        label: 'Fire alarm (IS 2189), compliance QA & cost audit',
        goal: 'Audit the current layout and SLD: check IS 2189 fire alarm coverage with layout_validate_fire_alarm (place missing FACP, smoke/heat detectors, MCP or hooter/strobe if fire alarm is incomplete), run layout_validate and validate_diagram, fix all reported errors, run sld_auto_rate if needed, and report the full CPWD DSR 2025 cost breakdown via get_cpwd_estimate_summary.'
    }
];

export function hasCustomAgentPreferences(prefs: AgentDesignPreferences): boolean {
    return (
        prefs.buildingProfile !== DEFAULT_AGENT_DESIGN_PREFERENCES.buildingProfile ||
        prefs.preferredFanType !== DEFAULT_AGENT_DESIGN_PREFERENCES.preferredFanType ||
        prefs.residentialLighting !== DEFAULT_AGENT_DESIGN_PREFERENCES.residentialLighting ||
        prefs.commercialFixture !== DEFAULT_AGENT_DESIGN_PREFERENCES.commercialFixture ||
        prefs.socketRouting !== DEFAULT_AGENT_DESIGN_PREFERENCES.socketRouting ||
        prefs.preferredAcType !== DEFAULT_AGENT_DESIGN_PREFERENCES.preferredAcType ||
        prefs.pauseAtMilestones !== DEFAULT_AGENT_DESIGN_PREFERENCES.pauseAtMilestones ||
        prefs.includeEstimateSummary !== DEFAULT_AGENT_DESIGN_PREFERENCES.includeEstimateSummary ||
        prefs.customNotes.trim().length > 0
    );
}

/**
 * Formats non-default saved preferences into a compact instruction block
 * appended to agent goals so user preferences override generic defaults.
 */
export function formatAgentPreferencesBlock(prefs: AgentDesignPreferences): string {
    const lines: string[] = [];

    if (prefs.buildingProfile === 'residential') {
        lines.push('- Building Profile: Treat the loaded floor plan as residential unless clearly labeled otherwise.');
    } else if (prefs.buildingProfile === 'commercial') {
        lines.push('- Building Profile: Treat the loaded floor plan as commercial/institutional (load cpwd-commercial-systems, use layout_suggest_led_grid and commercial boards/standby equipment as appropriate).');
    }

    if (prefs.preferredFanType === 'ceiling_fan_point') {
        lines.push('- Ceiling Fans: Use standard AC Ceiling Fans (`ceiling_fan_point`) instead of BLDC fans.');
    }

    if (prefs.residentialLighting === 'tube_light') {
        lines.push('- Residential Lighting: Prefer wall-mounted `tube_light` fittings across dry rooms (reserve `bulb` / `led_bulkhead` for tight wet/balcony areas).');
    } else if (prefs.residentialLighting === 'bulb') {
        lines.push('- Residential Lighting: Prefer wall-mounted `bulb` points instead of `tube_light` fittings.');
    }

    if (prefs.commercialFixture === 'led_batten_4ft') {
        lines.push('- Commercial LED Grid Fixture: Use `fixtureType: "led_batten_4ft"` with `layout_suggest_led_grid`.');
    } else if (prefs.commercialFixture === 'led_downlight') {
        lines.push('- Commercial LED Grid Fixture: Use `fixtureType: "led_downlight"` with `layout_suggest_led_grid`.');
    }

    if (prefs.socketRouting === 'always_spn') {
        lines.push('- 6A / 5A Socket Routing: ALWAYS feed `avg_5a_switch_board` sockets from dedicated `SPN DB` ways (do not tap them off `Point Switch Board` internal bars).');
    } else if (prefs.socketRouting === 'prefer_psb') {
        lines.push('- 6A / 5A Socket Routing: Prefer tapping `avg_5a_switch_board` sockets off `Point Switch Board` internal bars whenever within the <= 9 outputs and <= 800 W IS 732 limit.');
    }

    if (prefs.preferredAcType === 'ac_point') {
        lines.push('- HVAC / AC Component Type: Use `ac_point` for room air conditioning outlets.');
    } else if (prefs.preferredAcType === 'split_ac') {
        lines.push('- HVAC / AC Component Type: Use `split_ac` for room air conditioning units.');
    }

    if (!prefs.pauseAtMilestones) {
        lines.push('- Milestone Reviews: Do NOT pause for milestone review (`request_review`) — execute autonomously through completion unless blocked by missing data.');
    }

    if (!prefs.includeEstimateSummary) {
        lines.push('- Cost Estimate: Do NOT run `get_cpwd_estimate_summary` unless explicitly asked.');
    }

    const notes = prefs.customNotes.trim();
    if (notes) {
        lines.push(`- Additional User Preferences: ${notes}`);
    }

    return lines.join('\n');
}

export function buildAgentGoalWithPreferences(baseGoal: string, prefs: AgentDesignPreferences): string {
    const trimmed = baseGoal.trim();
    const block = formatAgentPreferencesBlock(prefs);
    if (!block) return trimmed;
    return `${trimmed}\n\n[USER DESIGN PREFERENCES — follow strictly, overriding generic defaults where specified]\n${block}`;
}
