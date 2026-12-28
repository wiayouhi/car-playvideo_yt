import test from 'node:test';
import assert from 'node:assert/strict';
import { findSideHints } from '../src/lib/singerSides.ts';

const shown = '[00:01.00] hello there\n[00:03.00] good night\n[00:05.00] see you';

test('borrows sides from labelled versions', () => {
  assert.deepEqual(findSideHints(shown, ['M: Hello there\nF: Good night!\nsee you']), { hellothere: 'left', goodnight: 'right', seeyou: 'right' });
  assert.deepEqual(findSideHints(shown, ['[Verse 1: Ann]\nhello there\n[Verse 2: Bo]\ngood night']), { hellothere: 'left', goodnight: 'right' });
});

test('ignores versions without two singers or that do not match', () => {
  assert.deepEqual(findSideHints(shown, ['hello there\ngood night', 'F: hello there', 'M: other\nF: words']), {});
});
