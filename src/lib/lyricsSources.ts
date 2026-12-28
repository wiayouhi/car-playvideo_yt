// ค้นเนื้อเพลงจากหลายแหล่งที่ไม่ต้องใช้ API key เรียกเฉพาะตอนผู้ใช้กด
import { parseLyrics, parseLyricsFile, type LyricLine } from '@/lib/lyrics';
import { parseTitle, rankLyricsMatches } from '@/lib/trackMatch';

export type PickedLyrics = { synced: string; plain: string; lines?: LyricLine[]; duration?: number; source?: string };
export type Kind = 'word' | 'line' | 'plain';
export type Found = { id: string; source: string; title: string; artist: string; duration?: number; kind: Kind; duet?: boolean; back?: boolean; preview?: string; load: () => Promise<PickedLyrics> };
export type Track = { videoId?: string; title: string; artist: string; duration: string };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function json(url: string): Promise<any> {
  const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

const seconds = (t: string) => t.replace('s', '').split(':').reduce((a, p) => a * 60 + Number(p), 0);

// ป้ายคนร้อง: คนแรกชิดซ้าย คนที่สองชิดขวา (v1000 = ร้องพร้อมกัน ให้ชิดซ้าย)
function tagger(ids: (string | null | undefined)[]) {
  const people = [...new Set(ids.filter((id): id is string => !!id && id !== 'v1000'))];
  return (id?: string | null) => people.length < 2 ? '' : people.indexOf(id || '') % 2 === 1 ? 'v2: ' : 'v1: ';
}
function tag<T extends { text: string; words: { text: string }[] }>(line: T, label: string) {
  line.text = label + line.text;
  if (line.words[0]) line.words[0].text = label + line.words[0].text;
  return line;
}

function ttml(xml: string): PickedLyrics {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const rows = Array.from(doc.getElementsByTagName('p'));
  const singer = tagger(rows.map((p) => p.getAttribute('ttm:agent')));
  const lines = rows.map((p) => {
    const words: { text: string; start_ms: number; end_ms: number }[] = [];
    const walk = (node: Node) => node.childNodes.forEach((child) => {
      if (child.nodeType === 3) {
        if (words.length && /^\s+$/.test(child.textContent || '')) words[words.length - 1].text += ' ';
        return;
      }
      const el = child as Element;
      if (/x-(translation|roman)/.test(el.getAttribute('ttm:role') || '')) return;
      const begin = el.getAttribute('begin');
      if (begin && !el.children.length) words.push({ text: el.textContent || '', start_ms: seconds(begin) * 1000, end_ms: seconds(el.getAttribute('end') || begin) * 1000 });
      else walk(el);
    });
    walk(p);
    const text = words.length ? words.map((w) => w.text).join('') : p.textContent?.trim() || '';
    const at = p.getAttribute('begin');
    return tag({ text, words, start_ms: at ? seconds(at) * 1000 : undefined, end_ms: seconds(p.getAttribute('end') || '0') * 1000 }, singer(p.getAttribute('ttm:agent')));
  });
  const timed = parseLyricsFile({ lines });
  return { synced: '', plain: timed.length ? '' : lines.map((l) => l.text.replace(/^v[12]: /, '')).join('\n'), lines: timed };
}

const convert = (text: string, format?: string): PickedLyrics =>
  format === 'ttml' || text.trimStart().startsWith('<') ? ttml(text)
    : /\[\d+:\d+/.test(text) ? { synced: text, plain: '' } : { synced: '', plain: text };
const kindOf = (d: PickedLyrics): Kind =>
  d.lines?.some((l) => l.mainParts.length) || /<\d+:\d+/.test(d.synced) ? 'word' : d.lines?.length || d.synced ? 'line' : 'plain';
const features = (data: PickedLyrics) => {
  const lines = data.lines?.length ? data.lines : parseLyrics(data.synced);
  return {
    kind: kindOf(data), duet: lines.some((l) => l.side === 'right'), back: lines.some((l) => Boolean(l.back)),
    preview: lines.find((l) => l.main.trim())?.main || data.plain.trim().split('\n')[0],
  };
};
const ready = (data: PickedLyrics) => ({ ...features(data), load: async () => data });

// ลำดับความน่าใช้: ซิงค์ได้ + แยกคนร้อง/เสียงประสานมาก่อน แล้วค่อยดูคำต่อคำ
export const rankOf = (f: { kind: Kind; duet?: boolean; back?: boolean }) =>
  f.kind === 'plain' ? 0.5 : (f.kind === 'word' ? 3 : 1) + (f.duet ? 4 : 0) + (f.back ? 4 : 0);

function sourcesFor(track: Track) {
  const length = /^\d+(:\d{1,2}){1,2}$/.test(track.duration) ? seconds(track.duration) : 0;
  const { song, artist } = parseTitle(track.title, track.artist, length).guesses[0];
  const params = (names: [string, string, string]) =>
    new URLSearchParams({ [names[0]]: song, [names[1]]: artist, ...(length ? { [names[2]]: String(length) } : {}) });
  const q = encodeURIComponent(`${song} ${artist}`.trim());

  const sources: Record<string, () => Promise<Omit<Found, 'source'>[]>> = {
    Unison: async () => {
      const list = (await json('https://unison.boidu.dev/lyrics/search?q=' + q))?.data || [];
      // โหลดเนื้อ 5 อันดับแรกให้ครบก่อน จะได้บอกความสามารถได้ถูกต้อง
      const found = await Promise.all(list.slice(0, 5).map(async (r: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
        const d = r.lyrics ? r : (await json('https://unison.boidu.dev/lyrics/' + r.id).catch(() => null))?.data;
        return d?.lyrics ? { id: 'u' + r.id, title: r.song, artist: r.artist, duration: r.duration, ...ready(convert(d.lyrics, d.format)) } : null;
      }));
      return found.filter((item) => item !== null);
    },
    BetterLyrics: async () => {
      const d = await json('https://lyrics-api.boidu.dev/getLyrics?' + params(['s', 'a', 'd']));
      return d?.ttml ? [{ id: 'b', title: song, artist, ...ready(ttml(d.ttml)) }] : [];
    },
    LyricsPlus: async () => {
      const d = await json('https://lyricsplus.binimum.org/v2/lyrics/get?' + params(['title', 'artist', 'duration']));
      if (!d?.lyrics?.length) return [];
      const singer = tagger(d.lyrics.map((l: any) => l.element?.singer)); // eslint-disable-line @typescript-eslint/no-explicit-any
      const lines = parseLyricsFile({ lines: d.lyrics.map((l: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
        const words = (d.type === 'Word' ? l.syllabus || [] : []).map((w: any) => ({ text: w.text, start_ms: w.time, end_ms: w.time + w.duration })); // eslint-disable-line @typescript-eslint/no-explicit-any
        return tag({ text: words.length ? words.map((w: { text: string }) => w.text).join('') : l.text, start_ms: l.time, end_ms: l.time + l.duration, words }, singer(l.element?.singer));
      }) });
      return [{ id: 'p', title: song, artist, ...ready({ synced: '', plain: '', lines }) }];
    },
    SimpMusic: async () => {
      if (!track.videoId) return [];
      const list = (await json('https://api-lyrics.simpmusic.org/v1/' + encodeURIComponent(track.videoId)))?.data || [];
      return list.slice(0, 5).map((r: any, i: number) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
        id: 's' + i, title: r.songTitle || song, artist: r.artistName || artist, duration: r.durationSeconds,
        ...ready(convert(r.richSyncLyrics || r.syncedLyrics || r.plainLyric || '')),
      }));
    },
    LRCLIB: async () => {
      const list = (await json('https://lrclib.net/api/search?q=' + q)) || [];
      return list.filter((r: any) => r.syncedLyrics || r.plainLyrics).slice(0, 8).map((r: any) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
        id: 'l' + r.id, title: r.trackName, artist: r.artistName, duration: r.duration,
        ...ready(convert(r.syncedLyrics || r.plainLyrics)),
      }));
    },
  };
  return sources;
}

