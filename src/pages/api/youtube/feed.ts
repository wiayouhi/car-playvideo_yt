import { NextApiRequest, NextApiResponse } from 'next';
import { FEED_CATEGORIES, getMusicFeed, searchYouTubeUnlimited } from '@/lib/ytsearch';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rawCat = req.query.category;
  const category = (Array.isArray(rawCat) ? rawCat[0] : rawCat || 'energize').trim();
  const rawSeed = req.query.seed;
  const seed = (Array.isArray(rawSeed) ? rawSeed[0] : rawSeed || '').trim();
  const limitParam = parseInt(String(req.query.limit || '24'), 10);
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 60) : 48;
  const refresh = req.query.refresh === '1' || req.query.refresh === 'true';

  try {
    // If user requests personalized feed from their recent search history
    if (category === 'foryou' && seed) {
      const lists = await Promise.all(seed.split('|').slice(0, 4).map((a) => searchYouTubeUnlimited(`${a} เพลง`, 20)));
      const mixed = Array.from({ length: 20 }, (_, i) => lists.map((l) => l[i])).flat().filter(Boolean);
      const items = [...new Map(mixed.map((v) => [v.videoId, v])).values()]
        .filter((v) => v.duration.split(':').length < 3 && parseInt(v.duration) < 10)
        .slice(0, limit);
      const shuffled = refresh ? [...items].sort(() => Math.random() - 0.5) : items;
      return res.status(200).json({
        category,
        seed,
        categories: [{ id: 'foryou', label: `แนะนำจาก "${seed.split('|')[0].slice(0, 14)}"` }, ...FEED_CATEGORIES.map(({ id, label }) => ({ id, label }))],
        items: shuffled,
        provider: 'yt-search-unlimited',
      });
    }

    const items = await getMusicFeed(category, limit, refresh);
    const categories = seed
      ? [{ id: 'foryou', label: `แนะนำจาก "${seed.split('|')[0].slice(0, 14)}"` }, ...FEED_CATEGORIES.map(({ id, label }) => ({ id, label }))]
      : FEED_CATEGORIES.map(({ id, label }) => ({ id, label }));

    return res.status(200).json({
      category,
      categories,
      items,
      provider: 'yt-search-unlimited',
    });
  } catch (err) {
    console.error('Feed fetch error:', err);
    return res.status(500).json({
      category,
      categories: FEED_CATEGORIES.map(({ id, label }) => ({ id, label })),
      items: [],
      error: 'โหลดฟีดเพลงไม่สำเร็จ กรุณาลองใหม่',
    });
  }
}
