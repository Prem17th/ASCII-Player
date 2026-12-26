export type MediaKind = 'audio' | 'video';

export interface MediaItem {
  id: string;
  path: string;
  url: string;
  kind: MediaKind;
  ext: string;
  title: string;
  artist: string;
  album: string;
  year: string;
  genre: string;
  duration: number;
  size?: number;
  coverArt?: string;
}

export interface Playlist {
  id: string;
  name: string;
  itemIds: string[];
}

export type ViewId =
  | 'home'
  | 'music'
  | 'video'
  | 'queue'
  | 'playlists'
  | 'nowplaying'
  | 'settings';

export type RepeatMode = 'off' | 'all' | 'one';
export type VisualizerMode = 'bars' | 'waveform' | 'radial';

export interface AppStore {
  musicFolders: string[];
  videoFolders: string[];
  items: MediaItem[];
  playlists: Playlist[];
  recentIds: string[];
  accent: string;
}

export const EMPTY_STORE: AppStore = {
  musicFolders: [],
  videoFolders: [],
  items: [],
  playlists: [],
  recentIds: [],
  accent: '#F4F1EA',
};
