import { NextApiRequest, NextApiResponse } from 'next';
import connectDB from '@/lib/mongodb';
import Room from '@/models/Room';
import bcrypt from 'bcryptjs';
import { nanoid } from 'nanoid';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  await connectDB();

  if (req.method === 'GET') {
    // Get all public rooms
    try {
      const rooms = await Room.find({ isPublic: true })
        .select('-password -members.socketId -hostSocketId')
        .sort({ updatedAt: -1 })
        .limit(20);
      return res.status(200).json({ rooms });
    } catch (err) {
      return res.status(500).json({ error: 'Failed to fetch rooms' });
    }
  }

  if (req.method === 'POST') {
    // Create new room
    try {
      const { name, password, hostNickname, isPublic } = req.body;

      if (!name || !password || !hostNickname) {
        return res.status(400).json({ error: 'Name, password, and nickname are required' });
      }

      const hashedPassword = await bcrypt.hash(password, 10);
      const roomId = nanoid(6).toUpperCase();
      const hostSecret = nanoid(24); // Unique secret token for host identity

      const room = await Room.create({
        roomId,
        name,
        password: hashedPassword,
        hostNickname,
        hostSecret,
        hostSocketId: '',
        members: [],
        queue: [],
        currentIndex: -1,
        isPlaying: false,
        isPublic: isPublic !== false,
      });

      return res.status(201).json({
        roomId: room.roomId,
        name: room.name,
        hostNickname: room.hostNickname,
        hostSecret, // Return to client to store in localStorage
      });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to create room' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
