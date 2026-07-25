import { Server as NetServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { NextApiRequest, NextApiResponse } from 'next';
import connectDB from '@/lib/mongodb';
import Room from '@/models/Room';
import { nanoid } from 'nanoid';

export type NextApiResponseServerIO = NextApiResponse & {
  socket: {
    server: NetServer & {
      io?: SocketIOServer;
    };
  };
};

export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function SocketHandler(
  req: NextApiRequest,
  res: NextApiResponseServerIO
) {
  if (res.socket.server.io) {
    res.end();
    return;
  }

  const io = new SocketIOServer(res.socket.server, {
    path: '/api/socket',
    addTrailingSlash: false,
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
  });

  res.socket.server.io = io;

  io.on('connection', (socket) => {
    console.log('Client connected:', socket.id);

    // Join room
    socket.on('join-room', async ({ roomId, nickname, isHost, isCarView }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId });
        if (!room) {
          socket.emit('error', { message: 'Room not found' });
          return;
        }

        socket.join(roomId);

        // Update or add member
        const existingIdx = room.members.findIndex(
          (m: { nickname: string }) => m.nickname === nickname
        );
        if (existingIdx >= 0) {
          room.members[existingIdx].socketId = socket.id;
          room.members[existingIdx].isHost =
            isHost || room.hostNickname === nickname;
        } else {
          room.members.push({
            socketId: socket.id,
            nickname,
            isHost: isHost || room.hostNickname === nickname,
            joinedAt: new Date(),
          });
        }

        if (isHost || room.hostNickname === nickname) {
          room.hostSocketId = socket.id;
        }

        await room.save();

        socket.emit('room-joined', { room: room.toObject() });
        io.to(roomId).emit('room-update', { room: room.toObject() });
      } catch (err) {
        socket.emit('error', { message: 'Failed to join room' });
        console.error(err);
      }
    });

    // Add to queue
    socket.on('add-to-queue', async ({ roomId, item }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId });
        if (!room) return;

        const queueItem = {
          id: nanoid(),
          videoId: item.videoId,
          title: item.title,
          thumbnail: item.thumbnail || `https://img.youtube.com/vi/${item.videoId}/hqdefault.jpg`,
          duration: item.duration || '',
          channelTitle: item.channelTitle || '',
          addedBy: item.addedBy,
          addedAt: new Date(),
        };

        room.queue.push(queueItem);
        if (room.currentIndex === -1) {
          room.currentIndex = 0;
        }
        await room.save();

        io.to(roomId).emit('room-update', { room: room.toObject() });
        // Notify car view about new song added
        io.to(roomId).emit('song-added', {
          title: queueItem.title,
          thumbnail: queueItem.thumbnail,
          addedBy: queueItem.addedBy,
        });
      } catch (err) {
        console.error('add-to-queue error:', err);
      }
    });

    // Remove from queue (host only)
    socket.on('remove-from-queue', async ({ roomId, itemId, requester }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId });
        if (!room) return;

        const member = room.members.find((m: { nickname: string }) => m.nickname === requester);
        const isHost = room.hostNickname === requester;
        const isMod = member?.isMod || isHost;
        
        if (!isMod) {
          socket.emit('error', { message: 'Only host or mod can remove items' });
          return;
        }

        const removedIdx = room.queue.findIndex((q: { id: string }) => q.id === itemId);
        room.queue = room.queue.filter((q: { id: string }) => q.id !== itemId);

        if (removedIdx <= room.currentIndex && room.currentIndex > 0) {
          room.currentIndex = Math.max(0, room.currentIndex - 1);
        }
        if (room.queue.length === 0) room.currentIndex = -1;

        await room.save();
        io.to(roomId).emit('room-update', { room: room.toObject() });
      } catch (err) {
        console.error('remove-from-queue error:', err);
      }
    });

    // Skip track (host only)
    socket.on('skip-track', async ({ roomId, requester }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId });
        if (!room) return;

        const member = room.members.find((m: { nickname: string }) => m.nickname === requester);
        const isHost = room.hostNickname === requester;
        const isMod = member?.isMod || isHost;

        if (!isMod) {
          socket.emit('error', { message: 'Only host or mod can skip' });
          return;
        }

        if (room.currentIndex < room.queue.length - 1) {
          room.currentIndex += 1;
          room.isPlaying = true;
        } else {
          room.isPlaying = false;
        }

        await room.save();
        io.to(roomId).emit('room-update', { room: room.toObject() });
        io.to(roomId).emit('force-play', { index: room.currentIndex });
      } catch (err) {
        console.error('skip-track error:', err);
      }
    });

    // Play/Pause (host only)
    socket.on('play-pause', async ({ roomId, requester, isPlaying }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId });
        if (!room) return;

        const member = room.members.find((m: { nickname: string }) => m.nickname === requester);
        const isHost = room.hostNickname === requester;
        const isMod = member?.isMod || isHost;

        if (!isMod) return;

        room.isPlaying = isPlaying;
        await room.save();
        io.to(roomId).emit('room-update', { room: room.toObject() });
      } catch (err) {
        console.error('play-pause error:', err);
      }
    });

    // Track ended (from car view)
    socket.on('track-ended', async ({ roomId }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId });
        if (!room) return;

        if (room.currentIndex < room.queue.length - 1) {
          room.currentIndex += 1;
          room.isPlaying = true;
        } else {
          room.isPlaying = false;
        }

        await room.save();
        io.to(roomId).emit('room-update', { room: room.toObject() });
        io.to(roomId).emit('force-play', { index: room.currentIndex });
      } catch (err) {
        console.error('track-ended error:', err);
      }
    });

    // Transfer host
    socket.on('transfer-host', async ({ roomId, newHostNickname, requester }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId });
        if (!room) return;

        if (room.hostNickname !== requester) {
          socket.emit('error', { message: 'Only current host can transfer' });
          return;
        }

        room.hostNickname = newHostNickname;
        room.members = room.members.map((m: { nickname: string; isHost: boolean }) => ({
          ...m,
          isHost: m.nickname === newHostNickname,
        }));

        await room.save();
        io.to(roomId).emit('room-update', { room: room.toObject() });
        io.to(roomId).emit('host-transferred', { newHost: newHostNickname });
      } catch (err) {
        console.error('transfer-host error:', err);
      }
    });

    // Reorder queue (host only)
    socket.on('reorder-queue', async ({ roomId, newQueue, requester }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId });
        if (!room) return;

        const member = room.members.find((m: { nickname: string }) => m.nickname === requester);
        const isHost = room.hostNickname === requester;
        const isMod = member?.isMod || isHost;

        if (!isMod) return;

        const currentItem = room.queue[room.currentIndex];
        room.queue = newQueue;

        if (currentItem) {
          const newIdx = newQueue.findIndex((q: { id: string }) => q.id === currentItem.id);
          room.currentIndex = newIdx >= 0 ? newIdx : 0;
        }

        await room.save();
        io.to(roomId).emit('room-update', { room: room.toObject() });
      } catch (err) {
        console.error('reorder-queue error:', err);
      }
    });

    // Toggle Car Queue (host only)
    socket.on('toggle-car-queue', async ({ roomId, requester, show }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId });
        if (!room) return;

        const member = room.members.find((m: { nickname: string }) => m.nickname === requester);
        const isHost = room.hostNickname === requester;
        const isMod = member?.isMod || isHost;

        if (!isMod) return;

        // Broadcast to everyone in the room (including car view)
        io.to(roomId).emit('toggle-car-queue', { show });
      } catch (err) {
        console.error('toggle-car-queue error:', err);
      }
    });

    // Jump to track (host/mod only)
    socket.on('jump-to-track', async ({ roomId, requester, index }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId });
        if (!room) return;

        const member = room.members.find((m: { nickname: string }) => m.nickname === requester);
        const isHost = room.hostNickname === requester;
        const isMod = member?.isMod || isHost;

        if (!isMod) {
          socket.emit('error', { message: 'Only host or mod can jump to track' });
          return;
        }

        if (index >= 0 && index < room.queue.length) {
          room.currentIndex = index;
          room.isPlaying = true;
          await room.save();
          io.to(roomId).emit('room-update', { room: room.toObject() });
          io.to(roomId).emit('force-play', { index: room.currentIndex });
        }
      } catch (err) {
        console.error('jump-to-track error:', err);
      }
    });

    // Toggle Mod (host only)
    socket.on('toggle-mod', async ({ roomId, requester, targetNickname }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId });
        if (!room) return;

        if (room.hostNickname !== requester) {
          socket.emit('error', { message: 'Only host can toggle mods' });
          return;
        }

        room.members = room.members.map((m: { nickname: string; isMod: boolean }) => ({
          ...m,
          isMod: m.nickname === targetNickname ? !m.isMod : m.isMod,
        }));

        await room.save();
        io.to(roomId).emit('room-update', { room: room.toObject() });
      } catch (err) {
        console.error('toggle-mod error:', err);
      }
    });

    // Delete Room (host only)
    socket.on('delete-room', async ({ roomId, requester }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId });
        if (!room) return;

        if (room.hostNickname !== requester) {
          socket.emit('error', { message: 'Only host can delete room' });
          return;
        }

        await Room.deleteOne({ roomId });
        io.to(roomId).emit('room-deleted');
      } catch (err) {
        console.error('delete-room error:', err);
      }
    });

    // Disconnect
    socket.on('disconnect', async () => {
      console.log('Client disconnected:', socket.id);
      try {
        await connectDB();
        const rooms = await Room.find({ 'members.socketId': socket.id });
        for (const room of rooms) {
          room.members = room.members.filter(
            (m: { socketId: string }) => m.socketId !== socket.id
          );
          await room.save();
          io.to(room.roomId).emit('room-update', { room: room.toObject() });
        }
      } catch (err) {
        console.error('disconnect error:', err);
      }
    });
  });

  res.end();
}
