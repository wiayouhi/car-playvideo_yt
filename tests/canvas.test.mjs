import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyCanvasAspect,
  extractEditorialVideosFromHtml,
  extractMp4FromM3u8,
  extractPaletteFromPixels,
  fallbackPaletteFromKey,
  isHlsUrl,
  isVideoUrl,
  lerpColor,
  rgbToCss,
  toHighResArtworkUrl,
} from '../src/lib/canvas.ts';

test('classifyCanvasAspect distinguishes portrait, square (1:1), and landscape', () => {
  assert.equal(classifyCanvasAspect(1000, 1000), 'square');
  assert.equal(classifyCanvasAspect(1080, 1920), 'portrait');
  assert.equal(classifyCanvasAspect(3, 4), 'portrait');
  assert.equal(classifyCanvasAspect(1280, 720), 'landscape');
  assert.equal(classifyCanvasAspect(0, 0), 'landscape');
});

test('artwork upgrade and video URL detection behave cleanly', () => {
  assert.equal(
    toHighResArtworkUrl('https://is1-ssl.mzstatic.com/image/thumb/Music/100x100bb.jpg'),
    'https://is1-ssl.mzstatic.com/image/thumb/Music/1000x1000bb.jpg'
  );
  assert.equal(isVideoUrl('https://cdn.example.com/loop.mp4?token=123'), true);
  assert.equal(isVideoUrl('https://cdn.example.com/loop.webm'), true);
  assert.equal(isVideoUrl('https://mvod.itunes.apple.com/stream/master.m3u8'), true);
  assert.equal(isHlsUrl('https://mvod.itunes.apple.com/stream/master.m3u8?a=1'), true);
  assert.equal(isHlsUrl('https://cdn.example.com/loop.mp4'), false);
  assert.equal(isVideoUrl('https://cdn.example.com/cover.jpg'), false);
});

test('Apple Music editorialVideo HTML and M3U8 MP4 parsing work cleanly', () => {
  const html = `<html><head><script id="serialized-server-data" type="application/json">${JSON.stringify({
    data: {
      editorialVideo: {
        motionDetailTall: { video: 'https://mvod.itunes.apple.com/tall/master.m3u8' },
        motionDetailSquare: { video: 'https://mvod.itunes.apple.com/square/master.m3u8' },
      },
    },
  })}</script></head></html>`;
  assert.deepEqual(extractEditorialVideosFromHtml(html), {
    tall: 'https://mvod.itunes.apple.com/tall/master.m3u8',
    square: 'https://mvod.itunes.apple.com/square/master.m3u8',
  });

  const m3u8 = [
    '#EXTM3U',
    '#EXT-X-STREAM-INF:BANDWIDTH=1200000',
    'low.mp4',
    '#EXT-X-STREAM-INF:BANDWIDTH=4500000',
    'high.mp4',
  ].join('\n');
  assert.equal(
    extractMp4FromM3u8(m3u8, 'https://mvod.itunes.apple.com/video/master.m3u8'),
    'https://mvod.itunes.apple.com/video/high.mp4'
  );
});

test('palette extraction and color interpolation return 4 valid ambient colors', () => {
  const pixels = new Uint8ClampedArray([
    220, 40, 80, 255,
    220, 40, 80, 255,
    30, 120, 210, 255,
    40, 190, 160, 255,
    180, 90, 220, 255,
  ]);
  const palette = extractPaletteFromPixels(pixels);
  assert.equal(palette.length, 4);
  for (const color of palette) {
    assert.equal(color.length, 3);
    assert.ok(color.every((ch) => ch >= 0 && ch <= 255));
  }
  const fallback = fallbackPaletteFromKey('track-1');
  assert.equal(fallback.length, 4);
  assert.deepEqual(lerpColor([0, 100, 200], [100, 200, 0], 0.5), [50, 150, 100]);
  assert.equal(rgbToCss([10, 20, 30], 0.5), 'rgba(10, 20, 30, 0.500)');
});
