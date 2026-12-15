import { CanvasItem, Connector, CanvasSheet } from '../types';
import { ApplicationSettings } from './ApplicationSettings';
import { isEarthingConnector } from './PhaseCompatibility';

export type ResolvedPhase = 'R' | 'Y' | 'B' | 'ALL' | '';

/**
 * Parse an HTPN outgoing point key into its phase.
 * Handles keys like "out1_Red Phase", "out2_Yellow Phase", "out3_Blue Phase"
 * as well as legacy short forms ("R1", "out1_R", "R", ...).
 */
export function parseHtpnPointPhase(pointKey?: string): 'R' | 'Y' | 'B' | null {
    if (!pointKey) return null;
    const upper = pointKey.toUpperCase();
    if (upper.includes('YELLOW')) return 'Y';
    if (upper.includes('BLUE')) return 'B';
    if (upper.includes('RED')) return 'R';
    // Suffix/prefix forms: out1_R, out1-Y, (R), R1, Y2, B3 ...
    if (upper.includes('_Y') || upper.includes('-Y') || upper.includes('(Y)') || upper.includes(' Y')) return 'Y';
    if (upper.includes('_B') || upper.includes('-B') || upper.includes('(B)') || upper.includes(' B')) return 'B';
    if (upper.includes('_R') || upper.includes('-R') || upper.includes('(R)') || upper.includes(' R')) return 'R';
    const trimmed = upper.trim();
    if (trimmed === 'R' || trimmed.startsWith('R')) return 'R';
    if (trimmed === 'Y' || trimmed.startsWith('Y')) return 'Y';
    if (trimmed === 'B' || trimmed.startsWith('B')) return 'B';
    // Legacy fallback mirroring the original includes() checks.
    if (pointKey.includes('R')) return 'R';
    if (pointKey.includes('Y')) return 'Y';
    if (pointKey.includes('B')) return 'B';
    return null;
}

const connectorEdgeKey = (c: Connector): string => {
    const sId = c.sourceItem?.uniqueID || 'null';
    const tId = c.targetItem?.uniqueID || 'null';
    return `${sId}:${c.sourcePointKey || ''}->${tId}:${c.targetPointKey || ''}`;
};

/** Numeric index of an `out{N}` point key (0-based), or -1 when not parseable. */
export function getOutgoingIndex(sourcePointKey?: string): number {
    if (!sourcePointKey) return -1;
    const m = /^out(\d+)/i.exec(sourcePointKey);
    if (!m) return -1;
    const n = parseInt(m[1], 10);
    return isNaN(n) ? -1 : n - 1;
}

/** Single-phase outgoing poles on panels (DP/SP/1P…), as used by the tracer. */
export function isSinglePhasePole(pole?: string): boolean {
    if (!pole) return false;
    const u = pole.toUpperCase();
    return u.startsWith('DP') || u.startsWith('SP') || u.startsWith('1P');
}

/** True when a Main/Change-Over switch is configured single-phase. */
export function isSinglePhaseSwitchItem(item?: CanvasItem | null): boolean {
    if (!item) return false;
    const voltage = ((item.properties?.[0] || {}) as Record<string, string>)['Voltage'] || '';
    if (item.name === 'Main Switch') return voltage.includes('DP');
    if (item.name === 'Change Over Switch') return voltage.includes('DP') || voltage.includes('230V');
    return false;
}

const normalizePhaseValue = (p?: string): ResolvedPhase => {
    if (p === 'R' || p === 'Y' || p === 'B' || p === 'ALL') return p;
    return '';
};

/**
 * Locally-determined outgoing phase for any device that can emit
 * single-phase outputs — HTPN ways, Busbar taps, LT panel feeders, SPN DBs,
 * single-phase switches — mirroring the tracer's per-device rules.
 *
 * Returns the phase when the device's own point keys / outgoing config /
 * properties decide it, `null` when the phase must be inherited from the
 * upstream (incoming) connector, or `''` when it cannot be determined.
 */
