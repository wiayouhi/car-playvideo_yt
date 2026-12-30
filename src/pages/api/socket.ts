import { guardSocket } from '@/lib/roomGuard';
import { Server as NetServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { NextApiRequest, NextApiResponse } from 'next';
import connectDB from '@/lib/mongodb';
import LyricOffset from '@/models/LyricOffset';
import LyricSide from '@/models/LyricSide';
import { MOD_PERMS, type ModPerm, type ModPerms } from '@/lib/modPerms';
import Room, { type IQueueItem, type ISongRequest } from '@/models/Room';
import { findAutoplayCandidate } from '@/lib/ytsearch';
import { jumpToQueueTrack, moveQueuedTrackNext, nextRequestPosition, queueSnapshotFilter, reorderQueuedTrack } from '@/lib/queueOrder';
import {
  clampVotePercent,
  defaultBreakContent,
  getVoteThreshold,
  isValidImageDataUrl,
  normalizeVoteMode,
  sanitizeBreakMode,
  sanitizeBreakStyle,
  shouldAutoSkipByVote,
  VOTE_TIMEOUT_MS,
  type BreakContent,
  type BreakPost,
} from '@/lib/roomVote';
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

const trackEndedCooldown = new Map<string, number>();

async function insertNextRequest(roomId: string, item: IQueueItem, options: { queueItemId?: string; pendingId?: string } = {}) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const room = await Room.findOne({ roomId });
    if (!room) return null;
    const filter = {
      ...queueSnapshotFilter(room),
      ...(options.pendingId ? { 'pendingRequests.id': options.pendingId } : {}),
    };
    const removePending = options.pendingId ? { $pull: { pendingRequests: { id: options.pendingId } } } : {};
    if (options.queueItemId) {
      const queue = moveQueuedTrackNext(room.toObject().queue as IQueueItem[], room.currentIndex, options.queueItemId);
      if (!queue) return null;
      const updated = await Room.findOneAndUpdate(
        filter, { $set: { queue }, ...removePending }, { returnDocument: 'after' }
      );
      if (updated) return updated;
      continue;
    }
    const position = nextRequestPosition(room.queue, room.currentIndex);
    const updated = await Room.findOneAndUpdate(
      filter,
      { $push: { queue: { $each: [item], $position: position } }, ...removePending },
      { returnDocument: 'after' }
    );
    if (updated) return updated;
  }
  return null;
}

async function startQueuedTrackIfIdle(room: InstanceType<typeof Room>, trackId: string) {
  if (room.currentIndex !== -1) return { room, started: false };
  const index = room.queue.findIndex((track: IQueueItem) => track.id === trackId);
  if (index < 0) return { room, started: false };
  const started = await Room.findOneAndUpdate(
    { roomId: room.roomId, currentIndex: -1, [`queue.${index}.id`]: trackId },
    { $set: { currentIndex: index, isPlaying: true, skipVotes: [] } },
    { returnDocument: 'after' }
  );
  const latest = started || await Room.findOne({ roomId: room.roomId }) || room;
  return { room: latest, started: Boolean(started) };
}

function requestTrack(request: ISongRequest): IQueueItem {
  return {
    id: request.id,
    videoId: request.videoId,
    title: request.title,
    thumbnail: request.thumbnail,
    duration: request.duration,
    channelTitle: request.channelTitle,
    addedBy: request.addedBy,
    ownerId: request.ownerId,
    addedAt: request.addedAt,
    requestedNext: request.position !== 'end',
  };
}

function requestRules(room: InstanceType<typeof Room>) {
  return {
    voteEnabled: room.requestVoteEnabled !== false,
    voteMode: normalizeVoteMode(room.requestVoteMode),
    votePercent: clampVotePercent(room.requestVotePercent, 50),
  };
}

function activeRequestVotes(room: InstanceType<typeof Room>, request: ISongRequest): number {
  const members = new Set(room.members.map((member: { socketId: string }) => member.socketId));
  return new Set((request.votes || []).filter((id) => members.has(id))).size;
}

async function registerSongRequest(roomId: string, request: ISongRequest, voterId: string) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const room = await Room.findOne({ roomId });
    if (!room) return null;
    const existing = room.pendingRequests.find((r: ISongRequest) =>
      r.position === 'next' && (r.action || 'next') === (request.action || 'next') &&
      (request.queueItemId ? r.queueItemId === request.queueItemId : !r.queueItemId && r.videoId === request.videoId)
    ) as ISongRequest | undefined;
    if (existing) {
      if (room.requestVoteEnabled === false) return { room, requestId: existing.id };
      const updated = await Room.findOneAndUpdate(
        { roomId, 'pendingRequests.id': existing.id },
        { $addToSet: { 'pendingRequests.$.votes': voterId } },
        { returnDocument: 'after' }
      );
      if (updated) return { room: updated, requestId: existing.id };
      continue;
    }
    const ids = room.pendingRequests.map((r: ISongRequest) => r.id);
    const updated = await Room.findOneAndUpdate(
      {
        roomId,
        $expr: { $eq: [
          { $map: { input: { $ifNull: ['$pendingRequests', []] }, as: 'r', in: '$$r.id' } },
          { $literal: ids },
        ] },
      },
      { $push: { pendingRequests: { ...request, votes: room.requestVoteEnabled === false ? [] : [voterId] } } },
      { returnDocument: 'after' }
    );
    if (updated) return { room: updated, requestId: request.id };
  }
  return null;
}

async function releaseOrdinaryRequests(room: InstanceType<typeof Room>) {
  const requests = room.pendingRequests.filter((r: ISongRequest) => r.position === 'end' && !r.queueItemId) as ISongRequest[];
  if (!requests.length) return room;
  const ids = requests.map((r) => r.id);
  const updated = await Room.findOneAndUpdate(
    { roomId: room.roomId, 'pendingRequests.id': { $all: ids } },
    { $push: { queue: { $each: requests.map(requestTrack) } }, $pull: { pendingRequests: { id: { $in: ids } } } },
    { returnDocument: 'after' }
  );
  if (!updated) return await Room.findOne({ roomId: room.roomId }) || room;
  return (await startQueuedTrackIfIdle(updated, ids[0])).room;
}

function expiredTrackRequests(requests: ISongRequest[], queue: IQueueItem[], currentIndex: number): string[] {
  const upcoming = new Set(currentIndex < 0 ? [] : queue.slice(currentIndex + 1).map((track) => track.id));
  return requests.filter((request) => request.queueItemId && !upcoming.has(request.queueItemId)).map((request) => request.id);
}

async function jumpToExistingTrack(roomId: string, targetId: string, pendingId?: string) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const room = await Room.findOne({ roomId });
    if (!room) return null;
    if (pendingId && (room.currentIndex < 0 || room.queue.findIndex((t: IQueueItem) => t.id === targetId) <= room.currentIndex)) return null;
    const reordered = jumpToQueueTrack(room.toObject().queue as IQueueItem[], room.currentIndex, targetId);
    if (!reordered) return null;
    const expired = expiredTrackRequests(room.pendingRequests, reordered.queue, reordered.currentIndex);
    const removeIds = [...new Set([...expired, ...(pendingId ? [pendingId] : [])])];
    const updated = await Room.findOneAndUpdate(
      { ...queueSnapshotFilter(room), ...(pendingId ? { 'pendingRequests.id': pendingId } : {}) },
      {
        $set: { queue: reordered.queue, currentIndex: reordered.currentIndex, isPlaying: true, skipVotes: [] },
        ...(removeIds.length ? { $pull: { pendingRequests: { id: { $in: removeIds } } } } : {}),
      },
      { returnDocument: 'after' }
    );
    if (updated) return updated;
  }
  return null;
}

function getNextDisplayNumber(displays: { displayNumber: number }[]): number {
  const used = new Set(displays.map((d) => d.displayNumber));
  let num = 1;
  while (used.has(num)) num++;
  return num;
}

function getSkipThreshold(memberCount: number, votePercent = 50): number {
  return getVoteThreshold(memberCount, votePercent);
}

/**
 * STRICT Host verification — prevents nickname spoofing!
 * A caller is Host ONLY if their `hostSecret` matches `room.hostSecret`
 * OR their live `socket.id` matches the verified `room.hostSocketId`.
 */
function verifyHost(
  room: { hostSecret: string; hostSocketId: string },
  socketId: string,
  hostSecret?: string
): boolean {
  if (room.hostSecret && hostSecret && hostSecret === room.hostSecret) {
    return true;
  }
  if (room.hostSocketId && room.hostSocketId === socketId) {
    return true;
  }
  return false;
}

/**
 * Verify Host OR verified Mod (by socketId, never by spoofable nickname alone).
 */
function verifyHostOrMod(
  room: {
    hostSecret: string;
    hostSocketId: string;
    members: { socketId: string; isMod?: boolean; isHost?: boolean; perms?: ModPerms }[];
  },
  socketId: string,
  hostSecret?: string,
  perm?: ModPerm
): boolean {
  if (verifyHost(room, socketId, hostSecret)) return true;
  const member = room.members.find((m) => m.socketId === socketId);
  if (!member?.isMod) return false;
  // สิทธิ์รายคนมาก่อน ไม่ได้ตั้งไว้ใช้ค่าของห้อง
  return !perm || (member.perms?.[perm] ?? (room as { modPerms?: ModPerms }).modPerms?.[perm]) !== false;
}

/** Strip sensitive fields before broadcasting room state to clients */
// เนื้อหาหน้าพักเก็บในหน่วยความจำของเซิร์ฟเวอร์ (จำกัดโพสต์และจำกัดความถี่การส่ง)
const breakContent = new Map<string, BreakContent>();
const breakPostCooldown = new Map<string, number>();

