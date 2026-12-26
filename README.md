<p align="center">
  <img src="assets/logo.svg" alt="ASCII/PLAYER logo" width="156" height="156" />
</p>

<h1 align="center">ASCII/PLAYER</h1>

<p align="center">
  <strong>ASCII/PLAYER</strong> is a modern, minimalist Windows desktop media player inspired by Windows Media Player—reimagined entirely in real-time ASCII art. Point it at your local music and video folders to watch movies, clips, and embedded album covers transform live into crisp ASCII visuals, backed by a beat-reactive bottom audio equalizer and smooth native playback controls. Designed in an obsidian black and warm alabaster aesthetic, it stays fast, offline, and distraction-free with full-screen auto-hiding controls, playlists, a play queue, and native Windows media key & trackpad gesture support.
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

### Live Playback Demo

<img src="assets/demo.gif" alt="ASCII/PLAYER live playback demo" width="100%" />

**ASCII/PLAYER** decodes local video and audio natively, samples each frame or embedded album banner on an offscreen canvas, and converts the pixels into colored ASCII art in real time—all while keeping audio playback locked to the native HTML5 `<video>` master clock and driving a beat-reactive equalizer across the bottom playback bar.

```mermaid
flowchart TD
  Src["Local Media Source (Folder / File)"] --> Main["Electron Main Process (electron/main.cjs)"]
  Main -->|"media:// HTTP Range Streaming"| Bridge["IPC Bridge (electron/preload.cjs)"]
  Main -->|"music-metadata + Sidecar Cover Extraction"| Bridge
  Main -->|"JSON Persistence (userData)"| Bridge
  Bridge --> App["React Renderer (src/App.tsx)"]

  App --> VidSrc["HTML5 video / Cover Image"]
  VidSrc --> Sampler["Offscreen Canvas Pixel Sampling"]
  Sampler --> Engine["src/ascii.ts Engine (Luminance, Palette, Bayer Dithering, Sharp Edges)"]
  Engine --> OutCanvas["Main canvas (Real-Time ASCII Output)"]

  App --> WebAudio["Web Audio API AnalyserNode (FFT Spectrum)"]
  WebAudio --> Bins["Logarithmic Bin Mapping + Play/Pause Gravity Decay"]
  Bins --> Bars["Bottom Bar Bars Visualizer"]

  OS["Windows Media Session + Global Media Keys + Touchpad (ctrl + wheel)"] --> App
```

#### Pipeline Explanation

1. **Ingestion & Streaming:** Files are picked via drag-and-drop, file input, or Electron's native folder scanner (`dialog.showOpenDialog`). Electron registers a custom `media://` protocol supporting HTTP `Range` (`206 Partial Content`) requests so scrubbing and seeking large videos stay instantaneous.
2. **Metadata & Cover Art:** During recursive folder scans, `music-metadata` extracts track tags (`title`, `artist`, `album`, `year`, `genre`, `duration`) and embedded cover art as base64 data URLs (with automatic sidecar image fallback). The library index, playlists, recently played list, and settings persist in `userData`.
3. **ASCII Frame Rendering:** The hidden `<video>` element serves as the master clock. Each frame (or music cover image) is drawn to a reusable offscreen sampler canvas, adjusted for brightness/contrast/saturation, optionally edge-enhanced with central-difference gradients and 4×4 Bayer dithering, and painted onto the main `<canvas>` with zero DOM text overhead.
4. **Audio Beat Analysis:** Audio routes through a Web Audio `AnalyserNode` (`fftSize: 256`). Active audible frequency bins are mapped logarithmically across 100% of the bottom bar width with smooth attack while playing and gentle gravity decay to zero when paused.
5. **Playback & Fullscreen UX:** Windows Media Session metadata, global media keys (`MediaPlayPause`, `MediaNextTrack`, `MediaPreviousTrack`, `MediaStop`), and `Ctrl + wheel` pinch-to-zoom density control integrate directly into playback. In maximized/fullscreen mode, the top title bar and bottom controls auto-hide and reveal cleanly on hover or mouse activity.

<br />

---

### Now Playing & ASCII Engine

<img src="assets/screenshot-player.png" alt="Now Playing view with ASCII engine popover" width="100%" />

- **Render Modes:** Switch live without interrupting playback between `Detailed (70)`, `Symbolic`, `Classic`, `Blocks`, `Half-Block`, and `Braille`.
- **Color Palettes:** `TrueColor` (original RGB with gentle dark-scene gamma lift), `Mono`, `CRT Green`, and `Amber`.
- **Performance Controls:** Resolution presets (`Low` 120 cols → `Med` 200 → `High` 320 → `Ultra` 480 → `Auto` uncapped), strict Frame Rate Cap (`24`, `30`, `60`, `Auto` with GPU detection, `Max`), Cell Size (`4–24px`), Brightness, Contrast, Saturation, Sharp Edges, and subtle CSS Glow.
- **Music Mode:** Renders embedded album art or sidecar banners directly through the ASCII engine on a pure, distraction-free viewport with a top-left `←` back arrow to return to your library.

<br />

---

### Music Library

<img src="assets/screenshot-library.png" alt="Music Library view" width="100%" />

- **Windows Media Player–Style Shell:** Navigate cleanly between `Home` (deduplicated Recently Played), `Music library` (`Songs`, `Albums`, `Artists`, `Shuffle and play`, `Sort`, `Genre`), `Video library`, `Play queue`, `Playlists`, and `Settings`.
- **Visual Design:** High-contrast obsidian black (`#09090B`) and warm alabaster cream (`#F4F1EA`) palette layered over a static monochrome ASCII background texture (zero runtime CPU/GPU overhead), hidden native scrollbars, and a seamless borderless sidebar.
- **Library Persistence:** Native folder picker (`dialog.showOpenDialog`), recursive scanning across broad audio/video formats, embedded cover extraction, and instant live search filtering.
