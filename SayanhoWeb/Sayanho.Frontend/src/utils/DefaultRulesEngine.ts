/**
 * DefaultRulesEngine.ts
 * 
 * Centralized, modular default component generation system for the SLD project.
 * This file consolidates all default rules for items and connectors in one place
 * for easy monitoring and modification.
 * 
 * To add new items or components:
 * 1. Define the rule in the appropriate section (ITEM_RULES or CONNECTOR_RULES)
 * 2. The rule will be automatically picked up by the registry
 */

import { Point, Size } from '../types';

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

/**
 * Geometry definition for an item (size and connection points)
 */
export interface ItemGeometry {
    size: Size;
    connectionPoints: Record<string, Point>;
}

/**
 * Property defaults for an item
 */
export interface ItemPropertyDefaults {
    properties: Record<string, string>;
    incomer?: Record<string, string>;
    outgoing?: Record<string, string>[];
    accessories?: Record<string, string>[];
    alternativeCompany1?: string;
    alternativeCompany2?: string;
}

/**
 * Complete rule definition for an item
 */
export interface ItemRule {
    name: string;
    category: 'load' | 'source' | 'switch' | 'distribution' | 'connector_point' | 'other';
    geometry: ItemGeometry;
    defaults: ItemPropertyDefaults;
    /** If true, item requires backend API call for full initialization (VTPN, HTPN, SPN DB) */
    requiresBackendInit?: boolean;
    /** Default Way value for distribution boards */
    defaultWay?: string;
}

/**
 * Rule definition for a connector
 */
export interface ConnectorRule {
    materialType: 'Cable' | 'Wiring' | 'Earthing';
    defaults: {
        properties: Record<string, string>;
        laying?: Record<string, string>;
        accessories?: Record<string, string>[];
    };
}

// ============================================================================
// ITEM RULES - Load Items (Bulb, Fan, Geyser, etc.)
// ============================================================================

const LOAD_ITEMS: ItemRule[] = [
    {
        name: "Bulb",
        category: "load",
        geometry: {
            size: { width: 60, height: 60 },
            connectionPoints: { "in": { x: 30, y: 0 } }
        },
        defaults: {
            properties: { "Power": "9 W", "Description": "Bulb", "Type": "Lighting" }
        }
    },
    {
        name: "Tube Light",
        category: "load",
        geometry: {
            size: { width: 80, height: 48 },
            connectionPoints: { "in": { x: 40, y: 0 } }
        },
        defaults: {
            properties: { "Power": "18 W", "Description": "Tube Light", "Type": "Lighting" }
        }
    },
    {
        name: "Ceiling Fan",
        category: "load",
        geometry: {
            size: { width: 60, height: 60 },
            connectionPoints: { "in": { x: 30, y: 0 } }
        },
        defaults: {
            properties: { "Power": "38 W", "Type": "AC Ceiling Fan", "Description": "AC Ceiling Fan (Dept. SoR)" }
        }
    },
    {
        name: "BLDC Fan",
        category: "load",
        geometry: {
            size: { width: 60, height: 60 },
            connectionPoints: { "in": { x: 30, y: 0 } }
        },
        defaults: {
            properties: { "Power": "35 W", "Control Type": "With Remote", "Sweep / Spec": "1200 mm", "Description": "BLDC Ceiling Fan (DSR Ch. 9)", "Type": "Appliance" }
        }
    },
    {
        name: "Wall Fan",
        category: "load",
        geometry: {
            size: { width: 80, height: 80 },
            connectionPoints: { "in": { x: 40, y: 0 } }
        },
        defaults: {
            properties: { "Power": "85 W", "Type": "Wall Mounting Air-Circulator", "Description": "Wall Fan (Dept. SoR)" }
        }
    },
    {
        name: "Pedestal Fan",
        category: "load",
        geometry: {
            size: { width: 80, height: 90 },
            connectionPoints: { "in": { x: 40, y: 0 } }
        },
        defaults: {
            properties: { "Power": "75 W", "Type": "Adjustable Pedestal Fan", "Description": "Pedestal Fan (Dept. SoR)" }
        }
    },
    {
        name: "Fans (AC, Exhaust, Circulator)",
        category: "load",
        geometry: {
            size: { width: 60, height: 60 },
            connectionPoints: { "in": { x: 30, y: 0 } }
        },
        defaults: {
            properties: { "Power": "52 W", "Type": "AC Ceiling Fan", "Description": "AC / Exhaust / Circulator Fan" }
        }
    },
    {
        name: "LED Light",
        category: "load",
        geometry: {
            size: { width: 60, height: 60 },
            connectionPoints: { "in": { x: 30, y: 0 } }
        },
        defaults: {
            properties: { "Power": "18 W", "Fixture Category": "LED Industrial Batten", "Description": "LED Luminaire (IS 10322)", "Type": "Lighting" }
        }
    },
    {
        name: "Air Conditioning",
        category: "load",
        geometry: {
            size: { width: 80, height: 60 },
            connectionPoints: { "in": { x: 40, y: 0 } }
        },
        defaults: {
            properties: { "Power": "1600 W", "AC Category": "Split AC (P1 DSR)", "Capacity / Spec": "1.5 TR, BEE 4-Star", "Description": "Air Conditioning Unit", "Type": "Appliance" }
        },
        requiresBackendInit: true
    },
    {
        name: "Power & Industrial Socket",
        category: "load",
        geometry: {
            size: { width: 80, height: 60 },
            connectionPoints: { "in": { x: 40, y: 0 } }
        },
        defaults: {
            properties: { "Power": "1500 W", "Type": "Power Plug Wiring (2x4+1x4 Cu)", "Description": "16A/20A Power & Industrial Socket" }
        }
    },
    {
        name: "Exhaust Fan",
        category: "load",
        geometry: {
            size: { width: 60, height: 60 },
            connectionPoints: { "in": { x: 30, y: 0 } }
        },
        defaults: {
            properties: { "Power": "40 W", "Description": "Exhaust Fan", "Type": "Appliance" }
        }
    },
    {
        name: "Split AC",
        category: "load",
        geometry: {
            size: { width: 80, height: 60 },
            connectionPoints: { "in": { x: 40, y: 0 } }
        },
        defaults: {
            properties: { "Power": "1500 W", "Description": "Split AC", "Type": "Appliance" }
        }
    },
    {
        name: "AC Point",
        category: "load",
        geometry: {
            size: { width: 80, height: 60 },
            connectionPoints: { "in": { x: 40, y: 0 } }
        },
        defaults: {
            properties: { "Power": "1500 W", "Description": "AC Point", "Type": "Appliance" }
        }
    },
    {
        name: "Geyser",
        category: "load",
        geometry: {
            size: { width: 60, height: 60 },
            connectionPoints: { "in": { x: 30, y: 0 } }
        },
        defaults: {
            properties: { "Power": "2000 W", "Description": "Geyser", "Type": "Appliance" }
        }
    },
    {
        name: "Geyser Point",
        category: "load",
        geometry: {
            size: { width: 60, height: 60 },
            connectionPoints: { "in": { x: 30, y: 0 } }
        },
        defaults: {
            properties: { "Power": "2000 W", "Description": "Geyser Point", "Type": "Appliance" }
        }
    },
    {
        name: "Call Bell",
        category: "load",
        geometry: {
            size: { width: 60, height: 60 },
            connectionPoints: { "in": { x: 30, y: 0 } }
        },
        defaults: {
            properties: { "Power": "5 W", "Description": "Call Bell", "Type": "Other" }
        }
    }
];

