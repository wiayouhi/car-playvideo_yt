export type LyricPart = { text: string; start: number; end: number };
export type LyricBack = { text: string; parts: LyricPart[]; start: number; end: number };

export type LyricLine = {
  at: number;
  end: number;
  main: string;
  back: string;
  mainParts: LyricPart[];
  backParts: LyricPart[];
  backGroups: LyricBack[];
  side: '' | 'right';
  tr?: string; // คำแปลที่มากับไฟล์เนื้อ (หลัง ^)
};

const timestamp = (minutes: string, seconds: string) => Number(minutes) * 60 + Number(seconds);

type Fragment = { text: string; start: number; end: number; marked: boolean };

function splitTimedText(raw: string, at: number, end: number): Fragment[] | null {
  const marks = [...raw.matchAll(/<(\d+):(\d+(?:\.\d+)?)>/g)];
  if (!marks.length) return null;

  const times = marks.map((m) => timestamp(m[1], m[2]));
  if (times.some((t, i) => !Number.isFinite(t) || t < at - 0.1 || t > end + 0.1 || (i > 0 && t < times[i - 1]))) return null;

  const fragments: Fragment[] = [];
  const prefix = raw.slice(0, marks[0].index);
  if (prefix) fragments.push({ text: prefix, start: at, end: times[0], marked: false });
  marks.forEach((mark, i) => {
    const from = (mark.index ?? 0) + mark[0].length;
    const to = i + 1 < marks.length ? marks[i + 1].index : raw.length;
    fragments.push({ text: raw.slice(from, to), start: times[i], end: times[i + 1] ?? end, marked: true });
  });

  // A lone start marker cannot establish word durations without a closing marker.
  const hasClosingMark = marks.length > 1 && !fragments.at(-1)?.text.trim();
  const timedTextCount = fragments.filter((f) => f.marked && f.text.trim() && f.end > f.start).length;
  return timedTextCount >= 2 || (timedTextCount === 1 && hasClosingMark) ? fragments : null;
}

function separateVoices(fragments: Fragment[]) {
  const main: LyricPart[] = [];
  const groups: LyricPart[][] = [];
  let depth = 0;
  let cut = false; // หลังเครื่องหมาย ^ คือคำแปลที่ไฟล์เนื้อแปะมา เก็บแยกจากเนื้อร้อง
  let tr = '';
  for (const fragment of fragments) {
    let buffer = '';
    const flush = () => {
      if (buffer) (depth ? groups[groups.length - 1] : main).push({ text: buffer, start: fragment.start, end: fragment.end });
      buffer = '';
    };
    for (const char of fragment.text) {
      if (char === '(' || char === '（') {
        flush();
        if (cut) tr += ' ';
        cut = false;
        if (!depth) groups.push([]);
        depth++;
      } else if ((char === ')' || char === '）') && depth) {
        flush();
        cut = false;
        depth--;
      } else if (char === '^') {
        cut = true;
      } else if (cut) {
        tr += char;
      } else {
        buffer += char;
      }
    }
    flush();
  }
  return { main, groups, tr: tr.replace(/\s+/g, ' ').trim() };
}

function makeLine(at: number, end: number, plain: string, timed: Fragment[] | null, side: LyricLine['side']): LyricLine {
  const voices = separateVoices(timed ?? [{ text: plain, start: at, end, marked: false }]);
  const backGroups = voices.groups.flatMap((parts): LyricBack[] => {
    const meaningful = parts.filter((p) => p.text.trim());
    const text = parts.map((p) => p.text).join('').trim();
    return meaningful.length ? [{
      text, parts: timed ? parts : [], start: meaningful[0].start, end: meaningful[meaningful.length - 1].end,
    }] : [];
  });
  return {
    at, end, side,
    tr: voices.tr || undefined,
    main: voices.main.map((p) => p.text).join('').trim(),
    back: backGroups.map((g) => g.text).join(' '),
    mainParts: timed ? voices.main : [],
    backParts: backGroups.flatMap((g) => g.parts),
    backGroups,
  };
}

