import test from 'node:test';
import assert from 'node:assert/strict';
import { fold, matchSong, parseTitle, pickArtworkMatch, rankLyricsMatches, stripNoise } from '../src/lib/trackMatch.ts';

// ชื่อเพลง/ศิลปินสมมติทั้งหมด
const song = { title: 'คืนที่ดาวหาย', artist: 'NORTH LAMP', duration: 245 };
const sameArtistOtherSong = { title: 'ฝนหลังบ้าน', artist: 'NORTH LAMP', duration: 250 };

test('MV, lyric video and other upload labels all resolve to the same song', () => {
  const titles = [
    'คืนที่ดาวหาย - NORTH LAMP [Official MV]',
    'คืนที่ดาวหาย - NORTH LAMP (Official Lyric Video)',
    'NORTH LAMP - คืนที่ดาวหาย | เนื้อเพลง',
    'คืนที่ดาวหาย - NORTH LAMP【OFFICIAL M/V】',
    'NORTH LAMP「คืนที่ดาวหาย」Official Audio',
    'คืนที่ดาวหาย NORTH LAMP (เวอร์ชั่น MV) #เพลงใหม่',
    '[MV] คืนที่ดาวหาย -NORTH LAMP',
    'คืนที่ดาวหาย (Stars Gone) - NORTH LAMP Ost.ละครสมมติ',
    'เนื้อเพลง คืนที่ดาวหาย - NORTH LAMP',
  ];
  for (const title of titles) {
    const parsed = parseTitle(title, 'GMM GRAMMY OFFICIAL', 290);
    assert.equal(pickArtworkMatch(parsed, [sameArtistOtherSong, song], 290), song, title);
    assert.equal(matchSong(parsed, sameArtistOtherSong, 290), null, title);
  }
});

test('records listed with extra labels, two languages or "artist - song" still match', () => {
  const parsed = parseTitle('คืนที่ดาวหาย - NORTH LAMP [Official MV]');
  for (const title of ['คืนที่ดาวหาย (Stars Gone)', 'คืนที่ดาวหาย (Official MV)', 'NORTH LAMP - คืนที่ดาวหาย']) {
    assert.equal(matchSong(parsed, { title, artist: 'NORTH LAMP' })?.artist, 'same', title);
  }
  const english = parseTitle('Stars Gone - NORTH LAMP (Lyrics)');
  assert.equal(matchSong(english, { title: 'คืนที่ดาวหาย (Stars Gone)', artist: 'NORTH LAMP' })?.artist, 'same');
});

test('a short Thai title never matches a longer one, and brackets inside a word stay', () => {
  const parsed = parseTitle('รักเธอ - NORTH LAMP');
  assert.equal(matchSong(parsed, { title: 'รัก', artist: 'NORTH LAMP' }), null);
  const english = parseTitle('Let Me Go - NORTH LAMP');
  for (const title of ['Me', 'Go', 'Let Me']) assert.equal(matchSong(english, { title, artist: 'NORTH LAMP' }), null, title);
  const hidden = parseTitle('ซ่อน(ไม่)หา - NORTH LAMP');
  assert.equal(matchSong(hidden, { title: 'ซ่อน(ไม่)หา', artist: 'NORTH LAMP' })?.artist, 'same');
  assert.equal(matchSong(hidden, { title: 'ไม่', artist: 'NORTH LAMP' }), null);
});

test('the same title by another artist is not used as cover art or lyrics', () => {
  const parsed = parseTitle('คิดถึง - NORTH LAMP [Official MV]');
  const other = { title: 'คิดถึง', artist: 'SOUTH RIVER', duration: 200 };
  assert.equal(pickArtworkMatch(parsed, [other], 260), null);
  assert.deepEqual(rankLyricsMatches(parsed, [other], 260), []);
});

test('record label channel with no artist in the title needs an unambiguous song', () => {
  const parsed = parseTitle('คืนที่ดาวหาย [Official MV]', 'Sample Records', 290);
  assert.equal(pickArtworkMatch(parsed, [song], 290), song);
  assert.equal(pickArtworkMatch(parsed, [song, { ...song, artist: 'SOUTH RIVER' }], 290), null);
});

test('covers and long mixes are flagged, and words containing "ost" survive', () => {
  assert.equal(parseTitle('คืนที่ดาวหาย - NORTH LAMP | Cover by Mint').isCover, true);
  assert.equal(parseTitle('รวมเพลงเพราะ ฟังต่อเนื่อง').isCompilation, true);
  assert.equal(parseTitle('NORTH LAMP - Sleep', '', 3600).isCompilation, true);
  assert.equal(stripNoise('NORTH LAMP - Lost Ghost (Official Video)'), 'NORTH LAMP - Lost Ghost');
  assert.equal(fold('นํ้าตา'), fold('น้ำตา'));
});
