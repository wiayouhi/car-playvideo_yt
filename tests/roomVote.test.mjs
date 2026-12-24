import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampVotePercent,
  getVoteThreshold,
  isValidImageDataUrl,
  normalizeVoteMode,
  sanitizeBreakMode,
  sanitizeBreakStyle,
  shouldAutoSkipByVote,
} from '../src/lib/roomVote.ts';

test('vote percent threshold calculates exact member counts', () => {
  assert.equal(clampVotePercent(5), 10);
  assert.equal(clampVotePercent(120), 100);
  assert.equal(clampVotePercent('abc', 50), 50);

  assert.equal(getVoteThreshold(1, 50), 1);
  assert.equal(getVoteThreshold(3, 50), 2);
  assert.equal(getVoteThreshold(4, 25), 1);
  assert.equal(getVoteThreshold(4, 75), 3);
  assert.equal(getVoteThreshold(5, 100), 5);
});

test('auto vs admin vote mode controls automatic skipping', () => {
  assert.equal(normalizeVoteMode('admin'), 'admin');
  assert.equal(normalizeVoteMode('anything-else'), 'auto');

  assert.equal(shouldAutoSkipByVote({ voteEnabled: true, voteMode: 'auto', votes: 2, memberCount: 3, votePercent: 50 }), true);
  assert.equal(shouldAutoSkipByVote({ voteEnabled: true, voteMode: 'admin', votes: 3, memberCount: 3, votePercent: 50 }), false);
  assert.equal(shouldAutoSkipByVote({ voteEnabled: false, voteMode: 'auto', votes: 3, memberCount: 3, votePercent: 50 }), false);
  assert.equal(shouldAutoSkipByVote({ voteEnabled: true, voteMode: 'auto', votes: 2, memberCount: 4, votePercent: 75 }), false);
  assert.equal(shouldAutoSkipByVote({ voteEnabled: true, voteMode: 'auto', votes: 3, memberCount: 4, votePercent: 75 }), true);
});

test('break screen sanitizers and image data URL validator reject bad input', () => {
  assert.equal(sanitizeBreakMode('photo'), 'photo');
  assert.equal(sanitizeBreakMode('bad'), 'auto');
  assert.equal(sanitizeBreakStyle('neon'), 'neon');
  assert.equal(sanitizeBreakStyle('weird'), 'aurora');

  assert.equal(isValidImageDataUrl('data:image/jpeg;base64,/9j/4AAQ'), true);
  assert.equal(isValidImageDataUrl('data:image/webp;base64,UklGR'), true);
  assert.equal(isValidImageDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isValidImageDataUrl('javascript:alert(1)'), false);
});
