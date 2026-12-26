const { app, BrowserWindow, ipcMain, dialog, protocol, globalShortcut } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { Readable } = require('node:stream');

const AUDIO_EXTS = new Set([
  '.mp3', '.wav', '.flac', '.m4a', '.aac', '.ogg', '.opus',
  '.wma', '.alac', '.aiff', '.ape', '.wv',
]);
const VIDEO_EXTS = new Set([
  '.mp4', '.mkv', '.webm', '.mov', '.avi', '.wmv', '.flv',
  '.m4v', '.mpg', '.mpeg', '.ts', '.3gp',
]);

const MIME_MAP = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.mp4': 'video/mp4',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.avi': 'video/x-msvideo',
  '.wmv': 'video/x-ms-wmv',
};

// Register custom media:// scheme for local file streaming + Range requests
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow = null;
let loggedGpuDevices = false;

function storePath() {
  return path.join(app.getPath('userData'), 'ascii-player-store.json');
}

function loadStore() {
  try {
    const raw = fs.readFileSync(storePath(), 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function saveStore(data) {
  try {
    fs.writeFileSync(storePath(), JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch {
    return false;
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 820,
    minWidth: 860,
    minHeight: 540,
    frame: false,
    backgroundColor: '#09090B',
    titleBarStyle: 'hidden',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  const sendWindowState = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('window-state-change', {
      isMaximized: mainWindow.isMaximized(),
      isFullScreen: mainWindow.isFullScreen(),
    });
  };
  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window-maximized', true);
    sendWindowState();
  });
  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window-maximized', false);
    sendWindowState();
  });
  mainWindow.on('enter-full-screen', sendWindowState);
  mainWindow.on('leave-full-screen', sendWindowState);
}

// IPC: Window controls
ipcMain.on('window-minimize', () => mainWindow?.minimize());
ipcMain.on('window-maximize', () => {
  if (!mainWindow) return;
  mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize();
});
ipcMain.on('window-close', () => mainWindow?.close());
ipcMain.handle('window-is-maximized', () => mainWindow?.isMaximized() ?? false);
ipcMain.handle('get-window-state', () => ({
  isMaximized: mainWindow?.isMaximized() ?? false,
  isFullScreen: mainWindow?.isFullScreen() ?? false,
}));

// IPC: GPU info
ipcMain.handle('get-gpu-info', async () => {
  try {
    const info = await app.getGPUInfo('basic');
    const devices = Array.isArray(info?.gpuDevice) ? info.gpuDevice : [];
    if (!loggedGpuDevices) {
      console.log('[GPU Info]', devices);
      loggedGpuDevices = true;
    }
    const dedicatedRe = /nvidia|geforce|rtx|gtx|radeon|rx\s?\d|intel.*arc/i;
    const dedicated = devices.find(
      (d) =>
        d.vendorId === 0x10de ||
        d.vendorId === 0x1002 ||
        dedicatedRe.test(d.description || '') ||
        dedicatedRe.test(d.renderer || '')
    );
    const active = dedicated || devices.find((d) => d.active) || devices[0];
    return {
      name: active?.description || active?.renderer || 'Unknown GPU',
      hasDedicatedGpu: Boolean(dedicated),
    };
  } catch {
    return { name: 'Unknown GPU', hasDedicatedGpu: false };
  }
});

// IPC: Persistence
ipcMain.handle('store-load', () => loadStore());
ipcMain.handle('store-save', (_e, data) => saveStore(data));

// IPC: Native folder picker
ipcMain.handle('pick-folder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
  });
  return res.canceled ? null : res.filePaths[0] || null;
});

const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp'];
const IMAGE_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

let mmModule = null;
async function getMusicMetadata() {
  if (!mmModule) {
    mmModule = await import('music-metadata');
  }
  return mmModule;
}

function findSidecarCover(fullPath, baseName) {
  const dir = path.dirname(fullPath);
  const candidates = [baseName, 'cover', 'folder', 'banner'];
  for (const name of candidates) {
    for (const ext of IMAGE_EXTS) {
      const candidate = path.join(dir, name + ext);
      if (fs.existsSync(candidate)) {
        try {
          const buf = fs.readFileSync(candidate);
          return `data:${IMAGE_MIME[ext] || 'image/jpeg'};base64,${buf.toString('base64')}`;
        } catch {
          return undefined;
        }
      }
    }
  }
  return undefined;
}

