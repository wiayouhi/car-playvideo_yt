import { NextApiRequest, NextApiResponse } from 'next';
const get = async (url: string) => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(7000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const title = String(req.query.title || '').replace(/\(.*?\)|\[.*?\]|【.*?】|official|music video|lyrics?|\bMV\b|\|.*$/gi, '').trim();
  const artist = String(req.query.artist || '').replace(/- Topic|official|VEVO/gi, '').trim();
  if (!title) return res.status(400).json({ synced: '', plain: '' });

  // 1) LRCLIB (มีเวลา) 2) lyrics.ovh (ข้อความล้วน)
  let list = await get(`https://lrclib.net/api/search?q=${encodeURIComponent(`${title} ${artist}`)}`);
  if (!list?.length) list = await get(`https://lrclib.net/api/search?q=${encodeURIComponent(title)}`);
  const hit = list?.find((x: { syncedLyrics?: string }) => x.syncedLyrics) || list?.[0];
  let plain: string = hit?.plainLyrics || '';
  if (!plain && !hit?.syncedLyrics) {
    const [a, t] = title.includes(' - ') ? title.split(' - ') : [artist, title];
    plain = (await get(`https://api.lyrics.ovh/v1/${encodeURIComponent(a)}/${encodeURIComponent(t)}`))?.lyrics || '';
  }
  return res.status(200).json({ synced: hit?.syncedLyrics || '', plain });
}
