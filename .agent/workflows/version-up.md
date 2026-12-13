---
description: Perform version bump and release preparation
---

// turbo-all
1. **Cleanup and Update Environment**
   Ensure the working tree is clean with `git status`, then switch to `main` and pull the latest changes using `git checkout main && git pull --ff-only origin main`.

2. **Create Release Branch**
   Determine the new version following `AGENTS.md`:
   - Strict 3-part SemVer (`MAJOR.MINOR.PATCH`) required by `@vscode/vsce` and Visual Studio Marketplace.
   - Align/advance with bundled `kakidash` updates or increment `PATCH` / `MINOR` for extension-only releases.
   Confirm with the user and run `git checkout -b release/v[VERSION]`.

3. **Upgrade `kakidash` (if applicable) and Bump Version**
   - If upgrading `kakidash`, run `pnpm add -E kakidash@[KAKIDASH_VERSION]`.
   - Update `"version"` in `package.json` to `[VERSION]`.
   - Keep `kakidash` version references synchronized in `README.md`, `README.ja.md`, `docs/architecture.md`, and `docs/architecture_ja.md`.

4. **Update CHANGELOG**
   Update **both** `CHANGELOG.md` (English) and `CHANGELOG_ja.md` (Japanese) per `AGENTS.md`:
   - Document extension changes (Added, Changed, Fixed, etc.).
   - When `kakidash` is upgraded, explicitly include upstream `kakidash` library changes as well.

5. **Sync Lockfile and Verify Quality & Packaging**
   - Verify lockfile integrity with `CI=true pnpm install --frozen-lockfile`.
   - Execute `pnpm run turbo:ci` (`build`, `typecheck`, `lint`, `test`) and verify 0 errors and 0 warnings.
   - Execute `pnpm run create-vsix` to confirm `.vsix` packaging succeeds (do not commit generated `.vsix` files).

6. **Commit, Push, and Create Release PR**
   Commit with an English message (`chore: release v[VERSION]`), push `release/v[VERSION]` to `origin`, and open a PR targeting `main`.
   Merging into `main` triggers `.github/workflows/release.yml`, which creates the `v[VERSION]` tag, publishes the GitHub Release, and publishes to Visual Studio Marketplace.
