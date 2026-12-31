import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { renderTree, renderList, renderTimeline, renderGraph, parseArgs, renderFrame, renderMenuFrame, viewOrder, strWidth, ancestors, descendants, findPath, searchNodes, roots, leaves, stats, runQuery, validate, formatProblems, diffData, runDiff, stripControls, loadData } from "../dist/keifu-tui.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sample = join(root, "examples/sample-parts.json");
const data = JSON.parse((await import("node:fs")).readFileSync(sample, "utf8"));

test("tree starts at the root and nests children with qty", () => {
  const out = renderTree(data);
  assert.match(out, /^Project/m);
  assert.match(out, /Engine assembly/);
  assert.match(out, /Bolt M6 \[BLT-M6\] ×4/);
  assert.match(out, /Circlip \[CLIP\] ×2/);
});

test("list groups by group", () => {
  const out = renderList(data);
  assert.match(out, /## design/);
  assert.match(out, /## verify/);
  assert.match(out, /Piston/);
});

test("timeline uses dates and events", () => {
  const out = renderTimeline(data);
  assert.match(out, /Day 0 2026-01-01/);
  assert.match(out, /Design — the overall structure/);
  assert.match(out, /Day 2 2026-01-03/);
});

test("graph shows adjacency both ways", () => {
  const out = renderGraph(data);
  assert.match(out, /Engine assembly/);
  assert.match(out, /→ Piston, Crankshaft, Cylinder/);
  assert.match(out, /← Engine assembly/);
});

test("parseArgs defaults and view validation", () => {
  assert.equal(parseArgs(["x.json"]).view, "tree");
  assert.equal(parseArgs(["x.json", "--view=list"]).view, "list");
  assert.throws(() => parseArgs(["x.json", "--view=nope"]), /unknown view/);
  assert.equal(parseArgs(["x.json", "--theme", "hc"]).theme, "hc");
  assert.equal(parseArgs(["x.json", "--theme=hc"]).theme, "hc");
});

test("TUI frame has panes, tabs, detail and a status bar", () => {
  const frame = renderFrame(data, "tree", "pst", 100, 24);
  assert.match(frame, /\[tree\]/);
  assert.match(frame, /┌─+┬─+┐/);
  assert.match(frame, /└─+┴─+┘/);
  assert.match(frame, /Piston/);
  assert.match(frame, /parents:/);
  assert.match(frame, /q quit/);
  assert.match(frame, /3\/8/);
  for (const line of frame.split("\n")) assert.ok([...line].length <= 100, `line too wide: ${line}`);
});

test("CJK width: Japanese labels count double and panes stay aligned", () => {
  assert.equal(strWidth("ピストン"), 8);
  assert.equal(strWidth("Piston"), 6);
  assert.equal(strWidth("部品A"), 5);
  const ja = { nodes: [{ id: "a", label: "エンジン組立", group: "設計", day: 0 }, { id: "b", label: "ピストン", group: "試作", day: 1 }], edges: [{ from: "a", to: "b", qty: 1 }] };
  const frame = renderFrame(ja, "tree", "b", 80, 16);
  for (const line of frame.split("\n")) assert.equal(strWidth(line), 80, `misaligned: ${line}`);
});

test("viewOrder follows the tree walk", () => {
  assert.deepEqual(viewOrder(data, "tree"), ["proj", "eng", "pst", "clip", "crk", "cyl", "gsk", "blt"]);
});

test("CLI --print renders in a pipe", () => {
  const out = execFileSync(process.execPath, [join(root, "dist/keifu-tui.js"), sample, "--print", "--view=tree"], { encoding: "utf8" });
  assert.match(out, /Project/);
  assert.match(out, /Piston/);
});

test("CLI rejects a missing file with exit 1", () => {
  assert.throws(() => execFileSync(process.execPath, [join(root, "dist/keifu-tui.js"), "nope.json", "--print"], { encoding: "utf8" }));
});

import { splashFrame, SPLASH_STEPS, MENU_ITEMS, menuLines, menuItemAtLine, menuSelectable, overlayLines } from "../dist/keifu-tui.js";

test("splash reveals the logo top-down and finishes with the title", () => {
  const first = splashFrame(0).join("\n");
  const last = splashFrame(SPLASH_STEPS - 1).join("\n");
  assert.match(first, /┌/);
  assert.ok(!first.includes("└"));
  assert.match(last, /└/);
  assert.match(last, /k e i f u - t u i/);
  assert.match(last, /◉/);
});

test("frame header carries the persistent mini mark at the top-left", () => {
  const frame = renderFrame(data, "tree", "proj", 80, 24);
  assert.ok(frame.split("\n")[0].startsWith(" ●─◉"));
});

test("menu lists import, the four views, splash, help and quit with shortcuts", () => {
  const box = menuLines(0).join("\n");
  assert.match(box, /Import file…\s*\[i\]/);
  assert.match(box, /Graph view\s*\[4\]/);
  assert.match(box, /Quit\s*\[q\]/);
  assert.ok(!box.includes("Icicle"));
  assert.equal(menuLines(0).length, MENU_ITEMS.length + 2);
  assert.equal(menuItemAtLine(1), 0);
  assert.equal(menuItemAtLine(0), -1);
  assert.ok(menuSelectable().length >= 7);
});

test("overlay splices the menu over a screen line without eating the rest", () => {
  const screen = ["header", "│ body body body body │", "footer"];
  const out = overlayLines(screen, ["┌──┐", "│▸ │", "└──┘"], 1, 1);
  assert.match(out[1], /┌──┐/);
  assert.match(out[1], /body/);
  assert.equal(out[0], "header");
});

test("overlay trims a long trailing-space run in linear time (CodeQL redos)", () => {
  const screen = ["x" + " ".repeat(100000)];
  const t0 = Date.now();
  const out = overlayLines(screen, ["┌──┐"], 0, 1);
  assert.ok(Date.now() - t0 < 1000, "trailing trim must not be polynomial");
  assert.ok(!out[0].endsWith(" "));
});

test("--no-splash is parsed", () => {
  assert.equal(parseArgs(["x.json", "--no-splash"]).splash, false);
  assert.equal(parseArgs(["x.json"]).splash, true);
});

test("menu frame: no row overflows the width and the detail pane stays single", () => {
  const frame = renderMenuFrame(data, "tree", "proj", 0, 92, 28);
  const lines = frame.split("\n");
  assert.ok(lines.every((l) => strWidth(l) <= 92));
  assert.equal((frame.match(/id: proj/g) ?? []).length, 1);
  assert.ok(!frame.includes("ssembly") || frame.includes("Engine assembly"));
  assert.ok(lines.some((l) => l.includes("├") && l.includes("┤")));
});

test("query: ancestors walks up the DAG with depth and evidence", () => {
  const hits = ancestors(data, "clip");
  assert.deepEqual(hits.map((h) => [h.id, h.depth]), [["crk", 1], ["pst", 1], ["eng", 2], ["proj", 3]]);
  assert.equal(hits.find((h) => h.id === "eng").via.length, 2);
  assert.equal(descendants(data, "eng").length, 6);
});

test("query: path is the shortest one, alternatives counted not listed", () => {
  const r = findPath(data, "proj", "clip");
  assert.equal(r.path.length, 4);
  assert.equal(r.alternatives, 1);
  assert.deepEqual(findPath(data, "clip", "proj").path[0], "proj");
  assert.deepEqual(findPath(data, "gsk", "blt").path, []);
});

test("query: path found in reverse carries reversed, forward carries nothing", () => {
  const fwd = JSON.parse(runQuery(data, "path", ["proj", "clip"], true));
  assert.equal("reversed" in fwd, false);
  assert.deepEqual(fwd.path, ["proj", "eng", "pst", "clip"]);
  const rev = JSON.parse(runQuery(data, "path", ["clip", "proj"], true));
  assert.equal(rev.reversed, true);
  assert.equal(rev.from, "clip");
  assert.equal(rev.to, "proj");
  assert.deepEqual(rev.path, ["proj", "eng", "pst", "clip"]);
  assert.deepEqual(rev.edges[0], { from: "proj", to: "eng" });
  assert.equal(findPath(data, "proj", "clip").reversed, false);
  assert.equal(findPath(data, "clip", "proj").reversed, true);
  assert.equal(findPath(data, "gsk", "blt").reversed, false);
  assert.match(runQuery(data, "path", ["clip", "proj"], false), /no path clip → proj; found proj → clip instead/);
  assert.ok(!runQuery(data, "path", ["proj", "clip"], false).includes("instead"));
});

test("query: search, roots, leaves, stats", () => {
  assert.deepEqual(searchNodes(data, "pist").map((n) => n.id), ["pst"]);
  assert.deepEqual(searchNodes(data, "ENG").map((n) => n.id), ["eng"]);
  assert.deepEqual(roots(data).map((n) => n.id), ["proj"]);
  assert.deepEqual(leaves(data).map((n) => n.id), ["clip", "gsk", "blt"]);
  assert.deepEqual(stats(data), { nodes: 8, edges: 8, roots: 1, leaves: 3, maxDepth: 3, multiParent: 1, missingEdges: 0 });
});

test("query: unknown id fails with a close suggestion", () => {
  assert.throws(() => ancestors(data, "pistn"), /no node "pistn"\. Close: pst/);
});

test("query: human output folds long lists and never exceeds the width", () => {
  const nodes = [{ id: "n0", label: "root with a very long label that keeps going and going" }];
  const edges = [];
  for (let i = 1; i <= 40; i++) {
    nodes.push({ id: `n${i}`, label: `node ${i} with an equally long label attached to it` });
    edges.push({ from: `n${i - 1}`, to: `n${i}` });
  }
  const out = runQuery({ nodes, edges }, "descendants", ["n0"], false, 40);
  assert.ok(out.split("\n").every((l) => strWidth(l) <= 40));
  assert.ok(out.includes("and 10 more"));
  const parsed = JSON.parse(runQuery({ nodes, edges }, "descendants", ["n0"], true, 40));
  assert.equal(parsed.count, 40);
});

test("query: parseArgs takes the verb, its arguments, and --json", () => {
  const a = parseArgs(["data.json", "--query", "path", "proj", "clip", "--json"]);
  assert.deepEqual(a.query, { verb: "path", args: ["proj", "clip"] });
  assert.equal(a.json, true);
  assert.throws(() => parseArgs(["data.json", "--query", "bogus"]), /unknown query verb/);
  assert.throws(() => parseArgs(["data.json", "--query", "path", "proj"]), /needs 2 argument/);
});

test("query: CLI answers --query stats --json and exits 1 on an unknown id", () => {
  const out = execFileSync("node", [join(root, "dist/keifu-tui.js"), sample, "--query", "stats", "--json"], { encoding: "utf8" });
  assert.equal(JSON.parse(out).nodes, 8);
  assert.throws(
    () => execFileSync("node", [join(root, "dist/keifu-tui.js"), sample, "--query", "ancestors", "nope"], { encoding: "utf8" }),
    (e) => e.status === 1,
  );
});

// ---------- validation (#1) ----------

test("validate: clean sample has no problems", () => {
  assert.deepEqual(validate(data), []);
});

test("validate: duplicate ids, dangling edges and cycles are named", () => {
  const bad = {
    nodes: [{ id: "a", label: "A" }, { id: "a", label: "A2" }, { id: "b", label: "B" }],
    edges: [{ from: "a", to: "b" }, { from: "b", to: "a" }, { from: "a", to: "zz" }],
  };
  const problems = validate(bad);
  assert.deepEqual(problems.map((p) => p.kind), ["duplicate-id", "dangling-edge", "cycle"]);
  assert.equal(problems[0].count, 2);
  assert.equal(problems[1].missing, "to");
  assert.deepEqual(problems[2].path, ["a", "b", "a"]);
  const text = formatProblems(problems, "bad.json");
  assert.match(text, /duplicate id: a appears 2 times/);
  assert.match(text, /dangling edge: a -> zz/);
  assert.match(text, /cycle: a -> b -> a/);
});

test("validate: CLI refuses malformed data with exit 1, JSON shape with --json", () => {
  const badPath = join(root, "tests", "fixtures-bad.json");
  writeFileSync(badPath, JSON.stringify({
    nodes: [{ id: "a", label: "A" }, { id: "a", label: "A2" }],
    edges: [{ from: "a", to: "zz" }],
  }));
  try {
    assert.throws(
      () => execFileSync("node", [join(root, "dist/keifu-tui.js"), badPath, "--print"], { encoding: "utf8" }),
      (e) => e.status === 1 && /duplicate id: a/.test(e.stderr),
    );
    let out;
    try {
      execFileSync("node", [join(root, "dist/keifu-tui.js"), badPath, "--print", "--json"], { encoding: "utf8" });
      assert.fail("should exit 1");
    } catch (e) { assert.equal(e.status, 1); out = e.stdout; }
    const parsed = JSON.parse(out);
    assert.equal(parsed.ok, false);
    assert.equal(parsed.problems.length, 2);
  } finally {
    unlinkSync(badPath);
  }
});

// ---------- terminal citizenship (#2) ----------

test("citizenship: parseArgs takes - as stdin and --diff takes two files", () => {
  assert.equal(parseArgs(["-", "--print"]).file, "-");
  assert.deepEqual(parseArgs(["--diff", "a.json", "b.json"]).diff, ["a.json", "b.json"]);
  assert.throws(() => parseArgs(["--diff", "a.json"]), /--diff needs two files/);
});

test("citizenship: CLI reads stdin with - and exits 2 on usage errors", () => {
  const out = execFileSync("node", [join(root, "dist/keifu-tui.js"), "-", "--query", "roots"], {
    encoding: "utf8", input: readFileSync(sample, "utf8"),
  });
  assert.match(out, /proj \(Project\)/);
  assert.throws(
    () => execFileSync("node", [join(root, "dist/keifu-tui.js"), "--bogus"], { encoding: "utf8" }),
    (e) => e.status === 2,
  );
});

// ---------- diff (#3) ----------

test("diff: added, removed and changed nodes and edges", () => {
  const b = JSON.parse(JSON.stringify(data));
  b.nodes = b.nodes.filter((n) => n.id !== "blt");
  b.edges = b.edges.filter((e) => e.to !== "blt");
  b.nodes.find((n) => n.id === "pst").label = "Piston φ52";
  b.edges.find((e) => e.from === "pst" && e.to === "clip").qty = 1;
  b.nodes.push({ id: "ring", label: "Piston ring" });
  b.edges.push({ from: "pst", to: "ring", qty: 1 });
  const d = diffData(data, b);
  assert.deepEqual(d.added.nodes.map((n) => n.id), ["ring"]);
  assert.deepEqual(d.removed.nodes.map((n) => n.id), ["blt"]);
  assert.deepEqual(d.changed.nodes, [{ id: "pst", fields: { label: ["Piston", "Piston φ52"] } }]);
  assert.deepEqual(d.added.edges.map((e) => `${e.from}->${e.to}`), ["pst->ring"]);
  assert.deepEqual(d.removed.edges.map((e) => `${e.from}->${e.to}`), ["cyl->blt"]);
  assert.deepEqual(d.changed.edges, [{ from: "pst", to: "clip", fields: { qty: [2, 1] } }]);
  const text = runDiff(data, b, false, 100);
  assert.match(text, /\+ ring \(Piston ring\)/);
  assert.match(text, /6 changes/);
  assert.equal(JSON.parse(runDiff(data, b, true)).diff.added.nodes.length, 1);
});

test("diff: identical files say no differences", () => {
  assert.equal(runDiff(data, data, false), "no differences (nodes and edges only; events/dates changes are not shown)");
});

test("stripControls removes escape sequences from data strings", () => {
  const out = stripControls({ label: "a\x1b]52;c;evil\x07b", nested: ["x\x1b[31my"] });
  assert.equal(out.label, "a]52;c;evilb");
  assert.equal(out.nested[0], "x[31my");
});

test("loadData rejects malformed node and edge entries by index", () => {
  const tmp = join(dirname(fileURLToPath(import.meta.url)), "tmp-bad.json");
  writeFileSync(tmp, JSON.stringify({ nodes: [null], edges: [] }));
  assert.throws(() => loadData(tmp), /nodes\[0\]/);
  writeFileSync(tmp, JSON.stringify({ nodes: [{ id: "a", label: "A" }], edges: [{ from: "a" }] }));
  assert.throws(() => loadData(tmp), /edges\[0\]/);
  unlinkSync(tmp);
});

import { viewLines, treeLines, whereUsed, qtyRollup, completions, charWidth, strWidth as sw2 } from "../dist/keifu-tui.js";

test("same-label nodes keep distinct ids on their lines", () => {
  const d = { nodes: [{ id: "a", label: "Bolt" }, { id: "b", label: "Bolt" }, { id: "c", label: "Bolt M6" }],
              edges: [{ from: "a", to: "c" }] };
  for (const v of ["list", "graph"]) {
    const ids = viewLines(d, v).filter((l) => l.nodeId).map((l) => l.nodeId);
    assert.deepEqual(ids.sort(), ["a", "b", "c"]);
  }
});

test("shared-part DAG tree stays linear with reference lines", () => {
  const nodes = [{ id: "n0", label: "n0" }];
  const edges = [];
  for (let i = 1; i < 40; i++) {
    nodes.push({ id: `n${i}`, label: `n${i}` });
    edges.push({ from: `n${i - 1}`, to: `n${i}` });
    if (i > 1) edges.push({ from: `n${i - 2}`, to: `n${i}` });
  }
  const lines = treeLines({ nodes, edges });
  assert.ok(lines.length < 120, `lines=${lines.length}`);
  assert.ok(lines.some((l) => l.text.includes("(shown above)")));
});

test("stats and validate survive deep lineages", () => {
  const nodes = [], edges = [];
  for (let i = 0; i < 20000; i++) {
    nodes.push({ id: `n${i}`, label: `n${i}` });
    if (i) edges.push({ from: `n${i - 1}`, to: `n${i}` });
  }
  const d = { nodes, edges };
  assert.equal(stats(d).maxDepth, 19999);
  assert.deepEqual(validate(d), []);
});

test("where-used and qty roll-up", () => {
  assert.deepEqual(whereUsed(data, "clip").map((u) => u.id).sort(), ["crk", "pst"]);
  const roll = Object.fromEntries(qtyRollup(data, "eng").map((r) => [r.id, r.qty]));
  assert.equal(roll.clip, 4);
  assert.equal(roll.blt, 4);
});

test("diff sees meta.note changes and parallel edges", () => {
  const a = { nodes: [{ id: "x", label: "X", meta: { note: "old" } }, { id: "y", label: "Y" }],
              edges: [{ from: "x", to: "y", qty: 1 }, { from: "x", to: "y", qty: 2 }] };
  const b = { nodes: [{ id: "x", label: "X", meta: { note: "new" } }, { id: "y", label: "Y" }],
              edges: [{ from: "x", to: "y", qty: 1 }, { from: "x", to: "y", qty: 3 }] };
  const d = diffData(a, b);
  assert.equal(d.changed.nodes[0].fields["meta.note"][1], "new");
  assert.equal(d.changed.edges.length, 1);
  assert.equal(d.changed.edges[0].fields.qty[1], 3);
});

test("completions and character widths", () => {
  assert.match(completions("bash"), /complete -F _keifu_tui/);
  assert.match(completions("zsh"), /#compdef keifu-tui/);
  assert.match(completions("fish"), /complete -c keifu-tui/);
  assert.equal(sw2("が"), 2); // NFD ga
  assert.equal(charWidth(0x2705), 2); // ✅
  assert.equal(charWidth(0x2b50), 2); // ⭐
});

test("narrow frame is single pane", () => {
  const frame = renderFrame(data, "tree", "proj", 32, 20);
  for (const line of frame.split("\n")) assert.ok(sw2(line) <= 32, line);
});

test("tree re-root, reverse (where-used) and fold", () => {
  const sub = treeLines(data, { rootId: "pst" }).map((l) => l.nodeId);
  assert.deepEqual(sub, ["pst", "clip"]);
  const up = treeLines(data, { rootId: "clip", reverse: true }).map((l) => l.nodeId);
  assert.equal(up[0], "clip");
  assert.ok(up.includes("pst") && up.includes("crk") && up.includes("eng") && up.includes("proj"));
  const foldedLines = treeLines(data, { folded: new Set(["eng"]) });
  assert.ok(foldedLines.some((l) => l.text.includes("▸ (3 folded)")));
  assert.ok(!foldedLines.some((l) => l.nodeId === "pst"));
});

import { buildFrame, navTarget, expandTilde, VERSION } from "../dist/keifu-tui.js";
import { homedir, tmpdir } from "node:os";

test("0.8.1: viewOrder unchanged, navTarget keeps row and id in sync", () => {
  assert.deepEqual(viewOrder(data, "tree"), ["proj", "eng", "pst", "clip", "crk", "cyl", "gsk", "blt"]);
  // u twice: reverse tree rooted at pst, then downward again — selection stays pst
  const up = viewLines(data, "tree", { rootId: "pst", reverse: true });
  let t = navTarget(up, "pst");
  assert.equal(up[t.selRow].nodeId, t.selectedId);
  const down = viewLines(data, "tree", { rootId: "pst", reverse: false });
  t = navTarget(down, t.selectedId);
  assert.equal(t.selectedId, "pst");
  assert.equal(down[t.selRow].nodeId, "pst");
  // selection not visible -> first node row, still synced
  t = navTarget(down, "blt");
  assert.equal(down[t.selRow].nodeId, t.selectedId);
});

test("0.8.1: frame carries leftW, narrow highlight width agrees", () => {
  const f = buildFrame(data, "tree", "proj", 44, 20, 0);
  assert.equal(f.leftW, 42);
  assert.equal(sw2(f.rows[0].left), f.leftW);
  const wide = buildFrame(data, "tree", "proj", 100, 20, 0);
  assert.equal(sw2(wide.rows[0].left), wide.leftW);
});

test("0.8.1: loadData names bad events/dates/qty", () => {
  const msg = (obj) => {
    const f = join(tmpdir(), `keifu-bad-${Math.random()}.json`);
    writeFileSync(f, JSON.stringify(obj));
    try { loadData(f); return ""; } catch (e) { return e.message; } finally { unlinkSync(f); }
  };
  const base = { nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }], edges: [{ from: "a", to: "b" }] };
  assert.match(msg({ ...base, events: "x" }), /`events` must be an array/);
  assert.match(msg({ ...base, events: [{ day: "1", text: "x" }] }), /events\[0\]/);
  assert.match(msg({ ...base, dates: [2026] }), /`dates` must be an array of strings/);
  assert.match(msg({ ...base, edges: [{ from: "a", to: "b", qty: "abc" }] }), /edges\[0\]\.qty must be a finite number/);
  assert.equal(msg({ ...base, events: [{ day: 1, text: "ok" }], dates: ["2026-01-01"] }), "");
});

test("0.8.1: path survives a 20k chain", () => {
  const N = 20000, nodes = [], edges = [];
  for (let i = 0; i < N; i++) nodes.push({ id: "n" + i, label: "P" + i });
  for (let i = 0; i < N - 1; i++) edges.push({ from: "n" + i, to: "n" + (i + 1) });
  const r = findPath({ nodes, edges }, "n0", "n" + (N - 1));
  assert.equal(r.path.length, N);
  assert.equal(r.alternatives, 0);
});

test("0.8.1: --version, ~ expansion, bidi strip, ZWJ width", () => {
  assert.equal(parseArgs(["--version"]).version, true);
  assert.equal(parseArgs(["-v"]).version, true);
  const out = execFileSync(process.execPath, [join(root, "dist/keifu-tui.js"), "--version"], { encoding: "utf8" });
  assert.equal(out.trim(), `keifu-tui ${VERSION}`);
  assert.equal(expandTilde("~/x.json"), homedir() + "/x.json");
  assert.equal(expandTilde("~"), homedir());
  assert.equal(expandTilde("/abs/x.json"), "/abs/x.json");
  assert.equal(stripControls("a\u202eb\u2066c"), "abc");
  assert.equal(sw2("👨‍👩‍👧"), 2);
});

// ---- 0.9.0: reducer + property test ----
import { initialUiState, step, stepMouse, applyImport } from "../dist/keifu-tui.js";

const press = (s, keys, d = data) => keys.reduce((st, k) => step(st, k, { data: d }), s);
const invariant = (s, d = data) => {
  const lines = viewLines(d, s.view, { rootId: s.rootId, reverse: s.reverse, folded: s.reverse ? s.foldedReverse : s.foldedForward });
  assert.ok(s.selRow >= 0 && s.selRow < Math.max(1, lines.length), `selRow ${s.selRow} out of ${lines.length}`);
  if (lines.some((l) => l.nodeId))
    assert.equal(lines[s.selRow]?.nodeId, s.selectedId, `row/id desync: row=${s.selRow} id=${s.selectedId} view=${s.view} mode=${s.mode}`);
  assert.ok(Number.isInteger(s.scrollTop) && s.scrollTop >= 0 && s.scrollTop <= Math.max(0, lines.length - 1),
    `scrollTop ${s.scrollTop} out of ${lines.length}`);
  for (const nav of s.navStack) assert.equal(typeof nav.reverse, "boolean");
  // Navigation shape: at the top (no root, downward) iff the stack is empty.
  assert.equal(!s.rootId && !s.reverse, s.navStack.length === 0,
    `nav desync: rootId=${s.rootId} reverse=${s.reverse} stack=${s.navStack.length}`);
};

test("0.9: reducer u,u,Backspace keeps row and id in sync (0.8.0 bug)", () => {
  let s = press(initialUiState(data, "tree"), ["j", "j"]); // proj -> eng -> pst
  assert.equal(s.selectedId, "pst");
  s = press(s, ["u"]);
  assert.equal(s.reverse, true);
  assert.equal(s.rootId, "pst");
  assert.equal(s.selectedId, "pst");
  invariant(s);
  s = press(s, ["u"]); // downward again; selection must not jump to Project
  assert.equal(s.reverse, false);
  assert.equal(s.selectedId, "pst");
  invariant(s);
  s = press(s, ["\x7f"]); // back to where-used pst
  assert.equal(s.reverse, true);
  assert.equal(s.rootId, "pst");
  invariant(s);
  s = press(s, ["\x7f"]); // back to all roots, not a 1-row tree
  assert.equal(s.reverse, false);
  assert.equal(s.rootId, undefined);
  assert.equal(s.selectedId, "pst");
  invariant(s);
});

test("0.9: reducer Enter re-roots, Backspace restores; state is not mutated", () => {
  const s0 = press(initialUiState(data, "tree"), ["j"]); // eng
  const s1 = step(s0, "\r", { data });
  assert.equal(s1.rootId, "eng");
  assert.equal(s1.selectedId, "eng");
  assert.equal(s1.navStack.length, 1);
  assert.equal(s0.rootId, undefined); // input untouched
  assert.equal(s0.navStack.length, 0);
  const s2 = step(s1, "\x7f", { data });
  assert.equal(s2.rootId, undefined);
  assert.equal(s2.selectedId, "eng");
  invariant(s2);
  const folded = step(s2, "z", { data });
  assert.ok(folded.foldedForward.has("eng"));
  assert.equal(s2.foldedForward.size, 0); // folded set cloned, not mutated
  invariant(folded);
});

test("0.9: reducer menu, search, help, effects as data", () => {
  let s = step(initialUiState(data, "tree"), "m", { data });
  assert.equal(s.mode, "menu");
  s = step(s, "q", { data }); // menu shortcut
  assert.equal(s.effect, "quit");
  s = press(initialUiState(data, "tree"), ["/", "c", "l", "i", "p", "\r"]);
  assert.equal(s.mode, "main");
  assert.equal(s.selectedId, "clip");
  assert.match(s.status, /\/clip — clip/);
  s = step(s, "n", { data }); // next Circlip occurrence (shared part)
  assert.equal(s.selectedId, "clip");
  invariant(s);
  s = press(initialUiState(data, "tree"), ["i", "~", "/", "x", "\r"]);
  assert.equal(s.effect, "import");
  assert.equal(s.importPath, "~/x");
  const imported = applyImport(s, data, "~/x");
  assert.equal(imported.effect, "none");
  assert.equal(imported.selectedId, "proj");
  assert.match(imported.status, /loaded: ~\/x \(8 nodes\)/);
  s = press(initialUiState(data, "tree"), ["?", "j"]);
  assert.equal(s.mode, "main"); // any key closes help, j is swallowed
  assert.equal(s.selectedId, "proj");
  // mouse: wheel scrolls rows (selection stays), mark click opens menu,
  // click outside closes
  s = stepMouse(initialUiState(data, "tree"), 65, 10, 5, { data });
  assert.equal(s.selectedId, "proj"); // 0.12: wheel no longer moves selection
  s = stepMouse(s, 0, 3, 1, { data });
  assert.equal(s.mode, "menu");
  s = stepMouse(s, 0, 60, 20, { data });
  assert.equal(s.mode, "main");
  invariant(s);
});

test("0.9: property — 20k random keys/mouse, selection invariant holds", () => {
  // Second dataset: deeper, shared parts, groups/days/events present.
  const nodes = [], edges = [];
  for (let i = 0; i < 40; i++) nodes.push({ id: "n" + i, label: "Part " + i, group: "g" + (i % 4), day: i % 5 });
  for (let i = 0; i < 39; i++) edges.push({ from: "n" + i, to: "n" + (i + 1), qty: 2 });
  for (let i = 0; i < 36; i += 3) edges.push({ from: "n" + i, to: "n39", qty: 1 }); // shared tail
  for (let i = 1; i < 38; i += 5) edges.push({ from: "n0", to: "n" + i });
  const synth = { nodes, edges, dates: ["d0", "d1", "d2", "d3", "d4"], events: [{ day: 1, text: "ev" }] };
  const keys = [
    "j", "j", "j", "k", "k", "g", "G", "\t", "1", "2", "3", "4", "/", "n",
    "\r", "\x7f", "u", "z", " ", "?", "m", "q", "h", "s", "i", "\x1b",
    "\x1b[B", "\x1b[A", "\x1bOB", "\x1bOA", "\x1b[6~", "\x1b[5~",
    "c", "C", "l", "p", "x", "~", ".", "[", "]", "\x03",
  ];
  const mulberry32 = (seed) => () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let steps = 0;
  for (const [seed, d] of [[1, data], [42, synth], [1337, data], [20261213, synth], [777, data]]) {
    const rnd = mulberry32(seed);
    let s = initialUiState(d, "tree");
    invariant(s, d);
    let now = 0;
    for (let i = 0; i < 4000; i++) {
      now += Math.floor(rnd() * 500); // sometimes inside double-click range
      const ctx = { data: d, viewport: { width: 80, height: 18 }, now };
      if (rnd() < 0.2) {
        const btn = [0, 0, 64, 65][Math.floor(rnd() * 4)];
        s = stepMouse(s, btn, 1 + Math.floor(rnd() * 45), 1 + Math.floor(rnd() * 18), ctx);
      } else {
        s = step(s, keys[Math.floor(rnd() * keys.length)], ctx);
      }
      steps++;
      invariant(s, d); // no exception, row/id agree, selRow in bounds
      assert.ok(["none", "quit", "cancel", "import", "splash"].includes(s.effect));
      if (s.effect === "import") assert.equal(typeof s.importPath, "string");
    }
  }
  assert.equal(steps, 20000);
});

// ---- 0.10.0: BOM pane, qty --of, diff marks, schema ----
import { detailTabLines, qtyOf, mergeDiff, DETAIL_TABS } from "../dist/keifu-tui.js";

test("0.10: [ ] cycle the right pane; needs and used-by answer in the frame", () => {
  let s = press(initialUiState(data, "tree"), ["j"]); // eng
  assert.equal(s.detailTab, "detail");
  s = step(s, "]", { data });
  assert.equal(s.detailTab, "needs");
  const needsFrame = renderFrame(data, "tree", "eng", 100, 24, s.detailTab);
  assert.match(needsFrame, /\[needs\]/);
  assert.match(needsFrame, /clip \(Circlip\) ×4/);
  assert.match(needsFrame, /blt \(Bolt M6\) ×4/);
  s = step(s, "]", { data });
  assert.equal(s.detailTab, "used-by");
  s = step(s, "]", { data });
  assert.equal(s.detailTab, "detail");
  s = step(s, "[", { data });
  assert.equal(s.detailTab, "used-by");
  assert.deepEqual(DETAIL_TABS, ["detail", "needs", "used-by"]);
  invariant(s);
  // needs sorted by qty desc, capped with a total; used-by totals from roots
  const needs = detailTabLines(data, data.nodes.find((n) => n.id === "eng"), "needs");
  assert.match(needs[1], /×4/);
  assert.match(needs.at(-1), /6 kinds in total/);
  const used = detailTabLines(data, data.nodes.find((n) => n.id === "clip"), "used-by");
  assert.ok(used.some((l) => /← pst \(Piston\) ×2/.test(l)));
  assert.ok(used.some((l) => /← crk \(Crankshaft\) ×2/.test(l)));
  assert.match(used.at(-1), /total from roots: ×4/);
  const usedFrame = renderFrame(data, "tree", "clip", 100, 24, "used-by");
  assert.match(usedFrame, /\[used-by\]/);
  assert.match(usedFrame, /total from roots: ×4/);
});

test("0.10: where-used (reverse) tree shows edge qty", () => {
  const lines = treeLines(data, { rootId: "clip", reverse: true });
  const pst = lines.find((l) => l.nodeId === "pst");
  assert.match(pst.text, /Piston \[PST-201\] ×2/);
});

test("0.10: qty --of answers one part, human and JSON, unknown ids named", () => {
  assert.equal(qtyOf(data, "eng", "clip"), 4);
  assert.equal(qtyOf(data, "eng", "eng"), 1);
  assert.equal(qtyOf(data, "pst", "blt"), 0);
  assert.throws(() => qtyOf(data, "eng", "nope"), /no node "nope"/);
  const a = parseArgs(["data.json", "--query", "qty", "eng", "--of", "clip", "--json"]);
  assert.deepEqual(a.query, { verb: "qty", args: ["eng"], of: "clip" });
  assert.throws(() => parseArgs(["data.json", "--query", "roots", "--of", "clip"]), /--of only goes with/);
  const human = runQuery(data, "qty", ["eng"], false, 100, { of: "clip" });
  assert.match(human, /one eng \(Engine assembly\) needs:/);
  assert.match(human, /clip \(Circlip\) ×4/);
  const parsed = JSON.parse(runQuery(data, "qty", ["eng"], true, 100, { of: "clip" }));
  assert.deepEqual(parsed, { schema: 1, query: "qty", id: "eng", of: "clip", qty: 4, missing: false });
  const out = execFileSync("node", [join(root, "dist/keifu-tui.js"), sample, "--query", "qty", "eng", "--of", "clip"], { encoding: "utf8" });
  assert.match(out, /×4/);
});

test("0.10: diff marks ride the merged tree lines (--print form)", () => {
  const b = JSON.parse(JSON.stringify(data));
  b.nodes = b.nodes.filter((n) => n.id !== "blt");
  b.edges = b.edges.filter((e) => e.to !== "blt");
  b.nodes.find((n) => n.id === "pst").label = "Piston φ52";
  b.nodes.push({ id: "ring", label: "Piston ring" });
  b.edges.push({ from: "pst", to: "ring", qty: 1 });
  const { data: merged, marks } = mergeDiff(data, b);
  assert.equal(marks.get("ring"), "added");
  assert.equal(marks.get("blt"), "removed");
  assert.equal(marks.get("pst"), "changed");
  const lines = treeLines(merged, { marks });
  assert.match(lines.find((l) => l.nodeId === "ring").text, /\+ Piston ring/);
  assert.equal(lines.find((l) => l.nodeId === "ring").status, "added");
  assert.match(lines.find((l) => l.nodeId === "blt").text, /- Bolt M6/);
  assert.match(lines.find((l) => l.nodeId === "pst").text, /~ Piston φ52/);
  // frame rows carry the status for colour; plain frame shows the marks
  const frame = renderFrame(merged, "tree", "proj", 100, 24, "detail", { marks });
  assert.match(frame, /\+ Piston ring/);
  assert.match(frame, /- Bolt M6/);
  // CLI --diff --print prints the marked tree, not the report
  const fa = join(tmpdir(), "keifu-diff-a.json"), fb = join(tmpdir(), "keifu-diff-b.json");
  writeFileSync(fa, JSON.stringify(data)); writeFileSync(fb, JSON.stringify(b));
  try {
    const out = execFileSync("node", [join(root, "dist/keifu-tui.js"), "--diff", fa, fb, "--print"], { encoding: "utf8" });
    assert.match(out, /\+ Piston ring/);
    assert.match(out, /- Bolt M6/);
    assert.ok(!out.includes("added nodes"));
    const report = execFileSync("node", [join(root, "dist/keifu-tui.js"), "--diff", fa, fb], { encoding: "utf8" });
    assert.match(report, /added nodes/); // pipe keeps the report form
  } finally { unlinkSync(fa); unlinkSync(fb); }
});

test("0.10: schema:1 on query, diff and print JSON", () => {
  for (const [verb, args] of [["stats", []], ["ancestors", ["clip"]], ["path", ["proj", "clip"]],
      ["node", ["pst"]], ["search", ["pist"]], ["roots", []], ["where-used", ["clip"]], ["qty", ["eng"]]]) {
    assert.equal(JSON.parse(runQuery(data, verb, args, true)).schema, 1, verb);
  }
  assert.equal(JSON.parse(runDiff(data, data, true)).schema, 1);
  const out = execFileSync("node", [join(root, "dist/keifu-tui.js"), sample, "--print", "--json"], { encoding: "utf8" });
  const parsed = JSON.parse(out);
  assert.equal(parsed.schema, 1);
  assert.equal(parsed.view, "tree");
  assert.ok(parsed.count > 0);
});

// ---- 0.10.1: Sonnet re-review fixes ----
import { viewModel, totalFromRoots, SCHEMA_VERSION } from "../dist/keifu-tui.js";

test("0.10.1: folding in the where-used tree does not fold the downward tree", () => {
  // Sonnet's repro: u to where-used, z folds Engine there, Backspace back.
  let s = press(initialUiState(data, "tree"), ["j", "j"]); // pst
  s = press(s, ["u", "j"]); // where-used tree rooted at pst, move to eng
  assert.equal(s.reverse, true);
  assert.equal(s.selectedId, "eng");
  s = step(s, "z", { data });
  assert.ok(s.foldedReverse.has("eng"));
  assert.equal(s.foldedForward.size, 0);
  s = press(s, ["\x7f", "\x7f"]); // back to all roots, downward
  assert.equal(s.reverse, false);
  assert.equal(s.rootId, undefined);
  const lines = viewLines(data, "tree", { folded: s.foldedForward });
  assert.ok(!lines.some((l) => l.text.includes("folded")), "downward tree must not show the reverse fold");
  assert.ok(lines.some((l) => l.nodeId === "pst"));
  invariant(s);
  // and the reverse fold is still there when going back up
  s = press(s, ["u"]);
  const up = viewLines(data, "tree", { rootId: s.rootId, reverse: true, folded: s.foldedReverse });
  assert.ok(up.some((l) => l.text.includes("▸ (1 folded)")));
});

test("0.10.1: totalFromRoots equals the per-root roll-up (sample + random DAG)", () => {
  const oldWay = (d, id) => {
    let total = 0;
    for (const r of roots(d)) {
      if (r.id === id) { total += 1; continue; }
      total += qtyRollup(d, r.id).find((x) => x.id === id)?.qty ?? 0;
    }
    return total;
  };
  for (const n of data.nodes) assert.equal(totalFromRoots(data, n.id), oldWay(data, n.id), n.id);
  assert.equal(totalFromRoots(data, "clip"), 4);
  const mulberry32 = (seed) => () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let trial = 0; trial < 60; trial++) {
    const rnd = mulberry32(1000 + trial);
    const N = 30, nodes = [], edges = [];
    for (let i = 0; i < N; i++) nodes.push({ id: "n" + i, label: "P" + i });
    for (let i = 0; i < N; i++)
      for (let j = i + 1; j < N; j++)
        if (rnd() < 0.12) edges.push({ from: "n" + i, to: "n" + j, qty: 1 + Math.floor(rnd() * 3) });
    const d = { nodes, edges };
    for (const n of nodes) assert.equal(totalFromRoots(d, n.id), oldWay(d, n.id), `trial ${trial} ${n.id}`);
  }
});

