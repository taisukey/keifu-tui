---
prev: false
---

<style>
.logo-dark-only{display:none}
@media (prefers-color-scheme: dark){.logo-dark-only{display:inline}.logo-light-only{display:none}}
</style>


<p align="center">
  <img class="logo-dark-only" src="./public/docs/logo-dark.svg" alt="keifu-tui ロゴ" width="88"><img class="logo-light-only" src="./public/docs/logo-light.svg" alt="keifu-tui ロゴ" width="88">
</p>

# keifu-tui

<p align="center">
  <a href="https://www.npmjs.com/package/@taisukey/keifu-tui"><img src="https://img.shields.io/npm/v/@taisukey/keifu-tui" alt="npm version" style="display:inline-block;height:20px;width:auto;vertical-align:middle"></a>
  <a href="https://github.com/taisukey/keifu-tui/blob/main/LICENSE"><img src="https://img.shields.io/github/license/taisukey/keifu-tui" alt="License: MIT" style="display:inline-block;height:20px;width:auto;vertical-align:middle"></a> <a href="https://deepwiki.com/taisukey/keifu-tui"><img src="https://devin.ai/assets/askdeepwiki.png" alt="Ask DeepWiki" height="20" style="display:inline-block;height:20px;width:auto;vertical-align:middle"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/@taisukey/keifu-tui"><img src="./public/docs/try-button.svg" alt="npx で keifu-tui をターミナルで試す"></a>
</p>

<p align="center">
  <a href="./">English</a> · <b>日本語</b>
</p>

