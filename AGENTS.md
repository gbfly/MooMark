# Repository Guidelines

## Project Structure & Module Organization
This is a pure frontend static web app built with React, TypeScript, and Vite, deployed to Cloudflare Pages. Application code lives in `src/`: the entry point is `src/main.tsx`, the main UI and state live in `src/App.tsx`, shared types in `src/workspace-types.ts`, styling in `src/index.css` and `src/App.css`, and Canvas 2D watermarking logic plus tests in `src/lib/`. Static assets and Cloudflare Pages headers live in `public/`. Production builds are emitted to `dist/`.

## Build, Test, and Development Commands
Use `pnpm` for all tasks.

- `pnpm dev`: starts the Vite dev server.
- `pnpm build`: runs TypeScript project references compilation and builds static assets into `dist/`.
- `pnpm preview`: serves the production build locally for manual verification.
- `pnpm lint`: runs ESLint across TypeScript/TSX sources.
- `pnpm test`: runs Vitest once in CI mode.

## Deployment (Cloudflare Pages)
- Framework preset: `Vite`
- Build command: `pnpm build`
- Build output directory: `dist`
- Keep `public/_headers` minimal and valid for Cloudflare Pages static hosting.

## Coding Style & Naming Conventions
TypeScript uses 2-space indentation, ES modules, and React function components. Keep component files in PascalCase (`App.tsx`) and helpers in camelCase (`watermark.ts`). Prefer keeping the runtime dependency footprint minimal and processing all image data strictly in the browser without uploading user files.

## Testing Guidelines
Place unit tests next to the module under test as `*.test.ts` or `*.test.tsx`. Cover watermarking geometry, file-name deduplication, MIME inference, and format validation helpers in `src/lib/watermark.test.ts`. Run `pnpm lint`, `pnpm test`, and `pnpm build` before finalizing changes.

## Commit & Pull Request Guidelines
Use short imperative commit subjects under 72 characters (for example, `Add paste support for screenshots`) and scope each commit to one change. PRs should include a brief summary, manual test notes, and screenshots for UI changes.

## Security & Privacy Notes
- All watermarking and export operations must remain client-side; never add external image upload endpoints or third-party tracking scripts.
- Do not hardcode machine-specific paths, secrets, or sample files.
