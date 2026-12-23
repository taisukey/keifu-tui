---
title: "keifu-tui sample: counting camp-gear weight as a lineage (fictional data)"
---

<style>
.pg-sample-camp-gear {font-family:system-ui,sans-serif;background:#f7f7f8;color:#151516;margin:24px auto;max-width:760px;padding:0 16px;line-height:1.7}
.pg-sample-camp-gear h1 {font-size:20px}
.pg-sample-camp-gear h2 {font-size:16px;margin-top:28px}
.pg-sample-camp-gear p, .pg-sample-camp-gear li {color:#333}
.pg-sample-camp-gear img {max-width:100%;border:1px solid #ddd;border-radius:8px}
.pg-sample-camp-gear pre {background:#151516;color:#f7f7f8;border-radius:8px;padding:12px;overflow:auto;line-height:1.5}
.pg-sample-camp-gear code {font-family:ui-monospace,monospace}
:root {--color-fg:#151516;--color-fg3:#8a8a90}
.pg-sample-camp-gear .sg-head {margin:0 0 26px}
.pg-sample-camp-gear a {color:#151516}
.pg-sample-camp-gear #modeBtn {font:inherit;font-size:13px;padding:8px 15px;border:1px solid #e2e2e6;border-radius:8px;background:#fff;color:#2a2a2c;cursor:pointer}
html[data-mode="dark"] {--color-fg:#e8e8ea;--color-fg3:#9a9aa0;color-scheme:dark}
html[data-mode="dark"] body {background:#151516;color:#e8e8ea}
html[data-mode="dark"] .pg-sample-camp-gear p, html[data-mode="dark"] .pg-sample-camp-gear li {color:#d8d8dc}
html[data-mode="dark"] .pg-sample-camp-gear a {color:#e8e8ea}
html[data-mode="dark"] .pg-sample-camp-gear #modeBtn {background:#1d1d1f;color:#e8e8ea;border-color:#333336}
html[data-mode="system"] {color-scheme:light dark}
@media (prefers-color-scheme:dark) {
html[data-mode="system"] {--color-fg:#e8e8ea;--color-fg3:#9a9aa0}
html[data-mode="system"] body {background:#151516;color:#e8e8ea}
html[data-mode="system"] .pg-sample-camp-gear p, html[data-mode="system"] .pg-sample-camp-gear li {color:#d8d8dc}
html[data-mode="system"] .pg-sample-camp-gear a {color:#e8e8ea}
html[data-mode="system"] .pg-sample-camp-gear #modeBtn {background:#1d1d1f;color:#e8e8ea;border-color:#333336}
}
html[data-mode="dark"] .pg-sample-camp-gear img {border-color:#333336}
html[data-mode="dark"] .pg-sample-camp-gear pre {border:1px solid #333336}
@media (prefers-color-scheme:dark) {
html[data-mode="system"] .pg-sample-camp-gear img {border-color:#333336}
html[data-mode="system"] .pg-sample-camp-gear pre {border:1px solid #333336}
}
.pg-sample-camp-gear #modeBtn {display:inline-block;font:inherit;font-size:13px;line-height:22px;padding:6px 14px;border:1px solid currentColor;border-radius:0;background:none;color:inherit;cursor:pointer}
.pg-sample-camp-gear #modeBtn:hover {background:#ffff00;color:#000;border-color:#ffff00}
html[data-mode="dark"] .pg-sample-camp-gear #modeBtn {border-color:#e8e8ea;color:#e8e8ea;background:none}
@media (prefers-color-scheme:dark) {
html[data-mode="system"] .pg-sample-camp-gear #modeBtn {border-color:#e8e8ea;color:#e8e8ea;background:none}
}
html[data-mode="dark"] .pg-sample-camp-gear {background:#151516;color:#e8e8ea}
@media (prefers-color-scheme:dark) {
html[data-mode="system"] .pg-sample-camp-gear {background:#151516;color:#e8e8ea}
}
</style>

<div class="pg pg-sample-camp-gear">
<div class="sg-head">
<p><button type="button" id="modeBtn">mode: system</button></p></div>

<PairLink />
<h1>Counting camp-gear weight as a lineage — a keifu-tui sample (fictional data)</h1>
<p>keifu-tui is the keifu family's terminal tool. Its seat is checking.</p>
<ul>
<li>The weight on your back is counted in grams, an everyday unit. "I want to shave off another 300 g" becomes a number as it is.</li>
<li>Put each item's weight on its edge to a "gram" node, and the <code>--query qty</code> roll-up is the total weight.</li>
<li>An item that has not been weighed yet can stay uncounted, marked <code>missing: "unweighed"</code>. It stays out of the total, and only its marker stands.</li>
</ul>
<h2>The picture</h2>
<p>One pack for a weekend tent trip, broken down. Below is the terminal view.</p>
<img src="./public/docs/sample-camp-gear.en.png" alt="keifu-tui showing the camp-gear lineage, the gram roll-up, and the unweighed marker on the knife">
<h2>The breakdown</h2>
<ul>
<li>Pack body 1,150 g, tent 1,280 g, pegs 6 x 45 g = 270 g, stove 92 g, pot 230 g, headlamp 58 g, repair sheets 2 x 15 g = 30 g.</li>
<li>The weighed items add up to <strong style="color:#c2530a">3,110 g</strong>.</li>
<li>The knife came from family and has not been weighed yet, so the roll-up answers "x3110 + ?". Leaving an unknown as unknown is the missing grammar's seat.</li>
</ul>
<h2>Open it</h2>
<pre>curl -O https://raw.githubusercontent.com/taisukey/keifu-tui/main/examples/sample-camp-gear.en.json
npx @taisukey/keifu-tui sample-camp-gear.en.json</pre>
<ul>
<li><code>j</code> / <code>k</code> to move, <code>/</code> to search, Enter to re-root at a node.</li>
<li><code>[</code> / <code>]</code> switches detail / needs / used-by.</li>
</ul>
<h2>Ask it</h2>
<pre>npx @taisukey/keifu-tui sample-camp-gear.en.json --query qty pack --of gram
npx @taisukey/keifu-tui sample-camp-gear.en.json --query stats</pre>
<p>All data is fictional. No real product names or model numbers are used.</p>
<h2>Another sample from the same family</h2>
<ul>
<li><a href="./sample-meeting.en.html">Meeting-ledger sample</a> — checking a ledger of regular meetings in the terminal.</li>
<li><a href="https://github.com/taisukey/keifu-tui">keifu-tui (GitHub)</a></li>
</ul>
</div>

<PageScript src="/page-js/sample-camp-gear-en.js" />
