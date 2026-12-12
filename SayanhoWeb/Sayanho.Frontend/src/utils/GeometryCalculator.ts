import { CanvasItem, Point, Size } from '../types/index';

export const calculateGeometry = (item: CanvasItem): { size: Size, connectionPoints: Record<string, Point> } | null => {
    const properties = item.properties[0];
    if (!properties) return null;

    let width = 0;
    let height = 0;
    let newConnectionPoints: Record<string, Point> = {};

    // === LT CUBICAL PANEL (uses Incomer Count + outgoing array) ===
    if (item.name === "LT Cubical Panel") {
        const rawCount = parseInt(properties["Incomer Count"] || "1", 10);
        const incomerCount = isNaN(rawCount) ? 1 : Math.max(rawCount, 1);
        const outgoings = item.outgoing || [];

        // --- MATCHING CONSTANTS WITH PANEL RENDERER ---
        const margin = 5;
        const topSpace = 180;
        const busbarHeight = 10;
        const outgoingLength = 60;
        const bottomLabelSpace = 35;

        const outgoingSpacing = 65;
        const minSectionWidth = 140;
        const couplerWidth = 80;

        // --- CALCULATE WIDTHS ---
        const sectionWidths: number[] = [];
        for (let i = 1; i <= incomerCount; i++) {
            sectionWidths.push(minSectionWidth);
        }

        for (let i = 1; i <= incomerCount; i++) {
            const isChangeOverNext = i < incomerCount && (properties[`BusCoupler${i}_Type`] === "Change Over Switch Open" || properties[`BusCoupler${i}_Type`] === "Change Over Switch");
            if (isChangeOverNext) {
                const combinedOutgoings = outgoings.filter((o: any) => o["Section"] === i.toString() || o["Section"] === (i + 1).toString());
                const combinedCount = Math.max(combinedOutgoings.length, 1);

                const requiredSectionsWidth = Math.max(minSectionWidth * 2, combinedCount * outgoingSpacing);
                const perSectionWidth = Math.max(minSectionWidth, requiredSectionsWidth / 2);

                sectionWidths[i - 1] = perSectionWidth;
                sectionWidths[i] = perSectionWidth;
                i++;
                continue;
            }

            const sectionOutgoings = outgoings.filter((o: any) => o["Section"] === i.toString());
            const outCount = Math.max(sectionOutgoings.length, 1);
            let sWidth = outCount * outgoingSpacing;
            if (sWidth < minSectionWidth) sWidth = minSectionWidth;
            sectionWidths[i - 1] = sWidth;
        }

        width = margin * 2;
        sectionWidths.forEach((w, i) => {
            width += w;
            if (i < sectionWidths.length - 1) width += couplerWidth;
        });

        height = margin + topSpace + busbarHeight + outgoingLength + bottomLabelSpace + margin;

        // --- CONNECTION POINTS ---
        let currentX = margin;

        for (let sec = 1; sec <= incomerCount; sec++) {
            const isChangeOverNext = sec < incomerCount && (properties[`BusCoupler${sec}_Type`] === "Change Over Switch Open" || properties[`BusCoupler${sec}_Type`] === "Change Over Switch");

            if (isChangeOverNext) {
                const sec1Width = sectionWidths[sec - 1];
                const sec2Width = sectionWidths[sec];
                const totalBlockWidth = sec1Width + couplerWidth + sec2Width;
                const blockCenterX = currentX + totalBlockWidth / 2;
                const sec1Center = currentX + sec1Width / 2;
                const sec2Center = currentX + sec1Width + couplerWidth + sec2Width / 2;

                // Incomer Points (Top)
                newConnectionPoints[`in${sec}`] = { x: sec1Center, y: margin };
                newConnectionPoints[`in${sec + 1}`] = { x: sec2Center, y: margin };

                // Outgoing Points (Bottom) - shared bus
                const sec1Outgoings = outgoings.filter((o: any) => o["Section"] === sec.toString());
                const sec2Outgoings = outgoings.filter((o: any) => o["Section"] === (sec + 1).toString());
                const combinedOutgoings = [...sec1Outgoings, ...sec2Outgoings];
                const outCount = Math.max(combinedOutgoings.length, 1);
                const totalOutWidth = (outCount - 1) * outgoingSpacing;
                const startOutX = blockCenterX - (totalOutWidth / 2);

                combinedOutgoings.forEach((out: any, idx: number) => {
                    const ox = startOutX + idx * outgoingSpacing;
                    const globalIdx = outgoings.findIndex((o: any) => o === out);
                    newConnectionPoints[`out${globalIdx + 1}`] = { x: ox, y: height - margin };
                });

                currentX += totalBlockWidth + (sec + 1 < incomerCount ? couplerWidth : 0);
                sec++;
                continue;
            }

            const sectionWidth = sectionWidths[sec - 1];
            const sectionCenter = currentX + sectionWidth / 2;
            const sectionOutgoings = outgoings.filter((o: any) => o["Section"] === sec.toString());

            // Incomer Point (Top) - Matches Red Dot in Renderer
            newConnectionPoints[`in${sec}`] = { x: sectionCenter, y: margin };

            // Outgoing Points (Bottom) - Matches Green Dots in Renderer
            const outCount = Math.max(sectionOutgoings.length, 1);
            const totalOutWidth = (outCount - 1) * outgoingSpacing;
            const startOutX = sectionCenter - (totalOutWidth / 2);

            sectionOutgoings.forEach((out: any, idx: number) => {
                const ox = startOutX + idx * outgoingSpacing;
                // Global index matching
                const globalIdx = outgoings.findIndex((o: any) => o === out);
                // Matches Green Dot Y pos: totalHeight - margin
                newConnectionPoints[`out${globalIdx + 1}`] = { x: ox, y: height - margin };
            });

            currentX += sectionWidth + (sec < incomerCount ? couplerWidth : 0);
        }

        newConnectionPoints["earth_left"] = { x: 0, y: Math.round(height / 2) };
        newConnectionPoints["earth_right"] = { x: width, y: Math.round(height / 2) };

        return {
            size: { width, height },
            connectionPoints: newConnectionPoints
        };
    }

    if (item.name === "Earth Busbar") {
        const lengthMeters = Math.max(1, parseFloat(properties["Length"] || item.incomer?.["Length"] || "1") || 1);
        const width = Math.max(240, Math.round(lengthMeters * 180 + 60));
        const height = 60;
        const taps = Math.max(5, Math.min(12, parseInt(properties["Taps"] || item.incomer?.["Taps"] || "6", 10) || 6));
        const newConnectionPoints: Record<string, Point> = {};
        const usableW = width - 60;
        const step = taps > 1 ? usableW / (taps - 1) : 0;
        for (let i = 0; i < taps; i++) {
            const x = taps === 1 ? Math.round(width / 2) : Math.round(30 + i * step);
            newConnectionPoints[`earth_tap${i + 1}`] = { x, y: 0 };
        }
        newConnectionPoints["earth_out1"] = { x: Math.round(width / 4), y: height };
        newConnectionPoints["earth_out2"] = { x: Math.round((3 * width) / 4), y: height };
        newConnectionPoints["earth_left"] = { x: 0, y: Math.round(height / 2) };
        newConnectionPoints["earth_right"] = { x: width, y: Math.round(height / 2) };

        return {
            size: { width, height },
            connectionPoints: newConnectionPoints
        };
    }

    // === DISTRIBUTION BOARDS (use "Way" property) ===
    let way = 0;
    const wayText = properties["Way"];
    if (!wayText) return null;

    // Extract Way count
    if (item.name === "SPN DB") {
        const match = wayText.match(/2\+(\d+)/);
        way = match ? parseInt(match[1]) : 4;
    } else {
        const match = wayText.match(/\d+/);
        way = match ? parseInt(match[0]) : 4;
    }

    if (item.name === "HTPN") {
        // Compact pitch: 44px per outgoing (was 55) — outgoing labels keep
        // font-size, x -28 so they clear the previous tick/diagonal.
        // Compact vertical: geometry H 136 / SVG 112 keeps the 170/140 scale.
        // Width hugs the board: lastSlot + 22, so the diagonal tip (+12)
        // keeps 4px to the border on every Way (was +6px per way of dead space;
        // e.g. Way 8: 1104 -> 1074px).
        width = 40 + (way * 3 - 1) * 44 + 22;
        height = 136;

        // In
        const inX = width / 2;
        const inY = 0;
        newConnectionPoints["in"] = { x: inX, y: inY };

        // Out
        const xStart = 40;
        const xIncrement = 44;
        const yValue = height;
        let k = 1;

        ["Red Phase", "Yellow Phase", "Blue Phase"].forEach(phase => {
            for (let i = 1; i <= way; i++) {
                const key = `out${i}_${phase}`;
                const x = xStart + (k - 1) * xIncrement;

                newConnectionPoints[key] = { x: x, y: yValue };
                k++;
            }
        });

    } else if (item.name === "VTPN") {
        // Compact pitch: 52px per outgoing (was 65), tighter left margin.
        // Width hugs the board: lastSlot + 22 (tip +4 to border, was +6px
        // per way of dead space; e.g. Way 12: 696 -> 634px).
        width = 40 + (way - 1) * 52 + 22;
        height = 136;

        // In
        const inX = width / 2;
        const inY = 0;
        newConnectionPoints["in"] = { x: inX, y: inY };

        // Out
        const xStart = 40;
        const xIncrement = 52;
        const yValue = height;

        for (let i = 1; i <= way; i++) {
            const key = `out${i}`;
            const x = xStart + (i - 1) * xIncrement;

            newConnectionPoints[key] = { x: x, y: yValue };
        }

    } else if (item.name === "SPN DB") {
        // Compact pitch: 44px per outgoing (was 55), same label shift as HTPN.
        // Outgoing symbols sit 5px right of their slot origin with a 10px
        // diagonal lean (labels stay put), and width hugs the board:
        // lastVisual + 22, so the diagonal tip keeps ~6px to the border and
        // ~12px to the box edge — no growing dead space, no clipping.
        // e.g. 2+18: 864 -> 815px; 2+6: 288 -> 287px.
        width = 44 * way + 23;
        height = 136;

        // In
        const inX = width / 2;
        const inY = 0;
        newConnectionPoints["in"] = { x: inX, y: inY };

        // Out (visual tick = slot origin + SYM_SHIFT; labels stay at origin - 28)
        const xStart = 40;
        const xIncrement = 44;
        const symShift = 5;
        const yValue = height;

        for (let i = 1; i <= way; i++) {
            const key = `out${i}`;
            const x = xStart + (i - 1) * xIncrement + symShift;

            newConnectionPoints[key] = { x: x, y: yValue };
        }
    } else if (item.name === "Busbar Chamber") {
        const lengthStr = properties["Length"] || "1";
        const length = parseFloat(lengthStr);
        const validLength = isNaN(length) ? 1 : length;

        // "1 out connection points per 1/6 mtr length"
        const count = Math.max(1, Math.floor(validLength * 6));

        const spacing = 60;
        const margin = 30;

        width = margin * 2 + (count - 1) * spacing;
        height = 150; // Fixed Height

        // In Point (Top Center)
        newConnectionPoints["in"] = { x: width / 2, y: 0 };

        // Out Points (Bottom Distributed)
        for (let i = 0; i < count; i++) {
            const x = margin + i * spacing;

            newConnectionPoints[`out${i + 1}`] = { x: x, y: height };
        }
    } else {
        return null;
    }

    newConnectionPoints["earth_left"] = { x: 0, y: Math.round(height / 2) };
    newConnectionPoints["earth_right"] = { x: width, y: Math.round(height / 2) };

    return {
        size: { width, height },
        connectionPoints: newConnectionPoints
    };
};
