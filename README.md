# keifu-tui

**The terminal layer for [keifu](https://github.com/taisukey/keifu).**

keifu is a family built on one grammar — `nodes` / `edges` / `day` / `group` — with a renderer for each role: 2D to read, 3D to look at, static output to print. keifu-tui adds the fourth mouth: the terminal, to check a lineage or a BOM over SSH or in an agent session, with no browser.

Written in TypeScript. Zero runtime dependencies.

![keifu-tui: full-screen TUI with view tabs, a tree pane and a detail pane](docs/screenshot.png)

[日本語 README](README.ja.md)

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
```

The data file is the keifu grammar — the same JSON that `@taisukey/keifu` renders in a browser:

```json
{
  "nodes": [{ "id": "eng", "label": "Engine assembly", "group": "design", "day": 0 }],
  "edges": [{ "from": "proj", "to": "eng", "qty": 1 }],
  "events": [{ "day": 0, "text": "Design" }],
  "dates": ["2026-01-01"]
}
```

A working example ships in `examples/sample-parts.json`.

## Views

| View | What it shows |
| --- | --- |
| `tree` | Hierarchy from the roots, following edges. Quantities appear as `×N`, derivations are marked. |
| `list` | Nodes grouped by `group`, with in/out edge counts and roles. |
| `timeline` | Nodes and events ordered by `day`, with `dates` labels when present. |
| `graph` | Plain-text adjacency: parents (`←`) and children (`→`) for every node. |

## The TUI

In a terminal, keifu-tui opens a full-screen TUI in the alternate screen: a header with view tabs and counts, a left pane with the current view, a right pane with the selected node's detail, and a key bar at the bottom. The selection is highlighted and the detail pane follows it. The screen redraws on resize and scrolls to keep the selection visible.

## Keys (interactive)

| Key | Action |
| --- | --- |
| `Tab` or `1`–`4` | Switch view |
| `↑` `↓` or `j` `k` | Move the selection (detail panel follows) |
| `q` | Quit |

When stdout is not a TTY — a pipe, a file, an agent — keifu-tui prints the selected view as plain text and exits. No escape codes, nothing interactive to get stuck on.

## Why a terminal view?

Most JavaScript visualization libraries add renderers inside the web: SVG, Canvas, WebGL, server-side images. The terminal is a separate ecosystem of generic widgets. A grammar-first library shipping its own terminal layer is rare — and for lineage data it is the layer you reach for when you are already in a shell: checking what changed, what a part contains, what uses it, without opening a browser.

## Development

```sh
npm install
npm test        # builds with tsc, then runs node --test (10 tests)
npm run build
```

The source is a single TypeScript file, `src/keifu-tui.ts`. The view renderers are pure string builders and are exported for testing and reuse.

## License

MIT © Taisuke Yanase (Studio Tico)