export function parseLyrics(synced: string): LyricLine[] {
  const offset = Number(synced.match(/\[offset:([+-]?\d+)\]/i)?.[1] || 0) / 1000;
  const entries: { at: number; raw: string }[] = [];
  for (const row of synced.split(/\r?\n/)) {
    const stamps = [...row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length || stamps[0].index !== 0) continue;
    let prefixEnd = 0;
    const leading: typeof stamps = [];
    for (const stamp of stamps) {
      if (stamp.index !== prefixEnd) break;
      leading.push(stamp);
      prefixEnd += stamp[0].length;
    }
    const raw = row.slice(prefixEnd);
    for (const stamp of leading) entries.push({ at: Math.max(0, timestamp(stamp[1], stamp[2]) - offset), raw });
  }
  entries.sort((a, b) => a.at - b.at);

  let voice: LyricLine['side'] = ''; // คนร้องคนเดิมจนกว่าจะมีป้ายใหม่
  return entries.filter(({ raw }) => !/^\s*\^+\s*$/.test(raw)).map(({ at, raw }, i, list) => {
    const next = list.slice(i + 1).find((entry) => entry.at > at);
    const lastMark = [...raw.matchAll(/<(\d+):(\d+(?:\.\d+)?)>/g)].at(-1);
    const lastTime = lastMark ? Math.max(0, timestamp(lastMark[1], lastMark[2]) - offset) : at;
    const end = next?.at ?? Math.max(at + 6, lastTime + 2);
    const cleanRaw = raw.replace(/^(\s*(?:<\d+:\d+(?:\.\d+)?>\s*)*)(ผู้ชาย|ผู้หญิง|ชาย|หญิง|ช|ญ|male|female|M|F|A|B|v1|v2)\s*[:：]\s*/i, '$1');
    const side = /^(?:\s*(?:<\d+:\d+(?:\.\d+)?>\s*)*)(ผู้หญิง|หญิง|ญ|female|F|B|v2)\s*[:：]/i.test(raw) ? 'right' : '';
    if (cleanRaw !== raw) voice = side as LyricLine['side'];
    // Enhanced LRC timestamps are absolute and share the line's offset.
    const shifted = cleanRaw.replace(/<(\d+):(\d+(?:\.\d+)?)>/g, (_, m: string, s: string) => {
      const time = Math.max(0, timestamp(m, s) - offset);
      return `<0:${time.toFixed(3)}>`;
    });
    const timed = splitTimedText(shifted, at, end);
    const plain = cleanRaw.replace(/<\d+:\d+(?:\.\d+)?>/g, '');
    return makeLine(at, end, plain, timed, voice);
  });
}

type FileWord = { text?: unknown; start_ms?: unknown; end_ms?: unknown };
type FileLine = FileWord & { words?: unknown };

