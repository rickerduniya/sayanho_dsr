import type { CanvasItem, Connector } from '../types';

export type PhaseKind = 'single' | 'three' | 'unknown';

export interface PhaseInfo {
    kind: PhaseKind;
    /** Human-readable label, e.g. "HTPN incomer (4-pole FP, 3-phase)" */
    label: string;
}

const getProps = (item?: CanvasItem | null): Record<string, string> =>
    ((item?.properties?.[0] || {}) as Record<string, string>);

const norm = (v: unknown): string => (v ?? '').toString().trim();

export function isSinglePhasePole(pole?: string): boolean {
    if (!pole) return false;
    const u = pole.trim().toUpperCase();
    return (
        u.startsWith('DP') ||
        u.startsWith('SP') ||
        u.startsWith('1P') ||
        u.startsWith('2P')
    );
}

export function isThreePhasePole(pole?: string): boolean {
    if (!pole) return false;
    const u = pole.trim().toUpperCase();
    // TPN starts with TP, FP is four-pole (3-phase + N)
    return (
        u.startsWith('TP') ||
        u.startsWith('FP') ||
        u.startsWith('3P') ||
        u.startsWith('4P')
    );
}

/** 1-based index parsed from `out{N}...`, or -1 when not parseable. */
export function getOutgoingSlotIndex(pointKey?: string): number {
    if (!pointKey) return -1;
    const m = /^out(\d+)/i.exec(pointKey.trim());
    if (!m) return -1;
    const n = parseInt(m[1], 10);
    return Number.isFinite(n) ? n - 1 : -1;
}

/** Section number parsed from `in{N}` (LT panel), or -1. */
function getIncomerSection(pointKey?: string): number {
    if (!pointKey) return -1;
    const m = /^in(\d+)\s*$/i.exec(pointKey.trim());
    if (!m) return -1;
    const n = parseInt(m[1], 10);
    return Number.isFinite(n) ? n : -1;
}

function isSinglePhaseSwitchVoltage(voltage: string, itemName: string): boolean {
    const v = (voltage || '').toUpperCase();
    if (itemName === 'Main Switch') return v.includes('DP') || v.includes('230V');
    if (itemName === 'Change Over Switch') return v.includes('DP') || v.includes('230V');
    return false;
}

function isThreePhaseSwitchVoltage(voltage: string): boolean {
    const v = (voltage || '').toUpperCase();
    return v.includes('TPN') || v.includes('FP') || v.includes('415V') || v.includes('440V');
}

// ---------------------------------------------------------------------------
// Outgoing side: what kind of supply does this OUT point provide?
// ---------------------------------------------------------------------------

