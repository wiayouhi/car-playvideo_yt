import type { NextApiRequest, NextApiResponse } from 'next';

const HOST = /^(maps\.app\.goo\.gl|goo\.gl|((www|maps)\.)?google\.(com|co\.th))$/;
const N = '(-?\\d{1,3}\\.\\d+)';
const PATTERNS = [`!3d${N}!4d${N}`, `[?&](?:q|query|destination|ll)=${N},\\+?${N}`, `/(?:search|place|dir)/${N},\\+?${N}`, `@${N},${N}`];

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    let url = new URL(String(req.query.url));
    for (let i = 0; i < 6; i++) {
      // ตามเฉพาะโดเมนแผนที่ของ Google เท่านั้น
      if (url.protocol !== 'https:' || !HOST.test(url.hostname)) break;
      const full = decodeURIComponent(url.href);
      const hit = PATTERNS.map((p) => full.match(new RegExp(p))).find(Boolean);
      if (hit) {
        const name = full.match(/\/place\/([^/@]+)/)?.[1]?.replace(/\+/g, ' ') || 'จุดจากลิงก์แผนที่';
        return res.status(200).json({ lat: Number(hit[1]), lng: Number(hit[2]), name });
      }
      const next = (await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5000) })).headers.get('location');
      if (!next) break;
      url = new URL(next, url);
    }
  } catch {}
  return res.status(404).json({ error: 'อ่านพิกัดจากลิงก์นี้ไม่ได้ ลองคัดลอกพิกัดมาวางแทน' });
}
