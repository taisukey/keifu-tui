// Regenerate docs/screenshot.png (the README image) from the current UI.
//
//   npm run screenshot            # build, render, overwrite docs/screenshot.png
//   node tools/screenshot.mjs --out /tmp/shot.png   # render elsewhere
//   node tools/screenshot.mjs --no-build            # reuse the existing dist/
//
// The frame comes from buildFrame() over the fixed fixture
// examples/sample-parts.json (tree view, Piston selected, detail tab), so a
// UI change and its screenshot can land in the same commit: change the UI,
// run this, commit both. Rasterising is delegated to
// tools/screenshot-render.py (python3 + Pillow, dev-only; the package itself
// stays zero-dependency). Same fixture + same font => same PNG bytes; the
// canonical font is DejaVu Sans Mono (see the render script for fallbacks,
// KEIFU_SCREENSHOT_FONT overrides).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const opt = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const outArg = opt("--out") ?? "docs/screenshot.png";
const out = isAbsolute(outArg) ? outArg : join(root, outArg);

// Fixed shot: if these change, the README caption baked into the image
// (selection = Piston) must change with them.
const FIXTURE = "examples/sample-parts.json";
const VIEW = "tree";
const SELECTED = "pst";
const DETAIL_TAB = "detail";
const WIDTH = 100;
const HEIGHT = 22;

if (!argv.includes("--no-build")) {
  const tsc = join(root, "node_modules/typescript/bin/tsc");
  if (!existsSync(tsc)) {
    console.error("screenshot: node_modules/typescript not found — run `npm install` first (or pass --no-build to reuse dist/).");
    process.exit(1);
  }
  execFileSync(process.execPath, [tsc, "-p", "tsconfig.json"], { cwd: root, stdio: "inherit" });
}

const { buildFrame, loadData, validate, formatProblems, strWidth } =
  await import(join(root, "dist/keifu-tui.js"));

const data = loadData(join(root, FIXTURE));
const problems = validate(data);
if (problems.length) {
  console.error(formatProblems(problems, FIXTURE));
  process.exit(1);
}
if (!data.nodes.some((n) => n.id === SELECTED)) {
  console.error(`screenshot: fixture ${FIXTURE} has no node "${SELECTED}" to select.`);
  process.exit(1);
}

// Compose the screen exactly as the interactive shell's draw() does:
// plain lines first, then the selection highlight over the left pane and
// the accent node (◉ drawn as a yellow ●) on top.
const f = buildFrame(data, VIEW, SELECTED, WIDTH, HEIGHT, undefined, {}, undefined, DETAIL_TAB);
const lines = [f.header, f.top];
let highlight = null;
f.rows.forEach((r, i) => {
  if (r.selected) highlight = { row: i + 2, col: 1, cols: f.leftW };
  lines.push(r.right ? `│${r.left}│${r.right}│` : `│${r.left}│`);
});
lines.push(f.bottom, f.footer);
if (!highlight) {
  console.error("screenshot: selected row is not on screen; adjust WIDTH/HEIGHT/SELECTED.");
  process.exit(1);
}
const accentCol = strWidth(lines[0].slice(0, lines[0].indexOf("◉")));
lines[0] = lines[0].replace("◉", "●");

const payload = {
  lines,
  highlight,
  accent: { row: 0, col: accentCol },
  title: "Rex — keifu-tui sample-parts.json",
  caption:
    "Interactive TUI: left pane = the view (tree / list / timeline / graph), " +
    "right pane = detail of the selected node, bottom = key bar. " +
    "The highlighted row is the selection (Piston). " +
    "With --print, the same views are emitted as plain CLI text for pipes and agents.",
  out,
};

const render = spawnSync("python3", [join(root, "tools/screenshot-render.py")], {
  input: JSON.stringify(payload),
  encoding: "utf8",
});
if (render.error) {
  console.error(`screenshot: cannot run python3 (${render.error.message}). The renderer needs python3 + Pillow.`);
  process.exit(1);
}
process.stdout.write(render.stdout);
process.stderr.write(render.stderr);
process.exit(render.status ?? 1);
