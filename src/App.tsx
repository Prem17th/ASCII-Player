import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Film,
  FolderPlus,
  Home,
  ListMusic,
  ListVideo,
  Maximize2,
  Minimize2,
  Minus,
  Music,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Settings,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AsciiRenderer,
  DEFAULT_SETTINGS,
  type AsciiSettings,
  type ColorMode,
  type FpsCap,
  type RenderMode,
  type ResolutionPreset,
} from './ascii';
import {
  EMPTY_STORE,
  type AppStore,
  type MediaItem,
  type Playlist,
  type RepeatMode,
  type ViewId,
} from './types';
import {
  renderAsciiMusicFallback,
  renderBarsBackground,
  type BarState,
} from './visualizer';

declare global {
  interface Window {
    electronAPI?: {
      minimize: () => void;
      maximize: () => void;
      close: () => void;
      isMaximized: () => Promise<boolean>;
      getWindowState: () => Promise<{ isMaximized: boolean; isFullScreen: boolean }>;
      getGpuInfo: () => Promise<{ name: string; hasDedicatedGpu: boolean }>;
      loadStore: () => Promise<Partial<AppStore> | null>;
      saveStore: (data: AppStore) => Promise<boolean>;
      pickFolder: () => Promise<string | null>;
      scanFolders: (payload: {
        musicFolders: string[];
        videoFolders: string[];
      }) => Promise<MediaItem[]>;
      onMaximized: (cb: (val: boolean) => void) => () => void;
      onWindowStateChange: (
        cb: (state: { isMaximized: boolean; isFullScreen: boolean }) => void
      ) => () => void;
      onMediaKey: (cb: (action: string) => void) => () => void;
    };
  }
}

const RENDER_MODES: { id: RenderMode; label: string }[] = [
  { id: 'detailed', label: 'Detailed (70)' },
  { id: 'symbolic', label: 'Symbolic' },
  { id: 'classic', label: 'Classic' },
  { id: 'blocks', label: 'Blocks' },
  { id: 'halfblock', label: 'Half-Block' },
  { id: 'braille', label: 'Braille' },
];

const COLOR_MODES: { id: ColorMode; label: string }[] = [
  { id: 'truecolor', label: 'TrueColor' },
  { id: 'mono', label: 'Mono' },
  { id: 'crt', label: 'CRT Green' },
  { id: 'amber', label: 'Amber' },
];

const RESOLUTIONS: { id: ResolutionPreset; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'med', label: 'Med' },
  { id: 'high', label: 'High' },
  { id: 'ultra', label: 'Ultra' },
  { id: 'auto', label: 'Auto' },
];

const FPS_CAPS: { id: FpsCap; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 24, label: '24' },
  { id: 30, label: '30' },
  { id: 60, label: '60' },
  { id: 'uncapped', label: 'Max' },
];

const ACCENTS = ['#F4F1EA', '#4ADE80', '#F4C983', '#93C5FD', '#FDA4AF'];
const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];