export function getOutgoingPhaseType(item: CanvasItem, pointKey: string): PhaseInfo {
    const name = item.name || '';
    const props = getProps(item);
    const outgoings = item.outgoing || [];

    if (name === 'Source') {
        const t = norm(props['Type']);
        if (/3[\s-]?phase/i.test(t)) return { kind: 'three', label: 'Source (3-phase)' };
        if (/1[\s-]?phase/i.test(t) || /single/i.test(t)) return { kind: 'single', label: 'Source (1-phase)' };
        return { kind: 'unknown', label: 'Source (unconfigured type)' };
    }

    if (name.includes('HTPN')) {
        // Every HTPN way is an SP single-phase tap (R/Y/B encoded in the point key).
        return { kind: 'single', label: `HTPN way ${pointKey} (single-phase)` };
    }

    if (name.includes('VTPN')) {
        // VTPN feeders are TP three-phase.
        return { kind: 'three', label: `VTPN outgoing ${pointKey} (3-phase)` };
    }

    if (name === 'SPN DB') {
        return { kind: 'single', label: `SPN DB outgoing ${pointKey} (single-phase)` };
    }

    if (name === 'Busbar Chamber') {
        const bars = norm(props['Bars'] || '4');
        if (bars === '2') {
            return { kind: 'single', label: `Busbar tap ${pointKey} (2-bar single-phase)` };
        }
        const idx = getOutgoingSlotIndex(pointKey);
        const configured = idx >= 0 && idx < outgoings.length ? norm(outgoings[idx]?.['Phase']) : '';
        const fallback = ['R', 'Y', 'B'][Math.max(idx, 0) % 3];
        const phase = (configured || fallback).toUpperCase();
        if (phase === 'ALL') {
            return { kind: 'three', label: `Busbar tap ${pointKey} (3-phase ALL)` };
        }
        // R/Y/B (or unconfigured default round-robin) are single-phase taps.
        return { kind: 'single', label: `Busbar tap ${pointKey} (single-phase ${phase || fallback})` };
    }

    if (name.includes('Cubical Panel') || name.includes('Cubicle Panel')) {
        const idx = getOutgoingSlotIndex(pointKey);
        const out = idx >= 0 && idx < outgoings.length ? outgoings[idx] : undefined;
        if (!out) {
            return { kind: 'unknown', label: `LT Panel outgoing ${pointKey} (unconfigured)` };
        }
        const pole = norm(out['Pole']);
        const phase = norm(out['Phase']);
        if (isSinglePhasePole(pole)) {
            return { kind: 'single', label: `LT Panel outgoing ${pointKey} (single-phase ${pole}${phase ? `, ${phase}` : ''})` };
        }
        if (isThreePhasePole(pole) || pole !== '') {
            // Any configured non-single pole (TP/FP/TPN/...) is a 3-phase feeder.
            // Unknown non-empty pole strings default to three-phase to stay safe,
            // since panel feeders are three-phase unless explicitly DP/SP/1P.
            if (isThreePhasePole(pole)) {
                return { kind: 'three', label: `LT Panel outgoing ${pointKey} (3-phase ${pole})` };
            }
            return { kind: 'three', label: `LT Panel outgoing ${pointKey} (3-phase ${pole})` };
        }
        return { kind: 'unknown', label: `LT Panel outgoing ${pointKey} (unconfigured pole)` };
    }

    if (name === 'Main Switch' || name === 'Change Over Switch') {
        const voltage = norm(props['Voltage']);
        if (!voltage) return { kind: 'unknown', label: `${name} outgoing (unconfigured voltage)` };
        if (isSinglePhaseSwitchVoltage(voltage, name)) {
            return { kind: 'single', label: `${name} outgoing (single-phase ${voltage})` };
        }
        if (isThreePhaseSwitchVoltage(voltage)) {
            return { kind: 'three', label: `${name} outgoing (3-phase ${voltage})` };
        }
        return { kind: 'unknown', label: `${name} outgoing (unconfigured voltage)` };
    }

    if (name === 'VCB Panel') {
        return { kind: 'three', label: `VCB Panel outgoing ${pointKey} (3-phase HT)` };
    }

    if (name === 'Transformer') {
        return { kind: 'three', label: 'Transformer LT secondary (415V 3-phase Dyn11)' };
    }

    if (name === 'DG Set') {
        return { kind: 'three', label: 'DG Set output (415V 3-phase)' };
    }

    if (name === 'UPS') {
        const cfg = norm(props['Phase Configuration']);
        if (/3-ph\s+out/i.test(cfg)) {
            return { kind: 'three', label: `UPS outgoing (${cfg})` };
        }
        return { kind: 'single', label: cfg ? `UPS outgoing (${cfg})` : 'UPS outgoing (single-phase)' };
    }

    if (name === 'Cable Tray' || name === 'Pole Erection' || name === 'Lightning Conductor' || name === 'Earthing') {
        return { kind: 'unknown', label: `${name} (phase-agnostic / infrastructure)` };
    }

    if (name === 'Rising Mains') {
        const pole = norm(props['Pole']);
        if (isSinglePhasePole(pole)) {
            return { kind: 'single', label: `Rising Mains tap ${pointKey} (single-phase ${pole})` };
        }
        return { kind: 'three', label: `Rising Mains ${pointKey} (3-phase)` };
    }

    if (name === 'MCCB') {
        const pole = norm(props['Pole'] || 'TP');
        if (isSinglePhasePole(pole)) {
            return { kind: 'single', label: `MCCB outgoing (${pole}, single-phase)` };
        }
        return { kind: 'three', label: `MCCB outgoing (${pole}, 3-phase)` };
    }

    if (name === 'RCCB') {
        const pole = norm(props['Pole'] || '2P');
        if (isThreePhasePole(pole)) {
            return { kind: 'three', label: `RCCB outgoing (${pole}, 3-phase)` };
        }
        return { kind: 'single', label: `RCCB outgoing (${pole}, single-phase)` };
    }

    if (name === 'Point Switch Board' || name === 'Avg. 5A Switch Board') {
        return { kind: 'single', label: `${name} outgoing ${pointKey} (single-phase)` };
    }

    if (name === 'Portal') {
        return { kind: 'unknown', label: 'Portal (phase follows linked net)' };
    }

    // Loads and anything else have no meaningful OUT; treat as unknown so we
    // never block on a guess.
    return { kind: 'unknown', label: `${name || 'Item'} outgoing ${pointKey}` };
}

