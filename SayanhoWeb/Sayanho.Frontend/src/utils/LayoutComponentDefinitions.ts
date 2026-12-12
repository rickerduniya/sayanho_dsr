// Layout Component Definitions — CPWD/IS 12032 Professional Electrical Symbols
// Unified 42-component library covering all 34 sheets of CPWD_DSR_2025_Combined_Schedule.xlsx
// Real-world dimensions in mm; pixel size computed from pixelsPerMeter calibration.

import { LayoutComponentDef, LayoutComponentType } from '../types/layout';

/**
 * Convert a real-world mm dimension to canvas pixels using floor-plan calibration.
 * Enforces a minimum display size so symbols stay clickable even at small scale.
 */
export function mmToPx(
    mm: number,
    pixelsPerMeter = 50,
    minPx = 14,
    maxPx = 180
): number {
    const raw = (mm / 1000) * pixelsPerMeter;
    return Math.round(Math.max(minPx, Math.min(maxPx, raw)));
}

/**
 * Return pixel {width, height} for a component at the current calibration.
 */
export function getScaledComponentSize(
    type: LayoutComponentType,
    pixelsPerMeter = 50
): { width: number; height: number } {
    const def = LAYOUT_COMPONENT_DEFINITIONS[type];
    if (!def) return { width: 24, height: 24 };
    return {
        width: mmToPx(def.realSizeMm.width, pixelsPerMeter, def.minDisplayPx ?? 14, def.maxDisplayPx ?? 180),
        height: mmToPx(def.realSizeMm.height, pixelsPerMeter, def.minDisplayPx ?? 14, def.maxDisplayPx ?? 180),
    };
}

