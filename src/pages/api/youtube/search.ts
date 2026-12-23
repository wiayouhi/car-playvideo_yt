import { NextApiRequest, NextApiResponse } from 'next';
import { searchYouTubeUnlimited } from '@/lib/ytsearch';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rawQ = req.query.q;
  const query = (Array.isArray(rawQ) ? rawQ[0] : rawQ || '').trim();
  if (!query) {
    return res.status(400).json({ error: 'กรุณาพิมพ์คำค้นหาหรือวางลิงก์ YouTube' });
  }

  const limitParam = parseInt(String(req.query.limit || '14'), 10);
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 60) : 14;

  try {
    const results = await searchYouTubeUnlimited(query, limit, Math.min(Math.max(Number(req.query.page) || 1, 1), 8));
    return res.status(200).json({
      results,
      provider: 'yt-search-unlimited',
      quotaUsed: 0,
    });
  } catch (err) {
    console.error('Unlimited YouTube search error:', err);
    return res.status(500).json({
      results: [],
      error: 'ค้นหาไม่สำเร็จในขณะนี้ กรุณาลองใหม่อีกครั้ง',
    });
  }
}