export function parseLyricsFile(file: unknown): LyricLine[] {
  if (!file || typeof file !== 'object' || !('lines' in file) || !Array.isArray(file.lines)) return [];
  const source = (file.lines as FileLine[])
    .filter((line) => line && typeof line.text === 'string' && typeof line.start_ms === 'number' &&
      Number.isFinite(line.start_ms) && line.start_ms >= 0 && !/^\s*\^+\s*$/.test(String(line.text)))
    .sort((a, b) => Number(a.start_ms) - Number(b.start_ms));
  let voice: LyricLine['side'] = '';
  return source.map((line, index) => {
    const at = Number(line.start_ms) / 1000;
    const nextLine = source.slice(index + 1).find((entry) => Number(entry.start_ms) > Number(line.start_ms));
    const next = nextLine ? Number(nextLine.start_ms) / 1000 : at + 6;
    const wordEnd = Array.isArray(line.words) ? (line.words as FileWord[]).reduce((max, word) =>
      word && typeof word.end_ms === 'number' && Number.isFinite(word.end_ms) ? Math.max(max, word.end_ms / 1000) : max, at) : at;
    const end = typeof line.end_ms === 'number' && Number.isFinite(line.end_ms) && line.end_ms > Number(line.start_ms)
      ? line.end_ms / 1000 : Math.max(next, wordEnd);
    const text = String(line.text);
    const speaker = text.match(/^(ผู้ชาย|ผู้หญิง|ชาย|หญิง|ช|ญ|male|female|M|F|A|B|v1|v2)\s*[:：]\s*/i);
    if (speaker) voice = /หญิง|ญ|^f|^b$|v2/i.test(speaker[1]) ? 'right' : '';
    const plain = speaker ? text.slice(speaker[0].length) : text;
    let timed: Fragment[] | null = null;
    if (Array.isArray(line.words) && line.words.length) {
      const words = line.words as FileWord[];
      if (words.every((w) => w && typeof w.text === 'string' && typeof w.start_ms === 'number' &&
        Number.isFinite(w.start_ms) && w.start_ms >= 0) &&
        words.map((w) => String(w.text)).join('').trim() === text.trim()) {
        let skip = speaker?.[0].length ?? 0;
        const parts = words.map((w, i): Fragment => {
          const start = Number(w.start_ms) / 1000;
          const nextStart = i + 1 < words.length ? Number(words[i + 1].start_ms) / 1000 : end;
          const finish = typeof w.end_ms === 'number' && Number.isFinite(w.end_ms) ? w.end_ms / 1000 : nextStart;
          const raw = String(w.text);
          const remove = Math.min(skip, raw.length);
          skip -= remove;
          return { text: raw.slice(remove), start, end: finish, marked: true };
        });
        if (parts.every((w, i) => w.start >= at - 0.1 && w.end > w.start && w.end <= end + 0.1 &&
          (i === 0 || w.start >= parts[i - 1].start))) timed = parts;
      }
    }
    return makeLine(at, end, plain, timed, voice);
  });
}

export function lyricIndexAt(lines: LyricLine[], time: number): number {
  let low = 0;
  let high = lines.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (lines[mid].at <= time) {
      found = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  return found;
}

export function wordProgress(time: number, start: number, end: number): number {
  if (time < start) return 0;
  if (end <= start || time >= end) return 100;
  return Math.max(0, Math.min(100, ((time - start) / (end - start)) * 100));
}

// Insert "no vocals" rows (three dots) for the intro and long instrumental breaks.
export function withGaps(lines: LyricLine[]): LyricLine[] {
  const gap = (at: number, end: number): LyricLine => ({ at, end, main: '', back: '', mainParts: [], backParts: [], backGroups: [], side: '' });
  const out: LyricLine[] = lines[0]?.at > 4 ? [gap(0, lines[0].at)] : [];
  lines.forEach((line, i) => {
    const next = lines[i + 1];
    const sung = Math.max(0, ...line.mainParts.map((p) => p.end), ...line.backParts.map((p) => p.end));
    if (next && sung && next.at - sung > 5 && (line.main || line.back)) out.push({ ...line, end: sung }, gap(sung, next.at));
    else out.push(line);
  });
  return out;
}

export function cleanSongTitle(value: string): string {
  return value
    .replace(/[\[(【（][^\])】）]*(?:official|music video|lyric|audio|\bmv\b|เนื้อเพลง|เวอร์ชัน|feat\.?|ft\.?|prod\.?)[^\])】）]*[\])】）]/gi, '')
    .replace(/\s*(?:\bofficial\s*(?:music\s*)?(?:video|audio|lyrics?)|\b(?:music video|lyric video|lyrics|mv|4k|hd))\s*$/gi, '')
    .replace(/\s+(?:feat\.?|ft\.?)\s+[^-–—|]+$/gi, '')
    .trim();
}

export function normalizeMatchText(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
}

