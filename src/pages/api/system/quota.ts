import { NextApiRequest, NextApiResponse } from 'next';
import mongoose from 'mongoose';
import connectDB, { getDatabaseMode } from '@/lib/mongodb';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    await connectDB();

    let dbSizeInMB = 0;
    const dbMaxSizeInMB = 512;

    if (mongoose.connection.db) {
      try {
        const stats = await mongoose.connection.db.command({ dbStats: 1 });
        if (stats && stats.storageSize) {
          dbSizeInMB = parseFloat((stats.storageSize / (1024 * 1024)).toFixed(2));
        }
      } catch {
        dbSizeInMB = 0;
      }
    }

    return res.status(200).json({
      db: {
        usedMB: dbSizeInMB,
        maxMB: dbMaxSizeInMB,
        percentage: Math.min(100, (dbSizeInMB / dbMaxSizeInMB) * 100),
        mode: getDatabaseMode(),
      },
      youtube: {
        provider: 'yt-search-unlimited',
        unlimited: true,
        used: 0,
        max: -1,
        percentage: 0,
      },
    });
  } catch (error) {
    console.error('Fetch quota error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
