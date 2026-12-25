---
name: keifu-tui
description: keifu の系譜データ（部品／BOM、改訂、家系や流派の系譜）を、ブラウザなしにターミナルから——SSH 越しやエージェントのセッションの中で——keifu-tui で確かめる。利用者が keifu の JSON／CSV ファイルを全画面 TUI で開きたい時、読み取り専用の問い（先祖、子孫、どこで使われるか、個数の巻き上げ、経路、検索）をスクリプトやエージェントから --query や --print で聞きたい時、2つの系譜ファイルを比べたい時、利用者の選択を --select-out でホストプログラムへ返したい時に使う。
---

# keifu-tui

keifu-tui は [keifu](https://github.com/taisukey/keifu) のターミナルの層です。
データは keifu の文法——`nodes`／`edges`／`day`／`group` が1つの JSON ファイルに——で、keifu-tui はそれをシェルから確かめる描画口です：人には全画面 TUI、パイプとエージェントには素の出力と名前つきの問い。ブラウザはどこにもありません。

TypeScript で書かれ、実行時依存はゼロ。2つの部分：問い合わせの中核（`@taisukey/keifu-tui/core`、gzip 16.8 KB）とターミナルの殻（中核と合わせて gzip 34.1 KB）。現在の版：0.14.0。MIT ライセンス。Node.js 18 以降が必要です。

## 使う時／使わない時

keifu 一家：ターミナルの層、安定版。その席はシェルから確かめることです。

keifu-tui を使うのは：

- 読む人が既にターミナルにいる——SSH 越し、エージェントのセッションの中——時で、系譜や BOM をブラウザを開かずに確かめる必要がある時。
- スクリプトやエージェントが系譜データからの答えを要する時：先祖、どこで使われるか、個数の巻き上げ、差分。`--query` か `--print` を使い、対話画面は決して運転しないでください。
- 2つの系譜ファイルを比べる（`--diff`）時、またはホストプログラムが人の選んだノードを要する（`--select-out`）時。

keifu-tui を使わないのは：

- 系譜をウェブページの絵として読むべき時——グラフ、カード、木、行列——それは keifu の席です。時間の中の 3D は keifu-3d の席。
- 問う側が、シェルのコマンドでなく道具を呼ぶべき MCP クライアントの時——それは keifu-mcp の席です（同じ中核を包んでいます）。
- データが、構成をひと目で読むべき1つの木の時——それは ohgi の席です。潜って調べるのは holon の席。

## 導入

```sh
npm install -g @taisukey/keifu-tui
# または導入せずに1回だけ走らせる
npx @taisukey/keifu-tui@0.14.0 data.json
```

見本データで試す（導入なし）：

```sh
curl -O https://raw.githubusercontent.com/taisukey/keifu-tui/main/examples/sample-parts.json
npx @taisukey/keifu-tui@0.14.0 sample-parts.json
```

## 使い方

```sh
keifu-tui data.json                       # TUI: ペインの画面、木ビューから
keifu-tui data.json --view timeline       # 別のビューから始める
keifu-tui data.json --print               # 素の出力、パイプとエージェント用
keifu-tui data.json --print --view graph
keifu-tui data.json --query ancestors clip          # 系譜へ問いを聞く
keifu-tui data.json --query path proj clip --json   # 同じ、機械が読める形
keifu-tui --diff a.json b.json            # 2ファイルの間に何が変わったか
cat data.json | keifu-tui - --print       # - は標準入力を読む
keifu-tui data.json --select-out sel.json # 選んだノードをファイルとして返す
```

標準出力が TTY でない時——パイプ、ファイル、エージェント——keifu-tui は選択中のビューを素のテキストとして印字して終わります。エスケープコードはなく、対話の物に引っかかることもありません。

### 聞く：`--query`

読み取り専用の問い。人が聞く形で名前が付いています。動詞は10：

- `ancestors <id>`／`descendants <id>`／`path <id> <id>`
- `node <id>`／`search <term>`
- `roots`／`leaves`／`stats`
- `where-used <id>` —— この部品を誰が使うか
- `qty <id>` —— 1単位が各子孫をいくつ要するか（`--of <part>` は1つの部品について聞きます）

答えは証拠を持ちます：深さと、歩いた辺。`--json` は `--print` の出力も整えます。状態は JSON ファイルその物なので、エージェントは画面を運転せずに系譜へ聞きます。

### 比べる：`--diff`

追加、削除、変更されたノードと辺を見せます。`--json` で機械が読める形に。壊れたデータ——重複した id、宙に浮いた辺、循環——は名前で報告され、何も描きません。この道具があなたのデータを直すことは決してありません。終了コード：`0` 正常、`1` データか問いの誤り、`2` 使い方の誤り。`--diff` は、比べ終えたら差があっても `0` で終わります。`--exit-code` で差がある時に `1` になります。

### 選択を返す：`--select-out <file>`

TUI を埋め込むホスト——herdr のペイン、エージェント——のための往復口。対話専用。終了時に、選択中のノードが `<file>` へ1行の JSON として書かれます。モード600、原子的に：`{"schema":1,"selected":"<id>","node":{...}}`。Ctrl-C は中断として、代わりに `{"schema":1,"selected":null}` を書きます。各実例に自分のファイルが要ります。`--select-out` と `--query`／`--print`／`--json`／`--diff` の併用、TTY 無しの実行は使い方の誤りです。

## データ

`@taisukey/keifu` がブラウザで描く同じ JSON です：

```json
{
  "grammar": 1,
  "nodes": [{ "id": "eng", "label": "Engine assembly", "group": "design", "day": 0 }],
  "edges": [{ "from": "proj", "to": "eng", "qty": 1 }],
  "events": [{ "day": 0, "text": "Design" }],
  "dates": ["2026-01-01"]
}
```

- `"grammar": 1` はデータその物に版を付けます。それの無いファイルは文法1として読みます。
- CSV も効きます：`id,label,parent,qty` 列を持つ `.csv` ファイルが、すべてのモードで開きます。
- まだ決まっていない個数は、辺に理由（`unweighed`／`unpriced`／`unknown`）と一緒に `missing` と書きます。合計はその時、分かった部分だけだと述べます。空白の個数は1を意味し、`0` は無いと分かっていること——どちらも `missing` ではありません。

ビュー：`tree`（根からの階層、個数は `×N`）、`list`（`group` でまとめたノード、in／out の辺の数つき）、`timeline`（`day` 順のノードとイベント）、`graph`（素のテキストの隣接、親は `←`、子は `→`）。

## しないこと

- 書く動詞はありません：データファイルを編集、修理、保存することは決してありません。悪いデータは名前で報告され、直されません。
- ブラウザのビューも絵もありません：出力はテキストです——TUI、またはパイプされた時の素のテキスト。
- サーバも取得もありません：ディスク上のファイルが状態の全部です。
- TUI はエージェントのリモコンではありません。エージェントは `--query` と `--print` を使い、画面は人のための物です。

## よくある間違い

- **エージェントから TUI を運転する。** 対話画面を削り取るのは間違った面です。`--query <verb>` と `--print` が、同じ問いに素のテキストか JSON で、終了コードつきで答えます。
- **1つの `--select-out` ファイルをペインの間で分ける。** 並んだ実例が互いの選択口を上書きします。各々に自分の道を与え、ファイルが無いことは、まだ選択が無いことだと覚えてください。
- **`missing` をゼロと読む。** `missing` の個数は、理由つきで「まだ分からない」の意味です。それを含む合計は、分かった部分だけだと述べます。空白は1、`0` は無いと分かっていること。
- **黙った片付けを期待する。** 重複した id、宙に浮いた辺、循環は実行を止め、名前を呼ばれます。データを直してください。この道具は推測しません。

## 試す

- 見本データと会議台帳の見本ページ:
  https://github.com/taisukey/keifu-tui/tree/main/examples
- npm: https://www.npmjs.com/package/@taisukey/keifu-tui
- ソース: https://github.com/taisukey/keifu-tui

文法は1つ。道具は小さく。データはそのまま渡ります——同じファイルが keifu（ブラウザ）で開き、keifu-mcp（エージェント）を通して答えます。
