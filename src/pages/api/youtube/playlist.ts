import type { NextApiRequest, NextApiResponse } from 'next';
import { parseYouTubeInput } from '@/lib/youtubeLink';
import { resolveYouTubeVideo } from '@/lib/ytsearch';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const raw = req.query.url || req.query.id;
  const input = (Array.isArray(raw) ? raw[0] : raw || '').trim();
  const parsed = parseYouTubeInput(input);
  if (parsed.kind === 'playlist') {
    return res.status(400).json({ error: 'กรุณาเปิดเพลงที่ต้องการในเพลย์ลิสต์ แล้วคัดลอกลิงก์ของเพลงนั้น' });
  }
  if (parsed.kind !== 'video' && parsed.kind !== 'channel-live') {
    return res.status(400).json({ error: 'กรุณาวางลิงก์เพลงหรือไลฟ์ YouTube' });
  }
  const video = await resolveYouTubeVideo(input);
  if (!video) {
    return res.status(404).json({ error: parsed.kind === 'channel-live' ? 'ไม่พบไลฟ์ที่กำลังถ่ายทอดของช่องนี้' : 'ไม่พบวิดีโอจากลิงก์นี้' });
  }
  return res.status(200).json({ kind: 'video', title: video.title, count: 1, items: [video] });
}
