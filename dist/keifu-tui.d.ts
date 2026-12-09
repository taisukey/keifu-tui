#!/usr/bin/env node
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
export declare function renderTree(data: KeifuData): string;
export declare function renderList(data: KeifuData): string;
export declare function renderTimeline(data: KeifuData): string;
export declare function renderGraph(data: KeifuData): string;
export declare function render(data: KeifuData, view: View): string;
export declare function detail(data: KeifuData, node: KeifuNode): string;
export interface FrameLine {
    text: string;
    nodeId?: string;
}
/** View body as lines, each node line carrying its node id for selection. */
export declare function viewLines(data: KeifuData, view: View): FrameLine[];
/** Node ids in the order the current view presents them (selection order). */
export declare function viewOrder(data: KeifuData, view: View): string[];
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
}
export declare function buildFrame(data: KeifuData, view: View, selectedId: string | undefined, width?: number, height?: number): Frame;
/** The full TUI screen as plain text (no escape codes) — used by tests and screenshots. */
export declare function renderFrame(data: KeifuData, view: View, selectedId: string | undefined, width?: number, height?: number): string;
interface Args {
    file?: string;
    view: View;
    print: boolean;
    help: boolean;
}
export declare function parseArgs(argv: string[]): Args;
export declare function loadData(path: string): KeifuData;
export {};
