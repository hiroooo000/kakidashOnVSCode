# Kakidash VS Code Extension Architecture

## 1. Architecture Overview

This extension is built as a **Custom Editor** for VS Code (`kakidash.mindmap`), integrating the `kakidash` (`0.4.5`) library to visualize and edit mind maps. The architecture enforces a strict separation between the **Extension Host** (Node.js environment) and the **Webview** (sandboxed Chromium environment), connected through a strongly typed message protocol.

### 1.1 Architecture Diagram

```mermaid
graph TD
    subgraph ExtensionHost["Extension Host (Node.js)"]
        Extension["extension.ts"]
        Panel["MindMapPanel"]
        ImgService["ImageStorageService"]
        Migrator["LegacyMigrator"]
        Config["Configuration"]
        Nonce["getNonce"]
        FileSystem["VS Code FileSystem & Commands"]
    end

    subgraph Shared["Shared Contracts (Compile-Time / Pure Utils)"]
        Messages["messages.ts (Typed Protocol)"]
        JsonUtils["jsonUtils.ts (Semantic JSON Diff)"]
    end

    subgraph Webview["Webview (Browser)"]
        Main["main.ts"]
        App["MindMapApp"]
        Kakidash["Kakidash Library (0.4.5)"]
    end

    Extension -->|"Registers"| Panel
    Panel -->|"Uses"| ImgService
    Panel -->|"Uses"| Migrator
    Panel -->|"Uses"| Config
    Panel -->|"Uses"| Nonce
    Panel -->|"Initializes HTML + CSP"| Main
    Panel <-->|"Typed PostMessage"| Main
    Panel -->|"Reads/Writes"| FileSystem
    ImgService -->|"Sidecar Images I/O"| FileSystem
    Migrator -->|"Migrated Copy"| ImgService

    Panel -.->|"Uses Types/Utils"| Shared
    Main -.->|"Uses Guards"| Shared
    App -.->|"Uses Types/Utils"| Shared

    Main -->|"Instantiates & Disposes"| App
    App -->|"Wraps"| Kakidash
```

### 1.2 Separation of Concerns

- **Extension Host** (`extension.js`): Handles custom editor lifecycle, `TextDocument` synchronization, file I/O (`_images` sidecar directory, legacy migration, import/export dialogs), VS Code notifications/confirmations, and configuration reading. It references `kakidash` using TypeScript `import type` only so the browser library is never bundled into the Node host output.
- **Shared** (`src/shared/`): Holds discriminated union message types, runtime type guards, and semantic JSON equality helpers shared by both host and webview.
- **Webview** (`webview.js`): Hosts `kakidash` inside a strict CSP Webview, forwards edits/undo/redo/clipboard/file/notification operations via `WebviewApi`, restores selection across VS Code updates, and cleans up resources via `dispose()`.

## 2. Directory Structure

```
src/
├── extension.ts                         # Extension entry point (registers MindMapPanel)
├── Configuration.ts                     # Reads kakidash.style.* settings into MindMapStyles
├── Configuration.test.ts                # Unit tests for Configuration
├── shared/                              # Code shared between Extension Host and Webview
│   ├── messages.ts                      # Typed message unions, WebviewApi, and type guards
│   ├── messages.test.ts                 # Unit tests for message type guards
│   ├── jsonUtils.ts                     # CRLF-aware & fast-path semantic JSON comparison
│   └── jsonUtils.test.ts                # Unit tests for jsonUtils
├── panels/                              # Code running in the Extension Host
│   ├── MindMapPanel.ts                  # CustomTextEditorProvider & typed message coordinator
│   ├── MindMapPanel.test.ts             # Unit tests for MindMapPanel
│   ├── ImageStorageService.ts           # Sidecar <name>_images/ read/write/validation/cleanup
│   ├── ImageStorageService.test.ts      # Unit tests for ImageStorageService
│   ├── LegacyMigrator.ts                # Safe non-overwriting legacy format migration
│   ├── LegacyMigrator.test.ts           # Unit tests for LegacyMigrator
│   ├── getNonce.ts                      # Cryptographically secure nonce generator
│   └── getNonce.test.ts                 # Unit tests for getNonce
└── webview/                             # Code running in the Webview
    ├── main.ts                          # Webview entry point & unload disposal
    ├── MindMapApp.ts                    # Bridge between Webview, VS Code API, and Kakidash
    ├── MindMapApp.test.ts               # Unit tests (mocked Kakidash)
    └── MindMapApp.integration.test.ts   # Integration tests (real Kakidash on jsdom)
```

