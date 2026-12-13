# 変更履歴

## [0.4.5] - 2026-12-13

### 追加
- **VS Code 統合 Undo/Redo 連携**: `kakidash` 側の履歴（`maxHistorySize: 0`）を VS Code の `TextDocument` 履歴へ統合し、キャプチャフェーズで `Ctrl/Cmd+Z`・`Ctrl/Cmd+Shift+Z`・`Ctrl/Cmd+Y` を転送、編集キューとの直列化および BFS ツリー差分によるフォーカス復元（`reconcileSelection()`）を実装。
- **VS Code ネイティブ通知・確認ダイアログ連携**: `kakidash` の `NotificationHandler` を VS Code の通知トーストおよびモーダル確認ダイアログへ接続。
- **実 `kakidash` 結合テストの追加**: モックを使わない `src/webview/MindMapApp.integration.test.ts` を追加し、キーボードショートカット・アイコン/ボタンクリック・クリップボード画像/テキスト貼り付け・Undo/Redo フォーカス復元を検証。

### 変更
- **`kakidash` を `0.4.5` へ更新**（`0.4.1` → `0.4.3` → `0.4.5` の変更を含む）:
  - *(`0.4.5`)* `CommandPalette` のリスト項目（`<li>`）・コンテナ・オーバーレイでのクリックイベント伝播を停止し、マウスクリック時に選択中ノードが解除される不具合を修正。あわせてパレット内のポインター・ホイール・ペースト操作を背景キャンバスから隔離。
  - *(`0.4.3`)* DOM/SVG 差分レンダリング・`LayoutEngine` 再利用・二重描画解消による高速化、`notificationHandler`（日英対応）と設定可能な `maxHistorySize` の追加、`LayoutSwitcher` へのダークテーマボタン追加、JSON データ仕様・スキーマ追加、未選択時矢印キーでの中央ノードフォーカス、`destroy()` クリーンアップ、デフォルト `maxNodeWidth: 300px` 化、サムネイル/`imageRef`/Markdown エクスポート修正。
- **設計・ツールチェーン刷新**:
  - Extension Host ↔ Webview 間メッセージの厳密な型定義（`src/shared/messages.ts`）と JSON 比較ユーティリティ共通化（`src/shared/jsonUtils.ts`）。
  - `MindMapPanel.ts` から `ImageStorageService`・`LegacyMigrator` を分離し、`MindMapApp.dispose()` を実装。
  - `typecheck`（`tsc --noEmit`）追加、ESLint v9 / `typescript-eslint` v8 移行（`--max-warnings=0`）、Turbo/webpack 二重実行解消、GitHub Actions 更新。
  - `README.md` / `README.ja.md` / `docs/architecture.md` / `docs/architecture_ja.md` を最新構成へ更新。
- **リリースルール明文化**: `AGENTS.md` の追加および `.agent/workflows/version-up.md` の更新により、3 桁 SemVer ルールと日英 CHANGELOG（`kakidash` 更新内容含む）ルールを定義。

### セキュリティ
- 暗号学的ノンス（`crypto.randomBytes`）を用いた Webview CSP `<meta>` タグ導入、`localResourceRoots` の `dist` 限定、インライン `KAKIDASH_OPTIONS` のスクリプトエスケープ、`ImageStorageService.saveImages()` でのパストラバーサル検証を追加。

### 修正
- 単体ブラウザ版 `kakidash` との挙動差異を解消（クリップボードフォールバック、Undo/Redo 時の `lastSentText` 追従、編集用 `<textarea>` 文字色同期、フォーカス維持）。
- サイドカー画像の差分キャッシュと意味的 JSON 比較の高速パスにより Undo / 再同期時の CPU 負荷を最適化。
- レガシー `.mindmap` 移行時の既存 `*_copy.mindmap` 上書き防止（連番付与）および日英ロケール対応。
- 非ゼロオフセットからの `ArrayBuffer` 切り出しと厳密な `SharedArrayBuffer` 型不整合を修正。

## [0.4.4] - 2026-11-19

### 修正
- ノード削除時にフォーカスを維持するように修正

## [0.4.3] - 2026-07-22

### 変更
- kakidash を 0.4.1 に更新

## [0.4.2] - 2026-07-13

### 修正
- ダークモード時のノードエディタのテキストカラーを改善

## [0.4.1] - 2026-07-07

### 修正
- 画像ノードの圧縮に関する問題を解決
- ノード削除時にフォーカスが失われる問題を修正
- Webpackの競合状態（race condition）を解消
- launch configの修正および不要な package-lock.json の削除

## [0.4.0] - 2026-04-26

### 追加
- ハイブリッド画像保存方式のサポート（オリジナル画像を別ファイル `.img_*.png` として保存）
- サムネイル画像の最適化機能（プレビュー用の Base64 画像サイズを自動縮小）
- Kakidash クラスに新規 API を追加: `getImages()`, `gcImages()`, `zoomNode()`

### 変更
- kakidash ライブラリを v0.4.0 に更新

### 修正
- ファイル保存および同期時の画像データ破損を防止

## [0.0.11] - 2026-03-17

### 追加
- 取り消し線のショートカット `s` を追加

### 変更
- kakidash を 0.3.2 に更新
  - 取り消し線（strikethrough）テキストスタイルのサポート
  - タッチデバイスサポートのためのポインターイベントへの移行
  - 意図しないドラッグ動作を防止するための距離ベースのしきい値を導入
  - クリップボードの貼り付け不具合および Markdown エクスポートダイアログの修正
  - 大規模なアーキテクチャのリファクタリング（InteractionOrchestrator, CommandBus 等の実装）

## [0.0.10] - 2026-02-22

### 変更
- kakidash を 0.2.3 に更新

## [0.0.9] - 2026-02-15

### Added
- エクスポート時のデフォルトファイル名としてドキュメントのファイル名を使用

### 変更
- kakidash を 0.2.2 に更新

### 追加
- kakidash 0.2.2 の FileHandler インターフェースを使用したファイルのインポート/エクスポート機能を実装
- XMind ファイルのインポートサポートを追加
- PNG、SVG、Markdown のエクスポートサポートを追加

## [0.0.8] - 2026-02-12

### 変更
- kakidash を 0.2.1 に更新

## [0.0.7] - 2026-02-07

### 変更
- kakidash を 0.2.0 に更新
- リリースワークフローに publish ステップを追加

## [0.0.6] - 2026-02-05

### 変更
- kakidash を 0.1.13 に更新

## [0.0.5] - 2026-01-29

### 変更
- kakidash を 0.1.2 に更新
## [0.0.4] - 2026-01-26

### 変更
- kakidash を 0.1.0 に更新
- pnpm および turbo リポジトリ構造への移行
- devcontainer 設定の更新

### 修正
- pnpm-lock.yaml の不整合を修正
