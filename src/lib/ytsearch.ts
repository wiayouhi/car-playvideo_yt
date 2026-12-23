import ytSearch from 'yt-search';

export interface VideoResult {
  videoId: string;
  title: string;
  thumbnail: string;
  channelTitle: string;
  duration: string;
  views?: number;
  ago?: string;
}

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const searchCache = new Map<string, CacheEntry<VideoResult[]>>();
const SEARCH_TTL_MS = 5 * 60 * 1000; // 5 minutes
const FEED_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_CACHE_SIZE = 150;

function setCache(key: string, data: VideoResult[], ttlMs: number) {
  if (searchCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = searchCache.keys().next().value;
    if (oldestKey) searchCache.delete(oldestKey);
  }
  searchCache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

function getCache(key: string): VideoResult[] | null {
  const entry = searchCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    searchCache.delete(key);
    return null;
  }
  return entry.data;
}

export function extractVideoId(input: string): string | null {
  const trimmed = input.trim();
  const patterns = [
    /(?:youtube\.com\/watch\?.*v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/|music\.youtube\.com\/watch\?.*v=)([a-zA-Z0-9_-]{11})/,
    /^([a-zA-Z0-9_-]{11})$/,
  ];
  for (const pattern of patterns) {
    const match = trimmed.match(pattern);
    if (match) return match[1];
  }
  return null;
}

