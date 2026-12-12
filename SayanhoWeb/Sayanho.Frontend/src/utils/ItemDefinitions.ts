import { Point, Size } from '../types';

export const STATIC_ITEM_DEFINITIONS: Record<string, { size: Size, connectionPoints: Record<string, Point> }> = {
    "Portal": {
        size: { width: 60, height: 40 },
        connectionPoints: {
            "port": { x: 60, y: 20 }
        }
    },
    "Source": {
        size: { width: 60, height: 60 },
        connectionPoints: {
            "out": { x: 30, y: 60 }
        }
    },
    "Main Switch": {
        size: { width: 100, height: 100 },
        connectionPoints: {
            "in": { x: 50, y: 0 },
            "out": { x: 50, y: 100 },
            "earth_left": { x: 0, y: 50 },
            "earth_right": { x: 100, y: 50 }
        }
    },
    "Change Over Switch": {
        size: { width: 100, height: 100 },
        connectionPoints: {
            "in1": { x: 31, y: 0 },
            "in2": { x: 85, y: 0 },
            "out": { x: 58, y: 100 },
            "earth_left": { x: 0, y: 50 },
            "earth_right": { x: 100, y: 50 }
        }
    },
    "Bulb": {
        size: { width: 60, height: 60 },
        connectionPoints: {
            "in": { x: 30, y: 0 }
        }
    },
    "Tube Light": {
        size: { width: 80, height: 48 },
        connectionPoints: {
            "in": { x: 40, y: 0 }
        }
    },
    "Ceiling Fan": {
        size: { width: 60, height: 60 },
        connectionPoints: {
            "in": { x: 30, y: 0 }
        }
    },
    "Exhaust Fan": {
        size: { width: 60, height: 60 },
        connectionPoints: {
            "in": { x: 30, y: 0 }
        }
    },
    "Wall Fan": {
        size: { width: 80, height: 80 },
        connectionPoints: {
            "in": { x: 40, y: 0 }
        }
    },
    "Pedestal Fan": {
        size: { width: 80, height: 90 },
        connectionPoints: {
            "in": { x: 40, y: 0 }
        }
    },
    "Split AC": {
        size: { width: 80, height: 60 },
        connectionPoints: {
            "in": { x: 40, y: 0 }
        }
    },
    "AC Point": {
        size: { width: 80, height: 60 },
        connectionPoints: {
            "in": { x: 40, y: 0 }
        }
    },
    "Geyser": {
        size: { width: 60, height: 60 },
        connectionPoints: {
            "in": { x: 30, y: 0 }
        }
    },
    "Geyser Point": {
        size: { width: 60, height: 60 },
        connectionPoints: {
            "in": { x: 30, y: 0 }
        }
    },
    "Call Bell": {
        size: { width: 60, height: 60 },
        connectionPoints: {
            "in": { x: 30, y: 0 }
        }
    },
    "Point Switch Board": {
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
    "Avg. 5A Switch Board": {
        size: { width: 100, height: 100 },
        connectionPoints: {
            "in": { x: 50, y: 0 }
        }
    },
    "LT Cubical Panel": {
        size: { width: 300, height: 200 },
        connectionPoints: {
            "earth_left": { x: 0, y: 100 },
            "earth_right": { x: 300, y: 100 }
        }
    },
    "VCB Panel": {
        size: { width: 140, height: 140 },
        connectionPoints: {
            "in": { x: 70, y: 0 },
            "out1": { x: 40, y: 140 },
            "out2": { x: 100, y: 140 },
            "earth_left": { x: 0, y: 70 },
            "earth_right": { x: 140, y: 70 }
        }
    },
    "Transformer": {
        size: { width: 140, height: 140 },
        connectionPoints: {
            "in": { x: 70, y: 0 },
            "out": { x: 70, y: 140 },
            "earth_left": { x: 0, y: 70 },
            "earth_right": { x: 140, y: 70 },
            "earth_neutral": { x: 140, y: 108 }
        }
    },
    "DG Set": {
        size: { width: 140, height: 120 },
        connectionPoints: {
            "out": { x: 70, y: 120 },
            "earth_left": { x: 0, y: 60 },
            "earth_right": { x: 140, y: 60 },
            "earth_neutral": { x: 140, y: 92 }
        }
    },
    "APFC Panel": {
        size: { width: 120, height: 100 },
        connectionPoints: {
            "in": { x: 60, y: 0 },
            "earth_left": { x: 0, y: 50 },
            "earth_right": { x: 120, y: 50 }
        }
    },
    "UPS": {
        size: { width: 120, height: 100 },
        connectionPoints: {
            "in": { x: 60, y: 0 },
            "out": { x: 60, y: 100 },
            "earth_left": { x: 0, y: 50 },
            "earth_right": { x: 120, y: 50 }
        }
    },
    "Lifts": {
        size: { width: 110, height: 110 },
        connectionPoints: {
            "in": { x: 55, y: 0 }
        }
    },
    "Pole Erection": {
        size: { width: 80, height: 120 },
        connectionPoints: {
            "in": { x: 40, y: 0 },
            "out": { x: 40, y: 120 }
        }
    },
    "Cable Tray": {
        size: { width: 120, height: 80 },
        connectionPoints: {
            "in": { x: 60, y: 0 },
            "out": { x: 60, y: 80 }
        }
    },
    "Rising Mains": {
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
    "MCCB": {
        size: { width: 80, height: 90 },
        connectionPoints: { "in": { x: 40, y: 0 }, "out": { x: 40, y: 90 } }
    },
    "RCCB": {
        size: { width: 80, height: 90 },
        connectionPoints: { "in": { x: 40, y: 0 }, "out": { x: 40, y: 90 } }
    },
    "Lighting Controls": {
        size: { width: 70, height: 70 },
        connectionPoints: { "in": { x: 35, y: 0 }, "out": { x: 35, y: 70 } }
    },
    "LED Light": {
        size: { width: 60, height: 60 },
        connectionPoints: { "in": { x: 30, y: 0 } }
    },
    "BLDC Fan": {
        size: { width: 60, height: 60 },
        connectionPoints: { "in": { x: 30, y: 0 } }
    },
    "Fans (AC, Exhaust, Circulator)": {
        size: { width: 60, height: 60 },
        connectionPoints: { "in": { x: 30, y: 0 } }
    },
    "Air Conditioning": {
        size: { width: 80, height: 60 },
        connectionPoints: { "in": { x: 40, y: 0 } }
    },
    "Power & Industrial Socket": {
        size: { width: 80, height: 60 },
        connectionPoints: { "in": { x: 40, y: 0 } }
    },
    "Earthing": {
        size: { width: 60, height: 70 },
        connectionPoints: {
            "in": { x: 30, y: 0 },
            "earth_left": { x: 0, y: 35 },
            "earth_right": { x: 60, y: 35 }
        }
    },
    "Earth Busbar": {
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
    "Lightning Conductor": {
        size: { width: 80, height: 100 },
        connectionPoints: {
            "in": { x: 40, y: 0 },
            "out": { x: 40, y: 100 }
        }
    },
    "Fire Alarm System": {
        size: { width: 120, height: 100 },
        connectionPoints: {
            "in": { x: 60, y: 0 },
            "out1": { x: 30, y: 100 },
            "out2": { x: 90, y: 100 }
        }
    },
    // Default fallback for others
    "default": {
        size: { width: 60, height: 60 },
        connectionPoints: {
            "in": { x: 30, y: 0 }
        }
    }
};

export const getItemDefinition = (name: string) => {
    return STATIC_ITEM_DEFINITIONS[name] || STATIC_ITEM_DEFINITIONS["default"];
};
