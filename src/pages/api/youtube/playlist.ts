import { NextApiRequest, NextApiResponse } from 'next';
import ytSearch from 'yt-search';

function extractPlaylistId(input: string): string | null {
  const trimmed = input.trim();
  const match = trimmed.match(/[?&]list=([a-zA-Z0-9_-]+)/);
  if (match) return match[1];
  if (/^(PL|OL|RD|UU|FL)[a-zA-Z0-9_-]{8,}$/.test(trimmed)) return trimmed;
  return null;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rawUrl = req.query.url || req.query.id;
  const input = (Array.isArray(rawUrl) ? rawUrl[0] : rawUrl || '').trim();
  if (!input) {
    return res.status(400).json({ error: 'กรุณาวางลิงก์เพลย์ลิสต์ YouTube หรือ YouTube Music' });
  }

  const listId = extractPlaylistId(input);
  if (!listId) {
    return res.status(400).json({ error: 'ลิงก์เพลย์ลิสต์ไม่ถูกต้อง (ต้องมี ?list=...)' });
  }

  try {
    const playlist = await ytSearch({ listId });
    if (!playlist || !playlist.videos?.length) {
      return res.status(404).json({ error: 'ไม่พบเพลงในเพลย์ลิสต์นี้ (อาจเป็นเพลย์ลิสต์ส่วนตัว)' });
    }

    const items = playlist.videos
      .filter((v) => v && v.videoId && v.title)
      .slice(0, 50)
      .map((v) => ({
        videoId: v.videoId,
        title: v.title,
        thumbnail: v.thumbnail || v.image || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
        channelTitle: v.author?.name || playlist.author?.name || 'YouTube',
        duration: v.duration?.timestamp || '',
      }));

    return res.status(200).json({
      listId,
      title: playlist.title || 'YouTube Playlist',
      author: playlist.author?.name || '',
      count: items.length,
      items,
    });
  } catch (err) {
    console.error('Playlist sync error:', err);
    return res.status(500).json({ error: 'ดึงข้อมูลเพลย์ลิสต์ไม่สำเร็จ ตรวจสอบว่าเป็นเพลย์ลิสต์สาธารณะ' });
  }
}
