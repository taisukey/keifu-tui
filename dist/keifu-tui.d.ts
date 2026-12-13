#!/usr/bin/env node
export declare const VERSION = "0.10.1";
/** Version of the --json answer shapes; keifu-mcp checks it at startup. */
export declare const SCHEMA_VERSION = 1;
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
export interface KeifuEdge {
    from: string;
    to: string;
    qty?: number;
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
export declare const edgeMarkKey: (from: string, to: string, qty?: number) => string;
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
export type DetailTab = "detail" | "needs" | "used-by";
export declare const DETAIL_TABS: DetailTab[];
export declare function detailTabLines(data: KeifuData, node: KeifuNode, tab: DetailTab, marks?: ReadonlyMap<string, DiffStatus>): string[];
/** View body as lines, each node line carrying its node id for selection. */
export declare function viewLines(data: KeifuData, view: View, opts?: TreeOptions): FrameLine[];
/** Node ids in the order the current view presents them (selection order). */
export declare function orderFromLines(lines: FrameLine[]): string[];
export declare function viewOrder(data: KeifuData, view: View, opts?: TreeOptions): string[];
export interface NavState {
    rootId?: string;
    reverse: boolean;
}
/** Selection after a navigation change: keep the selected node if it is
 *  still visible, else the first node row. Row and id always agree. */
export declare function navTarget(lines: FrameLine[], selectedId: string | undefined): {
    selRow: number;
    selectedId: string | undefined;
};
/** Display width of one code point: 2 for East-Asian wide / fullwidth / emoji, 0 for combining & controls, else 1. A small wcwidth, no dependency. */
export declare function charWidth(cp: number): number;
export declare function strWidth(s: string): number;
export interface Frame {
    header: string;
    top: string;
    rows: {
        left: string;
        right: string;
        selected: boolean;
        status?: DiffStatus;
    }[];
    bottom: string;
    footer: string;
    leftW: number;
}
export declare function buildFrame(data: KeifuData, view: View, selectedId: string | undefined, width?: number, height?: number, selectedRow?: number, opts?: TreeOptions, pre?: {
    lines: FrameLine[];
    order: string[];
}, detailTab?: DetailTab): Frame;
/** The full screen with the menu open, as plain text (no escape codes). */
export declare function renderMenuFrame(data: KeifuData, view: View, selectedId: string | undefined, cursor: number, width?: number, height?: number): string;
/** The full TUI screen as plain text (no escape codes) — used by tests and screenshots. */
export declare function renderFrame(data: KeifuData, view: View, selectedId: string | undefined, width?: number, height?: number, detailTab?: DetailTab, opts?: TreeOptions): string;
export declare const SPLASH_STEPS = 8;
/** One splash frame as plain text lines (accent node is ◉; the interactive
 *  shell colours it). Lines reveal top-down; the title types in at the end. */
export declare function splashFrame(step: number, width?: number, height?: number): string[];
/** Shell completion script (bash / zsh / fish), printed by --completions. */
export declare function completions(shell: string): string;
export declare const QUERY_VERBS: readonly ["ancestors", "descendants", "path", "node", "search", "roots", "leaves", "stats", "where-used", "qty"];
export type QueryVerb = (typeof QUERY_VERBS)[number];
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
}[];
/** Quantity roll-up: how many of each descendant one unit of `id` needs,
 *  multiplying edge qty along every path and summing across paths. */
export declare function qtyRollup(data: KeifuData, id: string): {
    id: string;
    label: string;
    qty: number;
}[];
/** How many of `part` one unit of `root` needs (0 when unreachable, 1 for itself). */
export declare function qtyOf(data: KeifuData, root: string, part: string): number;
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
}
/** Shortest directed path a→b (or b→a when only that direction connects),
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
}
export declare function stats(data: KeifuData): Stats;
/** Run one query verb and format the answer. Throws on an unknown id.
 *  Human output never exceeds `width` columns and folds long lists;
 *  JSON output is never truncated. */
