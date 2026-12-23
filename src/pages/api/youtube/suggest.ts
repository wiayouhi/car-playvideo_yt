import { NextApiRequest, NextApiResponse } from 'next';

/**
 * Free YouTube search autocomplete suggestions (no API key or quota required).
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rawQ = req.query.q;
  const query = (Array.isArray(rawQ) ? rawQ[0] : rawQ || '').trim();
  if (!query || query.length < 2) {
    return res.status(200).json({ suggestions: [] });
  }

  try {
    const url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=th&q=${encodeURIComponent(query)}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (!response.ok) {
      return res.status(200).json({ suggestions: [] });
    }
    const data = await response.json();
    const list = Array.isArray(data?.[1]) ? data[1].slice(0, 8) : [];
    return res.status(200).json({ suggestions: list });
  } catch {
    return res.status(200).json({ suggestions: [] });
  }
}
