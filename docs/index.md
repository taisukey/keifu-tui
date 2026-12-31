---
prev: false
---

<style>
.logo-dark-only{display:none}
@media (prefers-color-scheme: dark){.logo-dark-only{display:inline}.logo-light-only{display:none}}
</style>


<p align="center">
  <img class="logo-dark-only" src="./public/docs/logo-dark.svg" alt="keifu-tui logo" width="88"><img class="logo-light-only" src="./public/docs/logo-light.svg" alt="keifu-tui logo" width="88">
</p>

# keifu-tui

<p align="center">
  <a href="https://www.npmjs.com/package/@taisukey/keifu-tui"><img src="https://img.shields.io/npm/v/@taisukey/keifu-tui" alt="npm version" style="display:inline-block;height:20px;width:auto;vertical-align:middle"></a>
  <a href="https://github.com/taisukey/keifu-tui/blob/main/LICENSE"><img src="https://img.shields.io/github/license/taisukey/keifu-tui" alt="License: MIT" style="display:inline-block;height:20px;width:auto;vertical-align:middle"></a> <a href="https://deepwiki.com/taisukey/keifu-tui"><img src="https://devin.ai/assets/askdeepwiki.png" alt="Ask DeepWiki" height="20" style="display:inline-block;height:20px;width:auto;vertical-align:middle"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/@taisukey/keifu-tui"><img src="./public/docs/try-button.svg" alt="Try keifu-tui in your terminal with npx"></a>
</p>

<p align="center">
  <b>English</b> · <a href="README.ja.html">日本語</a>
</p>

