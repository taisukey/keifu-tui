#!/usr/bin/env node
/**
 * keifu-tui — the terminal layer for keifu.
 *
 * Reads a keifu data file (nodes / edges / events / dates JSON, or CSV;
 * the same grammar as @taisukey/keifu) and renders it in a terminal:
 *   tree     — hierarchy from the roots, following edges
 *   list     — nodes grouped by `group`
 *   timeline — nodes and events by `day`
 *   graph    — plain-text adjacency (parents / children per node)
 *
 * The data/query engine lives in keifu-core.ts (the ./core subpath);
 * this file is the terminal shell over it and re-exports the core API.
 * Zero runtime dependencies. Interactive when stdout is a TTY,
 * plain print otherwise (pipe- and agent-friendly).
 */
import { openSync, fsyncSync, realpathSync, lstatSync, writeSync, closeSync, renameSync, unlinkSync, accessSync, constants as fsConstants } from "node:fs";
import { dirname, basename, join as joinPath } from "node:path";
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import { ReadStream } from "node:tty";
import {
  VIEWS, QUERY_VERBS, QUERY_ARITY, SCHEMA_VERSION,
  label, edgeSuffix, fit, strWidth, charWidth,
  treeLines, listLines, timelineLines, graphLines, render, detail,
  qtyRollup, whereUsed, totalFromRoots, missingAbove, missingInRollup,
  loadData, validate, formatProblems, runQuery, runDiff,
  diffData, diffIsEmpty, mergeDiff,
  type KeifuData, type KeifuNode, type View, type DiffStatus,
  type EdgeMark, type FrameLine, type TreeOptions, type QueryVerb,
} from "./keifu-core.js";

export * from "./keifu-core.js";

export const VERSION = "0.16.0";

const visLen = (s: string) => strWidth(s);

// ---------- right-pane tabs: detail / needs / used-by (0.10.0) ----------
// The BOM questions, in the pane: what one unit needs (qty roll-up,
// biggest first) and who uses this part (direct parents + the total
// arriving from the roots). Memoised per data object + node, so moving
// the selection back and forth does not recompute roll-ups.

export type DetailTab = "detail" | "needs" | "used-by";
export const DETAIL_TABS: DetailTab[] = ["detail", "needs", "used-by"];
const NEEDS_CAP = 12;
const tabCache = new WeakMap<KeifuData, Map<string, string[]>>();
const tabCacheDiff = new WeakMap<KeifuData, WeakMap<ReadonlyMap<string, DiffStatus>, Map<string, string[]>>>();

export function detailTabLines(data: KeifuData, node: KeifuNode, tab: DetailTab, marks?: ReadonlyMap<string, DiffStatus>): string[] {
  if (tab === "detail") return detail(data, node).split("\n");
  // Cache by marks identity, not a ":diff" flag: two different removed
  // sets over the same data used to return the first set's lines.
  let cache: Map<string, string[]>;
  if (marks) {
    let byMarks = tabCacheDiff.get(data);
    if (!byMarks) { byMarks = new WeakMap(); tabCacheDiff.set(data, byMarks); }
    cache = byMarks.get(marks) ?? new Map();
    byMarks.set(marks, cache);
  } else {
    cache = tabCache.get(data) ?? new Map();
    tabCache.set(data, cache);
  }
  const key = `${tab}:${node.id}`;
  const hit = cache.get(key);
  if (hit) return hit;
  // Diff mode: quantities count the new side only. Removed parts are
  // listed separately, never silently included in a total.
  const removed = marks ? new Set([...marks].filter(([, s]) => s === "removed").map(([id]) => id)) : undefined;
  const live: KeifuData = removed
    ? { nodes: data.nodes.filter((n) => !removed.has(n.id)),
        edges: data.edges.filter((e) => !removed.has(e.from) && !removed.has(e.to)) }
    : data;
  let lines: string[];
  try {
  if (tab === "needs") {
    const roll = (removed?.has(node.id) ? [] : qtyRollup(live, node.id))
      .sort((a, b) => b.qty - a.qty || a.id.localeCompare(b.id));
    lines = [`one ${node.id} (${node.label}) needs:`];
    if (!roll.length) lines.push("  (nothing below — a leaf part)");
    for (const r of roll.slice(0, NEEDS_CAP)) lines.push(`  ${r.id} (${r.label}) ×${r.qty}${r.missing ? " + ?" : ""}`);
    if (roll.length > NEEDS_CAP) lines.push(`  … and ${roll.length - NEEDS_CAP} more (${roll.length} kinds in total)`);
    else if (roll.length) lines.push(`  ${roll.length} kind${roll.length === 1 ? "" : "s"} in total`);
    const missBelow = removed?.has(node.id) ? 0 : missingInRollup(live, node.id);
    if (missBelow) lines.push(`  missing qty on ${missBelow} edge${missBelow === 1 ? "" : "s"} below: ×n + ? is the known part only`);
    if (removed?.size) {
      const gone = qtyRollup(data, node.id).filter((r) => removed.has(r.id));
      if (gone.length) {
        lines.push("  removed (not counted):");
        for (const r of gone.slice(0, NEEDS_CAP)) lines.push(`  - ${r.id} (${r.label}) ×${r.qty}`);
      }
    }
  } else {
    const used = whereUsed(data, node.id);
    lines = [`${node.id} (${node.label}) is used by:`];
    if (!used.length) lines.push("  (no parents — a root)");
    for (const u of used.slice(0, NEEDS_CAP))
      lines.push(`  ${removed?.has(u.id) ? "- " : ""}← ${u.id} (${u.label})${u.missing ? ` ×? (${u.missing})` : u.qty !== undefined ? ` ×${u.qty}` : ""}`);
    if (used.length > NEEDS_CAP) lines.push(`  … and ${used.length - NEEDS_CAP} more (${used.length} direct users)`);
    // Total arriving from the roots: one unit of each root, summed,
    // removed parts excluded in diff mode.
    const total = removed?.has(node.id) ? 0 : totalFromRoots(live, node.id);
    const missAbove = removed?.has(node.id) ? 0 : missingAbove(live, node.id);
    lines.push(`  total from roots: ×${total}${missAbove ? " + ? (missing qty above; known part only)" : ""}${removed?.has(node.id) ? " (removed)" : ""}`);
  }
  } catch (e) {
    // A qty overflow is data the pane can name, not a reason to die.
    lines = [`${node.id} (${node.label})`, `  (${(e as Error).message})`];
  }
  cache.set(key, lines);
  return lines;
}

// ---------- TUI frame (paned, OpenCode-style layout) ----------

/** View body as lines, each node line carrying its node id for selection. */
export function viewLines(data: KeifuData, view: View, opts: TreeOptions = {}): FrameLine[] {
  switch (view) {
    case "tree": { const ls = treeLines(data, opts); return ls.length ? ls : data.nodes.map((n) => ({ text: label(n), nodeId: n.id })); }
    case "list": return listLines(data);
    case "timeline": return timelineLines(data);
    case "graph": return graphLines(data);
  }
}

/** Node ids in the order the current view presents them (selection order). */
export function orderFromLines(lines: FrameLine[]): string[] {
  const seen = new Set<string>();
  const order: string[] = [];
  for (const l of lines) if (l.nodeId && !seen.has(l.nodeId)) { seen.add(l.nodeId); order.push(l.nodeId); }
  return order;
}

export function viewOrder(data: KeifuData, view: View, opts: TreeOptions = {}): string[] {
  return orderFromLines(viewLines(data, view, opts));
}

export interface NavState { rootId?: string; reverse: boolean }

/** Selection after a navigation change: keep the selected node if it is
 *  still visible, else the first node row. Row and id always agree. */
export function navTarget(lines: FrameLine[], selectedId: string | undefined): { selRow: number; selectedId: string | undefined } {
  let i = lines.findIndex((l) => l.nodeId === selectedId);
  if (i < 0) i = lines.findIndex((l) => l.nodeId);
  const selRow = Math.max(0, i);
  return { selRow, selectedId: lines[selRow]?.nodeId };
}

/** Linear trailing-whitespace trim. The regex form (/\\s+$/, /…? *$/)
 *  is polynomial on long space runs (CodeQL js/polynomial-redos). */
function rstripWs(s: string): string {
  let end = s.length;
  while (end > 0) {
    const c = s.charCodeAt(end - 1);
    if (c !== 32 && (c < 9 || c > 13) && c !== 160 && c !== 12288) break;
    end--;
  }
  return end === s.length ? s : s.slice(0, end);
}