// ============================================================================
// ITEM RULES - Source Items
// ============================================================================

const SOURCE_ITEMS: ItemRule[] = [
    {
        name: "Source",
        category: "source",
        geometry: {
            size: { width: 60, height: 60 },
            connectionPoints: { "out": { x: 30, y: 60 } }
        },
        defaults: {
            properties: {
                "Type": "3-phase",
                "Voltage": "415 V",
                "Frequency": "50 Hz"
            }
        }
    },
    {
        name: "DG Set",
        category: "source",
        geometry: {
            size: { width: 140, height: 120 },
            connectionPoints: {
                "out": { x: 70, y: 120 },
                "earth_left": { x: 0, y: 60 },
                "earth_right": { x: 140, y: 60 },
                "earth_neutral": { x: 140, y: 92 }
            }
        },
        defaults: {
            properties: {
                "Type": "Silent / Acoustic Enclosed",
                "Capacity": "25 kVA",
                "Fuel & Standard": "Diesel 415V 3-Ph CPCB"
            }
        },
        requiresBackendInit: true
    }
];

// ============================================================================
// ITEM RULES - Switch Items
// ============================================================================

const SWITCH_ITEMS: ItemRule[] = [
    {
        name: "Main Switch",
        category: "switch",
        geometry: {
            size: { width: 100, height: 100 },
            connectionPoints: {
                "in": { x: 50, y: 0 },
                "out": { x: 50, y: 100 },
                "earth_left": { x: 0, y: 50 },
                "earth_right": { x: 100, y: 50 }
            }
        },
        defaults: {
            properties: {
                "Current Rating": "63 A",
                "Voltage": "415V TPN",
                "Company": "CPWD Approved Make"
            },
            accessories: [
                { "endbox_required": "false", "number_of_endbox": "2" }
            ]
        },
        requiresBackendInit: true
    },
    {
        name: "Change Over Switch",
        category: "switch",
        geometry: {
            size: { width: 100, height: 100 },
            connectionPoints: {
                "in1": { x: 31, y: 0 },
                "in2": { x: 85, y: 0 },
                "out": { x: 58, y: 100 },
                "earth_left": { x: 0, y: 50 },
                "earth_right": { x: 100, y: 50 }
            }
        },
        defaults: {
            properties: {
                "Current Rating": "63 A",
                "Voltage": "415V TPN",
                "Company": "CPWD Approved Make"
            }
        },
        requiresBackendInit: true
    },
    {
        name: "VCB Panel",
        category: "switch",
        geometry: {
            size: { width: 140, height: 140 },
            connectionPoints: {
                "in": { x: 70, y: 0 },
                "out1": { x: 40, y: 140 },
                "out2": { x: 100, y: 140 },
                "earth_left": { x: 0, y: 70 },
                "earth_right": { x: 140, y: 70 }
            }
        },
        defaults: {
            properties: {
                "Voltage & Rating": "11 kV 800A",
                "Configuration": "Single Panel",
                "Short-Circuit": "26.3 kA / 1 sec"
            }
        },
        requiresBackendInit: true
    },
    {
        name: "MCCB",
        category: "switch",
        geometry: {
            size: { width: 80, height: 90 },
            connectionPoints: {
                "in": { x: 40, y: 0 },
                "out": { x: 40, y: 90 }
            }
        },
        defaults: {
            properties: {
                "Current Rating": "100 A",
                "Breaking Capacity": "16 kA",
                "Pole": "TP",
                "Company": "CPWD Approved Make"
            }
        }
    },
    {
        name: "RCCB",
        category: "switch",
        geometry: {
            size: { width: 80, height: 90 },
            connectionPoints: {
                "in": { x: 40, y: 0 },
                "out": { x: 40, y: 90 }
            }
        },
        defaults: {
            properties: {
                "Current Rating": "40 A",
                "Pole": "2P",
                "Sensitivity": "30mA / 100mA",
                "Company": "CPWD Approved Make"
            }
        }
    },
    {
        name: "Lighting Controls",
        category: "switch",
        geometry: {
            size: { width: 70, height: 70 },
            connectionPoints: {
                "in": { x: 35, y: 0 },
                "out": { x: 35, y: 70 }
            }
        },
        defaults: {
            properties: {
                "Power": "5 W",
                "Type": "PIR Occupancy Sensor (Non-Regulating)",
                "Capacity / Coverage": "10A, 5m dia"
            }
        }
    }
];

