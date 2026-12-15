import { describe, it, expect } from 'vitest';
import {
    looksUnfinished,
    extractToolErrorSignature,
    INITIAL_FAILURE_TRACKER,
    updateFailureTracker
} from '../turnHeuristics';

describe('looksUnfinished', () => {
    it('flags a turn that announces work with no tool call', () => {
        // Verbatim from the run this was written for: the agent said this, emitted
        // nothing, and the provider returned finish_reason: stop.
        expect(looksUnfinished(
            '**Reasoning**\n\nPlacing the decided loads for the merged living region, the kitchen and BATH-03, and pulling the remaining candidates.'
        )).toBe(true);
    });

    it('flags "Now I will…" and "Let me…" openings', () => {
        expect(looksUnfinished('Positions settled. Now generating the schematic symbols.')).toBe(true);
        expect(looksUnfinished('Let me read the actual diagram state.')).toBe(true);
        expect(looksUnfinished("I'll start with the query layer.")).toBe(true);
    });

    it('flags an empty message', () => {
        expect(looksUnfinished('')).toBe(true);
        expect(looksUnfinished('   ')).toBe(true);
    });

    it('does not flag a wrap-up that names its verification', () => {
        expect(looksUnfinished(
            'All 26 connectors are in. layout_validate reports 0 errors and validate_diagram is clean. Total connected load 8166 W across three phases.'
        )).toBe(false);
    });

    it('does not flag a past-tense summary', () => {
        expect(looksUnfinished(
            'Placed 26 devices across 13 rooms and wired every one. Two warnings remain: the plan is uncalibrated, and BEDROOM-01 borders no detected external wall.'
        )).toBe(false);
    });

    it('does not flag an answer to a question', () => {
        expect(looksUnfinished(
            'The SPN DB needs 7 ways for 4 point switch boards and 3 socket boards, so a 2+10 way board gives you three spare.'
        )).toBe(false);
    });

    it('does not flag a report of a blocker', () => {
        expect(looksUnfinished(
            'The floor plan has no detected rooms, so there is nothing to place. Run Detect Rooms in the Layout toolbar and start me again.'
        )).toBe(false);
    });
});

describe('repeated tool failure tracking', () => {
    it('extracts normalized unknown-key signatures from batch and single tool failures', () => {
        const partialBatch = extractToolErrorSignature('layout_place_components', {
            success: false,
            placedCount: 6,
            failedCount: 1,
            failed: [{ index: 6, type: 'exhaust_fan', error: 'Unknown key(s): roomId_hp, x_hp. Use only: type, roomId.' }]
        });
        const retryBatch = extractToolErrorSignature('layout_place_components', {
            success: false,
            placedCount: 0,
            failedCount: 1,
            failed: [{ index: 0, type: 'exhaust_fan', error: 'Unknown key(s): roomId_hp. Use only: type, roomId.' }]
        });
        expect(partialBatch?.signature).toBe('layout_place_components::unknown_keys');
        expect(retryBatch?.signature).toBe(partialBatch?.signature);

        // Clean validation outputs are not tool errors
        expect(extractToolErrorSignature('layout_validate', { valid: false, errorCount: 2 })).toBeNull();
    });

    it('nudges on strike 2, resets on success, and aborts on strike 4', () => {
        const err = { toolName: 'layout_place_components', signature: 'layout_place_components::unknown_keys', rawError: 'Unknown key(s): roomId_hp' };

        const s1 = updateFailureTracker(INITIAL_FAILURE_TRACKER, [err]);
        expect(s1.action).toBe('none');
        expect(s1.next.strikes).toBe(1);

        const s2 = updateFailureTracker(s1.next, [err]);
        expect(s2.action).toBe('nudge');
        expect(s2.next.strikes).toBe(2);
        expect(s2.message).toContain('[SYSTEM]');
        expect(s2.message).toContain('Rewrite the JSON from scratch');

        // A clean turn resets the streak completely
        const ok = updateFailureTracker(s2.next, []);
        expect(ok.action).toBe('none');
        expect(ok.next.strikes).toBe(0);

        // 4 consecutive failing turns trigger abort
        let state = INITIAL_FAILURE_TRACKER;
        for (let i = 1; i <= 3; i++) {
            state = updateFailureTracker(state, [err]).next;
        }
        const s4 = updateFailureTracker(state, [err]);
        expect(s4.action).toBe('abort');
        expect(s4.next.strikes).toBe(4);
    });

    it('groups shared-wall/door missing-roomId errors and emits a specific strike-2 nudge', () => {
        const wallErr = extractToolErrorSignature('layout_place_components', {
            success: false,
            failedCount: 1,
            failed: [{ index: 0, type: 'exhaust_fan', error: 'Wall "W3" borders multiple rooms: "Bath-03" (roomId: "room_a"), "Living" (roomId: "room_b"). Pass one of these roomId values on this item.' }]
        });
        const doorErr = extractToolErrorSignature('layout_place_components', {
            success: false,
            failedCount: 1,
            failed: [{ index: 0, type: 'point_switch_board', error: 'Door "D7" sits between multiple rooms: "Bath-01" (roomId: "room_c"), "Hall" (roomId: "room_d"). Pass roomId on this item.' }]
        });
        expect(wallErr?.signature).toBe('layout_place_components::missing_room_id');
        expect(doorErr?.signature).toBe('layout_place_components::missing_room_id');

        const s1 = updateFailureTracker(
            INITIAL_FAILURE_TRACKER,
            wallErr ? [{ toolName: 'layout_place_components', ...wallErr }] : []
        );
        const s2 = updateFailureTracker(
            s1.next,
            doorErr ? [{ toolName: 'layout_place_components', ...doorErr }] : []
        );
        expect(s2.action).toBe('nudge');
        expect(s2.message).toContain('omitted required per-item "roomId"');
        expect(s2.message).toContain('Copy the exact "room_..." roomId');
    });
});