## 3. Component Details

### 3.1 Extension Host Components

- **`MindMapPanel` (`src/panels/MindMapPanel.ts`)**: Implements `vscode.CustomTextEditorProvider` with `retainContextWhenHidden: true`.
  - `resolveCustomTextEditor`: Runs legacy migration checks, restricts `localResourceRoots` to `dist`, renders hardened HTML (`getHtmlForWebview`), synchronizes `TextDocument` changes (serializing edits via `editQueue` and suppressing echoes), and routes typed `WebviewToHostMessage` events.
  - `getHtmlForWebview`: Generates the Webview HTML with strict Content Security Policy, cryptographic nonce, sanitized `nodeWidth`, script-escaped `KAKIDASH_OPTIONS`, and VS Code UI `locale`.
  - `updateWebview` / `updateSettings`: Sends incremental sidecar images, document text, and configuration updates to the Webview.
  - `handleImportRequest` / `handleExportRequest`: Bridges XMind `.xmind` imports and PNG/SVG/Markdown exports to `vscode.window` file dialogs and `vscode.workspace.fs`.
  - `handleNotify` / `handleConfirmRequest`: Maps `kakidash` `NotificationHandler` calls to `vscode.window.showInformationMessage` / `showWarningMessage` / `showErrorMessage` and modal confirmation prompts.
- **`ImageStorageService` (`src/panels/ImageStorageService.ts`)**: Manages `<documentName>_images/` sidecar storage. Validates filenames with `isSafeImageFileName()` to block path traversal, caches known disk/webview refs to avoid redundant I/O, maps image extensions to MIME types, and removes unreferenced images on `onDidSaveTextDocument` via `cleanupUnusedImages()`.
- **`LegacyMigrator` (`src/panels/LegacyMigrator.ts`)**: Detects legacy files missing the `nodeData` wrapper or containing embedded base64 `image` properties, extracts images into the sidecar directory, creates a uniquely named copy (`_copy.mindmap`, `_copy_2.mindmap`, ...) to avoid overwriting existing files, and displays a localized (`en`/`ja`) notification before opening the copy.
- **`Configuration` (`src/Configuration.ts`)**: Converts VS Code `kakidash.style.*` settings into typed `ResolvedMindMapStyles`.
- **`getNonce` (`src/panels/getNonce.ts`)**: Uses Node's `crypto.randomBytes(16).toString('hex')` to produce 128-bit CSP nonces.

### 3.2 Webview Components

- **`main.ts` (`src/webview/main.ts`)**: Acquires `acquireVsCodeApi()`, mounts `MindMapApp` with `window.KAKIDASH_OPTIONS`, dispatches typed host messages (`update`, `settings`), emits `client:ready`, and invokes `app.dispose()` on `unload`.
- **`MindMapApp` (`src/webview/MindMapApp.ts`)**:
  - Instantiates `Kakidash` with `maxHistorySize: 0` (delegating Undo/Redo to VS Code), `FileHandler`, `NotificationHandler`, and in-memory `getImage` lookup.
  - Queues `model:change` reads via `queueMicrotask` (`flushPendingChange`) so synchronous follow-up selection calls settle first, sanitizes stale deleted IDs (`sanitizeSelection`), and filters `images` to currently referenced `imageRef`s.
  - Captures `Ctrl/Cmd + Z`, `Ctrl/Cmd + Shift + Z`, and `Ctrl/Cmd + Y` in capture phase (unless an input/textarea/dialog is active) to forward `request-undo` / `request-redo` cleanly to VS Code.
  - Reconciles node focus (`reconcileSelection`) using a lightweight BFS tree diff (`collectBfsTreeInfo` + `getNodeSignature`) on external updates / Undo / Redo.
  - Installs a `navigator.clipboard.writeText` fallback forwarding to `clipboard-write`, and synchronizes editing `<textarea>` color with the active node.
  - Implements idempotent `dispose()` to remove window/container event listeners, cancel tracked timers, resolve pending import/confirm requests, and call `board.destroy()`.

