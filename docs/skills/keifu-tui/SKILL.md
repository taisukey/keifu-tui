---
name: keifu-tui
description: Check keifu lineage data (parts/BOM, revisions, family or school lineages) from a terminal — over SSH or in an agent session, with no browser — using keifu-tui. Use when the user wants to open a keifu JSON/CSV file in a full-screen TUI, ask the lineage read-only questions (ancestors, descendants, where-used, quantity roll-up, path, search) from a script or agent via --query or --print, diff two lineage files, or hand a user's selection back to a host program with --select-out.
---

# keifu-tui

keifu-tui is the terminal layer for [keifu](https://github.com/taisukey/keifu).
The data is the keifu grammar — `nodes` / `edges` / `day` / `group`
in one JSON file — and keifu-tui is the renderer for checking it
from a shell: a full-screen TUI for a person, plain output and
named queries for pipes and agents. No browser anywhere.

Written in TypeScript, zero runtime dependencies. Two parts: a
query core (`@taisukey/keifu-tui/core`, 16.8 KB gzipped) and the
terminal shell (34.1 KB gzipped together with the core). Current
version: 0.14.0. MIT licensed. Requires Node.js 18 or later.

## When to use / when not to

keifu-family: terminal layer, stable. Its seat is checking from a
shell.

Use keifu-tui when:

- The reader is already in a terminal — over SSH, in an agent
  session — and a lineage or BOM needs checking without opening a
  browser.
- A script or agent needs answers from lineage data: ancestors,
  where-used, quantity roll-ups, a diff. Use `--query` or `--print`;
  never drive the interactive screen.
- Two lineage files must be compared (`--diff`), or a host program
  needs the node a person picked (`--select-out`).

Do not use keifu-tui when:

- The lineage should be read as a picture in a web page — graph,
  cards, tree, matrix — that is keifu's seat; in 3D over time,
  keifu-3d's seat.
- The asker is an MCP client that should call tools, not shell
  commands — that is keifu-mcp's seat (it wraps this same core).
- The data is one tree whose composition should read at a glance —
  that is ohgi's seat; drilling in is holon's seat.

## Install

```sh
npm install -g @taisukey/keifu-tui
# or run it once, without installing
npx @taisukey/keifu-tui@0.14.0 data.json
```

Try it on the sample data (no install):

```sh
curl -O https://raw.githubusercontent.com/taisukey/keifu-tui/main/examples/sample-parts.json
npx @taisukey/keifu-tui@0.14.0 sample-parts.json
```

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

When stdout is not a TTY — a pipe, a file, an agent — keifu-tui
prints the selected view as plain text and exits. No escape codes,
nothing interactive to get stuck on.

### Ask: `--query`

Read-only questions, named as a person would ask them. Ten verbs:

- `ancestors <id>` / `descendants <id>` / `path <id> <id>`
- `node <id>` / `search <term>`
- `roots` / `leaves` / `stats`
- `where-used <id>` — who uses this part
- `qty <id>` — how many of each descendant one unit needs
  (`--of <part>` asks for one part)

Answers carry their evidence: depth and the edges walked. `--json`
also shapes `--print` output. The state is the JSON file itself, so
agents ask the lineage instead of driving the screen.

### Compare: `--diff`

Shows added, removed and changed nodes and edges; `--json` for the
machine-readable form. Malformed data — duplicate ids, dangling
edges, cycles — is reported by name and nothing is drawn. The tool
never repairs your data for you. Exit codes: `0` ok, `1` data or
query error, `2` usage error. `--diff` exits `0` when the comparison
ran, differences or not; `--exit-code` makes it exit `1` when there
are differences.

### Hand the choice back: `--select-out <file>`

The round-trip port for hosts that embed the TUI — a herdr pane, an
agent. Interactive only. On quit, the selected node is written to
`<file>` as one line of JSON, mode 600, atomically:
`{"schema":1,"selected":"<id>","node":{...}}`. Ctrl-C cancels and
writes `{"schema":1,"selected":null}` instead. Each instance needs
its own file; combining `--select-out` with `--query` / `--print` /
`--json` / `--diff`, or running without a TTY, is a usage error.

## The data

The same JSON that `@taisukey/keifu` renders in a browser:

```json
{
  "grammar": 1,
  "nodes": [{ "id": "eng", "label": "Engine assembly", "group": "design", "day": 0 }],
  "edges": [{ "from": "proj", "to": "eng", "qty": 1 }],
  "events": [{ "day": 0, "text": "Design" }],
  "dates": ["2026-01-01"]
}
```

- `"grammar": 1` versions the data itself; files without it read
  as grammar 1.
- CSV works too: a `.csv` file with `id,label,parent,qty` columns
  opens in every mode.
- A qty not decided yet is written as `missing` with a reason
  (`unweighed` / `unpriced` / `unknown`) on the edge; totals then
  say they are the known part only. A blank qty means 1; `0` means
  known to be absent — neither is `missing`.

Views: `tree` (hierarchy from the roots, quantities as `×N`),
`list` (nodes grouped by `group`, with in/out edge counts),
`timeline` (nodes and events ordered by `day`), `graph` (plain-text
adjacency, parents `←` and children `→`).

## What it does not do

- No writing verbs: it never edits, repairs or saves the data file.
  Bad data is reported by name, not fixed.
- No browser views and no pictures: output is text — the TUI, or
  plain text when piped.
- No server and no fetching: the file on disk is the whole state.
- The TUI is not a remote control for agents. Agents use `--query`
  and `--print`; the screen is for a person.

## Common mistakes

- **Driving the TUI from an agent.** Scraping the interactive
  screen is the wrong surface. `--query <verb>` and `--print`
  answer the same questions as plain text or JSON, with exit codes.
- **Sharing one `--select-out` file between panes.** Parallel
  instances overwrite each other's selection port. Give each its
  own path, and remember no file means no selection yet.
- **Reading `missing` as zero.** A `missing` qty means not yet
  known, with a reason; totals that include it say they cover the
  known part only. Blank is 1, `0` is known-absent.
- **Expecting silent cleanup.** Duplicate ids, dangling edges and
  cycles stop the run and are named. Fix the data; the tool will
  not guess.

## Try it

- Sample data and meeting-ledger sample page:
  https://github.com/taisukey/keifu-tui/tree/main/examples
- npm: https://www.npmjs.com/package/@taisukey/keifu-tui
- Source: https://github.com/taisukey/keifu-tui

One grammar. Many small tools. The data passes between them
unchanged — the same file opens in keifu (browser) and answers
through keifu-mcp (agents).
