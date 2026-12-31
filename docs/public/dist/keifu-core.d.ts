/** Version of the --json answer shapes; keifu-mcp checks it at startup. */
export declare const SCHEMA_VERSION = 1;
/** Version of the data grammar itself. Files may carry "grammar": 1;
 *  absent means 1 (every file written before versioning). */
export declare const GRAMMAR_VERSION = 1;
export interface KeifuNode {
    id: string;
    label: string;
    kind?: string;
    group?: string;
    day?: number;
    meta?: {
        role?: string;
        note?: string;
        code?: string;
        [key: string]: unknown;
    };
    superseded?: boolean;
}
/** Why a quantity is not known yet. The family vocabulary (ohgi
 *  docs/missing.md): the same three words everywhere. In ohgi the
 *  missing thing is a leaf value; here the composition is by
 *  quantity, so the missing thing is an edge's qty. */
export type MissingReason = "unweighed" | "unpriced" | "unknown";
export declare const MISSING_REASONS: readonly MissingReason[];
export interface KeifuEdge {
    from: string;
    to: string;
    qty?: number;
    /** Qty not known yet, with its reason. Never together with qty:
     *  a blank qty is 1, qty 0 is "known to be none", missing is
     *  "not known yet" — three different statements. */
    missing?: MissingReason;
    label?: string;
    type?: string;
    day?: number;
}
export interface KeifuEvent {
    day: number;
    text: string;
    node?: string;
}
export interface KeifuData {
    grammar?: number;
    nodes: KeifuNode[];
    edges: KeifuEdge[];
    events?: KeifuEvent[];
    dates?: string[];
}
export type View = "tree" | "list" | "timeline" | "graph";
export declare const VIEWS: View[];
export declare function index(data: KeifuData): {
    byId: Map<string, KeifuNode>;
    children: Map<string, KeifuEdge[]>;
    parents: Map<string, KeifuEdge[]>;
};
export declare function label(n: KeifuNode): string;
export declare function edgeSuffix(e: KeifuEdge): string;
export type DiffStatus = "added" | "removed" | "changed";
export interface FrameLine {
    text: string;
    nodeId?: string;
    depth?: number;
    status?: DiffStatus;
}
/** Tree lines. A shared node (several parents) is expanded once; later
 *  occurrences are reference lines, so a shared-part DAG stays linear
 *  instead of expanding every path. */
/** Per-edge diff mark; `note` carries the qty change ("×2→×1"). */
export interface EdgeMark {
    status: DiffStatus;
    note?: string;
}
export interface TreeOptions {
    rootId?: string;
    reverse?: boolean;
    folded?: ReadonlySet<string>;
    /** Node marks (+/-/~/), keyed by node id. */
    marks?: ReadonlyMap<string, DiffStatus>;
    /** Edge marks, keyed by edgeMarkKey(from, to, qty) so parallel edges
     *  with different quantities stay distinct. */
    edgeMarks?: ReadonlyMap<string, EdgeMark>;
}
/** Mark key for one edge occurrence. Identical parallel edges (same
 *  from/to/qty) are told apart by occurrence index in merged-edge
 *  order; occurrence 0 keeps the historical key shape. */
export declare const edgeMarkKey: (from: string, to: string, qty?: number, occurrence?: number) => string;
export declare function treeLines(data: KeifuData, opts?: TreeOptions): FrameLine[];
export declare function listLines(data: KeifuData): FrameLine[];
export declare function timelineLines(data: KeifuData): FrameLine[];
export declare function graphLines(data: KeifuData): FrameLine[];
export declare function renderTree(data: KeifuData): string;
export declare function renderList(data: KeifuData): string;
export declare function renderTimeline(data: KeifuData): string;
export declare function renderGraph(data: KeifuData): string;
export declare function render(data: KeifuData, view: View): string;
export declare function detail(data: KeifuData, node: KeifuNode): string;
/** Display width of one code point: 2 for East-Asian wide / fullwidth / emoji, 0 for combining & controls, else 1. A small wcwidth, no dependency. */
export declare function charWidth(cp: number): number;
export declare function strWidth(s: string): number;
export declare function fit(s: string, w: number): string;
export declare const QUERY_VERBS: readonly ["ancestors", "descendants", "path", "node", "search", "roots", "leaves", "stats", "where-used", "qty"];
export type QueryVerb = (typeof QUERY_VERBS)[number];
export declare const QUERY_ARITY: Record<QueryVerb, number>;
export interface QueryHit {
    id: string;
    label: string;
    depth: number;
    via: {
        from: string;
        to: string;
    }[];
}
export declare function closeIds(data: KeifuData, id: string): string[];
/** Direct parents with the edge that uses this node (where-used). */
export declare function whereUsed(data: KeifuData, id: string): {
    id: string;
    label: string;
    qty?: number;
    missing?: MissingReason;
}[];
/** Quantity roll-up: how many of each descendant one unit of `id` needs,
 *  multiplying edge qty along every path and summing across paths. */