function normalizeThumbnail(videoId: string, raw?: string): string {
  if (raw && raw.startsWith('http')) return raw;
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

export async function lookupVideoById(videoId: string): Promise<VideoResult> {
  const cacheKey = `vid:${videoId}`;
  const cached = getCache(cacheKey);
  if (cached && cached[0]) return cached[0];

  // Try yt-search video lookup first (gives duration + views)
  try {
    const info = await ytSearch({ videoId });
    if (info && info.videoId) {
      const result: VideoResult = {
        videoId: info.videoId,
        title: info.title || `Video ${videoId}`,
        thumbnail: normalizeThumbnail(info.videoId, info.thumbnail || info.image),
        channelTitle: info.author?.name || '',
        duration: info.timestamp || '',
        views: info.views,
        ago: info.ago,
      };
      setCache(cacheKey, [result], FEED_TTL_MS);
      return result;
    }
  } catch (err) {
    console.warn('yt-search video lookup failed, trying oEmbed:', err);
  }

  // Fast oEmbed fallback (free, no key, no quota)
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`;
    const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const data = await res.json();
      const result: VideoResult = {
        videoId,
        title: data.title || `Video ${videoId}`,
        thumbnail: normalizeThumbnail(videoId, data.thumbnail_url),
        channelTitle: data.author_name || '',
        duration: '',
      };
      setCache(cacheKey, [result], FEED_TTL_MS);
      return result;
    }
  } catch (err) {
    console.warn('oEmbed lookup failed:', err);
  }

  return {
    videoId,
    title: `วิดีโอ ${videoId}`,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    channelTitle: 'YouTube',
    duration: '',
  };
}

export async function searchYouTubeUnlimited(query: string, limit = 14, page = 1): Promise<VideoResult[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  // Direct URL or Video ID
  const directId = extractVideoId(cleanQuery);
  if (directId) {
    const video = await lookupVideoById(directId);
    return [video];
  }

  const cacheKey = `q:${cleanQuery.toLowerCase()}:${limit}:${page}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  try {
    const result = await ytSearch({ query: cleanQuery, pageStart: (page - 1) * 3 + 1, pageEnd: page * 3 } as unknown as string);
    const videos: VideoResult[] = (result.videos || [])
      .filter((v) => v && v.videoId && v.title)
      .slice(0, limit)
      .map((v) => ({
        videoId: v.videoId,
        title: v.title,
        thumbnail: normalizeThumbnail(v.videoId, v.thumbnail || v.image),
        channelTitle: v.author?.name || '',
        duration: v.timestamp || '',
        views: v.views,
        ago: v.ago,
      }));

    if (videos.length > 0) {
      setCache(cacheKey, videos, SEARCH_TTL_MS);
    }
    return videos;
  } catch (err) {
    console.error('yt-search keyword error:', err);
    return [];
  }
}

export async function findAutoplayCandidate(
  lastTitle: string,
  channelTitle: string,
  existingVideoIds: string[]
): Promise<VideoResult | null> {
  const cleanedTitle = lastTitle
    .replace(/\[.*?\]|\(.*?\)|official\s*(music\s*)?video|lyric(s)?|audio|mv|4k|hd/gi, '')
    .replace(/[-|•]+/g, ' ')
    .trim();

  const searchTerms = [
    channelTitle ? `${channelTitle} เพลง` : '',
    cleanedTitle ? `${cleanedTitle} music` : '',
    'เพลงไทย ฮิต ฟังสบาย',
  ].filter(Boolean);

  for (const term of searchTerms) {
    const results = await searchYouTubeUnlimited(term, 15);
    const candidate = results.find(
      (v) => v.videoId && !existingVideoIds.includes(v.videoId)
    );
    if (candidate) return candidate;
  }
  return null;
}

export const FEED_CATEGORIES: { id: string; label: string; query: string }[] = [
  { id: 'energize', label: 'กระปรี้กระเปร่า', query: 'เพลงไทยมันส์ๆ ฮิต 2026 official mv' },
  { id: 'relax', label: 'ผ่อนคลาย', query: 'เพลงไทยฟังสบาย ผ่อนคลาย official mv' },
  { id: 'feelgood', label: 'รู้สึกดี', query: 'เพลงไทยอารมณ์ดี ฟังเพลิน official mv' },
  { id: 'workout', label: 'ออกกำลังกาย', query: 'workout music mix high energy hits' },
  { id: 'drive', label: 'ขับรถ', query: 'เพลงขับรถกลางคืน ชิลๆ official mv' },
  { id: 'focus', label: 'โฟกัส', query: 'lofi chill beats focus music' },
  { id: 'trending', label: 'มาแรง', query: 'เพลงไทยฮิต 2026 official mv' },
  { id: 'new', label: 'มาใหม่', query: 'เพลงใหม่ล่าสุด 2026 official mv' },
  { id: 'lukthung', label: 'ลูกทุ่ง', query: 'เพลงลูกทุ่งฮิต official mv' },
  { id: 'rock', label: 'ร็อก', query: 'เพลงร็อกไทยฮิต official mv' },
  { id: 'hiphop', label: 'ฮิปฮอป', query: 'ฮิปฮอปไทย official mv' },
  { id: 'indie', label: 'อินดี้', query: 'เพลงอินดี้ไทย official mv' },
  { id: 'kpop', label: 'K-Pop', query: 'kpop hits official mv' },
  { id: 'global', label: 'สากล', query: 'top pop hits 2026 official music video' },
];

export async function getMusicFeed(categoryId = 'energize', limit = 24, refresh = false): Promise<VideoResult[]> {
  const category = FEED_CATEGORIES.find((c) => c.id === categoryId) || FEED_CATEGORIES[0];
  const cacheKey = `feed:${category.id}:${limit}`;
  if (!refresh) {
    const cached = getCache(cacheKey);
    if (cached) return cached;
  }

  // Slight query rotation on manual refresh so the feed genuinely gives fresh tracks!
  const refreshTerms = ['2026', 'ใหม่ล่าสุด', 'ฮิต', 'playlist', 'live', 'official'];
  const extra = refresh ? ` ${refreshTerms[Math.floor(Math.random() * refreshTerms.length)]}` : '';
  const videos = await searchYouTubeUnlimited(`${category.query}${extra}`, limit);
  if (videos.length > 0) {
    const shuffled = refresh ? [...videos].sort(() => Math.random() - 0.5) : videos;
    setCache(cacheKey, shuffled, FEED_TTL_MS);
    return shuffled;
  }
  return videos;
}