// ============================================================================
// ITEM RULES - Distribution Boards
// ============================================================================

const DISTRIBUTION_ITEMS: ItemRule[] = [
    {
        name: "VTPN",
        category: "distribution",
        geometry: {
            // Dynamic - calculated by GeometryCalculator based on Way
            size: { width: 120, height: 150 },
            connectionPoints: {
                "in": { x: 60, y: 0 },
                "out": { x: 60, y: 150 },
                "earth_left": { x: 0, y: 75 },
                "earth_right": { x: 120, y: 75 }
            }
        },
        defaults: {
            properties: {
                "Current Rating": "Up to 250A",
                "Way": "4 way (4+12)",
                "Company": "CPWD Approved Make"
            }
        },
        requiresBackendInit: true,
        defaultWay: "4 way (4+12)"
    },
    {
        name: "HTPN",
        category: "distribution",
        geometry: {
            // Dynamic - calculated by GeometryCalculator based on Way
            size: { width: 150, height: 120 },
            connectionPoints: {
                "in": { x: 75, y: 0 },
                "out": { x: 75, y: 120 },
                "earth_left": { x: 0, y: 60 },
                "earth_right": { x: 150, y: 60 }
            }
        },
        defaults: {
            properties: {
                "Way": "4 way (4+12)",
                "Company": "CPWD Approved Make"
            }
        },
        requiresBackendInit: true,
        defaultWay: "4 way (4+12)"
    },
    {
        name: "SPN DB",
        category: "distribution",
        geometry: {
            // Dynamic - calculated by GeometryCalculator based on Way
            size: { width: 100, height: 100 },
            connectionPoints: {
                "in": { x: 50, y: 0 },
                "earth_left": { x: 0, y: 50 },
                "earth_right": { x: 100, y: 50 }
            }
        },
        defaults: {
            properties: {
                "Way": "6 way (2+4)",
                "Company": "CPWD Approved Make"
            }
        },
        requiresBackendInit: true,
        defaultWay: "6 way (2+4)"
    },
    {
        name: "Busbar Chamber",
        category: "distribution",
        geometry: {
            // Dynamic - calculated by GeometryCalculator based on Length
            size: { width: 360, height: 150 },
            connectionPoints: {
                "in": { x: 180, y: 0 },
                "out1": { x: 30, y: 150 },
                "out2": { x: 90, y: 150 },
                "out3": { x: 150, y: 150 },
                "out4": { x: 210, y: 150 },
                "out5": { x: 270, y: 150 },
                "out6": { x: 330, y: 150 },
                "earth_left": { x: 0, y: 75 },
                "earth_right": { x: 360, y: 75 }
            }
        },
        defaults: {
            properties: {
                "Length": "1",
                "Company": "CPWD Approved Make"
            }
        },
        requiresBackendInit: true
    },
    {
        name: "Transformer",
        category: "distribution",
        geometry: {
            size: { width: 140, height: 140 },
            connectionPoints: {
                "in": { x: 70, y: 0 },
                "out": { x: 70, y: 140 },
                "earth_left": { x: 0, y: 70 },
                "earth_right": { x: 140, y: 70 },
                "earth_neutral": { x: 140, y: 108 }
            }
        },
        defaults: {
            properties: {
                "Transformer Type": "Oil Filled ONAN",
                "Capacity": "250 kVA",
                "Efficiency / Standard": "IS 1180 Level 2"
            }
        },
        requiresBackendInit: true
    },
    {
        name: "APFC Panel",
        category: "distribution",
        geometry: {
            size: { width: 120, height: 100 },
            connectionPoints: {
                "in": { x: 60, y: 0 },
                "earth_left": { x: 0, y: 50 },
                "earth_right": { x: 120, y: 50 }
            }
        },
        defaults: {
            properties: {
                "Panel Technology": "Conventional 14% Detuned APFC Panel",
                "Capacity": "50 kVAR",
                "Protection & Stages": "50kA MCCB + 8/12-Stage + 525V MPP Cap"
            }
        }
    },
    {
        name: "UPS",
        category: "distribution",
        geometry: {
            size: { width: 120, height: 100 },
            connectionPoints: {
                "in": { x: 60, y: 0 },
                "out": { x: 60, y: 100 },
                "earth_left": { x: 0, y: 50 },
                "earth_right": { x: 120, y: 50 }
            }
        },
        defaults: {
            properties: {
                "Phase Configuration": "1-Ph In / 1-Ph Out Online UPS",
                "Capacity": "2 kVA",
                "Topology & Backup": "IGBT True Sine Wave, 30-min SMF Battery"
            }
        }
    },
    {
        name: "Rising Mains",
        category: "distribution",
        geometry: {
            size: { width: 100, height: 180 },
            connectionPoints: {
                "in": { x: 50, y: 180 },
                "out1": { x: 100, y: 30 },
                "out2": { x: 100, y: 70 },
                "out3": { x: 100, y: 110 },
                "out4": { x: 100, y: 150 },
                "earth_left": { x: 0, y: 90 },
                "earth_right": { x: 100, y: 90 }
            }
        },
        defaults: {
            properties: {
                "Type": "Sandwiched / Bus Trunking",
                "Rating / Spec": "DSR 3.1.5",
                "Length": "12"
            }
        },
        requiresBackendInit: true
    }
];

