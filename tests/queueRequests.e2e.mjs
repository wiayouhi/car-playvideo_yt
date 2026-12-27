import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import next from 'next';
import { io } from 'socket.io-client';
import Room from '../src/models/Room.ts';

function waitFor(socket, event, matches = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, listener);
      reject(new Error(`Timed out waiting for ${event}`));
    }, 20000);
    const listener = (value) => {
      if (!matches(value)) return;
      clearTimeout(timer);
      socket.off(event, listener);
      resolve(value);
    };
    socket.on(event, listener);
  });
}

test('normal additions enter the queue and priority actions need approval or votes', { timeout: 120000 }, async () => {
  let database, app, server, host, listener, secondListener;
  const listenerKey = 'listener-client-key-000';
  const listenerId = createHash('sha256').update(listenerKey).digest('hex').slice(0, 32);
  try {
    database = await MongoMemoryServer.create();
    process.env.MONGODB_URI = database.getUri();
    await mongoose.connect(process.env.MONGODB_URI);
    const song = (id) => ({
      id, videoId: id, title: id, thumbnail: '', duration: '', channelTitle: '',
      addedBy: 'host', addedAt: new Date(),
    });
    await Room.create({
      roomId: 'TESTROOM', name: 'Test', password: 'test-hash', hostNickname: 'host',
      hostSecret: 'test-host', currentIndex: 0, isPlaying: true,
      queue: ['current', 'second', 'third'].map((id) => ({ ...song(id), ownerId: listenerId })),
    });
    app = next({ dev: false, hostname: '127.0.0.1' });
    await app.prepare();
    server = createServer(app.getRequestHandler());
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}`;
    assert.equal((await fetch(url + '/api/socket')).status, 200);
    const connect = () => io(url, { path: '/api/socket', transports: ['websocket'], forceNew: true });
    host = connect();
    listener = connect();
    secondListener = connect();
    const hostJoined = waitFor(host, 'room-joined');
    const listenerJoined = waitFor(listener, 'room-joined');
    const secondJoined = waitFor(secondListener, 'room-joined');
    host.on('connect', () => host.emit('join-room', { roomId: 'TESTROOM', nickname: 'host', hostSecret: 'test-host' }));
    const access = createHmac('sha256', 'test-hash').update('TESTROOM').digest('hex');
    listener.on('connect', () => listener.emit('join-room', { roomId: 'TESTROOM', nickname: 'listener', access, clientKey: listenerKey }));
    secondListener.on('connect', () => secondListener.emit('join-room', { roomId: 'TESTROOM', nickname: 'second-listener', access, clientKey: 'second-client-key-0000' }));
    await Promise.all([hostJoined, listenerJoined, secondJoined]);
    const update = (predicate) => waitFor(host, 'room-update', ({ room }) => predicate(room));

    let received = update((r) => r.queue.length === 4);
    listener.emit('add-to-queue', { roomId: 'TESTROOM', position: 'end', item: { videoId: 'normal', title: 'normal' } });
    let room = (await received).room;
    assert.equal(room.pendingRequests.length, 0);
    assert.equal(room.queue.at(-1).videoId, 'normal');

    received = update((r) => r.pendingRequests.length === 1);
    listener.emit('add-to-queue', { roomId: 'TESTROOM', position: 'next', item: { videoId: 'new', title: 'new' } });
    room = (await received).room;
    assert.equal(room.queue.length, 4);
    received = update((r) => r.pendingRequests.length === 0 && r.queue.length === 5);
    host.emit('decide-song-request', { roomId: 'TESTROOM', requestId: room.pendingRequests[0].id, approved: true });
    room = (await received).room;
    assert.equal(room.queue[1].videoId, 'new');

    const refused = waitFor(secondListener, 'error');
    secondListener.emit('request-queue-next', { roomId: 'TESTROOM', itemId: 'third' });
    await refused;

    received = update((r) => r.pendingRequests.length === 1);
    listener.emit('request-queue-next', { roomId: 'TESTROOM', itemId: 'third' });
    room = (await received).room;
    received = update((r) => r.pendingRequests.length === 0 && r.queue[2].id === 'third');
    host.emit('decide-song-request', { roomId: 'TESTROOM', requestId: room.pendingRequests[0].id, approved: true });
    room = (await received).room;
    assert.equal(room.queue.filter((item) => item.id === 'third').length, 1);

    received = update((r) => r.pendingRequests.length === 1);
    listener.emit('request-track-jump', { roomId: 'TESTROOM', itemId: 'second' });
    room = (await received).room;
    assert.equal(room.queue[0].id, 'current');
    const jumpRequest = room.pendingRequests[0];
    received = update((r) => r.pendingRequests.length === 0 && r.queue[r.currentIndex]?.id === 'second');
    secondListener.emit('vote-song-request', { roomId: 'TESTROOM', requestId: jumpRequest.id });
    room = (await received).room;
    assert.equal(room.queue[1].id, 'current');

    received = update((r) => r.pendingRequests.length === 1);
    listener.emit('request-track-jump', { roomId: 'TESTROOM', itemId: 'current' });
    await received;
    received = update((r) => r.skipVotes.length === 1);
    listener.emit('vote-skip', { roomId: 'TESTROOM' });
    await received;
    received = update((r) => r.queue[r.currentIndex]?.id === 'current');
    secondListener.emit('vote-skip', { roomId: 'TESTROOM' });
    room = (await received).room;
    assert.equal(room.skipVotes.length, 0);
    assert.equal(room.pendingRequests.length, 0);

    received = update((r) => r.pendingRequests.length === 1);
    listener.emit('add-to-queue', { roomId: 'TESTROOM', position: 'next', item: { videoId: 'rejected', title: 'rejected' } });
    room = (await received).room;
    received = update((r) => r.pendingRequests.length === 0);
    host.emit('decide-song-request', { roomId: 'TESTROOM', requestId: room.pendingRequests[0].id, approved: false });
    room = (await received).room;
    assert.equal(room.queue.some((item) => item.videoId === 'rejected'), false);

    received = update((r) => r.queue.at(-1)?.videoId === 'p2');
    listener.emit('add-playlist-to-queue', {
      roomId: 'TESTROOM', items: [{ videoId: 'p1', title: 'p1' }, { videoId: 'p2', title: 'p2' }],
    });
    room = (await received).room;
    assert.equal(room.pendingRequests.length, 0);

    await Room.updateOne({ roomId: 'TESTROOM' }, {
      $push: { pendingRequests: { ...song('legacy'), position: 'end', requesterSocketId: 'old-listener' } },
    });
    received = update((r) => r.pendingRequests.length === 0 && r.queue.at(-1)?.videoId === 'legacy');
    host.emit('request-sync', { roomId: 'TESTROOM' });
    await received;
  } finally {
    host?.disconnect();
    listener?.disconnect();
    secondListener?.disconnect();
    if (mongoose.connection.readyState === 1 && host && listener) {
      for (let attempt = 0; attempt < 100; attempt++) {
        const room = await Room.findOne({ roomId: 'TESTROOM' }).lean();
        if (!room?.members.length) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
    server?.io?.close();
    server?.closeAllConnections();
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    await app?.close();
    await mongoose.disconnect();
    await database?.stop();
  }
});
