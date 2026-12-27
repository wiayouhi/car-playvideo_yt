import type { NextApiRequest, NextApiResponse } from 'next';
import { lookupLyrics, translate } from '@/lib/lyricsLookup';

// ใช้เป็นทางสำรอง เมื่อเบราว์เซอร์ของผู้ใช้ค้นหาเองไม่ได้
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'POST') {
    const texts = Array.isArray(req.body?.texts)
      ? (req.body.texts as unknown[]).filter((t): t is string => typeof t === 'string' && t.length <= 300).slice(0, 200) : [];
    return res.status(200).json({ tr: texts.length ? await translate(texts) : {} });
  }
  const one = (name: string) => String(req.query[name] || '');
  if (!one('title').trim()) return res.status(400).json({ synced: '', plain: '' });
  try {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.status(200).json(await lookupLyrics({ title: one('title'), artist: one('artist'), duration: one('duration'), skip: one('skip') }));
  } catch {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ synced: '', plain: '', lines: [], total: 0 });
  }
}
