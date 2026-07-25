import { NextApiRequest, NextApiResponse } from 'next';
import connectDB from '@/lib/mongodb';
import Room from '@/models/Room';
import bcrypt from 'bcryptjs';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  await connectDB();
  const { id } = req.query;

  if (req.method === 'GET') {
    try {
      const room = await Room.findOne({ roomId: id }).select('-password -members.socketId -hostSocketId');
      if (!room) return res.status(404).json({ error: 'Room not found' });
      return res.status(200).json({ room });
    } catch {
      return res.status(500).json({ error: 'Failed to fetch room' });
    }
  }

  if (req.method === 'POST') {
    // Verify password & join
    try {
      const { password, nickname } = req.body;
      const room = await Room.findOne({ roomId: id });
      if (!room) return res.status(404).json({ error: 'Room not found' });

      const valid = await bcrypt.compare(password, room.password);
      if (!valid) return res.status(401).json({ error: 'Wrong password' });

      return res.status(200).json({
        roomId: room.roomId,
        name: room.name,
        hostNickname: room.hostNickname,
        isHost: room.hostNickname === nickname,
        currentIndex: room.currentIndex,
        queue: room.queue,
      });
    } catch {
      return res.status(500).json({ error: 'Failed to join room' });
    }
  }

  if (req.method === 'DELETE') {
    try {
      await Room.deleteOne({ roomId: id });
      return res.status(200).json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to delete room' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
