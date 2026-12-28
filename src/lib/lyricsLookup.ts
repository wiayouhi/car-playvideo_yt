// ค้นหาและแปลเนื้อเพลง ใช้ได้ทั้งในเบราว์เซอร์ของผู้ใช้และบนเซิร์ฟเวอร์
import { JSON_SCHEMA, load } from 'js-yaml';
import { parseLyricsFile } from '@/lib/lyrics';
import { findStoreSong } from '@/lib/storeSong';
import { findSideHints } from '@/lib/singerSides';
import { parseTitle, rankLyricsMatches, titleNames } from '@/lib/trackMatch';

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
      // ในเบราว์เซอร์ไม่ใส่หัวข้อเอง เพื่อไม่ให้ติด CORS
      headers: typeof window === 'undefined' ? { 'Lrclib-Client': 'webyoutube/0.1.0' } : undefined,
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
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
export async function translate(texts: string[]) {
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

export type LyricsQuery = { title: string; artist?: string; duration?: string; skip?: string };

export async function lookupLyrics(query: LyricsQuery) {
  const rawTitle = query.title.trim();
  const rawChannel = (query.artist || '').trim();
  if (!rawTitle) return { synced: '', plain: '', lines: [], total: 0 };

  const durationText = query.duration || '';
  const duration = /^\d+(?::\d{1,2}){1,2}$/.test(durationText)
    ? durationText.split(':').reduce((total, part) => total * 60 + Number(part), 0) : 0;
  const parsed = parseTitle(rawTitle, rawChannel, duration);
  if (parsed.isCompilation) return ({ synced: '', plain: '', lines: [], total: 0 });
  const [primary, ...alternatives] = parsed.guesses;

  const asked = new Set<string>();
  const records: RecordFromLibrary[] = [];
  const search = async (queries: Record<string, string>[]) => {
    const urls = queries.map((q) => 'https://lrclib.net/api/search?' + new URLSearchParams(q).toString())
      .filter((url) => !asked.has(url) && Boolean(asked.add(url)));
    const found = await Promise.all(urls.map(getJson));
    if (urls.length && found.every((d) => d === null)) throw new Error('lyrics source unreachable');
    records.push(...found.flatMap((d) => (Array.isArray(d) ? d as RecordFromLibrary[] : [])));
  };
  const byName = (song: string, artist: string): Record<string, string>[] => [
    ...(artist ? [{ track_name: song, artist_name: artist }] : []),
    { track_name: song },
  ];

  // iTunes ช่วยบอกชื่อทางการ เพราะชื่อคลิปมักสะกดคนละแบบกับคลังเนื้อเพลง
  const storeLookup = parsed.isCover ? null : findStoreSong(parsed, duration);
  // q= ค้นได้โดยไม่ต้องรู้ว่าคำไหนคือเพลง คำไหนคือศิลปิน
  await search([...byName(primary.song, primary.artist), ...(primary.artist ? [{ q: `${primary.song} ${primary.artist}` }] : [])]);
  const store = (await storeLookup)?.song ?? null;
  const wanted = store ? { ...parsed, guesses: [{ song: store.title, artist: store.artist }, ...parsed.guesses] } : parsed;
  if (store) await search(titleNames(store.title).slice(0, 2).flatMap((name) => byName(name, store.artist)));

  const content = (r: RecordFromLibrary) => r.syncedLyrics || r.plainLyrics || r.lyricsfile || '';
  const rank = () => {
    const found = rankLyricsMatches(wanted, records
      .filter((r) => r && typeof r.trackName === 'string' && content(r))
      .map((record) => ({ title: record.trackName || '', artist: record.artistName || '', duration: record.duration, record })), duration);
    const scripts = new Map(found.map(({ item }) => [item.record, scriptOf(content(item.record))]));
    // ภาษาต้นฉบับ: ดูจากชื่อเพลง/ช่องก่อน ไม่งั้นใช้ภาษาที่พบมากสุดของศิลปินนี้
    const name = parsed.clean + rawChannel;
    const mine = found.filter((f) => f.match.artist === 'same');
    const pool = (mine.length ? mine : found).map(({ item }) => scripts.get(item.record)!);
    const count = (s: string) => pool.filter((value) => value === s).length;
    const original = /\p{Script=Thai}/u.test(name) ? 'th' : /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(name) ? 'ja'
      : /\p{Script=Hangul}/u.test(name) ? 'ko' : count('th') ? 'th' : [...pool].sort((a, b) => count(b) - count(a))[0];
    const seen = new Set<string>();
    return found
      .map(({ item: { record }, match }) => ({
        record,
        tier: match.artist === 'same' ? 2 : match.artist === 'different' ? 0 : 1,
        score: match.score + (scripts.get(record) === original ? 20 : 0) + (record.hasWordSync ? 14 : record.syncedLyrics ? 12 : 0),
      }))
      .sort((a, b) => b.tier - a.tier || b.score - a.score)
      .map((f) => f.record)
      .filter((r) => !seen.has(content(r)) && !!seen.add(content(r)));
  };

  let ranked = rank();
  if (!ranked.length) {
    await search([
      { q: parsed.clean },
      ...alternatives.slice(0, 2).flatMap((g) => byName(g.song, g.artist)),
      ...titleNames(primary.song).slice(0, 3).map((name) => ({ track_name: name })),
    ]);
    ranked = rank();
  }
  const hit = ranked[(Math.max(0, Math.trunc(Number(query.skip))) || 0) % (ranked.length || 1)];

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
  const artist = store?.artist || primary.artist;
  if (!plain && !hit?.syncedLyrics && !lines.length && artist) {
    const fallback = await getJson('https://api.lyrics.ovh/v1/' + encodeURIComponent(artist) + '/' + encodeURIComponent(store?.title || primary.song));
    if (fallback && typeof fallback === 'object' && 'lyrics' in fallback && typeof fallback.lyrics === 'string') {
      plain = fallback.lyrics;
    }
  }
  const shown = lines.length ? lines.map((l) => l.main).join('\n') : hit?.syncedLyrics || plain;
  const sideHints = findSideHints(shown, ranked.slice(0, 12).flatMap((r) => [r.syncedLyrics || '', r.plainLyrics || '']).filter(Boolean));
  return ({ sideHints, synced: hit?.syncedLyrics || '', plain, lines, total: ranked.length, duration: hit?.duration });
}
