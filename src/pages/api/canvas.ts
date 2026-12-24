import type { NextApiRequest, NextApiResponse } from 'next';
import { extractTrackSongName, normalizeMatchText } from '@/lib/lyrics';
import { toHighResArtworkUrl } from '@/lib/canvas';

type ItunesResult = {
  trackName?: string;
  artistName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  trackTimeMillis?: number;
};

type ItunesPayload = {
  results?: ItunesResult[];
};

function parseDurationSec(durationText: string): number {
  if (!/^\d+(?::\d{1,2}){1,2}$/.test(durationText)) return 0;
  return durationText.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}

async function queryItunes(term: string, country?: string): Promise<ItunesResult[]> {
  if (!term.trim()) return [];
  const params = new URLSearchParams({
    term,
    entity: 'song',
    limit: '6',
  });
  if (country) params.set('country', country);
  try {
    const response = await fetch('https://itunes.apple.com/search?' + params.toString(), {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return [];
    const data = (await response.json()) as ItunesPayload;
    return Array.isArray(data?.results) ? data.results : [];
  } catch {
    return [];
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
    return res.status(400).json({ artworkUrl: '', aspect: 'landscape' });
  }

  const { title, song, artist, channel, pieces } = extractTrackSongName(rawTitle, rawArtist);
  const titleCandidates = [...new Set([song, title, ...pieces].map(normalizeMatchText).filter(Boolean))];
  const artistCandidates = [...new Set([artist, channel].map(normalizeMatchText).filter(Boolean))];
  const hasThai = /\p{Script=Thai}/u.test(title + channel);

  const searchTerm = [song, artist && artist !== song ? artist : ''].filter(Boolean).join(' ');
  const results = await queryItunes(searchTerm, hasThai ? 'th' : undefined);
  let pool = results;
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
  const rawArt = best?.artworkUrl100 || best?.artworkUrl60 || '';
  const artworkUrl = toHighResArtworkUrl(rawArt, 1000);

  res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600');
  if (!artworkUrl) {
    return res.status(200).json({ artworkUrl: '', aspect: 'landscape' });
  }
  return res.status(200).json({
    artworkUrl,
    aspect: 'square',
    trackName: best?.trackName || '',
    artistName: best?.artistName || '',
  });
}
