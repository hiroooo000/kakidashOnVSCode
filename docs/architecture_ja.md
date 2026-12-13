# Kakidash VS Code Extension アーキテクチャ

## 1. アーキテクチャ概要

本拡張機能は、`kakidash` (`0.4.5`) ライブラリを統合してマインドマップを可視化・編集する VS Code の **カスタムエディタ**（`kakidash.mindmap`）です。Node.js 環境の **Extension Host** と、サンドボックス化されたブラウザ環境の **Webview** を厳格に分離し、型安全なメッセージプロトコルで連携します。

### 1.1 アーキテクチャ図

```mermaid
graph TD
    subgraph ExtensionHost["Extension Host (Node.js)"]
        Extension["extension.ts"]
        Panel["MindMapPanel"]
        ImgService["ImageStorageService"]
        Migrator["LegacyMigrator"]
        Config["Configuration"]
        Nonce["getNonce"]
        FileSystem["VS Code FileSystem / Commands"]
    end

    subgraph Shared["Shared Contracts (型定義・共通ユーティリティ)"]
        Messages["messages.ts (Typed Protocol)"]
        JsonUtils["jsonUtils.ts (Semantic JSON Diff)"]
    end

    subgraph Webview["Webview (Browser)"]
        Main["main.ts"]
        App["MindMapApp"]
        Kakidash["Kakidash Library (0.4.5)"]
    end

    Extension -->|"登録"| Panel
    Panel -->|"利用"| ImgService
    Panel -->|"利用"| Migrator
    Panel -->|"利用"| Config
    Panel -->|"利用"| Nonce
    Panel -->|"HTML + CSP 初期化"| Main
    Panel <-->|"型付き PostMessage"| Main
    Panel -->|"読み書き"| FileSystem
    ImgService -->|"サイドカー画像 I/O"| FileSystem
    Migrator -->|"移行コピー作成"| ImgService

    Panel -.->|"型・ユーティリティ参照"| Shared
    Main -.->|"型ガード参照"| Shared
    App -.->|"型・ユーティリティ参照"| Shared

    Main -->|"生成・破棄"| App
    App -->|"ラップ"| Kakidash
```

### 1.2 責務の分離

- **Extension Host** (`extension.js`): カスタムエディタのライフサイクル管理、`TextDocument` 同期、ファイル I/O（`_images` サイドカーフォルダ管理、旧形式移行、インポート/エクスポートダイアログ）、VS Code 通知・確認モーダル連携、設定読み込みを担当します。`kakidash` は `import type` のみで参照し、拡張ホスト側のバンドルへブラウザライブラリ本体が混入しない構成にしています。
- **Shared** (`src/shared/`): Extension Host と Webview の双方で共有する Discriminated Union メッセージ型、ランタイム型ガード、意味的 JSON 比較ユーティリティを提供します。
- **Webview** (`webview.js`): 厳格な CSP 下で `kakidash` を実行し、`WebviewApi` 経由で編集・Undo/Redo・クリップボード・ファイル・通知操作をホストと通信します。更新時の選択ノード復元や `dispose()` によるリソース解放も担います。

## 2. ディレクトリ構造

```
src/
├── extension.ts                         # 拡張機能のエントリーポイント (MindMapPanel 登録)
├── Configuration.ts                     # kakidash.style.* 設定から MindMapStyles を構築
├── Configuration.test.ts                # Configuration の単体テスト
├── shared/                              # Extension Host / Webview 共有コード
│   ├── messages.ts                      # 型付きメッセージ定義・WebviewApi・型ガード
│   ├── messages.test.ts                 # メッセージ型ガードの単体テスト
│   ├── jsonUtils.ts                     # 改行差異吸収・高速パス付き意味的 JSON 比較
│   └── jsonUtils.test.ts                # jsonUtils の単体テスト
├── panels/                              # Extension Host 側モジュール
│   ├── MindMapPanel.ts                  # CustomTextEditorProvider & 通信・同期調整
│   ├── MindMapPanel.test.ts             # MindMapPanel の単体テスト
│   ├── ImageStorageService.ts           # <name>_images/ の読み書き・パス検証・削除
│   ├── ImageStorageService.test.ts      # ImageStorageService の単体テスト
│   ├── LegacyMigrator.ts                # 上書き防止・日英メッセージ付き旧形式移行
│   ├── LegacyMigrator.test.ts           # LegacyMigrator の単体テスト
│   ├── getNonce.ts                      # 暗号学的乱数による CSP ノンス生成
│   └── getNonce.test.ts                 # getNonce の単体テスト
└── webview/                             # Webview 側モジュール
    ├── main.ts                          # Webview エントリーポイント & unload 破棄処理
    ├── MindMapApp.ts                    # Webview・VS Code API・Kakidash のブリッジ
    ├── MindMapApp.test.ts               # 単体テスト (モック Kakidash)
    └── MindMapApp.integration.test.ts   # 結合テスト (実 Kakidash / jsdom)
```

