import test from 'node:test';
import assert from 'node:assert/strict';
import { load, JSON_SCHEMA } from 'js-yaml';
import {
  cleanSongTitle,
  computeLyricFocusIndex,
  computeTitleWordFlags,
  extractTrackSongName,
  lyricIndexAt,
  parseLyrics,
  parseLyricsFile,
  splitTextByTitle,
  wordProgress,
} from '../src/lib/lyrics.ts';
import { emptyLyricClock, readLyricClock, sampleLyricClock } from '../src/lib/lyricClock.ts';

test('line-only lyrics stay whole and follow their timestamps', () => {
  const lines = parseLyrics('[00:02.00]First line\n[00:05.00]Second line');
  assert.equal(lines[0].main, 'First line');
  assert.deepEqual(lines[0].mainParts, []);
  assert.equal(lyricIndexAt(lines, 1.99), -1);
  assert.equal(lyricIndexAt(lines, 2), 0);
  assert.equal(lyricIndexAt(lines, 5), 1);
});

test('enhanced timestamps preserve word durations and separate each backing cue', () => {
  const lines = parseLyrics('[00:01.00]<00:01.00>Go <00:02.00>on <00:03.00>(hey)<00:04.00> <00:05.00>(oh)<00:07.00>\n[00:08.00]Next');
  assert.equal(lines[0].main, 'Go on');
  assert.deepEqual(lines[0].backGroups.map(({ text, start, end }) => [text, start, end]), [
    ['hey', 3, 4], ['oh', 5, 7],
  ]);
  assert.equal(wordProgress(6, 5, 7), 50);
  assert.equal(wordProgress(7, 5, 7), 100);
});

test('malformed or incomplete word timings fall back to a line', () => {
  const lines = parseLyrics('[00:01.00]<00:03.00>one <00:02.00>two\n[00:05.00]next');
  assert.equal(lines[0].main, 'one two');
  assert.deepEqual(lines[0].mainParts, []);
  assert.deepEqual(parseLyrics('[00:01.00]<00:01.00>one\n[00:05.00]next')[0].mainParts, []);
});

test('offsets, repeated timestamps and overlapping lines are retained', () => {
  const lines = parseLyrics('[offset:500]\n[00:02.00][00:06.00]Again\n[00:02.00]Other');
  assert.deepEqual(lines.map((l) => l.at), [1.5, 1.5, 5.5]);
  assert.equal(lines[0].end, 5.5);
  assert.equal(lines[1].end, 5.5);
});

test('Lyricsfile words keep explicit held endings and fall back when text differs', () => {
  const file = load("version: '1.0'\nlines:\n  - text: 'Hold on'\n    start_ms: 1000\n    end_ms: 5000\n    words:\n      - {text: 'Hold ', start_ms: 1000, end_ms: 4000}\n      - {text: 'on', start_ms: 4200, end_ms: 5000}\n  - text: 'Plain line'\n    start_ms: 4500\n    end_ms: 6000\n    words:\n      - {text: 'wrong', start_ms: 4500, end_ms: 6000}\n", { schema: JSON_SCHEMA });
  const lines = parseLyricsFile(file);
  assert.equal(lines[0].mainParts[0].end, 4);
  assert.equal(wordProgress(2.5, lines[0].mainParts[0].start, lines[0].mainParts[0].end), 50);
  assert.equal(lines[0].end, 5);
  assert.equal(lines[1].at, 4.5);
  assert.deepEqual(lines[1].mainParts, []);
});

test('the player clock follows pause, resume and seek and stops extrapolating stale samples', () => {
  let clock = sampleLyricClock(emptyLyricClock(), 10, true, 1000);
  assert.equal(readLyricClock(clock, 1500), 10.5);
  clock = sampleLyricClock(clock, 10.5, false, 1500);
  assert.equal(readLyricClock(clock, 4000), 10.5);
  clock = sampleLyricClock(clock, 30, true, 4000);
  assert.equal(readLyricClock(clock, 4500), 30.5);
  assert.equal(readLyricClock(clock, 9000), 31.5);
  clock = sampleLyricClock(clock, 3, true, 9000);
  assert.equal(readLyricClock(clock, 9000), 3);
});

test('small clock corrections are bounded', () => {
  const clock = sampleLyricClock(emptyLyricClock(), 10, true, 1000);
  const corrected = sampleLyricClock(clock, 10.7, true, 1250);
  assert.equal(corrected.time, 10.31);
});

test('title matching marks only exact song title spans and ignores partial Latin words', () => {
  assert.equal(cleanSongTitle('Artist - First Love (Official MV)'), 'Artist - First Love');
  assert.equal(extractTrackSongName('Artist - First Love (Official MV)', 'Artist').song, 'First Love');
  assert.equal(extractTrackSongName('โต๊ะริม - NONT TANONT [Official MV]', 'NONT TANONT - Topic').song, 'โต๊ะริม');

  const lines = parseLyrics('[00:01.00]<00:01.00>My <00:01.50>first <00:02.00>love <00:02.50>forever <00:03.00>firstlovely\n[00:05.00]End');
  assert.deepEqual(computeTitleWordFlags(lines[0].mainParts, 'First Love'), [false, true, true, false, false]);

  assert.deepEqual(splitTextByTitle('นั่งอยู่โต๊ะริมคนเดียว', 'โต๊ะริม'), [
    { text: 'นั่งอยู่', isTitle: false },
    { text: 'โต๊ะริม', isTitle: true },
    { text: 'คนเดียว', isTitle: false },
  ]);
  assert.deepEqual(splitTextByTitle('Beloved forever', 'Love'), [
    { text: 'Beloved forever', isTitle: false },
  ]);
});

test('look-ahead lyric focus advances during brief pauses and before breaks end', () => {
  const lines = parseLyrics('[00:01.00]<00:01.00>Hi <00:01.80>there<00:02.40>\n[00:04.20]Next line\n[00:12.00]After break');
  assert.equal(computeLyricFocusIndex(lines, -1, 0.2), 0);
  assert.equal(computeLyricFocusIndex(lines, 0, 1.5), 0);
  // Line finishes at 2.4s with 1.8s pause before 4.2s -> scroll next line into place early.
  assert.equal(computeLyricFocusIndex(lines, 0, 2.5), 1);
  // Longer gap row pre-scrolls just before the break ends.
  const withGap = [
    { ...lines[0], at: 0, end: 5, main: '', back: '', mainParts: [], backParts: [], backGroups: [], side: '' },
    { ...lines[1], at: 5, end: 9 },
  ];
  assert.equal(computeLyricFocusIndex(withGap, 0, 3.0), 0);
  assert.equal(computeLyricFocusIndex(withGap, 0, 4.3), 1);
});

test('backing vocals without word times get an estimated window inside the line', async () => {
  const { estimateBackTiming, isEchoBack, repeatedWordFlags } = await import('../src/lib/lyrics.ts');
  const [line] = parseLyrics('[00:10.00]ฉันยังรักเธอ (รักเธอ)\n[00:18.00]next');
  const back = estimateBackTiming(line, line.backGroups[0]);
  assert.ok(back.start > line.at && back.end > back.start && back.end <= line.end);
  assert.equal(back.parts.map((p) => p.text).join(''), back.text);
  assert.equal(isEchoBack(back.text, line.main), true);
  assert.deepEqual(repeatedWordFlags([{ text: 'baby ' }, { text: 'baby' }]), [false, true]);
});
