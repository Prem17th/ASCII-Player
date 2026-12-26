<p align="center">
  <img src="assets/logo.svg" alt="ASCII/PLAYER logo" width="96" height="96" />
</p>

<h1 align="center">ASCII/PLAYER</h1>

<p align="center">
  A Windows Media Player–style desktop player that renders videos and music cover art as real-time ASCII art with beat-reactive audio bars.
</p>

---

## What it does

- Plays local **videos** and **music** in a high-contrast obsidian (`#09090B`) & warm alabaster (`#F4F1EA`) desktop shell.
- Converts video frames and embedded album art into live ASCII art with audio sync.
- Renders a full-width, beat-reactive **Bars** ASCII equalizer behind the bottom playback bar with smooth pause/play decay.
- Organizes your local **Music library**, **Video library**, **Play queue**, **Playlists**, and **Recently played** list.

## How it works

- **Desktop shell:** Electron + React + Vite + Tailwind CSS v4 (`electron/main.cjs`, `src/App.tsx`).
- **ASCII engine (`src/ascii.ts`):** GPU-friendly Canvas2D renderer supporting `Detailed (70-char)`, `Symbolic`, `Classic`, `Blocks`, `Half-Block`, and `Braille` modes, color palettes (`TrueColor`, `Mono`, `CRT Green`, `Amber`), resolution presets (`Low` to `Auto`), FPS caps, Bayer dithering, and directional sharp-edge detection.
- **Audio visualizer (`src/visualizer.ts`):** Web Audio API `AnalyserNode` with logarithmic frequency mapping across the active audible range.
- **Library & metadata:** Recursive folder scanning, local JSON persistence under `userData`, HTTP Range streaming via `media://`, and embedded/sidecar cover art via `music-metadata`.
- **Windows integration:** Media Session flyout metadata, global media keys (`MediaPlayPause`, `MediaNextTrack`, `MediaPreviousTrack`, `MediaStop`), auto-hiding title bar (maximized/fullscreen), and `Ctrl + wheel` pinch-to-zoom density control.

## How to install

1. Download **`ASCII Player Setup 0.1.0.exe`** (or the portable `.exe`) from the **Releases** tab.
   > Because the installer is unsigned, Windows SmartScreen may show **"Windows protected your PC"**. Click **More info → Run anyway** to launch.
2. Or build from source:
   ```bash
   npm install
   npm run dist
   ```
   The compiled installers appear in `dist/`.

## Demonstration

![ASCII/PLAYER Demo](assets/demo.gif)

Watch the high-res video: [assets/demo.mp4](assets/demo.mp4)

### Now Playing & ASCII Engine

![Now Playing view with ASCII engine popover](assets/screenshot-player.png)

Real-time ASCII rendering with the floating **ASCII engine** popover (`Detailed`, `Symbolic`, `Classic`, `Blocks`, `Half-Block`, `Braille`), color palettes, resolution presets, FPS caps, and beat-reactive bottom bar.

### Music Library

![Music Library view](assets/screenshot-library.png)

Windows Media Player–style library shell with live search, local folder scanning, sorting/genre filtering, static monochrome ASCII background, and persistent playback controls.