test("0.10.1: importing /core from a lookalike wrapper name does not run the CLI", () => {
  const wrapper = join(tmpdir(), "my-keifu-tui.mjs");
  writeFileSync(wrapper, `import { VERSION } from ${JSON.stringify(join(root, "dist/keifu-tui.js"))};\nconsole.log("wrapper ran", VERSION);\n`);
  try {
    const out = execFileSync(process.execPath, [wrapper], { encoding: "utf8" });
    assert.match(out, /wrapper ran 0\.16\.0/);
    assert.ok(!out.includes("Usage:"), "CLI help must not print on import");
  } finally { unlinkSync(wrapper); }
  // the real CLI still runs
  const out = execFileSync(process.execPath, [join(root, "dist/keifu-tui.js"), "--version"], { encoding: "utf8" });
  assert.equal(out.trim(), "keifu-tui 0.16.0");
});

test("0.10.1: diff marks are per-edge, with ×old→×new, node marks stay node-only", () => {
  const b = JSON.parse(JSON.stringify(data));
  b.edges.find((e) => e.from === "pst" && e.to === "clip").qty = 1; // only this edge changes
  const { data: merged, marks, edgeMarks } = mergeDiff(data, b);
  assert.equal(marks.size, 0, "no node changed, so no node marks");
  assert.equal(edgeMarks.size, 1);
  const lines = treeLines(merged, { marks, edgeMarks });
  const clipLines = lines.filter((l) => l.nodeId === "clip");
  assert.equal(clipLines.length, 2);
  const changed = clipLines.find((l) => l.status === "changed");
  assert.ok(changed, "the pst->clip line carries the mark");
  assert.match(changed.text, /~ Circlip \[CLIP\] ×2→×1/);
  const untouched = clipLines.find((l) => l !== changed);
  assert.equal(untouched.status, undefined, "crk->clip occurrence is unmarked");
  assert.ok(!untouched.text.includes("~"));
  // CLI --diff --print shows the same; status counts live in the TUI line
  const fa = join(tmpdir(), "keifu-diff2-a.json"), fb = join(tmpdir(), "keifu-diff2-b.json");
  writeFileSync(fa, JSON.stringify(data)); writeFileSync(fb, JSON.stringify(b));
  try {
    const out = execFileSync("node", [join(root, "dist/keifu-tui.js"), "--diff", fa, fb, "--print"], { encoding: "utf8" });
    assert.match(out, /×2→×1/);
    assert.equal((out.match(/~ Circlip/g) ?? []).length, 1);
  } finally { unlinkSync(fa); unlinkSync(fb); }
});

