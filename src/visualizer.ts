import type { ColorMode } from './ascii';
import type { VisualizerMode } from './types';

function colorForLevel(level: number, colorMode: ColorMode, accent: string): string {
  if (colorMode === 'crt') {
    const g = Math.round(90 + level * 165);
    return `rgb(${Math.round(level * 60)},${g},${Math.round(level * 85)})`;
  }
  if (colorMode === 'amber') {
    return `rgb(${Math.round(120 + level * 130)},${Math.round(90 + level * 120)},${Math.round(50 + level * 90)})`;
  }
  if (colorMode === 'mono') {
    const v = Math.round(110 + level * 145);
    return `rgb(${v},${v},${v})`;
  }
  return accent;
}

const NOTE_ART = [
  '          ▄▄███████████▄▄          ',
  '          ████████████████         ',
  '          ████▀▀▀▀▀▀▀█████         ',
  '          ████       █████         ',
  '          ████       █████         ',
  '          ████       █████         ',
  '          ████       █████         ',
  '       ▄▄▄████    ▄▄▄█████         ',
  '     █████████  ██████████         ',
  '     █████████  ██████████         ',
  '      ▀▀▀▀▀▀▀    ▀▀▀▀▀▀▀▀          ',
];

export function renderAsciiMusicFallback(canvas: HTMLCanvasElement, accent: string) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const tw = Math.max(1, Math.floor(w * dpr));
  const th = Math.max(1, Math.floor(h * dpr));
  if (canvas.width !== tw || canvas.height !== th) {
    canvas.width = tw;
    canvas.height = th;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#09090B';
  ctx.fillRect(0, 0, w, h);

  const fontSize = Math.max(12, Math.min(26, Math.floor(Math.min(w, h) / 24)));
  const lineH = fontSize * 1.15;
  const startY = (h - NOTE_ART.length * lineH) / 2;

  ctx.font = `${fontSize}px ui-monospace, "Cascadia Mono", Consolas, monospace`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  ctx.fillStyle = accent;

  for (let i = 0; i < NOTE_ART.length; i++) {
    ctx.fillText(NOTE_ART[i], w / 2, startY + i * lineH);
  }
  ctx.textAlign = 'start';
}

export interface BarState {
  levels: Float32Array;
  peaks: Float32Array;
}

