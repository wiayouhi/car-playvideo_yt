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

function scriptOf(text: string) {
  const s = text.replace(/\[[^\]]*\]|<[^>]*>/g, '');
  const total = s.match(/\p{L}/gu)?.length || 1;
  const share = (re: RegExp) => (s.match(re)?.length || 0) / total;
  return share(/\p{Script=Thai}/gu) > 0.2 ? 'th' : share(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu) > 0.1 ? 'ja'
    : share(/\p{Script=Hangul}/gu) > 0.15 ? 'ko' : share(/\p{Script=Han}/gu) > 0.3 ? 'zh' : 'latin';
}

// แปลทีละก้อน (endpoint ฟรีแบบไม่เป็นทางการของ Google)
async function translate(texts: string[]) {
  const target = scriptOf(texts.join('\n')) === 'th' ? 'en' : 'th';
  const chunks: string[][] = [[]];
  let size = 0;
  for (const text of texts) {
    if (size + text.length > 1500) { chunks.push([]); size = 0; }
    chunks[chunks.length - 1].push(text);
    size += text.length;
  }
  const tr: Record<string, string> = {};
  await Promise.all(chunks.map(async (chunk) => {
    try {
      const response = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&dt=t&tl=' + target, {
        method: 'POST', body: new URLSearchParams({ q: chunk.join('\n') }), signal: AbortSignal.timeout(7000),
      });
      const data = await response.json() as [[string][]];
      const out = data[0].map((part) => part[0]).join('').split('\n');
      if (out.length === chunk.length) chunk.forEach((text, i) => {
        if (normalize(out[i]) !== normalize(text)) tr[text] = out[i].trim();
      });
    } catch {
      // แปลไม่ได้ก็ยังแสดงเนื้อต้นฉบับ
    }
  }));
  return tr;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'POST') {
    const texts = Array.isArray(req.body?.texts)
      ? (req.body.texts as unknown[]).filter((t): t is string => typeof t === 'string' && t.length <= 300).slice(0, 200) : [];
    return res.status(200).json({ tr: texts.length ? await translate(texts) : {} });
  }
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
    const url = 'https://lrclib.net/api/search?track_name=' + encodeURIComponent(name);
    const data = await Promise.all([url, ...(artist ? [url + '&artist_name=' + encodeURIComponent(artist)] : [])].map(getJson));
    return data.flatMap((d) => Array.isArray(d) ? d as RecordFromLibrary[] : []);
  };
  const content = (r: RecordFromLibrary) => r.syncedLyrics || r.plainLyrics || r.lyricsfile || '';
  const rank = (records: RecordFromLibrary[]) => {
    const found = records
      .filter((r) => r && typeof r.trackName === 'string' && content(r) && titles.includes(normalize(r.trackName)))
      .map((r) => {
        const artistName = normalize(r.artistName || '');
        return { r, script: scriptOf(content(r)), mine: artists.some((a) => a === artistName || (a.length > 3 && artistName.includes(a))) };
      });
    // ภาษาต้นฉบับ: ดูจากชื่อเพลง/ช่องก่อน ไม่งั้นใช้ภาษาที่พบมากสุดของศิลปินนี้
    const name = title + channel;
    const pool = found.some((f) => f.mine) ? found.filter((f) => f.mine) : found;
    const count = (s: string) => pool.filter((f) => f.script === s).length;
    const original = /\p{Script=Thai}/u.test(name) ? 'th' : /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(name) ? 'ja'
      : /\p{Script=Hangul}/u.test(name) ? 'ko' : count('th') ? 'th'
        : pool.map((f) => f.script).sort((a, b) => count(b) - count(a))[0];
    const seen = new Set<string>();
    return found
      .map(({ r, script, mine }) => ({
        r,
        score: 100 - titles.indexOf(normalize(r.trackName || '')) * 10 + (mine ? 25 : 0) + (script === original ? 20 : 0) +
          (duration && typeof r.duration === 'number' ? Math.max(0, 8 - Math.abs(duration - r.duration) / 2) : 0) +
          (r.hasWordSync ? 14 : r.syncedLyrics ? 12 : 0),
      }))
      .sort((a, b) => b.score - a.score)
      .map((f) => f.r)
      .filter((r) => !seen.has(content(r)) && !!seen.add(content(r)));
  };

  let ranked = rank(await search(song));
  if (!ranked.length && pieces.length === 2) {
    const other = reversed ? pieces[1] : pieces[0];
    if (other !== song) ranked = rank(await search(other));
  }
  if (!ranked.length && song !== title) ranked = rank(await search(title));
  const hit = ranked[(Math.max(0, Math.trunc(Number(req.query.skip))) || 0) % (ranked.length || 1)];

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
  return res.status(200).json({ synced: hit?.syncedLyrics || '', plain, lines, total: ranked.length });
}