## 4. Key Data Flows

### 4.1 Opening a File & Handshake

```mermaid
sequenceDiagram
    participant VSCode as VS Code Core
    participant Panel as MindMapPanel
    participant Migrator as LegacyMigrator
    participant Webview as Webview (main / MindMapApp)
    participant Kakidash

    VSCode->>Panel: resolveCustomTextEditor(document)
    Panel->>Migrator: checkAndMigrateLegacyFormat(document)
    Panel->>VSCode: Set HTML with CSP, nonce, and KAKIDASH_OPTIONS
    VSCode->>Webview: Execute dist/webview.js
    Webview->>Kakidash: new Kakidash(container, options)
    Webview->>Panel: postMessage({ type: "client:ready" })
    Panel->>Webview: postMessage({ type: "settings", nodeWidth, customStyles })
    Panel->>Webview: postMessage({ type: "update", text, images })
    Webview->>Kakidash: loadData(data)
```

### 4.2 Editing, Saving, & Sidecar Image Cleanup

```mermaid
sequenceDiagram
    participant User
    participant Kakidash
    participant App as MindMapApp
    participant Panel as MindMapPanel
    participant Storage as ImageStorageService
    participant Doc as VS Code Document

    User->>Kakidash: Edit or Paste Image
    Kakidash->>App: Event "model:change"
    App->>App: flushPendingChange() + sanitizeSelection()
    App->>Panel: postMessage({ type: "change", text, images })
    Panel->>Doc: editQueue -> applyEdit(WorkspaceEdit)
    Panel->>Storage: saveImages(document.uri, images)
    User->>VSCode: Save (Ctrl+S)
    VSCode->>Panel: onDidSaveTextDocument
    Panel->>Storage: cleanupUnusedImages(document)
```

### 4.3 Unified VS Code Undo/Redo & Focus Restoration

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
    App->>App: reconcileSelection() BFS diff & loadData()
```

## 5. Security & Robustness

- **Strict Webview CSP**: Inline `<meta http-equiv="Content-Security-Policy">` enforces `default-src 'none'`, `script-src 'nonce-<hex>'`, `style-src cspSource 'unsafe-inline'`, `img-src cspSource data: blob:`, and `font-src cspSource`.
- **Minimal Resource Exposure**: `localResourceRoots` is restricted to `dist` only.
- **Inline Script Escaping**: `serializeForInlineScript()` escapes `<`, `>`, `&`, `\u2028`, and `\u2029` when embedding `window.KAKIDASH_OPTIONS`, and validates `nodeWidth` with `Number.isFinite`.
- **Path Traversal Prevention**: `ImageStorageService.isSafeImageFileName()` rejects slashes, backslashes, null bytes, `.`/`..`, and any path escaping `<name>_images/`.

## 6. Testing & CI Toolchain

- **Build**: Dual-target `webpack` (`dist/extension.js` for Node, `dist/webview.js` for browser).
- **Typecheck**: `pnpm run typecheck` (`tsc --noEmit`) covers all `src/**/*.ts` including unit and integration tests.
- **Lint**: `pnpm run lint` uses ESLint v9 Flat Config (`eslint.config.mjs`) + `typescript-eslint` v8 with `--max-warnings=0`.
- **Tests**: `pnpm test` runs 9 Jest (`jsdom`) suites (88 tests), including unit tests for host/shared/webview modules and unmocked `kakidash` integration tests (`MindMapApp.integration.test.ts`).
- **CI Pipeline**: `pnpm run turbo:ci` executes `build`, `typecheck`, `lint`, and `test` via Turbo in GitHub Actions (`.github/workflows/ci.yml`).