export function renderBarsBackground(
  canvas: HTMLCanvasElement,
  freqData: Uint8Array,
  colorMode: ColorMode,
  accent: string,
  isPlaying: boolean,
  state: BarState
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const tw = Math.max(1, Math.floor(w * dpr));
  const th = Math.max(1, Math.floor(h * dpr));
  if (canvas.width !== tw || canvas.height !== th) {
    canvas.width = tw;
    canvas.height = th;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const cellH = 10;
  const cellW = 7;
  const cols = Math.max(24, Math.floor(w / cellW));
  const rows = Math.max(4, Math.floor(h / cellH));

  if (state.levels.length !== cols) {
    state.levels = new Float32Array(cols);
    state.peaks = new Float32Array(cols);
  }

  ctx.font = `${cellH}px ui-monospace, "Cascadia Mono", Consolas, monospace`;
  ctx.textBaseline = 'top';

  const usableBins = Math.max(2, Math.floor(freqData.length * 0.65));

  for (let x = 0; x < cols; x++) {
    let target = 0;
    if (isPlaying) {
      // Logarithmic mapping across the active audible range so all 100% of bars bounce
      const t0 = x / cols;
      const t1 = (x + 1) / cols;
      const i0 = Math.floor(Math.pow(t0, 1.7) * usableBins);
      const i1 = Math.max(i0 + 1, Math.floor(Math.pow(t1, 1.7) * usableBins));
      let sum = 0;
      let count = 0;
      for (let i = i0; i < Math.min(i1, usableBins); i++) {
        sum += freqData[i] || 0;
        count++;
      }
      target = count > 0 ? sum / (count * 255) : 0;
    }

    // Smooth attack when rising, gentle gravity decay when falling/paused
    const prev = state.levels[x];
    const next = target > prev ? prev + (target - prev) * 0.55 : Math.max(0, prev - 0.045);
    state.levels[x] = next;

    const prevPeak = state.peaks[x];
    const nextPeak = next > prevPeak ? next : Math.max(0, prevPeak - 0.018);
    state.peaks[x] = nextPeak;

    const barRows = Math.round(next * rows);
    for (let y = 0; y < barRows; y++) {
      const rowFromBottom = rows - 1 - y;
      const norm = (y + 1) / Math.max(1, rows);
      const ch = y === barRows - 1 ? '▒' : '█';
      ctx.fillStyle = colorForLevel(norm, colorMode, accent);
      ctx.fillText(ch, x * cellW, rowFromBottom * cellH);
    }

    const peakRow = Math.round(nextPeak * rows) - 1;
    if (peakRow >= 0 && peakRow > barRows - 1) {
      ctx.fillStyle = colorForLevel((peakRow + 1) / Math.max(1, rows), colorMode, accent);
      ctx.fillText('▒', x * cellW, (rows - 1 - peakRow) * cellH);
    }
  }
}

export function renderAsciiVisualizer(
  canvas: HTMLCanvasElement,
  freqData: Uint8Array,
  timeData: Uint8Array,
  mode: VisualizerMode,
  colorMode: ColorMode,
  accent: string
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const tw = Math.max(1, Math.floor(w * dpr));
  const th = Math.max(1, Math.floor(h * dpr));
  if (canvas.width !== tw || canvas.height !== th) {
    canvas.width = tw;
    canvas.height = th;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#09090B';
  ctx.fillRect(0, 0, w, h);

  const cellH = 14;
  const cellW = 8.4;
  const cols = Math.max(24, Math.floor((w - 64) / cellW));
  const rows = Math.max(10, Math.floor((h - 140) / cellH));
  const startX = (w - cols * cellW) / 2;
  const startY = (h - rows * cellH) / 2;

  ctx.font = `${cellH - 1}px ui-monospace, "Cascadia Mono", Consolas, monospace`;
  ctx.textBaseline = 'top';

  if (mode === 'bars') {
    const chars = ' ░▒▓█';
    const step = Math.max(1, Math.floor(freqData.length / cols));
    for (let x = 0; x < cols; x++) {
      let sum = 0;
      for (let i = 0; i < step; i++) sum += freqData[x * step + i] || 0;
      const level = sum / (step * 255);
      const barRows = Math.round(level * rows);
      for (let y = 0; y < barRows; y++) {
        const rowFromBottom = rows - 1 - y;
        const norm = (y + 1) / Math.max(1, rows);
        const ch = y === barRows - 1 ? chars[2] : chars[4];
        ctx.fillStyle = colorForLevel(norm, colorMode, accent);
        ctx.fillText(ch, startX + x * cellW, startY + rowFromBottom * cellH);
      }
    }
    return;
  }

  if (mode === 'waveform') {
    const midY = Math.floor(rows / 2);
    const step = Math.max(1, Math.floor(timeData.length / cols));
    for (let x = 0; x < cols; x++) {
      const sample = (timeData[x * step] ?? 128) / 128 - 1;
      const yOff = Math.round(sample * (rows * 0.45));
      const y = Math.max(0, Math.min(rows - 1, midY + yOff));
      const level = Math.min(1, Math.abs(sample) * 1.8);
      ctx.fillStyle = colorForLevel(level, colorMode, accent);
      ctx.fillText(level > 0.55 ? '█' : level > 0.25 ? '▓' : '·', startX + x * cellW, startY + y * cellH);
      if (y !== midY) {
        ctx.fillStyle = 'rgba(244,241,234,0.16)';
        ctx.fillText('─', startX + x * cellW, startY + midY * cellH);
      }
    }
    return;
  }

  // Radial ASCII spectrum
  const cx = w / 2;
  const cy = h / 2;
  const baseR = Math.min(w, h) * 0.14;
  const maxExtra = Math.min(w, h) * 0.22;
  const spokes = Math.min(72, cols);
  for (let i = 0; i < spokes; i++) {
    const angle = (i / spokes) * Math.PI * 2;
    const val = (freqData[Math.floor((i / spokes) * freqData.length * 0.7)] || 0) / 255;
    const r = baseR + val * maxExtra;
    const ch = val > 0.7 ? '@' : val > 0.45 ? '#' : val > 0.22 ? '*' : '·';
    ctx.fillStyle = colorForLevel(val, colorMode, accent);
    ctx.fillText(ch, cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
  }
}