export function extractTrackSongName(rawTitle: string, channel = '') {
  const title = cleanSongTitle(rawTitle);
  const cleanChannel = channel.replace(/- Topic|official|VEVO/gi, '').trim();
  const pieces = title.split(/\s+[-–—|]\s+/).map(cleanSongTitle).filter(Boolean);
  const channelName = normalizeMatchText(cleanChannel);
  const reversed = pieces.length === 2 && Boolean(channelName) && normalizeMatchText(pieces[1]) === channelName;
  const song = pieces.length > 1 ? (reversed ? pieces[0] : pieces[pieces.length - 1]) : title;
  const artist = pieces.length > 1 ? (reversed ? pieces[1] : pieces[0]) : cleanChannel;
  return { title, channel: cleanChannel, song, artist, pieces, reversed };
}

function findTitleRanges(text: string, songTitle: string): [number, number][] {
  const target = normalizeMatchText(cleanSongTitle(songTitle));
  if (target.length < 2 || !text) return [];

  let norm = '';
  const charStarts: number[] = [];
  const charEnds: number[] = [];
  for (const match of text.matchAll(/[\p{L}\p{M}\p{N}]/gu)) {
    const idx = match.index ?? 0;
    const raw = match[0];
    const normalized = raw.normalize('NFKC').toLocaleLowerCase();
    for (const ch of normalized) {
      if (!/[\p{L}\p{M}\p{N}]/u.test(ch)) continue;
      norm += ch;
      charStarts.push(idx);
      charEnds.push(idx + raw.length);
    }
  }
  if (norm.length < target.length) return [];

  const asciiOnly = /^[a-z0-9]+$/i.test(target);
  const ranges: [number, number][] = [];
  let cursor = 0;
  while (cursor <= norm.length - target.length) {
    const found = norm.indexOf(target, cursor);
    if (found === -1) break;
    const rawStart = charStarts[found];
    const rawEnd = charEnds[found + target.length - 1];
    let ok = true;
    if (asciiOnly) {
      const before = rawStart > 0 ? text[rawStart - 1] : '';
      const after = rawEnd < text.length ? text[rawEnd] : '';
      if ((before && /[\p{L}\p{N}]/u.test(before)) || (after && /[\p{L}\p{N}]/u.test(after))) ok = false;
    }
    if (ok) {
      ranges.push([rawStart, rawEnd]);
      cursor = found + target.length;
    } else {
      cursor = found + 1;
    }
  }
  return ranges;
}

export function computeTitleWordFlags(parts: LyricPart[], songTitle: string): boolean[] {
  const flags = parts.map(() => false);
  if (!parts.length || !songTitle) return flags;
  let joined = '';
  const spans: [number, number][] = [];
  for (const part of parts) {
    const start = joined.length;
    joined += part.text;
    spans.push([start, joined.length]);
  }
  const ranges = findTitleRanges(joined, songTitle);
  if (!ranges.length) return flags;
  for (let i = 0; i < parts.length; i++) {
    const raw = parts[i].text;
    const leading = raw.length - raw.trimStart().length;
    const trailing = raw.length - raw.trimEnd().length;
    const s = spans[i][0] + leading;
    const e = spans[i][1] - trailing;
    if (e <= s) continue;
    flags[i] = ranges.some(([rs, re]) => s < re && e > rs);
  }
  return flags;
}

export function splitTextByTitle(text: string, songTitle: string): { text: string; isTitle: boolean }[] {
  const ranges = findTitleRanges(text, songTitle);
  if (!ranges.length) return text ? [{ text, isTitle: false }] : [];
  const out: { text: string; isTitle: boolean }[] = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) out.push({ text: text.slice(cursor, start), isTitle: false });
    out.push({ text: text.slice(start, end), isTitle: true });
    cursor = end;
  }
  if (cursor < text.length) out.push({ text: text.slice(cursor), isTitle: false });
  return out;
}

export function lineSungEnd(line: LyricLine): number {
  const mainEnd = line.mainParts.length ? Math.max(...line.mainParts.map((p) => p.end)) : 0;
  const backEnd = line.backParts.length ? Math.max(...line.backParts.map((p) => p.end)) : 0;
  const timed = Math.max(mainEnd, backEnd);
  return timed > line.at ? Math.min(line.end, timed) : line.end;
}

