export type CanvasAspect = 'square' | 'portrait' | 'landscape';
export type CanvasMediaType = 'video' | 'image';
export type RgbColor = [number, number, number];

export type CanvasApiResponse = {
  artworkUrl: string;
  aspect: CanvasAspect;
  canvasUrl?: string;
  canvasType?: CanvasMediaType;
  canvasAspect?: CanvasAspect;
  squareVideoUrl?: string;
  portraitVideoUrl?: string;
  hlsUrl?: string;
  hlsAspect?: CanvasAspect;
  source?: 'artwork.boidu.dev' | 'apple-music' | 'itunes' | 'none';
  trackName?: string;
  artistName?: string;
};

export const DEFAULT_CANVAS_PALETTE: RgbColor[] = [
  [38, 46, 82],
  [72, 38, 86],
  [24, 66, 86],
  [22, 24, 38],
];

export function classifyCanvasAspect(width: number, height: number): CanvasAspect {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return 'landscape';
  }
  const ratio = width / height;
  if (ratio < 0.82) return 'portrait';
  if (ratio <= 1.22) return 'square';
  return 'landscape';
}

export function toHighResArtworkUrl(url: string, size = 1000): string {
  if (!url) return '';
  return url.replace(/\/\d+x\d+bb(\.[a-z0-9]+)(\?.*)?$/i, `/${size}x${size}bb$1$2`);
}

