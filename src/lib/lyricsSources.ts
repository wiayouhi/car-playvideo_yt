// ค้นเนื้อเพลงจากหลายแหล่งที่ไม่ต้องใช้ API key เรียกเฉพาะตอนผู้ใช้กด
import { parseLyrics, parseLyricsFile, type LyricLine } from '@/lib/lyrics';
import { parseTitle, rankLyricsMatches } from '@/lib/trackMatch';

export type PickedLyrics = { synced: string; plain: string; lines?: LyricLine[]; duration?: number; source?: string };
export type Kind = 'word' | 'line' | 'plain';
export type Found = { id: string; source: string; title: string; artist: string; duration?: number; kind: Kind; duet?: boolean; back?: boolean; preview?: string; load: () => Promise<PickedLyrics> };
export type Track = { videoId?: string; title: string; artist: string; duration: string };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function json(url: string): Promise<any> {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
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
const ready = (data: PickedLyrics) => {
  const lines = data.lines?.length ? data.lines : parseLyrics(data.synced);
  return {
    kind: kindOf(data), duet: lines.some((l) => l.side === 'right'), back: lines.some((l) => l.backParts.length > 0),
    preview: lines.find((l) => l.main.trim())?.main || data.plain.trim().split('\n')[0],
    load: async () => data,
  };
};

function sourcesFor(track: Track) {
  const length = /^\d+(:\d{1,2}){1,2}$/.test(track.duration) ? seconds(track.duration) : 0;
  const { song, artist } = parseTitle(track.title, track.artist, length).guesses[0];
  const params = (names: [string, string, string]) =>
    new URLSearchParams({ [names[0]]: song, [names[1]]: artist, ...(length ? { [names[2]]: String(length) } : {}) });
  const q = encodeURIComponent(`${song} ${artist}`.trim());

  const sources: Record<string, () => Promise<Omit<Found, 'source'>[]>> = {
    Unison: async () => {
      const list = (await json('https://unison.boidu.dev/lyrics/search?q=' + q))?.data || [];
      return list.slice(0, 8).map((r: any) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
        id: 'u' + r.id, title: r.song, artist: r.artist, duration: r.duration,
        // ถ้าผลค้นมีเนื้อมาด้วยก็บอกความสามารถได้เลย ถ้าไม่มี ค่อยโหลดตอนกด
        ...(r.lyrics ? ready(convert(r.lyrics, r.format)) : {
          kind: (/rich|word|syllable/i.test(r.syncType) ? 'word' : r.format === 'plain' || /plain|none/i.test(r.syncType) ? 'plain' : 'line') as Kind,
          load: async () => {
            const d = (await json('https://unison.boidu.dev/lyrics/' + r.id))?.data;
            return convert(d.lyrics, d.format);
          },
        }),
      }));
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

const SCORE = { plain: 1, line: 2, word: 3 };
const level = (d: PickedLyrics) => d.synced || d.lines?.length || d.plain ? SCORE[kindOf(d)] : 0;

// เลือกอัตโนมัติ: ถามทีละแหล่ง เจอแบบคำต่อคำแล้วหยุดทันที
export async function findBest<T extends PickedLyrics>(track: Track, base: T): Promise<T & { source: string }> {
  let out: T & { source: string } = { ...base, source: 'LRCLIB' };
  const length = /^\d+(:\d{1,2}){1,2}$/.test(track.duration) ? seconds(track.duration) : 0;
  const parsed = parseTitle(track.title, track.artist, length);
  if (level(out) === 3 || parsed.isCompilation || !parsed.guesses[0]?.artist) return out;
  const reference = base.duration || length;
  const sources = sourcesFor(track);
  for (const name of ['Unison', 'LyricsPlus', 'BetterLyrics', 'SimpMusic']) {
    try {
      const list = await sources[name]();
      // รับเฉพาะเพลงเดียวกัน และความยาวใกล้กัน กันได้เนื้อผิดเพลงหรือผิดเวอร์ชัน
      const fit = rankLyricsMatches(parsed, list.map((item) => ({ title: item.title, artist: item.artist, duration: item.duration, item })), length)
        .filter(({ match }) => match.artist !== 'different')
        .map((found) => found.item.item)
        .filter((item) => !item.duration || !reference || Math.abs(item.duration - reference) <= 5)
        .sort((a, b) => SCORE[b.kind] - SCORE[a.kind] || Number(!!b.duet) - Number(!!a.duet))[0];
      if (!fit || SCORE[fit.kind] <= level(out)) continue;
      const data = await fit.load();
      if (level(data) > level(out)) out = { ...base, ...data, lines: data.lines || [], duration: fit.duration || base.duration, source: name };
      if (level(out) === 3) break;
    } catch { /* แหล่งนี้ใช้ไม่ได้ ลองแหล่งถัดไป */ }
  }
  return out;
}