// IPC: Recursive folder scanner with optional music-metadata fallback
async function scanDirRecursive(dir, kind, out) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  const exts = kind === 'audio' ? AUDIO_EXTS : VIDEO_EXTS;
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      await scanDirRecursive(full, kind, out);
    } else if (ent.isFile()) {
      const ext = path.extname(ent.name).toLowerCase();
      if (!exts.has(ext)) continue;
      const base = path.basename(ent.name, ext);
      let stat;
      try {
        stat = fs.statSync(full);
      } catch {
        continue;
      }
      const item = {
        id: Buffer.from(full).toString('base64url'),
        path: full,
        url: `media://local/${encodeURIComponent(full)}`,
        kind,
        ext,
        title: base,
        artist: 'Unknown artist',
        album: path.basename(path.dirname(full)) || 'Unknown album',
        year: '',
        genre: '',
        duration: 0,
        size: stat.size,
      };
      // Parse tags & embedded cover art via music-metadata (ESM dynamic import in CJS)
      try {
        const mm = await getMusicMetadata();
        const meta = await mm.parseFile(full, { duration: true });
        if (meta.common.title) item.title = meta.common.title;
        if (meta.common.artist) item.artist = meta.common.artist;
        if (meta.common.album) item.album = meta.common.album;
        if (meta.common.year) item.year = String(meta.common.year);
        if (meta.common.genre?.[0]) item.genre = meta.common.genre[0];
        if (meta.format.duration) item.duration = meta.format.duration;
        const pic = meta.common.picture?.[0];
        if (pic && pic.data) {
          item.coverArt = `data:${pic.format || 'image/jpeg'};base64,${Buffer.from(pic.data).toString('base64')}`;
          console.log(`[cover] Found embedded cover for ${ent.name}`);
        } else if (kind === 'audio') {
          console.log(`[cover] No embedded cover for ${ent.name}`);
        }
      } catch (err) {
        if (kind === 'audio') {
          console.log(`[cover] Error reading ${ent.name}:`, err?.message || err);
        }
      }
      if (!item.coverArt && kind === 'audio') {
        const sidecar = findSidecarCover(full, base);
        if (sidecar) {
          item.coverArt = sidecar;
          console.log(`[cover] Found sidecar cover for ${ent.name}`);
        }
      }
      out.push(item);
    }
  }
}

ipcMain.handle('scan-folders', async (_e, { musicFolders = [], videoFolders = [] }) => {
  const items = [];
  for (const f of musicFolders) await scanDirRecursive(f, 'audio', items);
  for (const f of videoFolders) await scanDirRecursive(f, 'video', items);
  return items;
});

app.whenReady().then(() => {
  // Handle media://local/<encodedPath> with HTTP Range support for smooth seeking
  protocol.handle('media', (request) => {
    try {
      const url = new URL(request.url);
      const filePath = decodeURIComponent(url.pathname.slice(1));
      if (!fs.existsSync(filePath)) {
        return new Response('Not found', { status: 404 });
      }
      const stat = fs.statSync(filePath);
      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_MAP[ext] || 'application/octet-stream';
      const range = request.headers.get('range');

      if (range) {
        const match = /bytes=(\d*)-(\d*)/.exec(range);
        const start = match && match[1] ? Number(match[1]) : 0;
        const end = match && match[2] ? Number(match[2]) : stat.size - 1;
        const clampedEnd = Math.min(end, stat.size - 1);
        const chunkSize = clampedEnd - start + 1;
        const stream = fs.createReadStream(filePath, { start, end: clampedEnd });
        return new Response(Readable.toWeb(stream), {
          status: 206,
          headers: {
            'Content-Type': contentType,
            'Content-Range': `bytes ${start}-${clampedEnd}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(chunkSize),
          },
        });
      }

      const stream = fs.createReadStream(filePath);
      return new Response(Readable.toWeb(stream), {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(stat.size),
        },
      });
    } catch {
      return new Response('Error reading file', { status: 500 });
    }
  });

  createWindow();

  const mediaKeys = [
    ['MediaPlayPause', 'play-pause'],
    ['MediaNextTrack', 'next'],
    ['MediaPreviousTrack', 'prev'],
    ['MediaStop', 'stop'],
  ];
  for (const [accel, action] of mediaKeys) {
    try {
      globalShortcut.register(accel, () => {
        mainWindow?.webContents.send('media-key', action);
      });
    } catch {
      // Ignore if shortcut is already claimed by another app
    }
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
