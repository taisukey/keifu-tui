# 設計仕様（.ael）

`.ael/` は、このリポジトリの機械で検査できる仕様を保持します（[AEL](https://github.com/0xff-ai/ael) — Agentic Engineering Language）：部品の所有、依存ゼロの決定と退けた代替案、固定した入口の署名で、ソースに結びついています。検査は：

```sh
npx -y @0xff-ai/ael check --strict --depth
```

正直な限界：依存ゼロの境界は、名前を挙げた禁止事項と記録した決定として強制される物で、一律の門ではありません——宣言されていない新しい import は AEL 0.1.0 では捕まりません。
