import type { NextApiRequest, NextApiResponse } from 'next';
import { JSON_SCHEMA, load } from 'js-yaml';
import { parseLyricsFile } from '@/lib/lyrics';

type RecordFromLibrary = {
  trackName?: string;
  artistName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  lyricsfile?: string | null;
  hasWordSync?: boolean;
  instrumental?: boolean;
};

async function getJson(url: string): Promise<unknown> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(7000),
      headers: { 'Lrclib-Client': 'webyoutube/0.1.0' },
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

function cleanTitle(value: string) {
  return value
    .replace(/[\[(【（][^\])】）]*(?:official|music video|lyric|audio|\bmv\b|เนื้อเพลง|Official|เวอร์ชัน)[^\])】）]*[\])】）]/gi, '')
    .replace(/\s*(?:\bofficial\s*(?:music\s*)?(?:video|audio|lyrics?)|\b(?:music video|lyric video|lyrics|mv|4k|hd))\s*$/gi, '')
    .trim();
}

function normalize(value: string) {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const title = cleanTitle(String(req.query.title || ''));
  const channel = String(req.query.artist || '').replace(/- Topic|official|VEVO/gi, '').trim();
  if (!title) return res.status(400).json({ synced: '', plain: '' });

  const pieces = title.split(/\s+[-–—|]\s+/).map(cleanTitle).filter(Boolean);
  const channelName = normalize(channel);
  const reversed = pieces.length === 2 && channelName && normalize(pieces[1]) === channelName;
  const song = pieces.length > 1 ? (reversed ? pieces[0] : pieces[pieces.length - 1]) : title;
  const artist = pieces.length > 1 ? (reversed ? pieces[1] : pieces[0]) : channel;
  const titles = [...new Set([song, title, ...pieces])].map(normalize);
  const artists = [artist, channel].map(normalize).filter(Boolean);
  const durationText = String(req.query.duration || '');
  const duration = /^\d+(?::\d{1,2}){1,2}$/.test(durationText)
    ? durationText.split(':').reduce((total, part) => total * 60 + Number(part), 0) : 0;

  const search = async (name: string) => {
    const data = await getJson('https://lrclib.net/api/search?track_name=' + encodeURIComponent(name));
    return Array.isArray(data) ? data as RecordFromLibrary[] : [];
  };
  const choose = (records: RecordFromLibrary[]) => {
    const ranked = records
      .filter((r) => r && typeof r.trackName === 'string' && (r.syncedLyrics || r.plainLyrics || r.lyricsfile))
      .map((r) => {
        const titleIndex = titles.indexOf(normalize(r.trackName || ''));
        const artistName = normalize(r.artistName || '');
        const artistMatch = artists.some((a) => a === artistName || (a.length > 3 && artistName.includes(a)));
        const durationBonus = duration && typeof r.duration === 'number'
          ? Math.max(0, 8 - Math.abs(duration - r.duration) / 2) : 0;
        const score = titleIndex < 0 ? -1 : 100 - titleIndex * 10 + (artistMatch ? 25 : 0) +
          durationBonus + (r.hasWordSync ? 3 : r.syncedLyrics ? 2 : 0);
        return { record: r, score };
      })
      .filter((r) => r.score >= 0)
      .sort((a, b) => b.score - a.score);
    return ranked[0]?.record;
  };

  let hit = choose(await search(song));
  if (!hit && pieces.length === 2) {
    const other = reversed ? pieces[1] : pieces[0];
    if (other !== song) hit = choose(await search(other));
  }
  if (!hit && song !== title) hit = choose(await search(title));

  let lines: ReturnType<typeof parseLyricsFile> = [];
  if (hit?.lyricsfile) {
    try {
      const parsed = parseLyricsFile(load(hit.lyricsfile, { schema: JSON_SCHEMA }));
      if (parsed.some((line) => line.mainParts.length || line.backParts.length) || !hit.syncedLyrics) lines = parsed;
    } catch {
      // Legacy synchronized lyrics remain available if the file cannot be read.
    }
  }
  let plain = hit?.plainLyrics || '';
  if (!plain && !hit?.syncedLyrics && !lines.length && artist) {
    const fallback = await getJson('https://api.lyrics.ovh/v1/' + encodeURIComponent(artist) + '/' + encodeURIComponent(song));
    if (fallback && typeof fallback === 'object' && 'lyrics' in fallback && typeof fallback.lyrics === 'string') {
      plain = fallback.lyrics;
    }
  }
  return res.status(200).json({ synced: hit?.syncedLyrics || '', plain, lines });
}