export declare function qtyRollup(data: KeifuData, id: string): {
    id: string;
    label: string;
    qty: number;
    missing?: true;
}[];
/** How many of `part` one unit of `root` needs (0 when unreachable, 1 for itself). */
export declare function qtyOf(data: KeifuData, root: string, part: string): number;
/** Is the qty of `part` under `root` partial (a missing-qty edge on
 *  some path)? qtyOf alone is the known part only. */
export declare function qtyMissing(data: KeifuData, root: string, part: string): boolean;
/** Missing-qty edges in the roll-up below `root` (reachable part). */
export declare function missingInRollup(data: KeifuData, root: string): number;
/** Missing-qty edges on paths arriving at `id` from above. */
export declare function missingAbove(data: KeifuData, id: string): number;
/** Total of `id` arriving from the roots (one unit of each root, summed).
 *  One upstream pass instead of a roll-up per root: f[id] = 1, then
 *  f[parent] += qty * f[child] in reverse topological order; the answer
 *  is the sum of f over roots. Measured 2026-12-13: 1000 roots over a
 *  20k shared tree, 3.1s per-root -> 43ms single pass. */
export declare function totalFromRoots(data: KeifuData, id: string): number;
/** Everything `id` depends on (edges walked upward). DAG-safe, deduplicated. */
export declare function ancestors(data: KeifuData, id: string): QueryHit[];
/** Everything that hangs below `id` (edges walked downward). */
export declare function descendants(data: KeifuData, id: string): QueryHit[];
export interface PathResult {
    path: string[];
    alternatives: number;
    capped: boolean;
    reversed: boolean;
}
/** Shortest directed path a→b (or b→a when only that direction connects;
 *  `reversed` says the found path runs b→a, opposite to what was asked),
 *  plus how many other simple paths exist (counted up to a cap, not listed). */
export declare function findPath(data: KeifuData, a: string, b: string): PathResult;
export declare function searchNodes(data: KeifuData, term: string): KeifuNode[];
export declare function roots(data: KeifuData): KeifuNode[];
export declare function leaves(data: KeifuData): KeifuNode[];
export interface Stats {
    nodes: number;
    edges: number;
    roots: number;
    leaves: number;
    maxDepth: number;
    multiParent: number;
    missingEdges: number;
}
export declare function stats(data: KeifuData): Stats;
export declare function runQuery(data: KeifuData, verb: QueryVerb, args: string[], json: boolean, width?: number, opts?: {
    of?: string;
    format?: "csv";
}): string;
export type Problem = {
    kind: "duplicate-id";
    id: string;
    count: number;
} | {
    kind: "dangling-edge";
    from: string;
    to: string;
    missing: "from" | "to" | "both";
} | {
    kind: "cycle";
    path: string[];
};
export declare function validate(data: KeifuData): Problem[];
export declare function formatProblems(problems: Problem[], source: string): string;
export interface NodeChange {
    id: string;
    fields: Record<string, [unknown, unknown]>;
}
export interface EdgeChange {
    from: string;
    to: string;
    fields: Record<string, [unknown, unknown]>;
}
export interface Diff {
    added: {
        nodes: KeifuNode[];
        edges: KeifuEdge[];
    };
    removed: {
        nodes: KeifuNode[];
        edges: KeifuEdge[];
    };
    changed: {
        nodes: NodeChange[];
        edges: EdgeChange[];
    };
}
export declare function diffData(a: KeifuData, b: KeifuData): Diff;
export declare function diffIsEmpty(d: Diff): boolean;
export declare function runDiff(a: KeifuData, b: KeifuData, json: boolean, width?: number): string;
/** Merged view of two files for display: union of nodes/edges (the newer
 *  side wins for changed entries, removed entries stay visible) plus
 *  per-node and per-edge status maps. Judgement rules are diffData's,
 *  unchanged. Marks are exact: an edge-only change marks that edge's
 *  line (with ×old→×new), never every occurrence of the target node. */
export declare function mergeDiff(a: KeifuData, b: KeifuData): {
    data: KeifuData;
    marks: Map<string, DiffStatus>;
    edgeMarks: Map<string, EdgeMark>;
};
export declare function stripControls(value: unknown): unknown;
export declare function expandTilde(path: string): string;
/** Parse keifu CSV (see format above) into grammar data. Throws with
 *  the line number on malformed rows; nothing is silently repaired. */
export declare function parseCsv(text: string): KeifuData;
export interface CsvExport {
    csv: string;
    dropped: string[];
}
/** Write grammar data back to keifu CSV (the columns parseCsv
 *  reads). Returns the CSV text and `dropped`: the names of
 *  everything the columns could not carry. */
export declare function toCsv(data: KeifuData): CsvExport;
export declare function loadData(path: string): KeifuData;
