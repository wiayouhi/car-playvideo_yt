import { musicRadio } from './ytmusic';
import { BusyError, limiter } from './limiter';
import ytSearch from 'yt-search';
import { liveVideoIdFromPage, parseYouTubeInput } from './youtubeLink';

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

const pending = new Map<string, Promise<VideoResult[]>>();
const fastSlot = limiter(8, 60, 8000);
// ตัวสำรองต้องแกะหน้า HTML ซึ่งกิน CPU มาก จึงให้ทำทีละงาน
const slowSlot = limiter(1, 4, 4000);

function normalizeThumbnail(videoId: string, raw?: string): string {
  if (raw && raw.startsWith('http')) return raw;
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

async function withTimeout<T>(promise: Promise<T>, milliseconds: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('YouTube lookup timed out')), milliseconds); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function lookupVideoById(videoId: string): Promise<VideoResult | null> {
  const cacheKey = `vid:${videoId}`;
  const cached = getCache(cacheKey);
  if (cached && cached[0]) return cached[0];

  // oEmbed identifies the exact video without searching for a substitute.
  try {
    const url = 'https://www.youtube.com/oembed?url=' +
      encodeURIComponent('https://www.youtube.com/watch?v=' + videoId) + '&format=json';
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (response.ok) {
      const data = await response.json();
      if (typeof data.title === 'string' && data.title.trim()) {
        const result: VideoResult = {
          videoId, title: data.title,
          thumbnail: normalizeThumbnail(videoId, data.thumbnail_url),
          channelTitle: data.author_name || '', duration: '',
        };
        setCache(cacheKey, [result], FEED_TTL_MS);
        return result;
      }
    }
  } catch (err) {
    console.warn('oEmbed lookup failed, trying yt-search:', err);
  }

  try {
    const info = await withTimeout(ytSearch({ videoId }), 5500);
    if (info && info.videoId === videoId && info.title) {
      const result: VideoResult = {
        videoId, title: info.title,
        thumbnail: normalizeThumbnail(videoId, info.thumbnail || info.image),
        channelTitle: info.author?.name || '',
        duration: info.timestamp && info.timestamp !== '0:00' ? info.timestamp : '',
        views: info.views, ago: info.ago,
      };
      setCache(cacheKey, [result], FEED_TTL_MS);
      return result;
    }
  } catch (err) {
    console.warn('yt-search video lookup failed:', err);
  }
  return null;
}

async function resolveChannelLive(path: string): Promise<string | null> {
  try {
    const response = await fetch('https://www.youtube.com' + path, {
      redirect: 'follow', signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const redirected = parseYouTubeInput(response.url);
    const liveId = liveVideoIdFromPage(await response.text());
    return liveId && (redirected.kind !== 'video' || redirected.videoId === liveId) ? liveId : null;
  } catch {
    return null;
  }
}

export async function resolveYouTubeVideo(input: string): Promise<VideoResult | null> {
  const parsed = parseYouTubeInput(input);
  const id = parsed.kind === 'video' ? parsed.videoId
    : parsed.kind === 'channel-live' ? await resolveChannelLive(parsed.path) : null;
  if (!id) return null;
  const video = await lookupVideoById(id);
  return video && parsed.kind === 'channel-live' ? { ...video, duration: 'LIVE' } : video;
}

// Ask YouTube's JSON search endpoint directly; much lighter than scraping the results page.
async function fastSearch(query: string): Promise<VideoResult[]> {
  try {
    const response = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(2500),
      body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: '2.20250101.00.00', hl: 'th', gl: 'TH' } }, query, params: 'EgIQAQ%3D%3D' }),
    });
    if (!response.ok) return [];
    const videos: VideoResult[] = [];
    type Text = { simpleText?: string; runs?: { text: string }[] };
    const read = (t?: Text) => t?.simpleText || t?.runs?.map((r) => r.text).join('') || '';
    const walk = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      const v = (node as { videoRenderer?: { videoId?: string; title?: Text; ownerText?: Text; lengthText?: Text } }).videoRenderer;
      if (!v) { Object.values(node).forEach(walk); return; }
      if (v.videoId && read(v.title)) videos.push({
        videoId: v.videoId, title: read(v.title), thumbnail: normalizeThumbnail(v.videoId),
        channelTitle: read(v.ownerText), duration: read(v.lengthText) || 'LIVE',
      });
    };
    walk(await response.json());
    return videos;
  } catch {
    return [];
  }
}