## 3. コンポーネント詳細

### 3.1 Extension Host コンポーネント

- **`MindMapPanel` (`src/panels/MindMapPanel.ts`)**: `retainContextWhenHidden: true` を有効にして `vscode.CustomTextEditorProvider` を実装します。
  - `resolveCustomTextEditor`: 旧形式移行チェックを実行し、`localResourceRoots` を `dist` に限定したうえで Webview HTML を生成します。`TextDocument` 編集を `editQueue` で直列化しつつエコー抑止を行い、`isWebviewToHostMessage` で検証したメッセージを受信・振り分けます。
  - `getHtmlForWebview`: Content Security Policy `<meta>` タグ、暗号学的ノンス、サニタイズ済み `nodeWidth`、スクリプトエスケープ済み `KAKIDASH_OPTIONS`、VS Code の `locale` を埋め込んだ HTML を構築します。
  - `updateWebview` / `updateSettings`: 差分サイドカー画像・ドキュメント全文・設定変更を Webview へ送信します。
  - `handleImportRequest` / `handleExportRequest`: XMind `.xmind` インポートおよび PNG/SVG/Markdown エクスポートを `vscode.window` ダイアログと `vscode.workspace.fs` に連携します。
  - `handleNotify` / `handleConfirmRequest`: `kakidash` の `NotificationHandler` 呼び出しを `vscode.window.showInformationMessage` / `showWarningMessage` / `showErrorMessage` やモーダル確認ダイアログへ変換します。
- **`ImageStorageService` (`src/panels/ImageStorageService.ts`)**: `<ドキュメント名>_images/` フォルダへの画像保存・読み込み・クリーンアップを担当します。`isSafeImageFileName()` によるパストラバーサル防止、送信済み/保存済みリファレンスのキャッシュ、拡張子ごとの MIME 判定、保存時（`onDidSaveTextDocument`）の `cleanupUnusedImages()` を行います。
- **`LegacyMigrator` (`src/panels/LegacyMigrator.ts`)**: `nodeData` ラッパー欠落や埋め込み Base64 `image` プロパティを検知し、画像をサイドカーフォルダへ抽出したうえで、既存ファイルと衝突しない名前（`_copy.mindmap`, `_copy_2.mindmap`, ...）で移行コピーを作成し、日英ロケールに応じた通知を表示して新ファイルを開きます。
- **`Configuration` (`src/Configuration.ts`)**: VS Code の `kakidash.style.*` 設定を型付きの `ResolvedMindMapStyles` に変換します。
- **`getNonce` (`src/panels/getNonce.ts`)**: Node.js 標準の `crypto.randomBytes(16).toString('hex')` で 128 bit エントロピーのノンスを生成します。

### 3.2 Webview コンポーネント

- **`main.ts` (`src/webview/main.ts`)**: `acquireVsCodeApi()` を取得して `window.KAKIDASH_OPTIONS` とともに `MindMapApp` を初期化し、`update` / `settings` メッセージを処理、`client:ready` を通知し、`unload` 時に `app.dispose()` を呼び出します。
- **`MindMapApp` (`src/webview/MindMapApp.ts`)**:
  - `maxHistorySize: 0`（Undo/Redo を VS Code 側へ委譲）、`FileHandler`、`NotificationHandler`、`getImage` を渡して `Kakidash` を初期化します。
  - `model:change` を `queueMicrotask`（`flushPendingChange`）で読み出して同期的な後続選択更新を取り込み、削除済みノード ID のサニタイズ（`sanitizeSelection`）と参照中 `imageRef` のみの画像送信を行います。
  - キャプチャフェーズの `Ctrl/Cmd + Z`、`Ctrl/Cmd + Shift + Z`、`Ctrl/Cmd + Y` を検知（テキスト入力中・モーダル表示中は除外）し、`request-undo` / `request-redo` を VS Code へ転送します。
  - 外部更新や Undo/Redo 時に軽量 BFS ツリー差分（`collectBfsTreeInfo` + `getNodeSignature`）でフォーカス先を判定する `reconcileSelection()` を実行します。
  - `navigator.clipboard.writeText` の VS Code フォールバック（`clipboard-write`）や編集用 `<textarea>` の文字色同期を行います。
  - 冪等な `dispose()` により、`window` / `container` リスナー解除、タイマー停止、保留中リクエストの解決、`board.destroy()` を確実に実行します。