export function getLocalOutgoingPhase(
    connector: Connector,
    sourceItem?: CanvasItem | null
): ResolvedPhase | null {
    const src = sourceItem || connector.sourceItem;
    const srcName = src?.name || '';
    const props = ((src?.properties?.[0] || {}) as Record<string, string>);
    const outgoings = src?.outgoing || [];

    if (srcName.includes('HTPN')) {
        return parseHtpnPointPhase(connector.sourcePointKey) || '';
    }
    if (srcName === 'Busbar Chamber') {
        const bars = (props['Bars'] || '4').toString().trim();
        // 2-bar busbar is a single-phase system: every tap carries the incomer phase.
        if (bars === '2') return null;
        // 4-bar busbar: per-tap phase configuration (R/Y/B or ALL).
        const idx = getOutgoingIndex(connector.sourcePointKey);
        const configured = idx >= 0 && idx < outgoings.length ? outgoings[idx]?.['Phase'] : undefined;
        const fallback = ['R', 'Y', 'B'][Math.max(idx, 0) % 3];
        const normalized = normalizePhaseValue((configured || fallback)?.toString());
        if (normalized === 'ALL') return 'ALL';
        return normalized || '';
    }
    if (srcName.includes('Cubical Panel')) {
        const idx = getOutgoingIndex(connector.sourcePointKey);
        const out = idx >= 0 && idx < outgoings.length ? outgoings[idx] : undefined;
        // Unconfigured panel outgoing: fall back to upstream inheritance.
        if (!out) return null;
        if (isSinglePhasePole(out['Pole'])) return normalizePhaseValue(out['Phase']) || 'R';
        return 'ALL';
    }
    // SPN DB is single-phase: the whole board (and every outgoing) rides the incomer phase.
    if (srcName === 'SPN DB') return null;
    if (srcName === 'Main Switch' || srcName === 'Change Over Switch') {
        return isSinglePhaseSwitchItem(src) ? null : 'ALL';
    }
    if (srcName.includes('VTPN')) return 'ALL';
    if (srcName === 'Source') {
        return (props['Type'] || '').includes('3-phase') ? 'ALL' : 'R';
    }
    // Generic passthrough (switch boards, chained loads…): inherit upstream.
    return null;
}

/**
 * Resolve the phase for a connector without requiring a Source-rooted trace.
 * Order: stored currentValues -> device-local outgoing phase (HTPN ways,
 * Busbar taps, LT panel feeders, …) -> walk upstream through the incoming
 * connector of the source item (handles grand-children of any such device).
 */
export function resolveUpstreamPhase(
    connector: Connector,
    allConnectors: Connector[],
    allItems?: CanvasItem[],
    visited: Set<string> = new Set<string>(),
    depth = 0
): ResolvedPhase {
    if (depth > 50) return '';
    const stored = connector.currentValues?.['Phase'];
    if (stored === 'R' || stored === 'Y' || stored === 'B' || stored === 'ALL') return stored;

    const edgeKey = connectorEdgeKey(connector);
    if (visited.has(edgeKey)) return '';
    visited.add(edgeKey);

    // Prefer the fresh item (outgoing config / properties may have changed
    // after the connector snapshot was taken).
    const srcId = connector.sourceItem?.uniqueID;
    const fresh = (allItems && srcId) ? allItems.find(i => i.uniqueID === srcId) : undefined;
    const local = getLocalOutgoingPhase(connector, fresh || connector.sourceItem);
    if (local === 'R' || local === 'Y' || local === 'B' || local === 'ALL') return local;
    if (local === '') return '';

    if (!srcId) return '';
    const incoming = allConnectors.find(c =>
        c.targetItem?.uniqueID === srcId && connectorEdgeKey(c) !== edgeKey
    );
    if (!incoming) return '';
    return resolveUpstreamPhase(incoming, allConnectors, allItems, visited, depth + 1);
}

export class NetworkAnalyzer {
    private allItems: CanvasItem[] = [];
    private allConnectors: Connector[] = [];
    private allSheets: CanvasSheet[];

    constructor(sheets: CanvasSheet[]) {
        this.allSheets = sheets;

        // Collect items and connectors from all sheets
        this.allSheets.forEach(sheet => {
            this.allItems.push(...sheet.canvasItems);
            this.allConnectors.push(...sheet.storedConnectors);
        });

        // After computing currents, update portal labels
        this.updatePortalLabels();
    }

    public analyzeNetwork(): void {
        // Reset all current values
        this.allConnectors.forEach(connector => {
            if (!connector.currentValues) {
                connector.currentValues = {};
            }
            connector.currentValues["Current"] = "0 A";
            connector.currentValues["R_Current"] = "0 A";
            connector.currentValues["Y_Current"] = "0 A";
            connector.currentValues["B_Current"] = "0 A";
            connector.currentValues["Phase"] = "";
        });

        // Find all sources (plus standalone DG Set / substation roots when acting as roots)
        const sources = this.allItems.filter(item => item.name === "Source");
        const dgRoots = this.allItems.filter(item =>
            item.name === "DG Set" &&
            !this.allConnectors.some(c => c.targetItem?.uniqueID === item.uniqueID && !isEarthingConnector(c))
        );
        if (sources.length === 0) {
            const subRoots = this.allItems.filter(item =>
                (item.name === "VCB Panel" || item.name === "Transformer") &&
                !this.allConnectors.some(c => c.targetItem?.uniqueID === item.uniqueID && !isEarthingConnector(c))
            );
            sources.push(...subRoots);
        }
        sources.push(...dgRoots);

        // Process each source
        sources.forEach(source => {
            let voltageStr = "230 V";
            let phaseType = "1-phase";

            if (source.properties && source.properties.length > 0) {
                const props = source.properties[0];
                if (props["Voltage"]) voltageStr = props["Voltage"];
                if (props["Type"]) phaseType = props["Type"];
            }

            let voltage = 230;
            if (source.name === "VCB Panel") voltage = 11000;
            else if (source.name === "DG Set" || source.name === "Transformer") {
                voltage = 415;
                phaseType = "3-phase";
            } else if (voltageStr.includes("11000") || voltageStr.toLowerCase().includes("11 kv")) {
                voltage = 11000;
            } else if (voltageStr.includes("415") || phaseType.includes("3-phase")) {
                voltage = 415;
            } else if (voltageStr.includes("440")) {
                voltage = 440;
            }

            const sourceConnectors = this.allConnectors.filter(c =>
                c.sourceItem?.uniqueID === source.uniqueID && !isEarthingConnector(c)
            );

            sourceConnectors.forEach(connector => {
                this.traceAndCalculateCurrent(connector, voltage, phaseType, "", new Set<string>(), new Set<string>());
            });
        });

        // Orphan phase propagation: networks not (yet) fed by a Source — e.g. an
        // HTPN / Busbar / LT-panel subtree wired before the Source is connected —
        // should still carry their device-derived phase downstream so connectors
        // color correctly. This only fills connectors whose Phase is still unknown
        // and never overwrites phases established by the Source-rooted trace above.
        this.propagateOrphanPhases();
    }