const AUDIO_ACCEPT = '.mp3,.wav,.flac,.m4a,.aac,.ogg,.opus,.wma,.alac,.aiff,.ape,.wv,audio/*';
const VIDEO_ACCEPT = '.mp4,.mkv,.webm,.mov,.avi,.wmv,.flv,.m4v,.mpg,.mpeg,.ts,.3gp,video/*';

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export default function App() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const barCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const barStateRef = useRef<BarState>({ levels: new Float32Array(0), peaks: new Float32Array(0) });
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const pendingFolderKindRef = useRef<'music' | 'video'>('music');
  const rendererRef = useRef<AsciiRenderer>(new AsciiRenderer());
  const settingsRef = useRef<AsciiSettings>(DEFAULT_SETTINGS);
  const gpuRef = useRef<{ name: string; hasDedicatedGpu: boolean } | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);

  const [store, setStore] = useState<AppStore>(EMPTY_STORE);
  const [view, setView] = useState<ViewId>('home');
  const [prevView, setPrevView] = useState<ViewId>('home');
  const [titleHover, setTitleHover] = useState(false);
  const [controlsIdle, setControlsIdle] = useState(false);
  const [footerHover, setFooterHover] = useState(false);
  const idleTimerRef = useRef<number | null>(null);
  const [search, setSearch] = useState('');
  const [musicTab, setMusicTab] = useState<'songs' | 'albums' | 'artists'>('songs');
  const [sortBy, setSortBy] = useState<'title' | 'year' | 'duration'>('title');
  const [genreFilter, setGenreFilter] = useState('all');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [settingsTab, setSettingsTab] = useState<'libraries' | 'playback' | 'theme'>('libraries');
  const [scanning, setScanning] = useState(false);

  // Playback state
  const [queue, setQueue] = useState<MediaItem[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');

  // ASCII engine & UI chrome
  const [settings, setSettings] = useState<AsciiSettings>(DEFAULT_SETTINGS);
  const [showSettings, setShowSettings] = useState(false);
  const [showStats, setShowStats] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [stats, setStats] = useState({ fps: 0, cols: 0, rows: 0 });
  const [gpuInfo, setGpuInfo] = useState<{ name: string; hasDedicatedGpu: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const currentItem = currentIdx >= 0 ? queue[currentIdx] ?? null : null;

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Load Electron store & GPU info on mount
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    api.isMaximized().then(setIsMaximized).catch(() => {});
    api.getGpuInfo?.().then((info) => {
      gpuRef.current = info;
      setGpuInfo(info);
    }).catch(() => {});
    api.loadStore?.().then((saved) => {
      if (saved) {
        const merged = { ...EMPTY_STORE, ...saved };
        // Deduplicate persisted recentIds by file path
        const seen = new Set<string>();
        const dedupedRecent: string[] = [];
        for (const id of merged.recentIds) {
          const it = merged.items.find((x) => x.id === id);
          if (!it || seen.has(it.path)) continue;
          seen.add(it.path);
          dedupedRecent.push(id);
          if (dedupedRecent.length >= 12) break;
        }
        merged.recentIds = dedupedRecent;
        setStore(merged);
        const missingCover = merged.items.some((i) => i.kind === 'audio' && !i.coverArt);
        if (missingCover && (merged.musicFolders.length > 0 || merged.videoFolders.length > 0)) {
          api.scanFolders?.({
            musicFolders: merged.musicFolders,
            videoFolders: merged.videoFolders,
          }).then((scanned) => {
            setStore((s) => {
              const localOnly = s.items.filter((i) => i.id.startsWith('local-'));
              return { ...s, items: [...localOnly, ...scanned] };
            });
          }).catch(() => {});
        }
      }
    }).catch(() => {});
    const offState = api.onWindowStateChange?.((st) => {
      setIsMaximized(st.isMaximized);
      setIsFullscreen(st.isFullScreen);
    });
    api.getWindowState?.().then((st) => {
      setIsMaximized(st.isMaximized);
      setIsFullscreen(st.isFullScreen);
    }).catch(() => {});
    const offMax = api.onMaximized(setIsMaximized);
    return () => {
      offMax?.();
      offState?.();
    };
  }, []);

  // Persist store on change (Electron only)
  useEffect(() => {
    window.electronAPI?.saveStore?.(store).catch(() => {});
  }, [store]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const initAudioAnalyser = useCallback(() => {
    const video = videoRef.current;
    if (!video || analyserRef.current) return;
    try {
      const ctx = new AudioContext();
      const src = ctx.createMediaElementSource(video);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      analyser.connect(ctx.destination);
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
    } catch {
      // Ignore if already connected or unsupported
    }
  }, []);

  // Record every active track/video in Recently Played (deduplicated by path, newest first, max 12)
  useEffect(() => {
    if (!currentItem) return;
    setStore((s) => {
      const next = [
        currentItem.id,
        ...s.recentIds.filter((id) => {
          const existing = s.items.find((x) => x.id === id);
          return existing ? existing.path !== currentItem.path : id !== currentItem.id;
        }),
      ].slice(0, 12);
      if (next.length === s.recentIds.length && next.every((v, i) => v === s.recentIds[i])) {
        return s;
      }
      return { ...s, recentIds: next };
    });
  }, [currentItem]);

  const playItem = useCallback((item: MediaItem, newQueue?: MediaItem[], openNowPlaying = false) => {
    setError(null);
    if (newQueue) {
      setQueue(newQueue);
      const idx = newQueue.findIndex((x) => x.id === item.id);
      setCurrentIdx(idx >= 0 ? idx : 0);
    } else {
      setQueue((q) => {
        const existing = q.findIndex((x) => x.id === item.id);
        if (existing >= 0) {
          setCurrentIdx(existing);
          return q;
        }
        setCurrentIdx(q.length);
        return [...q, item];
      });
    }
    if (openNowPlaying || item.kind === 'video') {
      setView((curr) => {
        if (curr !== 'nowplaying') setPrevView(curr);
        return 'nowplaying';
      });
    }
    setCurrentTime(0);
    setTimeout(() => {
      initAudioAnalyser();
      if (audioCtxRef.current?.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      videoRef.current?.play().catch(() => {
        setError('This codec may require FFmpeg transcoding or is unsupported.');
      });
    }, 30);
  }, [initAudioAnalyser]);

  const loadLocalFile = useCallback((file: File | undefined) => {
    if (!file) return;
    const isAudio = file.type.startsWith('audio/') || /\.(mp3|wav|flac|m4a|aac|ogg|opus|wma|aiff)$/i.test(file.name);
    const ext = file.name.includes('.') ? '.' + file.name.split('.').pop()!.toLowerCase() : '';
    const item: MediaItem = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      path: file.name,
      url: URL.createObjectURL(file),
      kind: isAudio ? 'audio' : 'video',
      ext,
      title: file.name.replace(/\.[^.]+$/, ''),
      artist: 'Local file',
      album: 'Opened directly',
      year: '',
      genre: '',
      duration: 0,
      size: file.size,
    };
    setStore((s) => ({
      ...s,
      items: [item, ...s.items.filter((x) => x.id !== item.id)],
    }));
    playItem(item, undefined, true);
  }, [playItem]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v || !currentItem) return;
    initAudioAnalyser();
    if (audioCtxRef.current?.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
    if (v.paused) {
      v.play().catch(() => setError('Could not play this format.'));
    } else {
      v.pause();
    }
  }, [currentItem, initAudioAnalyser]);

  const playNext = useCallback(() => {
    if (queue.length === 0) return;
    if (repeat === 'one' && videoRef.current) {
      videoRef.current.currentTime = 0;
      videoRef.current.play().catch(() => {});
      return;
    }
    if (shuffle && queue.length > 1) {
      let next = Math.floor(Math.random() * queue.length);
      if (next === currentIdx) next = (next + 1) % queue.length;
      setCurrentIdx(next);
      setTimeout(() => videoRef.current?.play().catch(() => {}), 30);
      return;
    }
    if (currentIdx + 1 < queue.length) {
      setCurrentIdx(currentIdx + 1);
      setTimeout(() => videoRef.current?.play().catch(() => {}), 30);
    } else if (repeat === 'all') {
      setCurrentIdx(0);
      setTimeout(() => videoRef.current?.play().catch(() => {}), 30);
    } else {
      setIsPlaying(false);
    }
  }, [currentIdx, queue.length, repeat, shuffle]);

  const playPrev = useCallback(() => {
    if (queue.length === 0) return;
    if ((videoRef.current?.currentTime ?? 0) > 3 && videoRef.current) {
      videoRef.current.currentTime = 0;
      return;
    }
    const prev = currentIdx > 0 ? currentIdx - 1 : queue.length - 1;
    setCurrentIdx(prev);
    setTimeout(() => videoRef.current?.play().catch(() => {}), 30);
  }, [currentIdx, queue.length]);

  const toggleMute = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  }, []);

  const changeVolume = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(1, next));
    setVolume(clamped);
    const v = videoRef.current;
    if (v) {
      v.volume = clamped;
      if (clamped > 0 && v.muted) {
        v.muted = false;
        setMuted(false);
      }
    }
  }, []);

  const seek = useCallback((time: number) => {
    const v = videoRef.current;
    if (!v || !Number.isFinite(v.duration)) return;
    const clamped = Math.max(0, Math.min(v.duration, time));
    v.currentTime = clamped;
    setCurrentTime(clamped);
  }, []);

  const cycleRate = useCallback(() => {
    const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    setRate(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  }, [rate]);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }, []);

  // Library scanning (Electron IPC)
  const refreshLibraries = useCallback(async (musicFolders = store.musicFolders, videoFolders = store.videoFolders) => {
    const api = window.electronAPI;
    if (!api?.scanFolders) return;
    setScanning(true);
    try {
      const scanned = await api.scanFolders({ musicFolders, videoFolders });
      setStore((s) => {
        const localOnly = s.items.filter((i) => i.id.startsWith('local-'));
        return { ...s, musicFolders, videoFolders, items: [...localOnly, ...scanned] };
      });
    } finally {
      setScanning(false);
    }
  }, [store.musicFolders, store.videoFolders]);

  const addFolder = useCallback(async (kind: 'music' | 'video') => {
    const api = window.electronAPI;
    if (api?.pickFolder) {
      const folder = await api.pickFolder();
      if (!folder) return;
      const nextMusic = kind === 'music' ? Array.from(new Set([...store.musicFolders, folder])) : store.musicFolders;
      const nextVideo = kind === 'video' ? Array.from(new Set([...store.videoFolders, folder])) : store.videoFolders;
      await refreshLibraries(nextMusic, nextVideo);
      return;
    }
    // Browser fallback: pick a directory via webkitdirectory instead of a single file
    pendingFolderKindRef.current = kind;
    folderInputRef.current?.click();
  }, [refreshLibraries, store.musicFolders, store.videoFolders]);

  const handleBrowserFolder = useCallback((files: FileList | null) => {
    if (!files || files.length === 0) return;
    const kind = pendingFolderKindRef.current;
    const audioRe = /\.(mp3|wav|flac|m4a|aac|ogg|opus|wma|alac|aiff|ape|wv)$/i;
    const videoRe = /\.(mp4|mkv|webm|mov|avi|wmv|flv|m4v|mpg|mpeg|ts|3gp)$/i;
    const re = kind === 'music' ? audioRe : videoRe;
    const added: MediaItem[] = [];
    for (const file of Array.from(files)) {
      if (!re.test(file.name)) continue;
      const ext = file.name.includes('.') ? '.' + file.name.split('.').pop()!.toLowerCase() : '';
      added.push({
        id: `dir-${file.name}-${file.size}-${file.lastModified}`,
        path: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
        url: URL.createObjectURL(file),
        kind: kind === 'music' ? 'audio' : 'video',
        ext,
        title: file.name.replace(/\.[^.]+$/, ''),
        artist: 'Unknown artist',
        album: ((file as File & { webkitRelativePath?: string }).webkitRelativePath || '').split('/')[0] || 'Folder',
        year: '',
        genre: '',
        duration: 0,
        size: file.size,
      });
    }
    if (added.length > 0) {
      setStore((s) => {
        const existing = new Set(s.items.map((x) => x.id));
        return { ...s, items: [...s.items, ...added.filter((x) => !existing.has(x.id))] };
      });
    }
  }, []);

  // Render loop for Now Playing video ASCII engine
  useEffect(() => {
    if (view !== 'nowplaying' || currentItem?.kind !== 'video') return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    let stopped = false;
    let rafId = 0;
    let frames = 0;
    let lastStatTime = performance.now();
    let lastRenderTime = 0;

    const tick = (now: number) => {
      if (stopped) return;
      rafId = requestAnimationFrame(tick);

      const cap = settingsRef.current.fpsCap;
      const targetFps =
        cap === 'uncapped'
          ? Infinity
          : cap === 'auto'
            ? gpuRef.current?.hasDedicatedGpu
              ? 60
              : 30
            : cap;
      if (targetFps !== Infinity && now - lastRenderTime < 1000 / targetFps) return;
      lastRenderTime = now;

      if (video.readyState >= 2) {
        const { cols, rows } = rendererRef.current.render(video, canvas, settingsRef.current);
        frames++;
        if (now - lastStatTime >= 500) {
          setStats({ fps: Math.round((frames * 1000) / (now - lastStatTime)), cols, rows });
          frames = 0;
          lastStatTime = now;
        }
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
    };
  }, [currentItem, view]);

  // Persistent bottom-bar Bars equalizer background loop (smooth decay when paused)
  useEffect(() => {
    const canvas = barCanvasRef.current;
    if (!canvas || currentItem?.kind !== 'audio') return;

    let stopped = false;
    let rafId = 0;
    const freqData = new Uint8Array(128);

    const tick = () => {
      if (stopped) return;
      rafId = requestAnimationFrame(tick);
      const analyser = analyserRef.current;
      if (isPlaying && analyser) analyser.getByteFrequencyData(freqData);
      renderBarsBackground(
        canvas,
        freqData,
        settingsRef.current.colorMode,
        store.accent,
        isPlaying,
        barStateRef.current
      );
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
    };
  }, [currentItem, isPlaying, store.accent]);

  // Big ASCII-only cover art (or music-note emblem) in Music Now Playing
  useEffect(() => {
    if (view !== 'nowplaying' || currentItem?.kind !== 'audio') return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (currentItem.coverArt) {
      const img = new Image();
      img.onload = () => {
        rendererRef.current.renderImage(img, canvas, settings);
      };
      img.onerror = () => {
        renderAsciiMusicFallback(canvas, store.accent);
      };
      img.src = currentItem.coverArt;
    } else {
      renderAsciiMusicFallback(canvas, store.accent);
    }
  }, [currentItem, settings, store.accent, view]);

  // Windows Media Session API + Electron global media shortcuts
  useEffect(() => {
    if ('mediaSession' in navigator) {
      if (currentItem) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: currentItem.title,
          artist: currentItem.artist,
          album: currentItem.album,
          artwork: currentItem.coverArt ? [{ src: currentItem.coverArt }] : undefined,
        });
      } else {
        navigator.mediaSession.metadata = null;
      }

      const setHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
        try {
          navigator.mediaSession.setActionHandler(action, handler);
        } catch {
          // Ignore unsupported actions
        }
      };

      setHandler('play', () => {
        videoRef.current?.play().catch(() => {});
      });
      setHandler('pause', () => {
        videoRef.current?.pause();
      });
      setHandler('nexttrack', playNext);
      setHandler('previoustrack', playPrev);
      setHandler('stop', () => {
        if (videoRef.current) {
          videoRef.current.pause();
          videoRef.current.currentTime = 0;
        }
        setCurrentTime(0);
      });
      setHandler('seekforward', (d) => {
        seek((videoRef.current?.currentTime ?? 0) + (d.seekOffset ?? 5));
      });
      setHandler('seekbackward', (d) => {
        seek((videoRef.current?.currentTime ?? 0) - (d.seekOffset ?? 5));
      });
      setHandler('seekto', (d) => {
        if (typeof d.seekTime === 'number') seek(d.seekTime);
      });
    }

    const off = window.electronAPI?.onMediaKey?.((action) => {
      if (action === 'play-pause') togglePlay();
      else if (action === 'next') playNext();
      else if (action === 'prev') playPrev();
      else if (action === 'stop' && videoRef.current) {
        videoRef.current.pause();
        videoRef.current.currentTime = 0;
        setCurrentTime(0);
      }
    });
    return () => {
      off?.();
    };
  }, [currentItem, playNext, playPrev, seek, togglePlay]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      switch (e.code) {
        case 'Space':
          e.preventDefault();
          togglePlay();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          seek((videoRef.current?.currentTime ?? 0) - 5);
          break;
        case 'ArrowRight':
          e.preventDefault();
          seek((videoRef.current?.currentTime ?? 0) + 5);
          break;
        case 'ArrowUp':
          e.preventDefault();
          changeVolume(volume + 0.05);
          break;
        case 'ArrowDown':
          e.preventDefault();
          changeVolume(volume - 0.05);
          break;
        case 'KeyM':
          toggleMute();
          break;
        case 'KeyF':
          toggleFullscreen();
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [changeVolume, seek, toggleFullscreen, toggleMute, togglePlay, volume]);

  // Filtered libraries
  const q = search.trim().toLowerCase();
  const musicItems = useMemo(() => {
    let list = store.items.filter((i) => i.kind === 'audio');
    if (q) list = list.filter((i) => `${i.title} ${i.artist} ${i.album}`.toLowerCase().includes(q));
    if (genreFilter !== 'all') list = list.filter((i) => i.genre === genreFilter);
    return [...list].sort((a, b) => {
      if (sortBy === 'year') return (b.year || '').localeCompare(a.year || '');
      if (sortBy === 'duration') return b.duration - a.duration;
      return a.title.localeCompare(b.title);
    });
  }, [genreFilter, q, sortBy, store.items]);

  const videoItems = useMemo(() => {
    let list = store.items.filter((i) => i.kind === 'video');
    if (q) list = list.filter((i) => `${i.title} ${i.album}`.toLowerCase().includes(q));
    return list;
  }, [q, store.items]);

  const genres = useMemo(() => {
    const set = new Set<string>();
    store.items.filter((i) => i.kind === 'audio' && i.genre).forEach((i) => set.add(i.genre));
    return Array.from(set).sort();
  }, [store.items]);

  const recentItems = useMemo(
    () => store.recentIds.map((id) => store.items.find((i) => i.id === id)).filter(Boolean) as MediaItem[],
    [store.items, store.recentIds]
  );

  const groupedMusic = useMemo(() => {
    const groups = new Map<string, MediaItem[]>();
    for (const item of musicItems) {
      const key =
        musicTab === 'albums'
          ? item.album || 'Unknown album'
          : musicTab === 'artists'
            ? item.artist || 'Unknown artist'
            : (item.title[0] || '#').toUpperCase();
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(item);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [musicItems, musicTab]);

  const selectedPlaylist = store.playlists.find((p) => p.id === selectedPlaylistId) ?? store.playlists[0] ?? null;

  const createPlaylist = () => {
    const name = newPlaylistName.trim() || `Playlist ${store.playlists.length + 1}`;
    const pl: Playlist = { id: `pl-${Date.now()}`, name, itemIds: [] };
    setStore((s) => ({ ...s, playlists: [...s.playlists, pl] }));
    setSelectedPlaylistId(pl.id);
    setNewPlaylistName('');
  };

  const navItems: { id: ViewId; label: string; icon: typeof Home }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'music', label: 'Music library', icon: Music },
    { id: 'video', label: 'Video library', icon: Film },
    { id: 'queue', label: 'Play queue', icon: ListVideo },
    { id: 'playlists', label: 'Playlists', icon: ListMusic },
  ];

  // Auto-hide bottom playback bar after 3s idle in fullscreen while playing
  const resetIdleTimer = useCallback(() => {
    setControlsIdle(false);
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    if (isFullscreen && isPlaying && !footerHover && !showSettings) {
      idleTimerRef.current = window.setTimeout(() => {
        setControlsIdle(true);
      }, 3000);
    }
  }, [footerHover, isFullscreen, isPlaying, showSettings]);

  useEffect(() => {
    if (!isFullscreen || !isPlaying || footerHover || showSettings) {
      setControlsIdle(false);
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      return;
    }
    resetIdleTimer();
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [footerHover, isFullscreen, isPlaying, resetIdleTimer, showSettings]);

  const hideTitleBar = isMaximized || isFullscreen;
  const hideBottomBar = isFullscreen && isPlaying && controlsIdle && !footerHover && !showSettings;

  return (
    <div
      className={`relative flex h-full w-full flex-col bg-[#09090B] text-[#F4F1EA] ${hideBottomBar ? 'cursor-none' : ''}`}
      style={{ ['--accent' as string]: store.accent }}
      onMouseMove={resetIdleTimer}
      onPointerMove={resetIdleTimer}
      onMouseDown={resetIdleTimer}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        loadLocalFile(e.dataTransfer.files?.[0]);
      }}
    >
      {/* Hidden native media element (master clock) */}
      <video
        ref={videoRef}
        src={currentItem?.url}
        playsInline
        preload="auto"
        className="hidden"
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          setDuration(v.duration || 0);
          v.volume = volume;
          v.muted = muted;
          v.playbackRate = rate;
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={playNext}
        onError={() => {
          if (currentItem) setError('Codec unsupported or requires FFmpeg transcoding.');
        }}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept={`${AUDIO_ACCEPT},${VIDEO_ACCEPT}`}
        className="hidden"
        onChange={(e) => {
          loadLocalFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <input
        ref={folderInputRef}
        type="file"
        multiple
        // @ts-expect-error webkitdirectory is standard in Chromium/Electron browsers
        webkitdirectory=""
        directory=""
        className="hidden"
        onChange={(e) => {
          handleBrowserFolder(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Invisible top-edge hover trigger strip (maximized or fullscreen) */}
      {hideTitleBar && !titleHover && (
        <div
          onMouseEnter={() => setTitleHover(true)}
          className="fixed inset-x-0 top-0 z-50 h-3"
        />
      )}

      {/* Frameless Title Bar */}
      <header
        onMouseLeave={() => hideTitleBar && setTitleHover(false)}
        className={
          hideTitleBar
            ? `fixed inset-x-0 top-0 z-50 flex h-9 items-center justify-between bg-[#0C0C0F]/90 px-3 backdrop-blur-xl transition-all duration-200 ${
                titleHover
                  ? 'translate-y-0 opacity-100 pointer-events-auto'
                  : '-translate-y-full opacity-0 pointer-events-none'
              }`
            : 'drag-region flex h-9 shrink-0 items-center justify-between bg-[#0C0C0F] px-3'
        }
      >
        <div className="flex items-center gap-2">
          {view === 'nowplaying' && (
            <button
              onClick={() => setView(prevView)}
              aria-label="Back"
              title="Back"
              className="no-drag flex h-6 w-6 items-center justify-center rounded text-[#A19E95] transition-colors hover:bg-white/10 hover:text-[#F4F1EA]"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          )}
          <span className="font-mono text-[11px] tracking-wider text-[#F4F1EA]">
            ASCII<span className="text-[#A19E95]">/</span>PLAYER
          </span>
          {currentItem && view !== 'nowplaying' && (
            <button
              onClick={() => {
                setPrevView(view);
                setView('nowplaying');
              }}
              className="no-drag ml-2 truncate max-w-[260px] rounded px-2 py-0.5 text-[11px] text-[#A19E95] hover:bg-white/5 hover:text-[#F4F1EA]"
            >
              Now playing: {currentItem.title}
            </button>
          )}
        </div>

        <div className="no-drag flex items-center gap-1">
          {view === 'nowplaying' && currentItem?.kind === 'video' && (
            <button
              onClick={() => setShowStats((s) => !s)}
              title="Toggle FPS & resolution"
              className={`flex h-6 w-6 items-center justify-center rounded ${
                showStats ? 'bg-white/10 text-[#F4F1EA]' : 'text-[#A19E95] hover:text-[#F4F1EA]'
              }`}
            >
              <Activity className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          )}
          {window.electronAPI && (
            <>
              <button onClick={() => window.electronAPI?.minimize()} aria-label="Minimize" className="flex h-7 w-8 items-center justify-center rounded text-[#A19E95] hover:bg-white/10 hover:text-[#F4F1EA]">
                <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
              <button onClick={() => window.electronAPI?.maximize()} aria-label="Maximize" className="flex h-7 w-8 items-center justify-center rounded text-[#A19E95] hover:bg-white/10 hover:text-[#F4F1EA]">
                {isMaximized ? <Square className="h-3 w-3" strokeWidth={1.75} /> : <Maximize2 className="h-3 w-3" strokeWidth={1.75} />}
              </button>
              <button onClick={() => window.electronAPI?.close()} aria-label="Close" className="flex h-7 w-8 items-center justify-center rounded text-[#A19E95] hover:bg-red-500/20 hover:text-red-300">
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </>
          )}
        </div>
      </header>

      {/* Body: Static Sidebar (hidden completely in Now Playing / Fullscreen) + Main Content */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {view !== 'nowplaying' && !isFullscreen && (
          <aside className="flex w-56 shrink-0 flex-col border-r border-white/10 bg-[#0D0D10]/95">
            <div className="p-3 pb-2">
              <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#141418] px-2.5 py-1.5">
                <Search className="h-3.5 w-3.5 shrink-0 text-[#A19E95]" strokeWidth={1.75} />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search"
                  className="w-full bg-transparent text-xs text-[#F4F1EA] placeholder:text-[#A19E95]/70 focus:outline-none"
                />
              </div>
            </div>

            <nav className="flex-1 space-y-0.5 px-2 py-2">
              {navItems.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => setView(id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                    view === id ? 'bg-white/10 font-medium text-[#F4F1EA]' : 'text-[#A19E95] hover:bg-white/5 hover:text-[#F4F1EA]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} style={view === id ? { color: store.accent } : undefined} />
                  <span className="truncate">{label}</span>
                </button>
              ))}
            </nav>

            <div className="p-2">
              <button
                onClick={() => setView('settings')}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                  view === 'settings' ? 'bg-white/10 font-medium text-[#F4F1EA]' : 'text-[#A19E95] hover:bg-white/5 hover:text-[#F4F1EA]'
                }`}
              >
                <Settings className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span>Settings</span>
              </button>
            </div>
          </aside>
        )}

        {/* Main Content Area */}
        <main className="ascii-bg relative flex min-w-0 flex-1 flex-col overflow-hidden">
          {view === 'nowplaying' ? (
            <div
              className="relative flex h-full w-full items-center justify-center overflow-hidden"
              onClick={currentItem ? togglePlay : undefined}
              onDoubleClick={toggleFullscreen}
              onWheel={(e) => {
                if (!e.ctrlKey) return;
                e.preventDefault();
                const delta = e.deltaY > 0 ? 1 : -1;
                setSettings((s) => ({
                  ...s,
                  charSize: Math.max(4, Math.min(24, s.charSize + delta)),
                }));
              }}
            >
              <canvas
                ref={canvasRef}
                className="absolute inset-0 h-full w-full block"
                style={
                  settings.glow && settings.mode !== 'halfblock' && currentItem?.kind === 'video'
                    ? { filter: settings.colorMode === 'crt' ? 'drop-shadow(0 0 6px rgba(74,222,128,0.35))' : settings.colorMode === 'amber' ? 'drop-shadow(0 0 6px rgba(244,201,131,0.35))' : 'drop-shadow(0 0 5px rgba(244,241,234,0.22))' }
                    : undefined
                }
              />
              {currentItem?.kind === 'video' && showStats && (
                <div className="pointer-events-none absolute left-3 top-3 z-20 flex items-center gap-2 rounded-md border border-white/10 bg-[#09090B]/70 px-2 py-1 font-mono text-[11px] tabular-nums text-[#A19E95] backdrop-blur-md">
                  <span className="text-[#F4F1EA]">{stats.fps} fps</span>
                  <span className="text-white/20">·</span>
                  <span>{stats.cols}×{stats.rows}</span>
                </div>
              )}
              {!currentItem && (
                <div className="relative z-10 flex flex-col items-center gap-4 text-center">
                  <p className="text-sm text-[#A19E95]">Nothing playing yet.</p>
                  <button onClick={() => fileInputRef.current?.click()} className="flex h-9 items-center gap-2 rounded-lg bg-[#F4F1EA] px-4 text-xs font-medium text-[#09090B]">
                    <Upload className="h-3.5 w-3.5" /> Open file
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto px-6 py-5">
              {/* HOME */}
              {view === 'home' && (
                <div className="space-y-6">
                  <div className="flex items-center justify-between">
                    <h1 className="text-2xl font-medium tracking-tight">Home</h1>
                    <button onClick={() => fileInputRef.current?.click()} className="flex h-9 items-center gap-2 rounded-lg bg-[#F4F1EA] px-3.5 text-xs font-medium text-[#09090B]">
                      <Upload className="h-3.5 w-3.5" /> Open file
                    </button>
                  </div>

                  {recentItems.length === 0 ? (
                    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/15 py-16 text-center">
                      <p className="mb-1 text-sm font-medium text-[#F4F1EA]">Drop a video or audio file to play</p>
                      <p className="mb-4 text-xs text-[#A19E95]">Or add folders from Music library, Video library, or Settings.</p>
                      <div className="flex gap-2">
                        <button onClick={() => addFolder('music')} className="flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 text-xs text-[#F4F1EA] hover:bg-white/10">
                          <FolderPlus className="h-3.5 w-3.5" /> Add music folder
                        </button>
                        <button onClick={() => addFolder('video')} className="flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 text-xs text-[#F4F1EA] hover:bg-white/10">
                          <FolderPlus className="h-3.5 w-3.5" /> Add video folder
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <h2 className="mb-3 text-xs font-medium uppercase tracking-wider text-[#A19E95]">Recently played</h2>
                      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        {recentItems.map((item) => (
                          <button
                            key={item.id}
                            onClick={() => playItem(item)}
                            className="flex min-w-0 flex-col gap-1.5 overflow-hidden rounded-lg border border-white/10 bg-[#121216] p-3 text-left transition-colors hover:bg-[#19191E]"
                          >
                            <div className="flex h-20 w-full items-center justify-center rounded bg-[#09090B] text-[#A19E95]">
                              {item.kind === 'video' ? <Film className="h-6 w-6" /> : <Music className="h-6 w-6" />}
                            </div>
                            <span className="w-full truncate text-xs font-medium text-[#F4F1EA]">{item.title}</span>
                            <span className="w-full truncate text-[11px] text-[#A19E95]">{item.artist}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* MUSIC LIBRARY */}
              {view === 'music' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h1 className="text-2xl font-medium tracking-tight">Music</h1>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => addFolder('music')}
                        className="flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 text-xs text-[#F4F1EA] hover:bg-white/10"
                      >
                        <FolderPlus className="h-3.5 w-3.5" /> Add folder
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-2">
                    <div className="flex gap-4">
                      {(['songs', 'albums', 'artists'] as const).map((t) => (
                        <button
                          key={t}
                          onClick={() => setMusicTab(t)}
                          className={`pb-1.5 text-xs capitalize transition-colors ${
                            musicTab === t ? 'border-b-2 border-[#F4F1EA] font-medium text-[#F4F1EA]' : 'text-[#A19E95] hover:text-[#F4F1EA]'
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-2 text-xs">
                      <button
                        disabled={musicItems.length === 0}
                        onClick={() => {
                          const pick = musicItems[Math.floor(Math.random() * musicItems.length)];
                          setShuffle(true);
                          playItem(pick, musicItems);
                        }}
                        className="flex h-7 items-center gap-1.5 rounded bg-[#F4F1EA] px-2.5 text-[11px] font-medium text-[#09090B] disabled:opacity-40"
                      >
                        <Shuffle className="h-3 w-3" /> Shuffle and play
                      </button>
                      <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as 'title' | 'year' | 'duration')}
                        className="h-7 rounded border border-white/10 bg-[#141418] px-2 text-[11px] text-[#F4F1EA]"
                      >
                        <option value="title">Sort: A–Z</option>
                        <option value="year">Sort: Year</option>
                        <option value="duration">Sort: Duration</option>
                      </select>
                      <select
                        value={genreFilter}
                        onChange={(e) => setGenreFilter(e.target.value)}
                        className="h-7 rounded border border-white/10 bg-[#141418] px-2 text-[11px] text-[#F4F1EA]"
                      >
                        <option value="all">Genre: All</option>
                        {genres.map((g) => (
                          <option key={g} value={g}>{g}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {groupedMusic.length === 0 ? (
                    <p className="py-12 text-center text-xs text-[#A19E95]">No music files yet. Click “Add folder” to scan your library.</p>
                  ) : (
                    <div className="space-y-4">
                      {groupedMusic.map(([header, items]) => (
                        <section key={header}>
                          <div className="mb-1.5 font-mono text-sm font-medium" style={{ color: store.accent }}>{header}</div>
                          <div className="divide-y divide-white/5">
                            {items.map((item) => (
                              <div
                                key={item.id}
                                onClick={() => playItem(item, musicItems)}
                                className={`grid cursor-pointer grid-cols-[1fr_1fr_1fr_64px] items-center gap-3 rounded px-2 py-2 text-xs transition-colors hover:bg-white/5 ${
                                  currentItem?.id === item.id ? 'bg-white/10 text-[#F4F1EA]' : 'text-[#A19E95]'
                                }`}
                              >
                                <span className="truncate font-medium text-[#F4F1EA]">{item.title}</span>
                                <span className="truncate">{item.artist}</span>
                                <span className="truncate">{item.album}</span>
                                <span className="text-right font-mono text-[11px] tabular-nums">{formatTime(item.duration)}</span>
                              </div>
                            ))}
                          </div>
                        </section>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* VIDEO LIBRARY */}
              {view === 'video' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h1 className="text-2xl font-medium tracking-tight">Videos</h1>
                    <button
                      onClick={() => addFolder('video')}
                      className="flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 text-xs text-[#F4F1EA] hover:bg-white/10"
                    >
                      <FolderPlus className="h-3.5 w-3.5" /> Add folder
                    </button>
                  </div>

                  {videoItems.length === 0 ? (
                    <p className="py-12 text-center text-xs text-[#A19E95]">No video files yet. Click “Add folder” or drag and drop a video.</p>
                  ) : (
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                      {videoItems.map((item) => (
                        <button
                          key={item.id}
                          onClick={() => playItem(item, videoItems, true)}
                          className="flex min-w-0 flex-col gap-1.5 overflow-hidden rounded-lg border border-white/10 bg-[#121216] p-2.5 text-left transition-colors hover:bg-[#19191E]"
                        >
                          <div className="flex h-24 w-full items-center justify-center rounded bg-[#09090B] text-[#A19E95]">
                            <Film className="h-7 w-7" />
                          </div>
                          <span className="w-full truncate text-xs font-medium text-[#F4F1EA]">{item.title}</span>
                          <span className="w-full truncate font-mono text-[10px] text-[#A19E95]">{item.ext.toUpperCase()} {item.duration ? `· ${formatTime(item.duration)}` : ''}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* PLAY QUEUE */}
              {view === 'queue' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h1 className="text-2xl font-medium tracking-tight">Play queue</h1>
                    <div className="flex gap-2">
                      <button
                        disabled={queue.length === 0}
                        onClick={() => {
                          const pl: Playlist = { id: `pl-${Date.now()}`, name: `Queue ${new Date().toLocaleDateString()}`, itemIds: queue.map((i) => i.id) };
                          setStore((s) => ({ ...s, playlists: [...s.playlists, pl] }));
                          setSelectedPlaylistId(pl.id);
                          setView('playlists');
                        }}
                        className="h-8 rounded-lg border border-white/10 bg-white/5 px-3 text-xs text-[#F4F1EA] disabled:opacity-40"
                      >
                        Save as playlist
                      </button>
                      <button
                        disabled={queue.length === 0}
                        onClick={() => {
                          setQueue([]);
                          setCurrentIdx(-1);
                          setIsPlaying(false);
                        }}
                        className="h-8 rounded-lg border border-white/10 bg-white/5 px-3 text-xs text-[#A19E95] hover:text-red-300 disabled:opacity-40"
                      >
                        Clear queue
                      </button>
                    </div>
                  </div>
                  {queue.length === 0 ? (
                    <p className="py-12 text-center text-xs text-[#A19E95]">Queue is empty.</p>
                  ) : (
                    <div className="divide-y divide-white/5">
                      {queue.map((item, idx) => (
                        <div key={`${item.id}-${idx}`} className="flex items-center justify-between gap-3 px-2 py-2 text-xs hover:bg-white/5">
                          <button onClick={() => setCurrentIdx(idx)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                            <span className="w-5 font-mono text-[10px] text-[#A19E95]">{idx + 1}</span>
                            <span className={`truncate ${idx === currentIdx ? 'font-medium text-[#F4F1EA]' : 'text-[#A19E95]'}`}>{item.title}</span>
                          </button>
                          <button
                            onClick={() => setQueue((q) => q.filter((_, i) => i !== idx))}
                            className="text-[#A19E95] hover:text-red-300"
                            aria-label="Remove from queue"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* PLAYLISTS */}
              {view === 'playlists' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <h1 className="text-2xl font-medium tracking-tight">Playlists</h1>
                    <div className="flex gap-2">
                      <input
                        value={newPlaylistName}
                        onChange={(e) => setNewPlaylistName(e.target.value)}
                        placeholder="New playlist name"
                        className="h-8 rounded-lg border border-white/10 bg-[#141418] px-2.5 text-xs text-[#F4F1EA] placeholder:text-[#A19E95]/60 focus:outline-none"
                      />
                      <button onClick={createPlaylist} className="flex h-8 items-center gap-1 rounded-lg bg-[#F4F1EA] px-3 text-xs font-medium text-[#09090B]">
                        <Plus className="h-3.5 w-3.5" /> Create
                      </button>
                    </div>
                  </div>
                  <div className="grid gap-4 md:grid-cols-[200px_1fr]">
                    <div className="space-y-1">
                      {store.playlists.map((pl) => (
                        <button
                          key={pl.id}
                          onClick={() => setSelectedPlaylistId(pl.id)}
                          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs ${
                            selectedPlaylist?.id === pl.id ? 'bg-white/10 font-medium text-[#F4F1EA]' : 'text-[#A19E95] hover:bg-white/5'
                          }`}
                        >
                          <span className="truncate">{pl.name}</span>
                          <span className="font-mono text-[10px]">{pl.itemIds.length}</span>
                        </button>
                      ))}
                      {store.playlists.length === 0 && <p className="text-xs text-[#A19E95]">No playlists yet.</p>}
                    </div>
                    {selectedPlaylist && (
                      <div className="rounded-xl border border-white/10 bg-[#111114] p-4">
                        <div className="mb-3 flex items-center justify-between">
                          <h2 className="text-sm font-medium">{selectedPlaylist.name}</h2>
                          <button
                            onClick={() => setStore((s) => ({ ...s, playlists: s.playlists.filter((p) => p.id !== selectedPlaylist.id) }))}
                            className="text-xs text-[#A19E95] hover:text-red-300"
                          >
                            Delete
                          </button>
                        </div>
                        {selectedPlaylist.itemIds.length === 0 ? (
                          <p className="text-xs text-[#A19E95]">Empty playlist. Save a play queue to populate it.</p>
                        ) : (
                          <div className="divide-y divide-white/5">
                            {selectedPlaylist.itemIds.map((id) => {
                              const it = store.items.find((x) => x.id === id);
                              if (!it) return null;
                              return (
                                <div key={id} className="flex items-center justify-between py-2 text-xs">
                                  <button onClick={() => playItem(it)} className="truncate text-[#F4F1EA] hover:underline">{it.title}</button>
                                  <button
                                    onClick={() =>
                                      setStore((s) => ({
                                        ...s,
                                        playlists: s.playlists.map((p) =>
                                          p.id === selectedPlaylist.id ? { ...p, itemIds: p.itemIds.filter((x) => x !== id) } : p
                                        ),
                                      }))
                                    }
                                    className="text-[#A19E95] hover:text-red-300"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* SETTINGS */}
              {view === 'settings' && (
                <div className="max-w-2xl space-y-5">
                  <h1 className="text-2xl font-medium tracking-tight">Settings</h1>
                  <div className="flex gap-4 border-b border-white/10 pb-2">
                    {(['libraries', 'playback', 'theme'] as const).map((t) => (
                      <button
                        key={t}
                        onClick={() => setSettingsTab(t)}
                        className={`pb-1.5 text-xs capitalize ${
                          settingsTab === t ? 'border-b-2 border-[#F4F1EA] font-medium text-[#F4F1EA]' : 'text-[#A19E95] hover:text-[#F4F1EA]'
                        }`}
                      >
                        {t === 'playback' ? 'Playback & ASCII' : t === 'theme' ? 'Personalisation' : 'Libraries'}
                      </button>
                    ))}
                  </div>

                  {settingsTab === 'libraries' && (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-[#A19E95]">
                          {window.electronAPI ? 'Folders scanned recursively for audio & video.' : 'Folder scanning requires Electron desktop mode.'}
                        </span>
                        <button
                          onClick={() => refreshLibraries()}
                          disabled={scanning || !window.electronAPI}
                          className="flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 text-xs text-[#F4F1EA] disabled:opacity-40"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} /> Refresh libraries
                        </button>
                      </div>
                      <FolderList title="Music folders" folders={store.musicFolders} onAdd={() => addFolder('music')} onRemove={(f) => refreshLibraries(store.musicFolders.filter((x) => x !== f), store.videoFolders)} />
                      <FolderList title="Video folders" folders={store.videoFolders} onAdd={() => addFolder('video')} onRemove={(f) => refreshLibraries(store.musicFolders, store.videoFolders.filter((x) => x !== f))} />
                    </div>
                  )}

                  {settingsTab === 'playback' && (
                    <div className="space-y-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[#A19E95]">Detected GPU</span>
                        <span className="font-mono text-[#F4F1EA]">{gpuInfo ? `${gpuInfo.hasDedicatedGpu ? 'Dedicated' : 'Integrated'} · ${gpuInfo.name}` : 'Browser mode'}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#A19E95]">Default ASCII mode</span>
                        <span className="font-mono text-[#F4F1EA]">{settings.mode}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#A19E95]">Resolution preset</span>
                        <span className="font-mono uppercase text-[#F4F1EA]">{settings.resolution}</span>
                      </div>
                    </div>
                  )}

                  {settingsTab === 'theme' && (
                    <div className="space-y-3">
                      <div className="text-xs text-[#A19E95]">Accent color</div>
                      <div className="flex gap-2">
                        {ACCENTS.map((c) => (
                          <button
                            key={c}
                            onClick={() => setStore((s) => ({ ...s, accent: c }))}
                            className={`h-7 w-7 rounded-full border-2 ${store.accent === c ? 'border-white scale-110' : 'border-transparent'}`}
                            style={{ background: c }}
                            aria-label={`Accent ${c}`}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="absolute bottom-4 left-1/2 z-30 -translate-x-1/2 rounded-lg border border-red-400/25 bg-[#181012]/90 px-3.5 py-2 text-xs text-red-200 backdrop-blur-md">
              {error}
            </div>
          )}

          {isDragging && (
            <div className="pointer-events-none absolute inset-4 z-40 flex items-center justify-center rounded-xl border border-dashed border-[#F4F1EA]/60 bg-[#09090B]/75 backdrop-blur-sm">
              <span className="font-mono text-sm tracking-wide text-[#F4F1EA]">Release to load media</span>
            </div>
          )}
        </main>
      </div>

      {/* ASCII Engine Popover */}
      {showSettings && (
        <aside className="absolute bottom-20 right-4 z-40 w-72 rounded-xl border border-white/10 bg-[#111114]/95 p-4 text-xs shadow-2xl backdrop-blur-xl">
          <div className="mb-3 flex items-center justify-between">
            <span className="font-medium text-[#F4F1EA]">ASCII engine</span>
            <button onClick={() => setSettings(DEFAULT_SETTINGS)} className="text-[11px] text-[#A19E95] hover:text-[#F4F1EA]">Reset</button>
          </div>
          <div className="space-y-3">
            <div>
              <div className="mb-1.5 text-[11px] text-[#A19E95]">Render mode</div>
              <div className="grid grid-cols-2 gap-1">
                {RENDER_MODES.map((m) => (
                  <button key={m.id} onClick={() => setSettings((s) => ({ ...s, mode: m.id }))} className={`rounded-md px-2 py-1.5 text-[11px] ${settings.mode === m.id ? 'bg-[#F4F1EA] text-[#09090B] font-medium' : 'bg-white/5 text-[#A19E95] hover:bg-white/10 hover:text-[#F4F1EA]'}`}>
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-[11px] text-[#A19E95]">Color palette</div>
              <div className="grid grid-cols-2 gap-1">
                {COLOR_MODES.map((c) => (
                  <button key={c.id} onClick={() => setSettings((s) => ({ ...s, colorMode: c.id }))} className={`rounded-md px-2 py-1.5 text-[11px] ${settings.colorMode === c.id ? 'bg-[#F4F1EA] text-[#09090B] font-medium' : 'bg-white/5 text-[#A19E95] hover:bg-white/10 hover:text-[#F4F1EA]'}`}>
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-[11px] text-[#A19E95]">Resolution</div>
              <div className="grid grid-cols-5 gap-1">
                {RESOLUTIONS.map((r) => (
                  <button key={r.id} onClick={() => setSettings((s) => ({ ...s, resolution: r.id }))} className={`rounded-md px-1 py-1.5 text-[10px] ${settings.resolution === r.id ? 'bg-[#F4F1EA] text-[#09090B] font-medium' : 'bg-white/5 text-[#A19E95] hover:bg-white/10 hover:text-[#F4F1EA]'}`}>
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="text-[#A19E95]">Frame Rate Cap</span>
                {gpuInfo && <span title={gpuInfo.name} className="font-mono text-[10px] text-[#A19E95]">{gpuInfo.hasDedicatedGpu ? 'Dedicated GPU' : 'Integrated GPU'}</span>}
              </div>
              <div className="grid grid-cols-5 gap-1">
                {FPS_CAPS.map((f) => (
                  <button key={String(f.id)} onClick={() => setSettings((s) => ({ ...s, fpsCap: f.id }))} className={`rounded-md px-1 py-1.5 text-[10px] ${settings.fpsCap === f.id ? 'bg-[#F4F1EA] text-[#09090B] font-medium' : 'bg-white/5 text-[#A19E95] hover:bg-white/10 hover:text-[#F4F1EA]'}`}>
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            <SliderRow label="Cell size" value={`${settings.charSize}px`} min={4} max={24} step={1} val={settings.charSize} onChange={(v) => setSettings((s) => ({ ...s, charSize: v }))} />
            <SliderRow label="Brightness" value={settings.brightness.toFixed(2)} min={-0.5} max={0.5} step={0.02} val={settings.brightness} onChange={(v) => setSettings((s) => ({ ...s, brightness: v }))} />
            <SliderRow label="Contrast" value={settings.contrast.toFixed(2)} min={0.5} max={2} step={0.04} val={settings.contrast} onChange={(v) => setSettings((s) => ({ ...s, contrast: v }))} />
            <SliderRow label="Saturation" value={settings.saturation.toFixed(2)} min={0} max={2} step={0.05} val={settings.saturation} onChange={(v) => setSettings((s) => ({ ...s, saturation: v }))} />
            <div className="flex justify-between pt-1">
              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[#A19E95]">
                <input type="checkbox" checked={settings.sharpEdges} onChange={(e) => setSettings((s) => ({ ...s, sharpEdges: e.target.checked }))} className="accent-[#F4F1EA]" />
                Sharp edges
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[#A19E95]">
                <input type="checkbox" checked={settings.glow} onChange={(e) => setSettings((s) => ({ ...s, glow: e.target.checked }))} className="accent-[#F4F1EA]" />
                Glow
              </label>
            </div>
          </div>
        </aside>
      )}

      {/* Persistent Bottom Playback Bar */}
      <footer
        onMouseEnter={() => setFooterHover(true)}
        onMouseLeave={() => setFooterHover(false)}
        className={`${
          isFullscreen
            ? 'fixed inset-x-0 bottom-0 z-40 transition-all duration-200 ' +
              (hideBottomBar
                ? 'translate-y-full opacity-0 pointer-events-none'
                : 'translate-y-0 opacity-100 pointer-events-auto')
            : 'relative shrink-0'
        } overflow-hidden border-t border-white/10 bg-[#0C0C0F]/90 px-4 py-2 backdrop-blur-md`}
      >
        {currentItem?.kind === 'audio' && (
          <canvas
            ref={barCanvasRef}
            className="pointer-events-none absolute inset-0 z-0 h-full w-full opacity-[0.22]"
          />
        )}
        <div className="relative z-10 mb-1.5 flex items-center gap-2.5">
          <span className="w-11 font-mono text-[10px] tabular-nums text-[#A19E95]">{formatTime(currentTime)}</span>
          <input
            type="range"
            aria-label="Seek timeline"
            min={0}
            max={duration || 1}
            step={0.05}
            value={Math.min(currentTime, duration || 1)}
            onChange={(e) => seek(Number(e.target.value))}
            className="player-range flex-1"
          />
          <span className="w-11 text-right font-mono text-[10px] tabular-nums text-[#A19E95]">{formatTime(duration)}</span>
        </div>

        <div className="relative z-10 grid grid-cols-3 items-center gap-4">
          {/* Left: Track Info */}
          <button
            onClick={() => {
              if (!currentItem) return;
              if (view !== 'nowplaying') setPrevView(view);
              setView('nowplaying');
            }}
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            {currentItem?.coverArt ? (
              <img
                src={currentItem.coverArt}
                alt={currentItem.title}
                className="h-9 w-9 shrink-0 rounded object-cover"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-[#18181D] text-[#A19E95]">
                {currentItem?.kind === 'video' ? <Film className="h-4 w-4" /> : <Music className="h-4 w-4" />}
              </div>
            )}
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-[#F4F1EA]">{currentItem ? currentItem.title : 'Nothing playing'}</div>
              <div className="truncate text-[10px] text-[#A19E95]">{currentItem ? `${currentItem.artist} • ${currentItem.album}` : 'Open a file or select from library'}</div>
            </div>
          </button>

          {/* Center: Transport */}
          <div className="flex items-center justify-center gap-2">
            <button onClick={() => setShuffle((s) => !s)} aria-label="Shuffle" className={`flex h-7 w-7 items-center justify-center rounded ${shuffle ? 'text-[#F4F1EA]' : 'text-[#A19E95] hover:text-[#F4F1EA]'}`}>
              <Shuffle className="h-3.5 w-3.5" />
            </button>
            <button onClick={playPrev} aria-label="Previous" className="flex h-7 w-7 items-center justify-center rounded text-[#A19E95] hover:text-[#F4F1EA]">
              <SkipBack className="h-4 w-4" />
            </button>
            <button onClick={togglePlay} aria-label={isPlaying ? 'Pause' : 'Play'} className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F4F1EA] text-[#09090B]">
              {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-[0.5px]" />}
            </button>
            <button onClick={playNext} aria-label="Next" className="flex h-7 w-7 items-center justify-center rounded text-[#A19E95] hover:text-[#F4F1EA]">
              <SkipForward className="h-4 w-4" />
            </button>
            <button
              onClick={() => setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'))}
              aria-label="Repeat"
              className={`flex h-7 w-7 items-center justify-center rounded ${repeat !== 'off' ? 'text-[#F4F1EA]' : 'text-[#A19E95] hover:text-[#F4F1EA]'}`}
            >
              {repeat === 'one' ? <Repeat1 className="h-3.5 w-3.5" /> : <Repeat className="h-3.5 w-3.5" />}
            </button>
          </div>

          {/* Right: Volume + Engine + Speed + Fullscreen */}
          <div className="flex items-center justify-end gap-1.5">
            <button onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'} className="flex h-7 w-7 items-center justify-center rounded text-[#A19E95] hover:text-[#F4F1EA]">
              {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <input type="range" aria-label="Volume" min={0} max={1} step={0.02} value={muted ? 0 : volume} onChange={(e) => changeVolume(Number(e.target.value))} className="player-range w-20" />
            <button onClick={cycleRate} className="h-7 rounded px-1.5 font-mono text-[11px] tabular-nums text-[#A19E95] hover:text-[#F4F1EA]">{rate}×</button>
            <button onClick={() => setShowSettings((s) => !s)} aria-label="ASCII engine" className={`flex h-7 w-7 items-center justify-center rounded ${showSettings ? 'bg-white/10 text-[#F4F1EA]' : 'text-[#A19E95] hover:text-[#F4F1EA]'}`}>
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
            <button onClick={toggleFullscreen} aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'} className="flex h-7 w-7 items-center justify-center rounded text-[#A19E95] hover:text-[#F4F1EA]">
              {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

function FolderList({ title, folders, onAdd, onRemove }: { title: string; folders: string[]; onAdd: () => void; onRemove: (f: string) => void }) {
  return (
    <div className="rounded-xl border border-white/10 bg-[#111114] p-3.5">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-medium text-[#F4F1EA]">{title}</span>
        <button onClick={onAdd} className="text-[11px] text-[#A19E95] hover:text-[#F4F1EA]">+ Add</button>
      </div>
      {folders.length === 0 ? (
        <p className="text-[11px] text-[#A19E95]">No folders added.</p>
      ) : (
        <div className="space-y-1">
          {folders.map((f) => (
            <div key={f} className="flex items-center justify-between gap-2 text-[11px] text-[#A19E95]">
              <span className="truncate font-mono">{f}</span>
              <button onClick={() => onRemove(f)} className="hover:text-red-300"><X className="h-3.5 w-3.5" /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SliderRow({ label, value, min, max, step, val, onChange }: { label: string; value: string; min: number; max: number; step: number; val: number; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[11px]">
        <span className="text-[#A19E95]">{label}</span>
        <span className="font-mono tabular-nums text-[#F4F1EA]">{value}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={val} onChange={(e) => onChange(Number(e.target.value))} className="player-range w-full" />
    </div>
  );
}
