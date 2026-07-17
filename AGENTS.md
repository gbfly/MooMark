# Repository Guidelines

## Project Structure & Module Organization
The app is split between a React frontend and a Tauri shell. Frontend code lives in `src/` with the entry point in `src/main.tsx`, the main UI in `src/App.tsx`, and styles in `src/*.css`. Static web assets live in `public/` and `src/assets/`. Native desktop code lives in `src-tauri/`: Rust sources are in `src-tauri/src/`, app capabilities in `src-tauri/capabilities/`, icons in `src-tauri/icons/`, and desktop config in `src-tauri/tauri.conf.json`. Release bundles are emitted under `src-tauri/target/release/bundle/`, and the curated portable distribution folder lives in `portable/`.

## Build, Test, and Development Commands
Use `pnpm` for JavaScript tasks.

- `pnpm dev`: starts the Vite dev server.
- `pnpm tauri dev`: runs the desktop app with the frontend at `http://localhost:1420`.
- `pnpm build`: runs TypeScript compilation and builds the frontend into `dist/`.
- `pnpm tauri build`: creates a desktop bundle using the Tauri config.
- `pnpm lint`: runs ESLint across the repo.
- `pnpm test`: runs Vitest once in CI mode.

Windows packaging notes:

- Building Windows binaries requires both the Rust toolchain and `Visual Studio C++ Build Tools` with the Desktop C++ workload.
- If Rust resolves `link.exe` to `C:\Program Files\Git\usr\bin\link.exe`, run builds from a Visual Studio Developer Command Prompt or otherwise force the MSVC linker; the Git `link.exe` will break Tauri/Rust builds.
- The source artwork for the desktop app icon is `src-tauri/app-icon.svg`; regenerate platform icon assets with `pnpm tauri icon src-tauri/app-icon.svg -o src-tauri/icons` after changing it.
- Keep `src-tauri/app-icon.svg` and generated files under `src-tauri/icons/` in sync; do not hand-edit the generated PNG, ICO, ICNS, Android, or iOS icon outputs.
- The main release executable is `src-tauri/target/release/watermarker.exe`.
- Installer outputs are `src-tauri/target/release/bundle/nsis/Watermarker_0.1.3_x64-setup.exe` and `src-tauri/target/release/bundle/msi/Watermarker_0.1.3_x64_en-US.msi`.
- The prepared portable package is `portable/Watermarker-0.1.3-portable/`, with a zip at `portable/Watermarker-0.1.3-portable.zip`; after a fresh build, update it by copying `src-tauri/target/release/watermarker.exe` into the portable folder and recompressing the zip.

## Coding Style & Naming Conventions
TypeScript uses 2-space indentation, ES modules, and React function components. Keep component files in PascalCase (`App.tsx`), hooks and helpers in camelCase, and prefer colocating CSS with the component entry point when the styling is component-specific. Rust code in `src-tauri/src/` should follow `rustfmt` defaults and snake_case naming. Linting is defined in `eslint.config.js`; run `pnpm lint` before opening a PR.

## Testing Guidelines
Vitest is configured via the `pnpm test` script, but frontend coverage is still sparse. Add frontend tests beside the unit under test as `*.test.ts` or `*.test.tsx`. For Rust logic, add `#[cfg(test)]` modules in `src-tauri/src/` and run `cargo test` from `src-tauri/` when native behavior changes. Cover file-system access, dialog flows, and watermarking export behavior before merging.

Test execution notes:

- If `pnpm lint` trips over generated files under `src-tauri/target/`, clean the target directory or adjust the lint target before relying on the result.
- On locked-down shells, `pnpm test` can fail because Vite/esbuild cannot spawn subprocesses; rerun in a normal local shell before treating that as a code regression.

## Commit & Pull Request Guidelines
Git history is not available in this workspace, so follow a simple imperative style for commit subjects such as `Add export path validation`. Keep subjects under 72 characters and scope each commit to one change. PRs should include a short description, manual test notes, linked issue references when applicable, and screenshots or recordings for UI changes.

## Security & Configuration Tips
Do not hardcode machine-specific paths, secrets, or sample files. Review `src-tauri/capabilities/default.json` and `src-tauri/tauri.conf.json` when expanding file-system or dialog access, because Tauri permissions are part of the app's security boundary.

- Avoid using `@tauri-apps/plugin-fs` from the frontend to write arbitrary user-selected export paths unless the capability scope explicitly allows them.
- For user-chosen export folders, prefer a Rust `#[tauri::command]` that writes files on the backend side. This avoids `plugin:fs|write_file not allowed by ACL` failures in the portable build.
