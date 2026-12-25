import type { NextApiRequest, NextApiResponse } from 'next';
import {
  extractEditorialVideosFromHtml,
  extractMp4FromM3u8,
  type CanvasApiResponse,
  type CanvasAspect,
} from '@/lib/canvas';
import { findStoreSong, type StoreSong } from '@/lib/storeSong';
import { fold, matchSong, parseTitle, sameSongName, type ParsedTitle } from '@/lib/trackMatch';

type BoiduArtworkResponse = {
  name?: string;
  artist?: string;
  albumId?: string;
  static?: string | null;
  animated?: string | null;
  animatedVertical?: string | null;
  videoUrl?: string | null;
  videoUrlVertical?: string | null;
  error?: string;
};

type BoiduCanvasResponse = {
  videoUrl?: string | null;
  canvasUrl?: string | null;
  error?: string;
};

type CacheEntry = {
  expiresAt: number;
  payload: CanvasApiResponse;
};

const MAX_CACHE_ENTRIES = 300;
const cache = new Map<string, CacheEntry>();
let boiduCooldownUntil = 0;

function readCache(key: string): CanvasApiResponse | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  // Refresh LRU order
  cache.delete(key);
  cache.set(key, entry);
  return entry.payload;
}

function writeCache(key: string, payload: CanvasApiResponse, ttlMs: number) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, { expiresAt: Date.now() + ttlMs, payload });
}

function parseDurationSec(durationText: string): number {
  if (!/^\d+(?::\d{1,2}){1,2}$/.test(durationText)) return 0;
  return durationText.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}

function cleanHttpsUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

async function fetchJsonWithStatus<T>(url: string, timeoutMs = 5500): Promise<{ status: number; data: T | null }> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'webyoutube/0.1.0',
      },
    });
    if (!response.ok) return { status: response.status, data: null };
    const data = (await response.json()) as T;
    return { status: response.status, data };
  } catch {
    return { status: 0, data: null };
  }
}

async function fetchBoiduSources(parsed: ParsedTitle, store: StoreSong | null, durationSec: number) {
  let failed = false;
  const none = { artwork: null as BoiduArtworkResponse | null, canvasUrl: '' };
  if (Date.now() < boiduCooldownUntil) return { ...none, failed: true };

  const get = async <T extends { error?: string }>(path: string, params: Record<string, string>): Promise<T | null> => {
    const url = 'https://artwork.boidu.dev/' + path + '?' + new URLSearchParams(params).toString();
    const { status, data } = await fetchJsonWithStatus<T>(url, 8000);
    if (status === 429) boiduCooldownUntil = Date.now() + 60_000;
    if (status === 0 || status === 429 || status >= 500) failed = true;
    return data && !data.error ? data : null;
  };

  const guess = store ? { song: store.title, artist: store.artist } : parsed.guesses[0];
  const names = guess.artist ? { s: guess.song, a: guess.artist } : null;

  const findCanvas = async (): Promise<string> => {
    if (!names) return '';
    // ส่งความยาวของเพลงจากสโตร์ ไม่ใช่ความยาวคลิป (MV ยาวกว่าเพลง ทำให้จับคู่ไม่ติด)
    const timing: Record<string, string> = store?.duration ? { d: String(Math.round(store.duration)) } : {};
    // สโตร์กับ Spotify อาจสะกดศิลปินคนละภาษา จึงลองชื่อจากคลิปเป็นรอบที่สอง
    const other = store && parsed.guesses.find((g) =>
      g.artist && fold(g.artist) !== fold(store.artist) && sameSongName(g.song, store.title))?.artist;
    for (const artist of [names.a, ...(other ? [other] : [])]) {
      const data = await get<BoiduCanvasResponse>('canvas', { s: names.s, a: artist, ...timing });
      const url = cleanHttpsUrl(data?.videoUrl || data?.canvasUrl);
      if (url) return url;
    }
    return '';
  };

  // รู้ albumId แล้ว ให้ดึงอัลบั้มนั้นตรง ๆ ไม่ต้องให้ API เดาเพลง
  const artworkParams: Record<string, string> | null = store?.albumId ? { id: store.albumId } : names;
  const [artwork, canvasUrl] = await Promise.all([
    artworkParams ? get<BoiduArtworkResponse>('', artworkParams) : null,
    findCanvas(),
  ]);
  // ถ้าค้นด้วยชื่อ API อาจคืนเพลงอื่นของศิลปินเดียวกัน ต้องตรวจก่อนใช้
  const verified = artwork && (store?.albumId ||
    matchSong(parsed, { title: artwork.name || '', artist: artwork.artist || '' }, durationSec)?.artist === 'same');
  return { artwork: verified ? artwork : null, canvasUrl, failed };
}

async function resolveAppleMusicPageMotion(albumUrl: string): Promise<{
  squareVideoUrl: string;
  portraitVideoUrl: string;
  hlsUrl: string;
  hlsAspect: CanvasAspect;
}> {
  const empty = { squareVideoUrl: '', portraitVideoUrl: '', hlsUrl: '', hlsAspect: 'square' as CanvasAspect };
  const safeUrl = cleanHttpsUrl(albumUrl);
  if (!safeUrl || !/^https:\/\/music\.apple\.com\//i.test(safeUrl)) return empty;

  try {
    const response = await fetch(safeUrl, {
      signal: AbortSignal.timeout(5000),
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'th-TH,th;q=0.9,en-US;q=0.8,en;q=0.7',
        'User-Agent': 'Mozilla/5.0 (compatible; webyoutube/0.1.0)',
      },
    });
    if (!response.ok) return empty;
    const html = await response.text();
    const { tall, square } = extractEditorialVideosFromHtml(html);
    if (!tall && !square) return empty;

    const tryDirectMp4 = async (m3u8Url: string): Promise<string> => {
      if (!m3u8Url) return '';
      try {
        const res = await fetch(m3u8Url, { signal: AbortSignal.timeout(3500) });
        if (!res.ok) return '';
        const text = await res.text();
        return extractMp4FromM3u8(text, m3u8Url);
      } catch {
        return '';
      }
    };

    const [tallMp4, squareMp4] = await Promise.all([tryDirectMp4(tall), tryDirectMp4(square)]);
    return {
      portraitVideoUrl: tallMp4,
      squareVideoUrl: squareMp4,
      hlsUrl: tall || square,
      hlsAspect: tall ? 'portrait' : 'square',
    };
  } catch {
    return empty;
  }
}

