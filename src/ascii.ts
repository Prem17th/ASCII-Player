export type RenderMode = 'classic' | 'detailed' | 'symbolic' | 'blocks' | 'halfblock' | 'braille';
export type ColorMode = 'truecolor' | 'mono' | 'crt' | 'amber';
export type ResolutionPreset = 'low' | 'med' | 'high' | 'ultra' | 'auto';
export type FpsCap = 'auto' | 24 | 30 | 60 | 'uncapped';

export interface AsciiSettings {
  mode: RenderMode;
  colorMode: ColorMode;
  resolution: ResolutionPreset;
  fpsCap: FpsCap;
  charSize: number; // px cell height (4..24)
  brightness: number; // -0.5..0.5
  contrast: number; // 0.5..2.0
  saturation: number; // 0..2.0
  glow: boolean;
  sharpEdges: boolean;
}

export const DEFAULT_SETTINGS: AsciiSettings = {
  mode: 'detailed',
  colorMode: 'truecolor',
  resolution: 'med',
  fpsCap: 'auto',
  charSize: 10,
  brightness: 0.04,
  contrast: 1.15,
  saturation: 1.2,
  glow: false,
  sharpEdges: true,
};

const RESOLUTION_CAPS: Record<ResolutionPreset, number> = {
  low: 120,
  med: 200,
  high: 320,
  ultra: 480,
  auto: Infinity,
};

const DETAILED_RAMP = " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$";
const CLASSIC_RAMP = DETAILED_RAMP;
const SYMBOLIC_RAMP = ' ·.:-=+*/\\|<>?^~#%&$@§¶¤¥£€ØΔΩΣΦΨ';
const BLOCK_RAMP = ' ░▒▓█';
// 4x4 Bayer ordered dithering matrix normalized to [-0.5, 0.5]
const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
].map((v) => v / 16 - 0.5);
// Braille dot bit positions for a 2x4 cell
const BRAILLE_BITS = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
];

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

function adjustPixel(
  r: number,
  g: number,
  b: number,
  brightness: number,
  contrast: number,
  saturation: number
): [number, number, number] {
  const bOff = brightness * 255;
  let rr = (r - 128) * contrast + 128 + bOff;
  let gg = (g - 128) * contrast + 128 + bOff;
  let bb = (b - 128) * contrast + 128 + bOff;

  if (saturation !== 1) {
    const lum = 0.2126 * rr + 0.7152 * gg + 0.0722 * bb;
    rr = lum + (rr - lum) * saturation;
    gg = lum + (gg - lum) * saturation;
    bb = lum + (bb - lum) * saturation;
  }

  return [clamp255(rr) | 0, clamp255(gg) | 0, clamp255(bb) | 0];
}

function colorForMode(
  r: number,
  g: number,
  b: number,
  lum: number,
  mode: ColorMode
): string {
  switch (mode) {
    case 'mono': {
      const v = clamp255(lum * 255) | 0;
      return `rgb(${v},${v},${v})`;
    }
    case 'crt': {
      const gVal = clamp255(40 + lum * 215) | 0;
      const rVal = (lum * 70) | 0;
      const bVal = (lum * 95) | 0;
      return `rgb(${rVal},${gVal},${bVal})`;
    }
    case 'amber': {
      const rVal = clamp255(40 + lum * 210) | 0;
      const gVal = clamp255(30 + lum * 195) | 0;
      const bVal = clamp255(18 + lum * 145) | 0;
      return `rgb(${rVal},${gVal},${bVal})`;
    }
    default:
      return `rgb(${r},${g},${b})`;
  }
}

export class AsciiRenderer {
  private sampler = document.createElement('canvas');
  private sCtx = this.sampler.getContext('2d', { willReadFrequently: true })!;
  private lumBuf = new Float32Array(0);

  renderImage(
    img: HTMLImageElement,
    canvas: HTMLCanvasElement,
    settings: AsciiSettings
  ): { cols: number; rows: number } {
    return this.renderSource(img, img.naturalWidth, img.naturalHeight, canvas, settings);
  }

  render(
    video: HTMLVideoElement,
    canvas: HTMLCanvasElement,
    settings: AsciiSettings
  ): { cols: number; rows: number } {
    return this.renderSource(video, video.videoWidth, video.videoHeight, canvas, settings);
  }

