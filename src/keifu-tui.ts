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
import { readFileSync } from "node:fs";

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

export function index(data: KeifuData) {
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

export function renderTree(data: KeifuData): string {
  const { byId, children, parents } = index(data);
  const roots = data.nodes.filter((n) => !(parents.get(n.id)?.length));
  const lines: string[] = [];
  const walk = (node: KeifuNode, prefix: string, isLast: boolean, isRoot: boolean, path: Set<string>) => {
    lines.push(isRoot ? label(node) : `${prefix}${isLast ? "└─ " : "├─ "}${label(node)}`);
    if (path.has(node.id)) { lines.push(`${prefix}${isLast ? "   " : "│  "}↩ (cycle)`); return; }
    const nextPath = new Set(path).add(node.id);
    const kids = children.get(node.id) ?? [];
    kids.forEach((e, i) => {
      const child = byId.get(e.to);
      if (!child) return;
      const last = i === kids.length - 1;
      const childPrefix = isRoot ? "" : `${prefix}${isLast ? "   " : "│  "}`;
      // edge suffix is shown on the child's line
      const saved = child.label;
      const walkChild = { ...child, label: `${saved}${edgeSuffix(e)}` } as KeifuNode;
      // meta.code belongs to the child; the spread keeps it
      walk(walkChild, childPrefix, last, false, nextPath);
    });
  };
  for (const r of roots) walk(r, "", true, true, new Set());
  if (!roots.length && data.nodes.length) lines.push("(no root nodes — every node has a parent; check for a cycle)");
  return lines.join("\n");
}

export function renderList(data: KeifuData): string {
  const { children, parents } = index(data);
  const groups = new Map<string, KeifuNode[]>();
  for (const n of data.nodes) {
    const g = n.group ?? n.kind ?? "(ungrouped)";
    (groups.get(g) ?? groups.set(g, []).get(g)!).push(n);
  }
  const lines: string[] = [];
  for (const [g, nodes] of [...groups.entries()].sort()) {
    lines.push(`## ${g}`);
    for (const n of nodes) {
      const out = children.get(n.id)?.length ?? 0;
      const into = parents.get(n.id)?.length ?? 0;
      const role = n.meta?.role ? ` — ${n.meta.role}` : "";
      lines.push(`  • ${label(n)}${role}  (in ${into} / out ${out})`);
    }
  }
  return lines.join("\n");
}

export function renderTimeline(data: KeifuData): string {
  const days = new Set<number>();
  for (const n of data.nodes) if (n.day != null) days.add(n.day);
  for (const e of data.events ?? []) days.add(e.day);
  if (!days.size) return "(no day data — nodes and events carry no `day`)";
  const lines: string[] = [];
  for (const d of [...days].sort((a, b) => a - b)) {
    const date = data.dates?.[d] ? ` ${data.dates[d]}` : "";
    lines.push(`Day ${d}${date}`);
    for (const ev of (data.events ?? []).filter((e) => e.day === d)) lines.push(`  ★ ${ev.text}`);
    for (const n of data.nodes.filter((n) => n.day === d)) lines.push(`  • ${label(n)}`);
  }
  return lines.join("\n");
}

export function renderGraph(data: KeifuData): string {
  const { byId, children, parents } = index(data);
  const name = (id: string) => byId.get(id)?.label ?? id;
  const lines: string[] = [];
  for (const n of data.nodes) {
    const kids = (children.get(n.id) ?? []).map((e) => `${name(e.to)}${edgeSuffix(e)}`);
    const pars = (parents.get(n.id) ?? []).map((e) => name(e.from));
    lines.push(label(n));
    if (pars.length) lines.push(`  ← ${pars.join(", ")}`);
    if (kids.length) lines.push(`  → ${kids.join(", ")}`);
    if (!pars.length && !kids.length) lines.push(`  (isolated)`);
  }
  return lines.join("\n");
}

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

// ---------- TUI frame (paned, OpenCode-style layout) ----------

export interface FrameLine { text: string; nodeId?: string }

/** View body as lines, each node line carrying its node id for selection. */
export function viewLines(data: KeifuData, view: View): FrameLine[] {
  if (view === "tree") {
    // Rebuild the tree walk with ids attached.
    const { byId, children, parents } = index(data);
    const out: FrameLine[] = [];
    const walk = (node: KeifuNode, prefix: string, isLast: boolean, isRoot: boolean, path: Set<string>, suffix: string) => {
      out.push({ text: isRoot ? `${label(node)}${suffix}` : `${prefix}${isLast ? "└─ " : "├─ "}${label(node)}${suffix}`, nodeId: node.id });
      if (path.has(node.id)) { out.push({ text: `${prefix}${isLast ? "   " : "│  "}↩ (cycle)` }); return; }
      const next = new Set(path).add(node.id);
      const kids = children.get(node.id) ?? [];
      kids.forEach((e, i) => {
        const c = byId.get(e.to); if (!c) return;
        walk(c, isRoot ? "" : `${prefix}${isLast ? "   " : "│  "}`, i === kids.length - 1, false, next, edgeSuffix(e));
      });
    };
    for (const r of data.nodes.filter((n) => !(parents.get(n.id)?.length))) walk(r, "", true, true, new Set(), "");
    return out.length ? out : data.nodes.map((n) => ({ text: label(n), nodeId: n.id }));
  }
  if (view === "list") {
    const lines: FrameLine[] = [];
    let group = "";
    for (const line of renderList(data).split("\n")) {
      if (line.startsWith("## ")) { group = line; lines.push({ text: line }); continue; }
      const m = line.trim();
      const node = data.nodes.find((n) => m.startsWith("• " + n.label));
      lines.push({ text: line, nodeId: node?.id });
    }
    void group;
    return lines;
  }
  if (view === "timeline") {
    return renderTimeline(data).split("\n").map((line) => {
      const node = data.nodes.find((n) => line.trim().startsWith("• " + n.label));
      return { text: line, nodeId: node?.id };
    });
  }
  return renderGraph(data).split("\n").map((line) => {
    const node = data.nodes.find((n) => line === label(n));
    return { text: line, nodeId: node?.id };
  });
}

/** Node ids in the order the current view presents them (selection order). */
export function viewOrder(data: KeifuData, view: View): string[] {
  const seen: string[] = [];
  for (const l of viewLines(data, view)) if (l.nodeId && !seen.includes(l.nodeId)) seen.push(l.nodeId);
  return seen;
}

/** Display width of one code point: 2 for East-Asian wide / fullwidth / emoji, 0 for combining & controls, else 1. A small wcwidth, no dependency. */
export function charWidth(cp: number): number {
  if (cp === 0) return 0;
  if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if (cp >= 0x300 && cp <= 0x36f) return 0; // combining diacritics
  if (
    (cp >= 0x1100 && cp <= 0x115f) || // Hangul Jamo
    (cp >= 0x2e80 && cp <= 0xa4cf) || // CJK radicals … Yi
    (cp >= 0xac00 && cp <= 0xd7a3) || // Hangul syllables
    (cp >= 0xf900 && cp <= 0xfaff) || // CJK compatibility ideographs
    (cp >= 0xfe30 && cp <= 0xfe6f) || // CJK compatibility forms
    (cp >= 0xff00 && cp <= 0xff60) || // fullwidth forms
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) || // emoji blocks
    (cp >= 0x20000 && cp <= 0x3fffd) // CJK extension planes
  ) return 2;
  return 1;
}
export function strWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += charWidth(ch.codePointAt(0)!);
  return w;
}
const visLen = (s: string) => strWidth(s);
function fit(s: string, w: number): string {
  if (strWidth(s) <= w) return s + " ".repeat(w - strWidth(s));
  let out = "";
  let used = 0;
  for (const ch of s) {
    const cw = charWidth(ch.codePointAt(0)!);
    if (used + cw > w - 1) break;
    out += ch; used += cw;
  }
  return out + "…" + " ".repeat(Math.max(0, w - used - 1));
}
function wrap(s: string, w: number): string[] {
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

export interface Frame { header: string; top: string; rows: { left: string; right: string; selected: boolean }[]; bottom: string; footer: string }

export function buildFrame(data: KeifuData, view: View, selectedId: string | undefined, width = 100, height = 30): Frame {
  const w = Math.max(40, width);
  const leftW = Math.floor((w - 3) * 0.58);
  const rightW = w - 3 - leftW;
  const bodyH = Math.max(3, height - 5);
  const lines = viewLines(data, view);
  const order = viewOrder(data, view);
  const selIdx = Math.max(0, lines.findIndex((l) => l.nodeId === selectedId));
  let start = 0;
  if (selIdx >= bodyH) start = selIdx - bodyH + 1;
  const visible = lines.slice(start, start + bodyH);
  const node = data.nodes.find((n) => n.id === selectedId) ?? data.nodes[0];
  const detailLines = node ? detail(data, node).split("\n").flatMap((l) => wrap(l.trim(), rightW - 2)) : [];
  const tabs = VIEWS.map((v) => (v === view ? `[${v}]` : ` ${v} `)).join(" ");
  const counts = `${data.nodes.length} nodes / ${data.edges.length} edges`;
  const header = fit(` keifu-tui  ${tabs}`, w - visLen(counts) - 1) + " " + counts;
  const top = `┌ ${fit(view + " ", leftW - 2)}┬ ${fit("detail ", rightW - 2)}┐`.slice(0, w);
  const topBuilt = "┌" + "─".repeat(leftW) + "┬" + "─".repeat(rightW) + "┐";
  void top;
  const rows = Array.from({ length: bodyH }, (_, i) => {
    const l = visible[i];
    const r = detailLines[i] ?? "";
    return { left: fit(l ? " " + l.text : "", leftW), right: fit(r ? " " + r : "", rightW), selected: !!l && !!selectedId && l.nodeId === selectedId };
  });
  const bottom = "└" + "─".repeat(leftW) + "┴" + "─".repeat(rightW) + "┘";
  const pos = selectedId ? `${order.indexOf(selectedId) + 1}/${order.length}` : "";
  const footer = fit(` ↑↓/jk move · Tab view · 1-4 direct · g/G top/bottom · q quit`, w - visLen(pos) - 1) + " " + pos;
  return { header, top: topBuilt, rows, bottom, footer };
}

/** The full TUI screen as plain text (no escape codes) — used by tests and screenshots. */
export function renderFrame(data: KeifuData, view: View, selectedId: string | undefined, width = 100, height = 30): string {
  const f = buildFrame(data, view, selectedId, width, height);
  return [f.header, f.top, ...f.rows.map((r) => `│${r.left}│${r.right}│`), f.bottom, f.footer].join("\n");
}

// ---------- CLI ----------

interface Args { file?: string; view: View; print: boolean; help: boolean }
export function parseArgs(argv: string[]): Args {
  const args: Args = { view: "tree", print: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "-h" || a === "--help") args.help = true;
    else if (a === "--print") args.print = true;
    else if (a === "--view") {
      const v = argv[++i] as View;
      if (!VIEWS.includes(v)) throw new Error(`unknown view: ${String(v)} (use ${VIEWS.join(" | ")})`);
      args.view = v;
    } else if (a.startsWith("--view=")) {
      const v = a.slice(7) as View;
      if (!VIEWS.includes(v)) throw new Error(`unknown view: ${v} (use ${VIEWS.join(" | ")})`);
      args.view = v;
    } else if (!a.startsWith("-") && !args.file) args.file = a;
    else throw new Error(`unknown argument: ${a}`);
  }
  return args;
}