// ============================================================================
// ITEM RULES - Connector/Junction Points
// ============================================================================

const CONNECTOR_POINT_ITEMS: ItemRule[] = [
    {
        name: "Point Switch Board",
        category: "connector_point",
        geometry: {
            size: { width: 200, height: 120 },
            connectionPoints: {
                "in": { x: 100, y: 0 },
                "out1": { x: 4, y: 120 },
                "out2": { x: 28, y: 120 },
                "out3": { x: 52, y: 120 },
                "out4": { x: 76, y: 120 },
                "out5": { x: 100, y: 120 },
                "out6": { x: 124, y: 120 },
                "out7": { x: 148, y: 120 },
                "out8": { x: 172, y: 120 },
                "out9": { x: 196, y: 120 }
            }
        },
        defaults: {
            properties: {
                "Avg. Run": "10 M",
                "Type": "Lighting"
            },
            accessories: [
                { "orboard_required": "false", "number_of_onboard": "1" }
            ]
        },
        requiresBackendInit: true
    },
    {
        name: "Avg. 5A Switch Board",
        category: "connector_point",
        geometry: {
            size: { width: 100, height: 100 },
            connectionPoints: {
                "in": { x: 50, y: 0 }
            }
        },
        defaults: {
            properties: {
                "Power": "150 W",
                "Avg. Run": "10 M",
                "Type": "Power"
            }
        }
    }
];

// ============================================================================
// ITEM RULES - Other Items
// ============================================================================