export declare function runQuery(data: KeifuData, verb: QueryVerb, args: string[], json: boolean, width?: number, opts?: {
    of?: string;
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
interface Args {
    file?: string;
    view: View;
    print: boolean;
    help: boolean;
    version: boolean;
    splash: boolean;
    json: boolean;
    exitCode: boolean;
    theme?: string;
    completions?: string;
    query?: {
        verb: QueryVerb;
        args: string[];
        of?: string;
    };
    diff?: [string, string];
}
export declare function parseArgs(argv: string[]): Args;
export declare function stripControls(value: unknown): unknown;
export declare function expandTilde(path: string): string;
export declare function loadData(path: string): KeifuData;
export interface MenuItem {
    id: string;
    label: string;
    shortcut?: string;
    separator?: boolean;
}
export declare const MENU_ITEMS: MenuItem[];
export declare const MENU_W = 34;
export declare function menuSelectable(): number[];
/** The dropdown box as plain text lines; `cursor` is an index into MENU_ITEMS. */
export declare function menuLines(cursor: number): string[];
/** Item index for a 0-based line inside the menu box, or -1. */
export declare function menuItemAtLine(line: number): number;
export declare const HELP_LINES: string[];
/** Splice `patch` into `line` at display column `start` (width-aware). */
export declare function spliceCols(line: string, start: number, patch: string): string;
export declare function overlayLines(screen: string[], overlay: string[], top: number, left: number): string[];
export type UiMode = "main" | "menu" | "prompt" | "search" | "help";
/** What the shell must do after a step; everything else is state. */
export type UiEffect = "none" | "quit" | "import" | "splash";
export interface UiState {
    view: View;
    /** Selection is a row, not just an id (shared parts repeat). */
    selRow: number;
    selectedId: string | undefined;
    /** Enter re-roots the tree; Backspace walks navStack back. */
    rootId: string | undefined;
    /** u: where-used tree (walk parents). */
    reverse: boolean;
    navStack: NavState[];
    /** z: folded node ids, one set per tree direction — folding in the
     *  where-used tree must not fold the downward tree. Cloned on toggle;
     *  never mutated in place. */
    foldedForward: ReadonlySet<string>;
    foldedReverse: ReadonlySet<string>;
    foldVersion: number;
    mode: UiMode;
    /** Index into MENU_ITEMS. */
    menuCursor: number;
    /** Text being typed in prompt/search mode. */
    promptText: string;
    searchTerm: string;
    status: string;
    /** [ / ]: which right-pane tab is showing. */
    detailTab: DetailTab;
    /** Diff display marks (+/-/~/), when opened via --diff in a TTY. */
    diffMarks: ReadonlyMap<string, DiffStatus> | undefined;
    diffEdgeMarks: ReadonlyMap<string, EdgeMark> | undefined;
    effect: UiEffect;
    /** Set when effect is "import": the path the shell should load. */
    importPath: string | undefined;
}
/** Lines/order/rows for one view shape. The shell caches this across
 *  keystrokes (100k nodes: rebuilding per key was ~18s/frame); the
 *  reducer accepts it via ctx and recomputes only when the shape key
 *  no longer matches the state. */
export interface UiModel {
    key: string;
    lines: FrameLine[];
    order: string[];
    rows: number[];
}
export interface UiCtx {
    data: KeifuData;
    model?: UiModel;
}
export declare function viewModel(data: KeifuData, s: UiState): UiModel;
export declare function initialUiState(data: KeifuData, view: View, diffMarks?: ReadonlyMap<string, DiffStatus>, diffEdgeMarks?: ReadonlyMap<string, EdgeMark>): UiState;
/** After the shell loads an imported file: fresh navigation, selection on
 *  the first node row, status naming the file. Pure; data swap is shell's. */
export declare function applyImport(s: UiState, data: KeifuData, path: string): UiState;
/** Import refused/failed: keep the old data and selection, name the reason. */
export declare function applyImportError(s: UiState, status: string): UiState;
/** One key through the UI. Pure: the input state is never mutated, and
 *  effects come back as data in state.effect for the shell to execute.
 *  Invariant after every step: when the current view has node rows,
 *  lines[selRow].nodeId === selectedId, and selRow is in bounds. */
export declare function step(s0: UiState, key: string, ctx: UiCtx): UiState;
/** One mouse press (SGR button + 1-based x/y) through the UI. Wheel is
 *  buttons 64/65. Mouse never clears the status line. */
export declare function stepMouse(s0: UiState, btn: number, x: number, y: number, ctx: UiCtx): UiState;
export {};
