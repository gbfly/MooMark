# Watermarker

Watermarker is a Windows desktop app for adding tiled text watermarks to `PNG`, `JPG`, and `JPEG` images. It provides live preview, batch export, and a packaged Win11 installer built with Tauri.

## Features

- Select one or more images and preview the current watermark effect.
- Apply tiled text watermarks with adjustable text, size, opacity, color, and angle.
- Export processed images to a new folder without overwriting originals.
- Package the app as a Windows installer that can be launched from the Start menu after installation.

## Development

Install dependencies:

```powershell
pnpm install
```

Run the desktop app in development mode:

```powershell
pnpm tauri dev
```

Run checks:

```powershell
pnpm lint
pnpm test
pnpm build
```

## Build A Win11 App

Create a Windows installer:

```powershell
pnpm build:win
```

Tauri will generate Windows bundle artifacts under:

```text
src-tauri\target\release\bundle\
```

This project is configured to build:

- `NSIS` installer
- `MSI` installer

After installing on Windows 11, the app can be launched by double-clicking the desktop shortcut if created during install, or by opening `Start` and searching for `Watermarker`.

## Notes

- The app is currently unsigned, so Windows SmartScreen may show a warning before installation.
- The default application identifier is `com.liuhch.watermarker`.
- If you change the app name or identifier later, Windows may treat it as a different installed application.
