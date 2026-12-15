// Skill registry.
//
// Skills are markdown documents holding the domain knowledge the agent needs:
// the master design workflow, 5 deep layer-specific specialist skills, board
// sizing, SLD wiring rules, and CPWD commercial/substation extensions. Keeping
// them as on-demand files keeps the static system prompt compact and preserves
// prompt caching while enabling even lightweight vision LLMs to design
// professional, standards-compliant, architecturally sound electrical layouts.

import workflowSkill from './skills/electrical-design-workflow.md?raw';
import loadPlacementSkill from './skills/load-placement.md?raw';
import fansVentilationSkill from './skills/specialist-fans-ventilation.md?raw';
import lightingSkill from './skills/specialist-lighting.md?raw';
import switchboardsSkill from './skills/specialist-switchboards.md?raw';
import plugSocketsSkill from './skills/specialist-plug-sockets.md?raw';
import hvacWaterHeatingSkill from './skills/specialist-hvac-waterheating.md?raw';
import boardSizingSkill from './skills/board-sizing.md?raw';
import connectionRulesSkill from './skills/connection-rules.md?raw';
import cpwdCommercialSkill from './skills/cpwd-commercial-systems.md?raw';

export interface Skill {
    name: string;
    description: string;
    /** Which half of the app the skill is about, for the agent's benefit. */
    appliesTo: 'layout' | 'sld' | 'layout+sld';
    content: string;
}

/** Strip the YAML front matter so it does not confuse the model. */
const stripFrontMatter = (raw: string): string =>
    raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim();

export const SKILLS: Skill[] = [
    {
        name: 'electrical-design-workflow',
        description: 'Master layout-first workflow across all 27 room types: floor plan & vision audit → Layer 1 fans → Layer 2 lighting → Layer 3 switchboards → Layer 4 plug sockets → Layer 5 AC/geyser → Layer 6 DBs & validation → SLD → auto-rate → verification. Load this first for any design request.',
        appliesTo: 'layout+sld',
        content: stripFrontMatter(workflowSkill)
    },
    {
        name: 'specialist-fans-ventilation',
        description: 'Layer 1 master specialist: BLDC/AC ceiling fans, 1200 mm sweep & furniture alignment, narrow/merged room rules, Wall Fan / Pedestal Fan circulators, and external-wall exhaust fan airflow physics.',
        appliesTo: 'layout',
        content: stripFrontMatter(fansVentilationSkill)
    },
    {
        name: 'specialist-lighting',
        description: 'Layer 2 master specialist: residential wall-mounted tube_light/bulb, weatherproof bulkheads, commercial LED grids & sensors, IS 3646 lux, deterministic wall-scoring rubric (window/wardrobe/bed/glare), task shadow rules, and fan-strobe clearance.',
        appliesTo: 'layout',
        content: stripFrontMatter(lightingSkill)
    },
    {
        name: 'specialist-switchboards',
        description: 'Layer 3 master specialist: point_switch_board sizing (IS 732 max 9 outputs / 800 W cap), true door latch-side ergonomics, wet-room outside placement, multi-door/two-way logic, and entrance call_bell.',
        appliesTo: 'layout',
        content: stripFrontMatter(switchboardsSkill)
    },
    {
        name: 'specialist-plug-sockets',
        description: 'Layer 4 master specialist: 6A (avg_5a_switch_board), 16A (power_socket_16a), and 32A socket furniture-zone placement across all room types, plus the Dual-Topology circuit rule (SPN DB way vs. Point Switch Board internal-bar fallback).',
        appliesTo: 'layout+sld',
        content: stripFrontMatter(plugSocketsSkill)
    },
    {
        name: 'specialist-hvac-waterheating',
        description: 'Layer 5 master specialist: ac_point/split_ac/window_ac/cassette_ac (external wall, drainage, comfort throw, tonnage, clearance) and geyser_point (bathroom wet-zone, shower/exhaust separation, dry-zone switch).',
        appliesTo: 'layout',
        content: stripFrontMatter(hvacWaterHeatingSkill)
    },
    {
        name: 'board-sizing',
        description: 'Layer 6 specialist: counting and sizing SPN DB / HTPN / VTPN / LT Cubical Panel / Rising Mains / Busbar Chamber / VCB / Transformer / DG / APFC / UPS / Lifts, valid configurations, and Source phase voltage.',
        appliesTo: 'layout+sld',
        content: stripFrontMatter(boardSizingSkill)
    },
    {
        name: 'connection-rules',
        description: 'Exact SLD wiring map and connection point keys across residential (including PSB internal-bar socket fallback), commercial, substation, DG/UPS/APFC, Lifts, Earthing, and Fire Alarm.',
        appliesTo: 'sld',
        content: stripFrontMatter(connectionRulesSkill)
    },
    {
        name: 'cpwd-commercial-systems',
        description: 'CPWD DSR 2025 & IS 3646 commercial/institutional design rules: lumen-method LED grids (layout_suggest_led_grid), AC tonnage sizing (layout_suggest_ac_sizing), substation/DG/UPS/APFC/Lifts, IS 2189 Fire Alarm coverage, and CPWD BOQ estimate summary.',
        appliesTo: 'layout+sld',
        content: stripFrontMatter(cpwdCommercialSkill)
    },
    {
        name: 'load-placement',
        description: 'Legacy combined quick-reference (prefer the 5 dedicated specialist-* skills above for full architectural, standards, and occupant precision).',
        appliesTo: 'layout',
        content: stripFrontMatter(loadPlacementSkill)
    }
];

export function getSkill(name: string): Skill | undefined {
    const q = (name || '').trim().toLowerCase();
    return SKILLS.find(s => s.name.toLowerCase() === q);
}

/** Compact index for the system prompt: names + descriptions, no bodies. */
export function getSkillIndex(): string {
    return SKILLS
        .map(s => `- ${s.name} (${s.appliesTo}): ${s.description}`)
        .join('\n');
}

export function listSkillNames(): string[] {
    return SKILLS.map(s => s.name);
}
