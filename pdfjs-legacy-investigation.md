# pdfjs-dist legacy ビルドの調査結果

## 問題の概要
- GitHubリポジトリでは `legacy/build/pdf.js` という `.js` ファイルが提供されている
- npmパッケージ（`pdfjs-dist@5.4.530`）では `legacy/build/pdf.mjs` という `.mjs` ファイルのみが含まれている
- `.js` ファイルは存在しない

## 調査結果

### 1. npmパッケージの実際のファイル構造
```
node_modules/pdfjs-dist/legacy/build/
├── pdf.d.mts
├── pdf.min.mjs          ← .mjs ファイルのみ
├── pdf.mjs              ← .mjs ファイルのみ
├── pdf.mjs.map
├── pdf.sandbox.min.mjs
├── pdf.sandbox.mjs
├── pdf.sandbox.mjs.map
├── pdf.worker.min.mjs   ← .mjs ファイルのみ
├── pdf.worker.mjs       ← .mjs ファイルのみ
└── pdf.worker.mjs.map
```

### 2. 確認結果
- `node_modules/pdfjs-dist/legacy/build/pdf.js` → **存在しない（False）**
- `node_modules/pdfjs-dist/legacy/build/pdf.mjs` → **存在する（True）**

### 3. 原因
`pdfjs-dist` のバージョン4以降で、以下の変更が行われた：
- ES Modules (ESM) 形式が採用された
- npmパッケージには `.mjs` ファイルのみが配布される
- GitHubリポジトリでは開発者向けに `.js` ファイルも提供されているが、npmパッケージには含まれていない

参考:
- https://github.com/mozilla/pdf.js/discussions/17622
- https://github.com/mozilla/pdf.js/discussions/17989
- https://github.com/mozilla/pdf.js/issues/14343

### 4. 解決策
1. **`.mjs` ファイルを使用する（推奨）**
   ```typescript
   import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs'
   ```

2. **動的インポートを使用する**
   ```typescript
   const pdfjsModule = await import('pdfjs-dist/legacy/build/pdf.mjs')
   const pdfjsLib = pdfjsModule as any
   ```

3. **Workerファイルも `.mjs` を使用**
   ```typescript
   pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.legacy.min.mjs'
   ```

### 5. 実装の変更
- `utils/load-pdfjs.ts`: `pdfjs-dist/legacy/build/pdf.mjs` をインポート
- `utils/thumbnail.ts`: 動的インポート（`loadPdfJs()`）を使用
- `types/pdfjs.d.ts`: `.mjs` ファイルの型定義を追加
- `public/pdf.worker.legacy.min.mjs`: legacy Workerファイルをコピー

