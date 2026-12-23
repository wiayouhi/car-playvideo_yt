import test from 'node:test';
import assert from 'node:assert/strict';
import { jumpToQueueTrack, moveQueuedTrackNext, nextRequestPosition } from '../src/lib/queueOrder.ts';

const tracks = (...ids) => ids.map((id) => ({ id }));

test('jumping ahead keeps the interrupted and bypassed tracks in order', () => {
  const queue = tracks('played', 'current', 'second', 'third', 'chosen', 'last');
  const result = jumpToQueueTrack(queue, 1, 'chosen');
  assert.equal(result.currentIndex, 1);
  assert.deepEqual(result.queue.map((track) => track.id), ['played', 'chosen', 'current', 'second', 'third', 'last']);
  assert.deepEqual(queue.map((track) => track.id), ['played', 'current', 'second', 'third', 'chosen', 'last']);
});

test('replaying a previous track keeps the current track next', () => {
  const result = jumpToQueueTrack(tracks('first', 'second', 'current', 'next'), 2, 'first');
  assert.equal(result.currentIndex, 1);
  assert.deepEqual(result.queue.map((track) => track.id), ['second', 'first', 'current', 'next']);
});

test('repeated jumps never remove tracks', () => {
  let state = { queue: tracks('a', 'b', 'c', 'd'), currentIndex: 0 };
  for (const id of ['d', 'c', 'a', 'b']) {
    state = jumpToQueueTrack(state.queue, state.currentIndex, id);
    assert.equal(state.queue[state.currentIndex].id, id);
    assert.deepEqual(state.queue.map((track) => track.id).sort(), ['a', 'b', 'c', 'd']);
  }
});

test('idle and missing tracks are handled without losing queue entries', () => {
  const queue = tracks('a', 'b');
  assert.equal(jumpToQueueTrack(queue, -1, 'b').currentIndex, 1);
  const replay = jumpToQueueTrack(queue, -1, 'a');
  assert.equal(replay.currentIndex, 1);
  assert.deepEqual(replay.queue.map((track) => track.id), ['b', 'a']);
  assert.equal(jumpToQueueTrack(queue, 0, 'missing'), null);
});

test('next requests follow existing next requests in arrival order', () => {
  const queue = [{ id: 'current' }, { id: 'first', requestedNext: true }, { id: 'second', requestedNext: true }, { id: 'later' }];
  assert.equal(nextRequestPosition(queue, 0), 3);
  assert.equal(nextRequestPosition(queue, 1), 3);
  assert.equal(nextRequestPosition(queue, -1), 4);
  assert.equal(nextRequestPosition([], -1), 0);
});

test('moving an existing song next keeps every other song in order', () => {
  const queue = [{ id: 'played' }, { id: 'current' }, { id: 'priority', requestedNext: true }, { id: 'other' }, { id: 'chosen' }];
  const moved = moveQueuedTrackNext(queue, 1, 'chosen');
  assert.deepEqual(moved.map((track) => track.id), ['played', 'current', 'priority', 'chosen', 'other']);
  assert.equal(moved[3].requestedNext, true);
  assert.equal(queue[4].requestedNext, undefined);
  assert.equal(moveQueuedTrackNext(queue, 1, 'played'), null);
  assert.equal(moveQueuedTrackNext(queue, 1, 'missing'), null);
});
