// Component Mapping - Bi-directional SLD ↔ Layout synchronization mappings
// Covers all 42 Layout types and all SLD item names from CPWD_DSR_2025_Combined_Schedule.xlsx

import { LayoutComponentType } from '../types/layout';

export interface ComponentMapping {
    layoutType: LayoutComponentType;
    sldName: string;
    syncMode: 'oneToOne' | 'aggregate' | 'decompose';
    defaultProperties?: Record<string, string>;
    aggregateBy?: 'room' | 'circuit' | 'type';
}

export interface SyncResult {
    success: boolean;
    layoutComponentId?: string;
    sldItemId?: string;
    error?: string;
}

// =============================================================================
// SLD → LAYOUT MAP
// =============================================================================

export const SLD_TO_LAYOUT_MAP: Record<string, LayoutComponentType[]> = {
    // HT & Substation
    'VCB Panel':   ['vcb_panel'],
    'Transformer': ['transformer'],
    'DG Set':      ['dg_set'],

    // Distribution Boards & Risers
    'LT Cubical Panel': ['lt_cubical_panel'],
    'APFC Panel':       ['apfc_panel'],
    'UPS':              ['ups'],
    'Rising Mains':     ['rising_mains'],
    'Busbar Chamber':   ['busbar_chamber'],
    'VTPN':             ['vtpn_db'],
    'HTPN':             ['htpn_db'],
    'SPN DB':           ['spn_db'],

    // Switchgear & Protection
    'Main Switch':        ['main_switch'],
    'Change Over Switch': ['changeover_switch'],
    'MCCB':               ['mccb_enclosure'],
    'RCCB':               ['rccb'],

    // Switch Boards & Sockets
    'Point Switch Board':        ['point_switch_board'],
    'Avg. 5A Switch Board':      ['avg_5a_switch_board'],
    'Power & Industrial Socket': ['power_socket_16a', 'industrial_socket_32a'],

    // Lighting & Controls
    'LED Light':         ['led_downlight', 'led_panel_2x2', 'led_batten', 'led_bulkhead', 'led_street_light', 'led_flood_light'],
    'Lighting Controls': ['occupancy_sensor', 'daylight_sensor', 'lighting_timer'],
    'Pole Erection':     ['pole_erection'],
    'Bulb':              ['bulb'],
    'Tube Light':        ['tube_light'],

    // Fans
    'BLDC Fan':                       ['bldc_ceiling_fan'],
    'Ceiling Fan':                    ['ceiling_fan_point', 'ac_ceiling_fan'],
    'Exhaust Fan':                    ['exhaust_fan'],
    'Wall Fan':                       ['air_circulator'],
    'Pedestal Fan':                   ['pedestal_fan'],
    'Fans (AC, Exhaust, Circulator)': ['ac_ceiling_fan', 'exhaust_fan', 'air_circulator', 'pedestal_fan'],

    // HVAC & Appliances
    'Air Conditioning': ['split_ac', 'window_ac', 'cassette_ac'],
    'Lifts':            ['passenger_lift'],
    'AC Point':         ['ac_point'],
    'Split AC':         ['split_ac'],
    'Geyser Point':     ['geyser_point'],

    // Earthing & Fire Alarm
    'Earthing':            ['earthing_station'],
    'Earth Busbar':        ['earth_busbar'],
    'Lightning Conductor': ['lightning_conductor'],
    'Fire Alarm System':   ['facp', 'repeater_panel', 'smoke_detector', 'heat_detector', 'beam_detector', 'duct_detector', 'mcp', 'hooter_strobe', 'response_indicator', 'fa_module'],

    // Infrastructure & Others
    'Source':     ['source'],
    'Cable Tray': ['cable_tray'],
    'Call Bell':  ['call_bell'],
    'Bell':       ['call_bell'],
};

// =============================================================================
// LAYOUT → SLD MAP
// =============================================================================

