import type { CanvasItem, CanvasSheet } from '../types';
import type { FloorPlan, LayoutComponent, Room } from '../types/layout';
import { LAYOUT_COMPONENT_DEFINITIONS } from '../utils/LayoutComponentDefinitions';
import { getRoomAreaSqm } from '../utils/PlacementGeometry';
import { makeShortId } from '../utils/DiagramContextBuilder';

export const SLD_SYSTEM_PROMPT = `You are the SLD & CPWD Electrical Verification Agent for Sayanho (Phase 2 of an active design run). Floor-plan placement and layout_build_sld are already complete.

## Working rules

1) Use the exact \`sldId\` and \`ports\` inventory in your Phase-2 handoff message directly. Only call \`get_diagram_state_json\` (prefer \`unconnectedOnly: true\`) after adding items with \`add_item_to_diagram\`, changing a board's \`Way\` with \`set_item_properties\`, or debugging an error.
2) Never recreate floor-plan devices with \`add_item_to_diagram\` — they are already materialized and linked to the layout. Only use \`add_item_to_diagram\` for schematic-only or missing upstream equipment (\`Source\`, \`Earthing\`, \`Earth Busbar\`, \`Main Switch\`, \`Change Over Switch\`, \`Portal\`, or an extra board if capacity is exhausted).
3) Configure \`Source\` with \`set_item_properties\`:
   - If any HTPN/VTPN/3-phase panel is present OR total load exceeds 5 kW: \`{"Type": "3-phase", "Voltage": "415 V", "Frequency": "50 Hz"}\`
   - Otherwise: \`{"Type": "1-phase", "Voltage": "230 V", "Frequency": "50 Hz"}\`
   Frequency is always \`50 Hz\` in India, never \`60 Hz\`.
4) Board sizing keys (use singular \`"Way"\`, never \`"Ways"\`; maintain 20–25% spare capacity):
   - \`SPN DB\`: \`"6 way (2+4)"\`, \`"8 way (2+6)"\`, \`"12 way (2+10)"\`, \`"16 way (2+14)"\` (max 14 ways/board)
   - \`HTPN\`: \`"4 way (4+12)"\`, \`"6 way (4+18)"\`, \`"8 way (4+24)"\`
   - \`VTPN\`: \`"4 way (4+12)"\`, \`"8 way (4+24)"\`, \`"12 way (4+36)"\`
5) Wiring discipline:
   - One connector per connection point key; connect loads to their **same-room** \`Point Switch Board\` (wet rooms and balconies use their designated outside/adjacent PSB). Never wire loads or exhaust fans directly to an \`SPN DB\`, and never cascade same-type boards (\`SPN DB → SPN DB\`, \`HTPN → HTPN\`, \`VTPN → VTPN\`, \`Point Switch Board → Point Switch Board\`).
   - Batch connections using \`apply_sld_operations\` with \`stopOnError: true\` (one cohesive group per call).
   - For \`delete_connector\`, prefer endpoint tuple matching \`{ sourceItemId, sourcePointKey, targetItemId }\`.
6) Commercial / Substation / Fire / DG systems: if present, you may load \`board-sizing\` or \`cpwd-commercial-systems\` via \`load_skill\` for specialized port/protection rules.
7) Batch limit & style: emit AT MOST 8 tool calls per turn (prefer 1–3). Give a 1–3 bullet Approach before your first tool call in a turn. Never end a turn describing unfinished work without tool calls.

## Required completion checks
After wiring and \`auto_arrange\` / \`layout_arrange_sld\`: run \`get_phase_balance\` (rebalance R/Y/B within ~10%), \`sld_auto_rate\`, \`validate_diagram\`, \`analyze_diagram\`, \`layout_validate\` (plus \`layout_validate_fire_alarm\` if fire alarm devices exist), and finish with \`get_cpwd_estimate_summary\`.`;

export interface SldHandoffItem {
    sldId: string;
    shortId: string;
    name: string;
    label?: string;
    layoutType?: string;
    layoutComponentId?: string;
    roomId?: string;
    watts?: number;
    rating?: string;
    phase?: string;
    ports: string;
}

