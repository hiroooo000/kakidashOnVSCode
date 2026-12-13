# Kakidash VSCode Extension

Mindmap viewer and editor for VS Code using [kakidash](https://github.com/hiroooo000/kakidash) (`0.4.3`).

- [日本語版 README](README.ja.md)

## Features

- View and edit `.mm` and `.mindmap` files in a VS Code Custom Editor.
- Keyboard-driven mindmap editing powered by `kakidash`, including command palette (`m`), node folding (`f`), node styling, and icons.
- Hybrid image support: clipboard image paste, sidecar `<filename>_images/` storage, full-resolution image zoom, and automatic cleanup of unused images on save.
- Unified Undo/Redo history integrated with VS Code's `TextDocument` (`Ctrl/Cmd + Z`, `Ctrl/Cmd + Shift + Z`, `Ctrl/Cmd + Y`).
- Import (XMind `.xmind`) and Export (PNG, SVG, Markdown) via the Command Palette (`m`).
- Safe automatic migration for legacy `.mindmap` files (preserves original file and avoids overwriting existing copies).

## Architecture

Details of the software architecture can be found here:
- [English](docs/architecture.md)
- [Japanese](docs/architecture_ja.md)

## Shortcuts

### General
| Key | Description |
| --- | --- |
| `m` | Open Command Palette (Search, Icons, Import, Export) |
| `Arrow Keys` / `h` `j` `k` `l` | Navigate between nodes |
| `F2` / `DblClick` / `Space` / `i` | Start editing node (`Space` triggers zoom if image) |
| `Enter` | Add sibling node (below) |
| `Shift + Enter` | Add sibling node (above) |
| `Tab` / `a` | Add child node |
| `Shift + Tab` / `Shift + A` | Insert parent node |
| `Delete` / `Backspace` / `d` | Delete node |
| `Ctrl/Cmd + Z` | Undo (synced with VS Code) |
| `Ctrl/Cmd + Shift + Z` / `Ctrl/Cmd + Y` | Redo (synced with VS Code) |
| `Ctrl/Cmd + C` | Copy |
| `Ctrl/Cmd + X` | Cut |
| `Ctrl/Cmd + V` | Paste (Text or Images) |
| `f` | Toggle fold / unfold |
| `[` / `]` / `:` | Zoom in / Zoom out / Reset zoom |
| `Drag` (Canvas) | Pan screen |
| `Wheel` | Vertical scroll (Pan) |
| `Shift + Wheel` | Horizontal scroll (Pan) |
| `Ctrl/Cmd + Wheel` | Zoom in/out |

### Editing (Text Input)
| Key | Description |
| --- | --- |
| `Enter` | Confirm edit |
| `Shift + Enter` | New line |
| `Esc` | Cancel edit |

### Styling (Node Selected)
| Key | Description |
| --- | --- |
| `Shift + B` | Toggle Bold |
| `Shift + I` | Toggle Italic |
| `Shift + X` | Toggle Strikethrough |
| `Shift + >` / `.` | Increase font size |
| `Shift + <` / `,` | Decrease font size |
| `Shift + Alt + ArrowRight` / `ArrowLeft` | Increase / decrease node width |
| `1` - `7` | Change node color (Palette order) |

## Configuration

You can customize the mindmap layout and appearance via VS Code settings (`Ctrl+,` and search for `"kakidash"`):

- **Node Width**: `kakidash.nodeWidth` — Maximum width of nodes in pixels (default: `300`, set to `-1` for unlimited width).
- **Canvas Background**: `kakidash.style.canvas.background`
- **Root Node**:
  - `kakidash.style.rootNode.color`
  - `kakidash.style.rootNode.background`
  - `kakidash.style.rootNode.borderStyle` (`solid` | `dashed` | `dotted` | `double` | `none`)
  - `kakidash.style.rootNode.borderWidth`
  - `kakidash.style.rootNode.borderColor`
- **Child Node**:
  - `kakidash.style.childNode.color`
  - `kakidash.style.childNode.background`
  - `kakidash.style.childNode.borderStyle` (`solid` | `dashed` | `dotted` | `double` | `none`)
  - `kakidash.style.childNode.borderWidth`
  - `kakidash.style.childNode.borderColor`
- **Connection**: `kakidash.style.connection.color`

## Development

This project uses [pnpm](https://pnpm.io/) and [Turbo](https://turbo.build/).

### Setup

```bash
pnpm install
```

### Build, Typecheck, Lint, & Test

```bash
pnpm run turbo:ci
```

Individual tasks can also be run separately:

```bash
pnpm run build
pnpm run typecheck
pnpm run lint
pnpm test
```

### Package & VSIX

```bash
pnpm run turbo:package
pnpm run create-vsix
```