export const LAYOUT_TO_SLD_MAP: Record<LayoutComponentType, string | null> = {
    // HT & Substation
    'vcb_panel':   'VCB Panel',
    'transformer': 'Transformer',
    'dg_set':      'DG Set',

    // Distribution Boards & Risers
    'lt_cubical_panel': 'LT Cubical Panel',
    'apfc_panel':       'APFC Panel',
    'ups':              'UPS',
    'rising_mains':     'Rising Mains',
    'busbar_chamber':   'Busbar Chamber',
    'vtpn_db':          'VTPN',
    'htpn_db':          'HTPN',
    'spn_db':           'SPN DB',

    // Switchgear & Protection
    'main_switch':       'Main Switch',
    'changeover_switch': 'Change Over Switch',
    'mccb_enclosure':    'MCCB',
    'rccb':              'RCCB',

    // Switch Boards & Sockets
    'point_switch_board':    'Point Switch Board',
    'avg_5a_switch_board':   'Avg. 5A Switch Board',
    'power_socket_16a':      'Power & Industrial Socket',
    'industrial_socket_32a': 'Power & Industrial Socket',

    // Lighting & Controls
    'led_downlight':    'LED Light',
    'led_panel_2x2':    'LED Light',
    'led_batten':       'LED Light',
    'led_bulkhead':     'LED Light',
    'led_street_light': 'LED Light',
    'led_flood_light':  'LED Light',
    'pole_erection':    'Pole Erection',
    'occupancy_sensor': 'Lighting Controls',
    'daylight_sensor':  'Lighting Controls',
    'lighting_timer':   'Lighting Controls',
    'bulb':             'Bulb',
    'tube_light':       'Tube Light',

    // Fans
    'bldc_ceiling_fan':  'BLDC Fan',
    'ac_ceiling_fan':    'Ceiling Fan',
    'ceiling_fan_point': 'Ceiling Fan',
    'exhaust_fan':       'Exhaust Fan',
    'air_circulator':    'Wall Fan',
    'pedestal_fan':      'Pedestal Fan',

    // HVAC & Appliances
    'window_ac':    'Air Conditioning',
    'split_ac':     'Air Conditioning',
    'cassette_ac':  'Air Conditioning',
    'passenger_lift': 'Lifts',
    'ac_point':     'AC Point',
    'geyser_point': 'Geyser Point',

    // Earthing & Fire Alarm
    'earthing_station':    'Earthing',
    'earth_busbar':        'Earth Busbar',
    'lightning_conductor': 'Lightning Conductor',
    'facp':                'Fire Alarm System',
    'repeater_panel':     'Fire Alarm System',
    'smoke_detector':     'Fire Alarm System',
    'heat_detector':      'Fire Alarm System',
    'beam_detector':      'Fire Alarm System',
    'duct_detector':      'Fire Alarm System',
    'mcp':                'Fire Alarm System',
    'hooter_strobe':      'Fire Alarm System',
    'response_indicator': 'Fire Alarm System',
    'fa_module':          'Fire Alarm System',

    // Infrastructure & Others
    'source':     'Source',
    'cable_tray': 'Cable Tray',
    'call_bell':  'Call Bell',
};

// =============================================================================
// SYNC RULES
// =============================================================================

