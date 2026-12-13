#!/usr/bin/env node
/**
 * keifu-tui — the terminal layer for keifu.
 *
 * Reads a keifu data file (nodes / edges / events / dates JSON, the same
 * grammar as @taisukey/keifu) and renders it in a terminal:
 *   tree     — hierarchy from the roots, following edges
 *   list     — nodes grouped by `group`
 *   timeline — nodes and events by `day`
 *   graph    — plain-text adjacency (parents / children per node)
 *
 * Zero runtime dependencies. Interactive when stdout is a TTY,
 * plain print otherwise (pipe- and agent-friendly).
 */
import { readFileSync, openSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { ReadStream } from "node:tty";
import { homedir } from "node:os";

export const VERSION = "0.10.1";
/** Version of the --json answer shapes; keifu-mcp checks it at startup. */
export const SCHEMA_VERSION = 1;

export interface KeifuNode {
  id: string;
  label: string;
  kind?: string;
  group?: string;
  day?: number;
  meta?: { role?: string; note?: string; code?: string; [key: string]: unknown };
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
export interface KeifuEvent { day: number; text: string; node?: string }
export interface KeifuData {
  nodes: KeifuNode[];
  edges: KeifuEdge[];
  events?: KeifuEvent[];
  dates?: string[];
}
export type View = "tree" | "list" | "timeline" | "graph";
export const VIEWS: View[] = ["tree", "list", "timeline", "graph"];

// ---------- data helpers ----------

const indexCache = new WeakMap<KeifuData, ReturnType<typeof buildIndex>>();
export function index(data: KeifuData) {
  const hit = indexCache.get(data);
  if (hit) return hit;
  const built = buildIndex(data);
  indexCache.set(data, built);
  return built;
}
function buildIndex(data: KeifuData) {
  const byId = new Map<string, KeifuNode>();
  for (const n of data.nodes) byId.set(n.id, n);
  const children = new Map<string, KeifuEdge[]>();
  const parents = new Map<string, KeifuEdge[]>();
  for (const e of data.edges) {
    (children.get(e.from) ?? children.set(e.from, []).get(e.from)!).push(e);
    (parents.get(e.to) ?? parents.set(e.to, []).get(e.to)!).push(e);
  }
  return { byId, children, parents };
}


// ---------- CSR core (Map + typed arrays) ----------
// The query engine's fast path: ids resolved once to indices, adjacency
// as compressed arrays. Measured 2026-12-13: 100k nodes stats/qty path
// 1.78s -> ~0.2s. Answer shapes stay identical; this is shape, not API.
interface Csr {
  indexOf: Map<string, number>;
  from: Int32Array; to: Int32Array; qty: Float64Array;
  adjOff: Int32Array; adj: Int32Array;
  radjOff: Int32Array; radj: Int32Array;
}
const csrCache = new WeakMap<KeifuData, Csr>();
function csr(data: KeifuData): Csr {
  const hit = csrCache.get(data);
  if (hit) return hit;
  const nn = data.nodes.length, ne = data.edges.length;
  const indexOf = new Map<string, number>();
  for (let i = 0; i < nn; i++) if (!indexOf.has(data.nodes[i]!.id)) indexOf.set(data.nodes[i]!.id, i);
  const from = new Int32Array(ne), to = new Int32Array(ne), qty = new Float64Array(ne);
  const adjOff = new Int32Array(nn + 1), radjOff = new Int32Array(nn + 1);
  for (let e = 0; e < ne; e++) {
    const edge = data.edges[e]!;
    from[e] = indexOf.get(edge.from) ?? -1;
    to[e] = indexOf.get(edge.to) ?? -1;
    qty[e] = edge.qty ?? 1;
    if (from[e]! >= 0) adjOff[from[e]! + 1]++;
    if (to[e]! >= 0) radjOff[to[e]! + 1]++;
  }
  for (let i = 0; i < nn; i++) { adjOff[i + 1]! += adjOff[i]!; radjOff[i + 1]! += radjOff[i]!; }
  const adj = new Int32Array(ne), radj = new Int32Array(ne);
  const cur = Int32Array.from(adjOff.subarray(0, nn));
  for (let e = 0; e < ne; e++) if (from[e]! >= 0) adj[cur[from[e]!]++] = e;
  cur.set(radjOff.subarray(0, nn));
  for (let e = 0; e < ne; e++) if (to[e]! >= 0) radj[cur[to[e]!]++] = e;
  const built: Csr = { indexOf, from, to, qty, adjOff, adj, radjOff, radj };
  csrCache.set(data, built);
  return built;
}

function label(n: KeifuNode): string {
  const code = typeof n.meta?.code === "string" ? ` [${n.meta.code}]` : "";
  const sup = n.superseded ? " (superseded)" : "";
  return `${n.label}${code}${sup}`;
}
function edgeSuffix(e: KeifuEdge): string {
  const qty = e.qty != null && e.qty !== 1 ? ` ×${e.qty}` : "";
  const derive = e.type === "derive" ? " (derive)" : "";
  const lbl = e.label ? ` — ${e.label}` : "";
  return `${qty}${derive}${lbl}`;
}

// ---------- views (pure string builders, testable) ----------

export type DiffStatus = "added" | "removed" | "changed";
export interface FrameLine { text: string; nodeId?: string; depth?: number; status?: DiffStatus }

/** Tree lines. A shared node (several parents) is expanded once; later
 *  occurrences are reference lines, so a shared-part DAG stays linear
 *  instead of expanding every path. */
/** Per-edge diff mark; `note` carries the qty change ("×2→×1"). */
export interface EdgeMark { status: DiffStatus; note?: string }
export interface TreeOptions {
  rootId?: string; reverse?: boolean; folded?: ReadonlySet<string>;
  /** Node marks (+/-/~/), keyed by node id. */
  marks?: ReadonlyMap<string, DiffStatus>;
  /** Edge marks, keyed by edgeMarkKey(from, to, qty) so parallel edges
   *  with different quantities stay distinct. */
  edgeMarks?: ReadonlyMap<string, EdgeMark>;
}
export const edgeMarkKey = (from: string, to: string, qty?: number): string => `${from}\0${to}\0${qty ?? ""}`;

const PREFIX_CAP = 40;

export function treeLines(data: KeifuData, opts: TreeOptions = {}): FrameLine[] {
  const { byId, children, parents } = index(data);
  const nextEdges = (id: string) => (opts.reverse ? parents.get(id) : children.get(id)) ?? [];
  const nextId = (e: KeifuEdge) => (opts.reverse ? e.from : e.to);
  const roots = opts.rootId && byId.has(opts.rootId)
    ? [byId.get(opts.rootId)!]
    : data.nodes.filter((n) => !(parents.get(n.id)?.length));
  const out: FrameLine[] = [];
  const expanded = new Set<string>();
  type Item = { node: KeifuNode; prefix: string; isLast: boolean; isRoot: boolean; suffix: string; depth: number; edgeMark?: EdgeMark };
  const stack: Item[] = roots.map((node) => ({ node, prefix: "", isLast: true, isRoot: true, suffix: "", depth: 0 })).reverse();
  while (stack.length) {
    const { node, prefix, isLast, isRoot, suffix, depth, edgeMark } = stack.pop()!;
    // Beyond the cap the indent folds to "… depth": a 20k chain otherwise
    // builds quadratic prefix text and dies on string length.
    const head = isRoot ? "" : depth > PREFIX_CAP ? `… ${depth} ${isLast ? "└─ " : "├─ "}` : `${prefix}${isLast ? "└─ " : "├─ "}`;
    const st = opts.marks?.get(node.id) ?? edgeMark?.status;
    const mark = st ? `${st === "added" ? "+" : st === "removed" ? "-" : "~"} ` : "";
    const kids = nextEdges(node.id);
    if (expanded.has(node.id)) {
      out.push({ text: `${head}${mark}${label(node)}${suffix} ↩ (shown above)`, nodeId: node.id, depth, ...(st ? { status: st } : {}) });
      continue;
    }
    expanded.add(node.id);
    if (opts.folded?.has(node.id) && kids.length) {
      out.push({ text: `${head}${mark}${label(node)}${suffix} ▸ (${kids.length} folded)`, nodeId: node.id, depth, ...(st ? { status: st } : {}) });
      continue;
    }
    out.push({ text: `${head}${mark}${label(node)}${suffix}`, nodeId: node.id, depth, ...(st ? { status: st } : {}) });
    const childPrefix = isRoot || depth > PREFIX_CAP ? "" : `${prefix}${isLast ? "   " : "│  "}`;
    const items: Item[] = [];
    kids.forEach((e, i) => {
      const c = byId.get(nextId(e)); if (!c) return;
      const em = opts.edgeMarks?.get(edgeMarkKey(e.from, e.to, e.qty));
      // A changed edge shows both quantities in place of the new one.
      const suffix = em?.note ? ` ${em.note}${e.type === "derive" ? " (derive)" : ""}${e.label ? ` — ${e.label}` : ""}` : edgeSuffix(e);
      items.push({ node: c, prefix: childPrefix, isLast: i === kids.length - 1, isRoot: false, suffix, depth: depth + 1, edgeMark: em });
    });
    stack.push(...items.reverse());
  }
  if (!roots.length && data.nodes.length)
    out.push({ text: "(no root nodes — every node has a parent; check for a cycle)" });
  return out;
}

export function listLines(data: KeifuData): FrameLine[] {
  const { children, parents } = index(data);
  const groups = new Map<string, KeifuNode[]>();
  for (const n of data.nodes) {
    const g = n.group ?? n.kind ?? "(ungrouped)";
    (groups.get(g) ?? groups.set(g, []).get(g)!).push(n);
  }
  const lines: FrameLine[] = [];
  for (const [g, nodes] of [...groups.entries()].sort()) {
    lines.push({ text: `## ${g}` });
    for (const n of nodes) {
      const out = children.get(n.id)?.length ?? 0;
      const into = parents.get(n.id)?.length ?? 0;
      const role = n.meta?.role ? ` — ${n.meta.role}` : "";
      lines.push({ text: `  • ${label(n)}${role}  (in ${into} / out ${out})`, nodeId: n.id });
    }
  }
  return lines;
}

export function timelineLines(data: KeifuData): FrameLine[] {
  const days = new Set<number>();
  for (const n of data.nodes) if (n.day != null) days.add(n.day);
  for (const e of data.events ?? []) days.add(e.day);
  if (!days.size) return [{ text: "(no day data — nodes and events carry no `day`)" }];
  const lines: FrameLine[] = [];
  for (const d of [...days].sort((a, b) => a - b)) {
    const date = data.dates?.[d] ? ` ${data.dates[d]}` : "";
    lines.push({ text: `Day ${d}${date}` });
    for (const ev of (data.events ?? []).filter((e) => e.day === d)) lines.push({ text: `  ★ ${ev.text}` });
    for (const n of data.nodes.filter((n) => n.day === d)) lines.push({ text: `  • ${label(n)}`, nodeId: n.id });
  }
  return lines;
}

export function graphLines(data: KeifuData): FrameLine[] {
  const { byId, children, parents } = index(data);
  const name = (id: string) => byId.get(id)?.label ?? id;
  const lines: FrameLine[] = [];
  for (const n of data.nodes) {
    const kids = (children.get(n.id) ?? []).map((e) => `${name(e.to)}${edgeSuffix(e)}`);
    const pars = (parents.get(n.id) ?? []).map((e) => name(e.from));
    lines.push({ text: label(n), nodeId: n.id });
    if (pars.length) lines.push({ text: `  ← ${pars.join(", ")}` });
    if (kids.length) lines.push({ text: `  → ${kids.join(", ")}` });
    if (!pars.length && !kids.length) lines.push({ text: `  (isolated)` });
  }
  return lines;
}

export function renderTree(data: KeifuData): string { return treeLines(data).map((l) => l.text).join("\n"); }
export function renderList(data: KeifuData): string { return listLines(data).map((l) => l.text).join("\n"); }
export function renderTimeline(data: KeifuData): string { return timelineLines(data).map((l) => l.text).join("\n"); }
export function renderGraph(data: KeifuData): string { return graphLines(data).map((l) => l.text).join("\n"); }

export function render(data: KeifuData, view: View): string {
  switch (view) {
    case "tree": return renderTree(data);
    case "list": return renderList(data);
    case "timeline": return renderTimeline(data);
    case "graph": return renderGraph(data);
  }
}

export function detail(data: KeifuData, node: KeifuNode): string {
  const { byId, children, parents } = index(data);
  const name = (id: string) => byId.get(id)?.label ?? id;
  const lines = [
    label(node),
    `  id: ${node.id}${node.kind ? `  kind: ${node.kind}` : ""}${node.group ? `  group: ${node.group}` : ""}${node.day != null ? `  day: ${node.day}` : ""}`,
  ];
  if (node.meta?.role) lines.push(`  role: ${node.meta.role}`);
  if (node.meta?.note) lines.push(`  note: ${node.meta.note}`);
  const pars = parents.get(node.id) ?? [];
  const kids = children.get(node.id) ?? [];
  if (pars.length) lines.push(`  parents: ${pars.map((e) => name(e.from)).join(", ")}`);
  if (kids.length) lines.push(`  children: ${kids.map((e) => `${name(e.to)}${edgeSuffix(e)}`).join(", ")}`);
  return lines.join("\n");
}

// ---------- right-pane tabs: detail / needs / used-by (0.10.0) ----------
// The BOM questions, in the pane: what one unit needs (qty roll-up,
// biggest first) and who uses this part (direct parents + the total
// arriving from the roots). Memoised per data object + node, so moving
// the selection back and forth does not recompute roll-ups.

export type DetailTab = "detail" | "needs" | "used-by";
export const DETAIL_TABS: DetailTab[] = ["detail", "needs", "used-by"];
const NEEDS_CAP = 12;
const tabCache = new WeakMap<KeifuData, Map<string, string[]>>();

export function detailTabLines(data: KeifuData, node: KeifuNode, tab: DetailTab, marks?: ReadonlyMap<string, DiffStatus>): string[] {
  if (tab === "detail") return detail(data, node).split("\n");
  let cache = tabCache.get(data);
  if (!cache) { cache = new Map(); tabCache.set(data, cache); }
  const key = `${tab}:${node.id}${marks ? ":diff" : ""}`;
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
  if (tab === "needs") {
    const roll = (removed?.has(node.id) ? [] : qtyRollup(live, node.id))
      .sort((a, b) => b.qty - a.qty || a.id.localeCompare(b.id));
    lines = [`one ${node.id} (${node.label}) needs:`];
    if (!roll.length) lines.push("  (nothing below — a leaf part)");
    for (const r of roll.slice(0, NEEDS_CAP)) lines.push(`  ${r.id} (${r.label}) ×${r.qty}`);
    if (roll.length > NEEDS_CAP) lines.push(`  … and ${roll.length - NEEDS_CAP} more (${roll.length} kinds in total)`);
    else if (roll.length) lines.push(`  ${roll.length} kind${roll.length === 1 ? "" : "s"} in total`);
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
      lines.push(`  ${removed?.has(u.id) ? "- " : ""}← ${u.id} (${u.label})${u.qty !== undefined ? ` ×${u.qty}` : ""}`);
    if (used.length > NEEDS_CAP) lines.push(`  … and ${used.length - NEEDS_CAP} more (${used.length} direct users)`);
    // Total arriving from the roots: one unit of each root, summed,
    // removed parts excluded in diff mode.
    const total = removed?.has(node.id) ? 0 : totalFromRoots(live, node.id);
    lines.push(`  total from roots: ×${total}${removed?.has(node.id) ? " (removed)" : ""}`);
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

/** Display width of one code point: 2 for East-Asian wide / fullwidth / emoji, 0 for combining & controls, else 1. A small wcwidth, no dependency. */
export function charWidth(cp: number): number {
  if (cp === 0) return 0;
  if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if ((cp >= 0x300 && cp <= 0x36f) || cp === 0x3099 || cp === 0x309a || cp === 0xfe0f) return 0; // combining marks (incl. NFD kana voicing)
  if (
    (cp >= 0x1100 && cp <= 0x115f) || // Hangul Jamo
    (cp >= 0x2e80 && cp <= 0xa4cf) || // CJK radicals … Yi
    (cp >= 0xac00 && cp <= 0xd7a3) || // Hangul syllables
    (cp >= 0xf900 && cp <= 0xfaff) || // CJK compatibility ideographs
    (cp >= 0xfe30 && cp <= 0xfe6f) || // CJK compatibility forms
    (cp >= 0xff00 && cp <= 0xff60) || // fullwidth forms
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) || cp === 0x2705 || cp === 0x2b50 || // emoji blocks + ✅ ⭐
    (cp >= 0x20000 && cp <= 0x3fffd) // CJK extension planes
  ) return 2;
  return 1;
}
const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl
  ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : undefined;
export function strWidth(s: string): number {
  let w = 0;
  if (segmenter && s.includes("\u200d")) {
    for (const { segment } of segmenter.segment(s)) {
      // A ZWJ sequence (family emoji) renders as one glyph: widest part wins.
      if (segment.includes("\u200d")) {
        let m = 0;
        for (const ch of segment) m = Math.max(m, charWidth(ch.codePointAt(0)!));
        w += m;
      } else {
        for (const ch of segment) w += charWidth(ch.codePointAt(0)!);
      }
    }
    return w;
  }
  for (const ch of s) w += charWidth(ch.codePointAt(0)!);
  return w;
}
const visLen = (s: string) => strWidth(s);
function fit(s: string, w: number): string {
  // Single pass, stops at the pane edge: a deep tree line can be 100k
  // columns long and must not be measured whole per frame.
  let out = "";
  let used = 0;
  let lastCh = "", lastCw = 0;
  for (const ch of s) {
    const cw = charWidth(ch.codePointAt(0)!);
    if (used + cw > w) {
      if (used >= w && lastCh) { out = out.slice(0, -lastCh.length); used -= lastCw; }
      return out + "…" + " ".repeat(Math.max(0, w - used - 1));
    }
    out += ch; used += cw; lastCh = ch; lastCw = cw;
  }
  return out + " ".repeat(w - used);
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
    while (visLen(cur) > w) { const head = fit(cur, w).replace(/…? *$/, ""); out.push(head); cur = [...cur].slice([...head].length).join(""); }
  }
  if (cur || !out.length) out.push(cur);
  return out;
}

export interface Frame { header: string; top: string; rows: { left: string; right: string; selected: boolean; status?: DiffStatus }[]; bottom: string; footer: string; leftW: number }

export function buildFrame(data: KeifuData, view: View, selectedId: string | undefined, width = 100, height = 30, selectedRow?: number, opts: TreeOptions = {}, pre?: { lines: FrameLine[]; order: string[] }, detailTab: DetailTab = "detail"): Frame {
  const w = Math.max(24, width);
  const narrow = w < 56;
  const leftW = narrow ? w - 2 : Math.floor((w - 3) * 0.58);
  const rightW = narrow ? 0 : w - 3 - leftW;
  const bodyH = Math.max(3, height - 5);
  const lines = pre?.lines ?? viewLines(data, view, opts);
  const order = pre?.order ?? orderFromLines(lines);
  const selIdx = selectedRow !== undefined && lines[selectedRow]?.nodeId ? selectedRow : Math.max(0, lines.findIndex((l) => l.nodeId === selectedId));
  let start = 0;
  if (selIdx >= bodyH) start = selIdx - bodyH + 1;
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
  const footer = fit(` ↑↓/jk · Tab · / search · Enter root · u where-used · z fold · [ ] pane · q quit`, Math.max(0, w - visLen(pos) - 1)) + " " + pos;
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
  const flags = "--print --json --no-splash --view --query --diff --exit-code --completions --help --version";
  const verbs = QUERY_VERBS.join(" ");
  if (shell === "bash") return [
    "_keifu_tui() {",
    "  local cur prev; cur=${COMP_WORDS[COMP_CWORD]}; prev=${COMP_WORDS[COMP_CWORD-1]}",
    `  case $prev in --view) COMPREPLY=($(compgen -W "tree list timeline graph" -- $cur));;`,
    `    --query) COMPREPLY=($(compgen -W "${verbs}" -- $cur));;`,
    `    --completions) COMPREPLY=($(compgen -W "bash zsh fish" -- $cur));;`,
    `    *) COMPREPLY=($(compgen -W "${flags}" -- $cur) $(compgen -f -X '!*.json' -- $cur));; esac`,
    "}",
    "complete -F _keifu_tui keifu-tui",
  ].join("\n");
  if (shell === "zsh") return [
    "#compdef keifu-tui",
    "_arguments \\",
    "  '--print[plain text output]' '--json[JSON output]' '--no-splash[skip splash]' \\",
    "  '--view[view]:view:(tree list timeline graph)' \\",
    "  '--query[query verb]:verb:(" + verbs + ")' \\",
    "  '--diff[compare two files]:a:_files -g *.json' '--exit-code[diff exits 1 on differences]' \\",
    "  '--completions[shell completions]:shell:(bash zsh fish)' '--help[help]' \\",
    "  '*:data file:_files -g *.json'",
  ].join("\n");
  return [
    "complete -c keifu-tui -l print -d 'plain text output'",
    "complete -c keifu-tui -l json -d 'JSON output'",
    "complete -c keifu-tui -l no-splash -d 'skip splash'",
    "complete -c keifu-tui -l view -xa 'tree list timeline graph'",
    `complete -c keifu-tui -l query -xa '${verbs}'`,
    "complete -c keifu-tui -l diff -rF",
    "complete -c keifu-tui -l exit-code -d 'diff exits 1 on differences'",
    "complete -c keifu-tui -l completions -xa 'bash zsh fish'",
    "complete -c keifu-tui -l help",
  ].join("\n");
}

// ---------- CLI ----------


// ---- Query: the agent tool surface (0.3.0) ----
// Read-only questions over the grammar. The state is the JSON file itself,
// so agents ask the lineage instead of driving the screen. Eight verbs,
// named as the questions a person would ask; no query language.
export const QUERY_VERBS = ["ancestors", "descendants", "path", "node", "search", "roots", "leaves", "stats", "where-used", "qty"] as const;
export type QueryVerb = (typeof QUERY_VERBS)[number];
const QUERY_ARITY: Record<QueryVerb, number> = { ancestors: 1, descendants: 1, path: 2, node: 1, search: 1, roots: 0, leaves: 0, stats: 0, "where-used": 1, qty: 1 };

export interface QueryHit { id: string; label: string; depth: number; via: { from: string; to: string }[] }

export function closeIds(data: KeifuData, id: string): string[] {
  const t = id.toLowerCase();
  const prefix = t.slice(0, 3);
  return data.nodes
    .filter((n) =>
      n.id.toLowerCase().includes(t) || t.includes(n.id.toLowerCase()) ||
      n.label.toLowerCase().includes(t) ||
      (prefix.length === 3 && (n.id.toLowerCase().startsWith(prefix) || n.label.toLowerCase().startsWith(prefix))))
    .slice(0, 3)
    .map((n) => `${n.id} (${n.label})`);
}

function requireNode(data: KeifuData, id: string): KeifuNode {
  const n = data.nodes.find((x) => x.id === id);
  if (!n) {
    const close = closeIds(data, id);
    throw new Error(`no node "${id}"${close.length ? `. Close: ${close.join(", ")}` : ""}`);
  }
  return n;
}

function walk(data: KeifuData, id: string, up: boolean): QueryHit[] {
  requireNode(data, id);
  const g = csr(data);
  const start = g.indexOf.get(id)!;
  const nn = data.nodes.length;
  const depthOf = new Int32Array(nn).fill(-1);
  const via = new Map<number, { from: string; to: string }[]>();
  depthOf[start] = 0;
  let frontier = [start];
  for (let depth = 1; frontier.length; depth++) {
    const next: number[] = [];
    for (const cur of frontier) {
      const off = up ? g.radjOff : g.adjOff;
      const adj = up ? g.radj : g.adj;
      for (let k = off[cur]!; k < off[cur + 1]!; k++) {
        const e = adj[k]!;
        const other = up ? g.from[e]! : g.to[e]!;
        if (other < 0 || other === start) continue;
        const edge = data.edges[e]!;
        const list = via.get(other);
        if (list) {
          if (!list.some((v) => v.from === edge.from && v.to === edge.to)) list.push({ from: edge.from, to: edge.to });
          continue;
        }
        via.set(other, [{ from: edge.from, to: edge.to }]);
        depthOf[other] = depth;
        next.push(other);
      }
    }
    frontier = next;
  }
  const hits: QueryHit[] = [];
  for (const [idx, v] of via) {
    const n = data.nodes[idx]!;
    hits.push({ id: n.id, label: n.label, depth: depthOf[idx]!, via: v });
  }
  return hits.sort((a, b) => a.depth - b.depth || a.id.localeCompare(b.id));
}

/** Direct parents with the edge that uses this node (where-used). */
export function whereUsed(data: KeifuData, id: string): { id: string; label: string; qty?: number }[] {
  requireNode(data, id);
  const g = csr(data);
  const idx = g.indexOf.get(id)!;
  const out: { id: string; label: string; qty?: number }[] = [];
  for (let k = g.radjOff[idx]!; k < g.radjOff[idx + 1]!; k++) {
    const e = data.edges[g.radj[k]!]!;
    out.push({ id: e.from, label: data.nodes[g.from[g.radj[k]!]!]?.label ?? e.from, ...(e.qty !== undefined ? { qty: e.qty } : {}) });
  }
  return out;
}

/** Quantity roll-up: how many of each descendant one unit of `id` needs,
 *  multiplying edge qty along every path and summing across paths. */
export function qtyRollup(data: KeifuData, id: string): { id: string; label: string; qty: number }[] {
  requireNode(data, id);
  const g = csr(data);
  const start = g.indexOf.get(id)!;
  const nn = data.nodes.length;
  // Reachable set + indegrees within it, then one Kahn pass:
  // amount[v] = units of v per one unit of `id`, summed over all paths.
  const seen = new Uint8Array(nn);
  const indeg = new Int32Array(nn);
  const stack = [start];
  seen[start] = 1;
  const reachable: number[] = [];
  while (stack.length) {
    const v = stack.pop()!;
    reachable.push(v);
    for (let k = g.adjOff[v]!; k < g.adjOff[v + 1]!; k++) {
      const w = g.to[g.adj[k]!]!;
      if (w < 0) continue;
      indeg[w]++;
      if (!seen[w]) { seen[w] = 1; stack.push(w); }
    }
  }
  const amount = new Float64Array(nn);
  amount[start] = 1;
  const queue = reachable.filter((v) => indeg[v] === 0);
  for (let qi = 0; qi < queue.length; qi++) {
    const v = queue[qi]!;
    for (let k = g.adjOff[v]!; k < g.adjOff[v + 1]!; k++) {
      const e = g.adj[k]!;
      const w = g.to[e]!;
      if (w < 0) continue;
      amount[w]! += amount[v]! * g.qty[e]!;
      if (--indeg[w] === 0) queue.push(w);
    }
  }
  const out: { id: string; label: string; qty: number }[] = [];
  for (const v of reachable) {
    if (v === start || amount[v] === 0) continue;
    const n = data.nodes[v]!;
    out.push({ id: n.id, label: n.label, qty: amount[v]! });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** How many of `part` one unit of `root` needs (0 when unreachable, 1 for itself). */
export function qtyOf(data: KeifuData, root: string, part: string): number {
  requireNode(data, root);
  requireNode(data, part);
  if (root === part) return 1;
  return qtyRollup(data, root).find((r) => r.id === part)?.qty ?? 0;
}

/** Total of `id` arriving from the roots (one unit of each root, summed).
 *  One upstream pass instead of a roll-up per root: f[id] = 1, then
 *  f[parent] += qty * f[child] in reverse topological order; the answer
 *  is the sum of f over roots. Measured 2026-12-13: 1000 roots over a
 *  20k shared tree, 3.1s per-root -> 43ms single pass. */
export function totalFromRoots(data: KeifuData, id: string): number {
  requireNode(data, id);
  const g = csr(data);
  const start = g.indexOf.get(id)!;
  const nn = data.nodes.length;
  // Ancestor set (including id) and each member's child count inside it.
  const seen = new Uint8Array(nn);
  const kidsIn = new Int32Array(nn);
  const stack = [start];
  seen[start] = 1;
  const members: number[] = [];
  while (stack.length) {
    const v = stack.pop()!;
    members.push(v);
    for (let k = g.radjOff[v]!; k < g.radjOff[v + 1]!; k++) {
      const p = g.from[g.radj[k]!]!;
      if (p < 0) continue;
      kidsIn[p]++;
      if (!seen[p]) { seen[p] = 1; stack.push(p); }
    }
  }
  const f = new Float64Array(nn);
  f[start] = 1;
  const queue = members.filter((v) => kidsIn[v] === 0);
  for (let qi = 0; qi < queue.length; qi++) {
    const v = queue[qi]!;
    for (let k = g.radjOff[v]!; k < g.radjOff[v + 1]!; k++) {
      const e = g.radj[k]!;
      const p = g.from[e]!;
      if (p < 0) continue;
      f[p]! += g.qty[e]! * f[v]!;
      if (--kidsIn[p] === 0) queue.push(p);
    }
  }
  let total = 0;
  for (const v of members)
    if (g.radjOff[v + 1]! - g.radjOff[v]! === 0) total += f[v]!;
  return total;
}

/** Everything `id` depends on (edges walked upward). DAG-safe, deduplicated. */
export function ancestors(data: KeifuData, id: string): QueryHit[] { return walk(data, id, true); }
/** Everything that hangs below `id` (edges walked downward). */
export function descendants(data: KeifuData, id: string): QueryHit[] { return walk(data, id, false); }

export interface PathResult { path: string[]; alternatives: number; capped: boolean }

/** Shortest directed path a→b (or b→a when only that direction connects),
 *  plus how many other simple paths exist (counted up to a cap, not listed). */
export function findPath(data: KeifuData, a: string, b: string): PathResult {
  requireNode(data, a);
  requireNode(data, b);
  const { children } = index(data);
  const bfs = (from: string, to: string): string[] | undefined => {
    const prev = new Map<string, string>([[from, ""]]);
    let frontier = [from];
    while (frontier.length) {
      const next: string[] = [];
      for (const cur of frontier) {
        for (const e of children.get(cur) ?? []) {
          if (prev.has(e.to)) continue;
          prev.set(e.to, cur);
          if (e.to === to) {
            const path = [to];
            let c = to;
            while (prev.get(c)) { c = prev.get(c)!; path.unshift(c); }
            return path;
          }
          next.push(e.to);
        }
      }
      frontier = next;
    }
    return undefined;
  };
  const countPaths = (from: string, to: string, cap: number): number => {
    // Iterative DP over the DAG (validated acyclic): Kahn topological
    // order of the reachable set, then dp from the end. Recursion here
    // overflowed on a 20k-deep chain.
    const g = csr(data);
    const src = g.indexOf.get(from)!, dst = g.indexOf.get(to)!;
    const nn = data.nodes.length;
    const seen = new Uint8Array(nn);
    const indeg = new Int32Array(nn);
    const stack = [src];
    seen[src] = 1;
    const reachable: number[] = [];
    while (stack.length) {
      const v = stack.pop()!;
      reachable.push(v);
      for (let k = g.adjOff[v]!; k < g.adjOff[v + 1]!; k++) {
        const w = g.to[g.adj[k]!]!;
        if (w < 0) continue;
        indeg[w]++;
        if (!seen[w]) { seen[w] = 1; stack.push(w); }
      }
    }
    if (!seen[dst]) return 0;
    const queue = reachable.filter((v) => indeg[v] === 0);
    const topo: number[] = [];
    for (let qi = 0; qi < queue.length; qi++) {
      const v = queue[qi]!;
      topo.push(v);
      for (let k = g.adjOff[v]!; k < g.adjOff[v + 1]!; k++) {
        const w = g.to[g.adj[k]!]!;
        if (w >= 0 && --indeg[w] === 0) queue.push(w);
      }
    }
    const dp = new Float64Array(nn);
    dp[dst] = 1;
    for (let i = topo.length - 1; i >= 0; i--) {
      const v = topo[i]!;
      if (v === dst) continue;
      let total = 0;
      for (let k = g.adjOff[v]!; k < g.adjOff[v + 1]!; k++) {
        const w = g.to[g.adj[k]!]!;
        if (w < 0) continue;
        total += dp[w]!;
        if (total > cap) { total = cap + 1; break; }
      }
      dp[v] = total;
    }
    return dp[src]!;
  };
  let path = bfs(a, b);
  let dir: [string, string] = [a, b];
  if (!path) { path = bfs(b, a); dir = [b, a]; }
  if (!path) return { path: [], alternatives: 0, capped: false };
  const total = countPaths(dir[0], dir[1], 99);
  return { path, alternatives: Math.max(0, Math.min(total, 100) - 1), capped: total > 99 };
}

export function searchNodes(data: KeifuData, term: string): KeifuNode[] {
  const t = term.toLowerCase();
  return data.nodes.filter((n) =>
    n.id.toLowerCase().includes(t) || n.label.toLowerCase().includes(t) || (n.meta?.code ?? "").toLowerCase().includes(t));
}

export function roots(data: KeifuData): KeifuNode[] {
  const g = csr(data);
  return data.nodes.filter((_, i) => g.radjOff[i + 1]! - g.radjOff[i]! === 0);
}

export function leaves(data: KeifuData): KeifuNode[] {
  const g = csr(data);
  return data.nodes.filter((_, i) => g.adjOff[i + 1]! - g.adjOff[i]! === 0);
}

export interface Stats { nodes: number; edges: number; roots: number; leaves: number; maxDepth: number; multiParent: number }

export function stats(data: KeifuData): Stats {
  const g = csr(data);
  const nn = data.nodes.length;
  const indeg = new Int32Array(nn);
  let rootCount = 0, leafCount = 0, multiParent = 0;
  for (let i = 0; i < nn; i++) {
    const parents = g.radjOff[i + 1]! - g.radjOff[i]!;
    // Count only parents that resolve to a node (dangling edges excluded,
    // matching the pre-CSR behaviour).
    let resolved = 0;
    for (let k = g.radjOff[i]!; k < g.radjOff[i + 1]!; k++) if (g.from[g.radj[k]!]! >= 0) resolved++;
    indeg[i] = resolved;
    if (parents === 0) rootCount++;
    if (g.adjOff[i + 1]! - g.adjOff[i]! === 0) leafCount++;
    if (parents > 1) multiParent++;
  }
  const depth = new Int32Array(nn);
  const queue: number[] = [];
  for (let i = 0; i < nn; i++) if (indeg[i] === 0) queue.push(i);
  let maxDepth = 0;
  for (let qi = 0; qi < queue.length; qi++) {
    const v = queue[qi]!;
    if (depth[v]! > maxDepth) maxDepth = depth[v]!;
    for (let k = g.adjOff[v]!; k < g.adjOff[v + 1]!; k++) {
      const w = g.to[g.adj[k]!]!;
      if (w < 0) continue;
      if (depth[v]! + 1 > depth[w]!) depth[w] = depth[v]! + 1;
      if (--indeg[w] === 0) queue.push(w);
    }
  }
  return { nodes: nn, edges: data.edges.length, roots: rootCount, leaves: leafCount, maxDepth, multiParent };
}

const HUMAN_CAP = 30;

function hitLines(hits: QueryHit[], arrow: string, width: number): string[] {
  const lines = hits.slice(0, HUMAN_CAP).map((h) => fit(`${h.depth > PREFIX_CAP ? `… ${h.depth} ` : "  ".repeat(h.depth)}${arrow} ${h.id} (${h.label})`, width).trimEnd());
  if (hits.length > HUMAN_CAP) lines.push(`  … and ${hits.length - HUMAN_CAP} more (all with --json)`);
  return lines;
}

function nodeLines(nodes: KeifuNode[], width: number): string[] {
  const lines = nodes.slice(0, HUMAN_CAP).map((n) => fit(`  ${n.id} (${n.label})`, width).trimEnd());
  if (nodes.length > HUMAN_CAP) lines.push(`  … and ${nodes.length - HUMAN_CAP} more (all with --json)`);
  return lines;
}

/** Run one query verb and format the answer. Throws on an unknown id.
 *  Human output never exceeds `width` columns and folds long lists;
 *  JSON output is never truncated. */
export function runQuery(data: KeifuData, verb: QueryVerb, args: string[], json: boolean, width = 100, opts: { of?: string } = {}): string {
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const brief = (n: KeifuNode) => ({ id: n.id, label: n.label, ...(n.meta?.code ? { code: n.meta.code } : {}) });
  switch (verb) {
    case "ancestors":
    case "descendants": {
      const id = args[0]!;
      const hits = verb === "ancestors" ? ancestors(data, id) : descendants(data, id);
      if (json) return JSON.stringify({ schema: SCHEMA_VERSION, query: verb, id, count: hits.length, results: hits }, null, 1);
      const maxDepth = hits.reduce((m, h) => Math.max(m, h.depth), 0);
      return [
        fit(`${id} (${byId.get(id)?.label ?? id})`, width).trimEnd(),
        ...hitLines(hits, verb === "ancestors" ? "←" : "→", width),
        `${hits.length} ${verb}, max depth ${maxDepth}`,
      ].join("\n");
    }
    case "path": {
      const [a, b] = [args[0]!, args[1]!];
      const r = findPath(data, a, b);
      if (json) {
        return JSON.stringify({
          schema: SCHEMA_VERSION, query: "path", from: a, to: b, path: r.path,
          edges: r.path.slice(1).map((to, i) => ({ from: r.path[i], to })),
          alternatives: r.alternatives, capped: r.capped,
        }, null, 1);
      }
      if (!r.path.length) return `no path between ${a} and ${b}`;
      const alt = r.alternatives ? `; ${r.alternatives}${r.capped ? "+" : ""} other path${r.alternatives === 1 ? "" : "s"}` : "";
      return [fit(r.path.join(" → "), width).trimEnd(), `shortest, ${r.path.length - 1} edges${alt}`].join("\n");
    }
    case "node": {
      const node = requireNode(data, args[0]!);
      const { children, parents } = index(data);
      if (json) {
        return JSON.stringify({
          schema: SCHEMA_VERSION, query: "node", node,
          parents: (parents.get(node.id) ?? []).map((e) => e.from),
          children: (children.get(node.id) ?? []).map((e) => e.to),
        }, null, 1);
      }
      return detail(data, node).split("\n").map((l) => fit(l, width).trimEnd()).join("\n");
    }
    case "search": {
      const found = searchNodes(data, args[0]!);
      if (json) return JSON.stringify({ schema: SCHEMA_VERSION, query: "search", term: args[0], count: found.length, results: found.map(brief) }, null, 1);
      return [...nodeLines(found, width), `${found.length} match${found.length === 1 ? "" : "es"}`].join("\n");
    }
    case "roots":
    case "leaves": {
      const found = verb === "roots" ? roots(data) : leaves(data);
      if (json) return JSON.stringify({ schema: SCHEMA_VERSION, query: verb, count: found.length, results: found.map(brief) }, null, 1);
      return [...nodeLines(found, width), `${found.length} ${verb}`].join("\n");
    }
    case "where-used": {
      const id = args[0]!;
      const used = whereUsed(data, id);
      if (json) return JSON.stringify({ schema: SCHEMA_VERSION, query: verb, id, count: used.length, results: used }, null, 1);
      const lines = used.slice(0, HUMAN_CAP).map((u) => fit(`  ← ${u.id} (${u.label})${u.qty !== undefined ? ` ×${u.qty}` : ""}`, width).trimEnd());
      return [fit(`${id} (${byId.get(id)?.label ?? id})`, width).trimEnd(), ...lines,
        `${used.length} direct user${used.length === 1 ? "" : "s"}`].join("\n");
    }
    case "qty": {
      const id = args[0]!;
      if (opts.of !== undefined) {
        const part = opts.of;
        const qty = qtyOf(data, id, part);
        if (json) return JSON.stringify({ schema: SCHEMA_VERSION, query: verb, id, of: part, qty }, null, 1);
        return [
          fit(`one ${id} (${byId.get(id)?.label ?? id}) needs:`, width).trimEnd(),
          fit(`  ${part} (${byId.get(part)?.label ?? part}) ×${qty}`, width).trimEnd(),
        ].join("\n");
      }
      const roll = qtyRollup(data, id);
      if (json) return JSON.stringify({ schema: SCHEMA_VERSION, query: verb, id, count: roll.length, results: roll }, null, 1);
      const lines = roll.slice(0, HUMAN_CAP).map((r) => fit(`  ${r.id} (${r.label}) ×${r.qty}`, width).trimEnd());
      if (roll.length > HUMAN_CAP) lines.push(`  … and ${roll.length - HUMAN_CAP} more (all with --json)`);
      return [fit(`one ${id} (${byId.get(id)?.label ?? id}) needs:`, width).trimEnd(), ...lines].join("\n");
    }
    case "stats": {
      const st = stats(data);
      if (json) return JSON.stringify({ schema: SCHEMA_VERSION, query: "stats", ...st }, null, 1);
      return [
        `nodes: ${st.nodes}`, `edges: ${st.edges}`, `roots: ${st.roots}`,
        `leaves: ${st.leaves}`, `max depth: ${st.maxDepth}`, `multi-parent: ${st.multiParent}`,
      ].join("\n");
    }
  }
}

// ---------- validation: report malformed data by name, never mislead ----------

export type Problem =
  | { kind: "duplicate-id"; id: string; count: number }
  | { kind: "dangling-edge"; from: string; to: string; missing: "from" | "to" | "both" }
  | { kind: "cycle"; path: string[] };

export function validate(data: KeifuData): Problem[] {
  const problems: Problem[] = [];
  const counts = new Map<string, number>();
  for (const n of data.nodes) counts.set(n.id, (counts.get(n.id) ?? 0) + 1);
  for (const [id, count] of counts) if (count > 1) problems.push({ kind: "duplicate-id", id, count });
  const ids = new Set(counts.keys());
  for (const e of data.edges) {
    const mf = !ids.has(e.from), mt = !ids.has(e.to);
    if (mf || mt) problems.push({ kind: "dangling-edge", from: e.from, to: e.to, missing: mf && mt ? "both" : mf ? "from" : "to" });
  }
  // Cycles: iterative DFS with colours over the CSR adjacency (deep
  // lineages must not overflow the call stack); report each back-edge
  // cycle once, with its path.
  const g = csr(data);
  const nn = data.nodes.length;
  const state = new Uint8Array(nn); // 1 = on stack, 2 = done
  const seenCycle = new Set<string>();
  let cycleCount = 0;
  for (let start = 0; start < nn; start++) {
    if (state[start] !== 0) continue;
    const stack: { v: number; next: number }[] = [{ v: start, next: g.adjOff[start]! }];
    const path: number[] = [start];
    state[start] = 1;
    while (stack.length) {
      const frame = stack[stack.length - 1]!;
      if (frame.next >= g.adjOff[frame.v + 1]!) {
        stack.pop(); path.pop(); state[frame.v] = 2;
        continue;
      }
      const w = g.to[g.adj[frame.next++]!]!;
      if (w < 0) continue;
      if (state[w] === 1) {
        const cycIdx = [...path.slice(path.indexOf(w)), w];
        const cyc = cycIdx.map((i) => data.nodes[i]!.id);
        const key = [...new Set(cyc)].sort().join("\0");
        if (!seenCycle.has(key) && cycleCount < 10) {
          seenCycle.add(key); cycleCount++;
          problems.push({ kind: "cycle", path: cyc });
        }
      } else if (state[w] === 0) {
        state[w] = 1;
        stack.push({ v: w, next: g.adjOff[w]! });
        path.push(w);
      }
    }
  }
  return problems;
}

export function formatProblems(problems: Problem[], source: string): string {
  const lines = [`keifu-tui: ${source}: ${problems.length} problem${problems.length === 1 ? "" : "s"} in the data:`];
  for (const p of problems) {
    if (p.kind === "duplicate-id") lines.push(`  duplicate id: ${p.id} appears ${p.count} times`);
    else if (p.kind === "dangling-edge") lines.push(`  dangling edge: ${p.from} -> ${p.to} (${p.missing === "both" ? "both ends" : p.missing} not in nodes)`);
    else lines.push(`  cycle: ${p.path.join(" -> ")}`);
  }
  lines.push("Fix the data and run again; keifu-tui does not repair it for you.");
  return lines.join("\n");
}

// ---------- diff: what changed between two lineage files ----------

export interface NodeChange { id: string; fields: Record<string, [unknown, unknown]> }
export interface EdgeChange { from: string; to: string; fields: Record<string, [unknown, unknown]> }
export interface Diff {
  added: { nodes: KeifuNode[]; edges: KeifuEdge[] };
  removed: { nodes: KeifuNode[]; edges: KeifuEdge[] };
  changed: { nodes: NodeChange[]; edges: EdgeChange[] };
}

const NODE_FIELDS = ["label", "kind", "group", "day", "superseded"] as const;
const META_FIELDS = ["code", "note", "role"] as const;
const EDGE_FIELDS = ["qty", "label", "type", "day"] as const;
const edgeKey = (e: KeifuEdge) => `${e.from}\0${e.to}`;

export function diffData(a: KeifuData, b: KeifuData): Diff {
  const aNodes = new Map(a.nodes.map((n) => [n.id, n]));
  const bNodes = new Map(b.nodes.map((n) => [n.id, n]));
  const diff: Diff = { added: { nodes: [], edges: [] }, removed: { nodes: [], edges: [] }, changed: { nodes: [], edges: [] } };
  for (const n of b.nodes) if (!aNodes.has(n.id)) diff.added.nodes.push(n);
  for (const n of a.nodes) {
    const m = bNodes.get(n.id);
    if (!m) { diff.removed.nodes.push(n); continue; }
    const fields: Record<string, [unknown, unknown]> = {};
    for (const f of NODE_FIELDS) if (n[f] !== m[f]) fields[f] = [n[f] ?? null, m[f] ?? null];
    for (const f of META_FIELDS)
      if ((n.meta?.[f] ?? null) !== (m.meta?.[f] ?? null)) fields[`meta.${f}`] = [n.meta?.[f] ?? null, m.meta?.[f] ?? null];
    if (Object.keys(fields).length) diff.changed.nodes.push({ id: n.id, fields });
  }
  const groupEdges = (edges: KeifuEdge[]) => {
    const g = new Map<string, KeifuEdge[]>();
    for (const e of edges) (g.get(edgeKey(e)) ?? g.set(edgeKey(e), []).get(edgeKey(e))!).push(e);
    return g;
  };
  const aGroups = groupEdges(a.edges), bGroups = groupEdges(b.edges);
  const sameEdge = (x: KeifuEdge, y: KeifuEdge) => EDGE_FIELDS.every((f) => x[f] === y[f]);
  for (const key of new Set([...aGroups.keys(), ...bGroups.keys()])) {
    const as = [...(aGroups.get(key) ?? [])], bs = [...(bGroups.get(key) ?? [])];
    for (let i = as.length - 1; i >= 0; i--) {
      const j = bs.findIndex((y) => sameEdge(as[i]!, y));
      if (j >= 0) { as.splice(i, 1); bs.splice(j, 1); }
    }
    while (as.length && bs.length) {
      const e = as.shift()!, m = bs.shift()!;
      const fields: Record<string, [unknown, unknown]> = {};
      for (const f of EDGE_FIELDS) if (e[f] !== m[f]) fields[f] = [e[f] ?? null, m[f] ?? null];
      if (Object.keys(fields).length) diff.changed.edges.push({ from: e.from, to: e.to, fields });
    }
    diff.removed.edges.push(...as);
    diff.added.edges.push(...bs);
  }
  return diff;
}

export function diffIsEmpty(d: Diff): boolean {
  return !d.added.nodes.length && !d.added.edges.length && !d.removed.nodes.length &&
    !d.removed.edges.length && !d.changed.nodes.length && !d.changed.edges.length;
}

export function runDiff(a: KeifuData, b: KeifuData, json: boolean, width = 100): string {
  const d = diffData(a, b);
  if (json) return JSON.stringify({ schema: SCHEMA_VERSION, diff: d }, null, 1);
  if (diffIsEmpty(d)) return "no differences";
  const lines: string[] = [];
  const section = (title: string, items: string[]) => {
    if (!items.length) return;
    lines.push(`${title} (${items.length}):`);
    for (const it of items.slice(0, HUMAN_CAP)) lines.push(fit(`  ${it}`, width).trimEnd());
    if (items.length > HUMAN_CAP) lines.push(`  … and ${items.length - HUMAN_CAP} more (all with --json)`);
  };
  const nodeItem = (sign: string) => (n: KeifuNode) => `${sign} ${n.id} (${n.label})`;
  const edgeItem = (sign: string) => (e: KeifuEdge) => `${sign} ${e.from} -> ${e.to}${e.qty !== undefined ? ` ×${e.qty}` : ""}`;
  const fieldText = (fields: Record<string, [unknown, unknown]>) =>
    Object.entries(fields).map(([f, [o, n]]) => `${f}: ${JSON.stringify(o)} -> ${JSON.stringify(n)}`).join(", ");
  section("added nodes", d.added.nodes.map(nodeItem("+")));
  section("removed nodes", d.removed.nodes.map(nodeItem("-")));
  section("changed nodes", d.changed.nodes.map((c) => `~ ${c.id} (${fieldText(c.fields)})`));
  section("added edges", d.added.edges.map(edgeItem("+")));
  section("removed edges", d.removed.edges.map(edgeItem("-")));
  section("changed edges", d.changed.edges.map((c) => `~ ${c.from} -> ${c.to} (${fieldText(c.fields)})`));
  const total = d.added.nodes.length + d.removed.nodes.length + d.changed.nodes.length +
    d.added.edges.length + d.removed.edges.length + d.changed.edges.length;
  lines.push(`${total} change${total === 1 ? "" : "s"}`);
  return lines.join("\n");
}

/** Merged view of two files for display: union of nodes/edges (the newer
 *  side wins for changed entries, removed entries stay visible) plus
 *  per-node and per-edge status maps. Judgement rules are diffData's,
 *  unchanged. Marks are exact: an edge-only change marks that edge's
 *  line (with ×old→×new), never every occurrence of the target node. */
export function mergeDiff(a: KeifuData, b: KeifuData): { data: KeifuData; marks: Map<string, DiffStatus>; edgeMarks: Map<string, EdgeMark> } {
  const d = diffData(a, b);
  const marks = new Map<string, DiffStatus>();
  for (const n of d.added.nodes) marks.set(n.id, "added");
  for (const n of d.removed.nodes) marks.set(n.id, "removed");
  for (const c of d.changed.nodes) marks.set(c.id, "changed");
  const edgeMarks = new Map<string, EdgeMark>();
  for (const e of d.added.edges) edgeMarks.set(edgeMarkKey(e.from, e.to, e.qty), { status: "added" });
  for (const e of d.removed.edges) edgeMarks.set(edgeMarkKey(e.from, e.to, e.qty), { status: "removed" });
  for (const c of d.changed.edges) {
    const newQty = (c.fields.qty?.[1] ?? undefined) as number | undefined;
    const oldQty = (c.fields.qty?.[0] ?? undefined) as number | undefined;
    const note = c.fields.qty ? `×${oldQty ?? 1}→×${newQty ?? 1}` : undefined;
    // The merged tree carries the new edge, so key by its new qty; when
    // qty did not change, find the surviving edge's qty in b.
    const qty = c.fields.qty ? newQty : b.edges.find((e) => e.from === c.from && e.to === c.to)?.qty;
    edgeMarks.set(edgeMarkKey(c.from, c.to, qty), { status: "changed", ...(note ? { note } : {}) });
  }
  const nodes = [...b.nodes, ...d.removed.nodes];
  const seenEdge = new Set<string>();
  const edges: KeifuEdge[] = [];
  for (const e of [...b.edges, ...d.removed.edges]) {
    const k = `${e.from}\0${e.to}\0${e.qty ?? ""}\0${e.label ?? ""}\0${e.type ?? ""}\0${e.day ?? ""}`;
    if (seenEdge.has(k)) continue;
    seenEdge.add(k);
    edges.push(e);
  }
  return { data: { nodes, edges, events: b.events, dates: b.dates }, marks, edgeMarks };
}

interface Args { file?: string; view: View; print: boolean; help: boolean; version: boolean; splash: boolean; json: boolean; exitCode: boolean; theme?: string; completions?: string; query?: { verb: QueryVerb; args: string[]; of?: string }; diff?: [string, string] }
export function parseArgs(argv: string[]): Args {
  const args: Args = { view: "tree", print: false, help: false, version: false, splash: true, json: false, exitCode: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "-h" || a === "--help") args.help = true;
    else if (a === "-v" || a === "--version") args.version = true;
    else if (a === "--print") args.print = true;
    else if (a === "--json") args.json = true;
    else if (a === "--query") {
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
      const [fa, fb] = [argv[i + 1], argv[i + 2]];
      if (!fa || !fb || fa.startsWith("--") || fb.startsWith("--")) throw new Error("--diff needs two files: --diff <a.json> <b.json>");
      args.diff = [fa, fb];
      i += 2;
    }
    else if (a === "--no-splash") args.splash = false;
    else if (a === "--theme") args.theme = argv[++i];
    else if (a.startsWith("--theme=")) args.theme = a.slice(8);
    else if (a === "--exit-code") args.exitCode = true;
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
  return args;
}

const HELP = `keifu-tui — the terminal layer for keifu

Usage:
  keifu-tui <data.json> [--view tree|list|timeline|graph] [--print] [--no-splash]
  keifu-tui <data.json> --query <verb> [args] [--json]
    verbs: ancestors <id> | descendants <id> | path <id> <id> | node <id>
           search <term> | roots | leaves | stats
           where-used <id> | qty <id> [--of <part>]
             (direct users / quantity roll-up / one part's count)
    --json also shapes --print output. Queries are read-only.
  keifu-tui --diff <a.json> <b.json> [--json] [--exit-code] [--print]
    Show added / removed / changed nodes and edges. Read-only.
    In a terminal it opens the merged tree with + / - / ~ marks;
    --print shows the same marked tree as plain text.
    --exit-code makes --diff exit 1 when there are differences.
  keifu-tui --completions bash|zsh|fish
  keifu-tui --version
    Print a shell completion script.

  Use - as the file to read from stdin:  cat bom.json | keifu-tui - --print
  NO_COLOR turns colour off; TERM=dumb falls back to plain text.
  --theme hc (or KEIFU_THEME=hc) is the one high-contrast theme:
  white on black, yellow as the only accent. NO_COLOR wins over it.
  Malformed data (duplicate ids, dangling edges, cycles) is reported
  by name and nothing is drawn.

Exit codes: 0 ok · 1 data or query error · 2 usage error.
  --diff exits 0 when the comparison ran, differences or not.

Keys (interactive TUI):
  Tab / 1-4   switch view      ↑↓ / j k   move selection
  PgUp / PgDn jump 10          g / G      top / bottom
  m / click ●─◉  menu          i          import JSON
  /           search           n          next match
  Enter       re-root here     Backspace  back to all roots
  u           where-used tree  z / Space  fold / unfold
  [ / ]       right pane: detail / needs / used-by
  s           replay splash    h          help
  q           quit

Without a TTY (or with --print) it is a plain CLI: one view as text.

Data: the keifu grammar — { nodes, edges, events?, dates? }.
Same file as @taisukey/keifu. Zero runtime dependencies.`;

// Data is untrusted text: strip control characters so a label cannot
// smuggle escape sequences (e.g. OSC 52 clipboard writes) to the terminal.
export function stripControls(value: unknown): unknown {
  if (typeof value === "string") return value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "");
  if (Array.isArray(value)) return value.map(stripControls);
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[stripControls(k) as string] = stripControls(v);
    return out;
  }
  return value;
}

export function expandTilde(path: string): string {
  return path === "~" ? homedir() : path.startsWith("~/") ? homedir() + path.slice(1) : path;
}

export function loadData(path: string): KeifuData {
  const raw: unknown = stripControls(JSON.parse(readFileSync(path === "-" ? 0 : expandTilde(path), "utf8")));
  if (typeof raw !== "object" || raw === null) throw new Error("data must be a JSON object");
  const d = raw as Partial<KeifuData>;
  if (!Array.isArray(d.nodes) || !Array.isArray(d.edges)) throw new Error("data needs `nodes` and `edges` arrays");
  d.nodes.forEach((n, i) => {
    if (typeof n !== "object" || n === null || typeof n.id !== "string" || typeof n.label !== "string")
      throw new Error(`nodes[${i}] needs string \`id\` and \`label\``);
  });
  d.edges.forEach((e, i) => {
    if (typeof e !== "object" || e === null || typeof e.from !== "string" || typeof e.to !== "string")
      throw new Error(`edges[${i}] needs string \`from\` and \`to\``);
    if (e.qty !== undefined && (typeof e.qty !== "number" || !Number.isFinite(e.qty)))
      throw new Error(`edges[${i}].qty must be a finite number`);
    if (e.day !== undefined && (typeof e.day !== "number" || !Number.isFinite(e.day)))
      throw new Error(`edges[${i}].day must be a finite number`);
  });
  if (d.events !== undefined) {
    if (!Array.isArray(d.events)) throw new Error("`events` must be an array of { day, text }");
    d.events.forEach((ev, i) => {
      if (typeof ev !== "object" || ev === null || typeof ev.day !== "number" || !Number.isFinite(ev.day) || typeof ev.text !== "string")
        throw new Error(`events[${i}] needs a finite number \`day\` and string \`text\``);
    });
  }
  if (d.dates !== undefined) {
    if (!Array.isArray(d.dates) || d.dates.some((x) => typeof x !== "string"))
      throw new Error("`dates` must be an array of strings");
  }
  return d as KeifuData;
}

// ---------- menu (experiment 5: Finder-style menu on the mini mark) ----------

export interface MenuItem { id: string; label: string; shortcut?: string; separator?: boolean }
export const MENU_ITEMS: MenuItem[] = [
  { id: "import", label: "Import JSON…", shortcut: "i" },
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
  "│  i               import JSON       │",
  "│  / search, n     next match        │",
  "│  Enter / Bksp    re-root / back    │",
  "│  u               where-used tree   │",
  "│  z / Space       fold / unfold     │",
  "│  [ / ]           detail/needs/used │",
  "│  m, click mark   open the menu     │",
  "│  s               replay splash     │",
  "│  wheel           scroll selection  │",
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
    out[t] = spliceCols(out[t]!, left, line).replace(/\s+$/, "");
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
export interface UiModel { key: string; lines: FrameLine[]; order: string[]; rows: number[] }
export interface UiCtx { data: KeifuData; model?: UiModel }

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
    status: `loaded: ${path} (${data.nodes.length} nodes)`,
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

function moveSel(s: UiState, ctx: UiCtx, d: number): UiState {
  const { lines, rows } = modelFor(s, ctx);
  if (!rows.length) return s;
  const cur = Math.max(0, rows.indexOf(s.selRow));
  const selRow = rows[Math.min(rows.length - 1, Math.max(0, cur + d))]!;
  return { ...s, selRow, selectedId: lines[selRow]?.nodeId };
}
function jumpToRow(s: UiState, ctx: UiCtx, row: number): UiState {
  const { lines } = modelFor(s, ctx);
  return lines[row]?.nodeId ? { ...s, selRow: row, selectedId: lines[row]!.nodeId } : s;
}
function findNext(s: UiState, ctx: UiCtx, term: string, from: number): UiState {
  const t = term.toLowerCase();
  const { lines } = modelFor(s, ctx);
  for (let k = 1; k <= lines.length; k++) {
    const i = (from + k) % lines.length;
    const l = lines[i]!;
    if (l.nodeId && (l.text.toLowerCase().includes(t) || l.nodeId.toLowerCase().includes(t)))
      return { ...s, selRow: i, selectedId: l.nodeId, status: `/${term} — ${l.nodeId}` };
  }
  return { ...s, status: `/${term} — no match` };
}
function setView(s: UiState, ctx: UiCtx, v: View): UiState {
  const next = { ...s, view: v };
  const t = navTarget(modelFor(next, ctx).lines, s.selectedId);
  return { ...next, selRow: t.selRow, selectedId: t.selectedId ?? s.selectedId };
}
/** The one place rootId/reverse change: push/pop the nav stack and resync
 *  row+id against the new lines. */
function gotoNav(s: UiState, ctx: UiCtx, target: NavState, push = true): UiState {
  const next: UiState = {
    ...s, view: "tree", rootId: target.rootId, reverse: target.reverse,
    navStack: push ? [...s.navStack, { rootId: s.rootId, reverse: s.reverse }] : s.navStack,
  };
  const t = navTarget(modelFor(next, ctx).lines, s.selectedId);
  return { ...next, selRow: t.selRow, selectedId: t.selectedId };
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
    if (key === "\x7f" || key === "\x08") return { ...s, promptText: s.promptText.slice(0, -1) };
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
  if (key === "q" || key === "\x03") return { ...s, effect: "quit" };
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
    return { ...next, selRow: t.selRow, selectedId: t.selectedId };
  }
  if (key === "[" || key === "]") {
    const i = DETAIL_TABS.indexOf(s.detailTab);
    const detailTab = DETAIL_TABS[(i + (key === "]" ? 1 : DETAIL_TABS.length - 1)) % DETAIL_TABS.length]!;
    return { ...s, detailTab, status: `pane: ${detailTab}` };
  }
  if (key === "n" && s.searchTerm) return findNext(s, ctx, s.searchTerm, s.selRow);
  return unhandled;
}

/** One mouse press (SGR button + 1-based x/y) through the UI. Wheel is
 *  buttons 64/65. Mouse never clears the status line. */
export function stepMouse(s0: UiState, btn: number, x: number, y: number, ctx: UiCtx): UiState {
  const s: UiState = { ...s0, effect: "none", importPath: undefined };
  if (btn === 64) return s.mode === "main" ? moveSel(s, ctx, -1) : s;
  if (btn === 65) return s.mode === "main" ? moveSel(s, ctx, 1) : s;
  if (btn !== 0) return s;
  if (s.mode === "help") return { ...s, mode: "main" };
  if (s.mode === "menu") {
    const lineIdx = y - 1 - 1; // screen row (1-based y) -> menu box line (box top at screen row 2)
    const itemIdx = menuItemAtLine(lineIdx);
    if (x >= 2 && x <= 1 + MENU_W && itemIdx >= 0)
      return activateMenu({ ...s, menuCursor: itemIdx }, ctx, itemIdx);
    return { ...s, mode: "main" };
  }
  if (s.mode === "main" && y === 1 && x <= 7) return openMenu(s);
  return s;
}

function interactive(initialData: KeifuData, initial: View, splash = true, color = true, hc = false, diffMarks?: ReadonlyMap<string, DiffStatus>, diffStatus = "", diffEdgeMarks?: ReadonlyMap<string, EdgeMark>): void {
  let data = initialData;
  let state = { ...initialUiState(data, initial, diffMarks, diffEdgeMarks), status: diffStatus };
  // View model cache: rebuilt only when data identity or view shape changes.
  let modelCache: { data: KeifuData; model: UiModel } | undefined;
  const ctx = (): UiCtx => {
    if (!modelCache || modelCache.data !== data || modelCache.model.key !== modelKeyOf(state))
      modelCache = { data, model: viewModel(data, state) };
    return { data, model: modelCache.model };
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
    const f = buildFrame(data, state.view, state.selectedId, W, out.rows ?? 30, state.selRow, treeOptsOf(state), c.model, state.detailTab);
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
    if (state.mode === "menu") {
      const padded = menuLines(state.menuCursor).map((l) => l + " ".repeat(Math.max(0, f.leftW - MENU_W)));
      lines = overlayLines(lines, padded, 1, 1);
    }
    if (state.mode === "help") lines = overlayLines(lines, HELP_LINES, 2, 4);
    if (state.mode === "prompt") lines[lines.length - 1] = fit(` import JSON path: ${state.promptText}▮`, W);
    else if (state.mode === "search") lines[lines.length - 1] = fit(` /${state.promptText}▮`, W);
    else if (state.status) lines[lines.length - 1] = fit(` ${state.status}`, W);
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
  for (const sig of ["SIGTERM", "SIGHUP", "SIGINT"] as const)
    process.on(sig, () => { restore(); process.exit(0); });
  const quit = () => { restore(); process.exit(0); };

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
        (args.theme ?? process.env.KEIFU_THEME) === "hc", marks, status, edgeMarks);
      return 0;
    }
    console.log(runDiff(a, b, args.json, process.stdout.columns ?? 100));
    return args.exitCode && !diffIsEmpty(d) ? 1 : 0;
  }
  if (!args.file) { console.log(HELP); return 2; }
  const data = loadChecked(args.file, args.json);
  if (!data) return 1;
  if (args.query) {
    try {
      console.log(runQuery(data, args.query.verb, args.query.args, args.json, process.stdout.columns ?? 100, { of: args.query.of }));
      return 0;
    } catch (e) {
      console.error(`keifu-tui: ${(e as Error).message}`);
      return 1;
    }
  }
  const dumb = process.env.TERM === "dumb";
  if (!args.print && !args.json && !dumb && process.stdout.isTTY) {
    interactive(data, args.view, args.splash, process.env.NO_COLOR === undefined,
      (args.theme ?? process.env.KEIFU_THEME) === "hc");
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