export function isHlsUrl(url: string): boolean {
  if (!url) return false;
  return /\.m3u8(?:[?#].*)?$/i.test(url);
}

export function isVideoUrl(url: string): boolean {
  if (!url) return false;
  return /\.(?:mp4|webm|mov|m4v|ogv|m3u8)(?:[?#].*)?$/i.test(url);
}

function isSafeHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function walkForEditorialVideo(node: unknown, out: { tall: string[]; square: string[] }, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 22) return;
  if (Array.isArray(node)) {
    for (const item of node) walkForEditorialVideo(item, out, depth + 1);
    return;
  }
  const record = node as Record<string, unknown>;
  for (const [key, value] of Object.entries(record)) {
    if (/motion.*tall|tall.*motion|3x4/i.test(key) && value && typeof value === 'object') {
      const video = (value as Record<string, unknown>).video;
      if (isSafeHttpsUrl(video)) out.tall.push(video);
    } else if (/motion.*square|square.*motion|1x1/i.test(key) && value && typeof value === 'object') {
      const video = (value as Record<string, unknown>).video;
      if (isSafeHttpsUrl(video)) out.square.push(video);
    }
    if (value && typeof value === 'object') {
      walkForEditorialVideo(value, out, depth + 1);
    }
  }
}

/**
 * Extract public Apple Music editorialVideo HLS URLs from an album page HTML.
 */
export function extractEditorialVideosFromHtml(html: string): { tall: string; square: string } {
  const found = { tall: [] as string[], square: [] as string[] };
  if (!html) return { tall: '', square: '' };

  const scriptMatch = html.match(/<script[^>]*id=["']serialized-server-data["'][^>]*>([\s\S]*?)<\/script>/i);
  if (scriptMatch?.[1]) {
    try {
      const parsed: unknown = JSON.parse(scriptMatch[1]);
      walkForEditorialVideo(parsed, found);
    } catch {
      // Fall back to direct URL scan below.
    }
  }

  if (!found.tall.length) {
    const tallMatch = html.match(/"motionDetailTall"\s*:\s*\{[^{}]*?"video"\s*:\s*"(https:[^"]+\.m3u8[^"]*)"/i)
      || html.match(/"(?:tallVideo|motionTallVideo3x4)"\s*:\s*\{[^{}]*?"video"\s*:\s*"(https:[^"]+\.m3u8[^"]*)"/i);
    if (tallMatch?.[1]) found.tall.push(tallMatch[1].replace(/\\\//g, '/'));
  }

  if (!found.square.length) {
    const sqMatch = html.match(/"motionDetailSquare"\s*:\s*\{[^{}]*?"video"\s*:\s*"(https:[^"]+\.m3u8[^"]*)"/i)
      || html.match(/"motionSquareVideo1x1"\s*:\s*\{[^{}]*?"video"\s*:\s*"(https:[^"]+\.m3u8[^"]*)"/i);
    if (sqMatch?.[1]) found.square.push(sqMatch[1].replace(/\\\//g, '/'));
  }

  return {
    tall: found.tall.find((u) => isSafeHttpsUrl(u)) || '',
    square: found.square.find((u) => isSafeHttpsUrl(u)) || '',
  };
}

/**
 * Pick the highest-bandwidth direct MP4 variant listed inside an HLS playlist, if present.
 */
export function extractMp4FromM3u8(playlistText: string, baseUrl: string): string {
  if (!playlistText) return '';
  const lines = playlistText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let bestBandwidth = -1;
  let pendingBandwidth = 0;
  let bestUrl = '';

  const resolve = (raw: string) => {
    try {
      const full = new URL(raw, baseUrl).toString();
      return isSafeHttpsUrl(full) ? full : '';
    } catch {
      return '';
    }
  };

  for (const line of lines) {
    if (line.startsWith('#EXT-X-STREAM-INF:')) {
      const bw = line.match(/BANDWIDTH=(\d+)/i);
      pendingBandwidth = bw ? Number(bw[1]) : 0;
      continue;
    }
    if (line.startsWith('#')) continue;
    if (/\.mp4(?:[?#].*)?$/i.test(line)) {
      const full = resolve(line);
      if (full && pendingBandwidth >= bestBandwidth) {
        bestBandwidth = pendingBandwidth;
        bestUrl = full;
      }
    }
    pendingBandwidth = 0;
  }

  return bestUrl;
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function tuneAmbientColor([r, g, b]: RgbColor): RgbColor {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const avg = (r + g + b) / 3;
  // Slightly enrich saturation and cap brightness so white lyrics always stay crisp.
  const boost = max - min > 12 ? 1.22 : 1;
  const nr = avg + (r - avg) * boost;
  const ng = avg + (g - avg) * boost;
  const nb = avg + (b - avg) * boost;
  const lum = 0.2126 * nr + 0.7152 * ng + 0.0722 * nb;
  const scale = lum > 118 ? 118 / lum : lum < 28 ? 1.35 : 1;
  return [clampByte(nr * scale), clampByte(ng * scale), clampByte(nb * scale)];
}

export function extractPaletteFromPixels(data: Uint8ClampedArray | number[]): RgbColor[] {
  const buckets = new Map<number, { count: number; r: number; g: number; b: number; sat: number }>();
  for (let i = 0; i + 3 < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 128) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const lum = (r + g + b) / 3;
    if (lum < 14 || lum > 246) continue;
    const sat = max > 0 ? (max - min) / max : 0;
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const entry = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0, sat: 0 };
    entry.count += 1;
    entry.r += r;
    entry.g += g;
    entry.b += b;
    entry.sat += sat;
    buckets.set(key, entry);
  }

  const ranked = [...buckets.values()]
    .map((entry) => {
      const avgSat = entry.sat / entry.count;
      return {
        color: [entry.r / entry.count, entry.g / entry.count, entry.b / entry.count] as RgbColor,
        score: entry.count * (0.45 + avgSat * 1.9),
      };
    })
    .sort((a, b) => b.score - a.score);

  const chosen: RgbColor[] = [];
  for (const item of ranked) {
    if (chosen.length >= 4) break;
    const farEnough = chosen.every((c) => {
      const dr = c[0] - item.color[0];
      const dg = c[1] - item.color[1];
      const db = c[2] - item.color[2];
      return dr * dr + dg * dg + db * db > 2200;
    });
    if (farEnough || ranked.length <= 4) chosen.push(tuneAmbientColor(item.color));
  }

  if (!chosen.length) return DEFAULT_CANVAS_PALETTE.map((c) => [...c] as RgbColor);
  while (chosen.length < 4) {
    const base = chosen[chosen.length % chosen.length === 0 ? 0 : chosen.length - 1] ?? DEFAULT_CANVAS_PALETTE[chosen.length];
    const shift = chosen.length * 14;
    chosen.push(tuneAmbientColor([base[0] * 0.72 + shift, base[1] * 0.68 + 18, base[2] * 0.8 + 26 - shift * 0.4]));
  }
  return chosen;
}

export function fallbackPaletteFromKey(key: string): RgbColor[] {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hsl = (hDeg: number, s: number, l: number): RgbColor => {
    const h = ((hDeg % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    const [r, g, b] =
      h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x]
        : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return [clampByte((r + m) * 255), clampByte((g + m) * 255), clampByte((b + m) * 255)];
  };
  const baseHue = Math.abs(hash) % 360;
  return [
    hsl(baseHue, 0.42, 0.24),
    hsl(baseHue + 42, 0.38, 0.2),
    hsl(baseHue + 195, 0.35, 0.18),
    hsl(baseHue + 280, 0.3, 0.14),
  ];
}

export function lerpColor(from: RgbColor, to: RgbColor, t: number): RgbColor {
  const k = Math.max(0, Math.min(1, t));
  return [
    from[0] + (to[0] - from[0]) * k,
    from[1] + (to[1] - from[1]) * k,
    from[2] + (to[2] - from[2]) * k,
  ];
}

export function rgbToCss([r, g, b]: RgbColor, alpha = 1): string {
  return `rgba(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}
