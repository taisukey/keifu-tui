# keifu-tui

**[keifu](https://github.com/taisukey/keifu) の端末の層。**

keifu は文法を1つ（`nodes` / `edges` / `day` / `group`）にし、役割ごとに描く口を分けた一家です。2D は読むため、3D は眺めるため、静的出力は印刷のため。keifu-tui は4つ目の口として端末を足します。SSH の向こうやエージェントの作業中に、ブラウザなしで系譜や BOM を確認するための層です。

TypeScript 製。実行時の依存はゼロです。

![keifu-tui：ビューのタブ、ツリーのペイン、詳細のペインを持つ全画面 TUI](docs/screenshot.png)

[English README](README.md)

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
```

データファイルは keifu の文法そのものです。`@taisukey/keifu` がブラウザで描く JSON と同じ物が使えます。

```json
{
  "nodes": [{ "id": "eng", "label": "Engine assembly", "group": "design", "day": 0 }],
  "edges": [{ "from": "proj", "to": "eng", "qty": 1 }],
  "events": [{ "day": 0, "text": "Design" }],
  "dates": ["2026-01-01"]
}
```

動くサンプルは `examples/sample-parts.json` に入っています。

## ビュー

| ビュー | 見える物 |
| --- | --- |
| `tree` | 根からエッジをたどる階層。数量は `×N`、派生には印が付きます |
| `list` | `group` ごとのノード一覧。入出エッジ数と役割つき |
| `timeline` | `day` 順のノードとイベント。`dates` があれば日付ラベルつき |
| `graph` | テキストの隣接表。全ノードの親（`←`）と子（`→`） |

## TUI の画面

端末では、keifu-tui は代替画面に全画面の TUI を開きます。上にビューのタブと件数、左ペインに現在のビュー、右ペインに選択中のノードの詳細、下にキーバー。選択行はハイライトされ、詳細ペインが追随します。リサイズで描き直し、選択が見えるようスクロールします。

## キー（対話モード）

| キー | 動作 |
| --- | --- |
| `Tab` または `1`〜`4` | ビュー切替 |
| `↑` `↓` または `j` `k` | 選択移動（詳細パネルが追随します） |
| `q` | 終了 |

標準出力が端末でない場合（パイプ、ファイル、エージェント）は、選んだビューを素のテキストで出力して終了します。エスケープコードは混ざらず、対話で止まることもありません。

## なぜ端末ビューなのか

JS の可視化ライブラリの多くは、Web の内側で描く口を増やします。SVG、Canvas、WebGL、サーバ側の画像化まで。端末は汎用ウィジェットの別の生態系でした。文法を持ったライブラリが自分の端末の層まで持つ例は少なく、系譜データでは、シェルの中にいる時にこそ手が伸びる層です。何が変わったか、部品が何を含むか、それがどこに使われるかを、ブラウザを開かずに確かめられます。

## 開発

```sh
npm install
npm test        # tsc でビルドしてから node --test（テスト10件）
npm run build
```

ソースは TypeScript の単一ファイル `src/keifu-tui.ts` です。ビューの描画は文字列を返すだけの関数で、テストと再利用のために公開しています。

## ライセンス

MIT © Taisuke Yanase (Studio Tico)
