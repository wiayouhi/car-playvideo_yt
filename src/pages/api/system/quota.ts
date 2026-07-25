import { NextApiRequest, NextApiResponse } from 'next';
import mongoose from 'mongoose';
import connectDB from '@/lib/mongodb';
import SystemQuota from '@/models/SystemQuota';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    await connectDB();

    // 1. Get DB Stats
    let dbSizeInMB = 0;
    const dbMaxSizeInMB = 512; // Free tier (M0)
    
    if (mongoose.connection.db) {
      const stats = await mongoose.connection.db.command({ dbStats: 1 });
      // storageSize is in bytes
      if (stats && stats.storageSize) {
        dbSizeInMB = parseFloat((stats.storageSize / (1024 * 1024)).toFixed(2));
      }
    }

    // 2. Get YouTube Quota for today
    const today = new Date().toISOString().split('T')[0];
    let ytQuotaUsed = 0;
    const ytQuotaMax = 10000;

    const quotaRecord = await SystemQuota.findOne({ date: today });
    if (quotaRecord) {
      ytQuotaUsed = quotaRecord.youtubeQuotaUsed;
    }

    return res.status(200).json({
      db: {
        usedMB: dbSizeInMB,
        maxMB: dbMaxSizeInMB,
        percentage: Math.min(100, (dbSizeInMB / dbMaxSizeInMB) * 100),
      },
      youtube: {
        used: ytQuotaUsed,
        max: ytQuotaMax,
        percentage: Math.min(100, (ytQuotaUsed / ytQuotaMax) * 100),
      }
    });
  } catch (error) {
    console.error('Fetch quota error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
