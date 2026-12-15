// Argument-shape normalisation for apply_sld_operations.
//
// Models write batched operations three different ways and the schema cannot
// disambiguate for them. In an observed run the agent tried two shapes, got
// "Please provide an item name to add" both times — an error about the payload,
// not about the wrapper — and abandoned batching for the remaining 60 calls.

const RESERVED = new Set(['tool', 'name', 'type', 'args', 'arguments', 'params', 'parameters']);

export interface NormalizedOperation {
    tool: string;
    args: Record<string, any>;
}

/**
 * Pull the tool name and arguments out of one operation entry.
 *
 * Accepts, in order of preference:
 *   { tool: "connect_items", args:   { ... } }
 *   { tool: "connect_items", params: { ... } }
 *   { tool: "connect_items", ...flat arguments }
 *
 * Returns an error string rather than throwing, so one malformed entry can be
 * reported without losing the rest of the batch.
 */
export function normalizeSldOperation(op: any): NormalizedOperation | { error: string } {
    if (!op || typeof op !== 'object' || Array.isArray(op)) {
        return { error: 'Each operation must be an object.' };
    }

    const tool = String(op.tool || op.name || op.type || '').trim();
    if (!tool) {
        return { error: 'Operation missing tool name. Use { "tool": "<tool_name>", ... }.' };
    }
    if (tool === 'apply_sld_operations') {
        return { error: 'Nested apply_sld_operations is not allowed.' };
    }

    const nested = op.args ?? op.arguments ?? op.params ?? op.parameters;
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
        return { tool, args: { ...nested } };
    }

    const args: Record<string, any> = {};
    for (const [k, v] of Object.entries(op)) {
        if (!RESERVED.has(k)) args[k] = v;
    }
    return { tool, args };
}

export function isNormalizeError(v: NormalizedOperation | { error: string }): v is { error: string } {
    return 'error' in v;
}

export type PreparedBatchEntry =
    | { ok: true; op: NormalizedOperation }
    | { ok: false; error: { error: string } };

const isIndexDeleteOp = (entry: PreparedBatchEntry): entry is { ok: true; op: NormalizedOperation } =>
    entry.ok &&
    entry.op.tool === 'delete_connector' &&
    entry.op.args?.connectorIndex !== undefined &&
    !entry.op.args?.sourceItemId &&
    !entry.op.args?.targetItemId;

/**
 * Normalize a batch of SLD operations and reorder any contiguous run of
 * index-based `delete_connector` calls in descending `connectorIndex` order so
 * deleting earlier indices does not shift subsequent indices in the batch.
 */
export function prepareSldBatchOperations(operations: any[]): PreparedBatchEntry[] {
    const entries: PreparedBatchEntry[] = operations.map(op => {
        const normalized = normalizeSldOperation(op);
        return isNormalizeError(normalized)
            ? { ok: false, error: normalized }
            : { ok: true, op: normalized };
    });

    const out: PreparedBatchEntry[] = [];
    let i = 0;
    while (i < entries.length) {
        if (!isIndexDeleteOp(entries[i])) {
            out.push(entries[i]);
            i++;
            continue;
        }
        let j = i + 1;
        while (j < entries.length && isIndexDeleteOp(entries[j])) {
            j++;
        }
        const run = entries.slice(i, j).sort((a, b) => {
            const ia = Number((a as { ok: true; op: NormalizedOperation }).op.args.connectorIndex);
            const ib = Number((b as { ok: true; op: NormalizedOperation }).op.args.connectorIndex);
            if (!Number.isFinite(ia) && !Number.isFinite(ib)) return 0;
            if (!Number.isFinite(ia)) return 1;
            if (!Number.isFinite(ib)) return -1;
            return ib - ia;
        });
        out.push(...run);
        i = j;
    }

    return out;
}