// แผนที่รถ: เก็บในหน่วยความจำ ค่าเริ่มต้นปิด
type Point = { lat: number; lng: number; name?: string };
type Trip = { enabled: boolean; gpsSource: 'screen' | 'admin'; dest: Point | null; stops: Point[]; pos: Point | null; origin: Point | null; view: 'always' | 'near' | 'mini'; bar: boolean; eco: boolean; width?: number; widthAt?: number; follow?: boolean; barAuto?: boolean; showSpeed?: boolean; showProgress?: boolean; hideCode?: boolean; anim?: boolean; chip?: boolean; showInvite?: boolean; showReq?: boolean; showNext?: boolean; autoZoom?: boolean; autoTop?: boolean; speed?: number | null; speedAt?: number; odo?: number; road?: { next: number; total: number; min: number; at: number } | null };
const trips = new Map<string, Trip>();
const anchors = new Map<string, Point>(); // จุดล่าสุดที่ใช้สะสมระยะทาง
const fixes = new Map<string, { pos: Point; at: number }>(); // ใช้คำนวณความเร็วเมื่ออุปกรณ์ไม่ส่งมา
const carQueueModes = new Map<string, 'auto' | 'pin' | 'off'>();
const meters = (a: Point, b: Point) => {
  const r = Math.PI / 180;
  return Math.hypot((b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r), (b.lat - a.lat) * r) * 6371000;
};
const tripOf = (id: string): Trip => trips.get(id) || { enabled: false, gpsSource: 'screen', dest: null, stops: [], pos: null, origin: null, view: 'always', bar: false, eco: false, width: 0, widthAt: 0, follow: true, barAuto: true, showSpeed: true, showProgress: true, anim: true, chip: true, showInvite: true, showReq: true, showNext: true, autoZoom: true, autoTop: true };
const point = (p?: Point | null): Point | null => (p && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 ? { lat: Number(p.lat), lng: Number(p.lng), name: String(p.name || '').slice(0, 100) } : null);

function readBreakContent(roomId: string, allowMemberPosts = true): BreakContent {
  const existing = breakContent.get(roomId);
  if (existing) {
    return { ...existing, allowMemberPosts };
  }
  return defaultBreakContent(allowMemberPosts);
}

function sanitizeRoom(roomDoc: { toObject: () => Record<string, unknown> }) {
  const obj = roomDoc.toObject();
  delete obj.password;
  delete obj.hostSecret;
  delete obj.hostSocketId;
  delete obj.modKeys;
  delete obj.modOverrides;
  return obj;
}

async function createAutoplaySong(
  queue: IQueueItem[],
  index: number
) {
  try {
    const candidate = await findAutoplayCandidate(queue.slice(0, index + 1), queue.map((q) => q.videoId));
    if (!candidate) return null;
    return {
      id: nanoid(),
      videoId: candidate.videoId,
      title: candidate.title,
      thumbnail: candidate.thumbnail,
      channelTitle: candidate.channelTitle,
      duration: candidate.duration || '',
      addedBy: 'Auto-Play',
      addedAt: new Date(),
    };
  } catch (err) {
    console.error('Autoplay error:', err);
    return null;
  }
}

const joinChains = new Map<string, Promise<void>>();
function inJoinOrder(roomId: string, task: () => Promise<void>) {
  const key = roomId.trim().toUpperCase();
  const next: Promise<void> = (joinChains.get(key) || Promise.resolve()).then(task).catch((err) => console.error('join order error:', err))
    .finally(() => { if (joinChains.get(key) === next) joinChains.delete(key); });
  joinChains.set(key, next);
  return next;
}