function wrap(s: string, w: number): string[] {
  // Leading indent is structure (detail lists); keep it on every line.
  const indent = /^ */.exec(s)![0];
  if (indent && indent.length < w)
    return wrap(s.slice(indent.length), w - indent.length).map((l) => indent + l);
  const out: string[] = [];
  let cur = "";
  for (const word of s.split(" ")) {
    if (visLen(cur) + visLen(word) + 1 > w && cur) { out.push(cur); cur = word; }
    else cur = cur ? cur + " " + word : word;
    while (visLen(cur) > w) { let head = rstripWs(fit(cur, w)); if (head.endsWith("…")) head = head.slice(0, -1); out.push(head); cur = [...cur].slice([...head].length).join(""); }
  }
  if (cur || !out.length) out.push(cur);
  return out;
}

/** Pane geometry shared by buildFrame and mouse hit-testing: one source,
 *  so a click can never land on a different row than the one drawn. */
export function frameGeometry(width = 100, height = 30): { leftW: number; rightW: number; bodyH: number; narrow: boolean } {
  const w = Math.max(24, width);
  const narrow = w < 56;
  const leftW = narrow ? w - 2 : Math.floor((w - 3) * 0.58);
  return { leftW, rightW: narrow ? 0 : w - 3 - leftW, bodyH: Math.max(3, height - 5), narrow };
}

export interface Frame { header: string; top: string; rows: { left: string; right: string; selected: boolean; status?: DiffStatus }[]; bottom: string; footer: string; leftW: number }

export function buildFrame(data: KeifuData, view: View, selectedId: string | undefined, width = 100, height = 30, selectedRow?: number, opts: TreeOptions = {}, pre?: { lines: FrameLine[]; order: string[] }, detailTab: DetailTab = "detail", scrollTop?: number): Frame {
  const w = Math.max(24, width);
  const { leftW, rightW, bodyH, narrow } = frameGeometry(width, height);
  const lines = pre?.lines ?? viewLines(data, view, opts);
  const order = pre?.order ?? orderFromLines(lines);
  const selIdx = selectedRow !== undefined && lines[selectedRow]?.nodeId ? selectedRow : Math.max(0, lines.findIndex((l) => l.nodeId === selectedId));
  // scrollTop is state (wheel/click, 0.12): when given it wins over the
  // selection-derived window, clamped to the lines that exist. The
  // selection may sit off-screen after a wheel scroll; that is the point.
  let start = 0;
  if (scrollTop !== undefined) start = Math.min(Math.max(0, scrollTop), Math.max(0, lines.length - bodyH));
  else if (selIdx >= bodyH) start = selIdx - bodyH + 1;
  const visible = lines.slice(start, start + bodyH);
  const node = data.nodes.find((n) => n.id === selectedId) ?? data.nodes[0];
  const tabHead = DETAIL_TABS.map((t) => (t === detailTab ? `[${t}]` : ` ${t} `)).join(" ");
  const detailLines = !narrow && node
    ? [tabHead, ...detailTabLines(data, node, detailTab, opts.marks).flatMap((l) => wrap(l.trimEnd(), rightW - 2))]
    : [];
  const tabs = VIEWS.map((v) => (v === view ? `[${v}]` : ` ${v} `)).join(" ");
  const counts = `${data.nodes.length} nodes / ${data.edges.length} edges`;
  const header = fit(` ●─◉  ${tabs}`, w - visLen(counts) - 1) + " " + counts;
  const top = `┌ ${fit(view + " ", leftW - 2)}┬ ${fit("detail ", rightW - 2)}┐`.slice(0, w);
  const topBuilt = narrow ? "┌" + "─".repeat(leftW) + "┐" : "┌" + "─".repeat(leftW) + "┬" + "─".repeat(rightW) + "┐";
  void top;
  const rows = Array.from({ length: bodyH }, (_, i) => {
    const l = visible[i];
    const r = detailLines[i] ?? "";
    return { left: fit(l ? " " + (l.text.length > leftW * 3 ? l.text.slice(0, leftW * 3) : l.text) : "", leftW), right: narrow ? "" : fit(r ? " " + r : "", rightW), selected: start + i === selIdx && !!l?.nodeId, ...(l?.status ? { status: l.status } : {}) };
  });
  const bottom = narrow ? "└" + "─".repeat(leftW) + "┘" : "└" + "─".repeat(leftW) + "┴" + "─".repeat(rightW) + "┘";
  const pos = selectedId ? `${order.indexOf(selectedId) + 1}/${order.length}` : "";
  const keys = opts.marks ? ` ↑↓/jk · c/C change · Tab · / search · Enter root · u where-used · z fold · [ ] pane · q quit`
    : ` ↑↓/jk · Tab · / search · Enter root · u where-used · z fold · [ ] pane · q quit`;
  const footer = fit(keys, Math.max(0, w - visLen(pos) - 1)) + " " + pos;
  return { header, top: topBuilt, rows, bottom, footer, leftW };
}


/** The full screen with the menu open, as plain text (no escape codes). */
export function renderMenuFrame(data: KeifuData, view: View, selectedId: string | undefined, cursor: number, width = 100, height = 30): string {
  const f = buildFrame(data, view, selectedId, width, height);
  const lines = [f.header, f.top, ...f.rows.map((r) => r.right ? `│${r.left}│${r.right}│` : `│${r.left}│`), f.bottom, f.footer];
  const padded = menuLines(cursor).map((l) => l + " ".repeat(Math.max(0, f.leftW - MENU_W)));
  return overlayLines(lines, padded, 1, 1).join("\n");
}

/** The full TUI screen as plain text (no escape codes) — used by tests and screenshots. */
export function renderFrame(data: KeifuData, view: View, selectedId: string | undefined, width = 100, height = 30, detailTab: DetailTab = "detail", opts: TreeOptions = {}): string {
  const f = buildFrame(data, view, selectedId, width, height, undefined, opts, undefined, detailTab);
  return [f.header, f.top, ...f.rows.map((r) => r.right ? `│${r.left}│${r.right}│` : `│${r.left}│`), f.bottom, f.footer].join("\n");
}

// ---------- splash (experiment 4: startup logo animation) ----------

const LOGO = [
  "┌────────────────────────┐",
  "│   ●                    │",
  "│   │                    │",
  "│   ●────── ◉            │",
  "│   │                    │",
  "│   ●                ▮   │",
  "└────────────────────────┘",
];
const SPLASH_TITLE = "k e i f u - t u i";
export const SPLASH_STEPS = 8;

/** One splash frame as plain text lines (accent node is ◉; the interactive
 *  shell colours it). Lines reveal top-down; the title types in at the end. */
export function splashFrame(step: number, width = 96, height = 26): string[] {
  const s = Math.max(0, Math.min(SPLASH_STEPS - 1, step));
  const reveal = Math.min(LOGO.length, 1 + Math.floor((s / (SPLASH_STEPS - 1)) * LOGO.length));
  const lines: string[] = [...LOGO.slice(0, reveal)];
  if (s >= SPLASH_STEPS - 2) {
    const n = s === SPLASH_STEPS - 1 ? SPLASH_TITLE.length : Math.floor(SPLASH_TITLE.length / 2);
    lines.push("", "  " + SPLASH_TITLE.slice(0, n));
  }
  const logoW = Math.max(...LOGO.map((l) => strWidth(l)));
  const padX = " ".repeat(Math.max(0, Math.floor((width - logoW) / 2)));
  const padTop = Math.max(0, Math.floor((height - lines.length) / 2));
  return [
    ...Array.from({ length: padTop }, () => ""),
    ...lines.map((l) => padX + l),
  ];
}

