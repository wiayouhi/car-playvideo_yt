import test from 'node:test';
import assert from 'node:assert/strict';
import { liveVideoIdFromPage, parseYouTubeInput } from '../src/lib/youtubeLink.ts';

const id = 'kJQP7kiw5Fk';

test('a selected video wins over its playlist in either query order', () => {
  for (const url of [
    'https://www.youtube.com/watch?v=' + id + '&list=PL1234567890',
    'https://music.youtube.com/watch?list=PL1234567890&v=' + id,
    'https://youtu.be/' + id + '?list=PL1234567890',
  ]) assert.deepEqual(parseYouTubeInput(url), { kind: 'video', videoId: id });
});

test('live, shorts, embed and ordinary links resolve to their own video', () => {
  for (const url of [
    'https://www.youtube.com/live/' + id + '?feature=share',
    'youtube.com/shorts/' + id,
    'https://www.youtube-nocookie.com/embed/' + id,
    id,
  ]) assert.deepEqual(parseYouTubeInput(url), { kind: 'video', videoId: id });
});

test('channel live links are resolved separately and playlists are not expanded', () => {
  assert.deepEqual(parseYouTubeInput('https://www.youtube.com/@music/live'), { kind: 'channel-live', path: '/@music/live' });
  assert.deepEqual(parseYouTubeInput('https://www.youtube.com/channel/UCexample/live'), { kind: 'channel-live', path: '/channel/UCexample/live' });
  assert.deepEqual(parseYouTubeInput('https://www.youtube.com/playlist?list=PL1234567890'), { kind: 'playlist', playlistId: 'PL1234567890' });
  assert.deepEqual(parseYouTubeInput('https://www.youtube.com/playlist?list=RD' + id), { kind: 'video', videoId: id });
});

test('ordinary searches remain searches and incomplete links produce an error', () => {
  assert.deepEqual(parseYouTubeInput('เพลงไทย ฟังสบาย'), { kind: 'search' });
  assert.deepEqual(parseYouTubeInput('https://www.youtube.com/watch?v=short'), { kind: 'invalid' });
  assert.deepEqual(parseYouTubeInput('https://example.com/watch?v=' + id), { kind: 'invalid' });
});

test('channel resolution only accepts the active player video', () => {
  const active = { videoDetails: { videoId: id, isLive: true, title: 'A "live" show {now}' } };
  assert.equal(liveVideoIdFromPage('var ytInitialPlayerResponse = ' + JSON.stringify(active) + ';'), id);
  const replay = { videoDetails: { videoId: id, isLiveContent: true }, related: { isLive: true } };
  assert.equal(liveVideoIdFromPage('ytInitialPlayerResponse=' + JSON.stringify(replay)), null);
});
