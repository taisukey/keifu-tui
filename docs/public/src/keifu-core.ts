/**
 * keifu-core — the data/query engine for keifu, with no terminal code.
 *
 * The grammar ({ grammar?, nodes, edges, events?, dates? }), loading
 * (JSON and CSV), validation, the CSR query engine (ancestors /
 * descendants / path / where-used / qty / search / stats), and diff.
 * Renderers (keifu-tui) and agent surfaces (keifu-mcp, via the ./core
 * subpath) share this one implementation. Zero runtime dependencies;
 * no terminal escapes and no terminal IO in this file.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";

/** Version of the --json answer shapes; keifu-mcp checks it at startup. */
export const SCHEMA_VERSION = 1;
/** Version of the data grammar itself. Files may carry "grammar": 1;
 *  absent means 1 (every file written before versioning). */
export const GRAMMAR_VERSION = 1;

export interface KeifuNode {
  id: string;
  label: string;
  kind?: string;
  group?: string;
  day?: number;
  meta?: { role?: string; note?: string; code?: string; [key: string]: unknown };
  superseded?: boolean;
}
/** Why a quantity is not known yet. The family vocabulary (ohgi
 *  docs/missing.md): the same three words everywhere. In ohgi the
 *  missing thing is a leaf value; here the composition is by
 *  quantity, so the missing thing is an edge's qty. */