/** Shell completion script (bash / zsh / fish), printed by --completions. */
export function completions(shell: string): string {
  const flags = "--print --json --no-splash --view --query --of --format --diff --exit-code --theme --select-out --completions --help --version";
  const verbs = QUERY_VERBS.join(" ");
  if (shell === "bash") return [
    "_keifu_tui() {",
    "  local cur prev; cur=${COMP_WORDS[COMP_CWORD]}; prev=${COMP_WORDS[COMP_CWORD-1]}",
    `  case $prev in --view) COMPREPLY=($(compgen -W "tree list timeline graph" -- $cur));;`,
    `    --query) COMPREPLY=($(compgen -W "${verbs}" -- $cur));;`,
    `    --completions) COMPREPLY=($(compgen -W "bash zsh fish" -- $cur));;`,
    `--theme) COMPREPLY=($(compgen -W "hc" -- $cur));;`,
    `    --select-out) COMPREPLY=($(compgen -f -- $cur));;`,
    `    --format) COMPREPLY=($(compgen -W "csv" -- $cur));;`,
    `    *) COMPREPLY=($(compgen -W "${flags}" -- $cur) $(compgen -f -X '!*.@(json|csv)' -- $cur));; esac`,
    "}",
    "complete -F _keifu_tui keifu-tui",
  ].join("\n");
  if (shell === "zsh") return [
    "#compdef keifu-tui",
    "_arguments \\",
    "  '--print[plain text output]' '--json[JSON output]' '--no-splash[skip splash]' \\",
    "  '--view[view]:view:(tree list timeline graph)' \\",
    "  '--query[query verb]:verb:(" + verbs + ")' \\",
    "  '--diff[compare two files]:a:_files -g *.(json|csv)' '--exit-code[diff exits 1 on differences]' \\",
    "  '--theme[theme]:theme:(hc)' '--of[part for qty]:part:' '--format[output format]:format:(csv)' \\",
    "  '--select-out[write selected node JSON on quit]:file:_files' \\",
    "  '--completions[shell completions]:shell:(bash zsh fish)' '--help[help]' '--version[version]' \\",
    "  '*:data file:_files -g *.(json|csv)'",
  ].join("\n");
  return [
    "complete -c keifu-tui -l print -d 'plain text output'",
    "complete -c keifu-tui -l json -d 'JSON output'",
    "complete -c keifu-tui -l no-splash -d 'skip splash'",
    "complete -c keifu-tui -l view -xa 'tree list timeline graph'",
    `complete -c keifu-tui -l query -xa '${verbs}'`,
    "complete -c keifu-tui -l diff -rF",
    "complete -c keifu-tui -l exit-code -d 'diff exits 1 on differences'",
    "complete -c keifu-tui -l theme -xa 'hc'",
    "complete -c keifu-tui -l select-out -rF",
    "complete -c keifu-tui -l of -r",
    "complete -c keifu-tui -l format -xa 'csv'",
    "complete -c keifu-tui -l completions -xa 'bash zsh fish'",
    "complete -c keifu-tui -l help",
    "complete -c keifu-tui -l version",
  ].join("\n");
}

interface Args { file?: string; view: View; print: boolean; help: boolean; version: boolean; splash: boolean; json: boolean; exitCode: boolean; theme?: string; completions?: string; format?: "csv"; selectOut?: string; query?: { verb: QueryVerb; args: string[]; of?: string }; diff?: [string, string] }
export function parseArgs(argv: string[]): Args {
  const args: Args = { view: "tree", print: false, help: false, version: false, splash: true, json: false, exitCode: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "-h" || a === "--help") args.help = true;
    else if (a === "-v" || a === "--version") args.version = true;
    else if (a === "--print") args.print = true;
    else if (a === "--json") args.json = true;
    else if (a === "--query") {
      if (args.query) throw new Error("--query given twice");
      const verb = argv[++i] as QueryVerb;
      if (!QUERY_VERBS.includes(verb)) throw new Error(`unknown query verb: ${String(verb)} (use ${QUERY_VERBS.join(" | ")})`);
      const need = QUERY_ARITY[verb];
      const qargs = argv.slice(i + 1, i + 1 + need);
      if (qargs.length < need || qargs.some((x) => x.startsWith("--"))) throw new Error(`--query ${verb} needs ${need} argument(s)`);
      args.query = { verb, args: qargs };
      i += need;
      if (argv[i + 1] === "--of") {
        if (verb !== "qty") throw new Error("--of only goes with --query qty <root> --of <part>");
        const part = argv[i + 2];
        if (!part || part.startsWith("--")) throw new Error("--of needs a part id: --query qty <root> --of <part>");
        args.query.of = part;
        i += 2;
      }
    }
    else if (a === "--diff") {
      if (args.diff) throw new Error("--diff given twice");
      const [fa, fb] = [argv[i + 1], argv[i + 2]];
      if (!fa || !fb || fa.startsWith("--") || fb.startsWith("--")) throw new Error("--diff needs two files: --diff <a.json> <b.json>");
      args.diff = [fa, fb];
      i += 2;
    }
    else if (a === "--no-splash") args.splash = false;
    else if (a === "--theme" || a.startsWith("--theme=")) {
      const v = a === "--theme" ? argv[++i] : a.slice(8);
      // --theme used to swallow the next flag ("--theme --print" set the
      // theme to "--print") and unknown themes were silently ignored.
      if (!v || v.startsWith("--")) throw new Error("--theme needs a value: --theme hc");
      if (v !== "hc") throw new Error(`unknown theme: ${v} (use hc)`);
      args.theme = v;
    }
    else if (a === "--exit-code") args.exitCode = true;
    else if (a === "--select-out" || a.startsWith("--select-out=")) {
      if (args.selectOut) throw new Error("--select-out given twice");
      const v = a === "--select-out" ? argv[++i] : a.slice(13);
      if (!v || v.startsWith("--")) throw new Error("--select-out needs a file: --select-out <file>");
      args.selectOut = v;
    }
    else if (a === "--format" || a.startsWith("--format=")) {
      if (args.format) throw new Error("--format given twice");
      const v = a === "--format" ? argv[++i] : a.slice(9);
      if (!v || v.startsWith("--")) throw new Error("--format needs a value: --format csv");
      if (v !== "csv") throw new Error(`unknown format: ${v} (use csv)`);
      args.format = v;
    }
    else if (a === "--completions") {
      const shell = argv[++i];
      if (!shell || !["bash", "zsh", "fish"].includes(shell)) throw new Error("--completions needs bash | zsh | fish");
      args.completions = shell;
    }
    else if (a === "--view") {
      const v = argv[++i] as View;
      if (!VIEWS.includes(v)) throw new Error(`unknown view: ${String(v)} (use ${VIEWS.join(" | ")})`);
      args.view = v;
    } else if (a.startsWith("--view=")) {
      const v = a.slice(7) as View;
      if (!VIEWS.includes(v)) throw new Error(`unknown view: ${v} (use ${VIEWS.join(" | ")})`);
      args.view = v;
    } else if ((a === "-" || !a.startsWith("-")) && !args.file) args.file = a;
    else throw new Error(`unknown argument: ${a}`);
  }
  if (args.diff && args.file) throw new Error("--diff takes its two files; do not also give a data file");
  if (args.diff && args.query) throw new Error("--diff and --query cannot be combined");
  if (args.exitCode && !args.diff) throw new Error("--exit-code only goes with --diff");
  if (args.format && args.json) throw new Error("--format csv and --json cannot be combined; pick one output shape");
  if (args.format && !(args.query?.verb === "qty"))
    throw new Error("--format csv only goes with --query qty <id> [--of <part>]");
  if (args.selectOut && (args.query || args.print || args.json || args.diff || args.version || args.help || args.completions))
    throw new Error("--select-out only goes with the interactive TUI (not --query/--print/--json/--diff/--version/--help/--completions)");
  return args;
}

const HELP = `keifu-tui — the terminal layer for keifu

Non-interactive use (scripts, CI, pipes) — read-only, no TTY needed:
  keifu-tui <data.json> --print [--view tree|list|timeline|graph] [--json]
    Print one view as plain text and exit. --json shapes the output
    as JSON instead. Without a TTY this is what happens anyway:
    the TUI never starts and the view is printed.
  keifu-tui <data.json> --query <verb> [args] [--json]
    verbs: ancestors <id> | descendants <id> | path <id> <id> | node <id>
           search <term> | roots | leaves | stats
           where-used <id> | qty <id> [--of <part>]
             (direct users / quantity roll-up / one part's count)
    Queries are read-only.
    qty also takes --format csv (id,label,qty; every row, for sheets);
    --format csv and --json cannot be combined.
  keifu-tui --diff <a.json> <b.json> [--json] [--exit-code] [--print]
    Show added / removed / changed nodes and edges. Read-only.
    Nodes and edges only: events/dates changes (and meta beyond
    code/note/role) are not shown.
    In a terminal it opens the merged tree with + / - / ~ marks;
    piped, it prints a summary list instead. --print shows the
    marked tree as plain text either way.
    --exit-code makes --diff exit 1 when there are differences.
  Use - as the file to read from stdin:  cat bom.json | keifu-tui - --print
  Output to a pipe carries no colour codes, with or without NO_COLOR;
  NO_COLOR and TERM=dumb also keep terminal output plain.
  Exit codes: 0 ok · 1 data or query error · 2 usage error.
    --diff exits 0 when the comparison ran, differences or not
    (unless --exit-code is given).

Interactive use:
  keifu-tui <data.json> [--view tree|list|timeline|graph] [--no-splash]
    Open the TUI in a terminal. Without a TTY it behaves as --print.
  keifu-tui <data.json> --select-out <file>
    Interactive only. On quit (q / menu Quit) the selected node is
    written to <file> as one line of JSON, mode 600, atomically:
    {"schema":1,"selected":"<id>","node":{"id":...,"label":...}}.
    Ctrl-C (cancel) writes {"schema":1,"selected":null} instead, so a
    stale selection is never mistaken for a fresh one. At startup any
    existing <file> is removed: no file means no selection yet, even
    after SIGKILL or a crash. Exit codes: quit 0, cancel 130
    (128+SIGINT; SIGTERM 143, SIGHUP 129). Combining it
    with --query/--print/--json/--diff is a usage error. A symlink at
    <file> is refused by name, never followed.
  keifu-tui --completions bash|zsh|fish
    Print a shell completion script.
  keifu-tui --version
    Print the version.

  --theme hc (or KEIFU_THEME=hc) is the one high-contrast theme:
  white on black, yellow as the only accent. NO_COLOR wins over it.
  Malformed data (duplicate ids, dangling edges, cycles) is reported
  by name and nothing is drawn.

Keys (interactive TUI):
  Tab / 1-4   switch view      ↑↓ / j k   move selection
  PgUp / PgDn jump 10          g / G      top / bottom
  m / click ●─◉  menu          i          import file (JSON/CSV)
  /           search           n          next match
  Enter       re-root here     Backspace  back to all roots
  u           where-used tree  z / Space  fold / unfold
  c / C       next / prev change (diff mode)  click row  select
  double-click  re-root here   wheel      scroll (selection stays)
  [ / ]       right pane: detail / needs / used-by
  s           replay splash    h          help
  q           quit

Data: the keifu grammar — { grammar?, nodes, edges, events?, dates? } JSON,
  or CSV (header id,label,kind,group,day,parent,qty,code,note).
  qty must not be negative (zero is allowed); duplicate edges are
  kept as written and each one counts in quantity roll-ups.
Same file as @taisukey/keifu. Zero runtime dependencies.`;

