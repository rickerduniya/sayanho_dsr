import { describe, it, expect } from 'vitest';
import { applyAutoArrange } from '../AutoArrange';
import { ConnectorUtils, Point } from '../ConnectorUtils';
import { CanvasItem, Connector } from '../../types';

const makeItem = (
    uniqueID: string,
    name: string,
    x: number,
    y: number,
    width: number,
    height: number,
    connectionPoints: Record<string, Point>
): CanvasItem => ({
    uniqueID,
    name,
    position: { x, y },
    size: { width, height },
    connectionPoints,
    properties: [{}],
    alternativeCompany1: '',
    alternativeCompany2: '',
    locked: false,
    idPoints: {},
    incomer: {},
    outgoing: [],
    accessories: []
});

const makeConnector = (
    sourceItem: CanvasItem,
    sourcePointKey: string,
    targetItem: CanvasItem,
    targetPointKey: string,
    materialType: 'Cable' | 'Wiring' | 'Earthing' = 'Cable',
    properties: Record<string, string> = {}
): Connector => ({
    sourceItem,
    sourcePointKey,
    targetItem,
    targetPointKey,
    materialType,
    properties
});

const segmentIntersectsRectInterior = (
    a: Point,
    b: Point,
    rect: { x: number; y: number; width: number; height: number }
): boolean => {
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    if (Math.abs(a.y - b.y) < 0.5) {
        return a.y > rect.y + 1 && a.y < rect.y + rect.height - 1 && maxX > rect.x + 1 && minX < rect.x + rect.width - 1;
    }
    if (Math.abs(a.x - b.x) < 0.5) {
        return a.x > rect.x + 1 && a.x < rect.x + rect.width - 1 && maxY > rect.y + 1 && minY < rect.y + rect.height - 1;
    }
    return maxX > rect.x + 1 && minX < rect.x + rect.width - 1 && maxY > rect.y + 1 && minY < rect.y + rect.height - 1;
};

