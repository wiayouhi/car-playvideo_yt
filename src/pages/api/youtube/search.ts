import { NextApiRequest, NextApiResponse } from 'next';
import { resolveYouTubeVideo, searchYouTubeUnlimited } from '@/lib/ytsearch';
import { BusyError } from '@/lib/limiter';
import { parseYouTubeInput } from '@/lib/youtubeLink';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rawQ = req.query.q;
  const query = (Array.isArray(rawQ) ? rawQ[0] : rawQ || '').trim();
  if (!query) {
    return res.status(400).json({ error: 'กรุณาพิมพ์คำค้นหาหรือวางลิงก์ YouTube' });
  }

  const input = parseYouTubeInput(query);
  if (input.kind === 'playlist') {
    return res.status(400).json({ results: [], error: 'กรุณาเปิดเพลงที่ต้องการในเพลย์ลิสต์ แล้วคัดลอกลิงก์ของเพลงนั้น' });
  }
  if (input.kind === 'invalid') {
    return res.status(400).json({ results: [], error: 'ลิงก์ YouTube ไม่ถูกต้อง กรุณาคัดลอกลิงก์วิดีโออีกครั้ง' });
  }
  if (input.kind === 'video' || input.kind === 'channel-live') {
    const video = await resolveYouTubeVideo(query);
    if (!video) return res.status(404).json({
      results: [],
      error: input.kind === 'channel-live' ? 'ไม่พบไลฟ์ที่กำลังถ่ายทอดของช่องนี้' : 'ไม่พบวิดีโอจากลิงก์นี้',
    });
    return res.status(200).json({ results: [video], provider: 'youtube-video', quotaUsed: 0 });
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
    if (err instanceof BusyError) {
      res.setHeader('Retry-After', '3');
      return res.status(503).json({ results: [], error: 'มีคนค้นหาพร้อมกันจำนวนมาก กรุณาลองใหม่อีกครั้ง' });
    }
    console.error('Unlimited YouTube search error:', err);
    return res.status(500).json({
      results: [],
      error: 'ค้นหาไม่สำเร็จในขณะนี้ กรุณาลองใหม่อีกครั้ง',
    });
  }
}