const OTHER_ITEMS: ItemRule[] = [
    {
        name: "Portal",
        category: "other",
        geometry: {
            size: { width: 60, height: 40 },
            connectionPoints: {
                "port": { x: 60, y: 20 }
            }
        },
        defaults: {
            properties: {
                "NetId": "",
                "Label": "",
                "Direction": "out"
            }
        }
    },
    {
        name: "LT Cubical Panel",
        category: "distribution",
        geometry: {
            size: { width: 300, height: 200 }, // Default size, will be dynamic
            connectionPoints: {
                "earth_left": { x: 0, y: 100 },
                "earth_right": { x: 300, y: 100 }
            }
        },
        defaults: {
            properties: {
                "Orientation": "Vertical",
                "Cable Alley": "Both",
                "Incomer Count": "1",
                "Busbar Material": "Aluminium",
                "Bus Coupling": "None"
            }
        },
        requiresBackendInit: true
    },
    {
        name: "Text",
        category: "other",
        geometry: {
            size: { width: 200, height: 50 },
            connectionPoints: {}
        },
        defaults: {
            properties: {
                "Text": "Text",
                "FontSize": "14",
                "FontFamily": "Arial",
                "Color": "#000000",
                "Align": "left"
            }
        }
    },
    {
        name: "Earthing",
        category: "other",
        geometry: {
            size: { width: 60, height: 70 },
            connectionPoints: {
                "in": { x: 30, y: 0 },
                "earth_left": { x: 0, y: 35 },
                "earth_right": { x: 60, y: 35 }
            }
        },
        defaults: {
            properties: {
                "Type": "Copper Plate (With Charcoal & Salt)",
                "Size / Spec": "600x600x3 mm"
            }
        }
    },
    {
        name: "Lightning Conductor",
        category: "other",
        geometry: {
            size: { width: 80, height: 100 },
            connectionPoints: {
                "in": { x: 40, y: 0 },
                "out": { x: 40, y: 100 }
            }
        },
        defaults: {
            properties: {
                "Component Type": "Single-Prong Finial (Supply & Fix)",
                "Material / Spec": "25mm dia x 300mm GI Tube + 85mm Base",
                "Mounting / Run": "Roof Apex"
            }
        }
    },
    {
        name: "Pole Erection",
        category: "other",
        geometry: {
            size: { width: 80, height: 120 },
            connectionPoints: {
                "in": { x: 40, y: 0 },
                "out": { x: 40, y: 120 }
            }
        },
        defaults: {
            properties: {
                "Pole / Accessory Type": "RCC / PCC Pole Erection",
                "Length / Size Spec": "4.5m to 6.5m",
                "Foundation / Class": "Brick Ballast + 150mm CC 1:3:6"
            }
        }
    },
    {
        name: "Cable Tray",
        category: "other",
        geometry: {
            size: { width: 120, height: 80 },
            connectionPoints: {
                "in": { x: 60, y: 0 },
                "out": { x: 60, y: 80 }
            }
        },
        defaults: {
            properties: {
                "Material / Finish": "Powder Coated M.S.",
                "Fitting Type": "Straight Perforated Tray (per m)",
                "Tray Size": "100 mm width X 50 mm depth X 1.6 mm thickness",
                "Length": "1"
            }
        }
    },
    {
        name: "Lifts",
        category: "load",
        geometry: {
            size: { width: 110, height: 110 },
            connectionPoints: { "in": { x: 55, y: 0 } }
        },
        defaults: {
            properties: {
                "Power": "11000 W",
                "Lift Type": "MRL Passenger Lift",
                "Capacity & Stops": "13 Passenger (884 kg), G+4 / 5 Stops",
                "Drive & Supply": "1.0 MPS VVVF Regen, 415V 3-Ph + ARD"
            }
        }
    },
    {
        name: "Fire Alarm System",
        category: "other",
        geometry: {
            size: { width: 120, height: 100 },
            connectionPoints: {
                "in": { x: 60, y: 0 },
                "out1": { x: 30, y: 100 },
                "out2": { x: 90, y: 100 }
            }
        },
        defaults: {
            properties: {
                "Power": "150 W",
                "Device / Panel": "Addressable FACP (Two Loop)",
                "Approval / Standard": "IS 2189 / UL / LPCB"
            }
        },
        requiresBackendInit: true
    },
    {
        name: "Earth Busbar",
        category: "other",
        geometry: {
            size: { width: 240, height: 60 },
            connectionPoints: {
                "earth_tap1": { x: 30, y: 0 },
                "earth_tap2": { x: 66, y: 0 },
                "earth_tap3": { x: 102, y: 0 },
                "earth_tap4": { x: 138, y: 0 },
                "earth_tap5": { x: 174, y: 0 },
                "earth_tap6": { x: 210, y: 0 },
                "earth_out1": { x: 60, y: 60 },
                "earth_out2": { x: 180, y: 60 },
                "earth_left": { x: 0, y: 30 },
                "earth_right": { x: 240, y: 30 }
            }
        },
        defaults: {
            properties: {
                "Item": "Copper Earth Busbar 50x5 mm",
                "Material / Spec": "Electrolytic Copper 50 mm x 5 mm on DMC Insulators",
                "Length": "1",
                "Taps": "6",
                "Unit": "Meter"
            }
        },
        requiresBackendInit: true
    }
];

// ============================================================================
// CONNECTOR RULES
// ============================================================================

const CONNECTOR_RULES: ConnectorRule[] = [
    {
        materialType: "Cable",
        defaults: {
            properties: {
                "Conductor": "Aluminium",
                "Armoured": "Armoured",
                "Voltage Grade": "1.1 kV LT",
                "Core": "2 Core",
                "Size": "6 sq.mm.",
                "Company": "Approved Make"
            },
            laying: {},
            accessories: []
        }
    },
    {
        materialType: "Wiring",
        defaults: {
            properties: {
                "Conduit": "Medium Class PVC Conduit",
                "Conduit size": "Suitable",
                "Conductor Size": "2 x 1.5 + 1 x 1.5 ECC"
            },
            laying: {},
            accessories: []
        }
    },
    {
        materialType: "Earthing",
        defaults: {
            properties: {
                "Type": "Surface / Recess Earth Strip (GI)",
                "Size / Spec": "25x5 mm GI Strip",
                "Earthing Role": "Body Earthing (Protective)"
            },
            laying: {},
            accessories: []
        }
    }
];

