import { NextApiRequest, NextApiResponse } from 'next';
import connectDB from '@/lib/mongodb';
import Room from '@/models/Room';
import bcrypt from 'bcryptjs';
import { nanoid } from 'nanoid';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    await connectDB();
  } catch (err) {
    console.error('DB connect error:', err);
    return res.status(500).json({ error: 'เชื่อมต่อฐานข้อมูลไม่สำเร็จ' });
  }

  if (req.method === 'GET') {
    try {
      const rooms = await Room.find({ isPublic: true })
        .select('-password -hostSecret -members.socketId -displays.socketId -hostSocketId')
        .sort({ updatedAt: -1 })
        .limit(24);
      return res.status(200).json({ rooms });
    } catch (err) {
      console.error('Fetch rooms error:', err);
      return res.status(500).json({ error: 'ไม่สามารถโหลดรายการห้องได้' });
    }
  }

  if (req.method === 'POST') {
    try {
      const { name, password, hostNickname, isPublic } = req.body || {};

      if (!name?.trim() || !password?.trim() || !hostNickname?.trim()) {
        return res.status(400).json({ error: 'กรุณากรอกชื่อห้อง รหัสผ่าน และชื่อเล่นให้ครบ' });
      }

      if (String(password).length < 4) {
        return res.status(400).json({ error: 'รหัสผ่านต้องมีอย่างน้อย 4 ตัวอักษร' });
      }

      const hashedPassword = await bcrypt.hash(String(password), 10);
      const roomId = nanoid(6).toUpperCase().replace(/[-_]/g, 'X');
      const hostSecret = nanoid(24);

      const room = await Room.create({
        roomId,
        name: String(name).trim(),
        password: hashedPassword,
        hostNickname: String(hostNickname).trim(),
        hostSecret,
        hostSocketId: '',
        members: [],
        displays: [],
        queue: [],
        currentIndex: -1,
        isPlaying: false,
        autoPlay: false,
        isPublic: isPublic !== false,
      });

      return res.status(201).json({
        roomId: room.roomId,
        name: room.name,
        hostNickname: room.hostNickname,
        hostSecret,
      });
    } catch (err) {
      console.error('Create room error:', err);
      return res.status(500).json({ error: 'สร้างห้องไม่สำเร็จ กรุณาลองใหม่' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
