import { roomAccess } from '@/lib/roomGuard';
import { NextApiRequest, NextApiResponse } from 'next';
import connectDB from '@/lib/mongodb';
import Room from '@/models/Room';
import bcrypt from 'bcryptjs';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    await connectDB();
  } catch (err) {
    console.error('DB connect error:', err);
    return res.status(500).json({ error: 'เชื่อมต่อฐานข้อมูลไม่สำเร็จ' });
  }

  const rawId = req.query.id;
  const id = (Array.isArray(rawId) ? rawId[0] : rawId || '').toUpperCase();

  if (req.method === 'GET') {
    try {
      const room = await Room.findOne({ roomId: id }).select(
        '-password -hostSecret -members.socketId -displays.socketId -hostSocketId'
      );
      if (!room) return res.status(404).json({ error: 'ไม่พบห้องนี้' });
      const locked = await Room.exists({ roomId: id, password: { $nin: [null, ''] } });
      return res.status(200).json({ room, hasPassword: Boolean(locked) });
    } catch {
      return res.status(500).json({ error: 'โหลดข้อมูลห้องไม่สำเร็จ' });
    }
  }

  if (req.method === 'POST') {
    try {
      const { password, nickname, access } = req.body || {};
      const room = await Room.findOne({ roomId: id });
      if (!room) return res.status(404).json({ error: 'ไม่พบห้องนี้' });

      const valid = access === roomAccess(room.roomId, room.password) || await bcrypt.compare(String(password || ''), room.password);
      if (!valid) return res.status(401).json({ error: 'รหัสผ่านไม่ถูกต้อง' });

      return res.status(200).json({
        access: room.password ? roomAccess(room.roomId, room.password) : undefined,
        roomId: room.roomId,
        name: room.name,
        hostNickname: room.hostNickname,
        isHost: room.hostNickname === (nickname || '').trim(),
        currentIndex: room.currentIndex,
        queue: room.queue,
        displays: room.displays || [],
      });
    } catch {
      return res.status(500).json({ error: 'เข้าร่วมห้องไม่สำเร็จ' });
    }
  }

  if (req.method === 'DELETE') {
    try {
      await Room.deleteOne({ roomId: id });
      return res.status(200).json({ success: true });
    } catch {
      return res.status(500).json({ error: 'ลบห้องไม่สำเร็จ' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