// ============================================================================
// DEFAULT RULES REGISTRY
// ============================================================================

/**
 * Registry of all item rules, indexed by name
 */
const ITEM_RULES_MAP: Map<string, ItemRule> = new Map();

// Register all item rules
const ALL_ITEM_RULES = [
    ...LOAD_ITEMS,
    ...SOURCE_ITEMS,
    ...SWITCH_ITEMS,
    ...DISTRIBUTION_ITEMS,
    ...CONNECTOR_POINT_ITEMS,
    ...OTHER_ITEMS
];

ALL_ITEM_RULES.forEach(rule => {
    ITEM_RULES_MAP.set(rule.name, rule);
});

/**
 * Registry of connector rules, indexed by material type
 */
const CONNECTOR_RULES_MAP: Map<string, ConnectorRule> = new Map();

CONNECTOR_RULES.forEach(rule => {
    CONNECTOR_RULES_MAP.set(rule.materialType, rule);
});

// ============================================================================
// PUBLIC API - DefaultRulesEngine
// ============================================================================

/**
 * Centralized Default Rules Engine
 * 
 * Provides access to all default rules for items and connectors.
 * Use this class to get geometry, properties, and other defaults.
 */
export class DefaultRulesEngine {
    /**
     * Get the complete rule for an item by name
     */
    static getItemRule(name: string): ItemRule | undefined {
        return ITEM_RULES_MAP.get(name);
    }

    /**
     * Get geometry (size and connection points) for an item
     */
    static getItemGeometry(name: string): ItemGeometry | undefined {
        const rule = ITEM_RULES_MAP.get(name);
        return rule?.geometry;
    }

    /**
     * Get default properties for an item
     */
    static getItemDefaults(name: string): ItemPropertyDefaults | undefined {
        const rule = ITEM_RULES_MAP.get(name);
        return rule?.defaults;
    }

    /**
     * Check if an item requires backend initialization (API call)
     */
    static requiresBackendInit(name: string): boolean {
        const rule = ITEM_RULES_MAP.get(name);
        return rule?.requiresBackendInit ?? false;
    }

    /**
     * Get default Way value for distribution boards
     */
    static getDefaultWay(name: string): string | undefined {
        const rule = ITEM_RULES_MAP.get(name);
        return rule?.defaultWay;
    }

    /**
     * Get the complete rule for a connector by material type
     */
    static getConnectorRule(materialType: string): ConnectorRule | undefined {
        return CONNECTOR_RULES_MAP.get(materialType);
    }

    /**
     * Get default properties for a connector
     */
    static getConnectorDefaults(materialType: string): ConnectorRule['defaults'] | undefined {
        const rule = CONNECTOR_RULES_MAP.get(materialType);
        return rule?.defaults;
    }

    /**
     * Get all item names that have rules defined
     */
    static getAllItemNames(): string[] {
        return Array.from(ITEM_RULES_MAP.keys());
    }

    /**
     * Get all items of a specific category
     */
    static getItemsByCategory(category: ItemRule['category']): ItemRule[] {
        return ALL_ITEM_RULES.filter(rule => rule.category === category);
    }

    /**
     * Check if an item is a load item (for power calculations)
     */
    static isLoadItem(name: string): boolean {
        const rule = ITEM_RULES_MAP.get(name);
        return rule?.category === 'load';
    }

    /**
     * Register a new item rule (for runtime extensions)
     */
    static registerItemRule(rule: ItemRule): void {
        ITEM_RULES_MAP.set(rule.name, rule);
    }

    /**
     * Register a new connector rule (for runtime extensions)
     */
    static registerConnectorRule(rule: ConnectorRule): void {
        CONNECTOR_RULES_MAP.set(rule.materialType, rule);
    }

    // ========================================================================
    // PHASE TYPE AND DYNAMIC CONNECTOR CONFIGURATION
    // ========================================================================

    /**
     * Items that are excluded from automatic core/wire calculation
     * (Point Switch Board and Avg. 5A Switch Board use fixed wiring)
     */
    private static readonly EXCLUDED_FROM_PHASE_LOGIC = [
        "Point Switch Board",
        "Avg. 5A Switch Board"
    ];

    /**
     * Three-phase items - require 3.5/4 Core cables or 3-wire phase configuration
     */
    private static readonly THREE_PHASE_ITEMS = [
        "VCB Panel",
        "Transformer",
        "DG Set",
        "APFC Panel",
        "Lifts",
        "Rising Mains",
        "VTPN",
        "HTPN",
        "Source",  // Source is typically 3-phase
        "LT Cubical Panel"
    ];