export const LAYOUT_COMPONENT_DEFINITIONS: Record<LayoutComponentType, LayoutComponentDef> = {

    // =========================================================================
    // 1. HT & SUBSTATION
    // =========================================================================

    'vcb_panel': {
        type: 'vcb_panel',
        name: '11kV VCB Panel',
        category: 'ht_substation',
        layer: 'ht_earthing',
        symbol: '⛨',
        svgIcon: 'layout/vcb_panel.svg',
        realSizeMm: { width: 1200, height: 1000 },
        size: { width: 64, height: 54 },
        maxDisplayPx: 200,
        sldEquivalent: 'VCB Panel',
        placementType: 'floor',
        description: '11kV/6kV 800A 26.3kA Draw-out VCB Panel (Dept. SoR Part 6)',
    },

    'transformer': {
        type: 'transformer',
        name: 'Transformer (11kV/415V)',
        category: 'ht_substation',
        layer: 'ht_earthing',
        symbol: '⊗',
        svgIcon: 'layout/transformer.svg',
        realSizeMm: { width: 1800, height: 1400 },
        size: { width: 84, height: 66 },
        maxDisplayPx: 220,
        sldEquivalent: 'Transformer',
        placementType: 'floor',
        description: '11kV/0.415kV Dyn11 Oil ONAN / Cast Resin Dry Transformer (Dept. SoR Part 5)',
    },

    'dg_set': {
        type: 'dg_set',
        name: 'DG Set (Diesel Generator)',
        category: 'ht_substation',
        layer: 'ht_earthing',
        symbol: '⏣',
        svgIcon: 'layout/dg_set.svg',
        realSizeMm: { width: 2200, height: 1100 },
        size: { width: 92, height: 48 },
        maxDisplayPx: 240,
        sldEquivalent: 'DG Set',
        placementType: 'exterior',
        description: 'Silent Acoustic Enclosed Diesel Generator Set 415V 3-Ph (CPWD DSR Ch. 29)',
    },

    // =========================================================================
    // 2. DISTRIBUTION BOARDS & RISERS
    // =========================================================================

    'lt_cubical_panel': {
        type: 'lt_cubical_panel',
        name: 'LT Cubical Panel',
        category: 'distribution',
        layer: 'distribution',
        symbol: '⬛',
        svgIcon: 'layout/lt_cubical_panel.svg',
        realSizeMm: { width: 800, height: 500 },
        size: { width: 70, height: 50 },
        maxDisplayPx: 200,
        sldEquivalent: 'LT Cubical Panel',
        placementType: 'floor',
        description: 'Low Tension Cubicle Panel (MCC/PCC)',
    },

    'apfc_panel': {
        type: 'apfc_panel',
        name: 'APFC Panel',
        category: 'distribution',
        layer: 'distribution',
        symbol: '⊣⊢',
        svgIcon: 'layout/apfc_panel.svg',
        realSizeMm: { width: 1000, height: 600 },
        size: { width: 64, height: 40 },
        maxDisplayPx: 180,
        sldEquivalent: 'APFC Panel',
        placementType: 'floor',
        description: 'Automatic Power Factor Correction Panel (CPWD DSR Ch. 25)',
    },

    'ups': {
        type: 'ups',
        name: 'Online UPS System',
        category: 'distribution',
        layer: 'distribution',
        symbol: '🔋',
        svgIcon: 'layout/ups.svg',
        realSizeMm: { width: 650, height: 500 },
        size: { width: 44, height: 34 },
        sldEquivalent: 'UPS',
        placementType: 'floor',
        description: 'IGBT True Sine Wave Online UPS with SMF Battery (CPWD DSR Ch. 26)',
    },

    'rising_mains': {
        type: 'rising_mains',
        name: 'Rising Mains',
        category: 'distribution',
        layer: 'distribution',
        symbol: '⫴',
        svgIcon: 'layout/rising_mains.svg',
        realSizeMm: { width: 450, height: 350 },
        size: { width: 38, height: 30 },
        sldEquivalent: 'Rising Mains',
        placementType: 'shaft',
        description: 'Sandwiched / Air-Insulated Rising Mains & Bus Trunking (CPWD DSR Ch. 3)',
    },

    'busbar_chamber': {
        type: 'busbar_chamber',
        name: 'Busbar Chamber',
        category: 'distribution',
        layer: 'distribution',
        symbol: '▬',
        svgIcon: 'layout/busbar_chamber.svg',
        realSizeMm: { width: 600, height: 400 },
        size: { width: 60, height: 40 },
        maxDisplayPx: 180,
        sldEquivalent: 'Busbar Chamber',
        placementType: 'floor',
        description: 'Busbar Trunking Chamber',
    },

    'vtpn_db': {
        type: 'vtpn_db',
        name: 'VTPN DB',
        category: 'distribution',
        layer: 'distribution',
        symbol: '▧',
        svgIcon: 'layout/vtpn_db.svg',
        realSizeMm: { width: 416, height: 155 },
        size: { width: 52, height: 22 },
        sldEquivalent: 'VTPN',
        placementType: 'wall',
        description: 'Vertical Triple Pole Neutral MCB DB Double Door (CPWD DSR 2.5)',
    },

    'htpn_db': {
        type: 'htpn_db',
        name: 'HTPN DB',
        category: 'distribution',
        layer: 'distribution',
        symbol: '▨',
        svgIcon: 'layout/htpn_db.svg',
        realSizeMm: { width: 500, height: 306 },
        size: { width: 56, height: 38 },
        sldEquivalent: 'HTPN',
        placementType: 'wall',
        description: 'Horizontal Triple Pole Neutral MCB DB Double Door (CPWD DSR 2.4)',
    },

    'spn_db': {
        type: 'spn_db',
        name: 'SPN DB',
        category: 'distribution',
        layer: 'distribution',
        symbol: '▦',
        svgIcon: 'layout/spn_db.svg',
        realSizeMm: { width: 247, height: 166 },
        size: { width: 40, height: 28 },
        sldEquivalent: 'SPN DB',
        placementType: 'wall',
        description: 'Single Pole Neutral MCB DB Double Door (CPWD DSR 2.3)',
    },

    // =========================================================================
    // 3. SWITCHGEAR & PROTECTION
    // =========================================================================

    'main_switch': {
        type: 'main_switch',
        name: 'Main Switch (SFU)',
        category: 'switchgear',
        layer: 'distribution',
        symbol: '⏻',
        svgIcon: 'layout/main_switch.svg',
        realSizeMm: { width: 150, height: 100 },
        size: { width: 30, height: 22 },
        sldEquivalent: 'Main Switch',
        placementType: 'wall',
        description: 'TP&N Disconnector Fuse Switch Unit (CPWD DSR 2.1)',
    },

    'changeover_switch': {
        type: 'changeover_switch',
        name: 'Change Over Switch',
        category: 'switchgear',
        layer: 'distribution',
        symbol: '⇄',
        svgIcon: 'layout/changeover_switch.svg',
        realSizeMm: { width: 150, height: 100 },
        size: { width: 30, height: 22 },
        sldEquivalent: 'Change Over Switch',
        placementType: 'wall',
        description: 'Manual Changeover Switch (Mains/DG)',
    },

    'mccb_enclosure': {
        type: 'mccb_enclosure',
        name: 'MCCB Enclosure',
        category: 'switchgear',
        layer: 'distribution',
        symbol: '⌧',
        svgIcon: 'layout/mccb_enclosure.svg',
        realSizeMm: { width: 220, height: 140 },
        size: { width: 32, height: 24 },
        sldEquivalent: 'MCCB',
        placementType: 'wall',
        description: 'Moulded Case Circuit Breaker 100A–800A (CPWD DSR 2.2)',
    },

    'rccb': {
        type: 'rccb',
        name: 'RCCB (30mA/100mA)',
        category: 'switchgear',
        layer: 'distribution',
        symbol: '⏚',
        svgIcon: 'layout/rccb.svg',
        realSizeMm: { width: 160, height: 100 },
        size: { width: 28, height: 20 },
        sldEquivalent: 'RCCB',
        placementType: 'wall',
        description: 'Residual Current Circuit Breaker 2P/4P 30mA (CPWD DSR 2.14 / 2.15)',
    },

    // =========================================================================
    // 4. SWITCH BOARDS & SOCKETS
    // =========================================================================

    'point_switch_board': {
        type: 'point_switch_board',
        name: 'Point Switch Board',
        category: 'switchboards',
        layer: 'lighting_fans',
        symbol: '⬚',
        svgIcon: 'layout/point_switch_board.svg',
        realSizeMm: { width: 224, height: 87 },
        size: { width: 44, height: 20 },
        sldEquivalent: 'Point Switch Board',
        placementType: 'wall',
        description: 'Point Switch Board Modular/Piano Group A/B/C (CPWD DSR Ch. 1)',
    },

    'avg_5a_switch_board': {
        type: 'avg_5a_switch_board',
        name: '6A Socket Board (Legacy 5A)',
        category: 'switchboards',
        layer: 'power_hvac',
        symbol: '⬚ₐ',
        svgIcon: 'layout/avg_5a_switch_board.svg',
        realSizeMm: { width: 150, height: 87 },
        size: { width: 32, height: 20 },
        sldEquivalent: 'Avg. 5A Switch Board',
        placementType: 'wall',
        defaultWattage: 150,
        description: '6A Light Plug Socket Outlet Board (Legacy Avg. 5A alias)',
    },

    'power_socket_16a': {
        type: 'power_socket_16a',
        name: '16A Power Socket',
        category: 'switchboards',
        layer: 'power_hvac',
        symbol: '🔌',
        svgIcon: 'layout/power_socket_16a.svg',
        realSizeMm: { width: 150, height: 100 },
        size: { width: 28, height: 20 },
        sldEquivalent: 'Power & Industrial Socket',
        dbSubFilter: { 'Power': '1500 W' },
        placementType: 'wall',
        defaultWattage: 1500,
        description: '16A Power Plug with 2x4 + 1x4 sq.mm FRLS Cu Wiring (CPWD DSR 1.5)',
    },

    'industrial_socket_32a': {
        type: 'industrial_socket_32a',
        name: '20A/32A Industrial Socket',
        category: 'switchboards',
        layer: 'power_hvac',
        symbol: '⏣',
        svgIcon: 'layout/industrial_socket_32a.svg',
        realSizeMm: { width: 180, height: 120 },
        size: { width: 32, height: 24 },
        sldEquivalent: 'Power & Industrial Socket',
        dbSubFilter: { 'Power': '2000 W' },
        placementType: 'wall',
        defaultWattage: 2000,
        description: '20A SPN / TPN Metal Clad Industrial Socket + MCB (CPWD DSR 2.18 / 2.19)',
    },

    // =========================================================================
    // 5. LED LUMINAIRES & LIGHTING CONTROLS
    // =========================================================================

    'led_downlight': {
        type: 'led_downlight',
        name: 'LED Downlighter',
        category: 'lighting',
        layer: 'lighting_fans',
        symbol: '◎',
        svgIcon: 'layout/led_downlight.svg',
        realSizeMm: { width: 160, height: 160 },
        size: { width: 24, height: 24 },
        sldEquivalent: 'LED Light',
        dbSubFilter: { 'Fixture Category': 'LED Downlighter (SMD)' },
        placementType: 'ceiling',
        defaultWattage: 15,
        description: 'LED Recessed/Surface Downlighter 5W–24W IS 10322 (Dept. SoR LED 1.1/2.1)',
    },

    'led_panel_2x2': {
        type: 'led_panel_2x2',
        name: 'LED 2x2 Panel',
        category: 'lighting',
        layer: 'lighting_fans',
        symbol: '⊞',
        svgIcon: 'layout/led_panel_2x2.svg',
        realSizeMm: { width: 600, height: 600 },
        size: { width: 34, height: 34 },
        sldEquivalent: 'LED Light',
        dbSubFilter: { 'Fixture Category': "LED Panel Light 2'x2'" },
        placementType: 'ceiling',
        defaultWattage: 36,
        description: "2'x2' LED Recessed/Surface Panel 24W–60W ≥135 lm/W (Dept. SoR LED 3.1)",
    },

    'led_batten': {
        type: 'led_batten',
        name: 'LED Batten',
        category: 'lighting',
        layer: 'lighting_fans',
        symbol: '▬',
        svgIcon: 'layout/led_batten.svg',
        realSizeMm: { width: 1200, height: 80 },
        size: { width: 42, height: 10 },
        minDisplayPx: 18,
        maxDisplayPx: 140,
        sldEquivalent: 'LED Light',
        dbSubFilter: { 'Fixture Category': 'LED Industrial Batten' },
        placementType: 'wall',
        defaultWattage: 20,
        description: 'LED Industrial / CRCA Batten 20W / 2x20W (Dept. SoR LED 4.1)',
    },

    'led_bulkhead': {
        type: 'led_bulkhead',
        name: 'LED Bulkhead / Strip',
        category: 'lighting',
        layer: 'lighting_fans',
        symbol: '⬭',
        svgIcon: 'layout/led_bulkhead.svg',
        realSizeMm: { width: 260, height: 140 },
        size: { width: 26, height: 16 },
        sldEquivalent: 'LED Light',
        placementType: 'wall',
        defaultWattage: 15,
        description: 'Weatherproof LED Bulkhead / LED Strip Luminaire',
    },

    'led_street_light': {
        type: 'led_street_light',
        name: 'LED Street Light',
        category: 'lighting',
        layer: 'lighting_fans',
        symbol: '⌖',
        svgIcon: 'layout/led_street_light.svg',
        realSizeMm: { width: 650, height: 300 },
        size: { width: 38, height: 22 },
        sldEquivalent: 'LED Light',
        dbSubFilter: { 'Fixture Category': 'LED Street Light' },
        placementType: 'exterior',
        defaultWattage: 72,
        description: 'IP66 IK08 LED Street Light 25W–250W (Dept. SoR LED 6.1)',
    },

    'led_flood_light': {
        type: 'led_flood_light',
        name: 'LED Flood Light',
        category: 'lighting',
        layer: 'lighting_fans',
        symbol: '◬',
        svgIcon: 'layout/led_flood_light.svg',
        realSizeMm: { width: 450, height: 350 },
        size: { width: 32, height: 26 },
        sldEquivalent: 'LED Light',
        dbSubFilter: { 'Fixture Category': 'LED Flood Light' },
        placementType: 'exterior',
        defaultWattage: 150,
        description: 'IP66 IK08 LED Flood Light 50W–250W (Dept. SoR LED 7.1)',
    },

    'occupancy_sensor': {
        type: 'occupancy_sensor',
        name: 'Occupancy Sensor',
        category: 'lighting',
        layer: 'lighting_fans',
        symbol: '◉',
        svgIcon: 'layout/occupancy_sensor.svg',
        realSizeMm: { width: 120, height: 120 },
        size: { width: 22, height: 22 },
        sldEquivalent: 'Lighting Controls',
        dbSubFilter: { 'Type': 'PIR Occupancy Sensor (Non-Regulating)' },
        placementType: 'ceiling',
        defaultWattage: 5,
        description: 'PIR / Microwave Occupancy Sensor (CPWD DSR 7.1–7.3)',
    },

    'daylight_sensor': {
        type: 'daylight_sensor',
        name: 'Daylight Sensor',
        category: 'lighting',
        layer: 'lighting_fans',
        symbol: '☀',
        svgIcon: 'layout/daylight_sensor.svg',
        realSizeMm: { width: 120, height: 120 },
        size: { width: 22, height: 22 },
        sldEquivalent: 'Lighting Controls',
        dbSubFilter: { 'Type': 'PIR Occupancy Sensor (Daylight Dimming)' },
        placementType: 'ceiling',
        defaultWattage: 5,
        description: 'Daylight Dimming Sensor Control (CPWD DSR 7.2)',
    },

    'lighting_timer': {
        type: 'lighting_timer',
        name: 'Astronomical Timer',
        category: 'lighting',
        layer: 'lighting_fans',
        symbol: '⏱',
        svgIcon: 'layout/lighting_timer.svg',
        realSizeMm: { width: 180, height: 120 },
        size: { width: 26, height: 20 },
        sldEquivalent: 'Lighting Controls',
        dbSubFilter: { 'Type': 'Astronomical Time Switch (1 Output, 1-Ph)' },
        placementType: 'wall',
        defaultWattage: 5,
        description: 'Astronomical Time Switch 1-Ph / 3-Ph (CPWD DSR 7.4)',
    },

    'bulb': {
        type: 'bulb',
        name: 'Bulb (Legacy)',
        category: 'lighting',
        layer: 'lighting_fans',
        symbol: '⊕',
        svgIcon: 'layout/bulb.svg',
        realSizeMm: { width: 110, height: 110 },
        size: { width: 24, height: 24 },
        sldEquivalent: 'Bulb',
        placementType: 'wall',
        defaultWattage: 9,
        description: 'Light Point / Bulb (IS 12032 circle with cross)',
    },

    'tube_light': {
        type: 'tube_light',
        name: 'Tube Light (Legacy)',
        category: 'lighting',
        layer: 'lighting_fans',
        symbol: '═',
        svgIcon: 'layout/tube_light.svg',
        realSizeMm: { width: 720, height: 23 },
        size: { width: 36, height: 6 },
        minDisplayPx: 18,
        maxDisplayPx: 120,
        sldEquivalent: 'Tube Light',
        placementType: 'wall',
        defaultWattage: 18,
        description: 'Fluorescent / LED Batten Tube Light',
    },

    // =========================================================================
    // 6. FANS (BLDC PRIORITY 1 & AC PRIORITY 2)
    // =========================================================================

    'bldc_ceiling_fan': {
        type: 'bldc_ceiling_fan',
        name: 'BLDC Ceiling Fan (35W)',
        category: 'fans',
        layer: 'lighting_fans',
        symbol: '⊛',
        svgIcon: 'layout/bldc_ceiling_fan.svg',
        realSizeMm: { width: 1200, height: 1200 },
        size: { width: 48, height: 48 },
        maxDisplayPx: 200,
        sldEquivalent: 'BLDC Fan',
        placementType: 'ceiling',
        defaultWattage: 35,
        description: 'BLDC Ceiling Fan IS 374:2019 1200mm (CPWD DSR Ch. 9 — Priority 1)',
    },

    'ac_ceiling_fan': {
        type: 'ac_ceiling_fan',
        name: 'AC Ceiling Fan (52W)',
        category: 'fans',
        layer: 'lighting_fans',
        symbol: '❋',
        svgIcon: 'layout/ac_ceiling_fan.svg',
        realSizeMm: { width: 1200, height: 1200 },
        size: { width: 48, height: 48 },
        maxDisplayPx: 200,
        sldEquivalent: 'Ceiling Fan',
        placementType: 'ceiling',
        defaultWattage: 52,
        description: 'AC Ceiling Fan 1200mm IS 374:2019 (Dept. SoR Fan 1.2)',
    },

    'ceiling_fan_point': {
        type: 'ceiling_fan_point',
        name: 'Ceiling Fan Point',
        category: 'fans',
        layer: 'lighting_fans',
        symbol: '⊛',
        svgIcon: 'layout/ceiling_fan.svg',
        realSizeMm: { width: 1200, height: 1200 },
        size: { width: 48, height: 48 },
        maxDisplayPx: 200,
        sldEquivalent: 'Ceiling Fan',
        placementType: 'ceiling',
        defaultWattage: 52,
        description: 'Ceiling Fan Point (900–1400mm AC Ceiling Fan, Dept. SoR Fan 1.x)',
    },

    'exhaust_fan': {
        type: 'exhaust_fan',
        name: 'Exhaust Fan',
        category: 'fans',
        layer: 'lighting_fans',
        symbol: '⌀',
        svgIcon: 'layout/exhaust_fan.svg',
        realSizeMm: { width: 250, height: 250 },
        size: { width: 28, height: 28 },
        sldEquivalent: 'Exhaust Fan',
        placementType: 'wall',
        defaultWattage: 40,
        description: 'Exhaust Fan 230mm/300mm/380mm (Dept. SoR Fan 2.x)',
    },

    'air_circulator': {
        type: 'air_circulator',
        name: 'Wall Fan (Air Circulator)',
        category: 'fans',
        layer: 'lighting_fans',
        symbol: '↻',
        svgIcon: 'layout/air_circulator.svg',
        realSizeMm: { width: 600, height: 350 },
        size: { width: 32, height: 22 },
        sldEquivalent: 'Wall Fan',
        placementType: 'wall',
        defaultWattage: 85,
        description: 'Wall Mounting Air Circulator Fan 450–750mm (Dept. SoR Fan 3.x)',
    },

    'pedestal_fan': {
        type: 'pedestal_fan',
        name: 'Pedestal Fan',
        category: 'fans',
        layer: 'lighting_fans',
        symbol: '⊙',
        svgIcon: 'layout/pedestal_fan.svg',
        realSizeMm: { width: 450, height: 450 },
        size: { width: 28, height: 32 },
        sldEquivalent: 'Pedestal Fan',
        placementType: 'floor',
        defaultWattage: 75,
        description: 'Adjustable Pedestal Air Circulator Fan 400/450mm (Dept. SoR Fan 4.x)',
    },

    // =========================================================================
    // 7. HVAC & APPLIANCES
    // =========================================================================

    'window_ac': {
        type: 'window_ac',
        name: 'Window AC',
        category: 'appliances',
        layer: 'power_hvac',
        symbol: '▤',
        svgIcon: 'layout/window_ac.svg',
        realSizeMm: { width: 660, height: 430 },
        size: { width: 44, height: 30 },
        sldEquivalent: 'Air Conditioning',
        dbSubFilter: { 'AC Category': 'Window AC (P1 DSR)' },
        placementType: 'wall',
        defaultWattage: 1600,
        description: 'Window AC 0.75–2.0 TR BEE 5-Star (CPWD DSR Ch. 32)',
    },

    'split_ac': {
        type: 'split_ac',
        name: 'Split AC (Hi-Wall)',
        category: 'appliances',
        layer: 'power_hvac',
        symbol: '❄',
        svgIcon: 'layout/split_ac.svg',
        realSizeMm: { width: 900, height: 280 },
        size: { width: 58, height: 20 },
        maxDisplayPx: 200,
        sldEquivalent: 'Air Conditioning',
        dbSubFilter: { 'AC Category': 'Split AC (P1 DSR)' },
        placementType: 'wall',
        defaultWattage: 1600,
        description: 'Hi-Wall Split AC 1.5–3.0 TR + Copper Piping & Drain (DSR Ch. 32 + Dept. SoR)',
    },

    'cassette_ac': {
        type: 'cassette_ac',
        name: 'Cassette AC (Inverter)',
        category: 'appliances',
        layer: 'power_hvac',
        symbol: '❖',
        svgIcon: 'layout/cassette_ac.svg',
        realSizeMm: { width: 840, height: 840 },
        size: { width: 46, height: 46 },
        maxDisplayPx: 180,
        sldEquivalent: 'Air Conditioning',
        dbSubFilter: { 'AC Category': 'Cassette Split AC Inverter (P2)' },
        placementType: 'ceiling',
        defaultWattage: 3200,
        description: 'Ceiling Suspended Inverter Cassette AC 2–4 TR (Dept. SoR AC 6.0x)',
    },

    'ac_point': {
        type: 'ac_point',
        name: 'AC Point (Legacy)',
        category: 'appliances',
        layer: 'power_hvac',
        symbol: '❄',
        svgIcon: 'layout/ac_point.svg',
        realSizeMm: { width: 900, height: 220 },
        size: { width: 60, height: 18 },
        maxDisplayPx: 200,
        sldEquivalent: 'AC Point',
        placementType: 'wall',
        defaultWattage: 1600,
        description: 'Split AC Indoor Unit / 20A AC Power Point',
    },

    'geyser_point': {
        type: 'geyser_point',
        name: 'Geyser Point',
        category: 'appliances',
        layer: 'power_hvac',
        symbol: '♨',
        svgIcon: 'layout/geyser_point.svg',
        realSizeMm: { width: 315, height: 315 },
        size: { width: 32, height: 32 },
        sldEquivalent: 'Geyser Point',
        placementType: 'wall',
        defaultWattage: 2000,
        description: 'Electric Water Heater / Geyser 20A Point',
    },

    'passenger_lift': {
        type: 'passenger_lift',
        name: 'Passenger / Service Lift',
        category: 'appliances',
        layer: 'power_hvac',
        symbol: '🛗',
        svgIcon: 'layout/passenger_lift.svg',
        realSizeMm: { width: 1800, height: 1800 },
        size: { width: 58, height: 58 },
        maxDisplayPx: 180,
        sldEquivalent: 'Lifts',
        placementType: 'floor',
        defaultWattage: 11000,
        description: 'MRL VVVF Passenger / Goods Lift Shaft & Machine Room (CPWD DSR Ch. 21)',
    },

    'pole_erection': {
        type: 'pole_erection',
        name: 'Street Light Pole',
        category: 'lighting',
        layer: 'lighting_fans',
        symbol: '🗼',
        svgIcon: 'layout/pole_erection.svg',
        realSizeMm: { width: 450, height: 450 },
        size: { width: 30, height: 30 },
        sldEquivalent: 'Pole Erection',
        placementType: 'exterior',
        description: 'RCC / Tubular / Octagonal Street Light Pole Erection (CPWD DSR Ch. 12)',
    },

    // =========================================================================
    // 8. EARTHING & ADDRESSABLE FIRE ALARM (IS 3043 & IS 2189)
    // =========================================================================

    'earthing_station': {
        type: 'earthing_station',
        name: 'Earthing Station',
        category: 'fire_alarm',
        layer: 'ht_earthing',
        symbol: '⏚',
        svgIcon: 'layout/earthing_station.svg',
        realSizeMm: { width: 600, height: 600 },
        size: { width: 32, height: 32 },
        sldEquivalent: 'Earthing',
        placementType: 'exterior',
        description: 'Copper Plate / Pipe Earthing Pit & Earth Strip (CPWD DSR Ch. 5)',
    },

    'lightning_conductor': {
        type: 'lightning_conductor',
        name: 'Lightning Conductor (LPS)',
        category: 'fire_alarm',
        layer: 'ht_earthing',
        symbol: '🌩',
        svgIcon: 'layout/lightning_conductor.svg',
        realSizeMm: { width: 500, height: 500 },
        size: { width: 32, height: 32 },
        sldEquivalent: 'Lightning Conductor',
        placementType: 'exterior',
        description: 'Roof Air Termination Finial & Lightning Conductor Strip (CPWD DSR Ch. 6)',
    },

    'facp': {
        type: 'facp',
        name: 'Fire Alarm Panel (FACP)',
        category: 'fire_alarm',
        layer: 'fire_alarm',
        symbol: '🚨',
        svgIcon: 'layout/facp.svg',
        realSizeMm: { width: 450, height: 180 },
        size: { width: 44, height: 24 },
        sldEquivalent: 'Fire Alarm System',
        dbSubFilter: { 'Device / Panel': 'Addressable FACP (Two Loop)' },
        placementType: 'wall',
        defaultWattage: 150,
        description: 'Addressable 2-Loop / 4-Loop FACP (Dept. SoR FA 1.1 / 1.2)',
    },

    'earth_busbar': {
        type: 'earth_busbar',
        name: 'Earth Busbar (METB)',
        category: 'fire_alarm',
        layer: 'ht_earthing',
        symbol: 'E-BUS',
        svgIcon: 'layout/earth_busbar.svg',
        realSizeMm: { width: 600, height: 100 },
        size: { width: 42, height: 16 },
        sldEquivalent: 'Earth Busbar',
        placementType: 'wall',
        description: 'Main Earthing Terminal / Copper Earth Busbar 50x5mm (CPWD DSR 5.20)'
    },

    'repeater_panel': {
        type: 'repeater_panel',
        name: 'FA Repeater Panel',
        category: 'fire_alarm',
        layer: 'fire_alarm',
        symbol: '📟',
        svgIcon: 'layout/repeater_panel.svg',
        realSizeMm: { width: 350, height: 150 },
        size: { width: 36, height: 20 },
        sldEquivalent: 'Fire Alarm System',
        dbSubFilter: { 'Device / Panel': 'Addressable Repeater Panel' },
        placementType: 'wall',
        description: 'Addressable Fire Alarm Repeater Panel (Dept. SoR FA 2)',
    },

    'smoke_detector': {
        type: 'smoke_detector',
        name: 'Smoke / Multisensor Detector',
        category: 'fire_alarm',
        layer: 'fire_alarm',
        symbol: 'Ⓢ',
        svgIcon: 'layout/smoke_detector.svg',
        realSizeMm: { width: 120, height: 120 },
        size: { width: 22, height: 22 },
        sldEquivalent: 'Fire Alarm System',
        dbSubFilter: { 'Device / Panel': 'Addressable Multisensor Detector' },
        placementType: 'ceiling',
        description: 'Addressable Optical Smoke + Heat Detector (7.5m IS 2189 radius)',
    },

    'heat_detector': {
        type: 'heat_detector',
        name: 'Heat Detector',
        category: 'fire_alarm',
        layer: 'fire_alarm',
        symbol: 'Ⓗ',
        svgIcon: 'layout/heat_detector.svg',
        realSizeMm: { width: 120, height: 120 },
        size: { width: 22, height: 22 },
        sldEquivalent: 'Fire Alarm System',
        dbSubFilter: { 'Device / Panel': 'Addressable Heat Detector' },
        placementType: 'ceiling',
        description: 'Addressable Fixed + Rate-of-Rise Heat Detector (5.3m IS 2189 radius)',
    },

    'beam_detector': {
        type: 'beam_detector',
        name: 'Beam Detector',
        category: 'fire_alarm',
        layer: 'fire_alarm',
        symbol: '⇄',
        svgIcon: 'layout/beam_detector.svg',
        realSizeMm: { width: 200, height: 140 },
        size: { width: 26, height: 20 },
        sldEquivalent: 'Fire Alarm System',
        dbSubFilter: { 'Device / Panel': 'Addressable Beam Detector' },
        placementType: 'wall',
        description: 'Addressable Optical Beam Smoke Detector (Dept. SoR FA 5)',
    },

    'duct_detector': {
        type: 'duct_detector',
        name: 'Duct Smoke Detector',
        category: 'fire_alarm',
        layer: 'fire_alarm',
        symbol: 'Ⓓ',
        svgIcon: 'layout/duct_detector.svg',
        realSizeMm: { width: 240, height: 150 },
        size: { width: 28, height: 20 },
        sldEquivalent: 'Fire Alarm System',
        dbSubFilter: { 'Device / Panel': 'Addressable Duct Detector' },
        placementType: 'ceiling',
        description: 'Addressable HVAC Duct Detector (Dept. SoR FA 6)',
    },

    'mcp': {
        type: 'mcp',
        name: 'Manual Call Point (MCP)',
        category: 'fire_alarm',
        layer: 'fire_alarm',
        symbol: 'Ⓜ',
        svgIcon: 'layout/mcp.svg',
        realSizeMm: { width: 100, height: 100 },
        size: { width: 22, height: 22 },
        sldEquivalent: 'Fire Alarm System',
        dbSubFilter: { 'Device / Panel': 'Addressable Manual Call Point' },
        placementType: 'wall',
        description: 'Addressable Manual Call Point Break Glass Unit (Dept. SoR FA 9)',
    },

    'hooter_strobe': {
        type: 'hooter_strobe',
        name: 'Hooter cum Strobe',
        category: 'fire_alarm',
        layer: 'fire_alarm',
        symbol: '📢',
        svgIcon: 'layout/hooter_strobe.svg',
        realSizeMm: { width: 140, height: 120 },
        size: { width: 24, height: 22 },
        sldEquivalent: 'Fire Alarm System',
        dbSubFilter: { 'Device / Panel': 'Addressable Hooter cum Strobe' },
        placementType: 'wall',
        description: 'Addressable 90dB Hooter cum 10cd Strobe (Dept. SoR FA 8)',
    },

    'response_indicator': {
        type: 'response_indicator',
        name: 'Response Indicator',
        category: 'fire_alarm',
        layer: 'fire_alarm',
        symbol: '◈',
        svgIcon: 'layout/response_indicator.svg',
        realSizeMm: { width: 90, height: 90 },
        size: { width: 18, height: 18 },
        sldEquivalent: 'Fire Alarm System',
        dbSubFilter: { 'Device / Panel': 'Response Indicator' },
        placementType: 'wall',
        description: 'Dual LED Response Indicator (Dept. SoR FA 7)',
    },

    'fa_module': {
        type: 'fa_module',
        name: 'FA Isolator / Control Module',
        category: 'fire_alarm',
        layer: 'fire_alarm',
        symbol: '⊞',
        svgIcon: 'layout/fa_module.svg',
        realSizeMm: { width: 110, height: 110 },
        size: { width: 22, height: 22 },
        sldEquivalent: 'Fire Alarm System',
        dbSubFilter: { 'Device / Panel': 'Fault Isolator Module' },
        placementType: 'wall',
        description: 'Fault Isolator / Control Relay / Phone Module (Dept. SoR FA 10–12)',
    },

    // =========================================================================
    // 9. INFRASTRUCTURE & OTHERS
    // =========================================================================

    'source': {
        type: 'source',
        name: 'Source (Grid Supply)',
        category: 'infrastructure',
        layer: 'distribution',
        symbol: '⚡',
        svgIcon: 'layout/source.svg',
        realSizeMm: { width: 200, height: 200 },
        size: { width: 36, height: 36 },
        sldEquivalent: 'Source',
        placementType: 'any',
        description: 'Utility Grid / Main Incomer Supply Point (11kV or 415V)',
    },

    'cable_tray': {
        type: 'cable_tray',
        name: 'Cable Tray (Ladder / Perforated)',
        category: 'infrastructure',
        layer: 'distribution',
        symbol: '🪜',
        svgIcon: 'layout/cable_tray.svg',
        realSizeMm: { width: 1000, height: 300 },
        size: { width: 54, height: 22 },
        sldEquivalent: 'Cable Tray',
        placementType: 'ceiling',
        description: 'Galvanized / Powder-Coated M.S. Perforated & Ladder Cable Tray (CPWD DSR Ch. 4)',
    },

    'call_bell': {
        type: 'call_bell',
        name: 'Call Bell',
        category: 'others',
        layer: 'lighting_fans',
        symbol: '🔔',
        svgIcon: 'layout/call_bell.svg',
        realSizeMm: { width: 80, height: 40 },
        size: { width: 20, height: 14 },
        sldEquivalent: 'Call Bell',
        placementType: 'wall',
        defaultWattage: 5,
        description: 'Call Bell / Door Bell Unit',
    },
};

