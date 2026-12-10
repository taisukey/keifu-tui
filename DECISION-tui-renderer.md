# Decision: hand-rolled ANSI renderer for 0.1.0 (2026-12-09)

Question: build the TUI shell by hand (ANSI, zero runtime dependencies),
or adopt Ink (React) or OpenTUI (Zig core, Bun / Node 26.4+ FFI)?

## Measured facts

| | Hand-rolled (current) | Ink 8 | OpenTUI core 0.6.8 |
| --- | --- | --- | --- |
| Our tarball / their unpacked | 11 KB total; JS gzip 4.9 KB | 605 KiB (ink alone); ~6 MB installed with React | 17.7 MB + ~4.4 MB platform native package; tens of MB installed |
| Runtime deps | 0 | 23 direct, ~38 resolved, + React peer | native prebuilds per OS/CPU/libc |
| Runtime floor | Node >= 18, anywhere | Node >= 22 | Bun 1.3+ or Node 26.4+ with --experimental-ffi |
| Layout | hand arithmetic | Yoga Flexbox, React components | Yoga Flexbox, rich renderables, mouse, cell diffing in Zig |
| Frame updates | full repaint per key | ~30 fps throttle, string diff | native diff, sub-ms |
| Maturity | our 391 lines | mature, widely used in CLIs | 0.x, very fast release churn |

Sources: npm registry figures as reported in public OpenTUI/Ink research
notes (Oct–Nov 2026 crawls); our own `npm pack` / gzip measurements.

## Why hand-rolled wins for keifu-tui 0.1

- keifu-tui's needs are navigation + panes over mostly static data.
  OpenTUI's strengths (token streaming, animation, input widgets) are
  OpenCode's needs, not a lineage viewer's.
- The runtime floor is decisive: OpenTUI would refuse to start on the
  Node versions most users (and our own M1, Node 24) actually run.
- Zero dependencies is the keifu family signature, and the view
  renderers are pure functions — the TUI shell is only about 150 of
  391 lines, so switching shells later is bounded work.

## Known debt of the hand-rolled shell (honest list)

- Width counting started by code point; a small wcwidth (CJK /
  fullwidth / emoji = 2) was added the same day with an alignment
  test on Japanese labels. Exotic cases (flags, ZWJ sequences,
  ambiguous-width terminals) can still misalign — frameworks
  handle those more completely.
- No mouse, no text input (search) yet, no cell diffing (full repaint).
- Key parsing is raw escape sequences; terminal quirks land on us.

## Revisit triggers

1. Japanese-label alignment problems in real data.
2. Mouse, search input, or in-TUI editing becomes a requirement.
3. Animation or streaming output becomes a requirement.
4. OpenTUI reaches 1.0 and Node LTS ships FFI without a flag.

## 追記（2026-12-10）：実験場からの卒業

引き金③（アニメーションが欲しくなった）が実際に引かれた（Pi のロゴアニメへの taisukey の反応）。順番どおり、まず private の実験場 tui-experimental で実験4（起動スプラッシュ＋左上ミニマーク）・実験5（ミニマークの Finder 風メニュー、マウス、import、help）として試作し、実機（M1／herdr／iPhone Rex）で確かめてから、本線 0.2.0 へ依存ゼロのまま移植した。卒業の判断は taisukey（2026-12-10）。

- 対価：gzip 5.4 KB → 8.3 KB（+2.9 KB）。単一ファイル・依存ゼロは不変
- 実験場に残した物：icicle ビュー（実験1）とテーマ差し替え（実験3、未着手）