## 4. 主なデータフロー

### 4.1 ファイルオープンとハンドシェイク

```mermaid
sequenceDiagram
    participant VSCode as VS Code Core
    participant Panel as MindMapPanel
    participant Migrator as LegacyMigrator
    participant Webview as Webview (main / MindMapApp)
    participant Kakidash

    VSCode->>Panel: resolveCustomTextEditor(document)
    Panel->>Migrator: checkAndMigrateLegacyFormat(document)
    Panel->>VSCode: CSP・nonce・KAKIDASH_OPTIONS 付き HTML を設定
    VSCode->>Webview: dist/webview.js を実行
    Webview->>Kakidash: new Kakidash(container, options)
    Webview->>Panel: postMessage({ type: "client:ready" })
    Panel->>Webview: postMessage({ type: "settings", nodeWidth, customStyles })
    Panel->>Webview: postMessage({ type: "update", text, images })
    Webview->>Kakidash: loadData(data)
```

### 4.2 編集・保存・未使用画像クリーンアップ

```mermaid
sequenceDiagram
    participant User
    participant Kakidash
    participant App as MindMapApp
    participant Panel as MindMapPanel
    participant Storage as ImageStorageService
    participant Doc as VS Code Document

    User->>Kakidash: ノード編集・画像貼り付け
    Kakidash->>App: Event "model:change"
    App->>App: flushPendingChange() + sanitizeSelection()
    App->>Panel: postMessage({ type: "change", text, images })
    Panel->>Doc: editQueue -> applyEdit(WorkspaceEdit)
    Panel->>Storage: saveImages(document.uri, images)
    User->>VSCode: 保存 (Ctrl+S)
    VSCode->>Panel: onDidSaveTextDocument
    Panel->>Storage: cleanupUnusedImages(document)
```

### 4.3 VS Code 統合 Undo/Redo とフォーカス復元

```mermaid
sequenceDiagram
    participant User
    participant App as MindMapApp
    participant Panel as MindMapPanel
    participant VSCode as VS Code Undo Stack

    User->>App: Ctrl+Z (capture-phase keydown)
    App->>App: flushPendingChange()
    App->>Panel: postMessage({ type: "request-undo" })
    Panel->>VSCode: editQueue -> executeCommand("undo")
    VSCode->>Panel: onDidChangeTextDocument
    Panel->>App: postMessage({ type: "update", text, images })
    App->>App: reconcileSelection() BFS 差分判定 & loadData()
```

## 5. セキュリティ・堅牢性

- **厳格な Webview CSP**: `<meta http-equiv="Content-Security-Policy">` により、`default-src 'none'`、`script-src 'nonce-<hex>'`、`style-src cspSource 'unsafe-inline'`、`img-src cspSource data: blob:`、`font-src cspSource` を強制します。
- **最小限のリソース公開**: `localResourceRoots` は `dist` のみに限定しています。
- **インラインスクリプトのエスケープ**: `serializeForInlineScript()` で `window.KAKIDASH_OPTIONS` 内の `<`, `>`, `&`, `\u2028`, `\u2029` を Unicode エスケープし、`nodeWidth` も `Number.isFinite` でサニタイズします。
- **パストラバーサル防止**: `ImageStorageService.isSafeImageFileName()` により、スラッシュ・バックスラッシュ・NULL 文字・`.`/`..`・`<name>_images/` 外への参照を拒否します。

## 6. テスト・CI ツールチェーン

- **ビルド**: `webpack` による 2 ターゲット構成（Node 用 `dist/extension.js`、ブラウザ用 `dist/webview.js`）。
- **型チェック**: `pnpm run typecheck`（`tsc --noEmit`）で単体・結合テストを含む `src/**/*.ts` 全体を検証。
- **Lint**: `pnpm run lint`（ESLint v9 Flat Config `eslint.config.mjs` + `typescript-eslint` v8、`--max-warnings=0`）。
- **テスト**: `pnpm test` で 9 つの Jest（`jsdom`）スイート（88 テスト）を実行（各モジュールの単体テスト＋実 `kakidash` 結合テスト `MindMapApp.integration.test.ts`）。
- **CI パイプライン**: GitHub Actions（`.github/workflows/ci.yml`）上で `pnpm run turbo:ci`（`build`・`typecheck`・`lint`・`test`）を実行。
