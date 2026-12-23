import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Room from '../src/models/Room.ts';
import { jumpToQueueTrack, nextRequestPosition, queueSnapshotFilter } from '../src/lib/queueOrder.ts';

let database;
before(async () => {
  database = await MongoMemoryServer.create();
  await mongoose.connect(database.getUri());
});
after(async () => {
  await mongoose.disconnect();
  await database?.stop();
});

const track = (id, requestedNext = false) => ({
  id, videoId: id, title: id, thumbnail: '', duration: '', channelTitle: '', addedBy: 'listener',
  addedAt: new Date(), requestedNext,
});
const createRoom = (roomId) => Room.create({
  roomId, name: roomId, password: 'test', hostNickname: 'host', hostSecret: 'test',
  currentIndex: 1, isPlaying: true, queue: ['played', 'current', 'later', 'chosen'].map((id) => track(id)),
});

test('jump preserves skipped songs in the stored room', async () => {
  const room = await createRoom('JUMP');
  const result = jumpToQueueTrack(room.toObject().queue, room.currentIndex, 'chosen');
  const saved = await Room.findOneAndUpdate(
    queueSnapshotFilter(room),
    { $set: { queue: result.queue, currentIndex: result.currentIndex } },
    { returnDocument: 'after' }
  );
  assert.equal(saved.currentIndex, 1);
  assert.deepEqual(saved.queue.map((item) => item.id), ['played', 'chosen', 'current', 'later']);
});

test('a concurrent request prevents a stale jump from overwriting the queue', async () => {
  const room = await createRoom('RACE');
  const result = jumpToQueueTrack(room.toObject().queue, room.currentIndex, 'chosen');
  await Room.updateOne({ roomId: room.roomId }, { $push: { queue: track('new') } });
  const stale = await Room.findOneAndUpdate(
    queueSnapshotFilter(room),
    { $set: { queue: result.queue, currentIndex: result.currentIndex } },
    { returnDocument: 'after' }
  );
  assert.equal(stale, null);
  const latest = await Room.findOne({ roomId: room.roomId });
  assert.equal(latest.queue.at(-1).id, 'new');
});

test('next requests are stored in order after the current track', async () => {
  let room = await createRoom('NEXT');
  for (const id of ['request1', 'request2']) {
    room = await Room.findOneAndUpdate(
      queueSnapshotFilter(room),
      { $push: { queue: { $each: [track(id, true)], $position: nextRequestPosition(room.queue, room.currentIndex) } } },
      { returnDocument: 'after' }
    );
    assert.ok(room);
  }
  assert.deepEqual(room.queue.map((item) => item.id), ['played', 'current', 'request1', 'request2', 'later', 'chosen']);
});
