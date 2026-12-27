// หา "เพลงทางการ" ใน iTunes: ได้ชื่อ ศิลปิน ความยาว และอัลบั้มที่ถูกต้อง
// /api/canvas และ /api/lyrics ถูกเรียกพร้อมกัน จึงแชร์คำขอเดียวกันผ่านแคชนี้
import { toHighResArtworkUrl } from './canvas';
import { pickArtworkMatch, type ParsedTitle } from './trackMatch';

export type StoreSong = {
  title: string;
  artist: string;
  duration: number;
  artworkUrl: string;
  albumId: string;
  albumUrl: string;
};
export type StoreLookup = { song: StoreSong | null; failed: boolean };

type ItunesResult = {
  trackName?: string;
  artistName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  trackTimeMillis?: number;
  collectionId?: number;
  collectionViewUrl?: string;
};

const cache = new Map<string, { expiresAt: number; lookup: Promise<StoreLookup> }>();

async function queryItunes(term: string, country: string): Promise<{ songs: StoreSong[]; failed: boolean }> {
  const params = new URLSearchParams({ term, country, entity: 'song', limit: '10' });
  try {
    const response = await fetch('https://itunes.apple.com/search?' + params.toString(), {
      signal: AbortSignal.timeout(3500),
      headers: typeof window === 'undefined' ? { Accept: 'application/json', 'User-Agent': 'webyoutube/0.1.0' } : undefined,
    });
    if (!response.ok) return { songs: [], failed: true };
    const data = (await response.json()) as { results?: ItunesResult[] };
    const songs = (data.results ?? []).flatMap((r): StoreSong[] => {
      const art = r.artworkUrl100 || r.artworkUrl60;
      return r.trackName && art ? [{
        title: r.trackName,
        artist: r.artistName || '',
        duration: (r.trackTimeMillis || 0) / 1000,
        artworkUrl: toHighResArtworkUrl(art, 1000),
        albumId: r.collectionId ? String(r.collectionId) : '',
        albumUrl: r.collectionViewUrl || '',
      }] : [];
    });
    return { songs, failed: false };
  } catch {
    return { songs: [], failed: true };
  }
}

async function search(parsed: ParsedTitle, duration: number): Promise<StoreLookup> {
  const { song, artist } = parsed.guesses[0];
  const tidy = (value: string) => value.replace(/[^\p{L}\p{M}\p{N}'’]+/gu, ' ').trim();
  const both = tidy(`${song} ${artist}`);
  const rounds: [string, string][] = [[both, 'th'], [tidy(parsed.clean), 'th'], [tidy(song), 'th'], [both, 'us']];
  const asked = new Set<string>();
  const pool: StoreSong[] = [];
  const deadline = Date.now() + 7000;

  for (const [term, country] of rounds) {
    if (!term || asked.has(country + term) || Date.now() > deadline) continue;
    asked.add(country + term);
    const result = await queryItunes(term, country);
    if (result.failed) return { song: null, failed: true };
    pool.push(...result.songs);
    const best = pickArtworkMatch(parsed, pool, duration);
    if (best) return { song: best, failed: false };
  }
  return { song: null, failed: false };
}

export function findStoreSong(parsed: ParsedTitle, duration: number): Promise<StoreLookup> {
  const cacheKey = [parsed.clean, parsed.channel, duration].join('|');
  const hit = cache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) return hit.lookup;

  if (cache.size >= 300) cache.delete(cache.keys().next().value as string);
  const entry = { expiresAt: Date.now() + 60_000, lookup: search(parsed, duration) };
  cache.set(cacheKey, entry);
  void entry.lookup.then(({ song, failed }) => {
    entry.expiresAt = Date.now() + (song ? 30 * 60_000 : failed ? 30_000 : 5 * 60_000);
  });
  return entry.lookup;
}