export function getComponentDef(type: LayoutComponentType): LayoutComponentDef | undefined {
    return LAYOUT_COMPONENT_DEFINITIONS[type];
}

export function getComponentsByCategory(
    category: LayoutComponentDef['category']
): LayoutComponentDef[] {
    return Object.values(LAYOUT_COMPONENT_DEFINITIONS).filter(d => d.category === category);
}

export function getLayoutTypeForSldItem(sldItemName: string): LayoutComponentType | null {
    for (const [type, def] of Object.entries(LAYOUT_COMPONENT_DEFINITIONS)) {
        if (def.sldEquivalent === sldItemName) return type as LayoutComponentType;
    }
    return null;
}

export function getLayoutTypesForSldItem(sldItemName: string): LayoutComponentType[] {
    return (Object.entries(LAYOUT_COMPONENT_DEFINITIONS) as [LayoutComponentType, LayoutComponentDef][])
        .filter(([, def]) => def.sldEquivalent === sldItemName)
        .map(([type]) => type);
}

export function getComponentWattage(type: LayoutComponentType): number {
    return LAYOUT_COMPONENT_DEFINITIONS[type]?.defaultWattage ?? 0;
}

export function searchComponents(query: string): LayoutComponentDef[] {
    const q = query.toLowerCase();
    return Object.values(LAYOUT_COMPONENT_DEFINITIONS).filter(
        def =>
            def.name.toLowerCase().includes(q) ||
            def.type.toLowerCase().includes(q) ||
            def.sldEquivalent?.toLowerCase().includes(q) ||
            def.description?.toLowerCase().includes(q) ||
            def.category.toLowerCase().includes(q)
    );
}

