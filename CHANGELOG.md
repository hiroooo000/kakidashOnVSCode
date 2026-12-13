# Changelog

## [0.4.5] - 2026-12-13

### Added
- **Unified VS Code Undo/Redo Integration**: Delegated `kakidash` undo/redo history (`maxHistorySize: 0`) to VS Code's `TextDocument` history, forwarding capture-phase `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, and `Ctrl/Cmd+Y`, serializing undo/redo with pending edits, and restoring selection focus via BFS tree diffing (`reconcileSelection()`).
- **VS Code Native Notifications & Confirmations**: Wired `kakidash` `NotificationHandler` to VS Code notification toasts and modal confirmation dialogs.
- **Real-`kakidash` Integration Test Suite**: Added `src/webview/MindMapApp.integration.test.ts` testing unmocked `kakidash` keyboard shortcuts, clickable icons/buttons, clipboard image/text paste, and Undo/Redo focus restoration.

### Changed
- **Update `kakidash` to `0.4.5`** (from `0.4.1`, including `0.4.3` and `0.4.5` releases):
  - *(`0.4.5`)* Fixed `CommandPalette` mouse click propagation on `<li>`, container, and overlay so clicking items no longer deselects the active node, and isolated pointer/wheel/paste events inside the palette.
  - *(`0.4.3`)* Added differential DOM/SVG rendering, `LayoutEngine` reuse, eliminated double renders, added `notificationHandler` (`en`/`ja`), configurable `maxHistorySize`, dark theme button in `LayoutSwitcher`, JSON data spec & schema, arrow-key center-node focus, `destroy()` cleanup, default `maxNodeWidth` of `300px`, and thumbnail/`imageRef`/Markdown export fixes.
- **Architecture & Toolchain Modernization**:
  - Added strict Discriminated Union messaging (`src/shared/messages.ts`) and deduplicated JSON helpers (`src/shared/jsonUtils.ts`).
  - Extracted `ImageStorageService` and `LegacyMigrator` from `MindMapPanel.ts`, and implemented idempotent `MindMapApp.dispose()`.
  - Added `typecheck` (`tsc --noEmit`), upgraded to ESLint v9 / `typescript-eslint` v8 with `--max-warnings=0`, eliminated duplicate Turbo/webpack test runs, and updated GitHub Actions workflows.
  - Refreshed `README.md`, `README.ja.md`, `docs/architecture.md`, and `docs/architecture_ja.md`.
- **Release Governance**: Added `AGENTS.md` and updated `.agent/workflows/version-up.md` with 3-part SemVer and dual-language CHANGELOG rules.

### Security
- Enforced strict Webview `<meta http-equiv="Content-Security-Policy">` with cryptographic nonces (`crypto.randomBytes`), narrowed `localResourceRoots` to `dist`, escaped inline `KAKIDASH_OPTIONS` script serialization, and added filename traversal validation in `ImageStorageService.saveImages()`.

### Fixed
- Aligned extension behavior with standalone browser `kakidash` (clipboard fallback, `lastSentText` tracking on undo/redo, editing `<textarea>` text color sync, and focus preservation).
- Optimized Undo/resync CPU usage via incremental sidecar image caching and fast-path semantic JSON comparison.
- Safeguarded legacy `.mindmap` migration against overwriting existing `*_copy.mindmap` files and localized migration notices (`en`/`ja`).
- Fixed `import-response` `ArrayBuffer` slicing across non-zero byte offsets and strict `SharedArrayBuffer` typing.

## [0.4.4] - 2026-11-19

### Fixed
- Preserve focus when deleting a node

## [0.4.3] - 2026-07-22

### Changed
- Update kakidash to 0.4.1

## [0.4.2] - 2026-07-13

### Fixed
- Improve text color of node editor in dark mode

## [0.4.1] - 2026-07-07

### Fixed
- Resolve image node compression issue
- Fix node deletion focus loss
- Resolve webpack race condition
- Fix launch config and remove package-lock.json

## [0.4.0] - 2026-04-26

### Added
- Hybrid image storage support (original images are stored as separate files `.img_*.png`)
- Thumbnail optimization (automatically reduce base64 image size for preview)
- New Kakidash APIs: `getImages()`, `gcImages()`, `zoomNode()`

### Changed
- Update kakidash library to v0.4.0

### Fixed
- Prevented image corruption during file saving and synchronization

## [0.0.11] - 2026-03-17

### Added
- Added strikethrough shortcut `s`

### Changed
- Update kakidash to 0.3.2
  - Support strikethrough text style
  - Migrate to pointer events for touch support
  - Improve drag sensitivity with distance-based threshold
  - Fix clipboard paste issues and markdown export dialog
  - Significant architectural refactoring (InteractionOrchestrator, CommandBus, etc.)

## [0.0.10] - 2026-02-22

### Changed
- Update kakidash to 0.2.3

## [0.0.9] - 2026-02-15

### Added
- Use document filename as default export filename

### Changed
- Update kakidash to 0.2.2

### Added
- Implement file import/export functionality using kakidash 0.2.2 FileHandler interface
- Add support for XMind file import
- Add support for PNG, SVG, and Markdown export

## [0.0.8] - 2026-02-12

### Changed
- Update kakidash to 0.2.1

## [0.0.7] - 2026-02-07

### Changed
- Update kakidash to 0.2.0
- Add publish step to release workflow

## [0.0.6] - 2026-02-05

### Changed
- Update kakidash to 0.1.13

## [0.0.5] - 2026-01-29

### Changed
- Update kakidash to 0.1.2
## [0.0.4] - 2026-01-26

### Changed
- Update kakidash to 0.1.0
- Migrate to pnpm and turbo repository structure
- Update devcontainer configuration

### Fixed
- Fix pnpm-lock.yaml mismatch issues