// ---------- selection-out port (0.13.0) ----------
// The round-trip port: the interactive screen hands its selection back
// as a file, so a host (herdr pane, agent) can read what was chosen.
// q / menu Quit confirms the selection; Ctrl-C cancels and writes an
// explicit null, overwriting any stale selection from an earlier run.

export interface SelectionOut {
  schema: number;
  selected: string | null;
  node?: { id: string; label: string; kind?: string; group?: string; day?: number };
}

/** Payload for a confirmed selection (node found) or a cancel / no
 *  selection (selected: null, no node). Pure. */
export function selectionPayload(data: KeifuData, selectedId: string | undefined): SelectionOut {
  const node = selectedId ? data.nodes.find((n) => n.id === selectedId) : undefined;
  if (!node) return { schema: SCHEMA_VERSION, selected: null };
  return {
    schema: SCHEMA_VERSION,
    selected: node.id,
    node: {
      id: node.id, label: node.label,
      ...(node.kind !== undefined ? { kind: node.kind } : {}),
      ...(node.group !== undefined ? { group: node.group } : {}),
      ...(node.day !== undefined ? { day: node.day } : {}),
    },
  };
}

/** Pre-flight for --select-out, run before the TUI opens so a bad path
 *  fails by name up front, not after a whole browsing session.
 *  Throws a named Error; writes nothing. */
export function checkSelectOutPath(path: string): void {
  let st;
  try { st = lstatSync(path); } catch { st = undefined; }
  if (st?.isSymbolicLink())
    throw new Error(`--select-out refuses a symlink: ${path} (point it at a plain file)`);
  if (st && !st.isFile())
    throw new Error(`--select-out target is not a plain file: ${path} (devices such as /dev/null are refused; the contract needs a real file)`);
  const dir = dirname(path) || ".";
  try { accessSync(dir, fsConstants.W_OK); }
  catch { throw new Error(`--select-out directory is not writable: ${dir}`); }
}

/** Remove any pre-existing selection file at startup. Contract:
 *  no file = no selection yet. Without this, SIGKILL or a crash
 *  (where no cancel payload can be written) would leave a stale
 *  selection a reader could mistake for this run's. */
export function clearSelectOut(path: string): void {
  checkSelectOutPath(path);
  try { unlinkSync(path); }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT")
      throw new Error(`cannot clear --select-out ${path}: ${(e as Error).message}`);
  }
}

/** Write the selection payload as one JSON line: tmp file in the same
 *  directory (O_EXCL, mode 600, unpredictable name), then rename over
 *  the target. A symlink at the target is refused, never followed. */
export function writeSelectionOut(path: string, data: KeifuData, selectedId: string | undefined): void {
  checkSelectOutPath(path);
  const line = JSON.stringify(selectionPayload(data, selectedId)) + "\n";
  const dir = dirname(path) || ".";
  const tmp = joinPath(dir, `.${basename(path)}.keifu-${randomBytes(6).toString("hex")}.tmp`);
  let fd: number | undefined;
  try {
    fd = openSync(tmp, "wx", 0o600);
    writeSync(fd, line);
    fsyncSync(fd);
    closeSync(fd); fd = undefined;
    // Re-check right before rename: a symlink swapped in since the
    // first check must still be refused, never followed (TOCTOU).
    checkSelectOutPath(path);
    renameSync(tmp, path);
  } catch (e) {
    if (fd !== undefined) try { closeSync(fd); } catch { /* already closed */ }
    try { unlinkSync(tmp); } catch { /* tmp may not exist */ }
    throw new Error(`cannot write --select-out ${path}: ${(e as Error).message}`);
  }
}

// ---------- menu (experiment 5: Finder-style menu on the mini mark) ----------

export interface MenuItem { id: string; label: string; shortcut?: string; separator?: boolean }
export const MENU_ITEMS: MenuItem[] = [
  { id: "import", label: "Import file…", shortcut: "i" },
  { id: "sep", label: "", separator: true },
  { id: "view:tree", label: "Tree view", shortcut: "1" },
  { id: "view:list", label: "List view", shortcut: "2" },
  { id: "view:timeline", label: "Timeline view", shortcut: "3" },
  { id: "view:graph", label: "Graph view", shortcut: "4" },
  { id: "sep", label: "", separator: true },
  { id: "splash", label: "Replay splash", shortcut: "s" },
  { id: "help", label: "Help", shortcut: "h" },
  { id: "sep", label: "", separator: true },
  { id: "quit", label: "Quit", shortcut: "q" },
];
export const MENU_W = 34;
export function menuSelectable(): number[] {
  return MENU_ITEMS.map((m, i) => (m.separator ? -1 : i)).filter((i) => i >= 0);
}
/** The dropdown box as plain text lines; `cursor` is an index into MENU_ITEMS. */
export function menuLines(cursor: number): string[] {
  const inner = MENU_W - 2;
  const lines = ["┌" + "─".repeat(inner) + "┐"];
  for (let i = 0; i < MENU_ITEMS.length; i++) {
    const m = MENU_ITEMS[i]!;
    if (m.separator) { lines.push("├" + "─".repeat(inner) + "┤"); continue; }
    const mark = i === cursor ? "▸ " : "  ";
    const sc = m.shortcut ? `[${m.shortcut}]` : "";
    const body = fit(` ${mark}${m.label}`, inner - strWidth(sc) - 1) + sc + " ";
    lines.push("│" + body + "│");
  }
  lines.push("└" + "─".repeat(inner) + "┘");
  return lines;
}
/** Item index for a 0-based line inside the menu box, or -1. */
export function menuItemAtLine(line: number): number {
  const idx = line - 1;
  if (idx < 0 || idx >= MENU_ITEMS.length) return -1;
  return MENU_ITEMS[idx]!.separator ? -1 : idx;
}
export const HELP_LINES = [
  "┌ Help ──────────────────────────────┐",
  "│  up/down, j k    move selection    │",
  "│  Tab, 1-4        switch view       │",
  "│  PgUp / PgDn     jump 10           │",
  "│  g / G           top / bottom      │",
  "│  i               import file       │",
  "│  / search, n     next match        │",
  "│  Enter / Bksp    re-root / back    │",
  "│  u               where-used tree   │",
  "│  z / Space       fold / unfold     │",
  "│  [ / ]           detail/needs/used │",
  "│  m, click mark   open the menu     │",
  "│  s               replay splash     │",
  "│  click / dbl     select / re-root  │",
  "│  wheel           scroll rows       │",
  "│  c / C           change jump(diff) │",
  "│  q               quit              │",
  "│  (any key closes this help)        │",
  "└────────────────────────────────────┘",
];
/** Splice `patch` into `line` at display column `start` (width-aware). */
export function spliceCols(line: string, start: number, patch: string): string {
  let col = 0; let head = "";
  const chars = [...line];
  let i = 0;
  while (i < chars.length && col < start) {
    const cw = charWidth(chars[i]!.codePointAt(0)!);
    if (col + cw > start) break;
    head += chars[i]; col += cw; i++;
  }
  head += " ".repeat(start - col);
  const patchW = strWidth(patch);
  let tail2 = ""; let cur = 0;
  for (const ch of chars) {
    const cw = charWidth(ch.codePointAt(0)!);
    if (cur >= start + patchW) tail2 += ch;
    cur += cw;
  }
  const totalW = Math.max(strWidth(line), start + patchW);
  const result = head + patch + tail2;
  return result + " ".repeat(Math.max(0, totalW - strWidth(result)));
}
export function overlayLines(screen: string[], overlay: string[], top: number, left: number): string[] {
  const out = [...screen];
  overlay.forEach((line, i) => {
    const t = top + i;
    if (t < 0 || t >= out.length) return;
    out[t] = rstripWs(spliceCols(out[t]!, left, line));
  });
  return out;
}