export interface LayoutCategoryMeta {
    key: LayoutComponentDef['category'];
    name: string;
    icon: string;
    order: number;
    defaultExpanded?: boolean;
}

export const LAYOUT_COMPONENT_CATEGORIES: LayoutCategoryMeta[] = [
    { key: 'ht_substation',  name: 'HT & Substation',         icon: '🏭', order: 1 },
    { key: 'distribution',   name: 'Distribution & Risers',   icon: '⚡', order: 2, defaultExpanded: true },
    { key: 'switchgear',     name: 'Switchgear & Protection', icon: '🔌', order: 3 },
    { key: 'switchboards',   name: 'Switch Boards & Sockets', icon: '🗂️', order: 4 },
    { key: 'lighting',       name: 'LED Luminaires & Controls', icon: '💡', order: 5, defaultExpanded: true },
    { key: 'fans',           name: 'Fans (BLDC & AC)',        icon: '🌀', order: 6 },
    { key: 'appliances',     name: 'HVAC & Appliances',       icon: '❄️', order: 7 },
    { key: 'fire_alarm',     name: 'Earthing & Fire Alarm',   icon: '🚨', order: 8 },
    { key: 'infrastructure', name: 'Infrastructure',          icon: '🏗️', order: 9 },
    { key: 'others',         name: 'Others',                  icon: '🔔', order: 10 },
];

export function getSortedCategories(): Array<{
    key: string;
    name: string;
    icon: string;
    components: LayoutComponentDef[];
}> {
    return [...LAYOUT_COMPONENT_CATEGORIES]
        .sort((a, b) => a.order - b.order)
        .map(cat => ({
            key: cat.key,
            name: cat.name,
            icon: cat.icon,
            components: Object.values(LAYOUT_COMPONENT_DEFINITIONS).filter(
                d => d.category === cat.key
            ),
        }))
        .filter(cat => cat.components.length > 0);
}

export function getLayoutComponentDef(type: LayoutComponentType): LayoutComponentDef | undefined {
    return LAYOUT_COMPONENT_DEFINITIONS[type];
}