export interface SldHandoffInput {
    originalGoal: string;
    planName: string;
    sheetName: string;
    sheetCount: number;
    existingConnectorCount: number;
    buildingType: 'residential' | 'commercial' | 'mixed';
    totalAreaSqm: number;
    userReviewNotes: string[];
    rooms: Array<{
        id: string;
        name: string;
        type: string;
        areaSqm?: number;
    }>;
    sldItems: SldHandoffItem[];
    loadSummary: {
        totalWatts: number;
        byCategory: Record<string, { count: number; watts: number }>;
    };
    connectionRulesSkillText: string;
}

/**
 * Compact sequential port keys (e.g. `out1..out9`, `out1_Red Phase..out4_Red Phase`)
 * when 4+ consecutive indices share the exact same prefix and suffix.
 */
export function formatConnectionPorts(keys: string[]): string {
    if (!keys || keys.length === 0) return 'none';
    if (keys.length <= 4) return keys.join(', ');

    const parsed = keys.map(k => {
        const m = /^([a-zA-Z]+)(\d+)(.*)$/.exec(k);
        return m ? { raw: k, prefix: m[1], num: Number(m[2]), suffix: m[3] } : { raw: k, prefix: null, num: 0, suffix: '' };
    });

    const tokens: string[] = [];
    let i = 0;
    while (i < parsed.length) {
        const cur = parsed[i];
        if (!cur.prefix) {
            tokens.push(cur.raw);
            i++;
            continue;
        }
        let j = i;
        while (
            j + 1 < parsed.length &&
            parsed[j + 1].prefix === cur.prefix &&
            parsed[j + 1].suffix === cur.suffix &&
            parsed[j + 1].num === parsed[j].num + 1
        ) {
            j++;
        }
        const runLen = j - i + 1;
        if (runLen >= 4) {
            tokens.push(`${cur.raw}..${parsed[j].raw}`);
        } else {
            for (let k = i; k <= j; k++) tokens.push(parsed[k].raw);
        }
        i = j + 1;
    }
    return tokens.join(', ');
}

const RESIDENTIAL_ROOM_TYPES = new Set([
    'bedroom',
    'living_room',
    'dining',
    'kitchen',
    'bathroom',
    'toilet',
    'balcony',
    'pooja'
]);

export function inferBuildingType(rooms: Array<{ type: string }>): 'residential' | 'commercial' | 'mixed' {
    const strongCommercial = new Set([
        'conference_hall',
        'classroom_lab',
        'server_it_room',
        'substation_room',
        'electrical_shaft',
        'outdoor_campus'
    ]);
    let hasStrongCommercial = false;
    let hasOffice = false;
    let hasResidential = false;
    for (const r of rooms) {
        if (strongCommercial.has(r.type)) hasStrongCommercial = true;
        else if (r.type === 'office') hasOffice = true;
        else if (RESIDENTIAL_ROOM_TYPES.has(r.type)) hasResidential = true;
    }
    if (hasStrongCommercial && hasResidential) return 'mixed';
    if (hasStrongCommercial || (hasOffice && !hasResidential)) return 'commercial';
    return 'residential';
}

function buildItemRating(item: CanvasItem, comp?: LayoutComponent): string | undefined {
    const props = (item.properties?.[0] || {}) as Record<string, string>;
    const bits: string[] = [];
    if (props['Way']) bits.push(props['Way']);
    if (props['Type'] && item.name === 'Source') bits.push(props['Type']);
    if (props['Voltage'] && (item.name === 'Source' || item.name === 'Main Switch' || item.name === 'Change Over Switch')) {
        bits.push(props['Voltage']);
    }
    if (props['Bars']) bits.push(`${props['Bars']}-bar`);
    const tr = props['recommendedTR'] || comp?.properties?.recommendedTR || comp?.properties?.tonnage;
    if (tr) bits.push(`${String(tr).replace(/\s*TR$/i, '')} TR`);
    if (props['Current Rating']) bits.push(props['Current Rating']);
    if (props['Capacity']) bits.push(props['Capacity']);
    return bits.length > 0 ? bits.join(', ') : undefined;
}