    /**
     * Three-phase switch types (based on voltage property "415V TPN" or "415V FP")
     */
    private static readonly THREE_PHASE_SWITCH_VOLTAGES = [
        "415V TPN",
        "415V FP"
    ];

    /**
     * Single-phase items - require 2 Core cables or 2-wire phase configuration
     */
    private static readonly SINGLE_PHASE_ITEMS = [
        "SPN DB"
    ];

    /**
     * Single-phase switch types (based on voltage property "230V DP")
     */
    private static readonly SINGLE_PHASE_SWITCH_VOLTAGES = [
        "230V DP"
    ];

    /**
     * Determines if an item should be excluded from phase-based connector logic
     */
    static isExcludedFromPhaseLogic(itemName: string): boolean {
        return this.EXCLUDED_FROM_PHASE_LOGIC.includes(itemName);
    }

    /**
     * Determines the phase type of an item based on its name and properties
     * @param itemName - The name of the item
     * @param itemProperties - The item's properties (optional, used to check voltage)
     * @returns 'three-phase' | 'single-phase' | 'unknown'
     */
    static getItemPhaseType(
        itemName: string,
        itemProperties?: Record<string, string>
    ): 'three-phase' | 'single-phase' | 'unknown' {
        // Check if item is excluded
        if (this.isExcludedFromPhaseLogic(itemName)) {
            return 'unknown';
        }

        // Check explicit three-phase items
        if (this.THREE_PHASE_ITEMS.includes(itemName)) {
            return 'three-phase';
        }

        // UPS incomer phase depends on Phase Configuration ("3-Ph In / ..." vs "1-Ph In / ...")
        if (itemName === 'UPS') {
            const cfg = (itemProperties?.["Phase Configuration"] || "").toUpperCase();
            return cfg.includes("3-PH IN") ? 'three-phase' : 'single-phase';
        }

        // Infrastructure / protective items are phase-agnostic
        if (itemName === 'Cable Tray' || itemName === 'Pole Erection' || itemName === 'Lightning Conductor' || itemName === 'Earthing') {
            return 'unknown';
        }

        // Check explicit single-phase items
        if (this.SINGLE_PHASE_ITEMS.includes(itemName)) {
            return 'single-phase';
        }

        // Check switch items by their voltage property
        if (itemProperties) {
            const voltage = itemProperties["Voltage"] || "";

            // Check for TPN/FP (three-phase)
            if (this.THREE_PHASE_SWITCH_VOLTAGES.some(v => voltage.includes(v.replace("415V ", "")))) {
                return 'three-phase';
            }

            // Check for DP (single-phase)
            if (this.SINGLE_PHASE_SWITCH_VOLTAGES.some(v => voltage.includes(v.replace("230V ", "")))) {
                return 'single-phase';
            }
        }

        // Load items are typically single-phase
        const rule = ITEM_RULES_MAP.get(itemName);
        if (rule?.category === 'load') {
            return 'single-phase';
        }

        // Check switch voltage in defaults
        if (rule?.category === 'switch' && rule.defaults.properties["Voltage"]) {
            const defaultVoltage = rule.defaults.properties["Voltage"];
            if (defaultVoltage.includes("TPN") || defaultVoltage.includes("FP")) {
                return 'three-phase';
            }
            if (defaultVoltage.includes("DP")) {
                return 'single-phase';
            }
        }

        return 'unknown';
    }

    /**
     * Gets the appropriate cable core configuration based on downstream item
     * @param targetItemName - Name of the downstream (target) item
     * @param targetProperties - Properties of the target item (optional)
     * @returns Core specification string (e.g., "4 Core", "2 Core")
     * 
     * Valid Core values from database: "1 Core", "2 Core", "3 Core", "3.5 Core", "4 Core", "5 Core"
     */
    static getCableCoreForTarget(
        targetItemName: string,
        targetProperties?: Record<string, string>
    ): string {
        // Excluded items use default 2 Core
        if (this.isExcludedFromPhaseLogic(targetItemName)) {
            return "2 Core";
        }

        const phaseType = this.getItemPhaseType(targetItemName, targetProperties);

        if (phaseType === 'three-phase') {
            return "4 Core";  // 4 Core for 3-phase (R, Y, B, N)
        }

        // Default to 2 Core for single-phase or unknown
        return "2 Core";
    }

