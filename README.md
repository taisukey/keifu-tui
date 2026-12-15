<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
    <img src="docs/logo-light.svg" alt="keifu-tui logo" width="88">
  </picture>
</p>

# keifu-tui

<p align="center">
  <a href="https://www.npmjs.com/package/@taisukey/keifu-tui"><img src="https://img.shields.io/npm/v/@taisukey/keifu-tui" alt="npm version"></a>
  <a href="https://github.com/taisukey/keifu-tui/blob/main/LICENSE"><img src="https://img.shields.io/github/license/taisukey/keifu-tui" alt="License: MIT"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/@taisukey/keifu-tui"><img src="docs/try-button.svg" alt="Try keifu-tui in your terminal with npx"></a>
</p>

<p align="center">
  <b>English</b> · <a href="README.ja.md">日本語</a>
</p>

**The terminal layer for [keifu](https://github.com/taisukey/keifu).**

keifu is a family built on one grammar — `nodes` / `edges` / `day` / `group` — with a renderer for each role: 2D to read, 3D to look at, static output to print. keifu-tui adds the terminal renderer: to check a lineage or a BOM over SSH or in an agent session, with no browser.

Written in TypeScript. Zero runtime dependencies. Two files — a query core (`@taisukey/keifu-tui/core`, 15.8 KB gzipped) and the terminal shell — 30.7 KB gzipped together.

![keifu-tui: full-screen TUI with view tabs, a tree pane and a detail pane](docs/screenshot.png)

**Try it on the sample data** (no install):

```sh
curl -O https://raw.githubusercontent.com/taisukey/keifu-tui/main/examples/sample-parts.json
npx @taisukey/keifu-tui sample-parts.json
```

The same grammar in a browser: the [keifu live demo](https://taisukey.github.io/keifu/).

## Install

```sh
npm install -g @taisukey/keifu-tui
# or run it once, without installing
npx @taisukey/keifu-tui data.json
```

Requires Node.js 18 or later.

## Usage

```sh
keifu-tui data.json                       # the TUI: paned screen, tree view first
keifu-tui data.json --view timeline       # start from another view
keifu-tui data.json --print               # plain output, for pipes and agents
keifu-tui data.json --print --view graph
keifu-tui data.json --query ancestors clip          # ask the lineage a question
keifu-tui data.json --query path proj clip --json   # same, machine-readable
keifu-tui --diff a.json b.json            # what changed between two files
cat data.json | keifu-tui - --print       # - reads stdin
keifu-tui data.json --select-out sel.json # hand the chosen node back as a file
```

`--query` is the agent tool surface: read-only questions over the grammar,
named as a person would ask them. Ten verbs — `ancestors <id>`,
`descendants <id>`, `path <id> <id>`, `node <id>`, `search <term>`,
`roots`, `leaves`, `stats`, `where-used <id>` (who uses this part),
`qty <id>` (how many of each descendant one unit needs; `--of <part>` asks for one part). Answers carry their evidence (depth and the
edges walked); `--json` also shapes `--print` output. The state is the
JSON file itself, so agents ask the lineage instead of driving the screen.

`--diff` compares two files and shows added, removed and changed nodes
and edges (`--json` for the machine-readable form). Malformed data —
duplicate ids, dangling edges, cycles — is reported by name and nothing
is drawn; the tool never repairs your data for you. `NO_COLOR` turns
colour off, `TERM=dumb` falls back to plain text. `--theme hc`
(or `KEIFU_THEME=hc`) is the one high-contrast theme — white on black,
yellow as the only accent; `NO_COLOR` wins over it. Exit codes: 0 ok,
1 data or query error, 2 usage error (`--diff` exits 0 when the
comparison ran, differences or not; `--exit-code` makes it exit 1
when there are differences). Shell completions: `--completions bash|zsh|fish`.

`--select-out <file>` is the round-trip port for hosts that embed the
TUI (a herdr pane, an agent): interactive only, and on quit (`q` or
menu Quit) the selected node is written to `<file>` as one line of
JSON, mode 600, atomically —
`{"schema":1,"selected":"<id>","node":{"id":...,"label":...,"group":...,"day":...}}`
(optional node fields appear only when present). At startup any
existing `<file>` is removed — no file means no selection yet, even
after SIGKILL or a crash. Ctrl-C cancels and writes
`{"schema":1,"selected":null}` instead, so a stale selection from an
earlier run is never mistaken for a fresh one. Exit codes: quit 0,
cancel 130 (128+SIGINT; SIGTERM 143, SIGHUP 129). Devices such as
`/dev/null` are refused: the contract needs a real file. Parallel
panes must not share one `<file>`; give each instance its own path. Combining it
with `--query`/`--print`/`--json`/`--diff`, or running without a TTY,
is a usage error (exit 2); a symlink at `<file>` is refused by name,
never followed.

In the TUI, `/` searches and `n` jumps to the next match; `Enter` re-roots
the tree at the selection (Backspace returns), `u` shows the where-used
tree upward, `z` folds or unfolds a subtree, and `[` / `]` switch the right pane between detail, needs and used-by.

The data file is the keifu grammar — the same JSON that `@taisukey/keifu` renders in a browser:

```json
{
  "grammar": 1,
  "nodes": [{ "id": "eng", "label": "Engine assembly", "group": "design", "day": 0 }],
  "edges": [{ "from": "proj", "to": "eng", "qty": 1 }],
  "events": [{ "day": 0, "text": "Design" }],
  "dates": ["2026-01-01"]
}
```

A working example ships in `examples/sample-parts.json`. The `"grammar": 1` field versions the data itself; files without it read as grammar 1. CSV works too: a `.csv` file with `id,label,parent,qty` columns (see `examples/sample-parts.csv`) opens in every mode.

## Views

| View | What it shows |
| --- | --- |
| `tree` | Hierarchy from the roots, following edges. Quantities appear as `×N`, derivations are marked. |
| `list` | Nodes grouped by `group`, with in/out edge counts and roles. |
| `timeline` | Nodes and events ordered by `day`, with `dates` labels when present. |
| `graph` | Plain-text adjacency: parents (`←`) and children (`→`) for every node. |

## The TUI

In a terminal, keifu-tui opens with a short splash — the window-and-tree mark draws itself in, then shrinks to a mini mark (●─◉) at the top-left of the main screen. The full-screen TUI lives in the alternate screen: a header with view tabs and counts, a left pane with the current view, a right pane with the selected node's detail, and a key bar at the bottom. The selection is highlighted and the detail pane follows it. The screen redraws on resize and scrolls to keep the selection visible.

Clicking the mini mark (or pressing `m`) opens a Finder-style menu: import another JSON file on the spot, switch views, replay the splash, open help, or quit — every item with its shortcut shown. The mouse wheel scrolls the view without moving the selection; click a row to select it, double-click to re-root.

## Keys (interactive)

| Key | Action |
| --- | --- |
| `Tab` or `1`–`4` | Switch view |
| `↑` `↓` or `j` `k` | Move the selection (detail panel follows) |
| `m` or click `●─◉` | Open the menu |
| `i` | Import a JSON file (path prompt) |
| `s` | Replay the splash |
| `h` | Help overlay |
| `q` | Quit |

When stdout is not a TTY — a pipe, a file, an agent — keifu-tui prints the selected view as plain text and exits. No escape codes, nothing interactive to get stuck on.

## Why a terminal view?

Most JavaScript visualization libraries add renderers inside the web: SVG, Canvas, WebGL, server-side images. The terminal is a separate ecosystem of generic widgets. A grammar-first library shipping its own terminal layer is rare — and for lineage data it is the layer you reach for when you are already in a shell: checking what changed, what a part contains, what uses it, without opening a browser.

## Development

```sh
npm install
npm test        # builds with tsc, then runs node --test (40 tests)
npm run build
```

The source is a single TypeScript file, `src/keifu-tui.ts`. The view renderers are pure string builders and are exported for testing and reuse.

The TUI shell is hand-rolled ANSI — no Ink, no OpenTUI. The comparison and the triggers for revisiting that choice are recorded in [DECISION-tui-renderer.md](DECISION-tui-renderer.md).

### Architecture spec (.ael)

The boundary spec and its honest limit are in [docs/architecture-spec.md](docs/architecture-spec.md). Large-lineage measurements are in [docs/measured.md](docs/measured.md).

## The family

One grammar, a renderer for each role:

- [keifu](https://github.com/taisukey/keifu) — 2D in the browser, to read
- [keifu-3d](https://github.com/taisukey/keifu-3d) — 3D, to look at
- keifu-tui — the terminal, to check from a shell (this repo)
- [keifu-mcp](https://github.com/taisukey/keifu-mcp) — MCP, for agents to ask the lineage
- [herdr-keifu](https://github.com/taisukey/herdr-keifu) — herdr plugin, session lineage in a pane ([marketplace](https://herdr.dev/tui/plugins/))
- [ohgi](https://github.com/taisukey/ohgi) — sunburst / icicle views of the same trees
- [holon](https://github.com/taisukey/holon) — tree exploration where every part can become the whole

One grammar. Many small tools. The data passes between them unchanged.

## License

MIT © Taisuke Yanase (Studio Tico)