// ---------- interactive: pure reducer + thin IO shell (0.9.0) ----------
//
// All UI state transitions live in step()/stepMouse(), pure functions of
// (state, key, data). interactive() below only does terminal IO: setup,
// restore, key tokenizing, drawing, splash timing, and executing the
// effects the reducer returns as data (quit / import / splash). The
// property test drives step() with random key sequences and asserts the
// selection invariant after every step — the class of bug (row/id desync
// after u / Backspace) that no PTY test was covering.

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
  lastClick: { row: number; at: number } | undefined;
  effect: UiEffect;
  /** Set when effect is "import": the path the shell should load. */
  importPath: string | undefined;
}

/** Lines/order/rows for one view shape. The shell caches this across
 *  keystrokes (100k nodes: rebuilding per key was ~18s/frame); the
 *  reducer accepts it via ctx and recomputes only when the shape key
 *  no longer matches the state. */
export interface UiModel { key: string; lines: FrameLine[]; order: string[]; rows: number[] }
export interface UiCtx {
  data: KeifuData; model?: UiModel;
  /** Terminal size for scroll/click geometry; defaults 100x30. */
  viewport?: { width: number; height: number };
  /** Clock for double-click detection; the shell passes Date.now(). */
  now?: number;
}

const treeOptsOf = (s: UiState): TreeOptions => ({
  rootId: s.rootId, reverse: s.reverse,
  folded: s.reverse ? s.foldedReverse : s.foldedForward,
  marks: s.diffMarks, edgeMarks: s.diffEdgeMarks,
});
const modelKeyOf = (s: UiState): string => `${s.view}|${s.rootId ?? ""}|${s.reverse}|${s.foldVersion}|${s.diffMarks ? "diff" : ""}`;

// Single-entry cache keyed by identity (data + the state fields that
// shape the lines). Navigation keys build the new model inside the
// reducer; the shell's ctx() then asks again — same tuple, same model,
// no second 100k-node build. Identity, not the string key: a key that
// forgot a field must not make this cache lie (the differential test
// holds the string key honest).
let modelMemo: { data: KeifuData; view: View; rootId: string | undefined; reverse: boolean;
  foldedForward: ReadonlySet<string>; foldedReverse: ReadonlySet<string>;
  diffMarks: UiState["diffMarks"]; diffEdgeMarks: UiState["diffEdgeMarks"]; model: UiModel } | undefined;

export function viewModel(data: KeifuData, s: UiState): UiModel {
  const m = modelMemo;
  if (m && m.data === data && m.view === s.view && m.rootId === s.rootId && m.reverse === s.reverse &&
      m.foldedForward === s.foldedForward && m.foldedReverse === s.foldedReverse &&
      m.diffMarks === s.diffMarks && m.diffEdgeMarks === s.diffEdgeMarks)
    return m.model;
  const lines = viewLines(data, s.view, treeOptsOf(s));
  const rows = lines.map((l, i) => (l.nodeId ? i : -1)).filter((i) => i >= 0);
  const model: UiModel = { key: modelKeyOf(s), lines, order: orderFromLines(lines), rows };
  modelMemo = { data, view: s.view, rootId: s.rootId, reverse: s.reverse,
    foldedForward: s.foldedForward, foldedReverse: s.foldedReverse,
    diffMarks: s.diffMarks, diffEdgeMarks: s.diffEdgeMarks, model };
  return model;
}
function modelFor(s: UiState, ctx: UiCtx): UiModel {
  return ctx.model && ctx.model.key === modelKeyOf(s) ? ctx.model : viewModel(ctx.data, s);
}

export function initialUiState(data: KeifuData, view: View, diffMarks?: ReadonlyMap<string, DiffStatus>, diffEdgeMarks?: ReadonlyMap<string, EdgeMark>): UiState {
  const s: UiState = {
    view, selRow: 0, selectedId: undefined, rootId: undefined, reverse: false,
    navStack: [], foldedForward: new Set(), foldedReverse: new Set(), foldVersion: 0, mode: "main", menuCursor: 0,
    promptText: "", searchTerm: "", status: "", detailTab: "detail", diffMarks, diffEdgeMarks,
    scrollTop: 0, lastClick: undefined,
    effect: "none", importPath: undefined,
  };
  const m = viewModel(data, s);
  s.selRow = m.rows[0] ?? 0;
  s.selectedId = m.lines[s.selRow]?.nodeId;
  return s;
}

/** After the shell loads an imported file: fresh navigation, selection on
 *  the first node row, status naming the file. Pure; data swap is shell's. */
export function applyImport(s: UiState, data: KeifuData, path: string): UiState {
  const next: UiState = {
    ...s, rootId: undefined, reverse: false, navStack: [], foldedForward: new Set(), foldedReverse: new Set(),
    foldVersion: s.foldVersion + 1, mode: "main", effect: "none", importPath: undefined, diffMarks: undefined, diffEdgeMarks: undefined,
    status: `loaded: ${path} (${data.nodes.length} nodes)`, scrollTop: 0, lastClick: undefined,
  };
  const m = viewModel(data, next);
  next.selRow = m.rows[0] ?? 0;
  next.selectedId = m.lines[next.selRow]?.nodeId;
  return next;
}
/** Import refused/failed: keep the old data and selection, name the reason. */
export function applyImportError(s: UiState, status: string): UiState {
  return { ...s, mode: "main", effect: "none", importPath: undefined, status };
}

const bodyHOf = (ctx: UiCtx): number => frameGeometry(ctx.viewport?.width ?? 100, ctx.viewport?.height ?? 30).bodyH;
/** Pull scrollTop the minimum amount that keeps selRow on screen. */
function ensureVisible(s: UiState, ctx: UiCtx): UiState {
  const { lines } = modelFor(s, ctx);
  const bodyH = bodyHOf(ctx);
  let scrollTop = Math.min(Math.max(0, s.scrollTop), Math.max(0, lines.length - bodyH));
  if (s.selRow < scrollTop) scrollTop = s.selRow;
  else if (s.selRow >= scrollTop + bodyH) scrollTop = s.selRow - bodyH + 1;
  return scrollTop === s.scrollTop ? s : { ...s, scrollTop };
}
function moveSel(s: UiState, ctx: UiCtx, d: number): UiState {
  const { lines, rows } = modelFor(s, ctx);
  if (!rows.length) return s;
  const cur = Math.max(0, rows.indexOf(s.selRow));
  const selRow = rows[Math.min(rows.length - 1, Math.max(0, cur + d))]!;
  return ensureVisible({ ...s, selRow, selectedId: lines[selRow]?.nodeId }, ctx);
}
function jumpToRow(s: UiState, ctx: UiCtx, row: number): UiState {
  const { lines } = modelFor(s, ctx);
  return lines[row]?.nodeId ? ensureVisible({ ...s, selRow: row, selectedId: lines[row]!.nodeId }, ctx) : s;
}
function findNext(s: UiState, ctx: UiCtx, term: string, from: number): UiState {
  const t = term.toLowerCase();
  const { lines } = modelFor(s, ctx);
  for (let k = 1; k <= lines.length; k++) {
    const i = (from + k) % lines.length;
    const l = lines[i]!;
    if (l.nodeId && (l.text.toLowerCase().includes(t) || l.nodeId.toLowerCase().includes(t)))
      return ensureVisible({ ...s, selRow: i, selectedId: l.nodeId, status: `/${term} — ${l.nodeId}` }, ctx);
  }
  return { ...s, status: `/${term} — no match` };
}
function setView(s: UiState, ctx: UiCtx, v: View): UiState {
  const next = { ...s, view: v };
  const t = navTarget(modelFor(next, ctx).lines, s.selectedId);
  // No fallback to the old id: a view with no node rows (timeline
  // without day data) must not keep a selection its lines do not show
  // (footer read 0/0, detail pane showed an unselected node).
  return ensureVisible({ ...next, selRow: t.selRow, selectedId: t.selectedId }, ctx);
}
/** The one place rootId/reverse change: push/pop the nav stack and resync
 *  row+id against the new lines. */
