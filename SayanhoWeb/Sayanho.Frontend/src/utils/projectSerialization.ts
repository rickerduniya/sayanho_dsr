/**
 * Shared SLD / project serialization helpers reused by both local `.sayanho`
 * export/import and Cloud Firestore slot storage.
 */

import { CanvasSheet, CanvasItem } from '../types';
import { LightCanvasSheet, LightConnector } from './payloadUtils';
import { api } from '../services/api';

/**
 * Reconstruct full CanvasSheet objects from lightweight API/storage format.
 * Re-links connector sourceItem/targetItem references and initializes undo/redo stacks.
 */
export function reconstructSheets(lightSheets: LightCanvasSheet[]): CanvasSheet[] {
    return lightSheets.map((light) => {
        const itemMap = new Map<string, CanvasItem>();
        const canvasItems: CanvasItem[] = (light.canvasItems || []).map((li) => {
            const item: CanvasItem = {
                uniqueID: li.uniqueID,
                name: li.name,
                position: li.position,
                size: li.size,
                connectionPoints: li.connectionPoints,
                properties: li.properties,
                alternativeCompany1: li.alternativeCompany1,
                alternativeCompany2: li.alternativeCompany2,
                iconPath: li.iconPath,
                locked: li.locked,
                idPoints: li.idPoints,
                incomer: li.incomer,
                outgoing: li.outgoing,
                accessories: li.accessories,
                rotation: li.rotation,
            };
            itemMap.set(item.uniqueID, item);
            return item;
        });

        const storedConnectors = ((light.storedConnectors || []) as LightConnector[]).map((lc) => ({
            sourceItem: itemMap.get(lc.sourceItemId) || ({} as CanvasItem),
            sourcePointKey: lc.sourcePointKey,
            targetItem: itemMap.get(lc.targetItemId) || ({} as CanvasItem),
            targetPointKey: lc.targetPointKey,
            materialType: lc.materialType,
            properties: lc.properties,
            alternativeCompany1: lc.alternativeCompany1,
            alternativeCompany2: lc.alternativeCompany2,
            laying: lc.laying,
            accessories: lc.accessories,
            length: lc.length,
            isVirtual: lc.isVirtual,
        }));

        return {
            sheetId: light.sheetId,
            name: light.name,
            canvasItems,
            storedConnectors,
            existingLinePoints: light.existingLinePoints,
            existingConnections: light.existingConnections,
            scale: light.scale,
            viewportX: light.viewportX || 0,
            viewportY: light.viewportY || 0,
            undoStack: [],
            redoStack: [],
        } as CanvasSheet;
    });
}

/**
 * Restore SVG content for all items by fetching SVG icons from the backend
 * and regenerating Portal SVGs.
 */
export async function restoreSvgContent(sheets: CanvasSheet[]): Promise<CanvasSheet[]> {
    return Promise.all(
        sheets.map(async (sheet) => {
            const restoredItems = await Promise.all(
                sheet.canvasItems.map(async (item) => {
                    if (item.name === 'Portal' && !item.svgContent) {
                        return { ...item, svgContent: generatePortalSvg(item) };
                    }

                    if (!item.svgContent && item.iconPath) {
                        try {
                            const iconName = item.iconPath.split('/').pop();
                            if (iconName) {
                                const url = encodeURI(api.getIconUrl(iconName));
                                const response = await fetch(url);
                                if (response.ok) {
                                    let svg = await response.text();
                                    if (item.properties && item.properties[0]) {
                                        const { updateItemVisuals } = await import('./SvgUpdater');
                                        const updatedSvg = updateItemVisuals({ ...item, svgContent: svg });
                                        if (updatedSvg) svg = updatedSvg;
                                    }
                                    return { ...item, svgContent: svg };
                                }
                            }
                        } catch (error) {
                            console.error('[ProjectSerialization] Failed to fetch SVG for', item.name, error);
                        }
                    }
                    return item;
                })
            );

            return { ...sheet, canvasItems: restoredItems };
        })
    );
}

/**
 * Generate Portal SVG based on direction property.
 */
export function generatePortalSvg(item: CanvasItem): string {
    const meta = (item.properties?.[0] || {}) as Record<string, string>;
    const dir = (meta['Direction'] || meta['direction'] || 'out').toLowerCase();
    const w = item.size?.width || 60;
    const h = item.size?.height || 40;

    const arrow =
        dir === 'in'
            ? `<path d="M ${w / 2} ${h * 0.7} L ${w / 2} ${h * 0.3} M ${w / 2} ${h * 0.3} L ${w / 2 - 6} ${h * 0.3 + 6} M ${w / 2} ${h * 0.3} L ${w / 2 + 6} ${h * 0.3 + 6}" stroke="#111" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
            : `<path d="M ${w / 2} ${h * 0.3} L ${w / 2} ${h * 0.7} M ${w / 2} ${h * 0.7} L ${w / 2 - 6} ${h * 0.7 - 6} M ${w / 2} ${h * 0.7} L ${w / 2 + 6} ${h * 0.7 - 6}" stroke="#111" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;

    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="6" ry="6" fill="#fff" stroke="#111" stroke-width="2"/>
  ${arrow}
</svg>`;
}

/**
 * Sanitize a project name for use as a filename.
 */
export function sanitizeFilename(name: string): string {
    return name
        .replace(/[<>:"/\\|?*]/g, '_')
        .replace(/\s+/g, ' ')
        .trim() || 'Untitled';
}