    /**
     * Gets the appropriate wiring Conductor Size based on downstream item
     * Uses database-compatible format from Schedule.xlsx
     * 
     * Database format examples:
     * - Single-phase: "2 x 1.5 sq.mm" (2 wires: phase + neutral)
     *                 "2 x 1.5 + 1 x 1.5 sq.mm" (2 phase/neutral + 1 earth)
     * - Three-phase:  "3 x 1.5 + 2 x 1.5 sq.mm" (3 phase + 2 neutral/earth)
     * 
     * @param targetItemName - Name of the downstream (target) item
     * @param targetProperties - Properties of the target item (optional)
     * @returns Object with wire configuration info
     */
    static getWiringConfigForTarget(
        targetItemName: string,
        targetProperties?: Record<string, string>
    ): { phase: number; neutral: number; earth: number; description: string; conductorSize: string } {
        // Excluded items use default single-phase wiring
        if (this.isExcludedFromPhaseLogic(targetItemName)) {
            return {
                phase: 2,
                neutral: 0,
                earth: 1,
                description: "2 x wire (P+N) + 1 x wire (E)",
                conductorSize: "2 x 1.5 + 1 x 1.5 ECC"
            };
        }

        const phaseType = this.getItemPhaseType(targetItemName, targetProperties);

        if (phaseType === 'three-phase') {
            // Three-phase: 4 wires for phases+neutral + 2 earth (CPWD DSR Sheet 21)
            return {
                phase: 3,
                neutral: 2,
                earth: 0,
                description: "4 x wire (R,Y,B,N) + 2 x ECC",
                conductorSize: "4 x 2.5 + 2 x 2.5 ECC"
            };
        }

        // Single-phase: 2 wires for phase + neutral, 1 for earth
        return {
            phase: 2,
            neutral: 0,
            earth: 1,
            description: "2 x wire (P+N) + 1 x wire (E)",
            conductorSize: "2 x 1.5 + 1 x 1.5 ECC"
        };
    }

    /**
     * Gets the default outgoing current rating threshold for distribution boards
     * The system should select the lowest available rating >= this threshold.
     */
    static getDefaultOutgoingThreshold(itemName: string): number {
        switch (itemName) {
            case "SPN DB":
                return 6;
            case "HTPN":
                return 10;
            case "VTPN":
                return 25;
            default:
                return 0;
        }
    }

    /**
     * Gets complete connector defaults with dynamic core/wire configuration
     * based on the target (downstream) item
     * @param materialType - 'Cable', 'Wiring', or 'Earthing'
     * @param targetItemName - Name of the target item
     * @param targetProperties - Properties of the target item (optional)
     * @returns Connector defaults with appropriate core/wire configuration
     */
    static getConnectorDefaultsForTarget(
        materialType: 'Cable' | 'Wiring' | 'Earthing',
        targetItemName: string,
        targetProperties?: Record<string, string>
    ): ConnectorRule['defaults'] {
        // Get base defaults
        const baseDefaults = this.getConnectorDefaults(materialType);
        if (!baseDefaults) {
            return { properties: {}, laying: {}, accessories: [] };
        }

        // Clone the defaults to avoid mutating the original
        const result = {
            properties: { ...baseDefaults.properties },
            laying: { ...baseDefaults.laying },
            accessories: [...(baseDefaults.accessories || [])]
        };

        // Apply dynamic configuration based on target item
        if (materialType === 'Cable') {
            result.properties["Core"] = this.getCableCoreForTarget(targetItemName, targetProperties);
        } else if (materialType === 'Wiring') {
            const wiringConfig = this.getWiringConfigForTarget(targetItemName, targetProperties);
            // Use database-compatible Conductor Size format
            result.properties["Conductor Size"] = wiringConfig.conductorSize;
            result.properties["Wire Configuration"] = wiringConfig.description;
        }

        return result;
    }
}

// ============================================================================
// BACKWARD COMPATIBILITY EXPORTS
// ============================================================================

/**
 * @deprecated Use DefaultRulesEngine.getItemDefaults() instead
 * This export is maintained for backward compatibility during migration
 */
export const LOAD_ITEM_DEFAULTS: Record<string, Record<string, string>> = {};
LOAD_ITEMS.forEach(item => {
    LOAD_ITEM_DEFAULTS[item.name] = item.defaults.properties;
});
// Also add switch items that had defaults in the old system
SWITCH_ITEMS.forEach(item => {
    LOAD_ITEM_DEFAULTS[item.name] = item.defaults.properties;
});
// Add Point Switch Board
const psb = CONNECTOR_POINT_ITEMS.find(i => i.name === "Point Switch Board");
if (psb) {
    LOAD_ITEM_DEFAULTS[psb.name] = psb.defaults.properties;
}

/**
 * @deprecated Use DefaultRulesEngine.getItemGeometry() instead
 * This export is maintained for backward compatibility during migration
 */
export const STATIC_ITEM_DEFINITIONS: Record<string, { size: Size, connectionPoints: Record<string, Point> }> = {};
ALL_ITEM_RULES.forEach(rule => {
    STATIC_ITEM_DEFINITIONS[rule.name] = {
        size: rule.geometry.size,
        connectionPoints: rule.geometry.connectionPoints
    };
});
// Add default fallback
STATIC_ITEM_DEFINITIONS["default"] = {
    size: { width: 60, height: 60 },
    connectionPoints: { "in": { x: 30, y: 0 } }
};

/**
 * @deprecated Use DefaultRulesEngine.getItemGeometry() instead
 */
export const getItemDefinition = (name: string) => {
    return STATIC_ITEM_DEFINITIONS[name] || STATIC_ITEM_DEFINITIONS["default"];
};
