import ael
import ael.impl
import ael.ref

ael.Decision("zero_runtime_dependencies") {
    title = "Zero runtime dependencies, hand-rolled ANSI renderer"
    statement = "keifu-tui ships as one TypeScript file with no runtime dependencies; the TUI shell is hand-rolled ANSI instead of a TUI framework."
    rationale = "Zero dependencies is the keifu family signature, and the runtime floor (Node >= 18, anywhere) is decisive: framework options refuse to start on the Node versions most users actually run. Recorded in DECISION-tui-renderer.md (2026-12-09)."
    governs = [ref.component("keifu_tui")]
    rejected_alternatives = {
        ink = "Ink 8 brings 23 direct runtime deps plus a React peer and requires Node >= 22."
        opentui = "OpenTUI core needs Bun 1.3+ or Node 26.4+ with --experimental-ffi and ships per-platform native prebuilds."
    }
}

ael.Invariant("pure_renderers") {
    category = "consistency"
    title = "View renderers are pure functions"
    statement = "renderTree / renderList / renderTimeline / renderGraph / render take KeifuData and return strings; they perform no I/O, so the TUI shell can be replaced without touching them."
    scope = [ref.component("keifu_tui")]
}

ael.Component("node_stdlib") {
    external = True
    title = "Node.js standard library"
    statement = "Built-in node: modules; the only imports keifu-tui is allowed to make."
}

ael.Component("npm_runtime_deps") {
    external = True
    title = "npm runtime packages"
    statement = "Any third-party package imported at runtime. None may exist."
}

ael.Component("keifu_tui") {
    runtime = "node_cli_and_library"
    title = "keifu-tui"
    statement = "Terminal layer for keifu: renders nodes/edges lineage (tree / list / timeline / graph) in a terminal, as a library and a CLI, in one TypeScript file."
    uses = [ael.Use(ref.component("node_stdlib")) { purpose = "Reads the input JSON file (node:fs readFileSync) in the CLI entry path." }]
    forbids = [ael.Forbid(ref.component("npm_runtime_deps")) {
        per = [ref.decision("zero_runtime_dependencies")]
        reason = "Zero runtime dependencies is the keifu family signature and keeps the Node >= 18 floor."
    }]
    preserves = [ref.invariant("pure_renderers")]
}

ael.Operation(ref.component("keifu_tui"), "render") {
    title = "Render a view"
    statement = "Renders KeifuData into one of the four text views (tree / list / timeline / graph) as a plain string."
    effects = { forbids = ["io"] }
    preserves = [ref.invariant("pure_renderers")]
}

ael.Operation(ref.component("keifu_tui"), "main") {
    title = "CLI entrypoint"
    statement = "Parses argv, loads and validates the input JSON, then runs the interactive TUI or prints a static view / query / diff result."
    effects = ["io"]
}

impl.Bind(ref.component("keifu_tui")) {
    owns = [impl.glob("src/**")]
    code = [impl.symbol("render", file="src/keifu-tui.ts"), impl.symbol("main", file="src/keifu-tui.ts")]
}

impl.Bind(ref.component("node_stdlib")) {
    packages = ["node:fs"]
}

impl.Bind(ref.component("npm_runtime_deps")) {
    packages = ["*"]
}

impl.Bind(ref.component("keifu_tui").operation("render")) {
    code = [impl.symbol("render", file="src/keifu-tui.ts")]
}

impl.Bind(ref.component("keifu_tui").operation("main")) {
    code = [impl.symbol("main", file="src/keifu-tui.ts")]
}

impl.Bind(ref.invariant("pure_renderers")) {
    verified_by = [impl.file("tests/keifu-tui.test.mjs")]
}