export async function searchYouTubeUnlimited(query: string, limit = 14, page = 1): Promise<VideoResult[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  // Direct URL or Video ID
  const parsed = parseYouTubeInput(cleanQuery);
  if (parsed.kind !== 'search') {
    const video = await resolveYouTubeVideo(cleanQuery);
    return video ? [video] : [];
  }

  const cacheKey = `q:${cleanQuery.toLowerCase()}:${limit}:${page}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  // คำค้นเดียวกันที่กำลังค้นอยู่ ให้รอผลชุดเดียวกัน
  let job = pending.get(cacheKey);
  if (!job) {
    job = runSearch(cleanQuery, cacheKey, limit, page).finally(() => pending.delete(cacheKey));
    pending.set(cacheKey, job);
  }
  return job;
}

async function runSearch(cleanQuery: string, cacheKey: string, limit: number, page: number): Promise<VideoResult[]> {
  if (page === 1) {
    const quick = (await fastSlot(() => fastSearch(cleanQuery))).slice(0, limit);
    if (quick.length) { setCache(cacheKey, quick, SEARCH_TTL_MS); return quick; }
  }

  try {
    const result = await slowSlot(() => withTimeout(ytSearch({ query: cleanQuery, pageStart: page, pageEnd: page } as unknown as string), 8000));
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

    const seen = new Set(videos.map((v) => v.videoId));
    const liveVideos: VideoResult[] = [];
    for (const live of result.live || []) {
      if (!live.videoId || !live.title || live.status !== 'LIVE' || seen.has(live.videoId)) continue;
      seen.add(live.videoId);
      liveVideos.push({
        videoId: live.videoId,
        title: live.title,
        thumbnail: normalizeThumbnail(live.videoId, live.thumbnail || live.image),
        channelTitle: live.author?.name || '',
        duration: 'LIVE',
      });
    }
    if (/\blive\b|ไลฟ์|สด/i.test(cleanQuery)) videos.unshift(...liveVideos);
    else videos.push(...liveVideos);
    videos.splice(limit);

    if (videos.length > 0) {
      setCache(cacheKey, videos, SEARCH_TTL_MS);
    }
    return videos;
  } catch (err) {
    if (err instanceof BusyError) throw err;
    console.error('yt-search keyword error:', err);
    return [];
  }
}

const fold = (v = '') => v.toLowerCase().replace(/\s*-\s*topic$|vevo$|official.*$/g, '').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
const songKey = (v: string) => fold(v.replace(/\[.*?\]|\(.*?\)/g, '').split(' - ').at(-1));

// สุ่มเพลงต่อจาก radio ของ YouTube Music โดยเลี่ยงศิลปินที่เพิ่งเล่นและเพลงเดิม
export async function findAutoplayCandidate(
  played: { videoId: string; title: string; channelTitle?: string }[],
  existingVideoIds: string[]
): Promise<VideoResult | null> {
  const last = played.at(-1);
  if (!last) return null;
  const artists = played.slice(-5).map((p) => fold(p.channelTitle)).filter((a) => a.length > 1);
  const songs = new Set(played.map((p) => songKey(p.title)));
  const unused = (v: VideoResult) => v.videoId && v.duration !== 'LIVE' && !existingVideoIds.includes(v.videoId) && !songs.has(songKey(v.title));
  const otherArtist = (v: VideoResult) => !artists.some((a) => fold(v.channelTitle).includes(a) || fold(v.title).includes(a));
  const pick = (list: VideoResult[]) => list[Math.floor(Math.random() * Math.min(list.length, 12))] || null;

  const radio = (await musicRadio(last.videoId).catch(() => [] as VideoResult[])).filter(unused);
  const fresh = pick(radio.filter(otherArtist));
  if (fresh) return fresh;
  for (const term of ['เพลงฮิตมาใหม่ official mv', 'เพลงไทย ฮิต ฟังสบาย']) {
    const found = pick((await searchYouTubeUnlimited(term, 20).catch(() => [] as VideoResult[])).filter((v) => unused(v) && otherArtist(v)));
    if (found) return found;
  }
  return pick(radio);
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
