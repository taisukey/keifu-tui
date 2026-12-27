---
next: false
---

# TUI experimental — concept memo (2026-12-09, proposed by taisukey, idea stage)

A separate experimental ground, grown in a **private repo**, apart from keifu-tui (public, zero dependencies, hand-rolled ANSI).
The aim is "more customizable than Ink", and **bundling keifu / holon / ohgi into one terminal screen**.

## Shape

- The grammar stays the family's one (`nodes` / `edges` / `day` / `group`). What is new is only the shell and the drawing ports
- Three drawing ports, switched as views:
  - **keifu**: tree / list / timeline / graph (the current keifu-tui pure functions can be reused as-is)
  - **ohgi**: drawing the sunburst / icicle in character cells (the heart of the experiment; below)
  - **holon**: focus movement (making one part the whole) — re-root at the selected node, dive in / come back
- Axes of customization (where it should go beyond Ink):
  - Key bindings and pane layout replaceable from a settings file
  - Themes (colour sets) replaceable — the family's ink / paper + sign colours are the default
  - Views addable in a plugin-like way (a socket for drawing ports)

## The biggest experiment: can ohgi be drawn in characters?

- A sunburst is rings — on a terminal, approximating with half blocks (▀▄) or braille dots is the standard move
- An icicle is stacked rectangles, so block characters (█▓▒░) look likely to draw it plainly
- The safe order is icicle → sunburst approximation

## Relation to the main line

- experimental is a private place to break things freely. Experiments that add dependencies (including trying Ink) are allowed here
- Only what an experiment proves "this works" gets baked back into the keifu-tui main line, in zero-dependency form
- No conflict with the main line DECISION memo's switch triggers (Japanese column alignment / mouse, search, editing / animation): when a trigger is pulled, try it in experimental first

## The first three experiments (candidates to develop)

1. Draw the icicle in block characters, with selection and a detail pane in the current TUI's manner
2. Add holon's focus movement (Enter to dive / BS to return) to the tree view
3. Theme switching across three sets (ink / paper, Catppuccin Mocha, green terminal)

## Undecided

- The repo name (tui-experimental / keifu-tui-lab and such)
- The language is TypeScript, matching the main line (premise)
- Whether to use Ink, or keep the shell hand-rolled and grow it — decided by experiment 1's feel
