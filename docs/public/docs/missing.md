# Missing quantities

A part whose quantity is not decided yet should not vanish like a
zero, and should not pretend to be one. It says why.

The grammar as a whole — the shape, quantities, days, and what
validation refuses — is specified in one place:
[keifu grammar 1](https://taisukey.github.io/keifu/grammar.html).
This page is the missing-quantity part of it.

## The words

The family vocabulary is three words, the same as ohgi
(`docs/missing.md` there):

| Word | Meaning |
|---|---|
| `unweighed` | not weighed yet |
| `unpriced` | not estimated yet |
| `unknown` | not known, reason included |

In ohgi the missing thing is a leaf's value. Here the composition
is by quantity, so the missing thing is an **edge's `qty`**:

```json
{ "from": "eng", "to": "carb", "missing": "unpriced" }
```

CSV carries the same column next to `qty`:

```csv
id,label,parent,qty,missing
eng,Engine,,
carb,Carburetor,eng,,unpriced
```

## The rules

- **Blank is not missing.** No `qty` and no `missing` means qty 1.
  `qty: 0` means "known to be none". `missing` means "not known
  yet". Three different statements.
- **Qty and missing together are refused by name.** When the qty
  becomes known, delete `missing`; when it becomes unknown, delete
  the qty.
- **Spelling is refused by name.** Only the three words. A new
  reason goes in as `unknown` first, and widening the vocabulary
  is a family decision.
- **Missing lives on the edge, not the node.** Putting it on a
  node is refused by name, with a pointer to the edge.

## What the answers say

- Tree, graph, list and detail show `×? (unpriced)` in place.
- `qty` roll-up: `qty` is the known part only. A row reached
  through a missing-qty edge carries `missing: true` (human
  output `×n + ?`), and a part reachable only that way still gets
  a row with known qty 0. The JSON answer carries `missingEdges`,
  the count below the root; `--of` carries `missing: true/false`.
  `--format csv` gains a `missing` column (1/0).
- `stats` counts `missingEdges`. `where-used` names the reason.
- `diff` treats qty → missing (and back) as a changed edge,
  shown `×2→×?`.

Totals are never silently completed: wherever a number is partial,
the answer says so next to the number.