export const COMPONENT_MAPPINGS: ComponentMapping[] = [
    // HT & Substation
    { layoutType: 'vcb_panel',   sldName: 'VCB Panel',   syncMode: 'oneToOne' },
    { layoutType: 'transformer', sldName: 'Transformer', syncMode: 'oneToOne' },
    { layoutType: 'dg_set',      sldName: 'DG Set',      syncMode: 'oneToOne' },

    // Distribution Boards & Risers
    { layoutType: 'lt_cubical_panel', sldName: 'LT Cubical Panel', syncMode: 'oneToOne' },
    { layoutType: 'apfc_panel',       sldName: 'APFC Panel',       syncMode: 'oneToOne' },
    { layoutType: 'ups',              sldName: 'UPS',              syncMode: 'oneToOne' },
    { layoutType: 'rising_mains',     sldName: 'Rising Mains',     syncMode: 'oneToOne' },
    { layoutType: 'busbar_chamber',   sldName: 'Busbar Chamber',   syncMode: 'oneToOne' },
    { layoutType: 'vtpn_db',          sldName: 'VTPN',             syncMode: 'oneToOne' },
    { layoutType: 'htpn_db',          sldName: 'HTPN',             syncMode: 'oneToOne' },
    { layoutType: 'spn_db',           sldName: 'SPN DB',           syncMode: 'oneToOne' },

    // Switchgear & Protection
    { layoutType: 'main_switch',       sldName: 'Main Switch',        syncMode: 'oneToOne' },
    { layoutType: 'changeover_switch', sldName: 'Change Over Switch', syncMode: 'oneToOne' },
    { layoutType: 'mccb_enclosure',    sldName: 'MCCB',               syncMode: 'oneToOne' },
    { layoutType: 'rccb',              sldName: 'RCCB',               syncMode: 'oneToOne' },

    // Switch Boards & Sockets
    { layoutType: 'point_switch_board',    sldName: 'Point Switch Board',        syncMode: 'oneToOne' },
    { layoutType: 'avg_5a_switch_board',   sldName: 'Avg. 5A Switch Board',      syncMode: 'oneToOne' },
    { layoutType: 'power_socket_16a',      sldName: 'Power & Industrial Socket', syncMode: 'oneToOne' },
    { layoutType: 'industrial_socket_32a', sldName: 'Power & Industrial Socket', syncMode: 'oneToOne' },

    // Lighting — aggregate room fixtures for clean SLD while preserving BOQ qty
    { layoutType: 'led_downlight',    sldName: 'LED Light',         syncMode: 'aggregate', aggregateBy: 'room' },
    { layoutType: 'led_panel_2x2',    sldName: 'LED Light',         syncMode: 'aggregate', aggregateBy: 'room' },
    { layoutType: 'led_batten',       sldName: 'LED Light',         syncMode: 'aggregate', aggregateBy: 'room' },
    { layoutType: 'led_bulkhead',     sldName: 'LED Light',         syncMode: 'aggregate', aggregateBy: 'room' },
    { layoutType: 'led_street_light', sldName: 'LED Light',         syncMode: 'aggregate', aggregateBy: 'type' },
    { layoutType: 'led_flood_light',  sldName: 'LED Light',         syncMode: 'aggregate', aggregateBy: 'type' },
    { layoutType: 'pole_erection',    sldName: 'Pole Erection',     syncMode: 'oneToOne' },
    { layoutType: 'occupancy_sensor', sldName: 'Lighting Controls', syncMode: 'oneToOne' },
    { layoutType: 'daylight_sensor',  sldName: 'Lighting Controls', syncMode: 'oneToOne' },
    { layoutType: 'lighting_timer',   sldName: 'Lighting Controls', syncMode: 'oneToOne' },
    { layoutType: 'bulb',             sldName: 'Bulb',              syncMode: 'aggregate', aggregateBy: 'room' },
    { layoutType: 'tube_light',       sldName: 'Tube Light',        syncMode: 'oneToOne' },

    // Fans
    { layoutType: 'bldc_ceiling_fan',  sldName: 'BLDC Fan',     syncMode: 'oneToOne' },
    { layoutType: 'ac_ceiling_fan',    sldName: 'Ceiling Fan',  syncMode: 'oneToOne' },
    { layoutType: 'ceiling_fan_point', sldName: 'Ceiling Fan',  syncMode: 'oneToOne' },
    { layoutType: 'exhaust_fan',       sldName: 'Exhaust Fan',  syncMode: 'oneToOne' },
    { layoutType: 'air_circulator',    sldName: 'Wall Fan',     syncMode: 'oneToOne' },
    { layoutType: 'pedestal_fan',      sldName: 'Pedestal Fan', syncMode: 'oneToOne' },

    // HVAC & Appliances
    { layoutType: 'window_ac',    sldName: 'Air Conditioning', syncMode: 'oneToOne' },
    { layoutType: 'split_ac',     sldName: 'Air Conditioning', syncMode: 'oneToOne' },
    { layoutType: 'cassette_ac',    sldName: 'Air Conditioning', syncMode: 'oneToOne' },
    { layoutType: 'passenger_lift', sldName: 'Lifts',            syncMode: 'oneToOne' },
    { layoutType: 'ac_point',       sldName: 'AC Point',         syncMode: 'oneToOne' },
    { layoutType: 'geyser_point',   sldName: 'Geyser Point',     syncMode: 'oneToOne' },

    // Earthing & Fire Alarm
    { layoutType: 'earthing_station',    sldName: 'Earthing',            syncMode: 'oneToOne' },
    { layoutType: 'earth_busbar',        sldName: 'Earth Busbar',        syncMode: 'oneToOne' },
    { layoutType: 'lightning_conductor', sldName: 'Lightning Conductor', syncMode: 'oneToOne' },
    { layoutType: 'facp',                sldName: 'Fire Alarm System',   syncMode: 'oneToOne' },
    { layoutType: 'repeater_panel',     sldName: 'Fire Alarm System', syncMode: 'oneToOne' },
    { layoutType: 'smoke_detector',     sldName: 'Fire Alarm System', syncMode: 'aggregate', aggregateBy: 'room' },
    { layoutType: 'heat_detector',      sldName: 'Fire Alarm System', syncMode: 'aggregate', aggregateBy: 'room' },
    { layoutType: 'beam_detector',      sldName: 'Fire Alarm System', syncMode: 'oneToOne' },
    { layoutType: 'duct_detector',      sldName: 'Fire Alarm System', syncMode: 'oneToOne' },
    { layoutType: 'mcp',                sldName: 'Fire Alarm System', syncMode: 'oneToOne' },
    { layoutType: 'hooter_strobe',      sldName: 'Fire Alarm System', syncMode: 'oneToOne' },
    { layoutType: 'response_indicator', sldName: 'Fire Alarm System', syncMode: 'aggregate', aggregateBy: 'room' },
    { layoutType: 'fa_module',          sldName: 'Fire Alarm System', syncMode: 'aggregate', aggregateBy: 'type' },

    // Infrastructure & Others
    { layoutType: 'source',     sldName: 'Source',     syncMode: 'oneToOne' },
    { layoutType: 'cable_tray', sldName: 'Cable Tray', syncMode: 'oneToOne' },
    { layoutType: 'call_bell',  sldName: 'Call Bell',  syncMode: 'oneToOne' },
];

