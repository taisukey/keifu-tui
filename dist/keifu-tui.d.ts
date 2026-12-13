#!/usr/bin/env node
export declare const VERSION = "0.8.1";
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
export interface FrameLine {
    text: string;
    nodeId?: string;
    depth?: number;
}
/** Tree lines. A shared node (several parents) is expanded once; later
 *  occurrences are reference lines, so a shared-part DAG stays linear
 *  instead of expanding every path. */
export interface TreeOptions {
    rootId?: string;
    reverse?: boolean;
    folded?: ReadonlySet<string>;
}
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
    }[];
    bottom: string;
    footer: string;
    leftW: number;
}
export declare function buildFrame(data: KeifuData, view: View, selectedId: string | undefined, width?: number, height?: number, selectedRow?: number, opts?: TreeOptions, pre?: {
    lines: FrameLine[];
    order: string[];
}): Frame;
/** The full screen with the menu open, as plain text (no escape codes). */
export declare function renderMenuFrame(data: KeifuData, view: View, selectedId: string | undefined, cursor: number, width?: number, height?: number): string;
/** The full TUI screen as plain text (no escape codes) — used by tests and screenshots. */
export declare function renderFrame(data: KeifuData, view: View, selectedId: string | undefined, width?: number, height?: number): string;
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
export declare function runQuery(data: KeifuData, verb: QueryVerb, args: string[], json: boolean, width?: number): string;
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
export {};