**The terminal layer for [keifu](https://github.com/taisukey/keifu).**

keifu is one grammar — `nodes` / `edges` / `day` / `group` — with a renderer for each role:

- 2D to read
- 3D to look at
- static output to print
- **terminal to check** — a lineage or a BOM over SSH, or in an agent session, with no browser

Written in TypeScript. Zero runtime dependencies. Two files:

- query core — `@taisukey/keifu-tui/core`, 16.8 KB gzipped
- terminal shell — 34.1 KB gzipped together with the core

<img src="./public/docs/screenshot.png" alt="keifu-tui: full-screen TUI with view tabs, a tree pane and a detail pane">

**Try it on the sample data** (no install):

```sh
curl -O https://raw.githubusercontent.com/taisukey/keifu-tui/main/examples/sample-parts.json
npx @taisukey/keifu-tui sample-parts.json
```

The same grammar in a browser: the [keifu live demo](https://taisukey.github.io/keifu/demo.html).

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

### Without the screen: scripts, CI, pipes

Every read-only face works with no terminal at all — in a CI job, over SSH, or in a pipe:

- No TTY is needed, and the TUI never starts when stdout is piped.
- Piped output carries no colour codes, with or without `NO_COLOR`. Repeated runs print identical bytes.
- Exit codes are the contract: `0` ok, `1` data or query error, `2` usage error. `--diff --exit-code` turns "the lineage changed" into exit `1`, so a job can gate on it.
- `-` reads the data from stdin, for `--print` and `--query` alike.

```sh
keifu-tui data.json --query stats --json    # machine-readable summary
keifu-tui data.json --print --view list     # one view as plain text
keifu-tui --diff a.json b.json --exit-code  # exit 1 when the lineage changed
cat data.json | keifu-tui - --query roots   # stdin works for queries too
```

### Ask: `--query`

The agent tool surface. Read-only questions, named as a person would ask them. Ten verbs:

- `ancestors <id>` / `descendants <id>` / `path <id> <id>`
- `node <id>` / `search <term>`
- `roots` / `leaves` / `stats`
- `where-used <id>` — who uses this part
- `qty <id>` — how many of each descendant one unit needs (`--of <part>` asks for one part)

Answers carry their evidence: depth and the edges walked.
`--json` also shapes `--print` output.
The state is the JSON file itself, so agents ask the lineage instead of driving the screen.

### Compare and stay safe: `--diff`

- Shows added, removed and changed nodes and edges. `--json` for the machine-readable form.
- Malformed data — duplicate ids, dangling edges, cycles — is reported by name. Nothing is drawn.
- The tool never repairs your data for you.
- `NO_COLOR` turns colour off. `TERM=dumb` falls back to plain text.
- `--theme hc` (or `KEIFU_THEME=hc`) is the one high-contrast theme: white on black, yellow as the only accent. `NO_COLOR` wins over it.
- Exit codes: `0` ok, `1` data or query error, `2` usage error.
  `--diff` exits `0` when the comparison ran, differences or not. `--exit-code` makes it exit `1` when there are differences.
- Shell completions: `--completions bash|zsh|fish`.

### Hand the choice back: `--select-out <file>`

The round-trip port for hosts that embed the TUI — a herdr pane, an agent. Interactive only.

- On quit (`q` or menu Quit), the selected node is written to `<file>` as one line of JSON, mode 600, atomically:
  `{"schema":1,"selected":"<id>","node":{"id":...,"label":...,"group":...,"day":...}}`
  Optional node fields appear only when present.
- At startup, any existing `<file>` is removed. No file means no selection yet — even after SIGKILL or a crash.
- Ctrl-C cancels and writes `{"schema":1,"selected":null}` instead. A stale selection is never mistaken for a fresh one.
- Exit codes: quit `0`, cancel `130` (128+SIGINT; SIGTERM `143`, SIGHUP `129`).
- Devices such as `/dev/null` are refused. The contract needs a real file.
- Parallel panes must not share one `<file>`. Give each instance its own path.
- Combining it with `--query` / `--print` / `--json` / `--diff`, or running without a TTY, is a usage error (exit `2`).
- A symlink at `<file>` is refused by name, never followed.

### Data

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

- Working examples: `examples/sample-parts.json`, a meeting ledger in `examples/sample-meeting.json`, and camp gear in `examples/sample-camp-gear.json` (fictional data).
- Meeting-ledger sample page (fictional data): https://taisukey.github.io/keifu-tui/sample-meeting.en.html
- Camp-gear sample page (fictional data): https://taisukey.github.io/keifu-tui/sample-camp-gear.en.html
- `"grammar": 1` versions the data itself. Files without it read as grammar 1.
- CSV works too: a `.csv` file with `id,label,parent,qty` columns (see `examples/sample-parts.csv`) opens in every mode.
- A qty not decided yet is written as `missing` with a reason (`unweighed` / `unpriced` / `unknown`) on the edge; totals then say they are the known part only. See [docs/missing.md](docs/missing.md).

## Views

| View | What it shows |
| --- | --- |
| `tree` | Hierarchy from the roots, following edges. Quantities as `×N`, derivations marked. |
| `list` | Nodes grouped by `group`, with in/out edge counts and roles. |
| `timeline` | Nodes and events ordered by `day`, with `dates` labels when present. |
| `graph` | Plain-text adjacency: parents (`←`) and children (`→`) for every node. |

## The TUI

- Opens with a short splash. The window-and-tree mark draws itself in, then shrinks to a mini mark (●─◉) at the top-left.
- Full-screen, in the alternate screen:
  - header — view tabs and counts
  - left pane — the current view
  - right pane — the selected node's detail
  - key bar at the bottom
- The selection is highlighted. The detail pane follows it.
- A faint context line under the frame names the open file, the view, the selection position and the main keys. It follows the selection.
- Redraws on resize. Scrolls to keep the selection visible.
- Click the mini mark (or press `m`) for a Finder-style menu: import another JSON file, switch views, replay the splash, help, quit. Every item shows its shortcut.
- Mouse wheel scrolls without moving the selection. Click a row to select it. Double-click to re-root.

## Keys (interactive)

| Key | Action |
| --- | --- |
| `Tab` or `1`–`4` | Switch view |
| `↑` `↓` or `j` `k` | Move the selection (detail panel follows) |
| `/` then `n` | Search, jump to the next match |
| `Enter` / `Backspace` | Re-root at the selection / return |
| `u` | Where-used tree, upward |
| `z` | Fold or unfold a subtree |
| `[` / `]` | Right pane: detail / needs / used-by |
| `m` or click `●─◉` | Open the menu |
| `i` | Import a JSON file (path prompt) |
| `s` | Replay the splash |
| `h` | Help overlay |
| `q` | Quit |

When stdout is not a TTY — a pipe, a file, an agent — keifu-tui prints the selected view as plain text and exits. No escape codes, nothing interactive to get stuck on.

## Why a terminal view?

Most JavaScript visualization libraries add renderers inside the web: SVG, Canvas, WebGL, server-side images.
The terminal is a separate ecosystem of generic widgets.
A grammar-first library shipping its own terminal layer is rare.

For lineage data, it is the layer you reach for when you are already in a shell: checking what changed, what a part contains, what uses it — without opening a browser.

## Development

```sh
npm install
npm test        # builds with tsc, then runs node --test
npm run build
```

- Two TypeScript files: the query core and the terminal shell.
- View renderers are pure string builders, exported for testing and reuse.
- The TUI shell is hand-rolled ANSI — no Ink, no OpenTUI. The comparison and the triggers for revisiting that choice are in [DECISION-tui-renderer.md](DECISION-tui-renderer.md).

### Architecture spec (.ael)

The boundary spec and its honest limit are in [docs/architecture-spec.md](docs/architecture-spec.md). Large-lineage measurements are in [docs/measured.md](docs/measured.md).

## The family

One grammar, a renderer for each role:

- [keifu](https://github.com/taisukey/keifu) — 2D in the browser, to read
- [keifu-3d](https://github.com/taisukey/keifu-3d) — 3D, to look at
- keifu-tui — the terminal, to check from a shell (this repo)
- [keifu-mcp](https://github.com/taisukey/keifu-mcp) — MCP, for agents to ask the lineage
- [keifu-balloon](https://github.com/taisukey/keifu-balloon) — the expression layer, to play back
- [keifu-quicklook](https://github.com/taisukey/keifu-quicklook) — Quick Look in Finder, to glance
- [herdr-keifu](https://github.com/taisukey/herdr-keifu) — herdr plugin, session lineage in a pane ([marketplace](https://herdr.dev/tui/plugins/))
- [ohgi](https://github.com/taisukey/ohgi) — sunburst / icicle views of the same trees
- [holon](https://github.com/taisukey/holon) — tree exploration where every part can become the whole
- [chatmap](https://github.com/taisukey/chatmap) — a skill that maps chat threads
- The grammar itself: [keifu grammar 1](https://taisukey.github.io/keifu/grammar.html) — the spec in words, with the JSON Schema and the conformance guide.
- Converters: [the converter contract](https://taisukey.github.io/keifu/converters.html) — the promises every converter in the family keeps, and the pair fixture that checks them.


## License

MIT © Taisuke Yanase (Studio Tico)
