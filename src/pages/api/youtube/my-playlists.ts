import { NextApiRequest, NextApiResponse } from 'next';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '../auth/[...nextauth]';

interface GooglePlaylistItem {
  id: string;
  snippet: {
    title: string;
    description?: string;
    thumbnails?: {
      high?: { url: string };
      medium?: { url: string };
      default?: { url: string };
    };
  };
  contentDetails?: {
    itemCount?: number;
  };
}

interface GooglePlaylistVideo {
  snippet: {
    title: string;
    videoOwnerChannelTitle?: string;
    channelTitle?: string;
    resourceId?: { videoId?: string };
    thumbnails?: {
      high?: { url: string };
      medium?: { url: string };
      default?: { url: string };
    };
  };
}

/**
 * Per-user YouTube playlist sync using the signed-in Google user's own OAuth token.
 * Completely isolated per user account — requires Google Sign-In.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const session = (await getServerSession(req, res, authOptions)) as {
    accessToken?: string;
    provider?: string;
    user?: { name?: string; email?: string };
  } | null;

  if (!session || !session.accessToken) {
    return res.status(401).json({
      error: 'กรุณาเข้าสู่ระบบด้วย Google เพื่อซิงก์เพลย์ลิสต์ YouTube ส่วนตัวของคุณ',
      requiresGoogleAuth: true,
    });
  }

  const authHeader = {
    Authorization: `Bearer ${session.accessToken}`,
  };

  const playlistId = typeof req.query.playlistId === 'string' ? req.query.playlistId.trim() : '';

  try {
    // Mode 1: Fetch items inside a specific playlist owned by this Google user
    if (playlistId) {
      const url = `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=50&playlistId=${encodeURIComponent(playlistId)}`;
      const ytRes = await fetch(url, { headers: authHeader });
      const data = await ytRes.json();

      if (!ytRes.ok) {
        return res.status(ytRes.status).json({
          error: data?.error?.message || 'ไม่สามารถดึงเพลงในเพลย์ลิสต์นี้ได้ (ลองออกจากระบบแล้วเข้าสู่ระบบ Google ใหม่)',
        });
      }

      const items = ((data.items || []) as GooglePlaylistVideo[])
        .filter((it) => it.snippet?.resourceId?.videoId && it.snippet?.title !== 'Private video' && it.snippet?.title !== 'Deleted video')
        .map((it) => {
          const vid = it.snippet.resourceId!.videoId!;
          return {
            videoId: vid,
            title: it.snippet.title,
            thumbnail:
              it.snippet.thumbnails?.medium?.url ||
              it.snippet.thumbnails?.high?.url ||
              it.snippet.thumbnails?.default?.url ||
              `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
            channelTitle: it.snippet.videoOwnerChannelTitle || it.snippet.channelTitle || 'YouTube',
            duration: '',
          };
        });

      return res.status(200).json({ playlistId, count: items.length, items });
    }

    // Mode 2: List this Google user's own playlists
    const url = 'https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&mine=true&maxResults=30';
    const ytRes = await fetch(url, { headers: authHeader });
    const data = await ytRes.json();

    if (!ytRes.ok) {
      return res.status(ytRes.status).json({
        error: data?.error?.message || 'ไม่สามารถดึงรายการเพลย์ลิสต์ของคุณได้ กรุณาตรวจสอบสิทธิ์ YouTube ใน Google Account',
      });
    }

    const playlists = ((data.items || []) as GooglePlaylistItem[]).map((pl) => ({
      id: pl.id,
      title: pl.snippet.title,
      itemCount: pl.contentDetails?.itemCount || 0,
      thumbnail:
        pl.snippet.thumbnails?.medium?.url ||
        pl.snippet.thumbnails?.high?.url ||
        pl.snippet.thumbnails?.default?.url ||
        '',
    }));

    return res.status(200).json({
      user: session.user?.name || session.user?.email || 'Google User',
      playlists,
    });
  } catch (err) {
    console.error('Google YouTube sync error:', err);
    return res.status(500).json({ error: 'เกิดข้อผิดพลาดในการเชื่อมต่อกับ YouTube' });
  }
}
