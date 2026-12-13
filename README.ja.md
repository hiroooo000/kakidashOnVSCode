# Kakidash VSCode Extension

[kakidash](https://github.com/hiroooo000/kakidash) (`0.4.5`) を使用した VS Code 向けマインドマップ閲覧・編集拡張機能です。

- [English README](README.md)

## 機能

- `.mm` および `.mindmap` ファイルを VS Code カスタムエディタで閲覧・編集
- キーボード主体の高速なマインドマップ編集（コマンドパレット `m`、ノード折りたたみ `f`、スタイル変更、アイコン設定）
- ハイブリッド画像管理（クリップボード画像貼り付け、`<ファイル名>_images/` フォルダへの外部保存、高解像度ズーム表示、保存時の未使用画像自動削除）
- VS Code の `TextDocument` 履歴と統合された Undo / Redo（`Ctrl/Cmd + Z`, `Ctrl/Cmd + Shift + Z`, `Ctrl/Cmd + Y`）
- コマンドパレット（`m`）からのインポート（XMind `.xmind`）およびエクスポート（PNG, SVG, Markdown）
- 旧形式 `.mindmap` ファイルの安全な自動移行（元ファイルを保持し、既存のコピーファイルを上書きしない連番作成）

## アーキテクチャ

詳細なソフトウェアアーキテクチャ定義書は以下を参照してください。
- [英語版](docs/architecture.md)
- [日本語版](docs/architecture_ja.md)

## ショートカット一覧

### 全般
| キー | 説明 |
| --- | --- |
| `m` | コマンドパレットを開く（検索・アイコン・インポート・エクスポート） |
| `Arrow Keys` / `h` `j` `k` `l` | ノード間の移動 |
| `F2` / `DblClick` / `Space` / `i` | ノードの編集を開始（画像ノード時は `Space` でズーム） |
| `Enter` | 兄弟ノードを追加（下） |
| `Shift + Enter` | 兄弟ノードを追加（上） |
| `Tab` / `a` | 子ノードを追加 |
| `Shift + Tab` / `Shift + A` | 親ノードを挿入 |
| `Delete` / `Backspace` / `d` | ノードを削除 |
| `Ctrl/Cmd + Z` | 元に戻す / Undo（VS Code と同期） |
| `Ctrl/Cmd + Shift + Z` / `Ctrl/Cmd + Y` | やり直し / Redo（VS Code と同期） |
| `Ctrl/Cmd + C` | コピー |
| `Ctrl/Cmd + X` | 切り取り |
| `Ctrl/Cmd + V` | 貼り付け（テキスト・画像対応） |
| `f` | ノードの展開 / 折り畳み切り替え |
| `[` / `]` / `:` | ズームイン / ズームアウト / ズームリセット |
| `Drag` (Canvas) | 画面のパン（移動） |
| `Wheel` | 上下スクロール（パン） |
| `Shift + Wheel` | 左右スクロール（パン） |
| `Ctrl/Cmd + Wheel` | ズームイン/アウト |

### 編集 (テキスト入力中)
| キー | 説明 |
| --- | --- |
| `Enter` | 編集を確定 |
| `Shift + Enter` | 改行 |
| `Esc` | 編集をキャンセル |

### スタイル (ノード選択中)
| キー | 説明 |
| --- | --- |
| `Shift + B` | 太字（Bold）切り替え |
| `Shift + I` | 斜体（Italic）切り替え |
| `Shift + X` | 取り消し線（Strikethrough）切り替え |
| `Shift + >` / `.` | フォントサイズ拡大 |
| `Shift + <` / `,` | フォントサイズ縮小 |
| `Shift + Alt + ArrowRight` / `ArrowLeft` | ノード幅の拡大 / 縮小 |
| `1` - `7` | ノードの色を変更（パレット順） |

## 設定

VS Code の設定（`Ctrl+,` から `"kakidash"` で検索）でマインドマップのレイアウトと見た目をカスタマイズできます。

- **ノード最大幅**: `kakidash.nodeWidth` — ノードの最大幅（px、デフォルト: `300`、`-1` で無制限）
- **キャンバス背景**: `kakidash.style.canvas.background`
- **ルートノード**:
  - `kakidash.style.rootNode.color`
  - `kakidash.style.rootNode.background`
  - `kakidash.style.rootNode.borderStyle`（`solid` | `dashed` | `dotted` | `double` | `none`）
  - `kakidash.style.rootNode.borderWidth`
  - `kakidash.style.rootNode.borderColor`
- **子ノード**:
  - `kakidash.style.childNode.color`
  - `kakidash.style.childNode.background`
  - `kakidash.style.childNode.borderStyle`（`solid` | `dashed` | `dotted` | `double` | `none`）
  - `kakidash.style.childNode.borderWidth`
  - `kakidash.style.childNode.borderColor`
- **コネクション**: `kakidash.style.connection.color`

## 開発

このプロジェクトでは [pnpm](https://pnpm.io/) と [Turbo](https://turbo.build/) を使用しています。

### セットアップ

```bash
pnpm install
```

### ビルド・型チェック・Lint・テスト

```bash
pnpm run turbo:ci
```

各タスクを個別に実行することもできます。

```bash
pnpm run build
pnpm run typecheck
pnpm run lint
pnpm test
```

### パッケージング & VSIX 作成

```bash
pnpm run turbo:package
pnpm run create-vsix
```