function gotoNav(s: UiState, ctx: UiCtx, target: NavState, push = true): UiState {
  const next: UiState = {
    ...s, view: "tree", rootId: target.rootId, reverse: target.reverse,
    navStack: push ? [...s.navStack, { rootId: s.rootId, reverse: s.reverse }] : s.navStack,
  };
  const t = navTarget(modelFor(next, ctx).lines, s.selectedId);
  return ensureVisible({ ...next, selRow: t.selRow, selectedId: t.selectedId }, ctx);
}
function openMenu(s: UiState): UiState {
  const sel = menuSelectable();
  return { ...s, mode: "menu", menuCursor: sel.includes(s.menuCursor) ? s.menuCursor : sel[0]! };
}
function moveMenu(s: UiState, d: number): UiState {
  const sel = menuSelectable();
  const i = sel.indexOf(s.menuCursor);
  return { ...s, menuCursor: sel[(i + d + sel.length) % sel.length]! };
}
function activateMenu(s: UiState, ctx: UiCtx, idx: number): UiState {
  const item = MENU_ITEMS[idx];
  if (!item || item.separator) return s;
  if (item.id === "quit") return { ...s, effect: "quit" };
  if (item.id === "import") return { ...s, mode: "prompt", promptText: "" };
  if (item.id === "help") return { ...s, mode: "help" };
  if (item.id === "splash") return { ...s, mode: "main", effect: "splash" };
  if (item.id.startsWith("view:")) return { ...setView(s, ctx, item.id.slice(5) as View), mode: "main" };
  return s;
}

/** One key through the UI. Pure: the input state is never mutated, and
 *  effects come back as data in state.effect for the shell to execute.
 *  Invariant after every step: when the current view has node rows,
 *  lines[selRow].nodeId === selectedId, and selRow is in bounds. */
export function step(s0: UiState, key: string, ctx: UiCtx): UiState {
  // Status lives for one keypress; an unhandled key leaves it on screen
  // (the shell redraws the same frame), so only handled keys clear it.
  const s: UiState = { ...s0, effect: "none", importPath: undefined, status: "" };
  const unhandled: UiState = { ...s0, effect: "none", importPath: undefined };
  if (s.mode === "search" || s.mode === "prompt") {
    if (key === "\r" || key === "\n") {
      if (s.mode === "search") {
        const searchTerm = s.promptText.trim();
        const next = { ...s, mode: "main" as UiMode, searchTerm };
        return searchTerm ? findNext(next, ctx, searchTerm, s.selRow - 1) : next;
      }
      const path = s.promptText.trim();
      return path
        ? { ...s, mode: "main", effect: "import", importPath: path }
        : { ...s, mode: "main" };
    }
    if (key === "\x1b" || key === "\x03") return { ...s, mode: "main" };
    if (key === "\x7f" || key === "\x08")
      // Drop a whole code point: slice(0, -1) left half a surrogate pair.
      return { ...s, promptText: [...s.promptText].slice(0, -1).join("") };
    if (!key.startsWith("\x1b") && key >= " ") return { ...s, promptText: s.promptText + key };
    return unhandled;
  }
  if (s.mode === "help") return { ...s, mode: "main" };
  if (s.mode === "menu") {
    if (key === "\x1b" || key === "m") return { ...s, mode: "main" };
    if (key === "\x1b[B" || key === "\x1bOB" || key === "j") return moveMenu(s, 1);
    if (key === "\x1b[A" || key === "\x1bOA" || key === "k") return moveMenu(s, -1);
    if (key === "\r" || key === "\n") return activateMenu(s, ctx, s.menuCursor);
    const hit = MENU_ITEMS.findIndex((m) => !m.separator && m.shortcut === key);
    if (hit >= 0) return activateMenu({ ...s, menuCursor: hit }, ctx, hit);
    return unhandled;
  }
  // main mode
  if (key === "q") return { ...s, effect: "quit" };
  // Ctrl-C cancels: distinct from quit so --select-out can write an
  // explicit null instead of confirming a selection nobody chose.
  if (key === "\x03") return { ...s, effect: "cancel" };
  if (key === "m") return openMenu(s);
  if (key === "i") return { ...s, mode: "prompt", promptText: "" };
  if (key === "h" || key === "?") return { ...s, mode: "help" };
  if (key === "s") return { ...s, effect: "splash" };
  if (key === "\t") return setView(s, ctx, VIEWS[(VIEWS.indexOf(s.view) + 1) % VIEWS.length]!);
  if (["1", "2", "3", "4"].includes(key)) return setView(s, ctx, VIEWS[Number(key) - 1]!);
  if (key === "\x1b[B" || key === "\x1bOB" || key === "j") return moveSel(s, ctx, 1);
  if (key === "\x1b[A" || key === "\x1bOA" || key === "k") return moveSel(s, ctx, -1);
  if (key === "\x1b[6~") return moveSel(s, ctx, 10);
  if (key === "\x1b[5~") return moveSel(s, ctx, -10);
  if (key === "g") return jumpToRow(s, ctx, modelFor(s, ctx).rows[0] ?? 0);
  if (key === "G") { const rows = modelFor(s, ctx).rows; return jumpToRow(s, ctx, rows[rows.length - 1] ?? 0); }
  if (key === "/") return { ...s, mode: "search", promptText: "" };
  if (key === "\r" || key === "\n") {
    if (!s.selectedId) return unhandled;
    return { ...gotoNav(s, ctx, { rootId: s.selectedId, reverse: s.reverse }), status: `root: ${s.selectedId} (Backspace to return)` };
  }
  if (key === "\x7f" || key === "\x08") {
    const prev = s.navStack[s.navStack.length - 1];
    if (!prev) return unhandled;
    const next = gotoNav({ ...s, navStack: s.navStack.slice(0, -1) }, ctx, prev, false);
    return { ...next, status: next.rootId ? `root: ${next.rootId}` : "root: (all)" };
  }
  if (key === "u") {
    if (!s.selectedId) return unhandled;
    const next = gotoNav(s, ctx, { rootId: s.selectedId, reverse: !s.reverse });
    return { ...next, status: next.reverse ? `where-used tree: ${s.selectedId} (u to return)` : "tree (downward)" };
  }
  if (key === "z" || key === " ") {
    if (!s.selectedId) return unhandled;
    const folded = new Set(s.reverse ? s.foldedReverse : s.foldedForward);
    if (folded.has(s.selectedId)) folded.delete(s.selectedId); else folded.add(s.selectedId);
    const next: UiState = {
      ...s,
      ...(s.reverse ? { foldedReverse: folded } : { foldedForward: folded }),
      foldVersion: s.foldVersion + 1,
      status: folded.has(s.selectedId) ? `folded: ${s.selectedId}` : `unfolded: ${s.selectedId}`,
    };
    // Folding shrinks lines above a deep occurrence of the selected node;
    // resync row+id against the new lines or the selection drifts.
    const t = navTarget(modelFor(next, ctx).lines, s.selectedId);
    return ensureVisible({ ...next, selRow: t.selRow, selectedId: t.selectedId }, ctx);
  }
  if (key === "[" || key === "]") {
    const i = DETAIL_TABS.indexOf(s.detailTab);
    const detailTab = DETAIL_TABS[(i + (key === "]" ? 1 : DETAIL_TABS.length - 1)) % DETAIL_TABS.length]!;
    return { ...s, detailTab, status: `pane: ${detailTab}` };
  }
  if ((key === "c" || key === "C") && s.diffMarks) {
    // Diff mode: jump between changed rows (any + / - / ~ line), wrapping.
    const { lines } = modelFor(s, ctx);
    const changed = lines.map((l, i) => (l.status && l.nodeId ? i : -1)).filter((i) => i >= 0);
    if (!changed.length) return { ...s, status: "diff: no changed rows" };
    const dir = key === "c" ? 1 : -1;
    const target = dir > 0
      ? changed.find((i) => i > s.selRow) ?? changed[0]!
      : [...changed].reverse().find((i) => i < s.selRow) ?? changed[changed.length - 1]!;
    const nth = changed.indexOf(target) + 1;
    return ensureVisible({ ...s, selRow: target, selectedId: lines[target]!.nodeId,
      status: `change ${nth}/${changed.length}: ${lines[target]!.nodeId}` }, ctx);
  }
  if (key === "n" && s.searchTerm) return findNext(s, ctx, s.searchTerm, s.selRow);
  return unhandled;
}