test("0.10.1: diff-mode needs/used-by exclude removed parts, listed separately", () => {
  const b = JSON.parse(JSON.stringify(data));
  b.nodes = b.nodes.filter((n) => n.id !== "blt");
  b.edges = b.edges.filter((e) => e.to !== "blt");
  const { data: merged, marks } = mergeDiff(data, b);
  const eng = merged.nodes.find((n) => n.id === "eng");
  const needs = detailTabLines(merged, eng, "needs", marks);
  assert.ok(!needs.some((l) => /^ {2}blt /.test(l)), "removed part not in the counted list");
  assert.ok(needs.some((l) => l.includes("removed (not counted):")));
  assert.ok(needs.some((l) => /- blt \(Bolt M6\) ×4/.test(l)));
  assert.match(needs.at(-3), /5 kinds in total/); // pst crk cyl clip gsk
  const blt = merged.nodes.find((n) => n.id === "blt");
  const used = detailTabLines(merged, blt, "used-by", marks);
  assert.match(used.at(-1), /total from roots: ×0 \(removed\)/);
  // without marks the same merged data counts everything (old behaviour)
  const plain = detailTabLines(merged, eng, "needs");
  assert.ok(plain.some((l) => /^ {2}blt \(Bolt M6\) ×4/.test(l)));
});

