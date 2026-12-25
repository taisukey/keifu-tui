# Study notes: building a TUI with Ink (React + hooks + Yoga Flexbox)

Study material written after keifu-tui shipped with hand-rolled ANSI (2026-12-09).
Read it as: "if this were written in Ink, how would the current 391 lines change shape?"

## 0. The biggest switch in thinking

The hand-rolled version is **imperative**: every frame is assembled into a string and printed.
Ink (React) is **declarative**:

> The screen = a function of state. When the state changes, React redraws the screen.

You never write "redraw" code. You only write the declaration:
"when the state looks like this, the screen looks like that."

## 1. Three hooks are enough to start

| hook | Role | Counterpart in the hand-rolled version |
| --- | --- | --- |
| `useState` | State that lives on the screen (the selected id, the current view) | the `state.sel` / `state.view` variables |
| `useInput` | The receiving end for key input | raw-mode stdin + hand-parsed escape sequences |
| `useEffect` | "Work outside drawing" (reading files, cleanup) | the procedural part of main() |
| (bonus) `useStdout` | Getting the terminal size | `process.stdout.columns` + the resize event |

The heart of `useState`: write `const [sel, setSel] = useState("proj")` and
`sel` is the current value, `setSel` the function that "changes the value and asks for a redraw".
No direct assignment. The moment you call `setSel(next)`, React rebuilds the screen.

## 2. Yoga Flexbox is "CSS flex on terminal cells"

Yoga is Meta's layout engine (also used in React Native).
Ink's `<Box>` is its receiving end, and the unit is the **cell**, not the pixel.

```tsx
<Box flexDirection="row">        {/* side by side */}
  <Box width="58%" borderStyle="single">…left pane…</Box>
  <Box flexGrow={1} borderStyle="single">…right pane…</Box>
</Box>
```

Where the hand-rolled version tapped a calculator — `leftW = Math.floor((w - 3) * 0.58)` —
the declaration `width="58%"` and `flexGrow` takes over. The width arithmetic and the
padding hell of `fit()` disappearing is Ink's biggest gift.

## 3. The keifu-tui screen written in Ink (skeleton only)

```tsx
import React, { useState } from "react";
import { render, Box, Text, useInput, useApp } from "ink";

function App({ data }: { data: KeifuData }) {
  const [view, setView] = useState<View>("tree");
  const [sel, setSel] = useState(data.nodes[0].id);
  const { exit } = useApp();
  const order = viewOrder(data, view);            // ← the pure functions are reused as-is

  useInput((input, key) => {                      // ← key parsing is the library's job
    if (input === "q") exit();
    if (key.downArrow || input === "j")
      setSel(order[Math.min(order.length - 1, order.indexOf(sel) + 1)]);
    if (key.tab) setView(nextView(view));
  });

  const node = data.nodes.find((n) => n.id === sel)!;
  return (
    <Box flexDirection="column">
      <Text> keifu-tui  {VIEWS.map((v) => v === view ? `[${v}]` : ` ${v} `).join(" ")}</Text>
      <Box flexDirection="row">
        <Box width="58%" borderStyle="single" flexDirection="column">
          {viewLines(data, view).map((l) => (
            <Text key={l.text} inverse={l.nodeId === sel}>{l.text}</Text>
          ))}
        </Box>
        <Box flexGrow={1} borderStyle="single">
          <Text>{detail(data, node)}</Text>
        </Box>
      </Box>
      <Text dimColor> ↑↓/jk move · Tab view · q quit</Text>
    </Box>
  );
}

render(<App data={loadData(file)} />);
```

What to read there:

- The grammar-side pure functions — `viewLines` / `viewOrder` / `detail` — **do not change by one line**.
  Only the shell (drawing and input) changes — the DECISION memo's "the shell is about 150 lines", in the flesh.
- The selected row's highlight is a single `inverse` attribute. The hand-rolled ANSI background codes disappear.
- Scrolling (the arithmetic that keeps the selection in view) is yours to think about in both versions.
  Yoga does not look after that part either — written down honestly.

## 4. Rechecking the price (while still studying)

- JSX (the `<Box>…` notation) is a TS extension syntax. One more build step arrives (tsx / esbuild and friends).
- React itself + ink + 38 dependencies come along (see the DECISION memo).
- Until the React redraw model feels natural, "why did / didn't it redraw" debugging is a new kind of puzzlement.

## 5. The practice ladder (when the day comes, 30 minutes × 3 steps)

1. **Counter**: a 10-line app with only `useState` + `useInput` (j/k to increment / decrement).
   Take the "state → redraw" cycle into the body.
2. **A quiet box**: build the keifu-tui frame (contents are fixed strings) with only `<Box>` row/column, %, flexGrow and borders. Just Yoga's feel.
3. **Port one view**: make only the tree view run on real data.
   Confirm with your own hands that the pure functions are reused unharmed.

The place is a throwaway experiment folder, not the keifu-tui body.
Never mix it into the main line (zero dependencies).