/** One mouse press (SGR button + 1-based x/y) through the UI. Wheel is
 *  buttons 64/65 and moves scrollTop only — selection stays put (0.12;
 *  it used to move the selection). A left-pane body click selects the
 *  row; a second click on the same row within 400ms re-roots, like
 *  Enter. Mouse never clears the status line. */
export const DOUBLE_CLICK_MS = 400;
export function stepMouse(s0: UiState, btn: number, x: number, y: number, ctx: UiCtx): UiState {
  const s: UiState = { ...s0, effect: "none", importPath: undefined };
  if (btn === 64 || btn === 65) {
    if (s.mode !== "main") return s;
    const { lines } = modelFor(s, ctx);
    const maxTop = Math.max(0, lines.length - bodyHOf(ctx));
    const scrollTop = Math.min(maxTop, Math.max(0, s.scrollTop + (btn === 65 ? 3 : -3)));
    return scrollTop === s.scrollTop ? s : { ...s, scrollTop };
  }
  if (btn !== 0) return s;
  if (s.mode === "help") return { ...s, mode: "main" };
  if (s.mode === "menu") {
    const lineIdx = y - 1 - 1; // screen row (1-based y) -> menu box line (box top at screen row 2)
    const itemIdx = menuItemAtLine(lineIdx);
    if (x >= 2 && x <= 1 + MENU_W && itemIdx >= 0)
      return activateMenu({ ...s, menuCursor: itemIdx }, ctx, itemIdx);
    return { ...s, mode: "main" };
  }
  if (s.mode !== "main") return s;
  if (y === 1 && x <= 7) return openMenu(s);
  // Body rows start at screen y=3 (header, top border). Left pane spans
  // x=2..leftW+1; the right pane and borders are not clickable rows.
  const { leftW, bodyH } = frameGeometry(ctx.viewport?.width ?? 100, ctx.viewport?.height ?? 30);
  if (y < 3 || y >= 3 + bodyH || x < 2 || x > leftW + 1) return s;
  const { lines } = modelFor(s, ctx);
  const start = Math.min(Math.max(0, s.scrollTop), Math.max(0, lines.length - bodyH));
  const row = start + (y - 3);
  if (!lines[row]?.nodeId) return s;
  const now = ctx.now ?? 0;
  const dbl = s.lastClick?.row === row && now - s.lastClick.at <= DOUBLE_CLICK_MS && s.selRow === row;
  if (dbl && s.selectedId) {
    const next = gotoNav({ ...s, lastClick: undefined }, ctx, { rootId: s.selectedId, reverse: s.reverse });
    return { ...next, status: `root: ${s.selectedId} (Backspace to return)` };
  }
  return ensureVisible({ ...s, selRow: row, selectedId: lines[row]!.nodeId,
    lastClick: { row, at: now } }, ctx);
}

/** The faint context line under the frame in interactive mode: the
 * open file, the view, where the selection sits (row / total), the
 * selected node, and the keys that matter. Plain text — draw() dims
 * it when colour is on. Pure, so the wording, the follow-the-
 * selection behaviour and the fit to the terminal width are testable
 * without a terminal. */
export function contextFooterText(file: string, view: View, selRow: number, total: number, sel: KeifuNode | undefined, width: number): string {
  return fit(` ${file || "(no file)"} · ${view} · ${selRow + 1}/${total}${sel ? ` · ${sel.label} (${sel.id})` : ""} · j/k move · Enter root · / search · [ ] pane · q quit`, width);
}