export default async function SocketHandler(
  req: NextApiRequest,
  res: NextApiResponseServerIO
) {
  if (res.socket.server.io) {
    res.status(200).json({ ok: true, attached: true });
    return;
  }

  const io = new SocketIOServer(res.socket.server, {
    path: '/api/socket',
    maxHttpBufferSize: 6e6, // รองรับรูปพื้นหลังหลายรูปในครั้งเดียว
    addTrailingSlash: false,
    pingInterval: 15000,
    pingTimeout: 30000,
    cors: { origin: '*', methods: ['GET', 'POST'] },
  });

  res.socket.server.io = io;

  // โหวตข้ามที่ครบ 2 นาทีแล้วยังไม่ผ่าน ให้ปัดตก (อ่านจากฐานข้อมูล จึงยังทำงานหลังเซิร์ฟเวอร์รีสตาร์ต)
  let voteBusy = false;
  setInterval(async () => {
    if (voteBusy) return; // รอบก่อนยังไม่เสร็จ ไม่เริ่มซ้อน
    voteBusy = true;
    try {
      await connectDB();
      const stale = { 'skipVotes.0': { $exists: true }, skipVoteAt: { $lt: new Date(Date.now() - VOTE_TIMEOUT_MS) } };
      for (const { roomId } of await Room.find(stale).select('roomId')) {
        const room = await Room.findOneAndUpdate({ roomId, ...stale }, { $set: { skipVotes: [] } }, { returnDocument: 'after' });
        if (!room) continue;
        io.to(roomId).emit('room-update', { room: sanitizeRoom(room) });
        io.to(roomId).emit('toast-notify', { type: 'vote', title: 'โหวตข้ามไม่ผ่าน', subtitle: 'ครบ 2 นาทีแล้ว เล่นเพลงนี้ต่อ' });
      }
    } catch (err) {
      console.error('vote-expiry error:', err);
    } finally {
      voteBusy = false;
    }
  }, 2000);

  // คำขอแซงคิวที่ครบ 2 นาทีแล้วยังไม่ผ่าน ให้ปัดตก
  let requestBusy = false;
  setInterval(async () => {
    if (requestBusy) return; // รอบก่อนยังไม่เสร็จ ไม่เริ่มซ้อน
    requestBusy = true;
    try {
      await connectDB();
      const old = { position: 'next', addedAt: { $lt: new Date(Date.now() - VOTE_TIMEOUT_MS) } };
      for (const { roomId } of await Room.find({ pendingRequests: { $elemMatch: old } }).select('roomId')) {
        const room = await Room.findOneAndUpdate({ roomId }, { $pull: { pendingRequests: old } }, { returnDocument: 'after' });
        if (!room) continue;
        io.to(roomId).emit('room-update', { room: sanitizeRoom(room) });
        io.to(roomId).emit('toast-notify', { type: 'vote', title: 'คำขอแซงคิวไม่ผ่าน', subtitle: 'ครบ 2 นาทีแล้ว' });
      }
    } catch (err) {
      console.error('request-expiry error:', err);
    } finally {
      requestBusy = false;
    }
  }, 2000);

  const advanceToNextTrack = async (
    room: InstanceType<typeof Room>,
    reason: 'skip' | 'vote-skip' | 'ended'
  ) => {
    const activeId = room.queue[room.currentIndex]?.id;
    if (!activeId) return;
    let latest = room;
    for (let attempt = 0; attempt < 5; attempt++) {
      if (attempt > 0) {
        const refreshed = await Room.findOne({ roomId: room.roomId });
        if (!refreshed) return;
        latest = refreshed;
      }
      if (latest.queue[latest.currentIndex]?.id !== activeId) return;

      let nextSongAdded: Awaited<ReturnType<typeof createAutoplaySong>> = null;
      let currentIndex = latest.currentIndex + 1;
      let isPlaying = true;
      if (currentIndex >= latest.queue.length) {
        if (latest.autoPlay) {
          nextSongAdded = await createAutoplaySong(latest.queue, latest.currentIndex);
          if (!nextSongAdded) {
            currentIndex = latest.currentIndex;
            isPlaying = false;
          }
        } else {
          currentIndex = -1;
          isPlaying = false;
        }
      }

      const expired = expiredTrackRequests(latest.pendingRequests, latest.queue, currentIndex);
      const updated = await Room.findOneAndUpdate(
        queueSnapshotFilter(latest),
        {
          $set: { currentIndex, isPlaying, skipVotes: [] },
          ...(nextSongAdded ? { $push: { queue: nextSongAdded } } : {}),
          ...(expired.length ? { $pull: { pendingRequests: { id: { $in: expired } } } } : {}),
        },
        { returnDocument: 'after' }
      );
      if (!updated) continue;

      const targetTrack = updated.currentIndex >= 0 ? updated.queue[updated.currentIndex] : null;
      if (targetTrack && updated.isPlaying) {
        io.to(updated.roomId).emit('track-changing', {
          title: targetTrack.title,
          thumbnail: targetTrack.thumbnail,
          addedBy: targetTrack.addedBy,
          reason,
        });
      }
      io.to(updated.roomId).emit('room-update', { room: sanitizeRoom(updated) });
      if (nextSongAdded) {
        io.to(updated.roomId).emit('song-added', {
          title: nextSongAdded.title,
          thumbnail: nextSongAdded.thumbnail,
          channelTitle: nextSongAdded.channelTitle,
          addedBy: nextSongAdded.addedBy,
        });
      }
      io.to(updated.roomId).emit('force-play', {
        index: updated.currentIndex,
        videoId: targetTrack?.videoId || '',
      });
      return;
    }
  };

  const announceJump = (room: InstanceType<typeof Room>) => {
    const target = room.queue[room.currentIndex];
    if (!target) return;
    io.to(room.roomId).emit('track-changing', {
      title: target.title, thumbnail: target.thumbnail, addedBy: target.addedBy, reason: 'jump',
    });
    io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
    io.to(room.roomId).emit('force-play', { index: room.currentIndex, videoId: target.videoId });
  };

  const applySongRequest = async (roomId: string, requestId: string, byVote = false) => {
    const room = await Room.findOne({ roomId });
    const request = room?.pendingRequests.find((r: ISongRequest) => r.id === requestId) as ISongRequest | undefined;
    if (!room || !request) return false;
    if (byVote && !shouldAutoSkipByVote({
      ...requestRules(room),
      votes: activeRequestVotes(room, request),
      memberCount: room.members.length,
    })) return false;
    if (request.queueItemId && (
      room.currentIndex < 0 || room.queue.findIndex((t: IQueueItem) => t.id === request.queueItemId) <= room.currentIndex
    )) {
      const expired = await Room.findOneAndUpdate(
        { roomId, 'pendingRequests.id': requestId },
        { $pull: { pendingRequests: { id: requestId } } }, { returnDocument: 'after' }
      );
      if (expired) io.to(roomId).emit('room-update', { room: sanitizeRoom(expired) });
      return false;
    }
    if (request.action === 'jump' && request.queueItemId) {
      const jumped = await jumpToExistingTrack(roomId, request.queueItemId, requestId);
      if (!jumped) return false;
      announceJump(jumped);
    } else {
      const track = requestTrack(request);
      const updated = request.position === 'end' && !request.queueItemId
        ? await Room.findOneAndUpdate(
            { roomId, 'pendingRequests.id': requestId },
            { $push: { queue: track }, $pull: { pendingRequests: { id: requestId } } },
            { returnDocument: 'after' }
          )
        : await insertNextRequest(roomId, track, { queueItemId: request.queueItemId, pendingId: requestId });
      if (!updated) return false;
      const activation = await startQueuedTrackIfIdle(updated, request.id);
      io.to(roomId).emit('room-update', { room: sanitizeRoom(activation.room) });
      if (!request.queueItemId) {
        io.to(roomId).emit('song-added', {
          title: request.title, thumbnail: request.thumbnail, channelTitle: request.channelTitle, addedBy: request.addedBy,
        });
      }
      if (activation.started) {
        io.to(roomId).emit('force-play', { index: activation.room.currentIndex, videoId: request.videoId });
      }
    }
    io.to(request.requesterSocketId).emit('toast-notify', {
      title: byVote ? 'คำขอผ่านการโหวตแล้ว' : 'คำขอได้รับอนุมัติแล้ว', subtitle: request.title,
    });
    return true;
  };

  const publishRequest = async (result: Awaited<ReturnType<typeof registerSongRequest>>) => {
    if (!result) return false;
    const { room, requestId } = result;
    const request = room.pendingRequests.find((r: ISongRequest) => r.id === requestId) as ISongRequest | undefined;
    io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
    if (request && shouldAutoSkipByVote({
      ...requestRules(room),
      votes: activeRequestVotes(room, request),
      memberCount: room.members.length,
    })) {
      await applySongRequest(room.roomId, requestId, true);
    }
    return true;
  };

  io.on('connection', (socket) => {
    const connectionId = socket.id;
    guardSocket(socket);
    // ให้จอวัด ping: ตอบกลับทันที
    socket.on('latency', (reply: unknown) => { if (typeof reply === 'function') reply(Date.now()); });
    // Join Room with strict Host impersonation protection
    socket.on('join-room', ({ roomId, nickname, isCarView, hostSecret }) => void inJoinOrder(String(roomId), async () => {
      try {
        if (!roomId) return;
        await connectDB();
        const normalizedId = String(roomId).trim().toUpperCase();
        let room = await Room.findOne({ roomId: normalizedId });
        if (!room) {
          socket.emit('error', { message: 'ไม่พบห้องนี้ หรือห้องถูกปิดไปแล้ว' });
          return;
        }
        room = await releaseOrdinaryRequests(room);

        socket.join(room.roomId);

        let assignedDisplay: { socketId: string; displayNumber: number; label: string } | null = null;
        if (isCarView) {
          if (!Array.isArray(room.displays)) room.displays = [];
          const existingDispIdx = room.displays.findIndex(
            (d: { socketId: string }) => d.socketId === socket.id
          );
          if (existingDispIdx === -1) {
            const displayNumber = getNextDisplayNumber(room.displays);
            assignedDisplay = {
              socketId: socket.id,
              displayNumber,
              label: `จอภาพ ${displayNumber}`,
            };
            room.displays.push({ ...assignedDisplay, connectedAt: new Date() });
          } else {
            assignedDisplay = room.displays[existingDispIdx];
          }
          socket.emit('display-assigned', assignedDisplay);
        }

        let isVerifiedHost = false;
        let finalNickname = (nickname || '').trim() || (assignedDisplay ? assignedDisplay.label : 'ผู้ชม');

        if (!isCarView) {
          isVerifiedHost = Boolean(room.hostSecret && hostSecret && hostSecret === room.hostSecret);

          // Anti-impersonation: if a NON-host tries to use the exact hostNickname, tag them clearly!
          if (!isVerifiedHost && finalNickname.toLowerCase() === String(room.hostNickname || '').trim().toLowerCase()) {
            const suffix = Math.floor(10 + Math.random() * 89);
            finalNickname = `${finalNickname}#${suffix}`;
            socket.emit('nickname-adjusted', {
              nickname: finalNickname,
              reason: 'ชื่อนี้ซ้ำกับแอดมิน ระบบจึงเพิ่มเลขต่อท้ายให้โดยอัตโนมัติ',
            });
          }

          if (!Array.isArray(room.members)) room.members = [];
          const ownerId: string = socket.data.ownerId || '';
          const isMine = (m: { socketId: string; ownerId?: string; isHost?: boolean }) =>
            m.socketId === socket.id || Boolean(ownerId && m.ownerId === ownerId) || Boolean(isVerifiedHost && m.isHost);
          // ตัดรายการที่หลุดไปแล้ว และรายการซ้ำของเครื่องเดียวกัน
          const previous = room.members.find(isMine);
          room.members = room.members.filter((m: { socketId: string; ownerId?: string; isHost?: boolean }) =>
            m === previous || (!isMine(m) && io.sockets.sockets.has(m.socketId)));
          const isMod = Boolean(previous?.isMod) || Boolean(ownerId && room.modKeys?.includes(ownerId));
          const existingIdx = previous ? room.members.indexOf(previous) : -1;

          if (existingIdx >= 0) {
            room.members[existingIdx].socketId = socket.id;
            room.members[existingIdx].nickname = finalNickname;
            room.members[existingIdx].isHost = isVerifiedHost;
            room.members[existingIdx].isMod = isMod;
            room.members[existingIdx].ownerId = ownerId;
            if (ownerId) room.members[existingIdx].perms = room.modOverrides?.[ownerId];
          } else {
            room.members.push({
              socketId: socket.id,
              nickname: finalNickname,
              isHost: isVerifiedHost,
              isMod,
              ownerId,
              perms: ownerId ? room.modOverrides?.[ownerId] : undefined,
              joinedAt: new Date(),
            });
          }

          if (isVerifiedHost) {
            room.hostSocketId = socket.id;
          }
        }

        if (!Array.isArray(room.skipVotes)) room.skipVotes = [];
        await room.save();

        const safeRoom = sanitizeRoom(room);
        socket.emit('room-joined', {
          room: safeRoom,
          assignedDisplay,
          effectiveNickname: finalNickname,
          isVerifiedHost,
          ownerId: socket.data.ownerId,
        });
        io.to(room.roomId).emit('room-update', { room: safeRoom });

        if (isCarView && assignedDisplay) {
          io.to(room.roomId).emit('toast-notify', {
            type: 'display',
            title: `${assignedDisplay.label} เชื่อมต่อแล้ว`,
            subtitle: 'พร้อมแสดงผลวิดีโอ',
          });
        }
      } catch (err) {
        socket.emit('error', { message: 'ไม่สามารถเข้าร่วมห้องได้ กรุณาลองใหม่' });
        console.error('join-room error:', err);
      }
    }));

    socket.on('request-sync', async ({ roomId }) => {
      try {
        if (!roomId) return;
        await connectDB();
        let room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (room) {
          const hasOrdinaryRequests = room.pendingRequests.some((r: ISongRequest) => r.position === 'end' && !r.queueItemId);
          room = await releaseOrdinaryRequests(room);
          socket.join(room.roomId);
          if (hasOrdinaryRequests) io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
          else socket.emit('room-update', { room: sanitizeRoom(room) });
        }
      } catch (err) {
        console.error('request-sync error:', err);
      }
    });

    // Add single song to queue
    socket.on('add-to-queue', async ({ roomId, item, position, hostSecret }) => {
      try {
        if (!roomId || !item?.videoId) return;
        await connectDB();

        const queueItem = {
          id: nanoid(),
          videoId: item.videoId,
          title: item.title || `วิดีโอ ${item.videoId}`,
          thumbnail: item.thumbnail || `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`,
          duration: item.duration || '',
          channelTitle: item.channelTitle || '',
          addedBy: item.addedBy || 'ไม่ระบุชื่อ',
          ownerId: socket.data.ownerId || '',
          addedAt: new Date(),
          requestedNext: position === 'next',
        };

        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room) return;

        // Check if Admin locked the queue for non-host/non-mod users
        if (room.lockQueue && !verifyHostOrMod(room, socket.id, hostSecret || item?.hostSecret, 'queue')) {
          socket.emit('error', { message: 'แอดมินล็อกคิวเพลงชั่วคราว ไม่สามารถเพิ่มเพลงได้' });
          return;
        }

        if (position === 'next' && !verifyHostOrMod(room, socket.id, hostSecret || item?.hostSecret, 'queue')) {
          if (room.standbyMode) {
            socket.emit('error', { message: 'ตอนพักหน้าจอ สามารถเพิ่มเพลงต่อท้ายคิวได้อย่างเดียว' });
            return;
          }
          const member = room.members.find((m: { socketId: string }) => m.socketId === socket.id);
          const request: ISongRequest = {
            ...queueItem, addedBy: member?.nickname || queueItem.addedBy, requesterSocketId: socket.id,
            position: 'next', action: 'next',
          };
          const result = await registerSongRequest(room.roomId, request, socket.id);
          if (!await publishRequest(result)) {
            socket.emit('error', { message: 'ส่งคำขอไม่สำเร็จ กรุณาลองอีกครั้ง' });
            return;
          }
          const pending = result?.room.pendingRequests.find((r: ISongRequest) => r.id === result.requestId);
          if (result && pending && !shouldAutoSkipByVote({
            ...requestRules(result.room),
            votes: activeRequestVotes(result.room, pending),
            memberCount: result.room.members.length,
          })) {
            const needAdmin = requestRules(result.room).voteMode === 'admin' || !requestRules(result.room).voteEnabled;
            socket.emit('toast-notify', {
              title: 'ส่งคำขอแซงคิวแล้ว',
              subtitle: needAdmin ? 'รอแอดมินอนุมัติ' : 'รอผลโหวตหรือแอดมินอนุมัติ',
            });
          }
          return;
        }

        let updatedRoom = position === 'next'
          ? await insertNextRequest(room.roomId, queueItem)
          : await Room.findOneAndUpdate(
              { roomId: room.roomId },
              { $push: { queue: queueItem } },
              { returnDocument: 'after' }
            );
        if (!updatedRoom) {
          socket.emit('error', { message: 'คิวกำลังเปลี่ยนแปลง กรุณาลองเพิ่มเพลงอีกครั้ง' });
          return;
        }

        const activation = await startQueuedTrackIfIdle(updatedRoom, queueItem.id);
        updatedRoom = activation.room;

        io.to(updatedRoom.roomId).emit('room-update', { room: sanitizeRoom(updatedRoom) });
        io.to(updatedRoom.roomId).emit('song-added', {
          title: queueItem.title,
          thumbnail: queueItem.thumbnail,
          channelTitle: queueItem.channelTitle,
          addedBy: queueItem.addedBy,
          position: updatedRoom.queue.length,
        });
        socket.emit('toast-notify', { title: position === 'next' ? 'จัดเพลงถัดไปแล้ว' : 'เพิ่มเพลงท้ายคิวแล้ว', subtitle: queueItem.title });

        if (activation.started) {
          io.to(updatedRoom.roomId).emit('force-play', { index: updatedRoom.currentIndex, videoId: queueItem.videoId });
        }
      } catch (err) {
        console.error('add-to-queue error:', err);
      }
    });

    const requestExistingTrack = async (action: 'next' | 'jump', { roomId, itemId, hostSecret }: { roomId: string; itemId: string; hostSecret?: string }) => {
      try {
        if (!roomId || typeof itemId !== 'string') return;
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room) return;
        const canApprove = verifyHostOrMod(room, socket.id, hostSecret, 'queue');
        if (room.standbyMode && !canApprove) {
          socket.emit('error', { message: 'ตอนพักหน้าจอ สามารถเพิ่มเพลงรอไว้ได้อย่างเดียว' });
          return;
        }
        if ((room.lockQueue || room.locked) && !canApprove) {
          socket.emit('error', { message: 'แอดมินล็อกคิวเพลงชั่วคราว' });
          return;
        }
        const index = room.queue.findIndex((track: IQueueItem) => track.id === itemId);
        if (room.currentIndex < 0 || index <= room.currentIndex) {
          socket.emit('error', { message: 'เพลงนี้ไม่ได้อยู่ในคิวถัดไปแล้ว' });
          return;
        }
        const track = room.queue[index];
        if (!canApprove && (!socket.data.ownerId || track.ownerId !== socket.data.ownerId)) {
          socket.emit('error', { message: 'จัดการได้เฉพาะเพลงที่คุณขอเอง' });
          return;
        }
        if (canApprove) {
          if (action === 'jump') {
            const updated = await jumpToExistingTrack(room.roomId, itemId);
            if (updated) announceJump(updated);
            else socket.emit('error', { message: 'คิวเปลี่ยนไปแล้ว กรุณาลองอีกครั้ง' });
          } else {
            const updated = await insertNextRequest(room.roomId, track, { queueItemId: itemId });
            if (updated) io.to(room.roomId).emit('room-update', { room: sanitizeRoom(updated) });
            else socket.emit('error', { message: 'คิวเปลี่ยนไปแล้ว กรุณาลองอีกครั้ง' });
          }
          return;
        }
        const member = room.members.find((m: { socketId: string }) => m.socketId === socket.id);
        const request: ISongRequest = {
          id: nanoid(), videoId: track.videoId, title: track.title, thumbnail: track.thumbnail,
          duration: track.duration, channelTitle: track.channelTitle, ownerId: track.ownerId,
          addedBy: member?.nickname || 'ผู้ฟัง', addedAt: new Date(), requestedNext: true,
          queueItemId: itemId, requesterSocketId: socket.id, position: 'next', action,
        };
        const result = await registerSongRequest(room.roomId, request, socket.id);
        if (!await publishRequest(result)) {
          socket.emit('error', { message: 'ส่งคำขอไม่สำเร็จ กรุณาลองอีกครั้ง' });
          return;
        }
        const pending = result?.room.pendingRequests.find((r: ISongRequest) => r.id === result.requestId);
        if (result && pending && !shouldAutoSkipByVote({
          ...requestRules(result.room),
          votes: activeRequestVotes(result.room, pending),
          memberCount: result.room.members.length,
        })) {
          const needAdmin = requestRules(result.room).voteMode === 'admin' || !requestRules(result.room).voteEnabled;
          socket.emit('toast-notify', {
            title: action === 'jump' ? 'ส่งคำขอข้ามไปเพลงนี้แล้ว' : 'ส่งคำขอแซงคิวแล้ว',
            subtitle: needAdmin ? 'รอแอดมินอนุมัติ' : 'รอผลโหวตหรือแอดมินอนุมัติ',
          });
        }
      } catch (err) {
        console.error('request-existing-track error:', err);
      }
    };

    socket.on('request-queue-next', (data) => requestExistingTrack('next', data));
    socket.on('request-track-jump', (data) => requestExistingTrack('jump', data));

    socket.on('vote-song-request', async ({ roomId, requestId }) => {
      try {
        if (!roomId || typeof requestId !== 'string') return;
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || room.requestVoteEnabled === false || !room.members.some((m: { socketId: string }) => m.socketId === socket.id)) return;
        if (room.standbyMode && !verifyHostOrMod(room, socket.id)) {
          socket.emit('error', { message: 'ตอนพักหน้าจอ สามารถเพิ่มเพลงรอไว้ได้อย่างเดียว' });
          return;
        }
        const updated = await Room.findOneAndUpdate(
          { roomId: room.roomId, 'pendingRequests.id': requestId },
          { $addToSet: { 'pendingRequests.$.votes': socket.id } },
          { returnDocument: 'after' }
        );
        if (updated) await publishRequest({ room: updated, requestId });
      } catch (err) {
        console.error('vote-song-request error:', err);
      }
    });

    socket.on('decide-song-request', async ({ roomId, requestId, approved, hostSecret }) => {
      try {
        if (!roomId || typeof requestId !== 'string' || typeof approved !== 'boolean') return;
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHostOrMod(room, socket.id, hostSecret, 'queue')) return;
        const request = room.pendingRequests.find((r: ISongRequest) => r.id === requestId) as ISongRequest | undefined;
        if (!request) return;
        if (approved) {
          if (!await applySongRequest(room.roomId, requestId)) {
            socket.emit('error', { message: 'คำขอเปลี่ยนไปหรือหมดอายุแล้ว' });
          } else io.to(room.roomId).emit('admin-approved', { action: request.action === 'jump' ? 'skip' : 'next', title: request.title, by: [request.addedBy] });
          return;
        }
        const updated = await Room.findOneAndUpdate(
          { roomId: room.roomId, 'pendingRequests.id': requestId },
          { $pull: { pendingRequests: { id: requestId } } },
          { returnDocument: 'after' }
        );
        if (!updated) return;
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(updated) });
        io.to(request.requesterSocketId).emit('toast-notify', { title: 'คำขอไม่ได้รับอนุมัติ', subtitle: request.title });
      } catch (err) {
        console.error('decide-song-request error:', err);
      }
    });

    // Bulk import playlist to queue
    socket.on('add-playlist-to-queue', async ({ roomId, items, addedBy, playlistTitle, hostSecret }) => {
      try {
        if (!roomId || !Array.isArray(items) || items.length === 0) return;
        await connectDB();

        const queueItems = items.slice(0, 50).map((item: { videoId: string; title: string; thumbnail?: string; duration?: string; channelTitle?: string }) => ({
          id: nanoid(),
          videoId: item.videoId,
          title: item.title || `วิดีโอ ${item.videoId}`,
          thumbnail: item.thumbnail || `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`,
          duration: item.duration || '',
          channelTitle: item.channelTitle || '',
          addedBy: addedBy || 'Playlist',
          ownerId: socket.data.ownerId || '',
          addedAt: new Date(),
        }));

        const existing = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!existing) return;
        const canApprove = verifyHostOrMod(existing, socket.id, hostSecret, 'queue');
        if (!canApprove && (existing.lockQueue || existing.locked)) {
          socket.emit('error', { message: 'แอดมินล็อกคิวเพลงชั่วคราว' });
          return;
        }
        const room = await Room.findOneAndUpdate(
          { roomId: existing.roomId },
          { $push: { queue: { $each: queueItems } } },
          { returnDocument: 'after' }
        );
        if (!room) return;

        const activation = await startQueuedTrackIfIdle(room, queueItems[0].id);
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(activation.room) });
        io.to(room.roomId).emit('toast-notify', {
          type: 'added',
          title: `นำเข้าเพลย์ลิสต์แล้ว ${queueItems.length} เพลง`,
          subtitle: playlistTitle ? `${playlistTitle} · โดย ${addedBy}` : `โดย ${addedBy}`,
        });

        if (activation.started) {
          io.to(room.roomId).emit('force-play', { index: activation.room.currentIndex, videoId: queueItems[0].videoId });
        }
      } catch (err) {
        console.error('add-playlist-to-queue error:', err);
      }
    });

    // Remove from queue (verified Host or Mod only!)
    // สมาชิกทั่วไปลบได้เฉพาะเพลงที่ตัวเองขอและยังรอคิว (แอดมินปิดได้)
    const removeAsMember = async (roomId: string, itemId: string) => {
      const deny = (message: string) => { socket.emit('error', { message }); };
      for (let attempt = 0; attempt < 5; attempt++) {
        const room = await Room.findOne({ roomId });
        if (!room) return;
        const member = room.members.find((m: { socketId: string }) => m.socketId === socket.id);
        if (!member || room.allowMemberRemove === false) return deny('เฉพาะแอดมินหรือผู้ดูแลเท่านั้นที่ลบคิวได้');
        if (room.standbyMode) return deny('ตอนพักหน้าจอ สามารถเพิ่มเพลงรอไว้ได้อย่างเดียว');
        if (room.lockQueue || room.locked) return deny('แอดมินล็อกคิวเพลงชั่วคราว');
        const index = room.queue.findIndex((track: IQueueItem) => track.id === itemId);
        if (index < 0) return;
        const track = room.queue[index];
        if (!socket.data.ownerId || track.ownerId !== socket.data.ownerId) return deny('ลบได้เฉพาะเพลงที่คุณขอเอง');
        if (room.currentIndex < 0 || index <= room.currentIndex) return deny('ลบได้เฉพาะเพลงที่ยังรอคิวอยู่');
        // ลบเมื่อคิวยังเหมือนที่ตรวจไว้เท่านั้น กันลบโดนเพลงที่เพิ่งเริ่มเล่น
        const updated = await Room.findOneAndUpdate(
          queueSnapshotFilter(room),
          { $pull: { queue: { id: itemId }, pendingRequests: { queueItemId: itemId } } },
          { returnDocument: 'after' }
        );
        if (!updated) continue;
        io.to(roomId).emit('room-update', { room: sanitizeRoom(updated) });
        socket.emit('toast-notify', { title: 'ลบเพลงของคุณแล้ว', subtitle: track.title });
        return;
      }
      deny('คิวกำลังเปลี่ยนแปลง กรุณาลองอีกครั้ง');
    };

    // แอดมินลากสลับลำดับเพลงที่รอคิว
    const moveTrack = async (roomId: string, id: string, toId: string) => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const room = await Room.findOne({ roomId });
        if (!room) return;
        const queue = reorderQueuedTrack(room.toObject().queue as IQueueItem[], room.currentIndex, id, toId);
        if (!queue) break;
        const updated = await Room.findOneAndUpdate(queueSnapshotFilter(room), { $set: { queue } }, { returnDocument: 'after' });
        if (!updated) continue;
        io.to(roomId).emit('room-update', { room: sanitizeRoom(updated) });
        return;
      }
      socket.emit('error', { message: 'คิวเปลี่ยนไปแล้ว กรุณาลองอีกครั้ง' });
    };

    socket.on('remove-from-queue', async ({ roomId, itemId, hostSecret }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room) return;
        if (!verifyHostOrMod(room, socket.id, hostSecret, 'queue')) {
          await removeAsMember(room.roomId, itemId);
          return;
        }

        const removedIdx = room.queue.findIndex((q: { id: string }) => q.id === itemId);
        if (removedIdx === -1) return;

        const isCurrentlyPlaying = removedIdx === room.currentIndex;
        room.queue = room.queue.filter((q: { id: string }) => q.id !== itemId);

        if (room.queue.length === 0) {
          room.currentIndex = -1;
          room.isPlaying = false;
          room.skipVotes = [];
        } else if (isCurrentlyPlaying) {
          if (room.currentIndex >= room.queue.length) {
            room.currentIndex = room.queue.length - 1;
          }
          room.isPlaying = true;
          room.skipVotes = [];
          await room.save();
          const next = room.queue[room.currentIndex];
          io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
          io.to(room.roomId).emit('force-play', {
            index: room.currentIndex,
            videoId: next?.videoId || '',
          });
          return;
        } else if (removedIdx < room.currentIndex) {
          room.currentIndex = Math.max(0, room.currentIndex - 1);
        }

        await room.save();
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
      } catch (err) {
        console.error('remove-from-queue error:', err);
      }
    });

    // Toggle: สมาชิกลบเพลงของตัวเองได้ (Host/Mod)
    socket.on('toggle-member-remove', async ({ roomId, hostSecret, enabled }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHostOrMod(room, socket.id, hostSecret, 'settings')) return;

        room.allowMemberRemove = Boolean(enabled);
        await room.save();
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
        io.to(room.roomId).emit('toast-notify', {
          title: room.allowMemberRemove ? 'แอดมินเปิดให้สมาชิกลบเพลงของตัวเองได้' : 'แอดมินปิดการลบเพลงของสมาชิกแล้ว',
          subtitle: '',
        });
      } catch (err) {
        console.error('toggle-member-remove error:', err);
      }
    });

    // Clear queue (Host only)
    socket.on('clear-queue', async ({ roomId, hostSecret }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room) return;
        if (!verifyHost(room, socket.id, hostSecret)) {
          socket.emit('error', { message: 'เฉพาะแอดมินเท่านั้นที่ล้างคิวได้' });
          return;
        }
        room.queue = [];
        room.currentIndex = -1;
        room.isPlaying = false;
        room.skipVotes = [];
        await room.save();
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
        io.to(room.roomId).emit('toast-notify', {
          type: 'skip',
          title: 'แอดมินล้างคิวเพลงทั้งหมดแล้ว',
          subtitle: '',
        });
      } catch (err) {
        console.error('clear-queue error:', err);
      }
    });

    // Vote to skip (any member)
    socket.on('clear-votes', async ({ roomId, hostSecret }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHostOrMod(room, socket.id, hostSecret, 'playback')) return;
        room.skipVotes = [];
        await room.save();
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
      } catch (err) {
        console.error('clear-votes error:', err);
      }
    });

    socket.on('set-break', async ({ roomId, hostSecret, mode, photo, photos, messages, allowMemberPosts }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHostOrMod(room, socket.id, hostSecret, 'break')) return;
        const nextAllow = typeof allowMemberPosts === 'boolean' ? allowMemberPosts : room.breakAllowMemberPosts !== false;
        if (typeof allowMemberPosts === 'boolean' && room.breakAllowMemberPosts !== nextAllow) {
          room.breakAllowMemberPosts = nextAllow;
          await room.save();
          io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
        }
        const prev = readBreakContent(room.roomId, nextAllow);
        const content: BreakContent = {
          mode: sanitizeBreakMode(mode),
          photo: isValidImageDataUrl(photo, 900_000) ? photo : '',
          messages: (Array.isArray(messages) ? messages : []).map((m) => String(m).trim().slice(0, 90)).filter(Boolean).slice(0, 12),
          allowMemberPosts: nextAllow,
          posts: prev.posts,
          photos: (Array.isArray(photos) ? photos : []).filter((p) => isValidImageDataUrl(p, 900_000)).slice(0, 5),
          updatedAt: Date.now(),
        };
        breakContent.set(room.roomId, content);
        io.to(room.roomId).emit('break-content', content);
      } catch (err) {
        console.error('set-break error:', err);
      }
    });

    socket.on('toggle-break-interact', async ({ roomId, hostSecret, allowMemberPosts }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHostOrMod(room, socket.id, hostSecret, 'break')) return;
        const nextAllow = Boolean(allowMemberPosts);
        room.breakAllowMemberPosts = nextAllow;
        await room.save();
        const content = { ...readBreakContent(room.roomId, nextAllow), allowMemberPosts: nextAllow, updatedAt: Date.now() };
        breakContent.set(room.roomId, content);
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
        io.to(room.roomId).emit('break-content', content);
        io.to(room.roomId).emit('toast-notify', {
          type: 'display',
          title: nextAllow ? 'เปิดให้ส่งข้อความ/รูปบนหน้าพักแล้ว' : 'ปิดการส่งข้อความ/รูปบนหน้าพักแล้ว',
        });
      } catch (err) {
        console.error('toggle-break-interact error:', err);
      }
    });

    socket.on('post-break-item', async ({ roomId, hostSecret, text, photo, style, author }) => {
      try {
        if (!roomId) return;
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room) return;
        const isAdmin = verifyHostOrMod(room, socket.id, hostSecret, 'break');
        if (!isAdmin && room.breakAllowMemberPosts === false) {
          socket.emit('error', { message: 'แอดมินปิดการส่งข้อความและรูปบนหน้าพักชั่วคราว' });
          return;
        }
        const now = Date.now();
        const lastPostAt = breakPostCooldown.get(socket.id) || 0;
        if (!isAdmin && now - lastPostAt < 2000) {
          socket.emit('error', { message: 'ส่งเร็วเกินไป กรุณารอสักครู่' });
          return;
        }
        const cleanText = typeof text === 'string' ? text.trim().slice(0, 90) : '';
        const cleanPhoto = isValidImageDataUrl(photo, 700_000) ? photo : '';
        if (!cleanText && !cleanPhoto) {
          socket.emit('error', { message: 'กรุณาพิมพ์ข้อความหรือเลือกรูปก่อนส่ง' });
          return;
        }
        breakPostCooldown.set(socket.id, now);
        const member = room.members.find((m: { socketId: string }) => m.socketId === socket.id);
        const post: BreakPost = {
          id: nanoid(10),
          text: cleanText,
          ...(cleanPhoto ? { photo: cleanPhoto } : {}),
          style: sanitizeBreakStyle(style),
          author: String(member?.nickname || author || (isAdmin ? room.hostNickname : 'เพื่อน')).slice(0, 28),
          isAdmin,
          createdAt: now,
        };
        const prev = readBreakContent(room.roomId, room.breakAllowMemberPosts !== false);
        const content: BreakContent = {
          ...prev,
          posts: [...prev.posts.slice(-19), post],
          updatedAt: now,
        };
        breakContent.set(room.roomId, content);
        io.to(room.roomId).emit('break-content', content);
        socket.emit('toast-notify', { type: 'display', title: cleanPhoto ? 'ส่งรูปขึ้นหน้าพักแล้ว!' : 'ส่งข้อความขึ้นหน้าพักแล้ว!' });
      } catch (err) {
        console.error('post-break-item error:', err);
      }
    });

    socket.on('delete-break-post', async ({ roomId, hostSecret, postId, clearAll }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHostOrMod(room, socket.id, hostSecret, 'break')) return;
        const prev = readBreakContent(room.roomId, room.breakAllowMemberPosts !== false);
        const posts = clearAll ? [] : prev.posts.filter((p) => p.id !== postId);
        const content: BreakContent = { ...prev, posts, updatedAt: Date.now() };
        breakContent.set(room.roomId, content);
        io.to(room.roomId).emit('break-content', content);
      } catch (err) {
        console.error('delete-break-post error:', err);
      }
    });

    socket.on('get-break', async ({ roomId }) => {
      const normalized = String(roomId || '').trim().toUpperCase();
      if (!normalized) return;
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: normalized }, 'breakAllowMemberPosts');
        const allow = room ? room.breakAllowMemberPosts !== false : true;
        socket.emit('break-content', readBreakContent(normalized, allow));
      } catch {
        socket.emit('break-content', readBreakContent(normalized, true));
      }
    });

    socket.on('trip-get', ({ roomId } = {}) => {
      const id = String(roomId).trim().toUpperCase();
      socket.emit('trip-state', tripOf(id));
    });
    const tripAdmin = async (id: string, hostSecret?: string) => {
      await connectDB();
      const room = await Room.findOne({ roomId: id });
      return Boolean(room && verifyHostOrMod(room, socket.id, hostSecret, 'trip'));
    };
    socket.on('trip-set', async ({ roomId, hostSecret, patch } = {}) => {
      try {
        const id = String(roomId).trim().toUpperCase();
        if (!patch || !(await tripAdmin(id, hostSecret))) return;
        const t = { ...tripOf(id) };
        if ('enabled' in patch) t.enabled = Boolean(patch.enabled);
        if (patch.gpsSource === 'screen' || patch.gpsSource === 'admin') { t.gpsSource = patch.gpsSource; t.pos = null; }
        if (['always', 'near', 'mini'].includes(patch.view)) t.view = patch.view;
        if ('bar' in patch) t.bar = Boolean(patch.bar);
        if ('eco' in patch) t.eco = Boolean(patch.eco);
        for (const k of ['follow', 'barAuto', 'showSpeed', 'showProgress', 'anim', 'chip', 'showInvite', 'showReq', 'showNext', 'autoZoom', 'autoTop'] as const) if (k in patch) t[k] = Boolean(patch[k]);
        // 0 = อัตโนมัติ, ไม่งั้นเป็น % ของความกว้างจอ
        if (Number.isFinite(patch.width)) { t.width = patch.width ? Math.round(Math.max(20, Math.min(50, patch.width))) : 0; t.widthAt = Date.now(); }
        if ('origin' in patch) t.origin = point(patch.origin);
        if ('dest' in patch) t.dest = point(patch.dest);
        if (Array.isArray(patch.stops)) t.stops = patch.stops.slice(0, 10).map(point).filter(Boolean) as Point[];
        if ('enabled' in patch || 'dest' in patch || 'origin' in patch) { t.odo = 0; anchors.delete(id); }
        if (['enabled', 'dest', 'origin', 'stops', 'gpsSource'].some((k) => k in patch)) t.road = null;
        if (!t.enabled || 'gpsSource' in patch) { t.pos = null; t.speed = null; fixes.delete(id); anchors.delete(id); }
        trips.set(id, t);
        io.to(id).emit('trip-state', t);
      } catch (err) {
        console.error('trip-set error:', err);
      }
    });
    // ซ่อนรหัสห้องบนจอ: แอดมินหรือ Mod เท่านั้น
    socket.on('code-hide-set', async ({ roomId, hostSecret, hidden } = {}) => {
      try {
        const id = String(roomId).trim().toUpperCase();
        await connectDB();
        const room = await Room.findOne({ roomId: id });
        if (!room || !verifyHostOrMod(room, socket.id, hostSecret)) return;
        const t = { ...tripOf(id), hideCode: Boolean(hidden) };
        trips.set(id, t);
        io.to(id).emit('trip-state', t);
      } catch (err) {
        console.error('code-hide-set error:', err);
      }
    });
    // ค่าซิงก์เนื้อเพลงต่อคลิป: ทุกคนอ่านได้ บันทึกได้เฉพาะแอดมินหรือ Mod
    socket.on('lyric-offset-get', async (videoId: unknown, reply: unknown) => {
      if (typeof reply !== 'function') return;
      try {
        await connectDB();
        const row = await LyricOffset.findOne({ videoId: String(videoId) });
        reply(row ? row.offset : null);
      } catch (err) {
        console.error('lyric-offset-get error:', err);
        reply(null);
      }
    });
    socket.on('lyric-offset-set', async ({ roomId, hostSecret, videoId, offset } = {}) => {
      try {
        const id = String(roomId).trim().toUpperCase();
        if (!/^[\w-]{11}$/.test(String(videoId)) || !Number.isFinite(offset) || Math.abs(offset) > 600) return;
        await connectDB();
        const room = await Room.findOne({ roomId: id });
        if (!room || !verifyHostOrMod(room, socket.id, hostSecret)) return;
        await LyricOffset.updateOne({ videoId }, { offset }, { upsert: true });
        io.to(id).emit('lyric-offset', { videoId, offset });
      } catch (err) {
        console.error('lyric-offset-set error:', err);
      }
    });
    // ฝั่งของนักร้องต่อคลิป (ซ้าย/ขวา): ทุกคนอ่านได้ บันทึกได้เฉพาะแอดมินหรือ Mod
    socket.on('lyric-sides-get', async (videoId: unknown, reply: unknown) => {
      if (typeof reply !== 'function') return;
      try {
        await connectDB();
        const row = await LyricSide.findOne({ videoId: String(videoId) });
        reply(row ? row.sides : null);
      } catch (err) {
        console.error('lyric-sides-get error:', err);
        reply(null);
      }
    });
    socket.on('lyric-sides-set', async ({ roomId, hostSecret, videoId, sides } = {}) => {
      try {
        const id = String(roomId).trim().toUpperCase();
        if (!/^[\w-]{11}$/.test(String(videoId)) || !sides || typeof sides !== 'object') return;
        const entries = Object.entries(sides);
        if (entries.length > 600 || !entries.every(([at, side]) => /^\d{1,8}$/.test(at) && (side === 'left' || side === 'right'))) return;
        await connectDB();
        const room = await Room.findOne({ roomId: id });
        if (!room || !verifyHostOrMod(room, socket.id, hostSecret)) return;
        await LyricSide.updateOne({ videoId }, { sides }, { upsert: true });
        io.to(id).emit('lyric-sides', { videoId, sides });
      } catch (err) {
        console.error('lyric-sides-set error:', err);
      }
    });
    socket.on('trip-gps', async ({ roomId, hostSecret, from, pos, speed } = {}) => {
      try {
        const id = String(roomId).trim().toUpperCase();
        const t = tripOf(id);
        if (!t.enabled || from !== t.gpsSource || !point(pos)) return;
        if (from === 'admin' && !(await tripAdmin(id, hostSecret))) return;
        const next = { ...tripOf(id), pos: point(pos) };
        const here = next.pos!;
        const now = Date.now();
        const last = fixes.get(id);
        fixes.set(id, { pos: here, at: now });
        let mps: number | null = typeof speed === 'number' && speed >= 0 && speed < 90 ? speed : null;
        if (mps === null && last && now - last.at < 10000) mps = meters(last.pos, here) / Math.max(1, (now - last.at) / 1000);
        next.speed = mps === null || mps >= 90 ? null : mps < 1 ? 0 : Math.round(mps * 3.6);
        next.speedAt = now;
        // สะสมเฉพาะเมื่อขยับเกิน 15 ม. กัน GPS แกว่งตอนจอด
        const anchor = anchors.get(id);
        const moved = anchor ? meters(anchor, here) : 0;
        if (!anchor || moved > 15) {
          anchors.set(id, here);
          if (moved < 2000) next.odo = (next.odo || 0) + moved;
        }
        if (next.road && now - next.road.at > 15000) next.road = null;
        trips.set(id, next);
        io.to(id).emit('trip-state', next);
      } catch (err) {
        console.error('trip-gps error:', err);
      }
    });

    // ระยะทางตามถนนที่จอรถคำนวณได้ ส่งต่อให้มือถือผู้โดยสาร
    socket.on('trip-progress', ({ roomId, next, total, min } = {}) => {
      const id = String(roomId).trim().toUpperCase();
      const t = tripOf(id);
      if (!t.enabled || !socket.rooms.has(id) || ![next, total, min].every((n) => Number.isFinite(n) && n >= 0)) return;
      const updated = { ...t, road: { next, total, min, at: Date.now() } };
      trips.set(id, updated);
      io.to(id).emit('trip-state', updated);
    });

    socket.on('toggle-vote', async ({ roomId, hostSecret, enabled, fromDisplay }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || (!(fromDisplay && room.displays.some((d: { socketId: string }) => d.socketId === socket.id)) && !verifyHostOrMod(room, socket.id, hostSecret, 'settings'))) return;
        room.voteEnabled = Boolean(enabled);
        if (!room.voteEnabled) room.skipVotes = [];
        await room.save();
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
        io.to(room.roomId).emit('toast-notify', { type: 'vote', title: enabled ? 'เปิดการโหวตข้ามแล้ว' : 'ปิดการโหวตข้ามแล้ว' });
      } catch (err) {
        console.error('toggle-vote error:', err);
      }
    });

    socket.on('update-vote-settings', async ({ roomId, hostSecret, voteEnabled, voteMode, votePercent, target }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHostOrMod(room, socket.id, hostSecret, 'settings')) return;
        if (target === 'request') {
          if (typeof voteEnabled === 'boolean') room.requestVoteEnabled = voteEnabled;
          if (voteMode !== undefined) room.requestVoteMode = normalizeVoteMode(voteMode);
          if (votePercent !== undefined) room.requestVotePercent = clampVotePercent(votePercent, 50);
          await room.save();
          io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
          return;
        }
        if (typeof voteEnabled === 'boolean') room.voteEnabled = voteEnabled;
        if (voteMode !== undefined) room.voteMode = normalizeVoteMode(voteMode);
        if (votePercent !== undefined) room.votePercent = clampVotePercent(votePercent, 50);
        if (room.voteEnabled === false) room.skipVotes = [];
        await room.save();
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
        const modeText = normalizeVoteMode(room.voteMode) === 'admin' ? 'รอแอดมินอนุมัติ' : 'ข้ามอัตโนมัติ';
        io.to(room.roomId).emit('toast-notify', {
          type: 'vote',
          title: room.voteEnabled === false ? 'ปิดการโหวตข้ามแล้ว' : normalizeVoteMode(room.voteMode) === 'admin' ? 'โหมดแอดมินอนุมัติ' : `ตั้งค่าโหวต: ${modeText} (${clampVotePercent(room.votePercent)}%)`,
        });
      } catch (err) {
        console.error('update-vote-settings error:', err);
      }
    });

    socket.on('vote-skip', async ({ roomId, itemId }) => {
      try {
        if (!roomId) return;
        await connectDB();
        const id = String(roomId).trim().toUpperCase();
        for (let attempt = 0; attempt < 5; attempt++) {
          const room = await Room.findOne({ roomId: id });
          if (!room || room.currentIndex < 0 || !room.queue[room.currentIndex]) return;
          if (room.standbyMode && !verifyHostOrMod(room, socket.id)) {
            socket.emit('error', { message: 'ตอนพักหน้าจอ สามารถเพิ่มเพลงรอไว้ได้อย่างเดียว' });
            return;
          }
          if (typeof itemId === 'string' && room.queue[room.currentIndex].id !== itemId) {
            socket.emit('error', { message: 'เพลงเปลี่ยนไปแล้ว กรุณาลองอีกครั้ง' });
            return;
          }
          const member = room.members.find((m: { socketId: string }) => m.socketId === socket.id);
          const display = room.displays.find((d: { socketId: string }) => d.socketId === socket.id);
          const voter = member?.nickname || display?.label;
          if (!voter) return;
          const already = room.skipVotes.includes(voter);
          const updated = await Room.findOneAndUpdate(
            { ...queueSnapshotFilter(room), skipVotes: already ? voter : { $ne: voter } },
            already ? { $pull: { skipVotes: voter } } : { $addToSet: { skipVotes: voter } },
            { returnDocument: 'after' }
          );
          if (!updated) continue;
          if (!already && updated.skipVotes.length === 1) {
            updated.skipVoteAt = new Date();
            await Room.updateOne({ roomId: id }, { $set: { skipVoteAt: updated.skipVoteAt } });
          }
          const memberNames = new Set(updated.members.map((m: { nickname: string }) => m.nickname));
          const votes = updated.skipVotes.filter((name: string) => memberNames.has(name)).length;
          const pct = clampVotePercent(updated.votePercent, 50);
          const need = getSkipThreshold(updated.members.length, pct);
          const mode = normalizeVoteMode(updated.voteMode);
          io.to(id).emit('room-update', { room: sanitizeRoom(updated) });
          if (!already) {
            const reached = votes >= need;
              const approval = updated.voteEnabled === false || mode === 'admin';
            (approval ? socket : io.to(id)).emit('toast-notify', {
              type: 'vote',
              title: voter + ' ขอข้ามเพลง',
              subtitle: approval ? 'รอแอดมินอนุมัติ' : `โหวต ${votes}/${need} (${pct}%) · ข้ามอัตโนมัติ`,
            });
          }
          if (shouldAutoSkipByVote({
            voteEnabled: updated.voteEnabled,
            voteMode: updated.voteMode,
            votes,
            memberCount: updated.members.length,
            votePercent: updated.votePercent,
          })) {
            await advanceToNextTrack(updated, 'vote-skip');
          }
          return;
        }
      } catch (err) {
        console.error('vote-skip error:', err);
      }
    });

    // Force Skip (verified Host/Mod or Display)
    socket.on('skip-track', async ({ roomId, hostSecret, itemId }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room) return;
        if (!verifyHostOrMod(room, socket.id, hostSecret, 'playback')) {
          socket.emit('error', { message: 'เฉพาะแอดมินหรือผู้ดูแลเท่านั้นที่ข้ามเพลงได้' });
          return;
        }
        if (typeof itemId === 'string' && room.queue[room.currentIndex]?.id !== itemId) {
          socket.emit('error', { message: 'เพลงเปลี่ยนไปแล้ว กรุณาลองอีกครั้ง' });
          return;
        }
        const asked = [...(room.skipVotes || [])];
        const title = room.queue[room.currentIndex]?.title || '';
        await advanceToNextTrack(room, 'skip');
        if (asked.length) io.to(room.roomId).emit('admin-approved', { action: 'skip', title, by: asked });
      } catch (err) {
        console.error('skip-track error:', err);
      }
    });

    // Jump to track (verified Host/Mod)
    socket.on('jump-to-track', async ({ roomId, hostSecret, index, itemId }) => {
      try {
        await connectDB();
        const id = String(roomId).trim().toUpperCase();
        const room = await Room.findOne({ roomId: id });
        if (!room) return;
        if (!verifyHostOrMod(room, socket.id, hostSecret, 'playback')) {
          socket.emit('error', { message: 'เฉพาะแอดมินหรือผู้ดูแลเท่านั้นที่เลือกเพลงได้' });
          return;
        }
        const targetId = typeof itemId === 'string' ? itemId : Number.isInteger(index) && index >= 0 ? room.queue[index]?.id : '';
        if (!targetId) return;
        const updated = await jumpToExistingTrack(id, targetId);
        if (updated) announceJump(updated);
        else socket.emit('error', { message: 'คิวเปลี่ยนไปแล้ว กรุณาเลือกเพลงอีกครั้ง' });
      } catch (err) {
        console.error('jump-to-track error:', err);
      }
    });

    // Reactions
    socket.on('reaction', ({ roomId, emoji, sender, color, text }) => {
      if (!roomId || !emoji) return;
      io.to(String(roomId).trim().toUpperCase()).emit('reaction', {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        emoji: String(emoji).slice(0, 8),
        text: typeof text === 'string' ? text.trim().slice(0, 60) : '',
        sender: String(sender || 'ผู้ฟัง').slice(0, 24),
        color: color || '#ff0033',
        x: Math.floor(10 + Math.random() * 78),
      });
    });

    // Play/Pause (verified Host/Mod or Display)
    socket.on('progress', ({ roomId, time, videoId, playing, duration, at }) => {
      if (socket.rooms.has(roomId) && typeof time === 'number') {
        socket.to(roomId).emit('progress', {
          time,
          at: Number.isFinite(at) ? at : undefined,
          videoId: typeof videoId === 'string' ? videoId : undefined,
          playing: typeof playing === 'boolean' ? playing : undefined,
          duration: Number.isFinite(duration) && duration > 0 ? duration : undefined,
        });
      }
    });

    // เลื่อนเวลาเพลง: เฉพาะโฮสต์และผู้ช่วยแอดมิน
    socket.on('seek', async ({ roomId, hostSecret, time, videoId } = {}) => {
      try {
        if (!Number.isFinite(time) || time < 0) return;
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHostOrMod(room, socket.id, hostSecret, 'playback')) return;
        io.to(room.roomId).emit('seek', { time, videoId: typeof videoId === 'string' ? videoId : undefined });
      } catch (err) {
        console.error('seek error:', err);
      }
    });

    socket.on('set-volume', async ({ roomId, hostSecret, volume }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHost(room, socket.id, hostSecret) || !Number.isFinite(volume)) return;
        io.to(room.roomId).emit('set-volume', { volume: Math.min(100, Math.max(0, Math.round(volume))) });
      } catch (err) {
        console.error('set-volume error:', err);
      }
    });

    socket.on('play-pause', async ({ roomId, hostSecret, isPlaying, fromDisplay }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room) return;
        if (!(fromDisplay && room.displays.some((d: { socketId: string }) => d.socketId === socket.id)) && !verifyHostOrMod(room, socket.id, hostSecret, 'playback')) return;

        room.isPlaying = Boolean(isPlaying);
        await room.save();
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
        io.to(room.roomId).emit('sync-playback', { isPlaying: room.isPlaying });
      } catch (err) {
        console.error('play-pause error:', err);
      }
    });

    // Track ended (debounced strictly)
    socket.on('track-ended', async ({ roomId, videoId }) => {
      try {
        const key = String(roomId).trim().toUpperCase();
        const now = Date.now();
        const lastTrigger = trackEndedCooldown.get(key) || 0;
        if (now - lastTrigger < 4000) return;
        trackEndedCooldown.set(key, now);

        await connectDB();
        const room = await Room.findOne({ roomId: key });
        if (!room) return;

        const current = room.queue[room.currentIndex];
        if (!current) return;
        // Ignore stale or mismatched videoId
        if (videoId && current.videoId !== videoId) return;

        await advanceToNextTrack(room, 'ended');
      } catch (err) {
        console.error('track-ended error:', err);
      }
    });

    // โหมดแถบคิวบนจอรถ: auto = ซ่อนเอง, pin = เปิดค้าง, off = ปิดค้าง
    socket.on('car-queue-get', ({ roomId } = {}) => {
      socket.emit('toggle-car-queue', { mode: carQueueModes.get(String(roomId).trim().toUpperCase()) || 'auto' });
    });
    socket.on('toggle-car-queue', async ({ roomId, hostSecret, mode } = {}, reply?: (ok: boolean) => void) => {
      try {
        if (!['auto', 'pin', 'off'].includes(mode)) return reply?.(false);
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHostOrMod(room, socket.id, hostSecret, 'settings')) return reply?.(false);
        carQueueModes.set(room.roomId, mode);
        io.to(room.roomId).emit('toggle-car-queue', { mode });
        reply?.(true);
      } catch (err) {
        console.error('toggle-car-queue error:', err);
        reply?.(false);
      }
    });

    // Toggle Mod (verified Host ONLY)
    socket.on('set-mod-perms', async ({ roomId, hostSecret, perms, targetSocketId } = {}) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHost(room, socket.id, hostSecret)) return;
        const changes: ModPerms = {};
        for (const { key } of MOD_PERMS) {
          if (typeof perms?.[key] === 'boolean') changes[key] = perms[key];
        }
        if (targetSocketId) {
          const target = room.members.find((m: { socketId: string }) => m.socketId === targetSocketId);
          if (!target?.isMod) return;
          target.perms = { ...target.perms, ...changes };
          room.markModified('members');
          if (target.ownerId) {
            room.modOverrides = { ...room.modOverrides, [target.ownerId]: target.perms };
            room.markModified('modOverrides');
          }
        } else {
          for (const [key, value] of Object.entries(changes)) room.set(`modPerms.${key}`, value);
        }
        await room.save();
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
      } catch (err) {
        console.error('set-mod-perms error:', err);
      }
    });

    socket.on('toggle-mod', async ({ roomId, hostSecret, targetSocketId }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHost(room, socket.id, hostSecret)) {
          socket.emit('error', { message: 'เฉพาะแอดมินตัวจริงเท่านั้นที่แต่งตั้งผู้ดูแลได้' });
          return;
        }

        const target = room.members.find((m: { socketId: string }) => m.socketId === targetSocketId);
        if (!target) return;
        target.isMod = !target.isMod;
        if (target.ownerId) {
          const others = (room.modKeys || []).filter((k: string) => k !== target.ownerId);
          room.modKeys = target.isMod ? [...others, target.ownerId] : others;
        }
        await room.save();
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
      } catch (err) {
        console.error('toggle-mod error:', err);
      }
    });

    // Transfer Host (verified Host ONLY — issues new hostSecret to new host!)
    socket.on('transfer-host', async ({ roomId, hostSecret, targetSocketId }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHost(room, socket.id, hostSecret)) {
          socket.emit('error', { message: 'เฉพาะแอดมินตัวจริงเท่านั้นที่โอนสิทธิ์ได้' });
          return;
        }

        const targetMember = room.members.find((m: { socketId: string }) => m.socketId === targetSocketId);
        if (!targetMember) return;

        const newSecret = nanoid(24);
        room.hostSecret = newSecret;
        room.hostNickname = targetMember.nickname;
        room.hostSocketId = targetMember.socketId;
        room.members = room.members.map(
          (m: { socketId: string; nickname: string; isMod: boolean; joinedAt: Date; ownerId?: string; perms?: ModPerms }) => ({
            ownerId: m.ownerId,
            perms: m.perms,
            socketId: m.socketId,
            nickname: m.nickname,
            isMod: m.isMod,
            joinedAt: m.joinedAt,
            isHost: m.socketId === targetSocketId,
          })
        );

        await room.save();
        io.to(targetMember.socketId).emit('host-secret-granted', {
          hostSecret: newSecret,
          nickname: targetMember.nickname,
        });
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
        io.to(room.roomId).emit('host-transferred', { newHost: targetMember.nickname });
      } catch (err) {
        console.error('transfer-host error:', err);
      }
    });

    socket.on('admin-queue', async ({ roomId, hostSecret, action, id, toId }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHostOrMod(room, socket.id, hostSecret, 'queue')) return;
        if (action === 'move') { await moveTrack(room.roomId, String(id), String(toId)); return; }
        const from = room.currentIndex + 1;
        if (action === 'clear') room.queue.splice(from);
        else if (action === 'shuffle' || action === 'dedupe') {
          const rest = [...room.queue].slice(from);
          const seen = new Set([...room.queue].slice(0, from).map((q) => q.videoId));
          const next = action === 'shuffle'
            ? rest.sort(() => Math.random() - 0.5)
            : rest.filter((q) => !seen.has(q.videoId) && seen.add(q.videoId));
          room.queue.splice(from, rest.length, ...next);
        } else if (action === 'lock') room.locked = !room.locked;
        else if (action === 'visibility') room.isPublic = !room.isPublic;
        else if (['next', 'up', 'down'].includes(action)) {
          const list = [...room.queue];
          const i = list.findIndex((q) => q.id === id);
          const to = action === 'next' ? from : i + (action === 'up' ? -1 : 1);
          if (i < from || to < from || to >= list.length) return;
          list.splice(to, 0, ...list.splice(i, 1));
          room.queue.splice(from, list.length - from, ...list.slice(from));
        } else return;
        await room.save();
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
      } catch (err) {
        console.error('admin-queue error:', err);
      }
    });

    // Toggle Autoplay (verified Host/Mod)
    socket.on('toggle-autoplay', async ({ roomId, hostSecret, autoPlay }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHostOrMod(room, socket.id, hostSecret, 'settings')) return;

        room.autoPlay = Boolean(autoPlay);
        await room.save();
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
      } catch (err) {
        console.error('toggle-autoplay error:', err);
      }
    });

    // Toggle Lock Queue (Admin/Mod only)
    socket.on('toggle-lock-queue', async ({ roomId, hostSecret, lockQueue }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHostOrMod(room, socket.id, hostSecret, 'settings')) return;

        room.lockQueue = Boolean(lockQueue);
        await room.save();
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
        io.to(room.roomId).emit('toast-notify', {
          type: 'vote',
          title: room.lockQueue ? 'แอดมินล็อกการเพิ่มเพลงแล้ว' : 'แอดมินเปิดให้เพิ่มเพลงได้แล้ว',
          subtitle: '',
        });
      } catch (err) {
        console.error('toggle-lock-queue error:', err);
      }
    });

    // Toggle Standby / Pause Screen Mode (pauses playback, preserves ALL queue & room data!)
    socket.on('toggle-standby', async ({ roomId, hostSecret, standbyMode, standbyMessage }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHostOrMod(room, socket.id, hostSecret, 'break')) return;

        room.standbyMode = Boolean(standbyMode);
        if (typeof standbyMessage === 'string' && standbyMessage.trim()) {
          room.standbyMessage = standbyMessage.trim().slice(0, 80);
        }
        if (room.standbyMode) {
          room.isPlaying = false;
        } else if (room.queue.length > 0 && room.currentIndex >= 0) {
          room.isPlaying = true;
        }
        await room.save();
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
        io.to(room.roomId).emit('sync-playback', { isPlaying: room.isPlaying });
        io.to(room.roomId).emit('toast-notify', {
          type: 'display',
          title: room.standbyMode ? 'เข้าสู่โหมดพักหน้าจอชั่วคราว' : 'กลับมาเล่นเพลงต่อแล้ว',
          subtitle: room.standbyMode ? 'ข้อมูลคิวเพลงทั้งหมดยังอยู่ครบ' : '',
        });
      } catch (err) {
        console.error('toggle-standby error:', err);
      }
    });

    // Kick member (Admin only)
    socket.on('kick-member', async ({ roomId, hostSecret, targetSocketId }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHost(room, socket.id, hostSecret)) return;

        const target = room.members.find((m: { socketId: string; isHost?: boolean }) => m.socketId === targetSocketId);
        if (!target || target.isHost) return;

        room.members = room.members.filter((m: { socketId: string }) => m.socketId !== targetSocketId);
        await room.save();
        io.to(targetSocketId).emit('kicked', { message: 'คุณถูกเชิญออกจากห้องโดยแอดมิน' });
        io.to(room.roomId).emit('room-update', { room: sanitizeRoom(room) });
      } catch (err) {
        console.error('kick-member error:', err);
      }
    });

    // Delete Room (verified Host ONLY)
    socket.on('delete-room', async ({ roomId, hostSecret }) => {
      try {
        await connectDB();
        const room = await Room.findOne({ roomId: String(roomId).trim().toUpperCase() });
        if (!room || !verifyHost(room, socket.id, hostSecret)) {
          socket.emit('error', { message: 'เฉพาะแอดมินตัวจริงเท่านั้นที่ปิดห้องได้' });
          return;
        }
        await Room.deleteOne({ roomId: room.roomId });
        breakContent.delete(room.roomId);
        io.to(room.roomId).emit('room-deleted');
      } catch (err) {
        console.error('delete-room error:', err);
      }
    });

    // Clean disconnect
    socket.on('disconnect', async () => {
      breakPostCooldown.delete(connectionId);
      try {
        await connectDB();
        const rooms = await Room.find({
          $or: [{ 'members.socketId': connectionId }, { 'displays.socketId': connectionId }],
        }, 'roomId');
        for (const room of rooms) {
          const updated = await Room.findOneAndUpdate(
            { roomId: room.roomId },
            { $pull: { members: { socketId: connectionId }, displays: { socketId: connectionId } } },
            { returnDocument: 'after' }
          );
          if (updated) io.to(room.roomId).emit('room-update', { room: sanitizeRoom(updated) });
        }
      } catch (err) {
        console.error('disconnect error:', err);
      }
    });
  });

  res.status(200).json({ ok: true, initialized: true });
}