export type MissingReason = "unweighed" | "unpriced" | "unknown";
export const MISSING_REASONS: readonly MissingReason[] = ["unweighed", "unpriced", "unknown"];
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
export interface KeifuEvent { day: number; text: string; node?: string }
export interface KeifuData {
  grammar?: number;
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
    qty[e] = edge.missing ? 0 : edge.qty ?? 1; // missing qty contributes no known amount, never 1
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

export function label(n: KeifuNode): string {
  const code = typeof n.meta?.code === "string" ? ` [${n.meta.code}]` : "";
  const sup = n.superseded ? " (superseded)" : "";
  return `${n.label}${code}${sup}`;
}
export function edgeSuffix(e: KeifuEdge): string {
  const qty = e.missing ? ` ×? (${e.missing})` : e.qty != null && e.qty !== 1 ? ` ×${e.qty}` : "";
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
/** Mark key for one edge occurrence. Identical parallel edges (same
 *  from/to/qty) are told apart by occurrence index in merged-edge
 *  order; occurrence 0 keeps the historical key shape. */
export const edgeMarkKey = (from: string, to: string, qty?: number, occurrence = 0): string =>
  `${from}\0${to}\0${qty ?? ""}${occurrence ? `\0${occurrence}` : ""}`;

const PREFIX_CAP = 40;

/** True when a string's display width disagrees with its code-point
 *  count (wide or zero-width characters present). Column padding keys
 *  off this: a narrow-only sibling group renders exactly as it always
 *  has, byte for byte. */
function hasWideChars(s: string): boolean { return strWidth(s) !== [...s].length; }
function padToDisplayWidth(s: string, w: number): string {
  const d = w - strWidth(s);
  return d > 0 ? s + " ".repeat(d) : s;
}

export function treeLines(data: KeifuData, opts: TreeOptions = {}): FrameLine[] {
  const { byId, children, parents } = index(data);
  const nextEdges = (id: string) => (opts.reverse ? parents.get(id) : children.get(id)) ?? [];
  const nextId = (e: KeifuEdge) => (opts.reverse ? e.from : e.to);
  // Roots are nodes with no resolved parent (a dangling edge must not
  // hide a node from the tree); a reverse tree without a root starts
  // from the leaves, or it would show only isolated roots.
  const roots = opts.rootId && byId.has(opts.rootId)
    ? [byId.get(opts.rootId)!]
    : data.nodes.filter((n) => opts.reverse
        ? !(children.get(n.id) ?? []).some((e) => byId.has(e.to))
        : !(parents.get(n.id) ?? []).some((e) => byId.has(e.from)));
  const out: FrameLine[] = [];
  // Parts of each row, kept beside `out` so the annotation column can be
  // aligned per sibling group once the walk is done. `seg` is mark +
  // label; `tail` is the edge annotation (×qty, (derive), ↩/▸ notes).
  type RowPart = { group: string; head: string; seg: string; tail: string };
  const parts: (RowPart | null)[] = [];
  const pushRow = (group: string, head: string, mark: string, name: string, tail: string, nodeId: string, depth: number, st?: DiffStatus) => {
    out.push({ text: `${head}${mark}${name}${tail}`, nodeId, depth, ...(st ? { status: st } : {}) });
    parts.push({ group, head, seg: `${mark}${name}`, tail });
  };
  const expanded = new Set<string>();
  const edgeSeen = new Map<string, number>();
  type Item = { node: KeifuNode; prefix: string; isLast: boolean; isRoot: boolean; suffix: string; depth: number; group: string; edgeMark?: EdgeMark };
  const stack: Item[] = roots.map((node) => ({ node, prefix: "", isLast: true, isRoot: true, suffix: "", depth: 0, group: "" })).reverse();
  while (stack.length) {
    const { node, prefix, isLast, isRoot, suffix, depth, group, edgeMark } = stack.pop()!;
    // Beyond the cap the indent folds to "… depth": a 20k chain otherwise
    // builds quadratic prefix text and dies on string length.
    const head = isRoot ? "" : depth > PREFIX_CAP ? `… ${depth} ${isLast ? "└─ " : "├─ "}` : `${prefix}${isLast ? "└─ " : "├─ "}`;
    const st = opts.marks?.get(node.id) ?? edgeMark?.status;
    const mark = st ? `${st === "added" ? "+" : st === "removed" ? "-" : "~"} ` : "";
    const kids = nextEdges(node.id);
    if (expanded.has(node.id)) {
      pushRow(group, head, mark, label(node), `${suffix} ↩ (shown above)`, node.id, depth, st);
      continue;
    }
    expanded.add(node.id);
    if (opts.folded?.has(node.id) && kids.length) {
      pushRow(group, head, mark, label(node), `${suffix} ▸ (${kids.length} folded)`, node.id, depth, st);
      continue;
    }
    pushRow(group, head, mark, label(node), suffix, node.id, depth, st);
    const childPrefix = isRoot || depth > PREFIX_CAP ? "" : `${prefix}${isLast ? "   " : "│  "}`;
    const items: Item[] = [];
    kids.forEach((e, i) => {
      const c = byId.get(nextId(e)); if (!c) return;
      const baseKey = edgeMarkKey(e.from, e.to, e.qty);
      const occurrence = edgeSeen.get(baseKey) ?? 0;
      edgeSeen.set(baseKey, occurrence + 1);
      const em = opts.edgeMarks?.get(edgeMarkKey(e.from, e.to, e.qty, occurrence));
      // A changed edge shows both quantities in place of the new one.
      const suffix = em?.note ? ` ${em.note}${e.type === "derive" ? " (derive)" : ""}${e.label ? ` — ${e.label}` : ""}` : edgeSuffix(e);
      items.push({ node: c, prefix: childPrefix, isLast: i === kids.length - 1, isRoot: false, suffix, depth: depth + 1, group: node.id, edgeMark: em });
    });
    stack.push(...items.reverse());
  }
  if (!roots.length && data.nodes.length) {
    out.push({ text: "(no root nodes — every node has a parent; check for a cycle)" });
    parts.push(null);
  }
  // Annotation column: within a sibling group, pad mark + label to the
  // widest annotated row so the ×qty / (derive) / ↩ notes start in one
  // display column. A group is padded only when some sibling label is
  // wide or zero-width (hasWideChars); narrow-only groups — and with
  // them every historical ASCII rendering — stay byte-identical.
  const byGroup = new Map<string, number[]>();
  parts.forEach((p, i) => { if (p) (byGroup.get(p.group) ?? byGroup.set(p.group, []).get(p.group)!).push(i); });
  for (const idxs of byGroup.values()) {
    if (!idxs.some((i) => hasWideChars(parts[i]!.seg))) continue;
    const annotated = idxs.filter((i) => parts[i]!.tail !== "");
    if (annotated.length < 2) continue;
    const w = Math.max(...annotated.map((i) => strWidth(parts[i]!.seg)));
    for (const i of annotated) {
      const p = parts[i]!;
      out[i]!.text = `${p.head}${padToDisplayWidth(p.seg, w)}${p.tail}`;
    }
  }
  return out;
}

export function listLines(data: KeifuData): FrameLine[] {
  const { byId, children, parents } = index(data);
  const groups = new Map<string, KeifuNode[]>();
  for (const n of data.nodes) {
    const g = n.group ?? n.kind ?? "(ungrouped)";
    (groups.get(g) ?? groups.set(g, []).get(g)!).push(n);
  }
  const lines: FrameLine[] = [];
  // Sort by group name only: the default sort stringifies each entry,
  // node objects and all, on every comparison.
  for (const [g, nodes] of [...groups.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    lines.push({ text: `## ${g}` });
    const rows = nodes.map((n) => {
      const out = (children.get(n.id) ?? []).filter((e) => byId.has(e.to)).length;
      const into = (parents.get(n.id) ?? []).filter((e) => byId.has(e.from)).length;
      const role = n.meta?.role ? ` — ${n.meta.role}` : "";
      const miss = (parents.get(n.id) ?? []).find((e) => e.missing);
      const missText = miss ? `  (qty missing: ${miss.missing})` : "";
      return { n, seg: `${label(n)}${role}`, tail: `  (in ${into} / out ${out})${missText}` };
    });
    // Same rule as the tree: the (in / out) counts form a column only
    // when a label in the group is wide or zero-width; narrow-only
    // groups render exactly as they always have.
    const align = rows.some((r) => hasWideChars(r.seg));
    const w = align ? Math.max(...rows.map((r) => strWidth(r.seg))) : 0;
    for (const r of rows)
      lines.push({ text: `  • ${align ? padToDisplayWidth(r.seg, w) : r.seg}${r.tail}`, nodeId: r.n.id });
  }
  return lines;
}

export function timelineLines(data: KeifuData): FrameLine[] {
  // Bucket by day in one pass: filtering all nodes/events per day was
  // quadratic (20k distinct days ≈ 2.4s).
  const byDay = new Map<number, { events: KeifuEvent[]; nodes: KeifuNode[] }>();
  const bucket = (d: number) => byDay.get(d) ?? byDay.set(d, { events: [], nodes: [] }).get(d)!;
  for (const n of data.nodes) if (n.day != null) bucket(n.day).nodes.push(n);
  for (const e of data.events ?? []) bucket(e.day).events.push(e);
  if (!byDay.size) return [{ text: "(no day data — nodes and events carry no `day`)" }];
  const lines: FrameLine[] = [];
  for (const d of [...byDay.keys()].sort((a, b) => a - b)) {
    const date = data.dates?.[d] ? ` ${data.dates[d]}` : "";
    lines.push({ text: `Day ${d}${date}` });
    const { events, nodes } = byDay.get(d)!;
    for (const ev of events) lines.push({ text: `  ★ ${ev.text}` });
    for (const n of nodes) lines.push({ text: `  • ${label(n)}`, nodeId: n.id });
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
  if (pars.length) lines.push(`  parents: ${pars.map((e) => `${name(e.from)}${edgeSuffix(e)}`).join(", ")}`);
  if (kids.length) lines.push(`  children: ${kids.map((e) => `${name(e.to)}${edgeSuffix(e)}`).join(", ")}`);
  return lines.join("\n");
}

/** Display width of one code point: 2 for East-Asian wide / fullwidth / emoji, 0 for combining & controls, else 1. A small wcwidth, no dependency. */
export function charWidth(cp: number): number {
  if (cp === 0) return 0;
  if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if ((cp >= 0x300 && cp <= 0x36f) || cp === 0x3099 || cp === 0x309a) return 0; // combining marks (incl. NFD kana voicing)
  if ((cp >= 0x591 && cp <= 0x5bd) || cp === 0x5bf || (cp >= 0x5c1 && cp <= 0x5c2) ||
      (cp >= 0x5c4 && cp <= 0x5c5) || cp === 0x5c7) return 0; // Hebrew accents/points (Mn)
  if ((cp >= 0x900 && cp <= 0x902) || cp === 0x93a || cp === 0x93c ||
      (cp >= 0x941 && cp <= 0x948) || cp === 0x94d ||
      (cp >= 0x951 && cp <= 0x957) || (cp >= 0x962 && cp <= 0x963)) return 0; // Devanagari Mn marks (spacing Mc signs stay 1)
  if (cp >= 0xfe00 && cp <= 0xfe0f) return 0; // variation selectors (text/emoji presentation)
  if (cp === 0x200c || cp === 0x200d) return 0; // ZWNJ / ZWJ join, they do not advance
  if (cp >= 0x1f3fb && cp <= 0x1f3ff) return 0; // emoji skin-tone modifiers ride the base glyph
  if (cp >= 0x20d0 && cp <= 0x20f0) return 0; // combining enclosing marks (keycaps)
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
  if (segmenter && (s.includes("\u200d") || s.includes("\u20e3") || /[\u{1f1e6}-\u{1f1ff}]/u.test(s))) {
    for (const { segment } of segmenter.segment(s)) {
      // A ZWJ sequence (family emoji) renders as one glyph: widest part wins.
      // Keycap sequences and regional-indicator flag pairs are one
      // double-width glyph, however many code points they carry.
      if (segment.includes("\u200d")) {
        let m = 0;
        for (const ch of segment) m = Math.max(m, charWidth(ch.codePointAt(0)!));
        w += m;
      } else if (segment.includes("\u20e3") || /^[\u{1f1e6}-\u{1f1ff}]+$/u.test(segment)) {
        w += 2;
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
export function fit(s: string, w: number): string {
  if (w <= 0) return "";
  // Single pass, stops at the pane edge: a deep tree line can be 100k
  // columns long and must not be measured whole per frame.
  let out = "";
  let used = 0;
  for (const ch of s) {
    const cw = charWidth(ch.codePointAt(0)!);
    if (used + cw > w) {
      // Make room for the ellipsis, dropping trailing zero-width marks
      // with their base glyph (👍🏽 at width 2 used to overflow to 3).
      while (used > w - 1 && out) {
        const last = [...out].at(-1)!;
        out = out.slice(0, -last.length);
        used -= charWidth(last.codePointAt(0)!);
      }
      return out + "…" + " ".repeat(Math.max(0, w - used - 1));
    }
    out += ch; used += cw;
  }
  return out + " ".repeat(w - used);
}

// ---- Query: the agent tool surface (0.3.0) ----
// Read-only questions over the grammar. The state is the JSON file itself,
// so agents ask the lineage instead of driving the screen. Eight verbs,
// named as the questions a person would ask; no query language.
export const QUERY_VERBS = ["ancestors", "descendants", "path", "node", "search", "roots", "leaves", "stats", "where-used", "qty"] as const;
export type QueryVerb = (typeof QUERY_VERBS)[number];
export const QUERY_ARITY: Record<QueryVerb, number> = { ancestors: 1, descendants: 1, path: 2, node: 1, search: 1, roots: 0, leaves: 0, stats: 0, "where-used": 1, qty: 1 };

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
          // Evidence means a shortest path: an edge arriving from a
          // deeper layer (c -> b where b is depth 1, c depth 2) is not
          // how b was reached and must not be listed as via.
          if (depthOf[other] === depth &&
              !list.some((v) => v.from === edge.from && v.to === edge.to))
            list.push({ from: edge.from, to: edge.to });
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
export function whereUsed(data: KeifuData, id: string): { id: string; label: string; qty?: number; missing?: MissingReason }[] {
  requireNode(data, id);
  const g = csr(data);
  const idx = g.indexOf.get(id)!;
  const out: { id: string; label: string; qty?: number; missing?: MissingReason }[] = [];
  for (let k = g.radjOff[idx]!; k < g.radjOff[idx + 1]!; k++) {
    const e = data.edges[g.radj[k]!]!;
    out.push({ id: e.from, label: data.nodes[g.from[g.radj[k]!]!]?.label ?? e.from, ...(e.qty !== undefined ? { qty: e.qty } : {}), ...(e.missing ? { missing: e.missing } : {}) });
  }
  return out;
}

/** Quantity roll-up: how many of each descendant one unit of `id` needs,
 *  multiplying edge qty along every path and summing across paths. */
export function qtyRollup(data: KeifuData, id: string): { id: string; label: string; qty: number; missing?: true }[] {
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
  // Taint: a missing-qty edge on any path from `id` makes the total
  // partial. qty stays the known part; `missing: true` says so, and a
  // part reachable only through missing qty still gets a row (qty 0
  // known), instead of vanishing like a zero.
  const tainted = new Uint8Array(nn);
  const queue = reachable.filter((v) => indeg[v] === 0);
  for (let qi = 0; qi < queue.length; qi++) {
    const v = queue[qi]!;
    for (let k = g.adjOff[v]!; k < g.adjOff[v + 1]!; k++) {
      const e = g.adj[k]!;
      const w = g.to[e]!;
      if (w < 0) continue;
      amount[w]! += amount[v]! * g.qty[e]!;
      if (tainted[v] || data.edges[e]!.missing) tainted[w] = 1;
      // Overflow used to surface as ×Infinity in text and null in JSON.
      if (!Number.isFinite(amount[w]!))
        throw new Error(`qty overflow at "${data.nodes[w]!.id}": the roll-up exceeds finite numbers`);
      if (--indeg[w] === 0) queue.push(w);
    }
  }
  // A cycle reachable from `id` never drains its indegrees; called
  // directly on unvalidated data this used to return [] silently.
  const stuck = reachable.find((v) => indeg[v]! > 0);
  if (stuck !== undefined)
    throw new Error(`qty roll-up from "${id}" hits a cycle at "${data.nodes[stuck]!.id}"; validate the data first`);
  const out: { id: string; label: string; qty: number; missing?: true }[] = [];
  for (const v of reachable) {
    if (v === start || (amount[v] === 0 && !tainted[v])) continue;
    const n = data.nodes[v]!;
    out.push({ id: n.id, label: n.label, qty: amount[v]!, ...(tainted[v] ? { missing: true as const } : {}) });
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

/** Is the qty of `part` under `root` partial (a missing-qty edge on
 *  some path)? qtyOf alone is the known part only. */
export function qtyMissing(data: KeifuData, root: string, part: string): boolean {
  requireNode(data, root);
  requireNode(data, part);
  if (root === part) return false;
  return qtyRollup(data, root).some((r) => r.id === part && r.missing);
}

/** Missing-qty edges in the roll-up below `root` (reachable part). */
export function missingInRollup(data: KeifuData, root: string): number {
  requireNode(data, root);
  const below = new Set([root, ...descendants(data, root).map((h) => h.id)]);
  return data.edges.filter((e) => e.missing && below.has(e.from) && below.has(e.to)).length;
}

/** Missing-qty edges on paths arriving at `id` from above. */
export function missingAbove(data: KeifuData, id: string): number {
  requireNode(data, id);
  const above = new Set([id, ...ancestors(data, id).map((h) => h.id)]);
  return data.edges.filter((e) => e.missing && above.has(e.from) && above.has(e.to)).length;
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
      if (!Number.isFinite(f[p]!))
        throw new Error(`qty overflow at "${data.nodes[p]!.id}": the total from roots exceeds finite numbers`);
      if (--kidsIn[p] === 0) queue.push(p);
    }
  }
  const stuckUp = members.find((v) => kidsIn[v]! > 0);
  if (stuckUp !== undefined)
    throw new Error(`total from roots for "${id}" hits a cycle at "${data.nodes[stuckUp]!.id}"; validate the data first`);
  let total = 0;
  for (const v of members)
    if (g.radjOff[v + 1]! - g.radjOff[v]! === 0) total += f[v]!;
  return total;
}

/** Everything `id` depends on (edges walked upward). DAG-safe, deduplicated. */
export function ancestors(data: KeifuData, id: string): QueryHit[] { return walk(data, id, true); }
/** Everything that hangs below `id` (edges walked downward). */
export function descendants(data: KeifuData, id: string): QueryHit[] { return walk(data, id, false); }

export interface PathResult { path: string[]; alternatives: number; capped: boolean; reversed: boolean }

/** Shortest directed path a→b (or b→a when only that direction connects;
 *  `reversed` says the found path runs b→a, opposite to what was asked),
 *  plus how many other simple paths exist (counted up to a cap, not listed). */
export function findPath(data: KeifuData, a: string, b: string): PathResult {
  requireNode(data, a);
  requireNode(data, b);
  if (a === b) return { path: [a], alternatives: 0, capped: false, reversed: false };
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
  if (!path) return { path: [], alternatives: 0, capped: false, reversed: false };
  // Count one past the display cap so exactly 100 paths reads "99 other
  // paths", not "99+": capped means strictly more than shown.
  const total = countPaths(dir[0], dir[1], 100);
  return { path, alternatives: Math.min(total, 100) - 1, capped: total > 100, reversed: dir[0] === b };
}

export function searchNodes(data: KeifuData, term: string): KeifuNode[] {
  const t = term.toLowerCase();
  return data.nodes.filter((n) =>
    n.id.toLowerCase().includes(t) || n.label.toLowerCase().includes(t) ||
    (typeof n.meta?.code === "string" && n.meta.code.toLowerCase().includes(t)));
}

export function roots(data: KeifuData): KeifuNode[] {
  const g = csr(data);
  // Resolved parents only: a dangling edge does not make a node non-root.
  return data.nodes.filter((_, i) => {
    for (let k = g.radjOff[i]!; k < g.radjOff[i + 1]!; k++)
      if (g.from[g.radj[k]!]! >= 0) return false;
    return true;
  });
}

export function leaves(data: KeifuData): KeifuNode[] {
  const g = csr(data);
  return data.nodes.filter((_, i) => {
    for (let k = g.adjOff[i]!; k < g.adjOff[i + 1]!; k++)
      if (g.to[g.adj[k]!]! >= 0) return false;
    return true;
  });
}

export interface Stats { nodes: number; edges: number; roots: number; leaves: number; maxDepth: number; multiParent: number; missingEdges: number }

export function stats(data: KeifuData): Stats {
  const g = csr(data);
  const nn = data.nodes.length;
  const indeg = new Int32Array(nn);
  let rootCount = 0, leafCount = 0, multiParent = 0;
  for (let i = 0; i < nn; i++) {
    // Count only parents that resolve to a node (dangling edges excluded,
    // matching the pre-CSR behaviour).
    let resolved = 0;
    for (let k = g.radjOff[i]!; k < g.radjOff[i + 1]!; k++) if (g.from[g.radj[k]!]! >= 0) resolved++;
    indeg[i] = resolved;
    if (resolved === 0) rootCount++;
    let resolvedKids = 0;
    for (let k = g.adjOff[i]!; k < g.adjOff[i + 1]!; k++) if (g.to[g.adj[k]!]! >= 0) resolvedKids++;
    if (resolvedKids === 0) leafCount++;
    if (resolved > 1) multiParent++;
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
  return { nodes: nn, edges: data.edges.length, roots: rootCount, leaves: leafCount, maxDepth, multiParent,
    missingEdges: data.edges.filter((e) => e.missing).length };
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
const csvCell = (v: string | number): string => {
  const t = String(v);
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

export function runQuery(data: KeifuData, verb: QueryVerb, args: string[], json: boolean, width = 100, opts: { of?: string; format?: "csv" } = {}): string {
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
          schema: SCHEMA_VERSION, query: "path", from: a, to: b, ...(r.reversed ? { reversed: true } : {}), path: r.path,
          edges: r.path.slice(1).map((to, i) => ({ from: r.path[i], to })),
          alternatives: r.alternatives, capped: r.capped,
        }, null, 1);
      }
      if (!r.path.length) return `no path between ${a} and ${b}`;
      const alt = r.alternatives ? `; ${r.alternatives}${r.capped ? "+" : ""} other path${r.alternatives === 1 ? "" : "s"}` : "";
      const lines = [fit(r.path.join(" → "), width).trimEnd(), `shortest, ${r.path.length - 1} edges${alt}`];
      if (r.reversed) lines.push(`no path ${a} → ${b}; found ${b} → ${a} instead`);
      return lines.join("\n");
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
      if (!args[0]) throw new Error("search needs a term (an empty term would match every node)");
      const found = searchNodes(data, args[0]);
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
      const lines = used.slice(0, HUMAN_CAP).map((u) => fit(`  ← ${u.id} (${u.label})${u.missing ? ` ×? (${u.missing})` : u.qty !== undefined ? ` ×${u.qty}` : ""}`, width).trimEnd());
      if (used.length > HUMAN_CAP) lines.push(`  … and ${used.length - HUMAN_CAP} more (all with --json)`);
      return [fit(`${id} (${byId.get(id)?.label ?? id})`, width).trimEnd(), ...lines,
        `${used.length} direct user${used.length === 1 ? "" : "s"}`].join("\n");
    }
    case "qty": {
      const id = args[0]!;
      if (opts.format === "csv") {
        // The spreadsheet mouth: every row, no human cap, RFC 4180 cells.
        const rows = opts.of !== undefined
          ? [{ id: opts.of, label: byId.get(opts.of)?.label ?? opts.of, qty: qtyOf(data, id, opts.of),
              ...(qtyMissing(data, id, opts.of) ? { missing: true as const } : {}) }]
          : qtyRollup(data, id);
        return ["id,label,qty,missing", ...rows.map((r) => [csvCell(r.id), csvCell(r.label), csvCell(r.qty), r.missing ? 1 : 0].join(","))].join("\n");
      }
      if (opts.of !== undefined) {
        const part = opts.of;
        const qty = qtyOf(data, id, part);
        const missing = qtyMissing(data, id, part);
        if (json) return JSON.stringify({ schema: SCHEMA_VERSION, query: verb, id, of: part, qty, missing }, null, 1);
        return [
          fit(`one ${id} (${byId.get(id)?.label ?? id}) needs:`, width).trimEnd(),
          fit(`  ${part} (${byId.get(part)?.label ?? part}) ×${qty}${missing ? " + ? (qty missing on a path above it; known part only)" : ""}`, width).trimEnd(),
        ].join("\n");
      }
      const roll = qtyRollup(data, id);
      const missingEdges = missingInRollup(data, id);
      if (json) return JSON.stringify({ schema: SCHEMA_VERSION, query: verb, id, count: roll.length, missingEdges, results: roll }, null, 1);
      const lines = roll.slice(0, HUMAN_CAP).map((r) => fit(`  ${r.id} (${r.label}) ×${r.qty}${r.missing ? " + ?" : ""}`, width).trimEnd());
      if (roll.length > HUMAN_CAP) lines.push(`  … and ${roll.length - HUMAN_CAP} more (all with --json)`);
      if (missingEdges) lines.push(`missing qty on ${missingEdges} edge${missingEdges === 1 ? "" : "s"} below: ×n + ? rows are the known part only`);
      return [fit(`one ${id} (${byId.get(id)?.label ?? id}) needs:`, width).trimEnd(), ...lines].join("\n");
    }
    case "stats": {
      const st = stats(data);
      if (json) return JSON.stringify({ schema: SCHEMA_VERSION, query: "stats", ...st }, null, 1);
      return [
        `nodes: ${st.nodes}`, `edges: ${st.edges}`, `roots: ${st.roots}`,
        `leaves: ${st.leaves}`, `max depth: ${st.maxDepth}`, `multi-parent: ${st.multiParent}`,
        `missing qty edges: ${st.missingEdges}`,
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
const EDGE_FIELDS = ["qty", "missing", "label", "type", "day"] as const;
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
  // Scope, stated where the answer lands: nodes and edges only.
  // events/dates changes (and meta beyond code/note/role) are not shown,
  // so "no differences" must not read as "files are identical".
  if (diffIsEmpty(d)) return "no differences (nodes and edges only; events/dates changes are not shown)";
  const lines: string[] = [];
  const section = (title: string, items: string[]) => {
    if (!items.length) return;
    lines.push(`${title} (${items.length}):`);
    for (const it of items.slice(0, HUMAN_CAP)) lines.push(fit(`  ${it}`, width).trimEnd());
    if (items.length > HUMAN_CAP) lines.push(`  … and ${items.length - HUMAN_CAP} more (all with --json)`);
  };
  const nodeItem = (sign: string) => (n: KeifuNode) => `${sign} ${n.id} (${n.label})`;
  const edgeItem = (sign: string) => (e: KeifuEdge) => `${sign} ${e.from} -> ${e.to}${e.missing ? ` ×? (${e.missing})` : e.qty !== undefined ? ` ×${e.qty}` : ""}`;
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
  lines.push("(nodes and edges only; events/dates changes are not shown)");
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
  // Occurrence index of each b edge among identical (from,to,qty)
  // parallels, so marks land on the exact line: a=2 identical edges,
  // b=1 used to collapse to one line wearing the removed mark, while
  // the diff count said one edge was removed.
  const bOccurrence = new Map<KeifuEdge, number>();
  const bKeyCount = new Map<string, number>();
  for (const e of b.edges) {
    const k = edgeMarkKey(e.from, e.to, e.qty);
    const occ = bKeyCount.get(k) ?? 0;
    bOccurrence.set(e, occ);
    bKeyCount.set(k, occ + 1);
  }
  for (const e of d.added.edges)
    edgeMarks.set(edgeMarkKey(e.from, e.to, e.qty, bOccurrence.get(e) ?? 0), { status: "added" });
  const removedSeen = new Map<string, number>();
  for (const e of d.removed.edges) {
    const k = edgeMarkKey(e.from, e.to, e.qty);
    const nth = removedSeen.get(k) ?? 0;
    removedSeen.set(k, nth + 1);
    // Removed edges follow b's in the merged list, so their occurrence
    // continues after b's identical parallels.
    edgeMarks.set(edgeMarkKey(e.from, e.to, e.qty, (bKeyCount.get(k) ?? 0) + nth), { status: "removed" });
  }
  // Index b's edges by endpoints once: a find() per changed edge made
  // mergeDiff quadratic (20k label changes ≈ 1.3s), and taking the first
  // parallel edge put the ~ mark on the wrong line when only a later
  // parallel edge changed. Claim the candidate whose fields match the
  // new values; each b edge is claimed at most once.
  const bByEnds = new Map<string, KeifuEdge[]>();
  for (const e of b.edges)
    (bByEnds.get(edgeKey(e)) ?? bByEnds.set(edgeKey(e), []).get(edgeKey(e))!).push(e);
  const claimed = new Set<KeifuEdge>();
  for (const c of d.changed.edges) {
    const newQty = (c.fields.qty?.[1] ?? undefined) as number | undefined;
    const oldQty = (c.fields.qty?.[0] ?? undefined) as number | undefined;
    const note = c.fields.qty || c.fields.missing
      ? `×${c.fields.missing?.[0] ? "?" : oldQty ?? 1}→×${c.fields.missing?.[1] ? "?" : newQty ?? 1}` : undefined;
    const candidates = (bByEnds.get(edgeKey(c)) ?? []).filter((e) => !claimed.has(e));
    const match = candidates.find((e) =>
      EDGE_FIELDS.every((f) => !(f in c.fields) || (e[f] ?? null) === c.fields[f]![1])) ?? candidates[0];
    if (match) claimed.add(match);
    // The merged tree carries the new edge, so key by its new qty; when
    // qty did not change, the claimed edge's qty is the key.
    const qty = c.fields.qty ? newQty : match?.qty;
    edgeMarks.set(edgeMarkKey(c.from, c.to, qty, match ? bOccurrence.get(match) ?? 0 : 0),
      { status: "changed", ...(note ? { note } : {}) });
  }
  const nodes = [...b.nodes, ...d.removed.nodes];
  // Multiplicity is kept: identical parallel edges each get a line, so
  // mark counts and diff counts agree. (Unchanged duplicates now show
  // as the duplicate lines they are, instead of collapsing to one.)
  const edges: KeifuEdge[] = [...b.edges, ...d.removed.edges];
  return { data: { grammar: b.grammar, nodes, edges, events: b.events, dates: b.dates }, marks, edgeMarks };
}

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

// ---------- CSV import: the producer side (0.11.0) ----------
// One documented format: a header row naming columns among
// id,label,kind,group,day,parent,qty,missing,code,note (id required), then one
// row per node. `parent` adds an edge parent -> id carrying `qty`
// (and the row's `day`). A shared part repeats its row with a different
// parent: node fields merge (later non-empty wins), edges accumulate.
// Quoted fields (commas, quotes, newlines inside) follow RFC 4180.

const CSV_COLUMNS = ["id", "label", "kind", "group", "day", "parent", "qty", "missing", "code", "note"] as const;

/** Split CSV text into records with their 1-based start lines. */
function csvRecords(text: string): { fields: string[]; line: number }[] {
  const records: { fields: string[]; line: number }[] = [];
  let fields: string[] = [], field = "", quoted = false, afterQuote = false, line = 1, startLine = 1;
  const endRecord = () => { fields.push(field); field = ""; afterQuote = false; records.push({ fields, line: startLine }); fields = []; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; afterQuote = true; }
      } else { if (ch === "\n") line++; field += ch; }
    } else if (afterQuote && ch !== "," && ch !== "\n" && ch !== "\r" && ch !== " " && ch !== "\t") {
      // `"A"x` used to load as the label `Ax`, silently repaired.
      throw new Error(`csv line ${startLine}: unexpected "${ch}" after a quoted field`);
    } else if (ch === '"' && field.trim() === "" && !afterQuote) { field = ""; quoted = true; }
    else if (ch === ",") { fields.push(field); field = ""; afterQuote = false; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRecord(); line++; startLine = line;
    } else if (!afterQuote) field += ch;
  }
  if (quoted) throw new Error(`csv line ${startLine}: unterminated quoted field`);
  if (field !== "" || fields.length || afterQuote) endRecord();
  return records;
}

/** Parse keifu CSV (see format above) into grammar data. Throws with
 *  the line number on malformed rows; nothing is silently repaired. */
export function parseCsv(text: string): KeifuData {
  const records = csvRecords(text.replace(/^\uFEFF/, ""))
    .filter((r) => r.fields.some((f) => f.trim() !== ""));
  if (!records.length) throw new Error("csv line 1: empty file, a header row is required");
  const header = records[0]!.fields.map((f) => f.trim());
  for (const col of header)
    if (!(CSV_COLUMNS as readonly string[]).includes(col))
      throw new Error(`csv line 1: unknown column "${col}" (use ${CSV_COLUMNS.join(", ")})`);
  if (new Set(header).size !== header.length)
    throw new Error("csv line 1: duplicate column in header");
  if (!header.includes("id"))
    throw new Error("csv line 1: header needs an `id` column");
  const col = (fields: string[], name: string) => {
    const i = header.indexOf(name);
    return i < 0 ? "" : (fields[i] ?? "").trim();
  };
  const num = (fields: string[], name: string, line: number): number | undefined => {
    const v = col(fields, name);
    if (v === "") return undefined;
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error(`csv line ${line}: ${name} must be a finite number, got "${v}"`);
    return n;
  };
  const nodes = new Map<string, KeifuNode>();
  const edges: KeifuEdge[] = [];
  for (const { fields, line } of records.slice(1)) {
    if (fields.length > header.length)
      throw new Error(`csv line ${line}: ${fields.length} fields for ${header.length} columns`);
    const id = col(fields, "id");
    if (!id) throw new Error(`csv line ${line}: id is required`);
    const day = num(fields, "day", line);
    const qty = num(fields, "qty", line);
    const parent = col(fields, "parent");
    if (qty !== undefined && !parent)
      throw new Error(`csv line ${line}: qty needs a parent (it is the edge quantity)`);
    if (qty !== undefined && qty < 0)
      throw new Error(`csv line ${line}: qty must not be negative (got ${qty})`);
    const missingText = col(fields, "missing");
    let missing: MissingReason | undefined;
    if (missingText !== "") {
      if (!(MISSING_REASONS as readonly string[]).includes(missingText))
        throw new Error(`csv line ${line}: missing of "${id}" is not unpriced / unweighed / unknown (got "${missingText}")`);
      if (!parent)
        throw new Error(`csv line ${line}: missing needs a parent (it is the edge quantity that is not known yet)`);
      if (qty !== undefined)
        throw new Error(`csv line ${line}: "${id}" has both qty and missing; keep one`);
      missing = missingText as MissingReason;
    }
    let node = nodes.get(id);
    if (!node) { node = { id, label: id }; nodes.set(id, node); }
    const labelText = col(fields, "label");
    if (labelText) node.label = labelText;
    if (col(fields, "kind")) node.kind = col(fields, "kind");
    if (col(fields, "group")) node.group = col(fields, "group");
    if (day !== undefined) node.day = day;
    const code = col(fields, "code"), note = col(fields, "note");
    if (code || note) node.meta = { ...node.meta, ...(code ? { code } : {}), ...(note ? { note } : {}) };
    if (parent) edges.push({ from: parent, to: id, ...(qty !== undefined ? { qty } : {}), ...(missing ? { missing } : {}), ...(day !== undefined ? { day } : {}) });
  }
  return { grammar: GRAMMAR_VERSION, nodes: [...nodes.values()], edges };
}

// ---------- CSV export: parseCsv's inverse ----------
// One row per node, plus one row per extra parent edge, in the same
// columns parseCsv reads, so CSV -> grammar -> CSV -> grammar keeps
// the grammar unchanged. A row's `day` lands on both the node and
// the edge the row carries (that is how parseCsv reads it), so a
// node's rows are ordered to put the node's own day last where an
// edge carries it, and a parentless row is added when no edge does.
// What the columns cannot carry is named in `dropped`, never
// silently lost.

export interface CsvExport { csv: string; dropped: string[] }

/** Write grammar data back to keifu CSV (the columns parseCsv
 *  reads). Returns the CSV text and `dropped`: the names of
 *  everything the columns could not carry. */
export function toCsv(data: KeifuData): CsvExport {
  const dropped: string[] = [];
  if (data.grammar !== undefined && data.grammar !== GRAMMAR_VERSION)
    dropped.push(`grammar ${data.grammar}: CSV carries grammar ${GRAMMAR_VERSION}, so the number itself is not written`);
  if (data.events?.length) dropped.push(`events (${data.events.length}): no CSV column carries events`);
  if (data.dates?.length) dropped.push(`dates (${data.dates.length}): no CSV column carries dates`);

  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, KeifuEdge[]>();
  for (const e of data.edges) {
    if (e.label !== undefined) dropped.push(`edge ${e.from} -> ${e.to}: label is not carried by CSV`);
    if (e.type !== undefined) dropped.push(`edge ${e.from} -> ${e.to}: type is not carried by CSV`);
    const list = incoming.get(e.to);
    if (list) list.push(e); else incoming.set(e.to, [e]);
  }
  // Ids an edge names but `nodes` does not carry get a stub row, so
  // the CSV still parses; the stub is named here, not hidden.
  const stubIds: string[] = [];
  for (const e of data.edges)
    for (const id of [e.from, e.to])
      if (!byId.has(id) && !stubIds.includes(id)) {
        stubIds.push(id);
        dropped.push(`"${id}": named by an edge but not a node; a stub row is written so the CSV still parses`);
      }

  const rows: string[][] = [];
  const writeNode = (node: KeifuNode): void => {
    if (node.superseded) dropped.push(`node "${node.id}": superseded is not carried by CSV`);
    if (!node.label) dropped.push(`node "${node.id}": label is empty; CSV reads an empty label back as the id`);
    const meta = node.meta ?? {};
    for (const k of Object.keys(meta))
      if (k !== "code" && k !== "note") dropped.push(`node "${node.id}": meta.${k} is not carried by CSV`);
    const fields: Record<string, string> = {
      label: node.label ?? node.id,
      kind: node.kind ?? "",
      group: node.group ?? "",
      code: typeof meta.code === "string" ? meta.code : "",
      note: typeof meta.note === "string" ? meta.note : "",
    };
    for (const [name, v] of Object.entries(fields))
      if (v !== "" && v !== v.trim())
        dropped.push(`node "${node.id}": ${name} has surrounding spaces, which CSV trims on read`);
    const edgesIn = incoming.get(node.id) ?? [];
    const nodeDay = node.day;
    // Rows carrying a different day first, a row carrying the node's
    // own day last: parseCsv lets the last day win for the node,
    // while each row's day stays on its own edge.
    const ordered = nodeDay === undefined ? edgesIn
      : [...edgesIn.filter((e) => e.day !== nodeDay), ...edgesIn.filter((e) => e.day === nodeDay)];
    const nodeRowNeeded = nodeDay !== undefined && !edgesIn.some((e) => e.day === nodeDay);
    if (nodeDay === undefined)
      for (const e of edgesIn)
        if (e.day !== undefined)
          dropped.push(`edge ${e.from} -> ${e.to}: day ${e.day} also lands on node "${node.id}" in CSV (one day column per row)`);
    let first = true;
    const emit = (e?: KeifuEdge, day?: number): void => {
      const row = new Array<string>(CSV_COLUMNS.length).fill("");
      row[0] = node.id;
      if (first) {
        row[1] = fields.label!; row[2] = fields.kind!; row[3] = fields.group!;
        row[8] = fields.code!; row[9] = fields.note!;
        first = false;
      }
      if (day !== undefined) row[4] = String(day);
      if (e) {
        row[5] = e.from;
        if (e.qty !== undefined) row[6] = String(e.qty);
        if (e.missing !== undefined) row[7] = e.missing;
      }
      rows.push(row);
    };
    if (!ordered.length && !nodeRowNeeded) emit(undefined, nodeDay);
    for (const e of ordered) emit(e, e.day);
    if (nodeRowNeeded) emit(undefined, nodeDay);
  };
  for (const n of data.nodes) writeNode(n);
  for (const id of stubIds) writeNode({ id, label: id });

  const lines = [CSV_COLUMNS.join(","), ...rows.map((r) => r.map(csvCell).join(","))];
  return { csv: lines.join("\n") + "\n", dropped };
}

export function loadData(path: string): KeifuData {
  const text = readFileSync(path === "-" ? 0 : expandTilde(path), "utf8");
  // .csv by name; stdin (or an unnamed pipe) is sniffed: "{" is JSON,
  // anything else is CSV.
  if (/\.csv$/i.test(path) || (path === "-" && !text.trimStart().startsWith("{")))
    return stripControls(parseCsv(text)) as KeifuData;
  const raw: unknown = stripControls(JSON.parse(text.replace(/^\uFEFF/, "")));
  if (typeof raw !== "object" || raw === null) throw new Error("data must be a JSON object");
  const d = raw as Partial<KeifuData>;
  if (d.grammar !== undefined && d.grammar !== GRAMMAR_VERSION)
    throw new Error(`unsupported grammar version: ${JSON.stringify(d.grammar)} (this build reads grammar ${GRAMMAR_VERSION})`);
  if (!Array.isArray(d.nodes) || !Array.isArray(d.edges)) throw new Error("data needs `nodes` and `edges` arrays");
  d.nodes.forEach((n, i) => {
    if (typeof n !== "object" || n === null || typeof n.id !== "string" || typeof n.label !== "string")
      throw new Error(`nodes[${i}] needs string \`id\` and \`label\``);
    if (n.id === "") throw new Error(`nodes[${i}].id must not be empty`);
    for (const f of ["kind", "group"] as const)
      if (n[f] !== undefined && typeof n[f] !== "string")
        throw new Error(`nodes[${i}].${f} must be a string`);
    if (n.day !== undefined && (typeof n.day !== "number" || !Number.isFinite(n.day)))
      throw new Error(`nodes[${i}].day must be a finite number`);
    if ((n as { missing?: unknown }).missing !== undefined)
      throw new Error(`nodes[${i}].missing: quantity lives on the edge here; put missing on the edge into "${n.id}", not on the node`);
    if (n.superseded !== undefined && typeof n.superseded !== "boolean")
      throw new Error(`nodes[${i}].superseded must be a boolean`);
    if (n.meta !== undefined) {
      if (typeof n.meta !== "object" || n.meta === null || Array.isArray(n.meta))
        throw new Error(`nodes[${i}].meta must be an object`);
      for (const f of ["code", "note", "role"] as const)
        if (n.meta[f] !== undefined && typeof n.meta[f] !== "string")
          throw new Error(`nodes[${i}].meta.${f} must be a string`);
    }
  });
  d.edges.forEach((e, i) => {
    if (typeof e !== "object" || e === null || typeof e.from !== "string" || typeof e.to !== "string")
      throw new Error(`edges[${i}] needs string \`from\` and \`to\``);
    if (e.qty !== undefined && (typeof e.qty !== "number" || !Number.isFinite(e.qty)))
      throw new Error(`edges[${i}].qty must be a finite number`);
    if (e.qty !== undefined && e.qty < 0)
      throw new Error(`edges[${i}].qty must not be negative (got ${e.qty} on ${e.from} -> ${e.to})`);
    if (e.missing !== undefined && !(MISSING_REASONS as readonly string[]).includes(e.missing))
      throw new Error(`edges[${i}].missing of "${e.to}" is not unpriced / unweighed / unknown (got ${JSON.stringify(e.missing)} on ${e.from} -> ${e.to})`);
    if (e.qty !== undefined && e.missing !== undefined)
      throw new Error(`edges[${i}] ${e.from} -> ${e.to} has both qty and missing; keep one`);
    if (e.day !== undefined && (typeof e.day !== "number" || !Number.isFinite(e.day)))
      throw new Error(`edges[${i}].day must be a finite number`);
    for (const f of ["label", "type"] as const)
      if (e[f] !== undefined && typeof e[f] !== "string")
        throw new Error(`edges[${i}].${f} must be a string`);
  });
  if (d.events !== undefined) {
    if (!Array.isArray(d.events)) throw new Error("`events` must be an array of { day, text }");
    d.events.forEach((ev, i) => {
      if (typeof ev !== "object" || ev === null || typeof ev.day !== "number" || !Number.isFinite(ev.day) || typeof ev.text !== "string")
        throw new Error(`events[${i}] needs a finite number \`day\` and string \`text\``);
      if (ev.node !== undefined && typeof ev.node !== "string")
        throw new Error(`events[${i}].node must be a string`);
    });
  }
  if (d.dates !== undefined) {
    if (!Array.isArray(d.dates) || d.dates.some((x) => typeof x !== "string"))
      throw new Error("`dates` must be an array of strings");
  }
  return d as KeifuData;
}