export function getMappingForLayoutType(layoutType: LayoutComponentType): ComponentMapping | undefined {
    return COMPONENT_MAPPINGS.find(m => m.layoutType === layoutType);
}

export function getLayoutTypesForSld(sldName: string): LayoutComponentType[] {
    return SLD_TO_LAYOUT_MAP[sldName] || [];
}

export function getSldNameForLayout(layoutType: LayoutComponentType): string | null {
    return LAYOUT_TO_SLD_MAP[layoutType];
}

export function hasSldEquivalent(layoutType: LayoutComponentType): boolean {
    return LAYOUT_TO_SLD_MAP[layoutType] !== null;
}

export function getPrimaryLayoutType(sldName: string): LayoutComponentType | null {
    const types = SLD_TO_LAYOUT_MAP[sldName];
    return types && types.length > 0 ? types[0] : null;
}

// =============================================================================
// POWER TOPOLOGY HIERARCHY (8 Tiers: HT Grid → Final Loads)
// =============================================================================

export const COMPONENT_HIERARCHY = {
    upstream:         ['source', 'dg_set'] as const,
    htSwitchgear:     ['vcb_panel'] as const,
    transformers:     ['transformer'] as const,
    mainSwitch:       ['main_switch', 'changeover_switch'] as const,
    mainDistribution: ['lt_cubical_panel', 'apfc_panel', 'rising_mains', 'htpn_db', 'vtpn_db'] as const,
    subDistribution:  ['ups', 'spn_db', 'busbar_chamber', 'mccb_enclosure', 'rccb'] as const,
    switchBoards:     ['point_switch_board', 'avg_5a_switch_board', 'occupancy_sensor', 'daylight_sensor', 'lighting_timer', 'facp', 'repeater_panel'] as const,
    endLoads:         [
        'led_downlight', 'led_panel_2x2', 'led_batten', 'led_bulkhead', 'led_street_light', 'led_flood_light', 'pole_erection',
        'bulb', 'tube_light',
        'bldc_ceiling_fan', 'ac_ceiling_fan', 'ceiling_fan_point', 'exhaust_fan', 'air_circulator', 'pedestal_fan',
        'window_ac', 'split_ac', 'cassette_ac', 'passenger_lift', 'ac_point', 'geyser_point',
        'power_socket_16a', 'industrial_socket_32a',
        'earthing_station', 'earth_busbar', 'lightning_conductor', 'cable_tray',
        'smoke_detector', 'heat_detector', 'beam_detector', 'duct_detector', 'mcp', 'hooter_strobe', 'response_indicator', 'fa_module',
        'call_bell',
    ] as const,
} as const;

export function getHierarchyLevel(layoutType: LayoutComponentType): number {
    if ((COMPONENT_HIERARCHY.upstream as readonly string[]).includes(layoutType)) return 0;
    if ((COMPONENT_HIERARCHY.htSwitchgear as readonly string[]).includes(layoutType)) return 1;
    if ((COMPONENT_HIERARCHY.transformers as readonly string[]).includes(layoutType)) return 2;
    if ((COMPONENT_HIERARCHY.mainSwitch as readonly string[]).includes(layoutType)) return 3;
    if ((COMPONENT_HIERARCHY.mainDistribution as readonly string[]).includes(layoutType)) return 4;
    if ((COMPONENT_HIERARCHY.subDistribution as readonly string[]).includes(layoutType)) return 5;
    if ((COMPONENT_HIERARCHY.switchBoards as readonly string[]).includes(layoutType)) return 6;
    if ((COMPONENT_HIERARCHY.endLoads as readonly string[]).includes(layoutType)) return 7;
    return 99;
}

export function compareHierarchy(a: LayoutComponentType, b: LayoutComponentType): number {
    return getHierarchyLevel(a) - getHierarchyLevel(b);
}
