// โหลดข้อมูลเพลงฝั่งผู้ใช้: จำไว้ในเครื่อง และเรียกเซิร์ฟเวอร์เฉพาะตอนจำเป็น
import { lookupLyrics, translate, type LyricsQuery } from './lyricsLookup';
import { findBest, type PickedLyrics, type Track } from './lyricsSources';

const memory = new Map<string, Promise<unknown>>();
const PREFIX = 'data1:';
const DAY = 86_400_000;

function cached<T>(key: string, ttl: number, load: () => Promise<T>, keep: (value: T) => boolean): Promise<T> {
  const hit = memory.get(key) as Promise<T> | undefined;
  if (hit) return hit;
  try {
    const saved = JSON.parse(localStorage.getItem(PREFIX + key) || 'null');
    if (saved && saved.until > Date.now()) return Promise.resolve(saved.value as T);
  } catch { /* อ่านไม่ได้ก็โหลดใหม่ */ }
  const task = load().then((value) => {
    if (!keep(value)) memory.delete(key);
    else {
      try {
        // เก็บในเครื่องไม่เกิน 60 รายการ
        const keys = Object.keys(localStorage).filter((k) => k.startsWith(PREFIX));
        if (keys.length >= 60) keys.slice(0, 20).forEach((k) => localStorage.removeItem(k));
        localStorage.setItem(PREFIX + key, JSON.stringify({ until: Date.now() + ttl, value }));
      } catch { /* พื้นที่เต็ม ใช้แค่ในหน่วยความจำ */ }
    }
    return value;
  }, (error) => { memory.delete(key); throw error; });
  memory.set(key, task);
  if (memory.size > 100) memory.delete(memory.keys().next().value as string);
  return task;
}

async function server<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(String(res.status));
  return res.json() as Promise<T>;
}

export type LyricsResult = Awaited<ReturnType<typeof lookupLyrics>>;

export const getLyrics = (query: LyricsQuery) => {
  const params = new URLSearchParams({ title: query.title, artist: query.artist || '', duration: query.duration || '', skip: query.skip || '0' }).toString();
  return cached<LyricsResult>('ly3:' + params, DAY, () => lookupLyrics(query).catch(() => server<LyricsResult>('/api/lyrics?' + params)),
    (d) => Boolean(d.synced || d.plain || d.lines?.length));
};

export const getBestLyrics = <T extends PickedLyrics>(track: Track, base: T) =>
  cached<T & { source: string }>('best2:' + JSON.stringify(track), DAY, () => findBest(track, base),
    (d) => Boolean(d.synced || d.plain || d.lines?.length));

export const getTranslation = (texts: string[]) => {
  let hash = 0;
  const all = texts.join('\n');
  for (let i = 0; i < all.length; i++) hash = (Math.imul(hash, 31) + all.charCodeAt(i)) | 0;
  return cached<{ tr: Record<string, string> }>(`tr:${hash}:${all.length}`, 7 * DAY, async () => {
    const tr = await translate(texts).catch(() => ({}));
    if (Object.keys(tr).length) return { tr };
    return server<{ tr: Record<string, string> }>('/api/lyrics', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texts }) });
  }, (d) => Object.keys(d.tr || {}).length > 0);
};

export const getCanvas = <T extends { source?: string }>(params: URLSearchParams) =>
  cached<T>('cv:' + params.toString(), DAY / 4, () => server<T>('/api/canvas?' + params.toString()), (d) => d.source !== 'none');
