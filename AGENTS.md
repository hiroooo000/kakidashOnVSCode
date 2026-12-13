# Repository Guidelines (`kakidashOnVSCode`)

## 1. Versioning Policy

Because this extension is packaged with `@vscode/vsce` and published to the Visual Studio Marketplace (`.github/workflows/release.yml`), `"version"` in `package.json` MUST adhere to the following rules:

1. **Strict 3-part SemVer (`MAJOR.MINOR.PATCH`)**:
   - Use only three non-negative integer components (`MAJOR.MINOR.PATCH`, e.g., `0.4.5`).
   - Do **not** use 4-segment versions (`0.4.5.1`), letter suffixes (`0.4.5a`), pre-release tags (`-1`), or build metadata (`+1`), as `vsce package` / Visual Studio Marketplace reject or fail to distinguish them.
2. **Relation to Bundled `kakidash` Library Version**:
   - The extension version tracks and moves forward from the bundled `kakidash` library version under standard 3-part SemVer:
     - When upgrading `kakidash` (e.g., to `0.4.5`), align the extension version with or advance beyond that library version under 3-part SemVer (so `version >= kakidash` or strictly higher than the previous extension release).
     - When releasing extension-only changes without upgrading `kakidash`, increment `PATCH` (or `MINOR` for larger extension features).
   - Always keep the bundled `kakidash` version explicitly documented in `CHANGELOG.md`, `CHANGELOG_ja.md`, `README.md`, `README.ja.md`, `docs/architecture.md`, and `docs/architecture_ja.md`.

## 2. CHANGELOG Policy

1. **Dual-Language Updates**:
   - Every release MUST update **both** `CHANGELOG.md` (English) and `CHANGELOG_ja.md` (Japanese).
2. **Include Upstream `kakidash` Library Changes**:
   - Whenever the bundled `kakidash` dependency is upgraded (or unreleased `kakidash` changes are included for the first time in an extension release), both `CHANGELOG.md` and `CHANGELOG_ja.md` MUST explicitly describe the **upstream `kakidash` changes** (new features, performance improvements, bug fixes) alongside the extension's own changes.

## 3. Release Verification Workflow

Follow `.agent/workflows/version-up.md` when preparing a release, and verify both `pnpm run turbo:ci` and `pnpm run create-vsix` pass before creating a release PR.