export const searchSources = (track: Track) => Object.entries(sourcesFor(track)).map(([source, run]) => ({
  source,
  result: run().then((list) => list.map((item): Found => ({ ...item, source, load: async () => ({ ...(await item.load()), source }) }))),
}));

// เลือกอัตโนมัติ: รอทุกแหล่งให้ครบ แล้วเลือกอันที่รองรับมากที่สุด
export async function findBest<T extends PickedLyrics>(track: Track, base: T): Promise<T & { source: string }> {
  const out: T & { source: string } = { ...base, source: 'LRCLIB' };
  const length = /^\d+(:\d{1,2}){1,2}$/.test(track.duration) ? seconds(track.duration) : 0;
  const parsed = parseTitle(track.title, track.artist, length);
  if (parsed.isCompilation || !parsed.guesses[0]?.artist) return out;
  const top = base.synced || base.plain || base.lines?.length ? rankOf(features(base)) : 0;
  const reference = base.duration || length;
  const results = await Promise.allSettled(searchSources(track).map((s) => s.result));
  const all = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  // รับเฉพาะเพลงเดียวกัน และความยาวใกล้กัน
  const fits = rankLyricsMatches(parsed, all.map((item) => ({ title: item.title, artist: item.artist, duration: item.duration, item })), length)
    .filter(({ match }) => match.artist !== 'different')
    .map((found) => found.item.item)
    .filter((item) => !item.duration || !reference || Math.abs(item.duration - reference) <= 5)
    .sort((a, b) => rankOf(b) - rankOf(a));
  const fit = fits[0];
  if (!fit || rankOf(fit) <= top) return out;
  const data = await fit.load();
  return { ...base, ...data, lines: data.lines || [], duration: fit.duration || base.duration, source: fit.source };
}