const HELP = `keifu-tui — the terminal layer for keifu

Usage:
  keifu-tui <data.json> [--view tree|list|timeline|graph] [--print]

Keys (interactive TUI):
  Tab / 1-4   switch view      ↑↓ / j k   move selection
  PgUp / PgDn jump 10          g / G      top / bottom
  q           quit

Without a TTY (or with --print) it is a plain CLI: one view as text.

Data: the keifu grammar — { nodes, edges, events?, dates? }.
Same file as @taisukey/keifu. Zero runtime dependencies.`;

export function loadData(path: string): KeifuData {
  const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (typeof raw !== "object" || raw === null) throw new Error("data must be a JSON object");
  const d = raw as Partial<KeifuData>;
  if (!Array.isArray(d.nodes) || !Array.isArray(d.edges)) throw new Error("data needs `nodes` and `edges` arrays");
  return d as KeifuData;
}

// ---------- interactive ----------

function interactive(data: KeifuData, initial: View): void {
  let view: View = initial;
  let selectedId: string | undefined = viewOrder(data, view)[0];
  const out = process.stdout;
  const draw = () => {
    const f = buildFrame(data, view, selectedId, out.columns ?? 100, out.rows ?? 30);
    const lines = [f.header, f.top];
    for (const r of f.rows) {
      const left = r.selected ? `\x1b[48;5;24m\x1b[97m${r.left}\x1b[0m` : r.left;
      lines.push(`│${left}│${r.right}│`);
    }
    lines.push(f.bottom, f.footer);
    out.write("\x1b[H" + lines.join("\n"));
  };
  const move = (d: number) => {
    const order = viewOrder(data, view);
    const i = Math.max(0, order.indexOf(selectedId ?? order[0]!));
    selectedId = order[Math.min(order.length - 1, Math.max(0, i + d))];
  };
  const setView = (v: View) => {
    view = v;
    const order = viewOrder(data, view);
    if (!selectedId || !order.includes(selectedId)) selectedId = order[0];
  };
  const quit = () => { out.write("\x1b[?1049l\x1b[?25h"); process.exit(0); };
  out.write("\x1b[?1049h\x1b[?25l");
  process.stdin.setRawMode?.(true);
  process.stdin.resume();
  process.stdin.setEncoding("utf8");
  process.stdout.on("resize", draw);
  draw();
  process.stdin.on("data", (key: string) => {
    if (key === "q" || key === "\x03") return quit();
    else if (key === "\t") setView(VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]!);
    else if (["1", "2", "3", "4"].includes(key)) setView(VIEWS[Number(key) - 1]!);
    else if (key === "\x1b[B" || key === "j") move(1);
    else if (key === "\x1b[A" || key === "k") move(-1);
    else if (key === "\x1b[6~") move(10);
    else if (key === "\x1b[5~") move(-10);
    else if (key === "g") { const o = viewOrder(data, view); selectedId = o[0]; }
    else if (key === "G") { const o = viewOrder(data, view); selectedId = o[o.length - 1]; }
    else return;
    draw();
  });
}

function main(argv: string[]): number {
  let args: Args;
  try { args = parseArgs(argv); } catch (e) { console.error(`keifu-tui: ${(e as Error).message}`); return 2; }
  if (args.help || !args.file) { console.log(HELP); return args.help ? 0 : 2; }
  let data: KeifuData;
  try { data = loadData(args.file); } catch (e) { console.error(`keifu-tui: cannot read ${args.file}: ${(e as Error).message}`); return 1; }
  if (!args.print && process.stdout.isTTY) { interactive(data, args.view); return 0; }
  console.log(render(data, args.view));
  return 0;
}

// Run only as a CLI, not when imported by tests.
if (typeof process !== "undefined" && process.argv[1] && /keifu-tui(\.js)?$/.test(process.argv[1])) {
  process.exitCode = main(process.argv.slice(2));
}