/**
 * Determine which row should sit in the reading position.
 * During short pauses, completed lines, or right before a break finishes,
 * advance the target to the upcoming vocal line so it slides into place early.
 */
export function computeLyricFocusIndex(lines: LyricLine[], currentIndex: number, time: number): number {
  if (!lines.length) return -1;

  const nextVocalAfter = (from: number) => {
    for (let i = from + 1; i < lines.length; i++) {
      if (lines[i].main || lines[i].back) return i;
    }
    return -1;
  };

  if (currentIndex < 0) {
    const firstVocal = nextVocalAfter(-1);
    if (firstVocal >= 0 && lines[firstVocal].at - time <= 1.1) return firstVocal;
    return -1;
  }

  const cur = lines[currentIndex];
  const isGap = !cur.main && !cur.back;
  const nextVocal = nextVocalAfter(currentIndex);
  if (nextVocal < 0) return currentIndex;

  if (isGap) {
    const gapDuration = cur.end - cur.at;
    const leadIn = cur.end - time;
    if (gapDuration < 2.5 || leadIn <= 0.85) return nextVocal;
    return currentIndex;
  }

  const sungEnd = lineSungEnd(cur);
  const gapToNext = lines[nextVocal].at - sungEnd;
  const timeToNext = lines[nextVocal].at - time;

  // When a line has finished singing during a brief breath/pause, move the next line up to wait.
  if (time >= sungEnd - 0.08 && gapToNext > 0.12 && gapToNext <= 4.5 && timeToNext <= 3.6) {
    return nextVocal;
  }
  // Right before the next line begins (even if a line held nearly to the boundary), glide early.
  if (time >= sungEnd - 0.08 && timeToNext > 0 && timeToNext <= 1.0) {
    return nextVocal;
  }
  return currentIndex;
}

// เนื้อเพลงที่ไม่มีเวลารายคำของเสียงประสาน: ประมาณช่วงร้องจากความยาวตัวอักษร แล้วแบ่งให้แต่ละคำ
export function estimateBackTiming(line: LyricLine, back: LyricBack): LyricBack {
  if (back.parts.length) return back;
  const mainLength = normalizeMatchText(line.main).length;
  const length = Math.max(1, normalizeMatchText(back.text).length);
  // ราว 0.16 วินาทีต่อตัวอักษรเป็นอย่างน้อย และไม่เกินความยาวบรรทัด
  const sung = Math.min(line.end - line.at, Math.max(2, (mainLength + length) * 0.16));
  const start = line.at + sung * (mainLength / (mainLength + length));
  const end = line.at + sung;
  const words: string[] = [];
  for (const { segment, isWordLike } of new Intl.Segmenter('th', { granularity: 'word' }).segment(back.text)) {
    if (isWordLike || !words.length) words.push(segment);
    else words[words.length - 1] += segment;
  }
  let at = start;
  const parts = words.map((text) => {
    const from = at;
    at += (end - start) * (normalizeMatchText(text).length / length);
    return { text, start: from, end: Math.min(end, at) };
  });
  return { ...back, parts, start, end };
}

// เสียงสะท้อน = เสียงประสานที่ร้องซ้ำคำของบรรทัดนี้หรือบรรทัดก่อนหน้า
export function isEchoBack(text: string, ...sources: string[]): boolean {
  const target = normalizeMatchText(text);
  return target.length >= 2 && sources.some((source) => normalizeMatchText(source).includes(target));
}

// คำที่ร้องซ้ำติดกัน เช่น "baby baby" คำหลังถือเป็นเสียงสะท้อน
export function repeatedWordFlags(parts: LyricPart[]): boolean[] {
  return parts.map((part, i) => {
    const word = normalizeMatchText(part.text);
    return i > 0 && word.length >= 2 && word === normalizeMatchText(parts[i - 1].text);
  });
}