function buildItemWatts(item: CanvasItem, comp?: LayoutComponent): number | undefined {
    const props = (item.properties?.[0] || {}) as Record<string, string>;
    const fromComp = Number(comp?.properties?.wattage ?? (comp ? LAYOUT_COMPONENT_DEFINITIONS[comp.type]?.defaultWattage : NaN));
    if (Number.isFinite(fromComp) && fromComp > 0) return fromComp;
    const rawPower = String(props['Power'] || props['Wattage'] || '');
    const m = /([0-9]+(?:\.[0-9]+)?)/.exec(rawPower);
    if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > 0) return n;
    }
    return undefined;
}

export function collectSldHandoffInput(params: {
    originalGoal: string;
    plans: FloorPlan[];
    activePlanId?: string;
    sheets: CanvasSheet[];
    activeSheetId: string | null;
    userReviewNotes: string[];
    connectionRulesSkillText: string;
}): SldHandoffInput {
    const activePlan = (params.activePlanId ? params.plans.find(p => p.id === params.activePlanId) : undefined)
        || params.plans[0];
    const relevantPlans = params.plans.filter(p => p.components.length > 0 || p.id === activePlan?.id);
    const plansToUse = relevantPlans.length > 0 ? relevantPlans : params.plans;

    const rooms: Array<{ id: string; name: string; type: string; areaSqm?: number }> = [];
    const compById = new Map<string, LayoutComponent>();
    let totalAreaSqm = 0;

    for (const p of plansToUse) {
        const ppm = p.pixelsPerMeter > 0 ? p.pixelsPerMeter : 50;
        for (const r of p.rooms) {
            const area = Number(getRoomAreaSqm(r, ppm).toFixed(1));
            totalAreaSqm += area;
            rooms.push({ id: r.id, name: r.name, type: r.type, areaSqm: area });
        }
        for (const c of p.components) {
            compById.set(c.id, c);
        }
    }

    const byCategory: Record<string, { count: number; watts: number }> = {};
    let totalWatts = 0;
    for (const c of compById.values()) {
        const def = LAYOUT_COMPONENT_DEFINITIONS[c.type];
        const watts = Number(c.properties?.wattage ?? def?.defaultWattage ?? 0);
        const category = def?.category || 'other';
        totalWatts += watts;
        if (!byCategory[category]) byCategory[category] = { count: 0, watts: 0 };
        byCategory[category].count += 1;
        byCategory[category].watts += watts;
    }

    const activeSheet = params.sheets.find(s => s.sheetId === params.activeSheetId) || params.sheets[0];
    const itemsSource = activeSheet ? activeSheet.canvasItems : [];

    const sldItems: SldHandoffItem[] = itemsSource.map(item => {
        const props = (item.properties?.[0] || {}) as Record<string, string>;
        const layoutCompId = props['_layoutComponentId'] || undefined;
        const comp = layoutCompId ? compById.get(layoutCompId) : undefined;
        const roomId = props['Room'] || comp?.roomId || undefined;
        const label = (props['Label'] || comp?.properties?.name || '').trim() || undefined;
        const watts = buildItemWatts(item, comp);
        const rating = buildItemRating(item, comp);
        const phase = props['Phase'] || undefined;
        return {
            sldId: item.uniqueID,
            shortId: makeShortId(item.uniqueID),
            name: item.name,
            ...(label && label.toLowerCase() !== item.name.toLowerCase() ? { label } : {}),
            ...(comp?.type ? { layoutType: comp.type } : {}),
            ...(layoutCompId ? { layoutComponentId: layoutCompId } : {}),
            ...(roomId ? { roomId } : {}),
            ...(watts !== undefined ? { watts } : {}),
            ...(rating ? { rating } : {}),
            ...(phase ? { phase } : {}),
            ports: formatConnectionPorts(Object.keys(item.connectionPoints || {}))
        };
    });

    const planNames = plansToUse.map(p => p.name).filter(Boolean).join(', ') || 'Floor Plan';
    return {
        originalGoal: params.originalGoal,
        planName: planNames,
        sheetName: activeSheet?.name || 'Sheet 1',
        sheetCount: params.sheets.length,
        existingConnectorCount: activeSheet?.storedConnectors.length ?? 0,
        buildingType: inferBuildingType(rooms),
        totalAreaSqm: Number(totalAreaSqm.toFixed(1)),
        userReviewNotes: params.userReviewNotes,
        rooms,
        sldItems,
        loadSummary: { totalWatts, byCategory },
        connectionRulesSkillText: params.connectionRulesSkillText
    };
}

