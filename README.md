# Watermarker

Watermarker is a Windows desktop app for adding tiled text watermarks to `PNG`, `JPG`, and `JPEG` images. It provides live preview, batch export, and packaged Windows installers built with Tauri.

Current version: **0.1.3**

## Features

- Select one or more images and preview the current watermark effect.
- Apply tiled text watermarks with adjustable text, size, opacity, color, and angle.
- Export processed images to a new folder without overwriting originals.
- Package the app as a Windows installer that can be launched from the Start menu after installation.
- Ship a portable folder/zip that runs without installation.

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

## Build A Windows App

Create Windows installers:

```powershell
pnpm build:win
```

> If the shell injects `CI=1` and `tauri build` rejects it, clear `CI` first, for example:
>
> ```powershell
> $env:CI=$null; pnpm tauri build
> ```

Tauri will generate Windows bundle artifacts under:

```text
src-tauri\target\release\bundle\
```

This project is configured to build:

- `NSIS` installer
- `MSI` installer

### Current 0.1.3 artifacts

| Package | Path |
|---|---|
| Main executable | `src-tauri\target\release\watermarker.exe` |
| NSIS installer | `src-tauri\target\release\bundle\nsis\Watermarker_0.1.3_x64-setup.exe` |
| MSI installer | `src-tauri\target\release\bundle\msi\Watermarker_0.1.3_x64_en-US.msi` |
| Portable folder | `portable\Watermarker-0.1.3-portable\` |
| Portable zip | `portable\Watermarker-0.1.3-portable.zip` |

After installing on Windows 11, the app can be launched by double-clicking the desktop shortcut if created during install, or by opening `Start` and searching for `Watermarker`.

### Portable package

After a release build, refresh the portable package:

```powershell
New-Item -ItemType Directory -Force portable\Watermarker-0.1.3-portable | Out-Null
Copy-Item src-tauri\target\release\watermarker.exe portable\Watermarker-0.1.3-portable\watermarker.exe -Force
Copy-Item portable\Watermarker-0.1.2-portable\README.txt portable\Watermarker-0.1.3-portable\README.txt -Force
# or keep the existing README.txt in the portable folder
tar -a -c -f portable\Watermarker-0.1.3-portable.zip -C portable\Watermarker-0.1.3-portable .
```

Run the portable app by opening `portable\Watermarker-0.1.3-portable\watermarker.exe`.

## Notes

- The app is currently unsigned, so Windows SmartScreen may show a warning before installation.
- The default application identifier is `com.liuhch.watermarker`.
- If you change the app name or identifier later, Windows may treat it as a different installed application.
- Portable builds still require Microsoft Edge WebView2 Runtime on the target machine.
- User-selected export folders are written through a Rust command (`save_exported_image`) rather than unrestricted frontend filesystem writes.
