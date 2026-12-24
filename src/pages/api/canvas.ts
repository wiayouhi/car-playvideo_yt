import type { NextApiRequest, NextApiResponse } from 'next';
import { extractTrackSongName, normalizeMatchText } from '@/lib/lyrics';
import {
  extractEditorialVideosFromHtml,
  extractMp4FromM3u8,
  toHighResArtworkUrl,
  type CanvasApiResponse,
  type CanvasAspect,
} from '@/lib/canvas';

type ItunesResult = {
  trackName?: string;
  artistName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  trackTimeMillis?: number;
  collectionViewUrl?: string;
};

type ItunesPayload = {
  results?: ItunesResult[];
};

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

async function fetchBoiduSources(song: string, artist: string, durationSec: number) {
  if (!song || Date.now() < boiduCooldownUntil) {
    return { artwork: null as BoiduArtworkResponse | null, canvas: null as BoiduCanvasResponse | null };
  }
  const params = new URLSearchParams({ s: song });
  if (artist && artist !== song) params.set('a', artist);
  if (durationSec > 0) params.set('d', String(Math.round(durationSec)));

  const [artRes, canvasRes] = await Promise.all([
    fetchJsonWithStatus<BoiduArtworkResponse>('https://artwork.boidu.dev/?' + params.toString(), 5500),
    fetchJsonWithStatus<BoiduCanvasResponse>('https://artwork.boidu.dev/canvas?' + params.toString(), 5500),
  ]);

  if (artRes.status === 429 || canvasRes.status === 429) {
    boiduCooldownUntil = Date.now() + 60_000;
  }

  return {
    artwork: artRes.data && !artRes.data.error ? artRes.data : null,
    canvas: canvasRes.data && !canvasRes.data.error ? canvasRes.data : null,
  };
}

async function queryItunes(term: string, country?: string): Promise<ItunesResult[]> {
  if (!term.trim()) return [];
  const params = new URLSearchParams({
    term,
    entity: 'song',
    limit: '6',
  });
  if (country) params.set('country', country);
  const { data } = await fetchJsonWithStatus<ItunesPayload>('https://itunes.apple.com/search?' + params.toString(), 5000);
  return Array.isArray(data?.results) ? data.results : [];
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

  const { title, song, artist, channel, pieces } = extractTrackSongName(rawTitle, rawArtist);
  const cacheKey = `${normalizeMatchText(song)}|${normalizeMatchText(artist)}|${durationSec}`;
  const cached = readCache(cacheKey);
  if (cached) {
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600');
    return res.status(200).json(cached);
  }

  const titleCandidates = [...new Set([song, title, ...pieces].map(normalizeMatchText).filter(Boolean))];
  const artistCandidates = [...new Set([artist, channel].map(normalizeMatchText).filter(Boolean))];
  const hasThai = /\p{Script=Thai}/u.test(title + channel);
  const searchTerm = [song, artist && artist !== song ? artist : ''].filter(Boolean).join(' ');

  // Query Better Lyrics' free public Artwork & Canvas API and iTunes Search in parallel.
  const [boidu, initialItunes] = await Promise.all([
    fetchBoiduSources(song, artist, durationSec),
    queryItunes(searchTerm, hasThai ? 'th' : undefined),
  ]);

  let pool = initialItunes;
  if (!pool.length && song !== searchTerm) {
    pool = await queryItunes(song, hasThai ? 'th' : undefined);
  }
  if (!pool.length && hasThai) {
    pool = await queryItunes(searchTerm);
  }

  const scored = pool
    .filter((item) => item && (item.artworkUrl100 || item.artworkUrl60) && item.trackName)
    .map((item) => {
      const trackNorm = normalizeMatchText(item.trackName || '');
      const artistNorm = normalizeMatchText(item.artistName || '');
      const exactTitle = titleCandidates.indexOf(trackNorm);
      const titleScore = exactTitle === 0 ? 100 : exactTitle > 0 ? 85 - exactTitle * 8
        : titleCandidates.some((c) => c.length >= 3 && (trackNorm.includes(c) || c.includes(trackNorm))) ? 52 : 0;
      const artistScore = artistCandidates.some((a) => a === artistNorm || (a.length > 2 && (artistNorm.includes(a) || a.includes(artistNorm)))) ? 30 : 0;
      const durScore = durationSec && typeof item.trackTimeMillis === 'number'
        ? Math.max(0, 12 - Math.abs(durationSec - item.trackTimeMillis / 1000) / 2.5)
        : 0;
      return { item, score: titleScore + artistScore + durScore };
    })
    .filter((entry) => entry.score >= 50)
    .sort((a, b) => b.score - a.score);

  const best = scored[0]?.item;
  const boiduStatic = cleanHttpsUrl(boidu.artwork?.static);
  const itunesArt = toHighResArtworkUrl(best?.artworkUrl100 || best?.artworkUrl60 || '', 1000);
  const artworkUrl = boiduStatic || itunesArt;

  let portraitVideoUrl = cleanHttpsUrl(boidu.canvas?.videoUrl || boidu.canvas?.canvasUrl || boidu.artwork?.videoUrlVertical);
  let squareVideoUrl = cleanHttpsUrl(boidu.artwork?.videoUrl);
  const boiduHlsTall = cleanHttpsUrl(boidu.artwork?.animatedVertical);
  const boiduHlsSquare = cleanHttpsUrl(boidu.artwork?.animated);
  let hlsUrl = boiduHlsTall || boiduHlsSquare;
  let hlsAspect: CanvasAspect = boiduHlsTall ? 'portrait' : 'square';
  let source: CanvasApiResponse['source'] = (portraitVideoUrl || squareVideoUrl || hlsUrl || boiduStatic)
    ? 'artwork.boidu.dev'
    : (itunesArt ? 'itunes' : 'none');

  // If artwork.boidu.dev returned no video, fall back to the public Apple Music album page.
  if (!portraitVideoUrl && !squareVideoUrl && !hlsUrl && best?.collectionViewUrl) {
    const pageMotion = await resolveAppleMusicPageMotion(best.collectionViewUrl);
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
    trackName: boidu.artwork?.name || best?.trackName || '',
    artistName: boidu.artwork?.artist || best?.artistName || '',
  };

  const hasMedia = Boolean(canvasUrl || hlsUrl);
  const ttlMs = hasMedia ? 6 * 60 * 60_000 : artworkUrl ? 30 * 60_000 : 2 * 60_000;
  writeCache(cacheKey, payload, ttlMs);

  res.setHeader('Cache-Control', hasMedia ? 'public, max-age=3600, s-maxage=3600' : 'public, max-age=600, s-maxage=600');
  return res.status(200).json(payload);
}
