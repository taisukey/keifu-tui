---
title: "keifu-tui サンプル：会議台帳をターミナルで点検（架空データ）"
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
.pg-sample-meeting #modeBtn {font:inherit;font-size:13px;padding:8px 15px;border:1px solid #e2e2e6;border-radius:8px;background:#fff;color:#2a2a2c;cursor:pointer}
html[data-mode="dark"] {--color-fg:#e8e8ea;--color-fg3:#9a9aa0;color-scheme:dark}
html[data-mode="dark"] body {background:#151516;color:#e8e8ea}
html[data-mode="dark"] .pg-sample-meeting p, html[data-mode="dark"] .pg-sample-meeting li {color:#d8d8dc}
html[data-mode="dark"] .pg-sample-meeting a {color:#e8e8ea}
html[data-mode="dark"] .pg-sample-meeting #modeBtn {background:#1d1d1f;color:#e8e8ea;border-color:#333336}
html[data-mode="system"] {color-scheme:light dark}
@media (prefers-color-scheme:dark) {
html[data-mode="system"] {--color-fg:#e8e8ea;--color-fg3:#9a9aa0}
html[data-mode="system"] body {background:#151516;color:#e8e8ea}
html[data-mode="system"] .pg-sample-meeting p, html[data-mode="system"] .pg-sample-meeting li {color:#d8d8dc}
html[data-mode="system"] .pg-sample-meeting a {color:#e8e8ea}
html[data-mode="system"] .pg-sample-meeting #modeBtn {background:#1d1d1f;color:#e8e8ea;border-color:#333336}
}
html[data-mode="dark"] .pg-sample-meeting img {border-color:#333336}
html[data-mode="dark"] .pg-sample-meeting pre {border:1px solid #333336}
@media (prefers-color-scheme:dark) {
html[data-mode="system"] .pg-sample-meeting img {border-color:#333336}
html[data-mode="system"] .pg-sample-meeting pre {border:1px solid #333336}
}
.pg-sample-meeting #modeBtn {display:inline-block;font:inherit;font-size:13px;line-height:22px;padding:6px 14px;border:1px solid currentColor;border-radius:0;background:none;color:inherit;cursor:pointer}
.pg-sample-meeting #modeBtn:hover {background:#ffff00;color:#000;border-color:#ffff00}
html[data-mode="dark"] .pg-sample-meeting #modeBtn {border-color:#e8e8ea;color:#e8e8ea;background:none}
@media (prefers-color-scheme:dark) {
html[data-mode="system"] .pg-sample-meeting #modeBtn {border-color:#e8e8ea;color:#e8e8ea;background:none}
}
html[data-mode="dark"] .pg-sample-meeting {background:#151516;color:#e8e8ea}
@media (prefers-color-scheme:dark) {
html[data-mode="system"] .pg-sample-meeting {background:#151516;color:#e8e8ea}
}
</style>

<div class="pg pg-sample-meeting">
<div class="sg-head">
<p><button type="button" id="modeBtn">mode: system</button></p></div>
<PairLink />
<h1>会議台帳をターミナルで点検 ― keifu-tui サンプル（架空データ）</h1>
<p>keifu-tui は keifu 一家のターミナルの道具です。席は点検です。</p>
<ul>
<li>SSH 越しに開いて、系譜をその場で確かめます。</li>
<li>選んだノードは <code>--select-out</code> でファイルへ返せます。他の道具へ渡す往復口です。</li>
<li>画面を運転させるのではなく、<code>--query</code> で系譜に質問できます。</li>
</ul>
<h2>見本の絵</h2>
<p>架空の定例会議3件です。決定は会議をまたいで再登場します（多親）。下は会議台帳の表示と、API 利用ログの刻み（成功・失敗・無応答の間・待ち時間の棒）です。</p>
<img src="./public/docs/sample-meeting.png" alt="keifu-tui で会議台帳を表示した画面と、API 利用ログの刻みのテキスト表示">
<h2>開き方</h2>
<pre>curl -O https://raw.githubusercontent.com/taisukey/keifu-tui/main/examples/sample-meeting.json
npx @taisukey/keifu-tui sample-meeting.json</pre>
<ul>
<li><code>j</code> / <code>k</code> で移動、<code>/</code> で検索、Enter でそのノードを根にします。</li>
<li><code>[</code> / <code>]</code> で詳細・needs・used-by を切り替えます。</li>
<li>選んで <code>q</code> で終えると、<code>--select-out selected.json</code> を付けた場合に選択がファイルへ返ります。</li>
</ul>
<h2>質問の例</h2>
<pre>npx @taisukey/keifu-tui sample-meeting.json --query path m1 d-price2
npx @taisukey/keifu-tui sample-meeting.json --query where-used d-price</pre>
<p>データは全部架空です。会議も人物も実在しません。</p>
<h2>同じデータを、他の道具で</h2>
<ul>
<li><a href="https://taisukey.github.io/holon/sample-meeting.html" target="_blank" rel="noreferrer">holon サンプル：会議を潜る</a> ― 潜って調べる席です。</li>
<li><a href="https://taisukey.github.io/ohgi/sample-meeting.html" target="_blank" rel="noreferrer">ohgi</a> ― 全体をひと目で見渡す席です。</li>
<li><a href="https://taisukey.github.io/chatmap/sample-quote-drawer.html" target="_blank" rel="noreferrer">chatmap サンプル：引用ドロワー</a> ― 来歴を辿る席です。</li>
<li><a href="https://github.com/taisukey/keifu-tui">keifu-tui（GitHub）</a></li>
</ul>
</div>

<PageScript src="/page-js/sample-meeting.js" />
