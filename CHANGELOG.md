# Changelog

## 0.13.0 (unreleased candidate)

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
