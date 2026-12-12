import type { CanvasItem, CanvasSheet, Connector, MaterialType } from '../types';
import { api } from '../services/api';
import { fetchProperties } from './api';
import { DefaultRulesEngine } from './DefaultRulesEngine';
import { sortOptionStringsAsc } from './sortUtils';
import {
    allowsMultipleEarthConnections,
    isEarthingPort,
    isNeutralEarthPort,
    normalizeEarthingDirection,
    validateConnectionPhase
} from './PhaseCompatibility';

const getPortalMeta = (it: CanvasItem) => (it.properties?.[0] || {}) as Record<string, string>;

const isPortal = (it: CanvasItem) => it.name === 'Portal';

const getPortalDir = (it: CanvasItem) => (getPortalMeta(it)['Direction'] || getPortalMeta(it)['direction'] || '').toLowerCase();

const getPortalNetId = (it: CanvasItem) => (getPortalMeta(it)['NetId'] || getPortalMeta(it)['netId'] || '').trim();

const countConnectorsForItem = (sheet: CanvasSheet, itemId: string) =>
    sheet.storedConnectors.filter(c => c.sourceItem.uniqueID === itemId || c.targetItem.uniqueID === itemId).length;

export async function createConnectorWithDefaults(args: {
    activeSheet: CanvasSheet;
    allSheets: CanvasSheet[];
    sourceItem: CanvasItem;
    sourcePointKey: string;
    targetItem: CanvasItem;
    targetPointKey: string;
    materialType: MaterialType;
}): Promise<{ connector?: Connector; warnings?: string[]; error?: string }> {
    const warnings: string[] = [];
    const { activeSheet, allSheets } = args;
    let { sourceItem, targetItem } = args;
    let sourcePointKey = args.sourcePointKey;
    let targetPointKey = args.targetPointKey;

    if (sourceItem.uniqueID === targetItem.uniqueID) {
        return { error: 'Cannot connect an item to itself.' };
    }

    const classify = (item: CanvasItem, pointKey: string): 'in' | 'out' | 'other' => {
        const k = (pointKey || '').toLowerCase();
        if (k === 'in' || k.startsWith('in')) return 'in';
        if (k === 'out' || k.startsWith('out') || k === 'earth') return 'out';
        if (isPortal(item) && k === 'port') {
            const dir = getPortalDir(item);
            if (dir === 'in') return 'in';
            if (dir === 'out') return 'out';
        }
        return 'other';
    };

    const sType = classify(sourceItem, sourcePointKey);
    const tType = classify(targetItem, targetPointKey);

    const isEarthConn =
        args.materialType === 'Earthing' ||
        isEarthingPort(sourceItem, sourcePointKey) ||
        isEarthingPort(targetItem, targetPointKey);

    if (isEarthConn) {
        const normalized = normalizeEarthingDirection(
            { item: sourceItem, pointKey: sourcePointKey },
            { item: targetItem, pointKey: targetPointKey }
        );
        sourceItem = normalized.source.item;
        sourcePointKey = normalized.source.pointKey;
        targetItem = normalized.target.item;
        targetPointKey = normalized.target.pointKey;
    } else if (sType === 'in' && tType === 'out') {
        const tmpItem = sourceItem;
        sourceItem = targetItem;
        targetItem = tmpItem;

        const tmpKey = sourcePointKey;
        sourcePointKey = targetPointKey;
        targetPointKey = tmpKey;
    } else if (!(sType === 'out' && tType === 'in')) {
        return { error: 'Invalid connection. Source must be an OUT point and target must be an IN point.' };
    }

    if (!sourceItem.connectionPoints?.[sourcePointKey]) {
        return { error: `Invalid sourcePointKey: ${sourcePointKey}` };
    }
    if (!targetItem.connectionPoints?.[targetPointKey]) {
        return { error: `Invalid targetPointKey: ${targetPointKey}` };
    }

    const pointAlreadyUsed = (itemId: string, pointKey: string) => {
        const item = itemId === sourceItem.uniqueID ? sourceItem : (itemId === targetItem.uniqueID ? targetItem : undefined);
        if (item && allowsMultipleEarthConnections(item, pointKey)) {
            return false;
        }
        return activeSheet.storedConnectors.some(c => {
            const sid = c.sourceItem?.uniqueID;
            const tid = c.targetItem?.uniqueID;
            return (sid === itemId && c.sourcePointKey === pointKey) || (tid === itemId && c.targetPointKey === pointKey);
        });
    };

    if (pointAlreadyUsed(sourceItem.uniqueID, sourcePointKey)) {
        return { error: `Connection point already used: ${sourceItem.name} ${sourceItem.uniqueID.substring(0, 8)}:${sourcePointKey}` };
    }
    if (pointAlreadyUsed(targetItem.uniqueID, targetPointKey)) {
        return { error: `Connection point already used: ${targetItem.name} ${targetItem.uniqueID.substring(0, 8)}:${targetPointKey}` };
    }

    if (isPortal(sourceItem) && isPortal(targetItem)) {
        return { error: 'Connecting a portal to another portal is not allowed.' };
    }

    // Phase compatibility: a single-phase outgoing must not feed a 3-phase
    // incomer (e.g. HTPN FP incomer needs a 3-phase feed), and a 3-phase
    // outgoing must not feed a single-phase incomer. Per-point configuration
    // (Busbar Phase, LT Panel Pole) is honoured so the same physical point
    // can be single- or three-phase depending on user configuration.
    const phaseCheck = validateConnectionPhase(sourceItem, sourcePointKey, targetItem, targetPointKey);
    if (!phaseCheck.ok && phaseCheck.error) {
        return { error: phaseCheck.error };
    }

    if (isPortal(sourceItem)) {
        const cnt = countConnectorsForItem(activeSheet, sourceItem.uniqueID);
        if (cnt >= 1) return { error: 'This portal already has a connection.' };
    }
    if (isPortal(targetItem)) {
        const cnt = countConnectorsForItem(activeSheet, targetItem.uniqueID);
        if (cnt >= 1) return { error: 'This portal already has a connection.' };
    }

    let properties: Record<string, string> = {};
    let alternativeCompany1 = '';
    let alternativeCompany2 = '';
    let laying: Record<string, string> = {};
    let materialOverride: MaterialType | null = null;
    let forceVirtual = false;
    let forceLengthZero = false;

    const maybeMirrorFromCounterpart = () => {
        const portalSide = isPortal(sourceItem) ? sourceItem : (isPortal(targetItem) ? targetItem : null);
        if (!portalSide) return;
        const dir = getPortalDir(portalSide);
        if (dir !== 'in') return;

        forceVirtual = true;
        forceLengthZero = true;
        const netId = getPortalNetId(portalSide);
        if (!netId) return;

        const portals: CanvasItem[] = [];
        allSheets.forEach(sh => sh.canvasItems.forEach(ci => { if (ci.name === 'Portal') portals.push(ci); }));
        const pair = portals.filter(p => getPortalNetId(p) === netId);
        if (pair.length !== 2) return;
        const counterpart = pair.find(p => p.uniqueID !== portalSide.uniqueID);
        if (!counterpart) return;

        const counterpartSheet = allSheets.find(sh => sh.canvasItems.some(ci => ci.uniqueID === counterpart.uniqueID));
        const attached = counterpartSheet?.storedConnectors.find(c =>
            c.sourceItem.uniqueID === counterpart.uniqueID || c.targetItem.uniqueID === counterpart.uniqueID
        );
        if (!attached) return;

        properties = { ...(attached.properties || {}) };
        materialOverride = attached.materialType;
        alternativeCompany1 = attached.alternativeCompany1 || '';
        alternativeCompany2 = attached.alternativeCompany2 || '';
        laying = { ...(attached.laying || {}) };
        properties['IsVirtual'] = 'True';
    };

    maybeMirrorFromCounterpart();

    const effectiveMaterial: MaterialType = isEarthConn ? 'Earthing' : args.materialType;
    let apiData: Awaited<ReturnType<typeof api.getMaterialProperties>> | null = null;
    if (!forceVirtual) {
        try {
            apiData = await api.getMaterialProperties(effectiveMaterial);
            if (effectiveMaterial === 'Earthing') {
                const allEarthRows = apiData.properties || [];
                const conductorRows = allEarthRows.filter(row =>
                    (row['Unit'] || '').trim().toLowerCase() === 'meter' &&
                    !(row['Type'] || '').toLowerCase().includes('busbar')
                );
                const pool = conductorRows.length > 0 ? conductorRows : allEarthRows;
                const isNeutral = isNeutralEarthPort(sourcePointKey) || isNeutralEarthPort(targetPointKey);
                const heavyNames = new Set([
                    'VCB Panel', 'Transformer', 'DG Set', 'LT Cubical Panel',
                    'Busbar Chamber', 'Earth Busbar', 'Lightning Conductor'
                ]);
                const isHeavy = heavyNames.has(sourceItem.name) || heavyNames.has(targetItem.name);

                let picked: Record<string, string> | undefined;
                if (isNeutral) {
                    picked = pool.find(r => (r['Type'] || '').includes('Surface / Recess Earth Strip (Copper)'))
                        || pool.find(r => (r['Type'] || '').toLowerCase().includes('copper strip'));
                } else if (isHeavy) {
                    picked = pool.find(r => (r['Type'] || '').includes('Surface / Recess Earth Strip (GI)'))
                        || pool.find(r => (r['Size / Spec'] || '').toLowerCase().includes('25x5 mm gi strip'));
                } else {
                    picked = pool.find(r => (r['Type'] || '').includes('Surface / Recess Loop Earthing (GI Wire)'))
                        || pool.find(r => (r['Size / Spec'] || '').toLowerCase().includes('6 swg gi wire'));
                }
                picked ??= pool[0];
                if (picked) {
                    properties = {
                        ...picked,
                        'Earthing Role': isNeutral ? 'System Earthing (Neutral)' : 'Body Earthing (Protective)'
                    };
                }
                alternativeCompany1 = apiData.alternativeCompany1 || '';
                alternativeCompany2 = apiData.alternativeCompany2 || '';
            } else if (apiData.properties && apiData.properties.length > 0) {
                properties = apiData.properties[0];
                alternativeCompany1 = apiData.alternativeCompany1 || '';
                alternativeCompany2 = apiData.alternativeCompany2 || '';
                laying = (apiData.laying || {}) as Record<string, string>;
            }
        } catch (e: any) {
            warnings.push(e?.message ? `Failed to load ${effectiveMaterial} defaults: ${e.message}` : `Failed to load ${effectiveMaterial} defaults`);
        }
    }

    try {
        const downstreamItem = targetItem;
        const downstreamProps = downstreamItem.properties?.[0] || {};

        const usedMaterial: MaterialType = materialOverride || effectiveMaterial;

        if (!forceVirtual && usedMaterial === 'Cable') {
            const dynamicDefaults = DefaultRulesEngine.getConnectorDefaultsForTarget(
                usedMaterial,
                downstreamItem.name,
                downstreamProps
            );
            const desiredCore = dynamicDefaults.properties['Core'];
            if (desiredCore && desiredCore !== properties['Core']) {
                try {
                    const allCable = await fetchProperties('Cable');
                    const matched = (allCable.properties || []).find(row =>
                        row['Core'] === desiredCore &&
                        (!properties['Conductor'] || row['Conductor'] === properties['Conductor']) &&
                        (!properties['Armoured'] || row['Armoured'] === properties['Armoured'])
                    ) || (allCable.properties || []).find(row => row['Core'] === desiredCore);
                    if (matched) {
                        properties = { ...matched };
                    } else {
                        properties['Core'] = desiredCore;
                    }
                } catch {
                    properties['Core'] = desiredCore;
                }
            }
        }

        if (!forceVirtual && usedMaterial === 'Wiring') {
            let wiringCatalog = apiData?.properties;
            try {
                const allWiring = await fetchProperties('Wiring');
                if (allWiring.properties?.length) {
                    wiringCatalog = allWiring.properties;
                }
            } catch { /* use apiData fallback */ }

            if (wiringCatalog) {
                const phaseType = DefaultRulesEngine.getItemPhaseType(downstreamItem.name, downstreamProps);
                const isExcluded = DefaultRulesEngine.isExcludedFromPhaseLogic(downstreamItem.name);

                if (!isExcluded) {
                    const availableSizes: string[] = wiringCatalog
                        .map((p: any) => p['Conductor Size'])
                        .filter((s: any) => s && typeof s === 'string');

                    let targetConductorSize: string | null = null;

                    if (phaseType === 'three-phase') {
                        const threePhasePattern = /^(3|4)\s*x\s*\d+(\.\d+)?\s*\+\s*2\s*x\s*\d+(\.\d+)?\s*(ECC|sq\.mm)/i;
                        const matchingSizes = availableSizes.filter(s => threePhasePattern.test(s));
                        if (matchingSizes.length > 0) {
                            const sorted = sortOptionStringsAsc(Array.from(new Set(matchingSizes)));
                            targetConductorSize = sorted[0] || null;
                        }
                    } else {
                        const singlePhasePattern = /^2\s*x\s*\d+(\.\d+)?\s*\+\s*1\s*x\s*\d+(\.\d+)?\s*(ECC|sq\.mm)/i;
                        const matchingSizes = availableSizes.filter(s => singlePhasePattern.test(s));
                        if (matchingSizes.length > 0) {
                            const sorted = sortOptionStringsAsc(Array.from(new Set(matchingSizes)));
                            targetConductorSize = sorted[0] || null;
                        }
                    }

                    if (targetConductorSize) {
                        const matched = wiringCatalog.find((p: any) =>
                            p['Conductor Size'] === targetConductorSize &&
                            (!properties['Conduit'] || p['Conduit'] === properties['Conduit'])
                        ) || wiringCatalog.find((p: any) => p['Conductor Size'] === targetConductorSize);
                        if (matched) {
                            properties = { ...matched };
                        } else {
                            properties['Conductor Size'] = targetConductorSize;
                        }
                    }
                }
            }
        }
    } catch (e: any) {
        warnings.push(e?.message ? `Failed to apply dynamic defaults: ${e.message}` : 'Failed to apply dynamic defaults');
    }

    const connector: Connector = {
        sourceItem,
        sourcePointKey,
        targetItem,
        targetPointKey,
        properties,
        currentValues: {
            Current: '0 A',
            R_Current: '0 A',
            Y_Current: '0 A',
            B_Current: '0 A',
            Phase: ''
        },
        alternativeCompany1,
        alternativeCompany2,
        laying,
        accessories: [],
        length: forceLengthZero ? 0 : 0,
        materialType: materialOverride || effectiveMaterial,
        isVirtual: forceVirtual
    };

    return { connector, warnings };
}
