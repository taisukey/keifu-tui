---
title: "keifu-tui サンプル：キャンプ道具の重さを系譜で数える（架空データ）"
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
<h1>キャンプ道具の重さを、系譜で数える ― keifu-tui サンプル（架空データ）</h1>
<p>keifu-tui は keifu 一家のターミナルの道具です。席は点検です。</p>
<ul>
<li>背負う重さは、グラムという生活の単位で数えます。「あと 300g 軽くしたい」が、そのまま数字になります。</li>
<li>道具から「グラム」への辺に重さを置くと、<code>--query qty</code> の集計がそのまま総重量になります。</li>
<li>まだ測っていない物は、数を書かずに「未計量（unweighed）」として残せます。合計には入らず、札だけが立ちます。</li>
</ul>
<h2>見本の絵</h2>
<p>週末のテント泊、ザック一式の内訳です。下は端末での表示です。</p>
<img src="./public/docs/sample-camp-gear.png" alt="keifu-tui でキャンプ道具の系譜を表示した画面。グラムへの集計と、未計量のナイフの札が見える">
<h2>内訳と集計</h2>
<ul>
<li>ザック本体 1,150g、テント 1,280g、ペグ 6 本 × 45g ＝ 270g、バーナー 92g、クッカー 230g、ヘッドランプ 58g、補修シート 2 枚 × 15g ＝ 30g。</li>
<li>測れた物の合計は <strong style="color:#c2530a">3,110g</strong> です。</li>
<li>ナイフは実家から譲り受けた物で、まだ測っていません。集計は「×3110 + ?」と返ります。分からない物を、分からないまま置けるのが欠け文法の席です。</li>
</ul>
<h2>開き方</h2>
<pre>curl -O https://raw.githubusercontent.com/taisukey/keifu-tui/main/examples/sample-camp-gear.json
npx @taisukey/keifu-tui sample-camp-gear.json</pre>
<ul>
<li><code>j</code> / <code>k</code> で移動、<code>/</code> で検索、Enter でそのノードを根にします。</li>
<li><code>[</code> / <code>]</code> で詳細・needs・used-by を切り替えます。</li>
</ul>
<h2>質問の例</h2>
<pre>npx @taisukey/keifu-tui sample-camp-gear.json --query qty pack --of gram
npx @taisukey/keifu-tui sample-camp-gear.json --query stats</pre>
<p>データは全部架空です。実在の製品名・型番は入れていません。</p>
<h2>同じ一家の、他の見本</h2>
<ul>
<li><a href="./sample-meeting.html">会議台帳サンプル</a> ― 定例会議の台帳をターミナルで点検する見本です。</li>
<li><a href="https://github.com/taisukey/keifu-tui">keifu-tui（GitHub）</a></li>
</ul>
</div>

<PageScript src="/page-js/sample-camp-gear.js" />
