import { createHash, createHmac } from 'crypto';
import type { Socket } from 'socket.io';
import connectDB from './mongodb';
import Room from '@/models/Room';

// keyed with the stored password hash, which never leaves the server
export const roomAccess = (roomId: string, hash: string) => createHmac('sha256', hash).update(roomId).digest('hex');

// ตัวตนของผู้ขอเพลง: เก็บแค่ค่าแฮชไว้กับเพลง คนอื่นเห็นค่านี้ได้แต่สวมรอยไม่ได้
export const ownerIdFor = (clientKey: string) => createHash('sha256').update(clientKey).digest('hex').slice(0, 32);

export function guardSocket(socket: Socket) {
  socket.use(async ([event, data], next) => {
    if (!data?.roomId) return next();
    const id = String(data.roomId).trim().toUpperCase();
    const joining = event === 'join-room';
    const adding = event === 'add-to-queue' || event === 'add-playlist-to-queue';
    if (joining && !data.isCarView && typeof data.clientKey === 'string' && data.clientKey.length >= 16) socket.data.ownerId = ownerIdFor(data.clientKey);
    // events buffered during a reconnect arrive just before join-room, so wait briefly
    for (let i = 0; !joining && !socket.rooms.has(id) && i < 30; i++) await new Promise((r) => setTimeout(r, 100));
    if (!joining && !socket.rooms.has(id)) return; // never joined: drop
    if (!joining && !adding) return next();
    try {
      await connectDB();
      const room = await Room.findOne({ roomId: id }, 'password hostSecret hostSocketId locked');
      if (!room) return next();
      if (joining) {
        const host = Boolean(data.hostSecret) && data.hostSecret === room.hostSecret;
        if (room.password && !host && data.access !== roomAccess(id, room.password)) {
          socket.emit('error', { code: 'locked', message: 'กรุณาใส่รหัสห้อง' });
          return;
        }
        socket.data.host = host;
        // already authorised: hand over the invite key used inside QR codes
        if (room.password) socket.emit('join-key', { roomId: id, key: roomAccess(id, room.password) });
      } else if (room.locked && !socket.data.host && socket.id !== room.hostSocketId) {
        socket.emit('toast-notify', { message: 'เจ้าของห้องปิดรับเพลงอยู่', type: 'error' });
        return;
      }
      next();
    } catch (err) {
      console.error('room guard error:', err);
    }
  });
}