**[keifu](https://github.com/taisukey/keifu) のターミナルの層です。**

keifu は文法を1つ（`nodes` / `edges` / `day` / `group`）にし、役割ごとにレンダラーを分けた一家です。

- 2D は読むため
- 3D は眺めるため
- 静的出力は印刷のため
- **ターミナルは確認のため** — SSH の向こうやエージェントの作業中に、ブラウザなしで系譜や BOM を見られます

TypeScript 製です。実行時の依存はゼロです。ファイルは2つです。

- クエリのコア — `@taisukey/keifu-tui/core`、gzip 16.8 KB
- ターミナルの殻 — コアと合わせて gzip 34.1 KB

<img src="./public/docs/screenshot.png" alt="keifu-tui：ビューのタブ、ツリーのペイン、詳細のペインを持つ全画面 TUI">

**サンプルデータで試す**（インストール不要）：

```sh
curl -O https://raw.githubusercontent.com/taisukey/keifu-tui/main/examples/sample-parts.json
npx @taisukey/keifu-tui sample-parts.json
```

同じ文法をブラウザで見るなら [keifu のライブデモ](https://taisukey.github.io/keifu/demo.html) へ。

## インストール

```sh
npm install -g @taisukey/keifu-tui
# インストールせず1回だけ使う場合
npx @taisukey/keifu-tui data.json
```

Node.js 18 以降が必要です。

## 使い方

```sh
keifu-tui data.json                       # TUI が開きます。最初はツリー表示
keifu-tui data.json --view timeline       # 別のビューから始める
keifu-tui data.json --print               # パイプやエージェント向けの素の出力
keifu-tui data.json --print --view graph
keifu-tui data.json --query ancestors clip          # 系譜へ一発質問
keifu-tui data.json --query path proj clip --json   # 同じ質問、機械可読で
keifu-tui --diff a.json b.json            # 2つのファイルの差分
cat data.json | keifu-tui - --print       # - は標準入力
keifu-tui data.json --select-out sel.json # 選んだノードをファイルで返す
```

### 画面なしで使う：スクリプト・CI・パイプ

読み取り専用の顔は、端末が無くても全部動きます——CI ジョブの中でも、SSH 越しでも、パイプの中でも。

- TTY は不要で、標準出力がパイプなら TUI は始まりません。
- パイプ出力に色コードは混ざりません（`NO_COLOR` の有無によらず）。繰り返し実行しても、出力のバイト列は毎回同じです。
- 終了コードが契約です：`0` 正常／`1` データ・質問のエラー／`2` 使い方のエラー。`--diff --exit-code` で「系譜が変わった」を終了コード `1` にでき、ジョブの門番に使えます。
- `-` は標準入力からデータを読みます。`--print` でも `--query` でも使えます。

```sh
keifu-tui data.json --query stats --json    # 機械可読の要約
keifu-tui data.json --print --view list     # 1ビューを素のテキストで
keifu-tui --diff a.json b.json --exit-code  # 系譜が変わっていたら終了コード 1
cat data.json | keifu-tui - --query roots   # 質問でも標準入力が使えます
```

### 質問する：`--query`

エージェント向けの道具面です。読み取り専用の質問で、動詞は人が聞く形の10個です。

- `ancestors <id>`（何に依存するか）／`descendants <id>`（何がぶら下がるか）／`path <id> <id>`（どう繋がるか）
- `node <id>`（素性）／`search <語>`（探す）
- `roots`／`leaves`／`stats`
- `where-used <id>` — どこで使われているか
- `qty <id>` — 1個に何個要るか（`--of <部品>` で1部品だけも聞けます）

答えには根拠（深さと辿った辺）が付きます。
`--json` は `--print` の出力にも効きます。
状態は JSON ファイルそのものなので、エージェントは画面を運転せず、系譜に質問します。

### 比べる、安全に使う：`--diff`

- 追加・削除・変更されたノードと辺を出します。`--json` で機械可読になります。
- 壊れたデータ（重複 id、宙に浮いた辺、循環）は名指しで報告します。何も描きません。
- データの自動修復はしません。
- `NO_COLOR` で色を切ります。`TERM=dumb` では素のテキスト出力に退避します。
- `--theme hc`（または `KEIFU_THEME=hc`）は唯一の高コントラストテーマです。黒地に白文字、強調は黄色だけです。`NO_COLOR` が優先します。
- 終了コードは `0` 正常／`1` データ・質問のエラー／`2` 使い方のエラーです。
  `--diff` は比較が実行できれば、差分の有無によらず `0` です。`--exit-code` で、差分ありの時は `1` になります。
- シェル補完は `--completions bash|zsh|fish` です。

### 選択を返す：`--select-out <file>`

TUI を組み込む側（herdr のペインやエージェント）への往復の口です。対話モード専用です。

- 終了時（`q` またはメニューの Quit）に、選択ノードを JSON 1行・権限600・原子的に `<file>` へ書きます。
  形は `{"schema":1,"selected":"<id>","node":{"id":...,"label":...,"group":...,"day":...}}` です。任意フィールドは有る時だけ入ります。
- 起動時に既存の `<file>` は削除します。ファイルが無い事が「まだ選択なし」の合図です。SIGKILL やクラッシュの後でも、古い選択は生き残りません。
- Ctrl-C はキャンセルとして `{"schema":1,"selected":null}` を書きます。前回の古い選択を新しい物と誤読させません。
- 終了コードは確定 `0`、キャンセル `130`（128+SIGINT。SIGTERM `143`、SIGHUP `129`）です。
- `/dev/null` のようなデバイスは拒否します。契約には実ファイルが要るためです。
- 並行ペインで1つの `<file>` を共有しないで下さい。インスタンスごとに別のパスを渡して下さい。
- `--query`／`--print`／`--json`／`--diff` との組み合わせや、TTY 無しでの実行は使用法エラー（終了コード `2`）です。
- `<file>` がシンボリックリンクの場合は名前付きで拒否し、辿りません。

### データ

データファイルは keifu の文法そのものです。`@taisukey/keifu` がブラウザで描く JSON と同じ物が使えます。

```json
{
  "grammar": 1,
  "nodes": [{ "id": "eng", "label": "Engine assembly", "group": "design", "day": 0 }],
  "edges": [{ "from": "proj", "to": "eng", "qty": 1 }],
  "events": [{ "day": 0, "text": "Design" }],
  "dates": ["2026-01-01"]
}
```

- 動くサンプルは `examples/sample-parts.json`、会議台帳のサンプルは `examples/sample-meeting.json`、キャンプ道具のサンプルは `examples/sample-camp-gear.json`（いずれも架空データ）に入っています。
- 会議台帳の見本ページ（架空データ）：https://taisukey.github.io/keifu-tui/sample-meeting.html
- キャンプ道具の見本ページ（架空データ）：https://taisukey.github.io/keifu-tui/sample-camp-gear.html
- `"grammar": 1` はデータ自体の版です。無いファイルは grammar 1 として読みます。
- CSV も開けます。`id,label,parent,qty` の列を持つ `.csv`（`examples/sample-parts.csv` 参照）は全モードで使えます。
- 個数がまだ決まっていない辺は、理由（`unweighed` / `unpriced` / `unknown`）付きの `missing` で書けます。合計は既知分だけである事を明示します。詳しくは [docs/missing.md](docs/missing.md) を参照してください。

## ビュー

| ビュー | 見える物 |
| --- | --- |
| `tree` | 根からエッジをたどる階層。数量は `×N`、派生には印が付きます |
| `list` | `group` ごとのノード一覧。入出エッジ数と役割つき |
| `timeline` | `day` 順のノードとイベント。`dates` があれば日付ラベルつき |
| `graph` | テキストの隣接表。全ノードの親（`←`）と子（`→`） |

## TUI の画面

- まず短いスプラッシュで開きます。窓と木のマークが描かれ、灯って、本画面の左上にミニマーク（●─◉）として残ります。
- 本画面は代替画面の全画面 TUI です。
  - 上 — ビューのタブと件数
  - 左ペイン — 現在のビュー
  - 右ペイン — 選択中のノードの詳細
  - 下 — キーバー
- 選択行はハイライトされます。詳細ペインが追随します。
- 画面の一番下に薄い文脈行が出ます。開いているファイル、ビュー、選択位置、選択中のノード、主なキーです。選択に追随します。
- リサイズで描き直します。選択が見えるようスクロールします。
- ミニマークをクリック（または `m` キー）すると Finder 風のメニューが開きます。別の JSON ファイルの読み込み、ビュー切替、スプラッシュ再生、ヘルプ、終了です。各項目にショートカットが付きます。
- マウスホイールは選択を動かさず、画面だけスクロールします。行クリックで選択、ダブルクリックで根にし直せます。

## キー（対話モード）

| キー | 動作 |
| --- | --- |
| `Tab` または `1`〜`4` | ビュー切替 |
| `↑` `↓` または `j` `k` | 選択移動（詳細パネルが追随します） |
| `/` の後に `n` | 検索、次の一致へ |
| `Enter`／`Backspace` | 選択ノードを根に切り替え／戻る |
| `u` | 上向きの逆引きツリー |
| `z` | 折りたたみ／展開 |
| `[`／`]` | 右ペインを詳細／needs／used-by に切替 |
| `m` または `●─◉` をクリック | メニューを開く |
| `i` | JSON ファイルの読み込み（パス入力） |
| `s` | スプラッシュ再生 |
| `h` | ヘルプ |
| `q` | 終了 |

標準出力がターミナルでない場合（パイプ、ファイル、エージェント）は、選んだビューを素のテキストで出力して終了します。エスケープコードは混ざらず、対話で止まることもありません。

## なぜターミナルビューなのか

JS の可視化ライブラリの多くは、Web の内側で描画先を増やします。SVG、Canvas、WebGL、サーバ側の画像化まで。
ターミナルは汎用ウィジェットの別の生態系でした。
文法を持ったライブラリが自分のターミナルの層まで持つ例は少ないです。

系譜データでは、シェルの中にいる時にこそ手が伸びる層です。何が変わったか、部品が何を含むか、それがどこに使われるかを、ブラウザを開かずに確かめられます。

## 開発

```sh
npm install
npm test        # tsc でビルドしてから node --test
npm run build
```

- ソースは TypeScript の2ファイルです。クエリのコアとターミナルの殻です。
- ビューの描画は文字列を返すだけの関数で、テストと再利用のために公開しています。
- TUI の殻は ANSI の自作で、Ink も OpenTUI も使っていません。比較の数字と、乗り換えを考える引き金は [DECISION-tui-renderer.md](DECISION-tui-renderer.md) に記録してあります。

### 設計仕様（.ael）

境界の仕様と、その正直な限界は [docs/architecture-spec.md](docs/architecture-spec.md) にあります。大きな系譜の実測は [docs/measured.md](docs/measured.md) にあります。

## 一家

文法は1つ、役割ごとにレンダラーを分けます。

- [keifu](https://github.com/taisukey/keifu) — ブラウザの 2D、読むため
- [keifu-3d](https://github.com/taisukey/keifu-3d) — 3D、眺めるため
- keifu-tui — ターミナル、シェルから確認するため（この repo）
- [keifu-mcp](https://github.com/taisukey/keifu-mcp) — MCP、エージェントが系譜へ質問するため
- [keifu-balloon](https://github.com/taisukey/keifu-balloon) — 吹き出しの表現層、流すため
- [keifu-quicklook](https://github.com/taisukey/keifu-quicklook) — Finder の Quick Look、ひと目で見るため
- [herdr-keifu](https://github.com/taisukey/herdr-keifu) — herdr プラグイン、ペインでセッションの系譜を見る（[マーケットプレイス](https://herdr.dev/tui/plugins/)）
- [ohgi](https://github.com/taisukey/ohgi) — 同じ木のサンバースト／icicle 表示
- [holon](https://github.com/taisukey/holon) — どの部分も全体になれる木の探索
- [chatmap](https://github.com/taisukey/chatmap) — チャットのスレッドを地図にするスキル
- 文法そのもの：[keifu 文法 1](https://taisukey.github.io/keifu/grammar.ja.html) — 言葉での仕様。JSON Schema と適合の案内もここから辿れます。
- 変換器：[変換器の型](https://taisukey.github.io/keifu/converters.ja.html) — 一家の変換器が守る約束と、それを測るペアフィクスチャ。


## ライセンス

MIT © Taisuke Yanase (Studio Tico)