function sendCanvas(res: NextApiResponse, payload: CanvasApiResponse) {
  // แคชยาวเฉพาะผลที่มีวิดีโอ ผลที่ยังไม่เจอให้ลองใหม่ได้เร็ว
  const hasMedia = Boolean(payload.canvasUrl || payload.hlsUrl);
  res.setHeader('Cache-Control', hasMedia ? 'public, max-age=3600, s-maxage=3600' : 'public, max-age=60, s-maxage=60');
  return res.status(200).json(payload);
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const rawTitle = String(req.query.title || '').trim();
  const rawArtist = String(req.query.artist || '').trim();
  const durationSec = parseDurationSec(String(req.query.duration || '').trim());

  if (!rawTitle) {
    return res.status(400).json({ artworkUrl: '', aspect: 'landscape', source: 'none' });
  }

  const parsed = parseTitle(rawTitle, rawArtist, durationSec);
  const cacheKey = `${fold(rawTitle)}|${fold(rawArtist)}|${durationSec}`;
  const cached = readCache(cacheKey);
  if (cached) return sendCanvas(res, cached);

  // เพลงคัฟเวอร์/คลิปรวมเพลง: ใช้รูปของคลิปเอง ไม่เอาปกของต้นฉบับ
  if (parsed.isCover || parsed.isCompilation) {
    return sendCanvas(res, { artworkUrl: '', aspect: 'landscape', source: 'none' });
  }

  const { song: store, failed: storeFailed } = await findStoreSong(parsed, durationSec);
  const boidu = await fetchBoiduSources(parsed, store, durationSec);

  const boiduStatic = cleanHttpsUrl(boidu.artwork?.static);
  const artworkUrl = store?.artworkUrl || boiduStatic;

  let portraitVideoUrl = cleanHttpsUrl(boidu.canvasUrl || boidu.artwork?.videoUrlVertical);
  let squareVideoUrl = cleanHttpsUrl(boidu.artwork?.videoUrl);
  const boiduHlsTall = cleanHttpsUrl(boidu.artwork?.animatedVertical);
  const boiduHlsSquare = cleanHttpsUrl(boidu.artwork?.animated);
  let hlsUrl = boiduHlsTall || boiduHlsSquare;
  let hlsAspect: CanvasAspect = boiduHlsTall ? 'portrait' : 'square';
  let source: CanvasApiResponse['source'] = (portraitVideoUrl || squareVideoUrl || hlsUrl)
    ? 'artwork.boidu.dev'
    : store ? 'itunes' : boiduStatic ? 'artwork.boidu.dev' : 'none';

  // If artwork.boidu.dev returned no video, fall back to the public Apple Music album page.
  if (!portraitVideoUrl && !squareVideoUrl && !hlsUrl && store?.albumUrl) {
    const pageMotion = await resolveAppleMusicPageMotion(store.albumUrl);
    if (pageMotion.portraitVideoUrl || pageMotion.squareVideoUrl || pageMotion.hlsUrl) {
      portraitVideoUrl = pageMotion.portraitVideoUrl;
      squareVideoUrl = pageMotion.squareVideoUrl;
      hlsUrl = pageMotion.hlsUrl;
      hlsAspect = pageMotion.hlsAspect;
      source = 'apple-music';
    }
  }

  const canvasUrl = portraitVideoUrl || squareVideoUrl || '';
  const canvasAspect: CanvasAspect = portraitVideoUrl ? 'portrait' : (squareVideoUrl ? 'square' : (artworkUrl ? 'square' : 'landscape'));

  const payload: CanvasApiResponse = {
    artworkUrl,
    aspect: artworkUrl ? 'square' : 'landscape',
    canvasUrl: canvasUrl || undefined,
    canvasType: canvasUrl ? 'video' : undefined,
    canvasAspect: canvasUrl ? canvasAspect : undefined,
    squareVideoUrl: squareVideoUrl || undefined,
    portraitVideoUrl: portraitVideoUrl || undefined,
    hlsUrl: hlsUrl || undefined,
    hlsAspect: hlsUrl ? hlsAspect : undefined,
    source,
    trackName: store?.title || boidu.artwork?.name || '',
    artistName: store?.artist || boidu.artwork?.artist || '',
  };

  const hasMedia = Boolean(canvasUrl || hlsUrl);
  // ต้นทางล่มชั่วคราว: เก็บสั้น ๆ ไม่ให้ Canvas หายค้างครึ่งชั่วโมง
  const ttlMs = hasMedia ? 6 * 60 * 60_000 : storeFailed || boidu.failed ? 45_000 : artworkUrl ? 30 * 60_000 : 2 * 60_000;
  writeCache(cacheKey, payload, ttlMs);

  return sendCanvas(res, payload);
}
