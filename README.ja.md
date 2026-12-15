<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
    <img src="docs/logo-light.svg" alt="keifu-tui ロゴ" width="88">
  </picture>
</p>

# keifu-tui

<p align="center">
  <a href="https://www.npmjs.com/package/@taisukey/keifu-tui"><img src="https://img.shields.io/npm/v/@taisukey/keifu-tui" alt="npm version"></a>
  <a href="https://github.com/taisukey/keifu-tui/blob/main/LICENSE"><img src="https://img.shields.io/github/license/taisukey/keifu-tui" alt="License: MIT"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/@taisukey/keifu-tui"><img src="docs/try-button.svg" alt="npx で keifu-tui をターミナルで試す"></a>
</p>

<p align="center">
  <a href="README.md">English</a> · <b>日本語</b>
</p>

**[keifu](https://github.com/taisukey/keifu) のターミナルの層。**

keifu は文法を1つ（`nodes` / `edges` / `day` / `group`）にし、役割ごとにレンダラーを分けた一家です。2D は読むため、3D は眺めるため、静的出力は印刷のため。keifu-tui はターミナルのレンダラーです。SSH の向こうやエージェントの作業中に、ブラウザなしで系譜や BOM を確認できます。

TypeScript 製。実行時の依存はゼロ。クエリのコア（`@taisukey/keifu-tui/core`、gzip 15.8 KB）とターミナルの殻の2ファイルで、合わせて gzip 30.7 KB です。

![keifu-tui：ビューのタブ、ツリーのペイン、詳細のペインを持つ全画面 TUI](docs/screenshot.png)

**サンプルデータで試す**（インストール不要）：

```sh
curl -O https://raw.githubusercontent.com/taisukey/keifu-tui/main/examples/sample-parts.json
npx @taisukey/keifu-tui sample-parts.json
```

同じ文法をブラウザで見るなら [keifu のライブデモ](https://taisukey.github.io/keifu/) へ。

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

`--query` はエージェント向けの道具面です。文法への読み取り専用の質問で、
動詞は人が聞く形の10個——`ancestors <id>`（何に依存するか）／
`descendants <id>`（何がぶら下がるか）／`path <id> <id>`（どう繋がるか）／
`node <id>`（素性）／`search <語>`（探す）／`roots`／`leaves`／`stats`／
`where-used <id>`（どこで使われているか）／`qty <id>`（1個に何個要るか。`--of <部品>` で1部品だけも聞けます）。
答えには根拠（深さと辿った辺）が付き、`--json` は `--print` の出力にも効きます。
状態は JSON ファイルそのものなので、エージェントは画面を運転せず系譜に質問します。

`--diff` は2つのファイルを比べて、追加・削除・変更されたノードと辺を出します
（`--json` で機械可読）。壊れたデータ（重複 id、宙に浮いた辺、循環）は
名指しで報告して何も描きません。データの自動修復はしません。
`NO_COLOR` で色を切り、`TERM=dumb` では素のテキスト出力に退避します。`--theme hc`（または `KEIFU_THEME=hc`）は唯一の高コントラストテーマで、黒地に白文字、強調は黄色だけです。`NO_COLOR` が優先します。
終了コードは 0 正常／1 データ・質問のエラー／2 使い方のエラー
（`--diff` は比較が実行できれば差分の有無によらず 0、`--exit-code` で差分ありの時 1）。
シェル補完は `--completions bash|zsh|fish`。TUI 内では `/` で検索、`n` で次の一致へ。`Enter` で選択ノードを根に切り替え（Backspace で戻る）、`u` で上向きの逆引きツリー、`z` で折りたたみ／展開、`[` / `]` で右ペインを詳細／needs／used-by に切り替えられます。

`--select-out <file>` は、TUI を組み込む側（herdr のペインやエージェント）への往復の口です。対話モード専用で、終了時（`q` またはメニューの Quit）に選択ノードを JSON 1行・権限600・原子的に `<file>` へ書きます。形は `{"schema":1,"selected":"<id>","node":{"id":...,"label":...,"group":...,"day":...}}` で、任意フィールドは有る時だけ入ります。起動時に既存の `<file>` は削除します。ファイルが無い事が「まだ選択なし」の合図で、SIGKILL やクラッシュの後でも古い選択は生き残りません。Ctrl-C はキャンセルとして `{"schema":1,"selected":null}` を書き、前回の古い選択を新しい物と誤読させません。終了コードは確定0、キャンセル130（128+SIGINT。SIGTERM 143、SIGHUP 129）です。`/dev/null` のようなデバイスは拒否します。契約には実ファイルが要るためです。並行ペインで1つの `<file>` を共有せず、インスタンスごとに別のパスを渡して下さい。`--query`／`--print`／`--json`／`--diff` との組み合わせや、TTY 無しでの実行は使用法エラー（終了コード2）です。`<file>` がシンボリックリンクの場合は名前付きで拒否し、辿りません。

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

動くサンプルは `examples/sample-parts.json` に入っています。`"grammar": 1` はデータ自体の版で、無いファイルは grammar 1 として読みます。CSV も開けます。`id,label,parent,qty` の列を持つ `.csv`（`examples/sample-parts.csv` 参照）は全モードで使えます。

## ビュー

| ビュー | 見える物 |
| --- | --- |
| `tree` | 根からエッジをたどる階層。数量は `×N`、派生には印が付きます |
| `list` | `group` ごとのノード一覧。入出エッジ数と役割つき |
| `timeline` | `day` 順のノードとイベント。`dates` があれば日付ラベルつき |
| `graph` | テキストの隣接表。全ノードの親（`←`）と子（`→`） |

## TUI の画面

ターミナルでは、keifu-tui はまず短いスプラッシュで開きます。窓と木のマークが描かれ、灯って、本画面の左上にミニマーク（●─◉）として残ります。本画面は代替画面の全画面 TUI で、上にビューのタブと件数、左ペインに現在のビュー、右ペインに選択中のノードの詳細、下にキーバー。選択行はハイライトされ、詳細ペインが追随します。リサイズで描き直し、選択が見えるようスクロールします。

ミニマークをクリック（または `m` キー）すると Finder 風のメニューが開きます。別の JSON ファイルをその場で読み込む、ビュー切替、スプラッシュ再生、ヘルプ、終了——各項目にショートカット付き。マウスホイールは選択を動かさず画面だけスクロールします。行クリックで選択、ダブルクリックで根にし直せます。

## キー（対話モード）

| キー | 動作 |
| --- | --- |
| `Tab` または `1`〜`4` | ビュー切替 |
| `↑` `↓` または `j` `k` | 選択移動（詳細パネルが追随します） |
| `m` または `●─◉` をクリック | メニューを開く |
| `i` | JSON ファイルの読み込み（パス入力） |
| `s` | スプラッシュ再生 |
| `h` | ヘルプ |
| `q` | 終了 |

標準出力がターミナルでない場合（パイプ、ファイル、エージェント）は、選んだビューを素のテキストで出力して終了します。エスケープコードは混ざらず、対話で止まることもありません。

## なぜターミナルビューなのか

JS の可視化ライブラリの多くは、Web の内側で描画先を増やします。SVG、Canvas、WebGL、サーバ側の画像化まで。ターミナルは汎用ウィジェットの別の生態系でした。文法を持ったライブラリが自分のターミナルの層まで持つ例は少なく、系譜データでは、シェルの中にいる時にこそ手が伸びる層です。何が変わったか、部品が何を含むか、それがどこに使われるかを、ブラウザを開かずに確かめられます。

## 開発

```sh
npm install
npm test        # tsc でビルドしてから node --test（テスト40件）
npm run build
```

ソースは TypeScript の単一ファイル `src/keifu-tui.ts` です。ビューの描画は文字列を返すだけの関数で、テストと再利用のために公開しています。

TUI の殻は ANSI の自作で、Ink も OpenTUI も使っていません。比較の数字と、乗り換えを考える引き金は [DECISION-tui-renderer.md](DECISION-tui-renderer.md) に記録してあります。

### 設計仕様（.ael）

`.ael/` には、この repo の機械検証可能な仕様（[AEL](https://github.com/0xff-ai/ael) — Agentic Engineering Language）が入っています。コンポーネントの所有範囲、依存ゼロの決定とその却下案、固定した入口のシグネチャを、ソースへ結び付けたものです。検証は次のコマンドで回せます。

```sh
npx -y @0xff-ai/ael check --strict --depth
```

正直な限界も書いておきます。依存ゼロの境界は、名指しの禁止と記録された決定の機械化であり、一括の門番ではありません。未宣言の新しい import は AEL 0.1.0 では捕まりません。大きな系譜の実測は [docs/measured.md](docs/measured.md) にあります。

## 一家

文法は1つ、役割ごとにレンダラーを分けます。

- [keifu](https://github.com/taisukey/keifu) — ブラウザの 2D、読むため
- [keifu-3d](https://github.com/taisukey/keifu-3d) — 3D、眺めるため
- keifu-tui — ターミナル、シェルから確認するため（この repo）
- [keifu-mcp](https://github.com/taisukey/keifu-mcp) — MCP、エージェントが系譜へ質問するため
- [herdr-keifu](https://github.com/taisukey/herdr-keifu) — herdr プラグイン、ペインでセッションの系譜を見る（[マーケットプレイス](https://herdr.dev/tui/plugins/)）
- [ohgi](https://github.com/taisukey/ohgi) — 同じ木のサンバースト／icicle 表示
- [holon](https://github.com/taisukey/holon) — どの部分も全体になれる木の探索

文法は1つ。道具は小さく、それぞれ1つの仕事。データはそのまま渡ります。

## ライセンス

MIT © Taisuke Yanase (Studio Tico)
