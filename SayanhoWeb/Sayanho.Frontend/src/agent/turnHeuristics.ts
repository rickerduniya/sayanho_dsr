// Heuristics about the shape of an agent turn.
//
// Kept out of ChatService so they can be tested directly: these decide whether to
// spend another model round trip, and getting them wrong is either a stalled run
// or a wasted request.

/**
 * Did the model end its turn describing work it never carried out?
 *
 * The failure this exists for: an agent mid-design writes "Placing the decided
 * loads for the merged living region, the kitchen and BATH-03…", emits no tool
 * calls, and the provider returns finish_reason: stop. From the user's side the
 * agent silently abandoned the job with a third of the rooms unplaced.
 *
 * Only the tail of the message is examined. A model about to act says so in its
 * closing sentence; earlier prose is narration of work that already happened. A
 * genuine wrap-up reports in the past tense and names the verification it ran,
 * and must not trip this — nudging a finished agent burns a round trip.
 */
export function looksUnfinished(text: string): boolean {
    const s = (text || '').trim();

    // Silence with no tool call is never a real answer.
    if (!s) return true;

    // A real wrap-up names the verification it performed.
    if (/\b(layout_validate|validate_diagram|analyze_diagram|get_phase_balance)\b/.test(s)) {
        return false;
    }

    const tail = s.slice(-240);

    // "Now I'll wire…", "Next, placing…"
    const announcingNext =
        /\b(now|next|then)\b[^.!?]{0,60}\b(I['’]?l{1,2}|I will|I am going to|let me|placing|adding|wiring|connecting|generating|building|sizing|fixing|verifying|getting|pulling)\b/i;

    // A sentence that opens with a gerund and closes the message:
    // "Placing the loads for the kitchen and BATH-03."
    // The opener may follow a sentence end, a newline, or markdown emphasis —
    // models routinely prefix these with a "**Reasoning**" block.
    const gerundOpener =
        /(^|[.!?]\s+|\n\s*|\*\*\s*)(placing|adding|wiring|connecting|generating|building|sizing|fixing|re-?homing|pulling|getting|fetching)\b[^.!?]*\.?\s*$/i;

    // "Let me…", "I'll…", "I am going to…"
    const explicitIntent = /\b(let me|I['’]?l{1,2}|I will|I am going to|I'm going to)\b/i;

    return announcingNext.test(tail) || gerundOpener.test(tail) || explicitIntent.test(tail);
}

export interface ToolFailureInfo {
    toolName: string;
    signature: string;
    rawError: string;
}

export interface FailureTrackerState {
    signature: string | null;
    toolName: string | null;
    rawError: string | null;
    strikes: number;
}

export const INITIAL_FAILURE_TRACKER: FailureTrackerState = {
    signature: null,
    toolName: null,
    rawError: null,
    strikes: 0
};

/**
 * Extract a normalized failure signature for a tool call result so consecutive
 * turns hitting the same schema/argument mistake can be nudged or halted.
 */
export function extractToolErrorSignature(toolName: string, result: any): { signature: string; rawError: string } | null {
    if (!result || typeof result !== 'object') return null;

    let rawError: string | null = null;
    if (typeof result.error === 'string' && result.error.trim()) {
        rawError = result.error;
    } else if (Array.isArray(result.failed) && result.failed.length > 0) {
        const firstErr = result.failed.find((f: any) => typeof f?.error === 'string' && f.error.trim())?.error;
        if (firstErr) rawError = firstErr;
    } else if (result.success === false && Array.isArray(result.results)) {
        for (const r of result.results) {
            if (typeof r?.error === 'string' && r.error.trim()) {
                rawError = r.error;
                break;
            }
            if (typeof r?.result?.error === 'string' && r.result.error.trim()) {
                rawError = r.result.error;
                break;
            }
        }
    } else if (result.success === false && typeof result.message === 'string' && result.message.trim()) {
        rawError = result.message;
    }

    if (!rawError) return null;

    const compact = rawError.trim().replace(/\s+/g, ' ');
    if (compact.startsWith('Unknown key(s):')) {
        return { signature: `${toolName}::unknown_keys`, rawError: compact };
    }
    if (
        compact.includes('borders multiple rooms:') ||
        compact.includes('sits between multiple rooms:') ||
        compact.includes('roomId is required')
    ) {
        return { signature: `${toolName}::missing_room_id`, rawError: compact };
    }
    return {
        signature: `${toolName}::${compact.slice(0, 140)}`,
        rawError: compact
    };
}

function buildRepeatedFailureNudge(toolName: string, signature: string, rawError: string): string {
    const shortErr = rawError.length > 160 ? `${rawError.slice(0, 159)}…` : rawError;
    if (signature.endsWith('::unknown_keys')) {
        if (toolName === 'layout_place_components' || toolName === 'layout_place_component') {
            return `[SYSTEM] Your last 2 calls to ${toolName} failed with the same schema error (${shortErr}). Rewrite the JSON from scratch using only valid keys (type, roomId, wallTag, offsetRatio, label — or x, y for ceiling fittings) — do not reuse keys from failed attempts, and keep each batch to one placement mode.`;
        }
        return `[SYSTEM] Your last 2 calls to ${toolName} failed with the same schema error (${shortErr}). Rewrite the JSON from scratch using only valid schema keys — do not reuse keys from failed attempts.`;
    }
    if (signature.endsWith('::missing_room_id')) {
        return `[SYSTEM] Your last 2 calls to ${toolName} omitted required per-item "roomId" values. Copy the exact "room_..." roomId listed in each error above onto every item in "components" (planId is NOT roomId), or fall back to layout_suggest_positions_batch. Do NOT resend the previous JSON.`;
    }
    return `[SYSTEM] Your last 2 calls to ${toolName} failed with the same error (${shortErr}). Change your arguments or approach instead of repeating the failing call.`;
}

/**
 * Advance per-turn consecutive failure tracking:
 * - Resets when every tool call in the turn succeeds.
 * - Emits a recovery `[SYSTEM]` nudge on Strike 2.
 * - Triggers a clean loop abort on Strike 4.
 */
export function updateFailureTracker(
    prev: FailureTrackerState,
    turnFailures: ToolFailureInfo[]
): { next: FailureTrackerState; action: 'none' | 'nudge' | 'abort'; message?: string } {
    if (turnFailures.length === 0) {
        return { next: INITIAL_FAILURE_TRACKER, action: 'none' };
    }

    const chosen = (prev.signature && turnFailures.find(f => f.signature === prev.signature)) || turnFailures[0];
    const strikes = prev.signature && chosen.signature === prev.signature ? prev.strikes + 1 : 1;
    const next: FailureTrackerState = {
        signature: chosen.signature,
        toolName: chosen.toolName,
        rawError: chosen.rawError,
        strikes
    };

    if (strikes >= 4) {
        return {
            next,
            action: 'abort',
            message: buildRepeatedFailureNudge(chosen.toolName, chosen.signature, chosen.rawError)
        };
    }

    if (strikes === 2) {
        return {
            next,
            action: 'nudge',
            message: buildRepeatedFailureNudge(chosen.toolName, chosen.signature, chosen.rawError)
        };
    }

    return { next, action: 'none' };
}