// ---------------------------------------------------------------------------
// Incoming side: what kind of supply does this IN point require?
// ---------------------------------------------------------------------------

export function getIncomingPhaseType(item: CanvasItem, pointKey: string): PhaseInfo {
    const name = item.name || '';
    const props = getProps(item);

    if (name.includes('HTPN')) {
        // HTPN incomer is always FP (4-pole) => needs a 3-phase feed.
        return { kind: 'three', label: 'HTPN incomer (4-pole FP, 3-phase)' };
    }

    if (name.includes('VTPN')) {
        return { kind: 'three', label: 'VTPN incomer (3-phase)' };
    }

    if (name === 'VCB Panel') {
        return { kind: 'three', label: 'VCB Panel incomer (3-phase HT)' };
    }

    if (name === 'Transformer') {
        return { kind: 'three', label: 'Transformer HV incomer (3-phase Dyn11)' };
    }

    if (name === 'Rising Mains') {
        return { kind: 'three', label: 'Rising Mains incomer (415V 3-phase)' };
    }

    if (name === 'APFC Panel') {
        return { kind: 'three', label: 'APFC Panel incomer (415V 3-phase)' };
    }

    if (name === 'Lifts') {
        return { kind: 'three', label: 'Lifts motor incomer (415V 3-phase)' };
    }

    if (name === 'UPS') {
        const cfg = norm(props['Phase Configuration']);
        if (/3-ph\s+in/i.test(cfg)) {
            return { kind: 'three', label: `UPS incomer (${cfg})` };
        }
        return { kind: 'single', label: cfg ? `UPS incomer (${cfg})` : 'UPS incomer (single-phase)' };
    }

    if (name === 'MCCB') {
        const pole = norm(props['Pole'] || 'TP');
        if (isSinglePhasePole(pole)) {
            return { kind: 'single', label: `MCCB incomer (${pole}, single-phase)` };
        }
        return { kind: 'three', label: `MCCB incomer (${pole}, 3-phase)` };
    }

    if (name === 'RCCB') {
        const pole = norm(props['Pole'] || '2P');
        if (isThreePhasePole(pole)) {
            return { kind: 'three', label: `RCCB incomer (${pole}, 3-phase)` };
        }
        return { kind: 'single', label: `RCCB incomer (${pole}, single-phase)` };
    }

    if (name === 'Earthing' || name === 'Lightning Conductor' || name === 'Cable Tray' || name === 'Pole Erection') {
        return { kind: 'unknown', label: `${name} connection (infrastructure / protective)` };
    }

    if (name === 'SPN DB') {
        return { kind: 'single', label: 'SPN DB incomer (DP, single-phase)' };
    }

    if (name === 'Busbar Chamber') {
        const bars = norm(props['Bars'] || '4');
        if (bars === '2') {
            return { kind: 'single', label: 'Busbar incomer (2-bar single-phase)' };
        }
        return { kind: 'three', label: 'Busbar incomer (4-bar 3-phase)' };
    }

    if (name.includes('Cubical Panel') || name.includes('Cubicle Panel')) {
        const sec = getIncomerSection(pointKey);
        if (sec < 1) {
            return { kind: 'unknown', label: `LT Panel incomer ${pointKey} (unknown section)` };
        }
        const type = norm(props[`Incomer${sec}_Type`]);
        const pole = norm(props[`Incomer${sec}_Pole`] || (type === 'Main Switch Open' ? 'TPN' : ''));
        if (isSinglePhasePole(pole)) {
            return { kind: 'single', label: `LT Panel incomer ${sec} (single-phase ${pole})` };
        }
        if (pole !== '') {
            return { kind: 'three', label: `LT Panel incomer ${sec} (3-phase ${pole || type})` };
        }
        if (type !== '') {
            // Configured type without an explicit pole (e.g. MCCB/ACB/SFU) is
            // three-phase in practice.
            return { kind: 'three', label: `LT Panel incomer ${sec} (3-phase ${type})` };
        }
        return { kind: 'unknown', label: `LT Panel incomer ${sec} (unconfigured)` };
    }

    if (name === 'Main Switch' || name === 'Change Over Switch') {
        const voltage = norm(props['Voltage']);
        if (!voltage) return { kind: 'unknown', label: `${name} incomer (unconfigured voltage)` };
        if (isSinglePhaseSwitchVoltage(voltage, name)) {
            return { kind: 'single', label: `${name} incomer (single-phase ${voltage})` };
        }
        if (isThreePhaseSwitchVoltage(voltage)) {
            return { kind: 'three', label: `${name} incomer (3-phase ${voltage})` };
        }
        return { kind: 'unknown', label: `${name} incomer (unconfigured voltage)` };
    }

    if (name === 'Source' || name === 'DG Set') {
        return { kind: 'unknown', label: `${name} has no AC incomer` };
    }

    if (name === 'Portal') {
        return { kind: 'unknown', label: 'Portal (phase follows linked net)' };
    }

    // Loads, switch boards and everything else are single-phase incomers.
    return { kind: 'single', label: `${name} incomer (single-phase)` };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export interface PhaseValidationResult {
    ok: boolean;
    error?: string;
    sourceKind?: PhaseKind;
    targetKind?: PhaseKind;
}

const THREE_SOURCE_HINT =
    'Feed it from a 3-phase outgoing: Source (3-phase), VTPN outgoing, Busbar ALL tap (4-bar), LT Panel 3-phase outgoing (TP/FP/TPN), or Main/Change-Over Switch at 415V.';
const SINGLE_SOURCE_HINT =
    'Feed it from a single-phase outgoing: Source (1-phase), HTPN way, SPN DB outgoing, Busbar R/Y/B tap, LT Panel single-phase outgoing (SP/DP/1P with R/Y/B), or Main/Change-Over Switch at 230V DP.';

export function isEarthingItem(item?: Pick<CanvasItem, 'name'> | null): boolean {
    const n = (item?.name || '').trim();
    return n === 'Earthing' || n === 'Earth Busbar';
}

export function isEarthingPort(item: Pick<CanvasItem, 'name'> | null | undefined, pointKey?: string): boolean {
    const k = (pointKey || '').trim().toLowerCase();
    return k.startsWith('earth') || isEarthingItem(item);
}

export function isNeutralEarthPort(pointKey?: string): boolean {
    return (pointKey || '').trim().toLowerCase() === 'earth_neutral';
}

export function isEarthingConnector(connector?: Connector | null): boolean {
    if (!connector) return false;
    return (
        connector.materialType === 'Earthing' ||
        isEarthingPort(connector.sourceItem, connector.sourcePointKey) ||
        isEarthingPort(connector.targetItem, connector.targetPointKey)
    );
}

/**
 * Earthing pits and busbar rails collect multiple incoming earth conductors
 * per IS 3043 / CPWD practice.
 */
export function allowsMultipleEarthConnections(item: Pick<CanvasItem, 'name'>, pointKey?: string): boolean {
    const name = (item?.name || '').trim();
    const k = (pointKey || '').trim().toLowerCase();
    if (name === 'Earthing') return true;
    if (name === 'Earth Busbar' && (k === 'earth_out1' || k === 'earth_out2' || k === 'earth_left' || k === 'earth_right')) {
        return true;
    }
    return false;
}

/**
 * Orders an earthing click pair so the logical direction runs
 * Equipment -> Earth Busbar -> Earthing Pit (and LPS -> Earthing).
 */
export function normalizeEarthingDirection(
    a: { item: CanvasItem; pointKey: string },
    b: { item: CanvasItem; pointKey: string }
): { source: { item: CanvasItem; pointKey: string }; target: { item: CanvasItem; pointKey: string } } {
    const rank = (item: CanvasItem): number => {
        if (item.name === 'Earthing') return 2;
        if (item.name === 'Earth Busbar') return 1;
        return 0;
    };
    const rA = rank(a.item);
    const rB = rank(b.item);
    if (rA > rB) return { source: b, target: a };
    if (rB > rA) return { source: a, target: b };

    const kA = a.pointKey.toLowerCase();
    const kB = b.pointKey.toLowerCase();
    if (kA === 'earth_left' && kB === 'earth_right') return { source: b, target: a };
    return { source: a, target: b };
}

export function validateConnectionPhase(
    sourceItem: CanvasItem,
    sourcePointKey: string,
    targetItem: CanvasItem,
    targetPointKey: string
): PhaseValidationResult {
    const srcIsEarthPort = isEarthingPort(sourceItem, sourcePointKey);
    const dstIsEarthPort = isEarthingPort(targetItem, targetPointKey);
    const isLpsToEarth =
        (sourceItem?.name === 'Lightning Conductor' && isEarthingItem(targetItem)) ||
        (isEarthingItem(sourceItem) && targetItem?.name === 'Lightning Conductor');

    if (srcIsEarthPort || dstIsEarthPort) {
        if ((srcIsEarthPort && dstIsEarthPort) || isLpsToEarth) {
            return { ok: true, sourceKind: 'unknown', targetKind: 'unknown' };
        }
        return {
            ok: false,
            sourceKind: 'unknown',
            targetKind: 'unknown',
            error: `Earthing connection mismatch: "${sourceItem.name}" (${sourcePointKey}) cannot connect to "${targetItem.name}" (${targetPointKey}). Connect earthing terminals only to Earthing, Earth Busbar, or loop body-earth lugs.`
        };
    }

    const srcName = (sourceItem?.name || '').trim();
    const dstName = (targetItem?.name || '').trim();
    if (srcName === 'Point Switch Board' && dstName === 'Point Switch Board') {
        return {
            ok: false,
            sourceKind: 'single',
            targetKind: 'single',
            error: 'Point Switch Board cannot feed another Point Switch Board. Feed each Point Switch Board from an SPN DB (or HTPN) outgoing way.'
        };
    }
    if (
        (srcName === 'SPN DB' && dstName === 'SPN DB') ||
        (srcName.includes('HTPN') && dstName.includes('HTPN')) ||
        (srcName.includes('VTPN') && dstName.includes('VTPN'))
    ) {
        const boardKind = srcName.includes('HTPN') ? 'HTPN' : srcName.includes('VTPN') ? 'VTPN' : 'SPN DB';
        return {
            ok: false,
            sourceKind: boardKind === 'SPN DB' ? 'single' : 'three',
            targetKind: boardKind === 'SPN DB' ? 'single' : 'three',
            error: `${boardKind} cannot feed another ${boardKind}. Feed downstream boards from an upstream tier (VTPN -> HTPN -> SPN DB).`
        };
    }

    const src = getOutgoingPhaseType(sourceItem, sourcePointKey);
    const dst = getIncomingPhaseType(targetItem, targetPointKey);

    // Unknown on either side means "not enough configuration to judge" —
    // allow the connection so half-configured panels don't deadlock the user.
    if (src.kind === 'unknown' || dst.kind === 'unknown') {
        return { ok: true, sourceKind: src.kind, targetKind: dst.kind };
    }

    if (src.kind === dst.kind) {
        return { ok: true, sourceKind: src.kind, targetKind: dst.kind };
    }

    if (src.kind === 'single' && dst.kind === 'three') {
        return {
            ok: false,
            sourceKind: src.kind,
            targetKind: dst.kind,
            error:
                `Incompatible connection: single-phase outgoing (${src.label}) cannot feed a 3-phase incomer (${dst.label}). ` +
                THREE_SOURCE_HINT
        };
    }

    // src three-phase feeding a single-phase incomer: also a mismatch (wrong
    // cable/core and wrong voltage). The single-phase load must be fed from a
    // single-phase tap of the 3-phase board, not from its 3-phase feeder.
    return {
        ok: false,
        sourceKind: src.kind,
        targetKind: dst.kind,
        error:
            `Incompatible connection: 3-phase outgoing (${src.label}) cannot feed a single-phase incomer (${dst.label}). ` +
            SINGLE_SOURCE_HINT
    };
}

export interface IncompatibleConnectorInfo {
    connector: Connector;
    error: string;
}

/**
 * Check every connector touching `updatedItem` (with its NEW configuration)
 * against the counterpart items' current configuration.
 * Used to block a property save that would invalidate existing wiring.
 */
export function findIncompatibleConnectorsForItem(
    updatedItem: CanvasItem,
    allConnectors: Connector[],
    allItems: CanvasItem[]
): IncompatibleConnectorInfo[] {
    const byId = new Map<string, CanvasItem>();
    for (const it of allItems) byId.set(it.uniqueID, it);
    // The updated item replaces its old snapshot for validation purposes.
    byId.set(updatedItem.uniqueID, updatedItem);

    const issues: IncompatibleConnectorInfo[] = [];
    for (const c of allConnectors) {
        const sid = c.sourceItem?.uniqueID;
        const tid = c.targetItem?.uniqueID;
        const touchesSource = sid === updatedItem.uniqueID;
        const touchesTarget = tid === updatedItem.uniqueID;
        if (!touchesSource && !touchesTarget) continue;

        const srcItem = byId.get(sid || '') || c.sourceItem;
        const dstItem = byId.get(tid || '') || c.targetItem;
        if (!srcItem || !dstItem) continue;

        const result = validateConnectionPhase(srcItem, c.sourcePointKey, dstItem, c.targetPointKey);
        if (!result.ok && result.error) {
            issues.push({ connector: c, error: result.error });
        }
    }
    return issues;
}

/**
 * Scan a whole sheet for phase-incompatible connectors (e.g. legacy projects
 * created before this restriction existed).
 */
export function findAllIncompatibleConnectors(
    allConnectors: Connector[],
    allItems: CanvasItem[]
): IncompatibleConnectorInfo[] {
    const byId = new Map<string, CanvasItem>();
    for (const it of allItems) byId.set(it.uniqueID, it);
    const issues: IncompatibleConnectorInfo[] = [];
    for (const c of allConnectors) {
        const srcItem = byId.get(c.sourceItem?.uniqueID || '') || c.sourceItem;
        const dstItem = byId.get(c.targetItem?.uniqueID || '') || c.targetItem;
        if (!srcItem || !dstItem) continue;
        const result = validateConnectionPhase(srcItem, c.sourcePointKey, dstItem, c.targetPointKey);
        if (!result.ok && result.error) {
            issues.push({ connector: c, error: result.error });
        }
    }
    return issues;
}
