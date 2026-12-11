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
import { readFileSync, openSync } from "node:fs";
import { ReadStream } from "node:tty";
export const VIEWS = ["tree", "list", "timeline", "graph"];
// ---------- data helpers ----------
export function index(data) {
    const byId = new Map();
    for (const n of data.nodes)
        byId.set(n.id, n);
    const children = new Map();
    const parents = new Map();
    for (const e of data.edges) {
        (children.get(e.from) ?? children.set(e.from, []).get(e.from)).push(e);
        (parents.get(e.to) ?? parents.set(e.to, []).get(e.to)).push(e);
    }
    return { byId, children, parents };
}
function label(n) {
    const code = typeof n.meta?.code === "string" ? ` [${n.meta.code}]` : "";
    const sup = n.superseded ? " (superseded)" : "";
    return `${n.label}${code}${sup}`;
}
function edgeSuffix(e) {
    const qty = e.qty != null && e.qty !== 1 ? ` ×${e.qty}` : "";
    const derive = e.type === "derive" ? " (derive)" : "";
    const lbl = e.label ? ` — ${e.label}` : "";
    return `${qty}${derive}${lbl}`;
}
// ---------- views (pure string builders, testable) ----------
export function renderTree(data) {
    const { byId, children, parents } = index(data);
    const roots = data.nodes.filter((n) => !(parents.get(n.id)?.length));
    const lines = [];
    const walk = (node, prefix, isLast, isRoot, path) => {
        lines.push(isRoot ? label(node) : `${prefix}${isLast ? "└─ " : "├─ "}${label(node)}`);
        if (path.has(node.id)) {
            lines.push(`${prefix}${isLast ? "   " : "│  "}↩ (cycle)`);
            return;
        }
        const nextPath = new Set(path).add(node.id);
        const kids = children.get(node.id) ?? [];
        kids.forEach((e, i) => {
            const child = byId.get(e.to);
            if (!child)
                return;
            const last = i === kids.length - 1;
            const childPrefix = isRoot ? "" : `${prefix}${isLast ? "   " : "│  "}`;
            // edge suffix is shown on the child's line
            const saved = child.label;
            const walkChild = { ...child, label: `${saved}${edgeSuffix(e)}` };
            // meta.code belongs to the child; the spread keeps it
            walk(walkChild, childPrefix, last, false, nextPath);
        });
    };
    for (const r of roots)
        walk(r, "", true, true, new Set());
    if (!roots.length && data.nodes.length)
        lines.push("(no root nodes — every node has a parent; check for a cycle)");
    return lines.join("\n");
}
export function renderList(data) {
    const { children, parents } = index(data);
    const groups = new Map();
    for (const n of data.nodes) {
        const g = n.group ?? n.kind ?? "(ungrouped)";
        (groups.get(g) ?? groups.set(g, []).get(g)).push(n);
    }
    const lines = [];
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
export function renderTimeline(data) {
    const days = new Set();
    for (const n of data.nodes)
        if (n.day != null)
            days.add(n.day);
    for (const e of data.events ?? [])
        days.add(e.day);
    if (!days.size)
        return "(no day data — nodes and events carry no `day`)";
    const lines = [];
    for (const d of [...days].sort((a, b) => a - b)) {
        const date = data.dates?.[d] ? ` ${data.dates[d]}` : "";
        lines.push(`Day ${d}${date}`);
        for (const ev of (data.events ?? []).filter((e) => e.day === d))
            lines.push(`  ★ ${ev.text}`);
        for (const n of data.nodes.filter((n) => n.day === d))
            lines.push(`  • ${label(n)}`);
    }
    return lines.join("\n");
}
export function renderGraph(data) {
    const { byId, children, parents } = index(data);
    const name = (id) => byId.get(id)?.label ?? id;
    const lines = [];
    for (const n of data.nodes) {
        const kids = (children.get(n.id) ?? []).map((e) => `${name(e.to)}${edgeSuffix(e)}`);
        const pars = (parents.get(n.id) ?? []).map((e) => name(e.from));
        lines.push(label(n));
        if (pars.length)
            lines.push(`  ← ${pars.join(", ")}`);
        if (kids.length)
            lines.push(`  → ${kids.join(", ")}`);
        if (!pars.length && !kids.length)
            lines.push(`  (isolated)`);
    }
    return lines.join("\n");
}
export function render(data, view) {
    switch (view) {
        case "tree": return renderTree(data);
        case "list": return renderList(data);
        case "timeline": return renderTimeline(data);
        case "graph": return renderGraph(data);
    }
}
export function detail(data, node) {
    const { byId, children, parents } = index(data);
    const name = (id) => byId.get(id)?.label ?? id;
    const lines = [
        label(node),
        `  id: ${node.id}${node.kind ? `  kind: ${node.kind}` : ""}${node.group ? `  group: ${node.group}` : ""}${node.day != null ? `  day: ${node.day}` : ""}`,
    ];
    if (node.meta?.role)
        lines.push(`  role: ${node.meta.role}`);
    if (node.meta?.note)
        lines.push(`  note: ${node.meta.note}`);
    const pars = parents.get(node.id) ?? [];
    const kids = children.get(node.id) ?? [];
    if (pars.length)
        lines.push(`  parents: ${pars.map((e) => name(e.from)).join(", ")}`);
    if (kids.length)
        lines.push(`  children: ${kids.map((e) => `${name(e.to)}${edgeSuffix(e)}`).join(", ")}`);
    return lines.join("\n");
}
/** View body as lines, each node line carrying its node id for selection. */
export function viewLines(data, view) {
    if (view === "tree") {
        // Rebuild the tree walk with ids attached.
        const { byId, children, parents } = index(data);
        const out = [];
        const walk = (node, prefix, isLast, isRoot, path, suffix) => {
            out.push({ text: isRoot ? `${label(node)}${suffix}` : `${prefix}${isLast ? "└─ " : "├─ "}${label(node)}${suffix}`, nodeId: node.id });
            if (path.has(node.id)) {
                out.push({ text: `${prefix}${isLast ? "   " : "│  "}↩ (cycle)` });
                return;
            }
            const next = new Set(path).add(node.id);
            const kids = children.get(node.id) ?? [];
            kids.forEach((e, i) => {
                const c = byId.get(e.to);
                if (!c)
                    return;
                walk(c, isRoot ? "" : `${prefix}${isLast ? "   " : "│  "}`, i === kids.length - 1, false, next, edgeSuffix(e));
            });
        };
        for (const r of data.nodes.filter((n) => !(parents.get(n.id)?.length)))
            walk(r, "", true, true, new Set(), "");
        return out.length ? out : data.nodes.map((n) => ({ text: label(n), nodeId: n.id }));
    }
    if (view === "list") {
        const lines = [];
        let group = "";
        for (const line of renderList(data).split("\n")) {
            if (line.startsWith("## ")) {
                group = line;
                lines.push({ text: line });
                continue;
            }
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
export function viewOrder(data, view) {
    const seen = [];
    for (const l of viewLines(data, view))
        if (l.nodeId && !seen.includes(l.nodeId))
            seen.push(l.nodeId);
    return seen;
}
/** Display width of one code point: 2 for East-Asian wide / fullwidth / emoji, 0 for combining & controls, else 1. A small wcwidth, no dependency. */
export function charWidth(cp) {
    if (cp === 0)
        return 0;
    if (cp < 32 || (cp >= 0x7f && cp < 0xa0))
        return 0;
    if (cp >= 0x300 && cp <= 0x36f)
        return 0; // combining diacritics
    if ((cp >= 0x1100 && cp <= 0x115f) || // Hangul Jamo
        (cp >= 0x2e80 && cp <= 0xa4cf) || // CJK radicals … Yi
        (cp >= 0xac00 && cp <= 0xd7a3) || // Hangul syllables
        (cp >= 0xf900 && cp <= 0xfaff) || // CJK compatibility ideographs
        (cp >= 0xfe30 && cp <= 0xfe6f) || // CJK compatibility forms
        (cp >= 0xff00 && cp <= 0xff60) || // fullwidth forms
        (cp >= 0xffe0 && cp <= 0xffe6) ||
        (cp >= 0x1f300 && cp <= 0x1faff) || // emoji blocks
        (cp >= 0x20000 && cp <= 0x3fffd) // CJK extension planes
    )
        return 2;
    return 1;
}
export function strWidth(s) {
    let w = 0;
    for (const ch of s)
        w += charWidth(ch.codePointAt(0));
    return w;
}
const visLen = (s) => strWidth(s);
function fit(s, w) {
    if (strWidth(s) <= w)
        return s + " ".repeat(w - strWidth(s));
    let out = "";
    let used = 0;
    for (const ch of s) {
        const cw = charWidth(ch.codePointAt(0));
        if (used + cw > w - 1)
            break;
        out += ch;
        used += cw;
    }
    return out + "…" + " ".repeat(Math.max(0, w - used - 1));
}
function wrap(s, w) {
    const out = [];
    let cur = "";
    for (const word of s.split(" ")) {
        if (visLen(cur) + visLen(word) + 1 > w && cur) {
            out.push(cur);
            cur = word;
        }
        else
            cur = cur ? cur + " " + word : word;
        while (visLen(cur) > w) {
            const head = fit(cur, w).replace(/…? *$/, "");
            out.push(head);
            cur = [...cur].slice([...head].length).join("");
        }
    }
    if (cur || !out.length)
        out.push(cur);
    return out;
}
export function buildFrame(data, view, selectedId, width = 100, height = 30) {
    const w = Math.max(40, width);
    const leftW = Math.floor((w - 3) * 0.58);
    const rightW = w - 3 - leftW;
    const bodyH = Math.max(3, height - 5);
    const lines = viewLines(data, view);
    const order = viewOrder(data, view);
    const selIdx = Math.max(0, lines.findIndex((l) => l.nodeId === selectedId));
    let start = 0;
    if (selIdx >= bodyH)
        start = selIdx - bodyH + 1;
    const visible = lines.slice(start, start + bodyH);
    const node = data.nodes.find((n) => n.id === selectedId) ?? data.nodes[0];
    const detailLines = node ? detail(data, node).split("\n").flatMap((l) => wrap(l.trim(), rightW - 2)) : [];
    const tabs = VIEWS.map((v) => (v === view ? `[${v}]` : ` ${v} `)).join(" ");
    const counts = `${data.nodes.length} nodes / ${data.edges.length} edges`;
    const header = fit(` ●─◉  ${tabs}`, w - visLen(counts) - 1) + " " + counts;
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
/** The full screen with the menu open, as plain text (no escape codes). */
export function renderMenuFrame(data, view, selectedId, cursor, width = 100, height = 30) {
    const f = buildFrame(data, view, selectedId, width, height);
    const lines = [f.header, f.top, ...f.rows.map((r) => `│${r.left}│${r.right}│`), f.bottom, f.footer];
    const leftW = Math.floor((Math.max(40, width) - 3) * 0.58);
    const padded = menuLines(cursor).map((l) => l + " ".repeat(Math.max(0, leftW - MENU_W)));
    return overlayLines(lines, padded, 1, 1).join("\n");
}
/** The full TUI screen as plain text (no escape codes) — used by tests and screenshots. */
export function renderFrame(data, view, selectedId, width = 100, height = 30) {
    const f = buildFrame(data, view, selectedId, width, height);
    return [f.header, f.top, ...f.rows.map((r) => `│${r.left}│${r.right}│`), f.bottom, f.footer].join("\n");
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
export function splashFrame(step, width = 96, height = 26) {
    const s = Math.max(0, Math.min(SPLASH_STEPS - 1, step));
    const reveal = Math.min(LOGO.length, 1 + Math.floor((s / (SPLASH_STEPS - 1)) * LOGO.length));
    const lines = [...LOGO.slice(0, reveal)];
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
// ---------- CLI ----------
// ---- Query: the agent tool surface (0.3.0) ----
// Read-only questions over the grammar. The state is the JSON file itself,
// so agents ask the lineage instead of driving the screen. Eight verbs,
// named as the questions a person would ask; no query language.
export const QUERY_VERBS = ["ancestors", "descendants", "path", "node", "search", "roots", "leaves", "stats"];
const QUERY_ARITY = { ancestors: 1, descendants: 1, path: 2, node: 1, search: 1, roots: 0, leaves: 0, stats: 0 };
export function closeIds(data, id) {
    const t = id.toLowerCase();
    const prefix = t.slice(0, 3);
    return data.nodes
        .filter((n) => n.id.toLowerCase().includes(t) || t.includes(n.id.toLowerCase()) ||
        n.label.toLowerCase().includes(t) ||
        (prefix.length === 3 && (n.id.toLowerCase().startsWith(prefix) || n.label.toLowerCase().startsWith(prefix))))
        .slice(0, 3)
        .map((n) => `${n.id} (${n.label})`);
}
function requireNode(data, id) {
    const n = data.nodes.find((x) => x.id === id);
    if (!n) {
        const close = closeIds(data, id);
        throw new Error(`no node "${id}"${close.length ? `. Close: ${close.join(", ")}` : ""}`);
    }
    return n;
}
function walk(data, id, up) {
    requireNode(data, id);
    const { byId, children, parents } = index(data);
    const hits = new Map();
    let frontier = [id];
    for (let depth = 1; frontier.length; depth++) {
        const next = [];
        for (const cur of frontier) {
            for (const e of (up ? parents.get(cur) : children.get(cur)) ?? []) {
                const other = up ? e.from : e.to;
                if (other === id)
                    continue;
                const existing = hits.get(other);
                if (existing) {
                    if (!existing.via.some((v) => v.from === e.from && v.to === e.to))
                        existing.via.push({ from: e.from, to: e.to });
                    continue;
                }
                hits.set(other, { id: other, label: byId.get(other)?.label ?? other, depth, via: [{ from: e.from, to: e.to }] });
                next.push(other);
            }
        }
        frontier = next;
    }
    return [...hits.values()].sort((a, b) => a.depth - b.depth || a.id.localeCompare(b.id));
}
/** Everything `id` depends on (edges walked upward). DAG-safe, deduplicated. */
export function ancestors(data, id) { return walk(data, id, true); }
/** Everything that hangs below `id` (edges walked downward). */
export function descendants(data, id) { return walk(data, id, false); }
/** Shortest directed path a→b (or b→a when only that direction connects),
 *  plus how many other simple paths exist (counted up to a cap, not listed). */
export function findPath(data, a, b) {
    requireNode(data, a);
    requireNode(data, b);
    const { children } = index(data);
    const bfs = (from, to) => {
        const prev = new Map([[from, ""]]);
        let frontier = [from];
        while (frontier.length) {
            const next = [];
            for (const cur of frontier) {
                for (const e of children.get(cur) ?? []) {
                    if (prev.has(e.to))
                        continue;
                    prev.set(e.to, cur);
                    if (e.to === to) {
                        const path = [to];
                        let c = to;
                        while (prev.get(c)) {
                            c = prev.get(c);
                            path.unshift(c);
                        }
                        return path;
                    }
                    next.push(e.to);
                }
            }
            frontier = next;
        }
        return undefined;
    };
    const countPaths = (from, to, cap) => {
        let count = 0;
        const seen = new Set([from]);
        const dfs = (cur) => {
            if (count > cap)
                return;
            if (cur === to) {
                count++;
                return;
            }
            for (const e of children.get(cur) ?? []) {
                if (seen.has(e.to))
                    continue;
                seen.add(e.to);
                dfs(e.to);
                seen.delete(e.to);
            }
        };
        dfs(from);
        return count;
    };
    let path = bfs(a, b);
    let dir = [a, b];
    if (!path) {
        path = bfs(b, a);
        dir = [b, a];
    }
    if (!path)
        return { path: [], alternatives: 0, capped: false };
    const total = countPaths(dir[0], dir[1], 99);
    return { path, alternatives: Math.max(0, Math.min(total, 100) - 1), capped: total > 99 };
}
export function searchNodes(data, term) {
    const t = term.toLowerCase();
    return data.nodes.filter((n) => n.id.toLowerCase().includes(t) || n.label.toLowerCase().includes(t) || (n.meta?.code ?? "").toLowerCase().includes(t));
}
export function roots(data) {
    const { parents } = index(data);
    return data.nodes.filter((n) => !(parents.get(n.id)?.length));
}
export function leaves(data) {
    const { children } = index(data);
    return data.nodes.filter((n) => !(children.get(n.id)?.length));
}
export function stats(data) {
    const { parents } = index(data);
    let maxDepth = 0;
    for (const n of data.nodes) {
        for (const h of ancestors(data, n.id))
            maxDepth = Math.max(maxDepth, h.depth);
    }
    return {
        nodes: data.nodes.length,
        edges: data.edges.length,
        roots: roots(data).length,
        leaves: leaves(data).length,
        maxDepth,
        multiParent: data.nodes.filter((n) => (parents.get(n.id)?.length ?? 0) > 1).length,
    };
}
const HUMAN_CAP = 30;
function hitLines(hits, arrow, width) {
    const lines = hits.slice(0, HUMAN_CAP).map((h) => fit(`${"  ".repeat(h.depth)}${arrow} ${h.id} (${h.label})`, width).trimEnd());
    if (hits.length > HUMAN_CAP)
        lines.push(`  … and ${hits.length - HUMAN_CAP} more (all with --json)`);
    return lines;
}
function nodeLines(nodes, width) {
    const lines = nodes.slice(0, HUMAN_CAP).map((n) => fit(`  ${n.id} (${n.label})`, width).trimEnd());
    if (nodes.length > HUMAN_CAP)
        lines.push(`  … and ${nodes.length - HUMAN_CAP} more (all with --json)`);
    return lines;
}
/** Run one query verb and format the answer. Throws on an unknown id.
 *  Human output never exceeds `width` columns and folds long lists;
 *  JSON output is never truncated. */
export function runQuery(data, verb, args, json, width = 100) {
    const byId = new Map(data.nodes.map((n) => [n.id, n]));
    const brief = (n) => ({ id: n.id, label: n.label, ...(n.meta?.code ? { code: n.meta.code } : {}) });
    switch (verb) {
        case "ancestors":
        case "descendants": {
            const id = args[0];
            const hits = verb === "ancestors" ? ancestors(data, id) : descendants(data, id);
            if (json)
                return JSON.stringify({ query: verb, id, count: hits.length, results: hits }, null, 1);
            const maxDepth = hits.reduce((m, h) => Math.max(m, h.depth), 0);
            return [
                fit(`${id} (${byId.get(id)?.label ?? id})`, width).trimEnd(),
                ...hitLines(hits, verb === "ancestors" ? "←" : "→", width),
                `${hits.length} ${verb}, max depth ${maxDepth}`,
            ].join("\n");
        }
        case "path": {
            const [a, b] = [args[0], args[1]];
            const r = findPath(data, a, b);
            if (json) {
                return JSON.stringify({
                    query: "path", from: a, to: b, path: r.path,
                    edges: r.path.slice(1).map((to, i) => ({ from: r.path[i], to })),
                    alternatives: r.alternatives, capped: r.capped,
                }, null, 1);
            }
            if (!r.path.length)
                return `no path between ${a} and ${b}`;
            const alt = r.alternatives ? `; ${r.alternatives}${r.capped ? "+" : ""} other path${r.alternatives === 1 ? "" : "s"}` : "";
            return [fit(r.path.join(" → "), width).trimEnd(), `shortest, ${r.path.length - 1} edges${alt}`].join("\n");
        }
        case "node": {
            const node = requireNode(data, args[0]);
            const { children, parents } = index(data);
            if (json) {
                return JSON.stringify({
                    query: "node", node,
                    parents: (parents.get(node.id) ?? []).map((e) => e.from),
                    children: (children.get(node.id) ?? []).map((e) => e.to),
                }, null, 1);
            }
            return detail(data, node).split("\n").map((l) => fit(l, width).trimEnd()).join("\n");
        }
        case "search": {
            const found = searchNodes(data, args[0]);
            if (json)
                return JSON.stringify({ query: "search", term: args[0], count: found.length, results: found.map(brief) }, null, 1);
            return [...nodeLines(found, width), `${found.length} match${found.length === 1 ? "" : "es"}`].join("\n");
        }
        case "roots":
        case "leaves": {
            const found = verb === "roots" ? roots(data) : leaves(data);
            if (json)
                return JSON.stringify({ query: verb, count: found.length, results: found.map(brief) }, null, 1);
            return [...nodeLines(found, width), `${found.length} ${verb}`].join("\n");
        }
        case "stats": {
            const st = stats(data);
            if (json)
                return JSON.stringify({ query: "stats", ...st }, null, 1);
            return [
                `nodes: ${st.nodes}`, `edges: ${st.edges}`, `roots: ${st.roots}`,
                `leaves: ${st.leaves}`, `max depth: ${st.maxDepth}`, `multi-parent: ${st.multiParent}`,
            ].join("\n");
        }
    }
}
export function validate(data) {
    const problems = [];
    const counts = new Map();
    for (const n of data.nodes)
        counts.set(n.id, (counts.get(n.id) ?? 0) + 1);
    for (const [id, count] of counts)
        if (count > 1)
            problems.push({ kind: "duplicate-id", id, count });
    const ids = new Set(counts.keys());
    for (const e of data.edges) {
        const mf = !ids.has(e.from), mt = !ids.has(e.to);
        if (mf || mt)
            problems.push({ kind: "dangling-edge", from: e.from, to: e.to, missing: mf && mt ? "both" : mf ? "from" : "to" });
    }
    // Cycles: DFS with colours; report each back-edge cycle once, with its path.
    const { children } = index(data);
    const state = new Map(); // 1 = on stack, 2 = done
    const stack = [];
    const seenCycle = new Set();
    const visit = (id) => {
        state.set(id, 1);
        stack.push(id);
        for (const e of children.get(id) ?? []) {
            if (!ids.has(e.to))
                continue;
            const s = state.get(e.to);
            if (s === 1) {
                const path = [...stack.slice(stack.indexOf(e.to)), e.to];
                const key = [...new Set(path)].sort().join("\0");
                if (!seenCycle.has(key) && problems.filter((p) => p.kind === "cycle").length < 10) {
                    seenCycle.add(key);
                    problems.push({ kind: "cycle", path });
                }
            }
            else if (s === undefined)
                visit(e.to);
        }
        stack.pop();
        state.set(id, 2);
    };
    for (const n of data.nodes)
        if (state.get(n.id) === undefined)
            visit(n.id);
    return problems;
}
export function formatProblems(problems, source) {
    const lines = [`keifu-tui: ${source}: ${problems.length} problem${problems.length === 1 ? "" : "s"} in the data:`];
    for (const p of problems) {
        if (p.kind === "duplicate-id")
            lines.push(`  duplicate id: ${p.id} appears ${p.count} times`);
        else if (p.kind === "dangling-edge")
            lines.push(`  dangling edge: ${p.from} -> ${p.to} (${p.missing === "both" ? "both ends" : p.missing} not in nodes)`);
        else
            lines.push(`  cycle: ${p.path.join(" -> ")}`);
    }
    lines.push("Fix the data and run again; keifu-tui does not repair it for you.");
    return lines.join("\n");
}
const NODE_FIELDS = ["label", "kind", "group", "day", "superseded"];
const EDGE_FIELDS = ["qty", "label", "type", "day"];
const edgeKey = (e) => `${e.from}\0${e.to}`;
export function diffData(a, b) {
    const aNodes = new Map(a.nodes.map((n) => [n.id, n]));
    const bNodes = new Map(b.nodes.map((n) => [n.id, n]));
    const aEdges = new Map(a.edges.map((e) => [edgeKey(e), e]));
    const bEdges = new Map(b.edges.map((e) => [edgeKey(e), e]));
    const diff = { added: { nodes: [], edges: [] }, removed: { nodes: [], edges: [] }, changed: { nodes: [], edges: [] } };
    for (const n of b.nodes)
        if (!aNodes.has(n.id))
            diff.added.nodes.push(n);
    for (const n of a.nodes) {
        const m = bNodes.get(n.id);
        if (!m) {
            diff.removed.nodes.push(n);
            continue;
        }
        const fields = {};
        for (const f of NODE_FIELDS)
            if (n[f] !== m[f])
                fields[f] = [n[f] ?? null, m[f] ?? null];
        if ((n.meta?.code ?? null) !== (m.meta?.code ?? null))
            fields["meta.code"] = [n.meta?.code ?? null, m.meta?.code ?? null];
        if (Object.keys(fields).length)
            diff.changed.nodes.push({ id: n.id, fields });
    }
    for (const e of b.edges)
        if (!aEdges.has(edgeKey(e)))
            diff.added.edges.push(e);
    for (const e of a.edges) {
        const m = bEdges.get(edgeKey(e));
        if (!m) {
            diff.removed.edges.push(e);
            continue;
        }
        const fields = {};
        for (const f of EDGE_FIELDS)
            if (e[f] !== m[f])
                fields[f] = [e[f] ?? null, m[f] ?? null];
        if (Object.keys(fields).length)
            diff.changed.edges.push({ from: e.from, to: e.to, fields });
    }
    return diff;
}
export function diffIsEmpty(d) {
    return !d.added.nodes.length && !d.added.edges.length && !d.removed.nodes.length &&
        !d.removed.edges.length && !d.changed.nodes.length && !d.changed.edges.length;
}
export function runDiff(a, b, json, width = 100) {
    const d = diffData(a, b);
    if (json)
        return JSON.stringify({ diff: d }, null, 1);
    if (diffIsEmpty(d))
        return "no differences";
    const lines = [];
    const section = (title, items) => {
        if (!items.length)
            return;
        lines.push(`${title} (${items.length}):`);
        for (const it of items.slice(0, HUMAN_CAP))
            lines.push(fit(`  ${it}`, width).trimEnd());
        if (items.length > HUMAN_CAP)
            lines.push(`  … and ${items.length - HUMAN_CAP} more (all with --json)`);
    };
    const nodeItem = (sign) => (n) => `${sign} ${n.id} (${n.label})`;
    const edgeItem = (sign) => (e) => `${sign} ${e.from} -> ${e.to}${e.qty !== undefined ? ` ×${e.qty}` : ""}`;
    const fieldText = (fields) => Object.entries(fields).map(([f, [o, n]]) => `${f}: ${JSON.stringify(o)} -> ${JSON.stringify(n)}`).join(", ");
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
export function parseArgs(argv) {
    const args = { view: "tree", print: false, help: false, splash: true, json: false };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === "-h" || a === "--help")
            args.help = true;
        else if (a === "--print")
            args.print = true;
        else if (a === "--json")
            args.json = true;
        else if (a === "--query") {
            const verb = argv[++i];
            if (!QUERY_VERBS.includes(verb))
                throw new Error(`unknown query verb: ${String(verb)} (use ${QUERY_VERBS.join(" | ")})`);
            const need = QUERY_ARITY[verb];
            const qargs = argv.slice(i + 1, i + 1 + need);
            if (qargs.length < need || qargs.some((x) => x.startsWith("--")))
                throw new Error(`--query ${verb} needs ${need} argument(s)`);
            args.query = { verb, args: qargs };
            i += need;
        }
        else if (a === "--diff") {
            const [fa, fb] = [argv[i + 1], argv[i + 2]];
            if (!fa || !fb || fa.startsWith("--") || fb.startsWith("--"))
                throw new Error("--diff needs two files: --diff <a.json> <b.json>");
            args.diff = [fa, fb];
            i += 2;
        }
        else if (a === "--no-splash")
            args.splash = false;
        else if (a === "--view") {
            const v = argv[++i];
            if (!VIEWS.includes(v))
                throw new Error(`unknown view: ${String(v)} (use ${VIEWS.join(" | ")})`);
            args.view = v;
        }
        else if (a.startsWith("--view=")) {
            const v = a.slice(7);
            if (!VIEWS.includes(v))
                throw new Error(`unknown view: ${v} (use ${VIEWS.join(" | ")})`);
            args.view = v;
        }
        else if ((a === "-" || !a.startsWith("-")) && !args.file)
            args.file = a;
        else
            throw new Error(`unknown argument: ${a}`);
    }
    return args;
}
const HELP = `keifu-tui — the terminal layer for keifu

Usage:
  keifu-tui <data.json> [--view tree|list|timeline|graph] [--print] [--no-splash]
  keifu-tui <data.json> --query <verb> [args] [--json]
    verbs: ancestors <id> | descendants <id> | path <id> <id> | node <id>
           search <term> | roots | leaves | stats
    --json also shapes --print output. Queries are read-only.
  keifu-tui --diff <a.json> <b.json> [--json]
    Show added / removed / changed nodes and edges. Read-only.

  Use - as the file to read from stdin:  cat bom.json | keifu-tui - --print
  NO_COLOR turns colour off; TERM=dumb falls back to plain text.
  Malformed data (duplicate ids, dangling edges, cycles) is reported
  by name and nothing is drawn.

Exit codes: 0 ok · 1 data or query error · 2 usage error.
  --diff exits 0 when the comparison ran, differences or not.

Keys (interactive TUI):
  Tab / 1-4   switch view      ↑↓ / j k   move selection
  PgUp / PgDn jump 10          g / G      top / bottom
  m / click ●─◉  menu          i          import JSON
  s           replay splash    h          help
  q           quit

Without a TTY (or with --print) it is a plain CLI: one view as text.

Data: the keifu grammar — { nodes, edges, events?, dates? }.
Same file as @taisukey/keifu. Zero runtime dependencies.`;
// Data is untrusted text: strip control characters so a label cannot
// smuggle escape sequences (e.g. OSC 52 clipboard writes) to the terminal.
export function stripControls(value) {
    if (typeof value === "string")
        return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
    if (Array.isArray(value))
        return value.map(stripControls);
    if (typeof value === "object" && value !== null) {
        const out = {};
        for (const [k, v] of Object.entries(value))
            out[stripControls(k)] = stripControls(v);
        return out;
    }
    return value;
}
export function loadData(path) {
    const raw = stripControls(JSON.parse(readFileSync(path === "-" ? 0 : path, "utf8")));
    if (typeof raw !== "object" || raw === null)
        throw new Error("data must be a JSON object");
    const d = raw;
    if (!Array.isArray(d.nodes) || !Array.isArray(d.edges))
        throw new Error("data needs `nodes` and `edges` arrays");
    d.nodes.forEach((n, i) => {
        if (typeof n !== "object" || n === null || typeof n.id !== "string" || typeof n.label !== "string")
            throw new Error(`nodes[${i}] needs string \`id\` and \`label\``);
    });
    d.edges.forEach((e, i) => {
        if (typeof e !== "object" || e === null || typeof e.from !== "string" || typeof e.to !== "string")
            throw new Error(`edges[${i}] needs string \`from\` and \`to\``);
    });
    return d;
}
export const MENU_ITEMS = [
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
export function menuSelectable() {
    return MENU_ITEMS.map((m, i) => (m.separator ? -1 : i)).filter((i) => i >= 0);
}
/** The dropdown box as plain text lines; `cursor` is an index into MENU_ITEMS. */
export function menuLines(cursor) {
    const inner = MENU_W - 2;
    const lines = ["┌" + "─".repeat(inner) + "┐"];
    for (let i = 0; i < MENU_ITEMS.length; i++) {
        const m = MENU_ITEMS[i];
        if (m.separator) {
            lines.push("├" + "─".repeat(inner) + "┤");
            continue;
        }
        const mark = i === cursor ? "▸ " : "  ";
        const sc = m.shortcut ? `[${m.shortcut}]` : "";
        const body = fit(` ${mark}${m.label}`, inner - strWidth(sc) - 1) + sc + " ";
        lines.push("│" + body + "│");
    }
    lines.push("└" + "─".repeat(inner) + "┘");
    return lines;
}
/** Item index for a 0-based line inside the menu box, or -1. */
export function menuItemAtLine(line) {
    const idx = line - 1;
    if (idx < 0 || idx >= MENU_ITEMS.length)
        return -1;
    return MENU_ITEMS[idx].separator ? -1 : idx;
}
export const HELP_LINES = [
    "┌ Help ──────────────────────────────┐",
    "│  up/down, j k    move selection    │",
    "│  Tab, 1-4        switch view       │",
    "│  PgUp / PgDn     jump 10           │",
    "│  g / G           top / bottom      │",
    "│  i               import JSON       │",
    "│  m, click mark   open the menu     │",
    "│  s               replay splash     │",
    "│  wheel           scroll selection  │",
    "│  q               quit              │",
    "│  (any key closes this help)        │",
    "└────────────────────────────────────┘",
];
/** Splice `patch` into `line` at display column `start` (width-aware). */
export function spliceCols(line, start, patch) {
    let col = 0;
    let head = "";
    const chars = [...line];
    let i = 0;
    while (i < chars.length && col < start) {
        const cw = charWidth(chars[i].codePointAt(0));
        if (col + cw > start)
            break;
        head += chars[i];
        col += cw;
        i++;
    }
    head += " ".repeat(start - col);
    const patchW = strWidth(patch);
    let tail2 = "";
    let cur = 0;
    for (const ch of chars) {
        const cw = charWidth(ch.codePointAt(0));
        if (cur >= start + patchW)
            tail2 += ch;
        cur += cw;
    }
    const totalW = Math.max(strWidth(line), start + patchW);
    const result = head + patch + tail2;
    return result + " ".repeat(Math.max(0, totalW - strWidth(result)));
}
export function overlayLines(screen, overlay, top, left) {
    const out = [...screen];
    overlay.forEach((line, i) => {
        const t = top + i;
        if (t < 0 || t >= out.length)
            return;
        out[t] = spliceCols(out[t], left, line).replace(/\s+$/, "");
    });
    return out;
}
// ---------- interactive ----------
function interactive(initialData, initial, splash = true, color = true) {
    let data = initialData;
    let view = initial;
    let selectedId = viewOrder(data, view)[0];
    let mode = "main";
    let menuCursor = 0; // index into MENU_ITEMS
    let promptText = "";
    let status = "";
    const out = process.stdout;
    const colorRange = (line, start, w) => {
        let col = 0;
        let res = "";
        let open = false;
        for (const ch of line) {
            const cw = charWidth(ch.codePointAt(0));
            const inR = col >= start && col < start + w;
            if (inR && !open) {
                res += color ? "\x1b[48;5;24m\x1b[97m" : "\x1b[7m";
                open = true;
            }
            if (!inR && open) {
                res += "\x1b[0m";
                open = false;
            }
            res += ch;
            col += cw;
        }
        if (open)
            res += "\x1b[0m";
        return res;
    };
    const draw = () => {
        const W = out.columns ?? 100;
        const f = buildFrame(data, view, selectedId, W, out.rows ?? 30);
        // Compose PLAIN lines first, overlay second, colour last: splicing a line
        // that already carries escape codes miscounts its display width and the
        // row overflows the terminal (the 0.2.0 menu wrap bug).
        let lines = [f.header, f.top];
        let selRow = -1;
        f.rows.forEach((r, i) => {
            if (r.selected)
                selRow = i + 2;
            lines.push(`│${r.left}│${r.right}│`);
        });
        lines.push(f.bottom, f.footer);
        if (mode === "menu") {
            const leftW = Math.floor((Math.max(40, W) - 3) * 0.58);
            const padded = menuLines(menuCursor).map((l) => l + " ".repeat(Math.max(0, leftW - MENU_W)));
            lines = overlayLines(lines, padded, 1, 1);
        }
        if (mode === "help")
            lines = overlayLines(lines, HELP_LINES, 2, 4);
        if (mode === "prompt")
            lines[lines.length - 1] = fit(` import JSON path: ${promptText}▮`, W);
        else if (status)
            lines[lines.length - 1] = fit(` ${status}`, W);
        if (color)
            lines[0] = lines[0].replace("◉", "\x1b[93m●\x1b[0m");
        if (mode === "menu") {
            const menuRowIdx = menuCursor + 2;
            if (lines[menuRowIdx])
                lines[menuRowIdx] = colorRange(lines[menuRowIdx], 1, MENU_W);
        }
        else if (mode === "main" && selRow >= 0) {
            const leftW = Math.floor((Math.max(40, W) - 3) * 0.58);
            lines[selRow] = colorRange(lines[selRow], 1, leftW);
        }
        out.write("\x1b[H" + lines.join("\n"));
    };
    const move = (d) => {
        const order = viewOrder(data, view);
        const i = Math.max(0, order.indexOf(selectedId ?? order[0]));
        selectedId = order[Math.min(order.length - 1, Math.max(0, i + d))];
    };
    const setView = (v) => {
        view = v;
        const order = viewOrder(data, view);
        if (!selectedId || !order.includes(selectedId))
            selectedId = order[0];
    };
    let restored = false;
    const restore = () => {
        if (restored)
            return;
        restored = true;
        out.write("\x1b[?1006l\x1b[?1000l\x1b[?1049l\x1b[?25h");
    };
    process.on("exit", restore);
    for (const sig of ["SIGTERM", "SIGHUP", "SIGINT"])
        process.on(sig, () => { restore(); process.exit(0); });
    const quit = () => { restore(); process.exit(0); };
    // Splash (experiment 4), replayable from the menu.
    let splashing = false;
    let splashTimer;
    const endSplash = () => {
        if (!splashing)
            return;
        splashing = false;
        if (splashTimer)
            clearInterval(splashTimer);
        draw();
    };
    const startSplash = () => {
        splashing = true;
        let step = 0;
        const drawSplash = () => {
            const ls = splashFrame(step, out.columns ?? 100, out.rows ?? 30)
                .map((l) => color ? l.replace("◉", "\x1b[93m●\x1b[0m") : l);
            out.write("\x1b[H" + ls.join("\n"));
        };
        drawSplash();
        if (splashTimer)
            clearInterval(splashTimer);
        splashTimer = setInterval(() => {
            step++;
            if (step >= SPLASH_STEPS) {
                endSplash();
                return;
            }
            drawSplash();
        }, 90);
    };
    const openMenu = () => { mode = "menu"; const sel = menuSelectable(); if (!sel.includes(menuCursor))
        menuCursor = sel[0]; };
    const moveMenu = (d) => {
        const sel = menuSelectable();
        const i = sel.indexOf(menuCursor);
        menuCursor = sel[(i + d + sel.length) % sel.length];
    };
    const activate = (idx) => {
        const item = MENU_ITEMS[idx];
        if (!item || item.separator)
            return;
        if (item.id === "quit")
            return quit();
        if (item.id === "import") {
            mode = "prompt";
            promptText = "";
            return;
        }
        if (item.id === "help") {
            mode = "help";
            return;
        }
        if (item.id === "splash") {
            mode = "main";
            startSplash();
            return;
        }
        if (item.id.startsWith("view:")) {
            setView(item.id.slice(5));
            mode = "main";
            return;
        }
    };
    // Keys come from the terminal even when data arrived via a pipe.
    let input = process.stdin;
    if (!process.stdin.isTTY) {
        try {
            input = new ReadStream(openSync("/dev/tty", "r"));
        }
        catch {
            console.log(render(data, view));
            return;
        }
    }
    out.write("\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1006h");
    input.setRawMode?.(true);
    input.resume();
    input.setEncoding("utf8");
    process.stdout.on("resize", () => { if (!splashing)
        draw(); });
    if (splash)
        startSplash();
    else
        draw();
    input.on("data", (chunk) => {
        // Mouse (SGR): ESC [ < button ; x ; y M (press) / m (release)
        const mouse = /^\x1b\[<(\d+);(\d+);(\d+)M/.exec(chunk);
        if (mouse) {
            if (splashing) {
                endSplash();
                return;
            }
            const btn = Number(mouse[1]);
            const x = Number(mouse[2]);
            const y = Number(mouse[3]);
            if (btn === 64) {
                if (mode === "main") {
                    move(-1);
                    draw();
                }
                return;
            }
            if (btn === 65) {
                if (mode === "main") {
                    move(1);
                    draw();
                }
                return;
            }
            if (btn !== 0)
                return;
            if (mode === "help") {
                mode = "main";
                draw();
                return;
            }
            if (mode === "menu") {
                const lineIdx = y - 1 - 1; // screen row (1-based y) -> menu box line (box top at screen row 2)
                const itemIdx = menuItemAtLine(lineIdx);
                if (x >= 2 && x <= 1 + MENU_W && itemIdx >= 0) {
                    menuCursor = itemIdx;
                    activate(itemIdx);
                    if (!splashing)
                        draw();
                }
                else {
                    mode = "main";
                    draw();
                }
                return;
            }
            if (mode === "main" && y === 1 && x <= 7) {
                openMenu();
                draw();
            }
            return;
        }
        if (splashing) {
            endSplash();
            return;
        }
        status = "";
        const key = chunk;
        if (mode === "prompt") {
            if (key === "\r" || key === "\n") {
                const path = promptText.trim();
                mode = "main";
                if (path) {
                    try {
                        const next = loadData(path);
                        const problems = validate(next);
                        if (problems.length) {
                            status = `not loaded: ${path} has ${problems.length} problem(s) — ${formatProblems(problems, path).split("\n")[1]?.trim() ?? ""}`;
                        }
                        else {
                            data = next;
                            selectedId = viewOrder(data, view)[0];
                            status = `loaded: ${path} (${data.nodes.length} nodes)`;
                        }
                    }
                    catch (e) {
                        status = `cannot load ${path}: ${e.message}`;
                    }
                }
                draw();
                return;
            }
            if (key === "\x1b" || key === "\x03") {
                mode = "main";
                draw();
                return;
            }
            if (key === "\x7f" || key === "\x08") {
                promptText = promptText.slice(0, -1);
                draw();
                return;
            }
            if (!key.startsWith("\x1b") && key >= " ") {
                promptText += key;
                draw();
            }
            return;
        }
        if (mode === "help") {
            mode = "main";
            draw();
            return;
        }
        if (mode === "menu") {
            if (key === "\x1b" || key === "m") {
                mode = "main";
                draw();
                return;
            }
            if (key === "\x1b[B" || key === "j") {
                moveMenu(1);
                draw();
                return;
            }
            if (key === "\x1b[A" || key === "k") {
                moveMenu(-1);
                draw();
                return;
            }
            if (key === "\r" || key === "\n") {
                activate(menuCursor);
                if (!splashing)
                    draw();
                return;
            }
            const hit = MENU_ITEMS.findIndex((m) => !m.separator && m.shortcut === key);
            if (hit >= 0) {
                menuCursor = hit;
                activate(hit);
                if (!splashing)
                    draw();
                return;
            }
            return;
        }
        // main mode
        if (key === "q" || key === "\x03")
            return quit();
        else if (key === "m") {
            openMenu();
        }
        else if (key === "i") {
            mode = "prompt";
            promptText = "";
        }
        else if (key === "h") {
            mode = "help";
        }
        else if (key === "s") {
            startSplash();
            return;
        }
        else if (key === "\t")
            setView(VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]);
        else if (["1", "2", "3", "4"].includes(key))
            setView(VIEWS[Number(key) - 1]);
        else if (key === "\x1b[B" || key === "j")
            move(1);
        else if (key === "\x1b[A" || key === "k")
            move(-1);
        else if (key === "\x1b[6~")
            move(10);
        else if (key === "\x1b[5~")
            move(-10);
        else if (key === "g") {
            const o = viewOrder(data, view);
            selectedId = o[0];
        }
        else if (key === "G") {
            const o = viewOrder(data, view);
            selectedId = o[o.length - 1];
        }
        else
            return;
        draw();
    });
}
function loadChecked(path, json) {
    let data;
    try {
        data = loadData(path);
    }
    catch (e) {
        console.error(`keifu-tui: cannot read ${path}: ${e.message}`);
        return undefined;
    }
    const problems = validate(data);
    if (problems.length) {
        if (json)
            console.log(JSON.stringify({ ok: false, source: path, problems }, null, 1));
        else
            console.error(formatProblems(problems, path));
        return undefined;
    }
    return data;
}
function main(argv) {
    let args;
    try {
        args = parseArgs(argv);
    }
    catch (e) {
        console.error(`keifu-tui: ${e.message}`);
        return 2;
    }
    if (args.help) {
        console.log(HELP);
        return 0;
    }
    if (args.diff) {
        const a = loadChecked(args.diff[0], args.json);
        if (!a)
            return 1;
        const b = loadChecked(args.diff[1], args.json);
        if (!b)
            return 1;
        console.log(runDiff(a, b, args.json, process.stdout.columns ?? 100));
        return 0;
    }
    if (!args.file) {
        console.log(HELP);
        return 2;
    }
    const data = loadChecked(args.file, args.json);
    if (!data)
        return 1;
    if (args.query) {
        try {
            console.log(runQuery(data, args.query.verb, args.query.args, args.json, process.stdout.columns ?? 100));
            return 0;
        }
        catch (e) {
            console.error(`keifu-tui: ${e.message}`);
            return 1;
        }
    }
    const dumb = process.env.TERM === "dumb";
    if (!args.print && !args.json && !dumb && process.stdout.isTTY) {
        interactive(data, args.view, args.splash, process.env.NO_COLOR === undefined);
        return 0;
    }
    if (args.json) {
        const lines = viewLines(data, args.view);
        console.log(JSON.stringify({
            view: args.view,
            count: lines.length,
            lines: lines.map((l) => ({ text: l.text, ...(l.nodeId ? { nodeId: l.nodeId } : {}) })),
        }, null, 1));
        return 0;
    }
    console.log(render(data, args.view));
    return 0;
}
// Run only as a CLI, not when imported by tests.
if (typeof process !== "undefined" && process.argv[1] && /keifu-tui(\.js)?$/.test(process.argv[1])) {
    process.exitCode = main(process.argv.slice(2));
}
