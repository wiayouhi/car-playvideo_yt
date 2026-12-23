import type { NextApiRequest, NextApiResponse } from 'next';
import os from 'os';
import connectDB from '@/lib/mongodb';
import Room from '@/models/Room';

const cache: Record<string, { at: number; ok: boolean; ms: number }> = {};
async function probe(key: string, url: string) {
  if (!cache[key] || Date.now() - cache[key].at > 60000) {
    const t = Date.now();
    const ok = await fetch(url, { signal: AbortSignal.timeout(4000) }).then((r) => r.ok).catch(() => false);
    cache[key] = { at: Date.now(), ok, ms: Date.now() - t };
  }
  return cache[key];
}

// public page: totals only; names and songs come from public rooms only
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const io = (res.socket as unknown as { server?: { io?: { engine?: { clientsCount: number } } } })?.server?.io;
  const mem = process.memoryUsage();
  const mb = (n: number) => Math.round(n / 1048576);
  const [player, suggest] = await Promise.all([
    probe('player', 'https://www.youtube.com/iframe_api'),
    probe('suggest', 'https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=a'),
  ]);
  const data = {
    db: false, ping: 0, realtime: Boolean(io), online: io?.engine?.clientsCount ?? 0, player, suggest,
    server: { uptime: Math.floor(process.uptime()), rss: mb(mem.rss), heap: mb(mem.heapUsed), heapTotal: mb(mem.heapTotal), load: +os.loadavg()[0].toFixed(2), cpus: os.cpus().length, node: process.version.split('.')[0], platform: os.platform() },
    totals: {} as Record<string, number>, top: [] as { name: string; count: number }[],
  };
  try {
    const t = Date.now();
    await connectDB();
    const rooms = await Room.find({}, 'isPublic isPlaying standbyMode locked password queue.channelTitle displays.socketId').lean();
    data.ping = Date.now() - t;
    data.db = true;
    const count = (f: (r: (typeof rooms)[number]) => unknown) => rooms.filter(f).length;
    const sum = (f: (r: (typeof rooms)[number]) => number) => rooms.reduce((n, r) => n + f(r), 0);
    data.totals = {
      rooms: rooms.length, playing: count((r) => r.isPlaying), standby: count((r) => (r as { standbyMode?: boolean }).standbyMode),
      public: count((r) => r.isPublic), withPassword: count((r) => r.password), closed: count((r) => r.locked),
      songs: sum((r) => r.queue?.length || 0), displays: sum((r) => r.displays?.length || 0),
    };
    const artists: Record<string, number> = {};
    rooms.filter((r) => r.isPublic && !r.password).forEach((r) => r.queue?.forEach((q: { channelTitle?: string }) => { if (q.channelTitle) artists[q.channelTitle] = (artists[q.channelTitle] || 0) + 1; }));
    data.top = Object.entries(artists).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, n]) => ({ name, count: n }));
  } catch (err) {
    console.error('status db error:', err);
  }
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json(data);
}