function interactive(initialData: KeifuData, initial: View, splash = true, color = true, hc = false, diffMarks?: ReadonlyMap<string, DiffStatus>, diffStatus = "", diffEdgeMarks?: ReadonlyMap<string, EdgeMark>, selectOut?: string, fileLabel = ""): void {
  let data = initialData;
  // The open file, for the context footer. An import (i) replaces
  // the data mid-session; draw() picks the new path up from the
  // "loaded:" status the reducer leaves behind.
  let ctxFile = fileLabel;
  let state = { ...initialUiState(data, initial, diffMarks, diffEdgeMarks), status: diffStatus };
  // View model cache: rebuilt only when data identity or view shape changes.
  let modelCache: { data: KeifuData; model: UiModel } | undefined;
  const ctx = (): UiCtx => {
    if (!modelCache || modelCache.data !== data || modelCache.model.key !== modelKeyOf(state))
      modelCache = { data, model: viewModel(data, state) };
    return { data, model: modelCache.model,
      viewport: { width: out.columns ?? 100, height: out.rows ?? 30 }, now: Date.now() };
  };
  const out = process.stdout;

  const colorRange = (line: string, start: number, w: number, code?: string): string => {
    let col = 0; let res = ""; let open = false;
    for (const ch of line) {
      const cw = charWidth(ch.codePointAt(0)!);
      const inR = col >= start && col < start + w;
      if (inR && !open) { res += code ?? (!color ? "\x1b[7m" : hc ? "\x1b[43m\x1b[30m\x1b[1m" : "\x1b[48;5;24m\x1b[97m"); open = true; }
      if (!inR && open) { res += "\x1b[0m"; open = false; }
      res += ch; col += cw;
    }
    if (open) res += "\x1b[0m";
    return res;
  };

  const draw = () => {
    const W = out.columns ?? 100;
    const c = ctx();
    // One row is reserved under the frame for the context footer.
    const f = buildFrame(data, state.view, state.selectedId, W, (out.rows ?? 30) - 1, state.selRow, treeOptsOf(state), c.model, state.detailTab, state.scrollTop);
    // Compose PLAIN lines first, overlay second, colour last: splicing a line
    // that already carries escape codes miscounts its display width and the
    // row overflows the terminal (the 0.2.0 menu wrap bug).
    let lines = [f.header, f.top];
    let selScreenRow = -1;
    f.rows.forEach((r, i) => {
      if (r.selected) selScreenRow = i + 2;
      lines.push(r.right ? `│${r.left}│${r.right}│` : `│${r.left}│`);
    });
    lines.push(f.bottom, f.footer);
    // Context footer: one faint line under the frame. The status /
    // prompt / search lines take the frame's own footer line above
    // it (lines.length - 2 below), so this line survives every mode.
    // An import replaces the file being shown: its "loaded:" status
    // is where the new path arrives.
    const lm = /^loaded: (.+) \(\d+ nodes\)$/.exec(state.status);
    if (lm) ctxFile = lm[1]!;
    const selNode = data.nodes.find((n) => n.id === state.selectedId);
    const ctxText = contextFooterText(ctxFile, state.view, state.selRow, c.model?.lines.length ?? 0, selNode, W);
    lines.push(color ? `\x1b[2m${ctxText}\x1b[0m` : ctxText);
    if (state.mode === "menu") {
      const padded = menuLines(state.menuCursor).map((l) => l + " ".repeat(Math.max(0, f.leftW - MENU_W)));
      lines = overlayLines(lines, padded, 1, 1);
    }
    if (state.mode === "help") lines = overlayLines(lines, HELP_LINES, 2, 4);
    if (state.mode === "prompt") lines[lines.length - 2] = fit(` import path: ${state.promptText}▮`, W);
    else if (state.mode === "search") lines[lines.length - 2] = fit(` /${state.promptText}▮`, W);
    else if (state.status) lines[lines.length - 2] = fit(` ${state.status}`, W);
    if (color) lines[0] = lines[0]!.replace("◉", "\x1b[93m●\x1b[0m");
    if (color && state.mode === "main") {
      const code = { added: "\x1b[32m", removed: "\x1b[31m", changed: "\x1b[33m" } as const;
      f.rows.forEach((r, i) => {
        if (!r.status || r.selected) return;
        // hc keeps its single accent: bold carries the mark instead of hue.
        lines[i + 2] = colorRange(lines[i + 2]!, 1, f.leftW, hc ? "\x1b[1m" : code[r.status]);
      });
    }
    if (state.mode === "menu") {
      const menuRowIdx = state.menuCursor + 2;
      if (lines[menuRowIdx]) lines[menuRowIdx] = colorRange(lines[menuRowIdx]!, 1, MENU_W);
    } else if (state.mode === "main" && selScreenRow >= 0) {
      lines[selScreenRow] = colorRange(lines[selScreenRow]!, 1, f.leftW);
    }
    out.write("\x1b[H" + (hc && color ? "\x1b[1m\x1b[97m" : "") + lines.join("\n") + (hc && color ? "\x1b[0m" : ""));
  };
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    out.write("\x1b[?1006l\x1b[?1000l\x1b[?1049l\x1b[?25h");
  };
  process.on("exit", restore);
  // Write the selection (or an explicit null on cancel) before exit.
  // A failed write is named on stderr and exits 1: the host must not
  // read a stale file believing this run wrote it.
  // Exit codes: quit 0; cancel follows the shell convention
  // 128+signal (Ctrl-C/SIGINT 130, SIGTERM 143, SIGHUP 129), so a
  // host can tell "chose" from "cancelled" without reading the file.
  // The write is synchronous (writeSync+fsync+rename); the guard
  // stops a second signal re-entering mid-write.
  let finishing = false;
  const finish = (confirmed: boolean, code = confirmed ? 0 : 130): never => {
    if (finishing) process.exit(code);
    finishing = true;
    restore();
    if (selectOut) {
      try { writeSelectionOut(selectOut, data, confirmed ? state.selectedId : undefined); }
      catch (e) { console.error(`keifu-tui: ${(e as Error).message}`); process.exit(1); }
    }
    process.exit(code);
  };
  const signalCode = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 } as const;
  for (const sig of ["SIGTERM", "SIGHUP", "SIGINT"] as const)
    process.on(sig, () => finish(false, signalCode[sig]));
  const quit = () => finish(true);

  // Splash (experiment 4), replayable from the menu.
  let splashing = false;
  let splashTimer: ReturnType<typeof setInterval> | undefined;
  const endSplash = () => {
    if (!splashing) return;
    splashing = false;
    if (splashTimer) clearInterval(splashTimer);
    draw();
  };
  const startSplash = () => {
    splashing = true;
    let stepN = 0;
    const drawSplash = () => {
      const ls = splashFrame(stepN, out.columns ?? 100, out.rows ?? 30)
        .map((l) => color ? l.replace("◉", "\x1b[93m●\x1b[0m") : l);
      out.write("\x1b[2J\x1b[H" + ls.join("\n"));
    };
    drawSplash();
    if (splashTimer) clearInterval(splashTimer);
    splashTimer = setInterval(() => {
      stepN++;
      if (stepN >= SPLASH_STEPS) { endSplash(); return; }
      drawSplash();
    }, 90);
  };

  // Execute the reducer's effect, then draw (unless quitting/splashing).
  const runEffect = () => {
    if (state.effect === "quit") return quit();
    if (state.effect === "cancel") return finish(false);
    if (state.effect === "splash") { startSplash(); return; }
    if (state.effect === "import" && state.importPath) {
      const path = state.importPath;
      try {
        const next = loadData(path);
        const problems = validate(next);
        if (problems.length) {
          state = applyImportError(state,
            `not loaded: ${path} has ${problems.length} problem(s) — ${formatProblems(problems, path).split("\n")[1]?.trim() ?? ""}`);
        } else {
          data = next;
          state = applyImport(state, data, path);
        }
      } catch (e) { state = applyImportError(state, `cannot load ${path}: ${(e as Error).message}`); }
    }
    draw();
  };

  // Keys come from the terminal even when data arrived via a pipe.
  let input: NodeJS.ReadStream = process.stdin;
  if (!process.stdin.isTTY) {
    try { input = new ReadStream(openSync("/dev/tty", "r")); }
    catch { console.log(render(data, state.view)); return; }
  }
  out.write("\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1006h");
  input.setRawMode?.(true);
  input.resume();
  input.setEncoding("utf8");
  process.stdout.on("resize", () => { if (!splashing) draw(); });
  if (splash) startSplash(); else draw();

  const handleKey = (chunk: string) => {
    if (splashing) { endSplash(); return; }
    // Mouse (SGR): ESC [ < button ; x ; y M (press) / m (release)
    const mouse = /^\x1b\[<(\d+);(\d+);(\d+)M/.exec(chunk);
    state = mouse
      ? stepMouse(state, Number(mouse[1]), Number(mouse[2]), Number(mouse[3]), ctx())
      : step(state, chunk, ctx());
    runEffect();
  };
  input.on("data", (chunk: string) => {
    // Split batched input (key repeat, SSH) into single keys / sequences.
    const tokens = chunk.match(/\x1b\[[0-9;<>]*[A-Za-z~]|\x1bO[A-Za-z]|\x1b|./gs) ?? [chunk];
    for (const t of tokens) handleKey(t);
  });
}

function loadChecked(path: string, json: boolean): KeifuData | undefined {
  let data: KeifuData;
  try { data = loadData(path); } catch (e) { console.error(`keifu-tui: cannot read ${path}: ${(e as Error).message}`); return undefined; }
  const problems = validate(data);
  if (problems.length) {
    if (json) console.log(JSON.stringify({ schema: SCHEMA_VERSION, ok: false, source: path, problems }, null, 1));
    else console.error(formatProblems(problems, path));
    return undefined;
  }
  return data;
}

function main(argv: string[]): number {
  let args: Args;
  try { args = parseArgs(argv); } catch (e) { console.error(`keifu-tui: ${(e as Error).message}`); return 2; }
  const themeName = args.theme ?? process.env.KEIFU_THEME;
  if (themeName !== undefined && themeName !== "hc") {
    console.error(`keifu-tui: unknown theme: ${themeName} (use hc)`);
    return 2;
  }
  if (args.version) { console.log(`keifu-tui ${VERSION}`); return 0; }
  if (args.help) { console.log(HELP); return 0; }
  if (args.completions) { console.log(completions(args.completions)); return 0; }
  if (args.diff) {
    const a = loadChecked(args.diff[0], args.json);
    if (!a) return 1;
    const b = loadChecked(args.diff[1], args.json);
    if (!b) return 1;
    const d = diffData(a, b);
    if (!args.json && !args.exitCode && process.env.TERM !== "dumb" && (args.print || process.stdout.isTTY)) {
      // Merged tree with + / - / ~ marks: printed with --print, browsed
      // in the TUI otherwise. --json / --exit-code keep the report form.
      const { data: merged, marks, edgeMarks } = mergeDiff(a, b);
      if (args.print) {
        console.log(treeLines(merged, { marks, edgeMarks }).map((l) => l.text).join("\n"));
        return 0;
      }
      const status = diffIsEmpty(d) ? "diff: no differences"
        : `diff: +${d.added.nodes.length} -${d.removed.nodes.length} ~${d.changed.nodes.length} nodes, ` +
          `+${d.added.edges.length} -${d.removed.edges.length} ~${d.changed.edges.length} edges (marks in tree)`;
      interactive(merged, "tree", args.splash, process.env.NO_COLOR === undefined,
        themeName === "hc", marks, status, edgeMarks, undefined, `${args.diff[0]} vs ${args.diff[1]}`);
      return 0;
    }
    console.log(runDiff(a, b, args.json, process.stdout.columns ?? 100));
    return args.exitCode && !diffIsEmpty(d) ? 1 : 0;
  }
  if (!args.file) { console.log(HELP); return 2; }
  if (args.selectOut) {
    // Interactive only: without a TTY there is no selection to hand
    // back, and silently writing nothing would leave a stale file.
    if (!process.stdout.isTTY || process.env.TERM === "dumb") {
      console.error("keifu-tui: --select-out needs an interactive terminal (stdout is not a TTY)");
      return 2;
    }
    try { checkSelectOutPath(args.selectOut); }
    catch (e) { console.error(`keifu-tui: ${(e as Error).message}`); return 2; }
  }
  const data = loadChecked(args.file, args.json);
  if (!data) return 1;
  if (args.query) {
    try {
      console.log(runQuery(data, args.query.verb, args.query.args, args.json, process.stdout.columns ?? 100, { of: args.query.of, format: args.format }));
      return 0;
    } catch (e) {
      console.error(`keifu-tui: ${(e as Error).message}`);
      return 1;
    }
  }
  if (args.selectOut) {
    try { clearSelectOut(args.selectOut); }
    catch (e) { console.error(`keifu-tui: ${(e as Error).message}`); return 2; }
  }
  const dumb = process.env.TERM === "dumb";
  if (!args.print && !args.json && !dumb && process.stdout.isTTY) {
    interactive(data, args.view, args.splash, process.env.NO_COLOR === undefined,
      themeName === "hc", undefined, "", undefined, args.selectOut, args.file);
    return 0;
  }
  if (args.json) {
    const lines = viewLines(data, args.view);
    console.log(JSON.stringify({
      schema: SCHEMA_VERSION,
      view: args.view,
      count: lines.length,
      lines: lines.map((l) => ({ text: l.text, ...(l.nodeId ? { nodeId: l.nodeId } : {}), ...(l.status ? { status: l.status } : {}) })),
    }, null, 1));
    return 0;
  }
  console.log(render(data, args.view));
  return 0;
}

// Run only as a CLI, not when imported (tests, /core consumers, wrappers
// with lookalike names): compare the real path of argv[1] to this module.
const isMain = (() => {
  try {
    return typeof process !== "undefined" && !!process.argv[1] &&
      import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch { return false; }
})();
if (isMain) {
  process.exitCode = main(process.argv.slice(2));
}