describe('Dual-Channel Earthing AutoArrange & Perimeter-Corridor Routing', () => {
    const buildSampleTopology = () => {
        const source = makeItem('src', 'Source', 100, 40, 60, 60, { out: { x: 30, y: 60 } });
        const vcb = makeItem('vcb', 'VCB', 240, 120, 120, 100, {
            in: { x: 60, y: 0 },
            out1: { x: 40, y: 100 },
            earth_left: { x: 0, y: 50 },
            earth_right: { x: 120, y: 50 }
        });
        const tx = makeItem('tx', 'Transformer', 310, 260, 100, 100, {
            in: { x: 50, y: 0 },
            out: { x: 50, y: 100 },
            earth_left: { x: 0, y: 50 },
            earth_right: { x: 100, y: 50 },
            earth_neutral: { x: 100, y: 82 }
        });
        const htpn = makeItem('htpn', 'HTPN DB', 50, 400, 500, 110, {
            in: { x: 250, y: 0 },
            R1: { x: 40, y: 110 },
            earth_left: { x: 0, y: 55 },
            earth_right: { x: 500, y: 55 }
        });
        const spn = makeItem('spn', 'SPN DB', 80, 580, 160, 90, {
            in: { x: 80, y: 0 },
            OG1: { x: 40, y: 90 },
            earth_left: { x: 0, y: 45 },
            earth_right: { x: 160, y: 45 }
        });
        const led = makeItem('led', 'LED Light', 120, 740, 60, 60, { in: { x: 30, y: 0 } });

        const earthBus = makeItem('ebus', 'Earth Busbar', 600, 720, 240, 60, {
            earth_tap1: { x: 30, y: 0 },
            earth_tap2: { x: 66, y: 0 },
            earth_tap3: { x: 102, y: 0 },
            earth_tap4: { x: 138, y: 0 },
            earth_out1: { x: 60, y: 60 },
            earth_out2: { x: 180, y: 60 }
        });
        const bodyPit = makeItem('body_pit', 'Earthing', 100, 900, 60, 70, {
            in: { x: 30, y: 0 },
            earth_left: { x: 0, y: 35 },
            earth_right: { x: 60, y: 35 }
        });
        const neutralPit = makeItem('neutral_pit', 'Earthing', 700, 320, 60, 70, {
            in: { x: 30, y: 0 },
            earth_left: { x: 0, y: 35 },
            earth_right: { x: 60, y: 35 }
        });

        const powerItems = [source, vcb, tx, htpn, spn, led];
        const allItems = [...powerItems, earthBus, bodyPit, neutralPit];

        const powerConnectors: Connector[] = [
            makeConnector(source, 'out', vcb, 'in', 'Cable'),
            makeConnector(vcb, 'out1', tx, 'in', 'Cable'),
            makeConnector(tx, 'out', htpn, 'in', 'Cable'),
            makeConnector(htpn, 'R1', spn, 'in', 'Cable'),
            makeConnector(spn, 'OG1', led, 'in', 'Wiring')
        ];

        const earthSpec = { 'Conductors': '25x5 mm Copper Strip' };
        const earthingConnectors: Connector[] = [
            makeConnector(vcb, 'earth_left', earthBus, 'earth_tap1', 'Earthing', earthSpec),
            makeConnector(tx, 'earth_left', earthBus, 'earth_tap2', 'Earthing', earthSpec),
            makeConnector(htpn, 'earth_left', earthBus, 'earth_tap3', 'Earthing', earthSpec),
            makeConnector(spn, 'earth_left', earthBus, 'earth_tap4', 'Earthing', earthSpec),
            makeConnector(earthBus, 'earth_out1', bodyPit, 'in', 'Earthing', earthSpec),
            makeConnector(tx, 'earth_neutral', neutralPit, 'in', 'Earthing', earthSpec)
        ];

        return {
            powerItems,
            allItems,
            powerConnectors,
            allConnectors: [...powerConnectors, ...earthingConnectors]
        };
    };

    it('keeps electrical power spine positions identical with vs without earthing network', () => {
        const powerOnly = buildSampleTopology();
        const withEarth = buildSampleTopology();

        const arrangedPowerOnly = applyAutoArrange(powerOnly.powerItems, powerOnly.powerConnectors, 1.8);
        const arrangedWithEarth = applyAutoArrange(withEarth.allItems, withEarth.allConnectors, 1.8);

        for (const pItem of arrangedPowerOnly) {
            const matched = arrangedWithEarth.find(x => x.uniqueID === pItem.uniqueID)!;
            expect(matched.position.x).toBe(pItem.position.x);
            expect(matched.position.y).toBe(pItem.position.y);
        }
    });

    it('places Neutral Pit in Right Outer Corridor and Earth Busbar + Body Pit below Power Spine', () => {
        const { allItems, allConnectors } = buildSampleTopology();
        const arranged = applyAutoArrange(allItems, allConnectors, 1.8);

        const byId = new Map(arranged.map(it => [it.uniqueID, it]));
        const powerIds = ['src', 'vcb', 'tx', 'htpn', 'spn', 'led'];
        const pMaxX = Math.max(...powerIds.map(id => byId.get(id)!.position.x + byId.get(id)!.size.width));
        const pMaxY = Math.max(...powerIds.map(id => byId.get(id)!.position.y + byId.get(id)!.size.height));

        const neutralPit = byId.get('neutral_pit')!;
        const earthBus = byId.get('ebus')!;
        const bodyPit = byId.get('body_pit')!;

        // Neutral pit cleanly outside rightmost power item (HTPN DB)
        expect(neutralPit.position.x).toBeGreaterThan(pMaxX + 50);

        // Earth Busbar below bottommost power item with generous headroom for horizontal fan-ins
        expect(earthBus.position.y).toBeGreaterThanOrEqual(pMaxY + 95);

        // Body pit directly below Earth Busbar (and aligned under earth_out1)
        expect(bodyPit.position.y).toBeGreaterThanOrEqual(earthBus.position.y + earthBus.size.height + 60);
        const out1AbsX = earthBus.position.x + earthBus.connectionPoints['earth_out1'].x;
        const bodyPitInAbsX = bodyPit.position.x + bodyPit.connectionPoints['in'].x;
        expect(Math.abs(bodyPitInAbsX - out1AbsX)).toBeLessThanOrEqual(2);
    });

    it('routes all earthing conductors around equipment via separated outer gutters without box piercing', () => {
        const { allItems, allConnectors } = buildSampleTopology();
        const arranged = applyAutoArrange(allItems, allConnectors, 1.8);
        const itemMap = new Map(arranged.map(i => [i.uniqueID, i]));

        const updatedConnectors = allConnectors.map(c => ({
            ...c,
            sourceItem: itemMap.get(c.sourceItem.uniqueID)!,
            targetItem: itemMap.get(c.targetItem.uniqueID)!
        }));

        const earthingConns = updatedConnectors.filter(c => c.materialType === 'Earthing');
        const existingPaths: Point[][] = [];
        const leftGutterXValues: number[] = [];

        for (const conn of earthingConns) {
            const res = ConnectorUtils.calculateConnectorPath(conn, arranged, existingPaths, 1, updatedConnectors);
            existingPaths.push(res.points);

            // Assert no segment pierces ANY non-endpoint item box (or cuts back through source/target bodies)
            for (let i = 0; i < res.points.length - 1; i++) {
                const a = res.points[i];
                const b = res.points[i + 1];
                for (const box of arranged) {
                    const isSrcFirst = i === 0 && box.uniqueID === conn.sourceItem.uniqueID;
                    const isDstLast = i === res.points.length - 2 && box.uniqueID === conn.targetItem.uniqueID;
                    if (isSrcFirst || isDstLast) continue;
                    const hits = segmentIntersectsRectInterior(a, b, {
                        x: box.position.x,
                        y: box.position.y,
                        width: box.size.width,
                        height: box.size.height
                    });
                    expect(hits, `Connector ${conn.sourceItem.uniqueID}.${conn.sourcePointKey}->${conn.targetItem.uniqueID}.${conn.targetPointKey} seg ${i} hit ${box.uniqueID}`).toBe(false);
                }
            }

            if (conn.targetItem.uniqueID === 'ebus') {
                const htpn = itemMap.get('htpn')!;
                const verticalSegXs = [];
                for (let i = 0; i < res.points.length - 1; i++) {
                    if (Math.abs(res.points[i].x - res.points[i + 1].x) < 0.5 && Math.abs(res.points[i].y - res.points[i + 1].y) > 40) {
                        verticalSegXs.push(Math.round(res.points[i].x));
                    }
                }
                const gutterX = Math.min(...verticalSegXs);
                expect(gutterX).toBeLessThan(htpn.position.x);
                leftGutterXValues.push(gutterX);
            }
        }

        // All 4 left-gutter equipment drops occupy 4 distinct X tracks (>= 10px apart)
        expect(new Set(leftGutterXValues).size).toBe(4);
    });
});
