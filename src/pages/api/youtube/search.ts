import { NextApiRequest, NextApiResponse } from 'next';
import connectDB from '@/lib/mongodb';
import SystemQuota from '@/models/SystemQuota';

const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY;

function extractVideoId(url: string): string | null {
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
    /^([a-zA-Z0-9_-]{11})$/,
  ];
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match) return match[1];
  }
  return null;
}

async function incrementQuota(amount: number) {
  try {
    await connectDB();
    const today = new Date().toISOString().split('T')[0];
    await SystemQuota.findOneAndUpdate(
      { date: today },
      { $inc: { youtubeQuotaUsed: amount } },
      { upsert: true, new: true }
    );
  } catch (err) {
    console.error('Failed to increment quota', err);
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const { q } = req.query;
  if (!q) return res.status(400).json({ error: 'Query required' });

  const query = q as string;

  // Check if it's a URL first
  const videoId = extractVideoId(query);
  if (videoId) {
    // It's a direct URL/ID - fetch video info
    if (YOUTUBE_API_KEY) {
      try {
        const apiUrl = `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails&id=${videoId}&key=${YOUTUBE_API_KEY}`;
        const response = await fetch(apiUrl);
        const data = await response.json();
        
        await incrementQuota(1); // 1 unit for videos.list

        if (data.items && data.items.length > 0) {
          const item = data.items[0];
          return res.status(200).json({
            results: [{
              videoId: item.id,
              title: item.snippet.title,
              thumbnail: item.snippet.thumbnails.high?.url || item.snippet.thumbnails.default?.url,
              channelTitle: item.snippet.channelTitle,
              duration: formatDuration(item.contentDetails.duration),
            }],
          });
        }
      } catch (err) {
        console.error('YouTube API error:', err);
      }
    }

    // Fallback: return basic info from videoId
    return res.status(200).json({
      results: [{
        videoId,
        title: `Video ${videoId}`,
        thumbnail: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
        channelTitle: '',
        duration: '',
      }],
    });
  }

  // Search by keyword
  if (YOUTUBE_API_KEY) {
    try {
      const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&q=${encodeURIComponent(query)}&type=video&maxResults=10&key=${YOUTUBE_API_KEY}`;
      const searchRes = await fetch(searchUrl);
      const searchData = await searchRes.json();
      
      await incrementQuota(100); // 100 units for search.list

      if (searchData.items) {
        const results = searchData.items.map((item: {
          id: { videoId: string };
          snippet: {
            title: string;
            thumbnails: { high?: { url: string }; default: { url: string } };
            channelTitle: string;
          };
        }) => ({
          videoId: item.id.videoId,
          title: item.snippet.title,
          thumbnail: item.snippet.thumbnails.high?.url || item.snippet.thumbnails.default?.url,
          channelTitle: item.snippet.channelTitle,
          duration: '',
        }));

        return res.status(200).json({ results });
      }
    } catch (err) {
      console.error('YouTube search error:', err);
    }
  }

  // Fallback when no API key
  return res.status(200).json({
    results: [],
    error: 'YouTube API key not configured. Please paste a YouTube URL directly.',
  });
}

function formatDuration(iso: string): string {
  if (!iso) return '';
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return '';
  const h = parseInt(match[1] || '0');
  const m = parseInt(match[2] || '0');
  const s = parseInt(match[3] || '0');
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}
