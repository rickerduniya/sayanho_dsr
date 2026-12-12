// Central definition for item categories and their contents
// Used by both SLD Sidebar and Layout Sidebar for consistency

export interface CategoryDefinition {
    id: string; // Internal ID
    label: string; // Display Name
    icon: string; // Emoji or Icon char
    sldItems: string[]; // List of SLD Item Names
    order: number;
    styleClass?: string; // Optional styling class reference
}

export const UNIFIED_ITEM_CATEGORIES: CategoryDefinition[] = [
    {
        id: 'ht_substation',
        label: 'HT & Substation',
        icon: '🏭',
        order: 1,
        sldItems: ["VCB Panel", "Transformer", "DG Set"],
        styleClass: "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-200"
    },
    {
        id: 'distribution',
        label: 'Distribution & Risers',
        icon: '📦',
        order: 2,
        sldItems: ["LT Cubical Panel", "APFC Panel", "UPS", "Rising Mains", "Busbar Chamber", "VTPN", "HTPN", "SPN DB"],
        styleClass: "bg-blue-100 text-blue-900 dark:bg-blue-900/40 dark:text-blue-200"
    },
    {
        id: 'switchgear',
        label: 'Switchgear & Protection',
        icon: '⏻',
        order: 3,
        sldItems: ["Main Switch", "Change Over Switch", "MCCB", "RCCB"],
        styleClass: "bg-orange-100 text-orange-900 dark:bg-orange-900/40 dark:text-orange-200"
    },
    {
        id: 'switch_boards',
        label: 'Switch Boards & Sockets',
        icon: '⬚',
        order: 4,
        sldItems: [
            "Point Switch Board",
            "Power & Industrial Socket",
            "Avg. 5A Switch Board"
        ],
        styleClass: "bg-slate-200 text-slate-900 dark:bg-slate-800/60 dark:text-slate-300"
    },
    {
        id: 'lighting',
        label: 'LED Luminaires & Controls',
        icon: '💡',
        order: 5,
        sldItems: ["LED Light", "Lighting Controls", "Pole Erection", "Bulb", "Tube Light"],
        styleClass: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
    },
    {
        id: 'fans',
        label: 'Fans',
        icon: '❄️',
        order: 6,
        sldItems: ["BLDC Fan", "Ceiling Fan", "Exhaust Fan", "Wall Fan", "Pedestal Fan"],
        styleClass: "bg-teal-100 text-teal-900 dark:bg-teal-900/40 dark:text-teal-200"
    },
    {
        id: 'appliances',
        label: 'HVAC & Appliances',
        icon: '🔧',
        order: 7,
        sldItems: ["Air Conditioning", "Lifts", "AC Point", "Split AC", "Geyser Point"],
        styleClass: "bg-purple-100 text-purple-900 dark:bg-purple-900/40 dark:text-purple-200"
    },
    {
        id: 'fire_alarm',
        label: 'Earthing & Fire Alarm',
        icon: '🚨',
        order: 8,
        sldItems: ["Earthing", "Earth Busbar", "Lightning Conductor", "Fire Alarm System"],
        styleClass: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200"
    },
    {
        id: 'infrastructure',
        label: 'Infrastructure',
        icon: '⚡',
        order: 9,
        sldItems: ["Source", "Portal", "Cable Tray"],
        styleClass: "bg-rose-100 text-rose-900 dark:bg-rose-900/40 dark:text-rose-200"
    },
    {
        id: 'others',
        label: 'Others',
        icon: '🔔',
        order: 10,
        sldItems: ["Call Bell"],
        styleClass: "bg-pink-100 text-pink-900 dark:bg-pink-900/40 dark:text-pink-200"
    }
];
