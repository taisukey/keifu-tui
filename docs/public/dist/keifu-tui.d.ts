#!/usr/bin/env node
import { type KeifuData, type KeifuNode, type View, type DiffStatus, type EdgeMark, type FrameLine, type TreeOptions, type QueryVerb } from "./keifu-core.js";
export * from "./keifu-core.js";
export declare const VERSION = "0.15.0";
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
/** Pane geometry shared by buildFrame and mouse hit-testing: one source,
 *  so a click can never land on a different row than the one drawn. */
export declare function frameGeometry(width?: number, height?: number): {
    leftW: number;
    rightW: number;
    bodyH: number;
    narrow: boolean;
};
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
}, detailTab?: DetailTab, scrollTop?: number): Frame;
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
    format?: "csv";
    selectOut?: string;
    query?: {
        verb: QueryVerb;
        args: string[];
        of?: string;
    };
    diff?: [string, string];
}
export declare function parseArgs(argv: string[]): Args;
export interface SelectionOut {
    schema: number;
    selected: string | null;
    node?: {
        id: string;
        label: string;
        kind?: string;
        group?: string;
        day?: number;
    };
}
/** Payload for a confirmed selection (node found) or a cancel / no
 *  selection (selected: null, no node). Pure. */
export declare function selectionPayload(data: KeifuData, selectedId: string | undefined): SelectionOut;
/** Pre-flight for --select-out, run before the TUI opens so a bad path
 *  fails by name up front, not after a whole browsing session.
 *  Throws a named Error; writes nothing. */
export declare function checkSelectOutPath(path: string): void;
/** Remove any pre-existing selection file at startup. Contract:
 *  no file = no selection yet. Without this, SIGKILL or a crash
 *  (where no cancel payload can be written) would leave a stale
 *  selection a reader could mistake for this run's. */
export declare function clearSelectOut(path: string): void;
/** Write the selection payload as one JSON line: tmp file in the same
 *  directory (O_EXCL, mode 600, unpredictable name), then rename over
 *  the target. A symlink at the target is refused, never followed. */
export declare function writeSelectionOut(path: string, data: KeifuData, selectedId: string | undefined): void;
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
export type UiEffect = "none" | "quit" | "cancel" | "import" | "splash";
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
    /** First visible body row. Wheel moves it without moving selection;
     *  selection moves pull it only as far as visibility requires. */
    scrollTop: number;
    /** Last row click (for double-click re-root); time comes via ctx.now. */
    lastClick: {
        row: number;
        at: number;
    } | undefined;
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
    /** Terminal size for scroll/click geometry; defaults 100x30. */
    viewport?: {
        width: number;
        height: number;
    };
    /** Clock for double-click detection; the shell passes Date.now(). */
    now?: number;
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
 *  buttons 64/65 and moves scrollTop only — selection stays put (0.12;
 *  it used to move the selection). A left-pane body click selects the
 *  row; a second click on the same row within 400ms re-roots, like
 *  Enter. Mouse never clears the status line. */
export declare const DOUBLE_CLICK_MS = 400;
export declare function stepMouse(s0: UiState, btn: number, x: number, y: number, ctx: UiCtx): UiState;
/** The faint context line under the frame in interactive mode: the
 * open file, the view, where the selection sits (row / total), the
 * selected node, and the keys that matter. Plain text — draw() dims
 * it when colour is on. Pure, so the wording, the follow-the-
 * selection behaviour and the fit to the terminal width are testable
 * without a terminal. */
export declare function contextFooterText(file: string, view: View, selRow: number, total: number, sel: KeifuNode | undefined, width: number): string;
