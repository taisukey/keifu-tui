# 予習ノート：Ink（React + hooks + Yoga Flexbox）で TUI を組むとは

keifu-tui を自作 ANSI で出した（2026-12-09）後の予習資料。
「もし Ink で書いたら、今の 391 行はどう姿を変えるか」で読む。

## 0. 一番大きな頭の切り替え

自作版は **命令型**：毎回フレーム全体を文字列に組み立てて吐く。
Ink（React）は **宣言型**：

> 画面 = 状態（state）の関数。状態が変われば、React が画面を描き直す。

自分で「再描画する」コードは書かない。書くのは
「状態がこうなら画面はこう見える」という宣言だけ。

## 1. hooks は3つだけ先に分かればよい

| hook | 役割 | 自作版での対応物 |
| --- | --- | --- |
| `useState` | 画面に住む状態（選択中の id、今のビュー） | `state.sel` / `state.view` 変数 |
| `useInput` | キー入力の受け口 | stdin の raw mode + エスケープ列の自前解釈 |
| `useEffect` | 「描画の外の仕事」（ファイル読み込み、片付け） | main() の手続き部分 |
| （おまけ）`useStdout` | 端末サイズの取得 | `process.stdout.columns` + resize イベント |

`useState` の肝：`const [sel, setSel] = useState("proj")` と書くと、
`sel` が現在の値、`setSel` が「値を変えて再描画を頼む」関数。
直接代入はしない。`setSel(next)` と呼んだ瞬間、React が画面を作り直す。

## 2. Yoga Flexbox は「端末セルの上の CSS の flex」

Yoga は Meta 製のレイアウト計算機（React Native でも使用）。
Ink の `<Box>` がその受け口で、単位はピクセルではなく**セル**。

```tsx
<Box flexDirection="row">        {/* 横並び */}
  <Box width="58%" borderStyle="single">…左ペイン…</Box>
  <Box flexGrow={1} borderStyle="single">…右ペイン…</Box>
</Box>
```

自作版で `leftW = Math.floor((w - 3) * 0.58)` と電卓を叩いていた所が、
`width="58%"` と `flexGrow` の宣言に置き換わる。幅計算と `fit()` の
パディング地獄が消えるのが、Ink の一番のご利益。

## 3. keifu-tui の画面を Ink で書くと（骨格だけ）

```tsx
import React, { useState } from "react";
import { render, Box, Text, useInput, useApp } from "ink";

function App({ data }: { data: KeifuData }) {
  const [view, setView] = useState<View>("tree");
  const [sel, setSel] = useState(data.nodes[0].id);
  const { exit } = useApp();
  const order = viewOrder(data, view);            // ← 純粋関数はそのまま再利用

  useInput((input, key) => {                      // ← キー解釈はライブラリ側
    if (input === "q") exit();
    if (key.downArrow || input === "j")
      setSel(order[Math.min(order.length - 1, order.indexOf(sel) + 1)]);
    if (key.tab) setView(nextView(view));
  });

  const node = data.nodes.find((n) => n.id === sel)!;
  return (
    <Box flexDirection="column">
      <Text> keifu-tui  {VIEWS.map((v) => v === view ? `[${v}]` : ` ${v} `).join(" ")}</Text>
      <Box flexDirection="row">
        <Box width="58%" borderStyle="single" flexDirection="column">
          {viewLines(data, view).map((l) => (
            <Text key={l.text} inverse={l.nodeId === sel}>{l.text}</Text>
          ))}
        </Box>
        <Box flexGrow={1} borderStyle="single">
          <Text>{detail(data, node)}</Text>
        </Box>
      </Box>
      <Text dimColor> ↑↓/jk move · Tab view · q quit</Text>
    </Box>
  );
}

render(<App data={loadData(file)} />);
```

読みどころ：

- `viewLines` / `viewOrder` / `detail` など**文法側の純粋関数は1行も変わらない**。
  変わるのは殻（描画と入力）だけ——DECISION メモの「殻は約150行」の実物。
- 選択行のハイライトは `inverse` 属性1つ。自作版の ANSI 背景色コードが消える。
- スクロール（選択を見える所に保つ計算）は自作でも Ink でも自分で考える。
  ここは Yoga も面倒を見てくれない、と正直に書いておく。

## 4. 代償の再確認（予習のうちに）

- JSX（`<Box>…` の記法）は TS の拡張記法。ビルド段が1つ増える（tsx / esbuild 等）。
- React 本体 + ink + 依存38個が付いてくる（DECISION メモ参照）。
- React の再描画モデルに慣れるまで、「なぜ再描画される／されない」の
  デバッグが新しい種類の戸惑いになる。

## 5. 実習の段取り（やる日が来たら、30分×3段）

1. **カウンタ**：`useState` + `useInput` だけの10行アプリ（j/k で増減）。
   hooks の「状態→再描画」の循環を体で掴む。
2. **静かな箱**：`<Box>` の row/column・%・flexGrow・border だけで
   keifu-tui の枠組み（中身は固定文字列）を組む。Yoga の勘所だけ。
3. **1ビュー移植**：tree ビューだけ本物のデータで動かす。
   純粋関数が無傷で再利用できることを自分の手で確認する。

置き場は keifu-tui 本体ではなく使い捨ての実験フォルダで。
本線（依存ゼロ）には混ぜない。
