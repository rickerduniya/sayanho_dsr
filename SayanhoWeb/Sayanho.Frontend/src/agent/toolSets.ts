/**
 * Phase-based tool filtering for supervised Agent runs.
 *
 * Ordinary chat (`!agentHooks`) exposes all tools. During an active design run,
 * single-floor runs start in `'layout'` (hiding SLD wiring clutter until
 * `layout_build_sld`), and transition cleanly to `'sld'` right after
 * `layout_build_sld` completes so only SLD, verification, and BOQ tools remain
 * in the Phase-2 payload.
 */

export type AgentPhase = 'all' | 'layout' | 'sld';

export const LAYOUT_PHASE_TOOL_NAMES = new Set<string>([
    'load_skill',
    'request_review',
    'layout_list_floor_plans',
    'layout_set_active_floor_plan',
    'layout_get_plan_geometry',
    'layout_get_placed_components',
    'layout_get_component_catalog',
    'layout_set_room_info',
    'layout_set_rooms_info',
    'layout_suggest_positions',
    'layout_suggest_positions_batch',
    'layout_suggest_led_grid',
    'layout_suggest_ac_sizing',
    'layout_place_component',
    'layout_place_components',
    'layout_update_component',
    'layout_update_components',
    'layout_delete_component',
    'layout_add_text',
    'layout_update_text',
    'layout_delete_text',
    'layout_connect_components',
    'layout_delete_connection',
    'layout_capture_annotated_preview',
    'layout_get_load_summary',
    'layout_validate',
    'layout_validate_fire_alarm',
    'layout_build_sld'
]);

export const SLD_PHASE_TOOL_NAMES = new Set<string>([
    'get_diagram_state_json',
    'add_item_to_diagram',
    'set_active_sheet',
    'set_item_properties',
    'connect_items',
    'delete_connector',
    'apply_sld_operations',
    'auto_arrange',
    'layout_arrange_sld',
    'sld_auto_rate',
    'validate_diagram',
    'analyze_diagram',
    'get_phase_balance',
    'get_cpwd_estimate_summary',
    'request_review',
    'load_skill',
    // Verification and minimal post-SLD escape hatches
    'layout_get_load_summary',
    'layout_validate',
    'layout_validate_fire_alarm',
    'layout_update_components'
]);

function extractToolName(tool: any): string {
    if (!tool || typeof tool !== 'object') return '';
    if (typeof tool.name === 'string') return tool.name;
    if (tool.function && typeof tool.function.name === 'string') return tool.function.name;
    return '';
}

export function getToolsForPhase<T>(tools: T[], phase: AgentPhase): T[] {
    if (phase === 'all') return tools;
    const allowed = phase === 'layout' ? LAYOUT_PHASE_TOOL_NAMES : SLD_PHASE_TOOL_NAMES;
    return tools.filter(t => allowed.has(extractToolName(t)));
}