  private renderSource(
    source: CanvasImageSource,
    srcW: number,
    srcH: number,
    canvas: HTMLCanvasElement,
    settings: AsciiSettings
  ): { cols: number; rows: number } {
    const ctx = canvas.getContext('2d');
    if (!ctx || srcW === 0 || srcH === 0) {
      return { cols: 0, rows: 0 };
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const viewW = canvas.clientWidth;
    const viewH = canvas.clientHeight;
    const targetW = Math.max(1, Math.floor(viewW * dpr));
    const targetH = Math.max(1, Math.floor(viewH * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#09090B';
    ctx.fillRect(0, 0, viewW, viewH);

    // Letterbox source aspect ratio inside viewport
    const videoAspect = srcW / srcH;
    const viewAspect = viewW / viewH;
    let drawW = viewW;
    let drawH = viewH;
    if (videoAspect > viewAspect) {
      drawH = viewW / videoAspect;
    } else {
      drawW = viewH * videoAspect;
    }
    const offsetX = (viewW - drawW) / 2;
    const offsetY = (viewH - drawH) / 2;

    // Respect selected resolution preset cap
    const maxCols = RESOLUTION_CAPS[settings.resolution];
    let cellH = Math.max(4, Math.min(24, settings.charSize));
    const widthRatio = settings.mode === 'halfblock' ? 0.5 : 0.6;
    let cellW = cellH * widthRatio;
    let cols = Math.max(8, Math.floor(drawW / cellW));
    if (cols > maxCols) {
      cols = maxCols;
      cellW = drawW / cols;
      cellH = cellW / widthRatio;
    }
    const rows = Math.max(6, Math.floor(drawH / cellH));

    const sampleW = settings.mode === 'braille' ? cols * 2 : cols;
    const sampleH =
      settings.mode === 'braille'
        ? rows * 4
        : settings.mode === 'halfblock'
          ? rows * 2
          : rows;

    if (this.sampler.width !== sampleW || this.sampler.height !== sampleH) {
      this.sampler.width = sampleW;
      this.sampler.height = sampleH;
    }

    this.sCtx.drawImage(source, 0, 0, sampleW, sampleH);
    const data = this.sCtx.getImageData(0, 0, sampleW, sampleH).data;

    const { brightness, contrast, saturation, colorMode, mode } = settings;
    // ponytail: per-cell shadowBlur kills Canvas2D FPS; glow is applied via CSS filter on the canvas element
    let lastFill = '';

    if (mode === 'halfblock') {
      // Draw upper and lower half-cells directly with fillRect (faster than Unicode '▀' font metrics)
      const halfH = cellH * 0.5;
      for (let y = 0; y < rows; y++) {
        const py = offsetY + y * cellH;
        const rowTop = y * 2 * sampleW;
        const rowBot = (y * 2 + 1) * sampleW;
        for (let x = 0; x < cols; x++) {
          const iTop = (rowTop + x) * 4;
          const [rt, gt, bt] = adjustPixel(
            data[iTop],
            data[iTop + 1],
            data[iTop + 2],
            brightness,
            contrast,
            saturation
          );
          const lumT = (0.2126 * rt + 0.7152 * gt + 0.0722 * bt) / 255;
          if (lumT > 0.04) {
            const fill = colorForMode(rt & 0xf8, gt & 0xf8, bt & 0xf8, lumT, colorMode);
            if (fill !== lastFill) {
              ctx.fillStyle = fill;
              lastFill = fill;
            }
            ctx.fillRect(offsetX + x * cellW, py, cellW + 0.4, halfH + 0.4);
          }

          const iBot = (rowBot + x) * 4;
          const [rb, gb, bb] = adjustPixel(
            data[iBot],
            data[iBot + 1],
            data[iBot + 2],
            brightness,
            contrast,
            saturation
          );
          const lumB = (0.2126 * rb + 0.7152 * gb + 0.0722 * bb) / 255;
          if (lumB > 0.04) {
            const fill = colorForMode(rb & 0xf8, gb & 0xf8, bb & 0xf8, lumB, colorMode);
            if (fill !== lastFill) {
              ctx.fillStyle = fill;
              lastFill = fill;
            }
            ctx.fillRect(offsetX + x * cellW, py + halfH, cellW + 0.4, halfH + 0.4);
          }
        }
      }
      return { cols, rows };
    }

    ctx.font = `${cellH.toFixed(1)}px ui-monospace, "Cascadia Mono", Consolas, monospace`;
    ctx.textBaseline = 'top';

    if (mode === 'braille') {
      const threshold = 0.28;
      for (let y = 0; y < rows; y++) {
        const py = offsetY + y * cellH;
        for (let x = 0; x < cols; x++) {
          let code = 0x2800;
          let rSum = 0;
          let gSum = 0;
          let bSum = 0;
          let lumSum = 0;
          for (let dy = 0; dy < 4; dy++) {
            const sy = y * 4 + dy;
            for (let dx = 0; dx < 2; dx++) {
              const sx = x * 2 + dx;
              const i = (sy * sampleW + sx) * 4;
              const [rr, gg, bb] = adjustPixel(
                data[i],
                data[i + 1],
                data[i + 2],
                brightness,
                contrast,
                saturation
              );
              const lum = (0.2126 * rr + 0.7152 * gg + 0.0722 * bb) / 255;
              rSum += rr;
              gSum += gg;
              bSum += bb;
              lumSum += lum;
              if (lum > threshold) {
                code |= BRAILLE_BITS[dy][dx];
              }
            }
          }
          if (code === 0x2800) continue;
          const lumAvg = lumSum / 8;
          if (lumAvg < 0.04) continue;
          const fill = colorForMode(
            ((rSum / 8) | 0) & 0xf8,
            ((gSum / 8) | 0) & 0xf8,
            ((bSum / 8) | 0) & 0xf8,
            lumAvg,
            colorMode
          );
          if (fill !== lastFill) {
            ctx.fillStyle = fill;
            lastFill = fill;
          }
          ctx.fillText(String.fromCharCode(code), offsetX + x * cellW, py);
        }
      }
      return { cols, rows };
    }

    // Detailed (70-char), Classic, Symbolic, or Dense Blocks
    const ramp =
      mode === 'blocks'
        ? BLOCK_RAMP
        : mode === 'symbolic'
          ? SYMBOLIC_RAMP
          : mode === 'detailed'
            ? DETAILED_RAMP
            : CLASSIC_RAMP;
    const rampMax = ramp.length - 1;
    const useEdges = settings.sharpEdges && mode !== 'blocks';
    const isTrueColor = colorMode === 'truecolor';

    // Ensure reusable luminance buffer for fast edge detection
    const totalCells = cols * rows;
    if (useEdges && this.lumBuf.length < totalCells) {
      this.lumBuf = new Float32Array(totalCells);
    }

    if (useEdges) {
      for (let i = 0, p = 0; i < totalCells; i++, p += 4) {
        this.lumBuf[i] =
          (0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]) / 255;
      }
    }

    for (let y = 0; y < rows; y++) {
      const py = offsetY + y * cellH;
      const rowOff = y * sampleW;
      const bayerRow = (y & 3) << 2;
      for (let x = 0; x < cols; x++) {
        const idxCell = rowOff + x;
        const i = idxCell * 4;
        const [rr, gg, bb] = adjustPixel(
          data[i],
          data[i + 1],
          data[i + 2],
          brightness,
          contrast,
          saturation
        );
        let lum = (0.2126 * rr + 0.7152 * gg + 0.0722 * bb) / 255;
        // Gentle gamma lift in TrueColor so dark movie scenes stay vibrant
        if (isTrueColor && lum > 0) {
          lum = Math.pow(lum, 0.85);
        }
        if (lum < 0.035) continue;

        let ch: string | null = null;
        if (useEdges && x > 0 && x < cols - 1 && y > 0 && y < rows - 1) {
          const gx = this.lumBuf[idxCell + 1] - this.lumBuf[idxCell - 1];
          const gy = this.lumBuf[idxCell + sampleW] - this.lumBuf[idxCell - sampleW];
          const mag = Math.abs(gx) + Math.abs(gy);
          if (mag > 0.24) {
            const angle = Math.atan2(gy, gx);
            const absA = Math.abs(angle);
            if (absA < 0.4 || absA > 2.74) ch = '|';
            else if (absA > 1.17 && absA < 1.97) ch = '-';
            else ch = angle > 0 ? '\\' : '/';
          }
        }

        if (!ch) {
          const dither = BAYER_4X4[bayerRow + (x & 3)] * 0.06;
          const dLum = lum + dither;
          const idx = Math.round(dLum * rampMax);
          ch = ramp[idx < 0 ? 0 : idx > rampMax ? rampMax : idx];
        }
        if (ch === ' ') continue;
        const fill = colorForMode(rr & 0xf8, gg & 0xf8, bb & 0xf8, lum, colorMode);
        if (fill !== lastFill) {
          ctx.fillStyle = fill;
          lastFill = fill;
        }
        ctx.fillText(ch, offsetX + x * cellW, py);
      }
    }

    return { cols, rows };
  }
}
