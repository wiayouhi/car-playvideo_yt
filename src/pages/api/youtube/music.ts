import type { NextApiRequest, NextApiResponse } from 'next';
import { BusyError } from '@/lib/limiter';
import { shared } from '@/lib/serverCache';
import { musicBrowse, musicSearch, musicSongs } from '@/lib/ytmusic';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const { q, tab, id, list, token } = req.query;
  try {
    let load;
    if (typeof list === 'string' && /^[\w-]{5,100}$/.test(list)) load = () => musicSongs(list, typeof token === 'string' ? token : undefined);
    else if (typeof id === 'string' && /^[\w-]{5,100}$/.test(id)) load = () => musicBrowse(id);
    else if (typeof q === 'string' && q.trim()) load = async () => ({ items: await musicSearch(q.trim().slice(0, 200), String(tab)) });
    else return res.status(400).json({ error: 'คำขอไม่ถูกต้อง' });
    const data = await shared<unknown>('music:' + JSON.stringify([typeof q === 'string' ? q.trim().toLowerCase().replace(/\s+/g, ' ') : q, tab, id, list, token]), typeof q === 'string' ? 1_800_000 : 300_000, load);
    res.setHeader('Cache-Control', 'public, s-maxage=300');
    return res.status(200).json(data);
  } catch (err) {
    if (err instanceof BusyError) {
      res.setHeader('Retry-After', '3');
      return res.status(503).json({ error: 'มีคนค้นหาพร้อมกันจำนวนมาก กรุณาลองใหม่อีกครั้ง' });
    }
    console.error('YouTube Music error:', err);
    return res.status(502).json({ error: 'โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่' });
  }
}