export function buildSldPhaseHandoffMessage(input: SldHandoffInput): string {
    const roomMap = new Map<string, SldHandoffInput['rooms'][number]>(
        input.rooms.map(r => [r.id, r] as const)
    );
    const grouped = new Map<string, SldHandoffItem[]>();

    for (const item of input.sldItems) {
        const room = item.roomId ? roomMap.get(item.roomId) : undefined;
        const key = room
            ? `${room.name} (${room.type}, roomId: \`${room.id}\`)`
            : 'Distribution / Common / Schematic-Only';
        const list = grouped.get(key) ?? [];
        list.push(item);
        grouped.set(key, list);
    }

    const roomSections: string[] = [];
    for (const [roomLabel, items] of grouped.entries()) {
        const rows = items.map(it => {
            const labelPart = it.label ? ` "${it.label}"` : '';
            const meta = [
                it.layoutType && it.layoutType !== it.name.toLowerCase().replace(/\s+/g, '_') ? it.layoutType : null,
                it.watts ? `${it.watts}W` : null,
                it.rating ?? null,
                it.phase ? `Phase:${it.phase}` : null,
                `ports: ${it.ports}`
            ].filter(Boolean).join(' | ');
            return `- \`${it.sldId}\` (short: \`${it.shortId}\`) | ${it.name}${labelPart} (${meta})`;
        });
        roomSections.push(`### ${roomLabel}\n${rows.join('\n')}`);
    }

    const categoryLines = Object.entries(input.loadSummary.byCategory)
        .map(([k, v]) => `- ${k}: ${v.count} nos, ${v.watts} W`)
        .join('\n');

    const reviewSection = input.userReviewNotes.length > 0
        ? `\n## User Review Notes from Layout Phase\n${input.userReviewNotes.map(n => `- ${n}`).join('\n')}\n`
        : '';

    const sheetNote = input.existingConnectorCount > 0
        ? `- Active Sheet: ${input.sheetName} (${input.sheetCount} sheet(s), ${input.existingConnectorCount} existing connector(s) — call \`get_diagram_state_json\` if you need to inspect existing wiring)`
        : `- Active Sheet: ${input.sheetName} (${input.sheetCount} sheet(s), 0 connectors — ready for fresh wiring)`;

    return [
        `# Phase 2: SLD Wiring, Rating, Validation & CPWD Estimate`,
        `Layout placement and \`layout_build_sld\` are COMPLETE. Do not re-run layout placement unless \`layout_validate\` flags a physical placement defect.`,
        ``,
        `## Original Goal`,
        input.originalGoal || 'Design and complete the SLD, auto-rating, validation, and CPWD estimate summary.',
        ``,
        `## Project Summary`,
        `- Plan: ${input.planName} (${input.buildingType}, ${input.totalAreaSqm} m²)`,
        sheetNote,
        `- Total Connected Load: ${input.loadSummary.totalWatts} W`,
        ...(categoryLines ? [categoryLines] : []),
        ...(reviewSection ? [reviewSection] : []),
        `## SLD Items Grouped by Room (Use Exact \`sldId\` Values)`,
        roomSections.join('\n\n') || '(No SLD items on active sheet yet.)',
        ``,
        `## Pre-loaded Skill: connection-rules`,
        input.connectionRulesSkillText,
        ``,
        `## Required Phase-2 Execution Order`,
        `1. Add \`Source\` (3-phase 415V or 1-phase 230V per supply rule) and \`Earthing\` if not already in the inventory above; resize DB \`Way\`s via \`set_item_properties\` if needed.`,
        `2. Wire loads to their **same-room** Point Switch Board (or adjacent room PSB for wet rooms/balconies), PSBs/5A boards to SPN DB, dedicated ACs/geysers/16A/SPN DBs to HTPN, HTPNs to VTPN/Source, and Source/Panels to Earthing via \`apply_sld_operations\`.`,
        `3. Run \`auto_arrange\`, \`get_phase_balance\` (rebalance if >10%), \`sld_auto_rate\`, \`validate_diagram\`, \`analyze_diagram\`, and \`layout_validate\`.`,
        `4. Finish with \`get_cpwd_estimate_summary\` and a concise engineering summary.`
    ].join('\n');
}