    private propagateOrphanPhases(): void {
        let changed = true;
        let passes = 0;
        const maxPasses = this.allConnectors.length + 5;
        while (changed && passes < maxPasses) {
            changed = false;
            passes++;
            for (const connector of this.allConnectors) {
                const cur = connector.currentValues?.["Phase"];
                if (cur === "R" || cur === "Y" || cur === "B" || cur === "ALL") continue;
                const resolved = resolveUpstreamPhase(connector, this.allConnectors, this.allItems);
                if (resolved === "R" || resolved === "Y" || resolved === "B" || resolved === "ALL") {
                    if (!connector.currentValues) connector.currentValues = {};
                    connector.currentValues["Phase"] = resolved;
                    changed = true;
                }
            }
        }
    }

    private traceAndCalculateCurrent(
        connector: Connector,
        voltage: number,
        phaseType: string,
        inheritedPhase: string = "",
        visited: Set<string>,
        visitedNets: Set<string>
    ): void {
        if (isEarthingConnector(connector)) return;
        if (!connector?.targetItem?.uniqueID || !connector?.sourceItem?.uniqueID) return;
        const edgeKey = this.getConnectorKey(connector);
        if (visited.has(edgeKey)) return;
        visited.add(edgeKey);

        // Use IDs to look up fresh items from allItems, as connector.targetItem might be stale
        const targetItemId = connector.targetItem.uniqueID;
        const sourceItemId = connector.sourceItem.uniqueID;

        const targetItem = this.allItems.find(i => i.uniqueID === targetItemId);
        const sourceItem = this.allItems.find(i => i.uniqueID === sourceItemId);

        if (!targetItem) return;

        let currentVoltage = voltage;
        let phase = inheritedPhase;

        // Determine phase based on source connection if not inherited
        if (!phase) {
            if (sourceItem?.name === "SPN DB") {
                currentVoltage = 230;
                // Try to find phase feeding this SPN DB
                const incoming = this.allConnectors.find(c => c.targetItem?.uniqueID === sourceItem.uniqueID);
                phase = incoming?.currentValues?.["Phase"] || "R";
            } else if (sourceItem?.name?.includes("HTPN")) {
                currentVoltage = 230;
                phase = parseHtpnPointPhase(connector.sourcePointKey) || "R";
            } else if (sourceItem?.name === "Main Switch" || sourceItem?.name === "Change Over Switch") {
                if (sourceItem.name === "Change Over Switch") {
                    // Change Over Switch Handler Logic
                    currentVoltage = 415;
                    phase = "ALL";
                    if (sourceItem.properties?.[0]?.["Voltage"]?.includes("DP") || sourceItem.properties?.[0]?.["Voltage"]?.includes("230V")) {
                        currentVoltage = 230;
                        // Try to find phase feeding this switch
                        const incoming = this.allConnectors.find(c => c.targetItem?.uniqueID === sourceItem.uniqueID);
                        phase = incoming?.currentValues?.["Phase"] || "R";
                    }
                } else {
                    // Main Switch
                    currentVoltage = 415;
                    phase = "ALL";
                    if (sourceItem.properties?.[0]?.["Voltage"]?.includes("DP")) {
                        currentVoltage = 230;
                        const incoming = this.allConnectors.find(c => c.targetItem?.uniqueID === sourceItem.uniqueID);
                        phase = incoming?.currentValues?.["Phase"] || "R";
                    }
                }
            } else if (sourceItem?.name?.includes("VTPN") || sourceItem?.name === "LT Cubical Panel" || sourceItem?.name === "Transformer" || sourceItem?.name === "VCB Panel" || sourceItem?.name === "DG Set" || sourceItem?.name?.includes("Rising Mains")) {
                phase = "ALL";
            } else if (sourceItem?.name === "Source") {
                if (sourceItem.properties?.[0]?.["Type"]?.includes("3-phase")) {
                    phase = "ALL";
                } else {
                    phase = "R";
                }
            } else if (sourceItem) {
                // Inherit from incoming
                const incoming = this.allConnectors.find(c => c.targetItem?.uniqueID === sourceItem.uniqueID);
                phase = incoming?.currentValues?.["Phase"] || "R";
            }
        }

        if (!connector.currentValues) connector.currentValues = {};
        connector.currentValues["Phase"] = phase;

        // Handle APFC capacitor bank branch current from kVAR
        if (targetItem.name === "APFC Panel" && targetItem.properties?.[0]) {
            const capStr = targetItem.properties[0]["Capacity"] || "50 kVAR";
            const capNum = parseFloat((capStr.match(/[\d]+(?:\.[\d]+)?/) || [])[0] || "0");
            if (capNum > 0) {
                const lineV = currentVoltage >= 380 ? currentVoltage : 415;
                const capCurrent = (capNum * 1000) / (1.7320508 * lineV);
                connector.currentValues["Current"] = `${capCurrent.toFixed(2)} A`;
                connector.currentValues["R_Current"] = `${capCurrent.toFixed(2)} A`;
                connector.currentValues["Y_Current"] = `${capCurrent.toFixed(2)} A`;
                connector.currentValues["B_Current"] = `${capCurrent.toFixed(2)} A`;
            }
            return;
        }

        // Check if target is a load
        const parsedPower = this.isLoadEquipment(targetItem) ? this.parseLoadWatts(targetItem) : null;
        if (parsedPower !== null && parsedPower > 0) {
            const diversificationFactor = ApplicationSettings.getDiversificationFactor(targetItem.name);
            const powerFactor = ApplicationSettings.getPowerFactor(targetItem.name);
            const isThreePhaseBalanced = phase === "ALL" && currentVoltage >= 380;
            const current = isThreePhaseBalanced
                ? (parsedPower * diversificationFactor) / (1.7320508 * currentVoltage * powerFactor)
                : (parsedPower * diversificationFactor) / (currentVoltage * powerFactor);

            connector.currentValues["Current"] = `${current.toFixed(2)} A`;

            if (!targetItem.properties) targetItem.properties = [{}];
            if (!targetItem.properties[0]) targetItem.properties[0] = {};
            targetItem.properties[0]["Phase"] = phase;

            if (phase === "R") {
                connector.currentValues["R_Current"] = `${current.toFixed(2)} A`;
                connector.currentValues["Y_Current"] = "0 A";
                connector.currentValues["B_Current"] = "0 A";
            } else if (phase === "Y") {
                connector.currentValues["R_Current"] = "0 A";
                connector.currentValues["Y_Current"] = `${current.toFixed(2)} A`;
                connector.currentValues["B_Current"] = "0 A";
            } else if (phase === "B") {
                connector.currentValues["R_Current"] = "0 A";
                connector.currentValues["Y_Current"] = "0 A";
                connector.currentValues["B_Current"] = `${current.toFixed(2)} A`;
            } else if (phase === "ALL") {
                const phaseCurrent = isThreePhaseBalanced ? current : current / 3;
                connector.currentValues["R_Current"] = `${phaseCurrent.toFixed(2)} A`;
                connector.currentValues["Y_Current"] = `${phaseCurrent.toFixed(2)} A`;
                connector.currentValues["B_Current"] = `${phaseCurrent.toFixed(2)} A`;
            }
        } else {
            // Special handling: Portal bridging across sheets
            if (targetItem.name === 'Portal') {
                const metaP = (targetItem.properties?.[0] || {}) as Record<string, string>;
                const netId = (metaP["NetId"] || metaP["netId"] || '').trim();
                if (!netId) return;

                // Prevent cycling through same net repeatedly
                if (visitedNets.has(netId)) return;
                visitedNets.add(netId);

                // Find counterpart portal (pair-only)
                const portals = this.allItems.filter(it => it.name === 'Portal') as CanvasItem[];
                const sameNet = portals.filter(p => {
                    const mp = (p.properties?.[0] || {}) as Record<string, string>;
                    const nid = (mp['NetId'] || mp['netId'] || '').trim();
                    return nid === netId;
                });

                // Allow bridging if exactly 2 portals exist with this ID
                if (sameNet.length !== 2) return;

                const counterpart = sameNet.find(p => p.uniqueID !== targetItem.uniqueID);
                if (!counterpart) return;

                // Trace from counterpart's outgoing connectors
                // We ignore 'Direction' property and rely on connectivity.
                const outFromCounterpart = this.allConnectors.filter(c => c.sourceItem?.uniqueID === counterpart.uniqueID && !isEarthingConnector(c));

                if (outFromCounterpart.length > 0) {
                    let totalCurrent = 0;
                    let rPhaseCurrent = 0;
                    let yPhaseCurrent = 0;
                    let bPhaseCurrent = 0;

                    outFromCounterpart.forEach(outC => {
                        this.traceAndCalculateCurrent(outC, voltage, phaseType, phase, visited, visitedNets);
                        totalCurrent += this.parseCurrent(outC.currentValues?.["Current"]);
                        rPhaseCurrent += this.parseCurrent(outC.currentValues?.["R_Current"]);
                        yPhaseCurrent += this.parseCurrent(outC.currentValues?.["Y_Current"]);
                        bPhaseCurrent += this.parseCurrent(outC.currentValues?.["B_Current"]);
                    });

                    const isThreePhaseLink = phase === "ALL" || currentVoltage >= 380;
                    const phaseMax = Math.max(rPhaseCurrent, yPhaseCurrent, bPhaseCurrent);
                    const effectiveCurrent = isThreePhaseLink && phaseMax > 0 ? phaseMax : totalCurrent;

                    connector.currentValues["Current"] = `${effectiveCurrent.toFixed(2)} A`;
                    connector.currentValues["R_Current"] = `${rPhaseCurrent.toFixed(2)} A`;
                    connector.currentValues["Y_Current"] = `${yPhaseCurrent.toFixed(2)} A`;
                    connector.currentValues["B_Current"] = `${bPhaseCurrent.toFixed(2)} A`;
                }
                return;
            }

            // Trace outgoing connectors (ignore protective/system earthing links)
            const outgoingConnectors = this.allConnectors.filter(c =>
                c.sourceItem?.uniqueID === targetItem.uniqueID && !isEarthingConnector(c)
            );

            if (outgoingConnectors.length > 0) {
                let totalCurrent = 0;
                let rPhaseCurrent = 0;
                let yPhaseCurrent = 0;
                let bPhaseCurrent = 0;

                if (targetItem.name?.includes("VTPN")) {
                    outgoingConnectors.forEach(outConnector => {
                        this.traceAndCalculateCurrent(outConnector, 415, phaseType, phase, visited, visitedNets);
                        totalCurrent += this.parseCurrent(outConnector.currentValues?.["Current"]);
                        rPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["R_Current"]);
                        yPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["Y_Current"]);
                        bPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["B_Current"]);
                    });
                } else if (targetItem.name === "LT Cubical Panel") {
                    // Section-Aware Tracing for LT Cubical Panel
                    const targetPointKey = connector.targetPointKey || "";
                    let targetSectionId = "1";

                    if (targetPointKey.startsWith("in")) {
                        targetSectionId = targetPointKey.substring(2);
                    }

                    const panelProps = (targetItem.properties?.[0] || {}) as Record<string, string>;
                    const rawCount = parseInt(panelProps["Incomer Count"] || "1", 10);
                    const incomerCount = isNaN(rawCount) ? 1 : Math.max(rawCount, 1);

                    const sectionNum = parseInt(targetSectionId, 10);
                    const allowedSections = new Set<string>();
                    if (Number.isFinite(sectionNum) && sectionNum >= 1) {
                        allowedSections.add(sectionNum.toString());
                        const isChangeOverType = (t?: string) => {
                            if (!t) return false;
                            return t === "Change Over Switch Open" || t === "Change Over Switch" || t.includes("Change Over Switch");
                        };

                        if (sectionNum > 1 && isChangeOverType(panelProps[`BusCoupler${sectionNum - 1}_Type`])) {
                            allowedSections.add((sectionNum - 1).toString());
                        }
                        if (sectionNum < incomerCount && isChangeOverType(panelProps[`BusCoupler${sectionNum}_Type`])) {
                            allowedSections.add((sectionNum + 1).toString());
                        }
                    } else {
                        allowedSections.add(targetSectionId);
                    }

                    const outgoings = targetItem.outgoing || [];

                    outgoingConnectors.forEach(outConnector => {
                        // Check if this outgoing connector belongs to the same section
                        const sourcePointKey = outConnector.sourcePointKey || ""; // e.g. "out1"
                        let outgoingIndex = -1;

                        if (sourcePointKey.startsWith("out")) {
                            const indexPart = sourcePointKey.substring(3).split('_')[0]; // Handle out1 or out1_R
                            outgoingIndex = parseInt(indexPart) - 1; // 0-based index
                        }

                        if (outgoingIndex >= 0 && outgoingIndex < outgoings.length) {
                            const outItem = outgoings[outgoingIndex];
                            const section = outItem["Section"];

                            // Only trace if sections match
                            if (allowedSections.has(section)) {
                                // Determine Phase/Voltage based on Pole/Phase config
                                let linkVoltage = 415;
                                let linkPhase = "ALL"; // Default 3-phase

                                const pole = outItem["Pole"];
                                const selectedPhase = outItem["Phase"]; // R, Y, or B

                                // Check for Single Phase types logic
                                if (pole && (pole.startsWith("DP") || pole.startsWith("SP") || pole.startsWith("1P"))) {
                                    linkVoltage = 230;
                                    // If a specific phase is selected, use it. Otherwise default to R or inherited?
                                    // For panel outgoings, they must tap from a phase. Defaulting to R if missing.
                                    linkPhase = selectedPhase || "R";
                                }

                                this.traceAndCalculateCurrent(outConnector, linkVoltage, phaseType, linkPhase, visited, visitedNets);
                                totalCurrent += this.parseCurrent(outConnector.currentValues?.["Current"]);
                                if (linkPhase === "R" || linkPhase === "ALL") rPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["R_Current"]);
                                if (linkPhase === "Y" || linkPhase === "ALL") yPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["Y_Current"]);
                                if (linkPhase === "B" || linkPhase === "ALL") bPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["B_Current"]);
                            }
                        }
                    });
                } else if (targetItem.name === "SPN DB") {
                    const spnPhase = phase;
                    outgoingConnectors.forEach(outConnector => {
                        this.traceAndCalculateCurrent(outConnector, 230, phaseType, spnPhase, visited, visitedNets);
                        totalCurrent += this.parseCurrent(outConnector.currentValues?.["Current"]);

                        if (spnPhase === "R") rPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["R_Current"]);
                        else if (spnPhase === "Y") yPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["Y_Current"]);
                        else if (spnPhase === "B") bPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["B_Current"]);
                    });
                } else if (targetItem.name === "Busbar Chamber") {
                    const busbarProps = (targetItem.properties?.[0] || {}) as Record<string, string>;
                    const bars = (busbarProps["Bars"] || "4").toString();
                    const outgoings = targetItem.outgoing || [];

                    outgoingConnectors.forEach(outConnector => {
                        const sourcePointKey = outConnector.sourcePointKey || "";
                        let outgoingIndex = -1;
                        if (sourcePointKey.startsWith("out")) {
                            const indexPart = sourcePointKey.substring(3).split('_')[0];
                            outgoingIndex = parseInt(indexPart, 10) - 1;
                        }

                        let linkVoltage = 415;
                        let linkPhase = "ALL";

                        if (bars === "2") {
                            // 2-bar busbar: single-phase system. All outgoing taps inherit incomer phase.
                            linkVoltage = 230;
                            linkPhase = phase;
                            if (linkPhase !== "R" && linkPhase !== "Y" && linkPhase !== "B") {
                                linkPhase = "R";
                            }
                        } else {
                            // 4-bar busbar: per-outgoing phase configuration (R/Y/B or ALL)
                            let configuredPhase: string | undefined;
                            if (outgoingIndex >= 0 && outgoingIndex < outgoings.length) {
                                configuredPhase = outgoings[outgoingIndex]?.["Phase"];
                            }

                            const defaultPhases = ["R", "Y", "B"];
                            const normalized = (configuredPhase || defaultPhases[Math.max(outgoingIndex, 0) % 3]).toString();

                            if (normalized === "ALL") {
                                linkVoltage = 415;
                                linkPhase = "ALL";
                            } else {
                                linkVoltage = 230;
                                linkPhase = (normalized === "Y" || normalized === "B") ? normalized : "R";
                            }
                        }

                        this.traceAndCalculateCurrent(outConnector, linkVoltage, phaseType, linkPhase, visited, visitedNets);
                        totalCurrent += this.parseCurrent(outConnector.currentValues?.["Current"]);

                        if (linkPhase === "R" || linkPhase === "ALL") rPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["R_Current"]);
                        if (linkPhase === "Y" || linkPhase === "ALL") yPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["Y_Current"]);
                        if (linkPhase === "B" || linkPhase === "ALL") bPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["B_Current"]);
                    });
                } else if (targetItem.name?.includes("HTPN")) {
                    outgoingConnectors.forEach(outConnector => {
                        const outPhase = parseHtpnPointPhase(outConnector.sourcePointKey) || "R";

                        this.traceAndCalculateCurrent(outConnector, 230, phaseType, outPhase, visited, visitedNets);
                        totalCurrent += this.parseCurrent(outConnector.currentValues?.["Current"]);
                        rPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["R_Current"]);
                        yPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["Y_Current"]);
                        bPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["B_Current"]);
                    });
                } else if (targetItem.name === "Main Switch" || targetItem.name === "Change Over Switch") {
                    let switchVoltage = currentVoltage;
                    let switchPhase = phase;

                    if (targetItem.name === "Change Over Switch") {
                        switchVoltage = 415;
                        switchPhase = "ALL";
                        if (targetItem.properties?.[0]?.["Voltage"]?.includes("DP") || targetItem.properties?.[0]?.["Voltage"]?.includes("230V")) {
                            switchVoltage = 230;
                            // Inherit phase from incoming
                            switchPhase = phase;
                        }
                    } else {
                        // Main Switch
                        switchVoltage = 415;
                        switchPhase = "ALL";
                        if (targetItem.properties?.[0]?.["Voltage"]?.includes("DP")) {
                            switchVoltage = 230;
                            switchPhase = phase;
                        }
                    }

                    outgoingConnectors.forEach(outConnector => {
                        this.traceAndCalculateCurrent(outConnector, switchVoltage, phaseType, switchPhase, visited, visitedNets);
                        totalCurrent += this.parseCurrent(outConnector.currentValues?.["Current"]);
                        rPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["R_Current"]);
                        yPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["Y_Current"]);
                        bPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["B_Current"]);
                    });
                } else if (targetItem.name?.includes("Transformer")) {
                    outgoingConnectors.forEach(outConnector => {
                        this.traceAndCalculateCurrent(outConnector, 415, "3-phase", "ALL", visited, visitedNets);
                        totalCurrent += this.parseCurrent(outConnector.currentValues?.["Current"]);
                        rPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["R_Current"]);
                        yPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["Y_Current"]);
                        bPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["B_Current"]);
                    });
                    if (currentVoltage >= 3300) {
                        const ratio = 415 / currentVoltage;
                        totalCurrent *= ratio;
                        rPhaseCurrent *= ratio;
                        yPhaseCurrent *= ratio;
                        bPhaseCurrent *= ratio;
                    }
                } else if (targetItem.name === "UPS") {
                    const cfg = (targetItem.properties?.[0] as Record<string, string>)?.["Phase Configuration"] || "";
                    const threePhOut = cfg.toLowerCase().includes("3-ph out");
                    const threePhIn = cfg.toLowerCase().includes("3-ph in") || threePhOut || (!cfg && currentVoltage >= 380);
                    const outV = threePhOut ? 415 : 230;
                    const outPhase = threePhOut ? "ALL" : (!phase || phase === "ALL" ? "R" : phase);
                    const eta = 0.92;
                    outgoingConnectors.forEach(outConnector => {
                        this.traceAndCalculateCurrent(outConnector, outV, threePhOut ? "3-phase" : "1-phase", outPhase, visited, visitedNets);
                        const bc = this.parseCurrent(outConnector.currentValues?.["Current"]);
                        const rc = this.parseCurrent(outConnector.currentValues?.["R_Current"]);
                        const yc = this.parseCurrent(outConnector.currentValues?.["Y_Current"]);
                        const bbc = this.parseCurrent(outConnector.currentValues?.["B_Current"]);
                        if (threePhIn && !threePhOut) {
                            const inV = currentVoltage > 0 ? currentVoltage : 415;
                            const balancedIn = (outV * bc) / (1.7320508 * inV * eta);
                            totalCurrent += balancedIn;
                            rPhaseCurrent += balancedIn;
                            yPhaseCurrent += balancedIn;
                            bPhaseCurrent += balancedIn;
                        } else {
                            const scale = currentVoltage > 0 && outV !== currentVoltage ? outV / (currentVoltage * eta) : 1 / eta;
                            totalCurrent += bc * scale;
                            rPhaseCurrent += rc * scale;
                            yPhaseCurrent += yc * scale;
                            bPhaseCurrent += bbc * scale;
                        }
                    });
                } else {
                    // Generic component
                    outgoingConnectors.forEach(outConnector => {
                        this.traceAndCalculateCurrent(outConnector, currentVoltage, phaseType, phase, visited, visitedNets);
                        totalCurrent += this.parseCurrent(outConnector.currentValues?.["Current"]);
                        rPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["R_Current"]);
                        yPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["Y_Current"]);
                        bPhaseCurrent += this.parseCurrent(outConnector.currentValues?.["B_Current"]);
                    });
                }

                const isThreePhaseFeeder = phase === "ALL" || currentVoltage >= 380;
                const phaseMax = Math.max(rPhaseCurrent, yPhaseCurrent, bPhaseCurrent);
                const effectiveCurrent = isThreePhaseFeeder && phaseMax > 0 ? phaseMax : totalCurrent;

                connector.currentValues["Current"] = `${effectiveCurrent.toFixed(2)} A`;
                connector.currentValues["R_Current"] = `${rPhaseCurrent.toFixed(2)} A`;
                connector.currentValues["Y_Current"] = `${yPhaseCurrent.toFixed(2)} A`;
                connector.currentValues["B_Current"] = `${bPhaseCurrent.toFixed(2)} A`;
            }
        }
    }

    private isLoadEquipment(item: CanvasItem): boolean {
        const name = item?.name || '';
        if (!name) return false;
        if (name === 'Avg. 5A Switch Board') return true;
        if (name === 'Source' || name === 'Portal' || name === 'UPS' ||
            /db|panel|switch|mcb|mccb|rccb|busbar|rising mains|transformer|dg set|earth|cable tray|lightning/i.test(name)) {
            return false;
        }
        return true;
    }

    private parseLoadWatts(item: CanvasItem): number | null {
        const p = (item.properties?.[0] || {}) as Record<string, string>;
        const keys = ['Power / Sweep', 'Power', 'Wattage / Spec', 'Wattage', 'Capacity / Spec', 'Capacity & Stops', 'Capacity'];
        for (const k of keys) {
            const raw = p[k];
            if (!raw || !raw.trim()) continue;
            const primary = raw.split(',')[0];
            const nums = (primary.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter(n => !isNaN(n) && n > 0);
            const fallbackNums = nums.length ? nums : (raw.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter(n => !isNaN(n) && n > 0);
            if (!fallbackNums.length) continue;

            let val = primary.includes('-') && nums.length >= 2 ? Math.max(...nums) : fallbackNums[0];
            if (/\bkW\b/i.test(raw)) val *= 1000;
            else if (/\bkVA\b/i.test(raw)) val *= 1000 * ApplicationSettings.getPowerFactor(item.name);
            else if (/\bHP\b/i.test(raw)) val *= 746;
            else if (/\b(?:TR|Ton(?:s)?)\b/i.test(raw)) val *= 1500;
            if (val > 0) return val;
        }
        if (item?.name === 'Avg. 5A Switch Board') return 150;
        return null;
    }

    private parseCurrent(currentStr?: string): number {
        if (!currentStr) return 0;
        const val = parseFloat(currentStr.split(' ')[0]);
        return isNaN(val) ? 0 : val;
    }

    private getConnectorKey(c: Connector): string {
        const sId = c.sourceItem?.uniqueID || "null";
        const tId = c.targetItem?.uniqueID || "null";
        const sKey = c.sourcePointKey || "";
        const tKey = c.targetPointKey || "";
        return `${sId}:${sKey}->${tId}:${tKey}`;
    }

    private updatePortalLabels(): void {
        // Map item id to its sheet name
        const itemToSheet = new Map<string, string>();
        this.allSheets.forEach(sh => {
            sh.canvasItems.forEach(it => itemToSheet.set(it.uniqueID, sh.name));
        });

        // Group portals by NetId
        const byNet = new Map<string, CanvasItem[]>();
        this.allItems.forEach(it => {
            if (it.name === 'Portal') {
                const p = (it.properties?.[0] || {}) as Record<string, string>;
                const netId = (p['NetId'] || p['netId'] || '').trim();
                if (netId) {
                    if (!byNet.has(netId)) byNet.set(netId, []);
                    byNet.get(netId)!.push(it);
                }
            }
        });

        const getLocalLink = (portal: CanvasItem): { remoteItem: CanvasItem | null, remotePoint: string | null } => {
            const meta = (portal.properties?.[0] || {}) as Record<string, string>;
            const dir = (meta['Direction'] || meta['direction'] || '').toLowerCase();

            // Primary: match expected orientation
            if (dir === 'in') {
                const inc = this.allConnectors.find(c => c.targetItem.uniqueID === portal.uniqueID);
                if (inc) {
                    const remote = this.allItems.find(i => i.uniqueID === inc.sourceItem.uniqueID) || inc.sourceItem;
                    return { remoteItem: remote, remotePoint: inc.sourcePointKey };
                }
            } else if (dir === 'out') {
                const out = this.allConnectors.find(c => c.sourceItem.uniqueID === portal.uniqueID);
                if (out) {
                    const remote = this.allItems.find(i => i.uniqueID === out.targetItem.uniqueID) || out.targetItem;
                    return { remoteItem: remote, remotePoint: out.targetPointKey };
                }
            }

            // Fallback: handle connections created with inverted CP keys (portal appears on unexpected end)
            const asSource = this.allConnectors.find(c => c.sourceItem.uniqueID === portal.uniqueID);
            if (asSource) {
                const remote = this.allItems.find(i => i.uniqueID === asSource.targetItem.uniqueID) || asSource.targetItem;
                return { remoteItem: remote, remotePoint: asSource.targetPointKey };
            }
            const asTarget = this.allConnectors.find(c => c.targetItem.uniqueID === portal.uniqueID);
            if (asTarget) {
                const remote = this.allItems.find(i => i.uniqueID === asTarget.sourceItem.uniqueID) || asTarget.sourceItem;
                return { remoteItem: remote, remotePoint: asTarget.sourcePointKey };
            }

            return { remoteItem: null, remotePoint: null };
        };

        byNet.forEach((portals, netId) => {
            if (portals.length !== 2) {
                portals.forEach(p => {
                    if (!p.properties[0]) p.properties[0] = {} as any;
                    p.properties[0]['Label'] = netId;
                });
                return;
            }

            const [p1, p2] = portals;
            const l1 = getLocalLink(p1);
            const l2 = getLocalLink(p2);

            // Incomplete until both sides are connected
            if (!l1.remoteItem || !l2.remoteItem) {
                [p1, p2].forEach(p => {
                    if (!p.properties[0]) p.properties[0] = {} as any;
                    p.properties[0]['Label'] = netId;
                });
                return;
            }

            const r1Sheet = itemToSheet.get(l2.remoteItem.uniqueID) || '';
            const r2Sheet = itemToSheet.get(l1.remoteItem.uniqueID) || '';

            if (!p1.properties[0]) p1.properties[0] = {} as any;
            if (!p2.properties[0]) p2.properties[0] = {} as any;

            p1.properties[0]['Label'] = `${r1Sheet} - ${l2.remoteItem.name} - ${l2.remotePoint || ''}`.trim();
            p2.properties[0]['Label'] = `${r2Sheet} - ${l1.remoteItem.name} - ${l1.remotePoint || ''}`.trim();
        });
    }
}
