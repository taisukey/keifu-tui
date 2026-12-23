# Architecture spec (.ael)

`.ael/` holds a machine-checked spec of this repo ([AEL](https://github.com/0xff-ai/ael) — Agentic Engineering Language): component ownership, the zero-dependency decision with its rejected alternatives, and locked entry-point signatures, bound to the source. Check it with:

```sh
npx -y @0xff-ai/ael check --strict --depth
```

Honest limit: the zero-dependency boundary is enforced as named prohibitions plus the recorded decision, not as a blanket gate — an undeclared new import is not caught by AEL 0.1.0.
