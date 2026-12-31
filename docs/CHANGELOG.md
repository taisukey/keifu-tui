# Changelog

## Unreleased

## 0.16.0 (2027-01-01)

- `--query path` now says when the path it found runs the other
  way. The JSON result gains `"reversed": true` when the found
  path is the reverse of the one asked for; forward results are
  unchanged and carry no such field. The plain output adds one
  line naming the direction that was found, e.g.
  `no path clip → proj; found proj → clip instead`.
  `from` / `to` and the path itself keep the
  requested order, so existing consumers are unaffected.

- Non-interactive use is now the front face. `--help` leads with
  a "Non-interactive use (scripts, CI, pipes)" section, and both
  READMEs gained a "Without the screen" section stating the
  guarantees: no TTY needed, no colour codes in piped output
  (with or without `NO_COLOR`), byte-identical repeated output,
  the exit-code contract (`0` ok, `1` data or query error, `2`
  usage error, `--diff --exit-code` for change gating) and stdin
  via `-`. No behaviour changed; the surface is documented as it
  already worked and pinned by tests.

## 0.15.0 (2026-12-23)

- Context footer in interactive mode: a faint line under the
  frame names the open file, the current view, the selection
  position (row / total) and the selected node, plus the main
  keys. It follows the selection as it moves, and an import (i)
  updates the file name it shows. Non-interactive output
  (--print / --json / --query) is unchanged.

- The camp-gear sample now has an English data file,
  `examples/sample-camp-gear.en.json` (same structure,
  English labels and notes), and the English Pages sample
  uses it throughout: its screenshot is rendered from the
  English data and its open / query commands name the
  English file. The Japanese page and data are unchanged.

- The meeting sample now has an English data file,
  `examples/sample-meeting.en.json` (same structure, English
  labels, quotes and speakers), and the English Pages sample
  uses it throughout: its screenshot is rendered from the
  English data and its open / query commands name the English
  file. The Japanese page and data are unchanged.

- CSV export: `toCsv` in the core is `parseCsv`'s inverse.
  Grammar data goes back to the same CSV columns, so a file
  that came in as CSV can be worked on and written back out
  as CSV. What the columns cannot carry (events, dates, edge
  label / type, meta keys other than code / note, superseded)
  is named in the returned `dropped` list, never silently
  lost. Round-trip equality (CSV -> grammar -> CSV ->
  grammar) is pinned by tests and by the converter pair
  fixture (examples/converter-pairs.json).

- The meeting-ledger sample graduates to a bundled example:
  `examples/sample-meeting.json` now ships in the npm package and
  is listed with the working examples in the README. The Pages
  sample page is unchanged.
- The camp-gear sample graduates to a bundled example:
  `examples/sample-camp-gear.json` now ships in the npm package and
  is listed with the working examples in the README. A Pages sample
  page (EN / JA) counts a pack's weight in grams; one item is not
  weighed yet and stays `missing: "unweighed"`, out of the total.
- Japanese label column alignment: in the tree and list views, the
  edge annotations (×qty, (derive), ↩ / ▸ notes in the tree; the
  (in / out) counts in the list) now start in one display column per
  sibling group / group section when a label in the group is wide or
  zero-width (Japanese kana and kanji, combining marks). Narrow-only
  data renders exactly as before, byte for byte.

## 0.14.0 (2026-12-16)

- Missing quantities: an edge whose qty is not decided yet carries
  `missing` with a family-vocabulary reason (`unweighed` /
  `unpriced` / `unknown`), in JSON and in a CSV `missing` column.
  Blank qty still means 1 and qty 0 still means none; qty and
  missing together, a misspelled reason, and missing on a node are
  refused by name. Roll-ups report the known part plus a
  `missing` mark (human `×n + ?`), parts reachable only through
  missing qty keep their row, `stats` counts `missingEdges`, and
  `diff` shows qty → missing as a changed edge. See
  docs/missing.md. Conformance fixture gains missing cases
  (ok-missing-qty applies to keifu-tui/keifu-mcp; copies synced
  to keifu/ohgi/holon, which refuse or record edge missing).

## 0.13.0 (2026-12-16)

- `--select-out <file>`: the round-trip port. Interactive only; on
  quit (`q` / menu Quit) the selected node is written as one line of
  JSON (`{"schema":1,"selected":"<id>","node":{...}}`), mode 600,
  atomically (tmp + rename). Ctrl-C cancels and writes
  `{"schema":1,"selected":null}` so a stale selection is never
  mistaken for a fresh one. Combining it with
  `--query`/`--print`/`--json`/`--diff`, or running without a TTY, is
  a usage error (exit 2). A symlink at the target is refused by name,
  never followed (re-checked right before rename). At startup any
  existing target file is removed: no file means no selection yet,
  so SIGKILL/crash cannot leave a stale selection behind. Exit
  codes: quit 0, cancel 130 (128+SIGINT; SIGTERM 143, SIGHUP 129);
  signal handling is synchronous and re-entry-guarded. Devices such
  as `/dev/null` are refused. The reducer now separates `quit`
  (confirm) from `cancel` (Ctrl-C) as effects.
- Fixed two polynomial-ReDoS spots flagged by CodeQL
  (`js/polynomial-redos`): trailing-whitespace trimming in `wrap` and
  `overlayLines` is now a linear manual scan. A 100k-space run that
  took ~8.5 s through the old regex now renders in ~21 ms.
