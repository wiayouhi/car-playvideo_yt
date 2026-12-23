declare module 'yt-search' {
  export interface YTSearchVideo {
    videoId: string;
    title: string;
    thumbnail?: string;
    image?: string;
    timestamp?: string;
    views?: number;
    ago?: string;
    author?: {
      name?: string;
      url?: string;
    };
  }

  export interface YTSearchResult {
    videos: YTSearchVideo[];
    live?: (YTSearchVideo & { status?: 'LIVE' | 'UPCOMING' })[];
  }

  export interface YTSearchPlaylistItem {
    videoId: string;
    title: string;
    thumbnail?: string;
    image?: string;
    duration?: { timestamp?: string; seconds?: number };
    author?: { name?: string };
  }

  export interface YTSearchPlaylistResult {
    listId: string;
    title: string;
    author?: { name?: string };
    thumbnail?: string;
    size?: number;
    videos: YTSearchPlaylistItem[];
  }

  function ytSearch(query: string): Promise<YTSearchResult>;
  function ytSearch(opts: { videoId: string }): Promise<YTSearchVideo>;
  function ytSearch(opts: { listId: string }): Promise<YTSearchPlaylistResult>;
  export default ytSearch;
}