test("0.10.1: differential — cached model and fresh model agree step for step", () => {
  const nodes = [], edges = [];
  for (let i = 0; i < 40; i++) nodes.push({ id: "n" + i, label: "Part " + i, group: "g" + (i % 4), day: i % 5 });
  for (let i = 0; i < 39; i++) edges.push({ from: "n" + i, to: "n" + (i + 1), qty: 2 });
  for (let i = 0; i < 36; i += 3) edges.push({ from: "n" + i, to: "n39", qty: 1 });
  for (let i = 1; i < 38; i += 5) edges.push({ from: "n0", to: "n" + i });
  const synth = { nodes, edges, dates: ["d0", "d1", "d2", "d3", "d4"], events: [{ day: 1, text: "ev" }] };
  const keys = [
    "j", "j", "j", "k", "k", "g", "G", "\t", "1", "2", "3", "4", "/", "n",
    "\r", "\x7f", "u", "z", " ", "?", "m", "q", "h", "s", "i", "\x1b",
    "\x1b[B", "\x1b[A", "\x1bOB", "\x1bOA", "\x1b[6~", "\x1b[5~",
    "c", "l", "p", "x", "~", ".", "[", "]", "\x03",
  ];
  const mulberry32 = (seed) => () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const norm = (s) => JSON.stringify(s, (k, v) =>
    v instanceof Set ? [...v].sort() : v instanceof Map ? [...v.entries()].sort() : v);
  let steps = 0;
  for (const [seed, start] of [[7, data], [99, synth], [4242, data], [20261213, synth]]) {
    const rnd = mulberry32(seed);
    let d = start;
    let s = initialUiState(d, "tree");
    let cache; // shell-style: held across steps, refreshed on key change
    for (let i = 0; i < 3000; i++) {
      const fresh = viewModel(d, s);
      if (!cache || cache.key !== fresh.key) cache = fresh;
      let a, b;
      if (rnd() < 0.1) {
        const btn = [0, 64, 65][Math.floor(rnd() * 3)];
        const x = 1 + Math.floor(rnd() * 45), y = 1 + Math.floor(rnd() * 22);
        a = stepMouse(s, btn, x, y, { data: d, model: cache });
        b = stepMouse(s, btn, x, y, { data: d });
      } else {
        const key = keys[Math.floor(rnd() * keys.length)];
        a = step(s, key, { data: d, model: cache });
        b = step(s, key, { data: d });
      }
      assert.equal(norm(a), norm(b), `cache divergence seed=${seed} step=${i}`);
      s = b;
      steps++;
      if (s.effect === "import") {
        // Shell simulation: swap the data, applyImport, drop the cache.
        d = d === data ? synth : data;
        s = applyImport(s, d, s.importPath);
        cache = undefined;
        invariant(s, d);
      }
    }
  }
  assert.equal(steps, 12000);
});

test("0.10.1: viewModel memo returns the same model for the same shape", () => {
  const s = initialUiState(data, "tree");
  const m1 = viewModel(data, s);
  assert.equal(viewModel(data, s), m1);
  const moved = step(s, "j", { data });
  assert.equal(viewModel(data, moved), m1, "selection move does not rebuild");
  const folded = step(moved, "z", { data });
  assert.notEqual(viewModel(data, folded), m1, "fold rebuilds");
});

test("0.10.1: right pane keeps indentation", () => {
  const frame = renderFrame(data, "tree", "pst", 100, 24);
  assert.match(frame, /│ {3}id: pst/);
  assert.match(frame, /│ {3}parents: Engine assembly/);
  const needs = renderFrame(data, "tree", "eng", 100, 24, "needs");
  assert.match(needs, /│ {3}clip \(Circlip\) ×4/);
});

