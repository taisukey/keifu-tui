---
title: "keifu-tui sample: checking a meeting ledger in the terminal (fictional data)"
---

<style>
.pg-sample-meeting {font-family:system-ui,sans-serif;background:#f7f7f8;color:#151516;margin:24px auto;max-width:760px;padding:0 16px;line-height:1.7}
.pg-sample-meeting h1 {font-size:20px}
.pg-sample-meeting h2 {font-size:16px;margin-top:28px}
.pg-sample-meeting p, .pg-sample-meeting li {color:#333}
.pg-sample-meeting img {max-width:100%;border:1px solid #ddd;border-radius:8px}
.pg-sample-meeting pre {background:#151516;color:#f7f7f8;border-radius:8px;padding:12px;overflow:auto;line-height:1.5}
.pg-sample-meeting code {font-family:ui-monospace,monospace}
:root {--color-fg:#151516;--color-fg3:#8a8a90}
.pg-sample-meeting .sg-head {margin:0 0 26px}
.pg-sample-meeting a {color:#151516}
html.dark {--color-fg:#e8e8ea;--color-fg3:#9a9aa0;color-scheme:dark}
html.dark body {background:#151516;color:#e8e8ea}
html.dark .pg-sample-meeting p, html.dark .pg-sample-meeting li {color:#d8d8dc}
html.dark .pg-sample-meeting a {color:#e8e8ea}
html.dark {--color-fg:#e8e8ea;--color-fg3:#9a9aa0}
html.dark .pg-sample-meeting img {border-color:#333336}
html.dark .pg-sample-meeting pre {border:1px solid #333336}
html.dark .pg-sample-meeting {background:#151516;color:#e8e8ea}
</style>

<div class="pg pg-sample-meeting">
<div class="sg-head">
</div>
<PairLink />
<h1>Checking a meeting ledger in the terminal — keifu-tui sample (fictional data)</h1>
<p>keifu-tui is the terminal tool in the keifu family. Its seat is checking.</p>
<ul>
<li>Open it over SSH and check a lineage on the spot.</li>
<li>The node you pick can be handed back to a file with <code>--select-out</code>, for the next tool.</li>
<li>Instead of driving the screen, ask the lineage questions with <code>--query</code>.</li>
</ul>
<h2>The sample picture</h2>
<p>Three fictional regular meetings. Decisions reappear across meetings (multiple parents). Below: the ledger view, and API log ticks (success, failure, silent gaps, wait-time bars).</p>
<img src="./public/docs/sample-meeting.en.png" alt="keifu-tui showing a meeting ledger, and a text view of API log ticks">
<h2>Open it</h2>
<pre>curl -O https://raw.githubusercontent.com/taisukey/keifu-tui/main/examples/sample-meeting.en.json
npx @taisukey/keifu-tui sample-meeting.en.json</pre>
<ul>
<li>Move with <code>j</code> / <code>k</code>, search with <code>/</code>, re-root with Enter.</li>
<li>Switch detail / needs / used-by with <code>[</code> / <code>]</code>.</li>
<li>Pick a node and quit with <code>q</code>; with <code>--select-out selected.json</code> the pick returns to that file.</li>
</ul>
<h2>Ask questions</h2>
<pre>npx @taisukey/keifu-tui sample-meeting.en.json --query path m1 d-price2
npx @taisukey/keifu-tui sample-meeting.en.json --query where-used d-price</pre>
<p>All data is fictional. No real meetings, no real people.</p>
<h2>The same data in the other tools</h2>
<ul>
<li><a href="https://taisukey.github.io/holon/sample-meeting.en.html" target="_blank" rel="noreferrer">holon sample: drill into a meeting</a> — the drill-in seat.</li>
<li><a href="https://taisukey.github.io/ohgi/sample-meeting.en.html" target="_blank" rel="noreferrer">ohgi</a> — the whole-at-a-glance seat.</li>
<li><a href="https://taisukey.github.io/chatmap/sample-quote-drawer.en.html" target="_blank" rel="noreferrer">chatmap sample: quote drawer</a> — the provenance seat.</li>
<li><a href="https://github.com/taisukey/keifu-tui">keifu-tui (GitHub)</a></li>
</ul>
</div>

<PageScript src="/page-js/sample-meeting-en.js" />