test("0.10.1: deep chain print/json prefix folds instead of exploding", () => {
  const N = 20000, nodes = [], edges = [];
  for (let i = 0; i < N; i++) nodes.push({ id: "n" + i, label: "P" + i });
  for (let i = 0; i < N - 1; i++) edges.push({ from: "n" + i, to: "n" + (i + 1) });
  const lines = treeLines({ nodes, edges });
  assert.equal(lines.length, N);
  const total = lines.reduce((sum, l) => sum + l.text.length, 0);
  assert.ok(total < N * 40, `total chars ${total}`);
  assert.match(lines[N - 1].text, /… 19999 └─ P19999/);
  assert.match(lines[2].text, /^ {3}└─ P2$/); // shallow output unchanged
  // CLI --print and --print --json survive the same chain
  const f = join(tmpdir(), "keifu-deep.json");
  writeFileSync(f, JSON.stringify({ nodes, edges }));
  try {
    const out = execFileSync("node", [join(root, "dist/keifu-tui.js"), f, "--print"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    assert.match(out, /… 19999 └─ P19999/);
    const parsed = JSON.parse(execFileSync("node", [join(root, "dist/keifu-tui.js"), f, "--print", "--json"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
    assert.equal(parsed.count, N);
    assert.equal(parsed.schema, 1);
  } finally { unlinkSync(f); }
});

test("0.10.1: SCHEMA_VERSION is exported and matches the JSON answers", () => {
  assert.equal(SCHEMA_VERSION, 1);
  assert.equal(JSON.parse(runQuery(data, "stats", [], true)).schema, SCHEMA_VERSION);
  assert.equal(JSON.parse(runDiff(data, data, true)).schema, SCHEMA_VERSION);
});

// ---------- 0.11.0: real core split, grammar version, CSV import ----------

import { parseCsv, toCsv, GRAMMAR_VERSION } from "../dist/keifu-tui.js";
import * as core from "../dist/keifu-core.js";

test("0.11.0: ./core is a real boundary — no ANSI, no readline, no stdout", () => {
  const src = readFileSync(join(root, "dist/keifu-core.js"), "utf8");
  assert.ok(!src.includes("\x1b"), "core must not contain escape sequences");
  assert.ok(!src.includes("readline"), "core must not import readline");
  assert.ok(!src.includes("process.stdout"), "core must not write to stdout");
  assert.ok(!src.includes("node:tty"), "core must not import tty");
  // The engine answers from core alone, and the tui entry re-exports it.
  assert.equal(core.GRAMMAR_VERSION, 1);
  assert.equal(core.qtyOf(data, "eng", "clip"), 4);
  assert.equal(JSON.parse(core.runQuery(data, "stats", [], true)).schema, 1);
});

test("0.11.0: grammar version — present 1 and absent pass, others refused by name", () => {
  assert.equal(GRAMMAR_VERSION, 1);
  const f = join(tmpdir(), "keifu-grammar.json");
  const load = (obj) => { writeFileSync(f, JSON.stringify(obj)); return loadData(f); };
  try {
    assert.equal(load({ grammar: 1, nodes: [], edges: [] }).grammar, 1);
    assert.equal(load({ nodes: [], edges: [] }).grammar, undefined); // absent = 1
    assert.throws(() => load({ grammar: 2, nodes: [], edges: [] }), /unsupported grammar version: 2/);
    assert.throws(() => load({ grammar: "1", nodes: [], edges: [] }), /unsupported grammar version/);
  } finally { unlinkSync(f); }
  assert.equal(data.grammar, 1); // the shipped sample declares it
});

test("0.11.0: CSV import — quotes, multi-parent merge, sample equivalence", () => {
  const csv = [
    "id,label,kind,group,day,parent,qty,code,note",
    'root,"Root, the first",root,g,0,,,R,"note with ""quotes"""',
    "a,Part A,part,g,1,root,2,A,",
    "shared,Shared,part,g,2,a,3,S,",
    "b,Part B,part,g,1,root,1,B,",
    "shared,,,,,b,5,,",
  ].join("\n");
  const d = parseCsv(csv);
  assert.equal(d.grammar, 1);
  assert.equal(d.nodes.length, 4); // shared merged, not duplicated
  assert.equal(d.nodes.find((n) => n.id === "root").label, "Root, the first");
  assert.equal(d.nodes.find((n) => n.id === "root").meta.note, 'note with "quotes"');
  assert.equal(d.nodes.find((n) => n.id === "shared").label, "Shared"); // merge keeps fields
  assert.equal(qtyOf(d, "root", "shared"), 2 * 3 + 1 * 5);
  assert.deepEqual(validate(d), []);
  // The shipped CSV sample is the JSON sample's parts: same qty answers.
  const fromCsv = loadData(join(root, "examples/sample-parts.csv"));
  assert.equal(fromCsv.nodes.length, data.nodes.length);
  assert.equal(fromCsv.edges.length, data.edges.length);
  assert.equal(qtyOf(fromCsv, "eng", "clip"), 4);
  assert.equal(qtyOf(fromCsv, "eng", "blt"), qtyOf(data, "eng", "blt"));
  assert.deepEqual(validate(fromCsv), []);
  // CLI: --query and --print work on .csv input.
  const out = execFileSync("node", [join(root, "dist/keifu-tui.js"),
    join(root, "examples/sample-parts.csv"), "--query", "qty", "eng", "--of", "clip"], { encoding: "utf8" });
  assert.match(out, /clip \(Circlip\) ×4/);
  const printed = execFileSync("node", [join(root, "dist/keifu-tui.js"),
    join(root, "examples/sample-parts.csv"), "--print"], { encoding: "utf8" });
  assert.match(printed, /Circlip \[CLIP\] ×2/);
});

test("0.11.0: CSV errors name the line", () => {
  assert.throws(() => parseCsv("label,parent\nx,y"), /csv line 1: header needs an `id` column/);
  assert.throws(() => parseCsv("id,weight\na,3"), /csv line 1: unknown column "weight"/);
  assert.throws(() => parseCsv("id,label\na,A\n,B"), /csv line 3: id is required/);
  assert.throws(() => parseCsv("id,parent,qty\na,,2"), /csv line 2: qty needs a parent/);
  assert.throws(() => parseCsv("id,parent,qty\na,b,many"), /csv line 2: qty must be a finite number/);
  assert.throws(() => parseCsv("id,day\na,soon"), /csv line 2: day must be a finite number/);
  assert.throws(() => parseCsv('id,label\na,"unterminated'), /csv line 2: unterminated quoted field/);
  assert.throws(() => parseCsv("id,label\na,A,extra"), /csv line 2: 3 fields for 2 columns/);
  assert.throws(() => parseCsv(""), /csv line 1: empty file/);
});

// ---------- CSV export: toCsv, parseCsv's inverse ----------

const canonCsv = (d) => JSON.stringify({
  grammar: d.grammar,
  nodes: d.nodes.map((n) => {
    const o = { id: n.id, label: n.label };
    if (n.kind !== undefined) o.kind = n.kind;
    if (n.group !== undefined) o.group = n.group;
    if (n.day !== undefined) o.day = n.day;
    if (n.meta !== undefined && Object.keys(n.meta).length)
      o.meta = Object.fromEntries(Object.entries(n.meta).sort(([a], [b]) => (a < b ? -1 : 1)));
    return o;
  }).sort((a, b) => (a.id < b.id ? -1 : 1)),
  edges: d.edges.map((e) => {
    const o = { from: e.from, to: e.to };
    if (e.qty !== undefined) o.qty = e.qty;
    if (e.missing !== undefined) o.missing = e.missing;
    if (e.day !== undefined) o.day = e.day;
    return o;
  }).sort((a, b) => {
    const k = (e) => [e.from, e.to, e.qty ?? "", e.missing ?? "", e.day ?? ""].join(" ");
    return k(a) < k(b) ? -1 : 1;
  }),
});

test("CSV export: CSV -> grammar -> CSV -> grammar keeps the grammar", () => {
  const before = loadData(join(root, "examples/sample-parts.csv"));
  const { csv, dropped } = toCsv(before);
  assert.deepEqual(dropped, []);
  assert.equal(csv.split("\n")[0], "id,label,kind,group,day,parent,qty,missing,code,note");
  assert.equal(canonCsv(parseCsv(csv)), canonCsv(before));
});

test("CSV export: round trip from JSON data (missing, qty 0, quotes, a node day apart from its edge days)", () => {
  const d = { grammar: 1,
    nodes: [
      { id: "root", label: 'Root, "top"', kind: "root", group: "g", day: 0, meta: { code: "R", note: "line1\nline2" } },
      { id: "a", label: "Part A", kind: "part", group: "g", day: 3, meta: { code: "A" } },
      { id: "b", label: "Part B", kind: "part", group: "g" },
    ],
    edges: [
      { from: "root", to: "a", qty: 0, day: 1 },
      { from: "root", to: "b", missing: "unpriced" },
    ] };
  const { csv, dropped } = toCsv(d);
  assert.deepEqual(dropped, []);
  assert.equal(canonCsv(parseCsv(csv)), canonCsv(d));
});

test("CSV export: what CSV cannot carry is named in dropped, never silently lost", () => {
  const d = { grammar: 1,
    nodes: [
      { id: "root", label: "Root", day: 0, meta: { code: "R", role: "the root" } },
      { id: "old", label: "Old part", superseded: true },
    ],
    edges: [{ from: "root", to: "old", qty: 1, label: "uses", type: "derive" }],
    events: [{ day: 0, text: "start" }, { day: 1, text: "review" }],
    dates: ["2026-01-01"] };
  const { csv, dropped } = toCsv(d);
  const named = dropped.join("\n");
  assert.match(named, /events \(2\)/);
  assert.match(named, /dates \(1\)/);
  assert.match(named, /meta\.role is not carried by CSV/);
  assert.match(named, /superseded is not carried by CSV/);
  assert.match(named, /edge root -> old: label is not carried by CSV/);
  assert.match(named, /edge root -> old: type is not carried by CSV/);
  const back = parseCsv(csv); // the carried part still parses and matches
  assert.equal(back.nodes.length, 2);
  assert.equal(back.edges[0].qty, 1);
  assert.deepEqual(validate(back), []);
});

test("CSV export: the shipped JSON sample keeps its qty answers through CSV", () => {
  const { csv, dropped } = toCsv(data);
  const back = parseCsv(csv);
  assert.deepEqual(validate(back), []);
  assert.equal(qtyOf(back, "eng", "clip"), 4);
  assert.equal(qtyOf(back, "eng", "blt"), qtyOf(data, "eng", "blt"));
  // The sample's meta.role / meta.phase, dates and events stay
  // behind — named in dropped, not silently lost.
  assert.match(dropped.join("\n"), /meta\.role is not carried by CSV/);
  assert.match(dropped.join("\n"), /events \(3\)/);
});

test("converter pairs fixture: examples/converter-pairs.json passes against the core", () => {
  const fixture = JSON.parse(readFileSync(join(root, "examples/converter-pairs.json"), "utf8"));
  assert.ok(fixture.cases.length >= 11, "pairs cover both directions");
  for (const c of fixture.cases) {
    if (c.direction === "grammar->csv->grammar") {
      const out = toCsv(c.input.grammar);
      assert.deepEqual(out.dropped, c.expect.dropped ?? [], c.name);
      assert.equal(canonCsv(parseCsv(out.csv)), canonCsv(c.input.grammar), c.name);
    } else if (c.expect.result === "reject") {
      let message = "";
      try { parseCsv(c.input.text); } catch (e) { message = String(e.message); }
      assert.ok(message.includes(c.expect.errorIncludes), `${c.name}: ${message}`);
    } else {
      assert.equal(canonCsv(parseCsv(c.input.text)), canonCsv(c.expect.grammar), c.name);
    }
  }
});

// ---- 検品10ループ (2026-12-15) ----
import { fit } from "../dist/keifu-tui.js";

test("検品1: loadData refuses mistyped fields by name; JSON BOM loads", () => {
  const f = join(tmpdir(), "keifu-inspect1.json");
  const load = (obj) => { writeFileSync(f, typeof obj === "string" ? obj : JSON.stringify(obj)); return loadData(f); };
  try {
    assert.deepEqual(load("\uFEFF{\"nodes\":[],\"edges\":[]}"), { nodes: [], edges: [] });
    assert.throws(() => load({ nodes: [{ id: "", label: "A" }], edges: [] }), /nodes\[0\]\.id must not be empty/);
    assert.throws(() => load({ nodes: [{ id: "a", label: "A", kind: 5 }], edges: [] }), /nodes\[0\]\.kind must be a string/);
    assert.throws(() => load({ nodes: [{ id: "a", label: "A", group: {} }], edges: [] }), /nodes\[0\]\.group must be a string/);
    assert.throws(() => load({ nodes: [{ id: "a", label: "A", day: "1" }], edges: [] }), /nodes\[0\]\.day must be a finite number/);
    assert.throws(() => load({ nodes: [{ id: "a", label: "A", superseded: "yes" }], edges: [] }), /superseded must be a boolean/);
    assert.throws(() => load({ nodes: [{ id: "a", label: "A", meta: [] }], edges: [] }), /meta must be an object/);
    // meta.code as a number used to load, then crash searchNodes
    assert.throws(() => load({ nodes: [{ id: "a", label: "A", meta: { code: 123 } }], edges: [] }), /meta\.code must be a string/);
    assert.throws(() => load({ nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
      edges: [{ from: "a", to: "b", label: 5 }] }), /edges\[0\]\.label must be a string/);
    assert.throws(() => load({ nodes: [], edges: [], events: [{ day: 1, text: "x", node: 5 }] }),
      /events\[0\]\.node must be a string/);
    // extra meta fields stay legal (grammar is open there)
    assert.equal(load({ nodes: [{ id: "a", label: "A", meta: { custom: 1 } }], edges: [] }).nodes[0].meta.custom, 1);
  } finally { unlinkSync(f); }
  // direct-API data with a mistyped code must not crash search either
  assert.deepEqual(searchNodes({ nodes: [{ id: "a", label: "A", meta: { code: 123 } }], edges: [] }, "1"), []);
});

test("検品2: CSV quoted-field edges — junk after a quote is named, spaces are tolerated", () => {
  assert.throws(() => parseCsv('id,label\na,"A"x\n'), /csv line 2: unexpected "x" after a quoted field/);
  assert.equal(parseCsv('id,label\na, "A,B"\n').nodes[0].label, "A,B"); // space before the quote
  assert.equal(parseCsv('id,label\na,"A" \n').nodes[0].label, "A"); // space after the quote
  assert.equal(parseCsv('id,label\na,""\n').nodes[0].label, "a"); // empty quoted label merges as absent
});

test("検品3: diff ~ mark lands on the parallel edge that actually changed", () => {
  const nodes = [{ id: "r", label: "R" }, { id: "p", label: "P" }];
  const a = { nodes, edges: [{ from: "r", to: "p", qty: 2, label: "keep" }, { from: "r", to: "p", qty: 3, label: "old" }] };
  const b = { nodes, edges: [{ from: "r", to: "p", qty: 2, label: "keep" }, { from: "r", to: "p", qty: 3, label: "new" }] };
  const m = mergeDiff(a, b);
  const lines = treeLines(m.data, { edgeMarks: m.edgeMarks }).map((l) => l.text);
  assert.ok(lines.some((l) => l.includes("P ×2 — keep") && !l.includes("~")), lines.join(" / "));
  assert.ok(lines.some((l) => l.includes("~ P ×3 — new")), lines.join(" / "));
});

test("検品4: path to self is the zero-edge path; exactly 100 paths is not capped", () => {
  const d = { nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }], edges: [{ from: "a", to: "b" }] };
  assert.deepEqual(findPath(d, "a", "a"), { path: ["a"], alternatives: 0, capped: false, reversed: false });
  assert.match(runQuery(d, "path", ["a", "a"], false), /shortest, 0 edges/);
  const layered = (mids) => {
    const nodes = [{ id: "a", label: "A" }, { id: "b", label: "B" }], edges = [];
    for (let i = 0; i < mids; i++) {
      nodes.push({ id: "x" + i, label: "X" + i });
      edges.push({ from: "a", to: "x" + i }, { from: "x" + i, to: "b" });
    }
    return { nodes, edges };
  };
  assert.deepEqual(
    (({ alternatives, capped }) => ({ alternatives, capped }))(findPath(layered(100), "a", "b")),
    { alternatives: 99, capped: false });
  assert.deepEqual(
    (({ alternatives, capped }) => ({ alternatives, capped }))(findPath(layered(101), "a", "b")),
    { alternatives: 99, capped: true });
});

test("検品5: qty overflow is named, never ×Infinity or JSON null", () => {
  const d = { nodes: [{ id: "r", label: "R" }, { id: "a", label: "A" }, { id: "b", label: "B" }],
    edges: [{ from: "r", to: "a", qty: 1e308 }, { from: "a", to: "b", qty: 1e308 }] };
  assert.throws(() => qtyRollup(d, "r"), /qty overflow at "b"/);
  assert.throws(() => runQuery(d, "qty", ["r"], true), /qty overflow/);
  assert.throws(() => totalFromRoots(d, "b"), /qty overflow/);
  // the pane names it instead of crashing the TUI
  const lines = detailTabLines(d, d.nodes[0], "needs");
  assert.match(lines.join("\n"), /qty overflow at "b"/);
});

test("検品6: emoji modifiers / ZWNJ / variation selectors are zero-width; fit never overflows", () => {
  assert.equal(strWidth("👍🏽"), 2); // base + skin tone = one glyph
  assert.equal(strWidth("a\u200cb"), 2); // ZWNJ does not advance
  assert.equal(strWidth("✈︎"), 1); // text presentation selector
  assert.equal(strWidth("1️⃣"), 2); // keycap sequence
  assert.equal(strWidth("🇯🇵"), 2); // flag pair is one glyph
  assert.equal(fit("ab", 0), "");
  assert.equal(strWidth(fit("👍🏽x", 2)), 2);
  assert.equal(fit("aあ", 2), "a…");
  for (const [s, w] of [["hello!", 5], ["あいうえお", 5], ["👍🏽👍🏽👍🏽", 4], ["abc", 1]])
    assert.equal(strWidth(fit(s, w)), w, `${s} @ ${w}`);
});

test("検品7: view with no node rows keeps no phantom selection; prompt backspace is code-point safe", () => {
  const d = { nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }], edges: [{ from: "a", to: "b" }] };
  let s = step(initialUiState(d, "tree"), "3", { data: d }); // timeline, no day data
  assert.equal(s.view, "timeline");
  assert.equal(s.selectedId, undefined);
  s = step(s, "1", { data: d });
  assert.equal(s.selectedId, "a"); // resyncs to the first node row
  let p = step(initialUiState(d, "tree"), "i", { data: d });
  p = step(p, "😀", { data: d });
  p = step(p, "\x7f", { data: d });
  assert.equal(p.promptText, "");
});

test("検品7: detail pane cache is keyed by the marks themselves", () => {
  const d = { nodes: [{ id: "r", label: "R" }, { id: "a", label: "A" }, { id: "b", label: "B" }],
    edges: [{ from: "r", to: "a" }, { from: "r", to: "b" }] };
  const node = d.nodes[0];
  const first = detailTabLines(d, node, "needs", new Map([["a", "removed"]])).join("\n");
  const second = detailTabLines(d, node, "needs", new Map([["b", "removed"]])).join("\n");
  assert.match(first, /removed \(not counted\):\n  - a/);
  assert.match(second, /removed \(not counted\):\n  - b/);
});

test("検品8: query output — where-used cap is announced, via is shortest-path evidence, empty search refused", () => {
  const nodes = [{ id: "p", label: "P" }], edges = [];
  for (let i = 0; i < 35; i++) { nodes.push({ id: "u" + i, label: "U" + i }); edges.push({ from: "u" + i, to: "p" }); }
  const out = runQuery({ nodes, edges }, "where-used", ["p"], false);
  assert.match(out, /… and 5 more \(all with --json\)/);
  assert.match(out, /35 direct users/);
  const d = { nodes: ["r", "a", "b", "c"].map((id) => ({ id, label: id })),
    edges: [{ from: "r", to: "a" }, { from: "r", to: "b" }, { from: "a", to: "c" }, { from: "b", to: "c" }, { from: "c", to: "b" }] };
  const hits = descendants(d, "r");
  assert.deepEqual(hits.find((h) => h.id === "b").via, [{ from: "r", to: "b" }]); // not c -> b
  assert.equal(hits.find((h) => h.id === "c").via.length, 2); // both shortest parents
  assert.throws(() => runQuery(d, "search", [""], false), /search needs a term/);
});

test("検品8: dangling edges do not hide nodes from roots/leaves/stats/tree", () => {
  const d = { nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
    edges: [{ from: "ghost", to: "a" }, { from: "b", to: "ghost2" }] };
  assert.deepEqual(roots(d).map((n) => n.id), ["a", "b"]);
  assert.deepEqual(leaves(d).map((n) => n.id), ["a", "b"]);
  const st = stats(d);
  assert.equal(st.roots, 2); assert.equal(st.leaves, 2); assert.equal(st.multiParent, 0);
  assert.deepEqual(treeLines(d).map((l) => l.nodeId), ["a", "b"]);
  // a reverse tree without a root starts from the leaves
  const chain = { nodes: ["r", "a", "b"].map((id) => ({ id, label: id })),
    edges: [{ from: "r", to: "a" }, { from: "a", to: "b" }] };
  assert.deepEqual(treeLines(chain, { reverse: true }).map((l) => l.nodeId), ["b", "a", "r"]);
});

test("検品9: CLI arguments refuse silent swallowing; completions cover every flag", () => {
  assert.throws(() => parseArgs(["f.json", "--theme"]), /--theme needs a value/);
  assert.throws(() => parseArgs(["f.json", "--theme", "--print"]), /--theme needs a value/);
  assert.throws(() => parseArgs(["f.json", "--theme", "neon"]), /unknown theme: neon/);
  assert.throws(() => parseArgs(["f.json", "--theme="]), /--theme needs a value/);
  assert.equal(parseArgs(["f.json", "--theme=hc"]).theme, "hc");
  assert.throws(() => parseArgs(["f.json", "--query", "stats", "--query", "roots"]), /--query given twice/);
  assert.throws(() => parseArgs(["--diff", "a.json", "b.json", "--diff", "c.json", "d.json"]), /--diff given twice/);
  assert.throws(() => parseArgs(["other.json", "--diff", "a.json", "b.json"]), /do not also give a data file/);
  assert.throws(() => parseArgs(["--diff", "a.json", "b.json", "--query", "stats"]), /cannot be combined/);
  assert.throws(() => parseArgs(["f.json", "--exit-code"]), /--exit-code only goes with --diff/);
  for (const shell of ["bash", "zsh", "fish"]) {
    const c = completions(shell);
    for (const flag of ["theme", "version", "of", "diff", "query", "completions"])
      assert.ok(c.includes(flag), `${shell} completion misses ${flag}`);
  }
  // KEIFU_THEME typo is a usage error (exit 2), not a silent default
  let code = 0;
  try {
    execFileSync("node", [join(root, "dist/keifu-tui.js"), sample, "--print"],
      { encoding: "utf8", env: { ...process.env, KEIFU_THEME: "neon" } });
  } catch (e) { code = e.status; }
  assert.equal(code, 2);
});

test("検品10: timeline with many distinct days stays linear", () => {
  const nodes = [], events = [];
  for (let i = 0; i < 50000; i++) {
    nodes.push({ id: "n" + i, label: "N" + i, day: i });
    events.push({ day: i, text: "e" + i });
  }
  const t0 = Date.now();
  const lines = renderTimeline({ nodes, edges: [], events }).split("\n");
  const ms = Date.now() - t0;
  assert.equal(lines.length, 150000);
  assert.equal(lines[0], "Day 0");
  assert.equal(lines.at(-1), "  • N49999");
  assert.ok(ms < 3000, `timeline 50k days took ${ms}ms (quadratic filter was ~15s)`);
  // list group order is by name, unchanged
  const listed = renderList({ nodes: [
    { id: "a", label: "A", group: "10" }, { id: "b", label: "B", group: "2" }, { id: "c", label: "C", group: "a" },
  ], edges: [] });
  assert.deepEqual(listed.split("\n").filter((l) => l.startsWith("##")), ["## 10", "## 2", "## a"]);
});

// ---------- 2026-12-15 adjudication: diff scope, parallel-edge marks,
// negative qty, cycle errors, combining-mark width ----------

test("adjudication 1: diff scope is stated; events-only change is not a difference", () => {
  const b = JSON.parse(JSON.stringify(data));
  b.events = [...(b.events ?? []), { day: 9, text: "new event" }];
  assert.match(runDiff(data, b, false), /^no differences \(nodes and edges only/);
  const c = JSON.parse(JSON.stringify(data));
  c.nodes[0].label = "Renamed";
  assert.match(runDiff(data, c, false), /\(nodes and edges only; events\/dates changes are not shown\)$/);
});

test("adjudication 2: identical parallel edges keep multiplicity and exact marks", () => {
  const N = (id) => ({ id, label: id });
  const two = { nodes: [N("r"), N("x")], edges: [{ from: "r", to: "x", qty: 2 }, { from: "r", to: "x", qty: 2 }] };
  const one = { nodes: [N("r"), N("x")], edges: [{ from: "r", to: "x", qty: 2 }] };
  // 2 -> 1: one removed edge, one removed mark, kept line unmarked
  let m = mergeDiff(two, one);
  assert.equal(diffData(two, one).removed.edges.length, 1);
  assert.equal(m.edgeMarks.size, 1);
  let lines = treeLines(m.data, { marks: m.marks, edgeMarks: m.edgeMarks }).map((l) => l.text);
  assert.equal(lines.filter((l) => l.includes("- x")).length, 1);
  assert.equal(lines.filter((l) => l.includes("x ×2") && !l.includes("- x")).length, 1);
  // 1 -> 2: one added edge, one added mark
  m = mergeDiff(one, two);
  assert.equal(m.edgeMarks.size, 1);
  lines = treeLines(m.data, { marks: m.marks, edgeMarks: m.edgeMarks }).map((l) => l.text);
  assert.equal(lines.filter((l) => l.includes("+ x")).length, 1);
  // 2 -> 0 and 0 -> 2: counts agree both ways
  const zero = { nodes: [N("r"), N("x")], edges: [] };
  assert.equal(mergeDiff(two, zero).edgeMarks.size, 2);
  assert.equal(mergeDiff(zero, two).edgeMarks.size, 2);
});

test("adjudication 3: negative qty is refused by name; zero is allowed", () => {
  assert.throws(() => parseCsv("id,parent,qty\nr,,\nx,r,-2\n"), /csv line 3: qty must not be negative/);
  const zero = parseCsv("id,parent,qty\nr,,\nx,r,0\n");
  assert.deepEqual(qtyRollup(zero, "r"), []); // zero contributes nothing
  const tmp = join(root, "tests", ".tmp-negqty.json");
  writeFileSync(tmp, JSON.stringify({ nodes: [{ id: "r", label: "r" }, { id: "x", label: "x" }], edges: [{ from: "r", to: "x", qty: -1 }] }));
  try { assert.throws(() => loadData(tmp), /edges\[0\]\.qty must not be negative/); }
  finally { unlinkSync(tmp); }
});

test("adjudication 5a: qty roll-up on a cycle throws by name, not empty", () => {
  const N = (id) => ({ id, label: id });
  const cyc = { nodes: [N("a"), N("b")], edges: [{ from: "a", to: "b" }, { from: "b", to: "a" }] };
  assert.throws(() => qtyRollup(cyc, "a"), /hits a cycle/);
  assert.throws(() => totalFromRoots(cyc, "a"), /hits a cycle/);
  const partial = { nodes: [N("r"), N("a"), N("b")], edges: [{ from: "r", to: "a" }, { from: "a", to: "b" }, { from: "b", to: "a" }] };
  assert.throws(() => qtyRollup(partial, "r"), /hits a cycle at/);
  const selfLoop = { nodes: [N("a")], edges: [{ from: "a", to: "a" }] };
  assert.throws(() => qtyRollup(selfLoop, "a"), /hits a cycle/);
});

test("adjudication 5b: Hebrew points and Devanagari Mn marks are zero-width", () => {
  assert.equal(strWidth("\u05D0\u05B0"), 1); // alef + sheva
  assert.equal(strWidth("\u0915\u093F"), 2); // ka + i-sign (Mc, spacing: stays 1)
  assert.equal(strWidth("\u0915\u094D\u0937"), 2); // k + virama + ssa
  assert.equal(charWidth(0x05b0), 0);
  assert.equal(charWidth(0x094d), 0);
  assert.equal(charWidth(0x093e), 1); // aa-sign is Mc
  assert.equal(charWidth(0x05be), 1); // maqaf punctuation stays 1
});

// ---- 0.12 candidates: scrollTop/click, diff c/C, qty CSV ----
import { frameGeometry } from "../dist/keifu-tui.js";

const bigData = (() => {
  const nodes = [{ id: "r", label: "Root" }], edges = [];
  for (let i = 0; i < 40; i++) { nodes.push({ id: "p" + i, label: "Part " + i }); edges.push({ from: "r", to: "p" + i, qty: 1 }); }
  return { nodes, edges };
})();
const vp = { width: 80, height: 13 }; // bodyH = 8

test("0.12: wheel moves scrollTop only; selection moves pull it minimally", () => {
  let s = initialUiState(bigData, "tree");
  s = stepMouse(s, 65, 10, 5, { data: bigData, viewport: vp });
  assert.equal(s.scrollTop, 3);
  assert.equal(s.selectedId, "r"); // selection untouched, now off-screen
  s = stepMouse(s, 65, 10, 5, { data: bigData, viewport: vp });
  assert.equal(s.scrollTop, 6);
  for (let i = 0; i < 30; i++) s = stepMouse(s, 65, 10, 5, { data: bigData, viewport: vp });
  assert.equal(s.scrollTop, 41 - 8); // clamped at lines - bodyH
  s = step(s, "j", { data: bigData, viewport: vp }); // selection move re-shows it
  assert.equal(s.selectedId, "p0");
  assert.ok(s.selRow >= s.scrollTop && s.selRow < s.scrollTop + 8);
  s = step(s, "G", { data: bigData, viewport: vp });
  assert.equal(s.scrollTop, 41 - 8);
  s = step(s, "g", { data: bigData, viewport: vp });
  assert.equal(s.scrollTop, 0);
  // frame honours scrollTop over the selection-derived window
  const f = buildFrame(bigData, "tree", "r", 80, 13, 0, {}, undefined, "detail", 10);
  assert.match(f.rows[0].left, /Part 9/);
  assert.equal(frameGeometry(80, 13).bodyH, 8);
});

test("0.12: click selects the row; double-click re-roots; borders/right pane inert", () => {
  let s = initialUiState(data, "tree");
  // body starts y=3: y=4 is the second line (eng)
  s = stepMouse(s, 0, 10, 4, { data, viewport: vp, now: 1000 });
  assert.equal(s.selectedId, "eng");
  assert.equal(s.rootId, undefined);
  // second click same row inside 400ms -> re-root like Enter
  s = stepMouse(s, 0, 10, 4, { data, viewport: vp, now: 1300 });
  assert.equal(s.rootId, "eng");
  assert.equal(s.navStack.length, 1);
  invariant(s);
  // slow second click only re-selects
  let t = initialUiState(data, "tree");
  t = stepMouse(t, 0, 10, 4, { data, viewport: vp, now: 1000 });
  t = stepMouse(t, 0, 10, 4, { data, viewport: vp, now: 2000 });
  assert.equal(t.rootId, undefined);
  assert.equal(t.selectedId, "eng");
  // right pane click and header click (away from mark) do nothing
  const { leftW } = frameGeometry(vp.width, vp.height);
  t = stepMouse(t, 0, leftW + 5, 4, { data, viewport: vp, now: 2100 });
  assert.equal(t.selectedId, "eng");
  t = stepMouse(t, 0, 40, 1, { data, viewport: vp, now: 2200 });
  assert.equal(t.mode, "main");
  // click after wheel scroll maps through scrollTop
  let u = initialUiState(bigData, "tree");
  u = stepMouse(u, 65, 10, 5, { data: bigData, viewport: vp }); // scrollTop 3
  u = stepMouse(u, 0, 10, 3, { data: bigData, viewport: vp, now: 100 });
  assert.equal(u.selectedId, "p2"); // line 3 = third child
});

test("0.12: diff c/C jumps between changed rows, wrapping; inert outside diff", () => {
  const b = JSON.parse(JSON.stringify(data));
  b.nodes.find((n) => n.id === "pst").label = "Piston X";
  b.nodes.push({ id: "new1", label: "New part" });
  b.edges.push({ from: "eng", to: "new1", qty: 1 });
  const { data: merged, marks, edgeMarks } = mergeDiff(data, b);
  let s = initialUiState(merged, "tree", marks, edgeMarks);
  s = step(s, "c", { data: merged, viewport: vp });
  assert.equal(s.selectedId, "pst");
  assert.match(s.status, /change 1\/2: pst/);
  s = step(s, "c", { data: merged, viewport: vp });
  assert.equal(s.selectedId, "new1");
  s = step(s, "c", { data: merged, viewport: vp }); // wraps
  assert.equal(s.selectedId, "pst");
  s = step(s, "C", { data: merged, viewport: vp }); // wraps back
  assert.equal(s.selectedId, "new1");
  invariant(s, merged);
  // outside diff mode c is unhandled and keeps the status line
  let t = { ...initialUiState(data, "tree"), status: "keep me" };
  t = step(t, "c", { data });
  assert.equal(t.status, "keep me");
  assert.equal(t.selectedId, "proj");
});

test("0.12: qty --format csv — all rows, quoting, --of, conflicts named", () => {
  const out = runQuery(data, "qty", ["eng"], false, 100, { format: "csv" });
  assert.equal(out.split("\n")[0], "id,label,qty,missing");
  assert.match(out, /^clip,Circlip,4,0$/m);
  assert.equal(out.split("\n").length, 7); // header + 6 kinds, no cap
  const one = runQuery(data, "qty", ["eng"], false, 100, { format: "csv", of: "clip" });
  assert.equal(one, "id,label,qty,missing\nclip,Circlip,4,0");
  const tricky = { nodes: [{ id: "r", label: "R" }, { id: "x", label: 'Wid,get "big"' }],
    edges: [{ from: "r", to: "x", qty: 2 }] };
  assert.match(runQuery(tricky, "qty", ["r"], false, 100, { format: "csv" }),
    /x,"Wid,get ""big""",2/);
  // args: shape conflicts are usage errors by name
  assert.equal(parseArgs(["f.json", "--query", "qty", "eng", "--format", "csv"]).format, "csv");
  assert.equal(parseArgs(["f.json", "--query", "qty", "eng", "--format=csv"]).format, "csv");
  assert.throws(() => parseArgs(["f.json", "--query", "qty", "eng", "--format", "csv", "--json"]),
    /--format csv and --json cannot be combined/);
  assert.throws(() => parseArgs(["f.json", "--query", "roots", "--format", "csv"]),
    /only goes with --query qty/);
  assert.throws(() => parseArgs(["f.json", "--format", "csv"]), /only goes with --query qty/);
  assert.throws(() => parseArgs(["f.json", "--query", "qty", "eng", "--format", "tsv"]),
    /unknown format: tsv/);
  assert.throws(() => parseArgs(["f.json", "--query", "qty", "eng", "--format", "--json"]),
    /--format needs a value/);
  for (const sh of ["bash", "zsh", "fish"]) assert.match(completions(sh), /--format|format/);
});

// ---------- conformance: shared grammar fixture (core semantics) ----------
test("conformance: shared fixture cases accept/reject as core rules", async () => {
  const { createHash } = await import("node:crypto");
  const { tmpdir } = await import("node:os");
  const raw = readFileSync(join(root, "examples/conformance.json"), "utf8");
  assert.equal(createHash("sha256").update(raw).digest("hex"),
    "57c357eaadb59882c3a63bc3924f5ce1d2896ba6f9e0d37707a07e71df512d89",
    "canonical fixture changed: update copies in keifu/ohgi/holon tests/");
  const doc = JSON.parse(raw);
  for (const c of doc.cases) {
    if (c.appliesTo && !c.appliesTo.includes("keifu-tui")) continue;
    const f = join(tmpdir(), "keifu-conformance-" + c.name + ".json");
    writeFileSync(f, JSON.stringify(c.data));
    let ok = true;
    try {
      const d = loadData(f);
      if (validate(d).length) ok = false;
    } catch { ok = false; } finally { unlinkSync(f); }
    assert.equal(ok, c.expect === "accept", "core " + c.name);
  }
  // data unchanged: shared part total survives
  const sampleCase = doc.cases.find((c) => c.name === doc.unchanged.case).data;
  assert.equal(sampleCase.edges.length, doc.unchanged.edgeCount);
  const { qtyOf } = await import("../dist/keifu-core.js");
  assert.equal(qtyOf(sampleCase, doc.unchanged.root, doc.unchanged.part), doc.unchanged.totalQty);
});


// ---------- 0.13.0: --select-out round-trip port ----------
import { selectionPayload, writeSelectionOut, checkSelectOutPath, clearSelectOut } from "../dist/keifu-tui.js";
import { mkdtempSync, statSync, symlinkSync, readdirSync, rmSync, existsSync } from "node:fs";

test("0.13.0: --select-out parsing and combination refusal", () => {
  assert.equal(parseArgs(["x.json", "--select-out", "sel.json"]).selectOut, "sel.json");
  assert.equal(parseArgs(["x.json", "--select-out=sel.json"]).selectOut, "sel.json");
  assert.throws(() => parseArgs(["x.json", "--select-out"]), /--select-out needs a file/);
  assert.throws(() => parseArgs(["x.json", "--select-out", "--print"]), /--select-out needs a file/);
  assert.throws(() => parseArgs(["x.json", "--select-out", "a", "--select-out", "b"]), /given twice/);
  for (const combo of [["--print"], ["--json"], ["--query", "stats"], ["--version"], ["--help"]])
    assert.throws(() => parseArgs(["x.json", "--select-out", "sel.json", ...combo]),
      /only goes with the interactive TUI/, combo.join(" "));
  assert.throws(() => parseArgs(["--diff", "a.json", "b.json", "--select-out", "sel.json"]),
    /only goes with the interactive TUI/);
  for (const sh of ["bash", "zsh", "fish"]) assert.match(completions(sh), /select-out/);
});

test("0.13.0: selection payload confirms, cancel is explicit null", () => {
  const node = data.nodes.find((n) => n.id === "pst");
  const payload = selectionPayload(data, "pst");
  assert.equal(payload.schema, SCHEMA_VERSION);
  assert.equal(payload.selected, "pst");
  assert.equal(payload.node.id, "pst");
  assert.equal(payload.node.label, node.label);
  if (node.group !== undefined) assert.equal(payload.node.group, node.group);
  if (node.day !== undefined) assert.equal(payload.node.day, node.day);
  assert.deepEqual(selectionPayload(data, undefined), { schema: SCHEMA_VERSION, selected: null });
  assert.deepEqual(selectionPayload(data, "no-such-id"), { schema: SCHEMA_VERSION, selected: null });
});

test("0.13.0: writeSelectionOut is atomic, mode 600, one JSON line", () => {
  const dir = mkdtempSync(join(tmpdir(), "keifu-sel-"));
  try {
    const f = join(dir, "sel.json");
    writeFileSync(f, "stale\n");
    writeSelectionOut(f, data, "clip");
    const raw = readFileSync(f, "utf8");
    assert.equal(raw.trim().split("\n").length, 1);
    assert.equal(JSON.parse(raw).selected, "clip");
    assert.equal(statSync(f).mode & 0o777, 0o600);
    // no tmp residue
    assert.deepEqual(readdirSync(dir), ["sel.json"]);
    // cancel overwrites the stale selection with explicit null
    writeSelectionOut(f, data, undefined);
    assert.equal(JSON.parse(readFileSync(f, "utf8")).selected, null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("0.13.0: --select-out refuses symlink and non-file targets by name", () => {
  const dir = mkdtempSync(join(tmpdir(), "keifu-sel-"));
  try {
    const target = join(dir, "real.json");
    writeFileSync(target, "keep me\n");
    const link = join(dir, "link.json");
    symlinkSync(target, link);
    assert.throws(() => checkSelectOutPath(link), /refuses a symlink/);
    assert.throws(() => writeSelectionOut(link, data, "pst"), /refuses a symlink/);
    assert.equal(readFileSync(target, "utf8"), "keep me\n"); // never followed
    assert.throws(() => checkSelectOutPath(dir), /not a plain file/);
    assert.throws(() => checkSelectOutPath(join(dir, "nope", "sel.json")), /not writable/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("0.13.0: reducer separates quit (confirm) from Ctrl-C (cancel)", () => {
  const s0 = initialUiState(data, "tree");
  assert.equal(step(s0, "q", { data }).effect, "quit");
  assert.equal(step(s0, "\x03", { data }).effect, "cancel");
  // menu Quit still confirms
  let m = step(s0, "m", { data });
  m = step(m, "q", { data });
  assert.equal(m.effect, "quit");
});

test("0.13.0: CLI refuses --select-out without a TTY, exit 2, writes nothing", () => {
  const dir = mkdtempSync(join(tmpdir(), "keifu-sel-"));
  try {
    const f = join(dir, "sel.json");
    let err;
    try {
      execFileSync(process.execPath, [join(root, "dist/keifu-tui.js"), sample, "--select-out", f],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) { err = e; }
    assert.ok(err, "must refuse without a TTY");
    assert.equal(err.status, 2);
    assert.match(String(err.stderr), /--select-out needs an interactive terminal/);
    assert.deepEqual(readdirSync(dir), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("0.13.0: clearSelectOut removes stale selection; absent is fine; symlink refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "keifu-sel-"));
  const f = join(dir, "sel.json");
  writeSelectionOut(f, data, "clip");
  clearSelectOut(f);
  assert.equal(existsSync(f), false);
  clearSelectOut(f); // absent: no throw
  const link = join(dir, "link.json");
  symlinkSync(f, link);
  assert.throws(() => clearSelectOut(link), /refuses a symlink/);
  assert.throws(() => checkSelectOutPath("/dev/null"), /not a plain file/);
});

// ---------- missing quantities (family vocabulary, edge qty) ----------
import { qtyMissing, missingInRollup, missingAbove, renderTree as rt2, diffData as dd2 } from "../dist/keifu-tui.js";
const missData = { grammar: 1,
  nodes: [{ id: "eng", label: "Engine" }, { id: "carb", label: "Carburetor" },
          { id: "pin", label: "Pin" }, { id: "clip", label: "Clip" }],
  edges: [{ from: "eng", to: "carb", missing: "unpriced" },
          { from: "eng", to: "pin", qty: 2 },
          { from: "carb", to: "clip", qty: 4 },
          { from: "pin", to: "clip", qty: 1 }] };

test("missing: roll-up keeps the part, qty is the known part, row is marked", () => {
  const roll = Object.fromEntries(qtyRollup(missData, "eng").map((r) => [r.id, r]));
  assert.deepEqual(roll.carb, { id: "carb", label: "Carburetor", qty: 0, missing: true });
  assert.deepEqual(roll.pin, { id: "pin", label: "Pin", qty: 2 });
  assert.equal(roll.clip.qty, 2); // known path only: 2 pins x 1 clip
  assert.equal(roll.clip.missing, true);
  assert.equal(qtyMissing(missData, "eng", "clip"), true);
  assert.equal(qtyMissing(missData, "eng", "pin"), false);
  assert.equal(missingInRollup(missData, "eng"), 1);
  assert.equal(missingAbove(missData, "clip"), 1);
  assert.equal(stats(missData).missingEdges, 1);
});

test("missing: tree, where-used and query answers name the reason and the count", () => {
  assert.match(rt2(missData), /Carburetor ×\? \(unpriced\)/);
  assert.deepEqual(whereUsed(missData, "carb"), [{ id: "eng", label: "Engine", missing: "unpriced" }]);
  const j = JSON.parse(runQuery(missData, "qty", ["eng"], true));
  assert.equal(j.missingEdges, 1);
  assert.equal(j.results.find((r) => r.id === "carb").missing, true);
  const of = JSON.parse(runQuery(missData, "qty", ["eng"], true, 100, { of: "clip" }));
  assert.deepEqual([of.qty, of.missing], [2, true]);
  assert.match(runQuery(missData, "qty", ["eng"], false), /missing qty on 1 edge below/);
  assert.match(runQuery(missData, "stats", [], false), /missing qty edges: 1/);
  assert.match(runQuery(missData, "qty", ["eng"], false, 100, { format: "csv" }),
    /id,label,qty,missing\ncarb,Carburetor,0,1/);
});

test("missing: both-written, spelling and node placement are refused by name", () => {
  const write = (data) => { const f = join(tmpdir(), "keifu-missing-" + Math.random() + ".json");
    writeFileSync(f, JSON.stringify(data)); return f; };
  const base = { grammar: 1, nodes: missData.nodes };
  assert.throws(() => loadData(write({ ...base, edges: [{ from: "eng", to: "carb", qty: 1, missing: "unknown" }] })),
    /has both qty and missing/);
  assert.throws(() => loadData(write({ ...base, edges: [{ from: "eng", to: "carb", missing: "unweidhed" }] })),
    /is not unpriced \/ unweighed \/ unknown/);
  assert.throws(() => loadData(write({ grammar: 1,
    nodes: [{ id: "eng", label: "Engine", missing: "unknown" }], edges: [] })),
    /put missing on the edge/);
});

test("missing: CSV column, blank is not missing, refusals carry the line", () => {
  const d = parseCsv("id,label,parent,qty,missing\neng,Engine,,,\ncarb,Carburetor,eng,,unpriced\npin,Pin,eng,2,\n");
  assert.deepEqual(d.edges[0], { from: "eng", to: "carb", missing: "unpriced" });
  assert.equal(stats(d).missingEdges, 1);
  assert.throws(() => parseCsv("id,parent,qty,missing\neng,,,\ncarb,eng,1,unknown\n"),
    /csv line 3: "carb" has both qty and missing/);
  assert.throws(() => parseCsv("id,parent,missing\ncarb,,unknown\n"),
    /csv line 2: missing needs a parent/);
  assert.throws(() => parseCsv("id,parent,missing\neng,,\ncarb,eng,soon\n"),
    /csv line 3: missing of "carb" is not/);
});

test("missing: diff sees qty -> missing as a changed edge", () => {
  const before = { ...missData, edges: missData.edges.map((e) =>
    e.to === "carb" ? { from: "eng", to: "carb", qty: 1 } : e) };
  const d = dd2(before, missData);
  assert.equal(d.changed.edges.length, 1);
  assert.deepEqual(d.changed.edges[0].fields.missing, [null, "unpriced"]);
});

// ---------- meeting-ledger sample ----------
test("meeting-ledger sample loads clean and keeps the cross-meeting decision path", () => {
  const d = loadData(join(root, "examples/sample-meeting.json"));
  assert.deepEqual(validate(d), []);
  assert.equal(d.nodes.length, 11);
  assert.equal(d.edges.length, 10);
  assert.deepEqual(findPath(d, "m1", "d-price2").path,
    ["m1", "m1-a2", "d-price", "d-price2"]);
});

// ---------- annotation column alignment (Japanese labels) ----------
test("align: tree pads Japanese sibling labels so ×qty starts in one display column", () => {
  const ja = { grammar: 1, nodes: [
    { id: "root", label: "組立", group: "g" },
    { id: "a", label: "ピストン", group: "g" },
    { id: "b", label: "Circlip", group: "g" },
    { id: "c", label: "六角ボルト", group: "g" },
  ], edges: [
    { from: "root", to: "a", qty: 2 },
    { from: "root", to: "b", qty: 2 },
    { from: "root", to: "c", qty: 12 },
  ] };
  assert.equal(renderTree(ja), [
    "組立",
    "├─ ピストン   ×2",
    "├─ Circlip    ×2",
    "└─ 六角ボルト ×12",
  ].join("\n"));
  // The × of every annotated sibling sits at the same display column.
  const cols = renderTree(ja).split("\n").slice(1)
    .map((l) => strWidth(l.slice(0, l.indexOf("×"))));
  assert.ok(cols.every((c) => c === cols[0]));
});

test("align: a wide label without qty still opens the gate for its siblings", () => {
  const mixed = { grammar: 1, nodes: [
    { id: "root", label: "組立", group: "g" },
    { id: "a", label: "ピストン", group: "g" },
    { id: "b", label: "Circlip", group: "g" },
    { id: "c", label: "六角ボルト", group: "g" },
  ], edges: [
    { from: "root", to: "a", qty: 1 },
    { from: "root", to: "b", qty: 2 },
    { from: "root", to: "c", qty: 4 },
  ] };
  assert.equal(renderTree(mixed), [
    "組立",
    "├─ ピストン",
    "├─ Circlip    ×2",
    "└─ 六角ボルト ×4",
  ].join("\n"));
});

test("align: narrow-only data renders byte-identical to the historical form", () => {
  const ascii = { grammar: 1, nodes: [
    { id: "root", label: "Assembly", group: "g" },
    { id: "a", label: "Piston", group: "g" },
    { id: "b", label: "Circlip", group: "g" },
    { id: "c", label: "Hex bolt", group: "g" },
  ], edges: [
    { from: "root", to: "a", qty: 2 },
    { from: "root", to: "b", qty: 2 },
    { from: "root", to: "c", qty: 12 },
  ] };
  assert.equal(renderTree(ascii), [
    "Assembly",
    "├─ Piston ×2",
    "├─ Circlip ×2",
    "└─ Hex bolt ×12",
  ].join("\n"));
});

test("align: list pads Japanese labels so (in / out) starts in one display column", () => {
  const ja = { grammar: 1, nodes: [
    { id: "a", label: "ピストン", group: "駆動", meta: { role: "往復部品" } },
    { id: "b", label: "Circlip", group: "駆動", meta: { role: "止め輪" } },
    { id: "c", label: "六角ボルト", group: "駆動", meta: { role: "締結" } },
  ], edges: [{ from: "a", to: "b", qty: 2 }] };
  assert.equal(renderList(ja), [
    "## 駆動",
    "  • ピストン — 往復部品  (in 0 / out 1)",
    "  • Circlip — 止め輪     (in 1 / out 0)",
    "  • 六角ボルト — 締結    (in 0 / out 0)",
  ].join("\n"));
  const cols = renderList(ja).split("\n").slice(1)
    .map((l) => strWidth(l.slice(0, l.indexOf("(in"))));
  assert.ok(cols.every((c) => c === cols[0]));
});

// ---------- 0.15.0: context footer ----------
import { contextFooterText } from "../dist/keifu-tui.js";

test("0.15.0: the context footer names file, view, position, selection and keys", () => {
  const sel = { id: "d-form", label: "form first" };
  assert.equal(
    contextFooterText("examples/sample-meeting.json", "tree", 2, 13, sel, 200).trimEnd(),
    " examples/sample-meeting.json · tree · 3/13 · form first (d-form) · j/k move · Enter root · / search · [ ] pane · q quit");
});

test("0.15.0: the context footer follows the selection", () => {
  const a = contextFooterText("f.json", "tree", 0, 13, { id: "a", label: "A" }, 200);
  const b = contextFooterText("f.json", "tree", 5, 13, { id: "b", label: "B" }, 200);
  assert.match(a, /1\/13 · A \(a\)/);
  assert.match(b, /6\/13 · B \(b\)/);
});

test("0.15.0: the context footer omits the selection segment when nothing is selected", () => {
  const s = contextFooterText("", "list", 0, 4, undefined, 200);
  assert.equal(s.trimEnd(), " (no file) · list · 1/4 · j/k move · Enter root · / search · [ ] pane · q quit");
});

test("0.15.0: the context footer fits the terminal width, Japanese labels included", () => {
  const sel = { id: "x", label: "決定：受け口は一枚の画面から始める" };
  const s = contextFooterText("examples/sample-meeting.json", "tree", 2, 13, sel, 24);
  assert.ok(sw2(s) <= 24, `width ${sw2(s)} <= 24`);
  assert.ok(s.startsWith(" examples/sample-me"));
});

test("help: non-interactive use leads, interactive use follows", () => {
  const out = execFileSync("node", [join(root, "dist/keifu-tui.js"), "--help"], { encoding: "utf8" });
  const ni = out.indexOf("Non-interactive use (scripts, CI, pipes)");
  const ia = out.indexOf("Interactive use:");
  assert.ok(ni > 0, "non-interactive section present");
  assert.ok(ia > ni, "interactive section after non-interactive");
  for (const s of ["--print", "--query <verb>", "--diff", "Exit codes: 0 ok", "no colour codes"]) {
    assert.ok(out.includes(s), `help mentions ${s}`);
  }
});
