// จับคู่ชื่อคลิป YouTube กับ "เพลงจริง" ใช้ร่วมกันโดย /api/canvas และ /api/lyrics
// ไฟล์นี้ไม่ import อะไร เพื่อให้ node --test โหลดได้ตรง ๆ

export type Guess = { song: string; artist: string };
export type ParsedTitle = {
  clean: string; // ชื่อคลิปที่ตัดคำโปรยออกแล้ว
  channel: string; // ว่างเมื่อเป็นช่องค่ายเพลง (ใช้ยืนยันศิลปินไม่ได้)
  guesses: Guess[]; // การอ่านชื่อคลิปแบบต่าง ๆ เรียงจากน่าจะใช่ที่สุด
  versions: string; // remix / live / acoustic ...
  isCover: boolean;
  isCompilation: boolean;
};
export type Candidate = { title: string; artist: string; duration?: number };
export type ArtistCheck = 'same' | 'unknown' | 'other-script' | 'different';
export type Match = { artist: ArtistCheck; title: string; durationClose: boolean; score: number };

const NOISE = /offici?a?l|music\s*video|(?<![a-z])(?:m\/?v|lyrics?|audio|video|visuali[sz]er|teaser|trailer|performance|karaoke|version|ver\.|4k|8k|hd|hq|full\s*(?:mv|song)|cover|ost|prod|feat|ft|color\s*coded|sub\s*thai|thai\s*sub)(?![a-z])|o\.s\.t|เนื้อเพลง|เนื้อร้อง|คาราโอเกะ|ซับไทย|แปลไทย|คำแปล|เวอร?์?ชั่?น|คัฟเวอร์|โคฟเวอร์|เพลงประกอบ|ประกอบ(?:ละคร|ซีรี|ภาพยนตร์)/i;
const BRACKET = /[[(（【{〔]([^[\]()（）【】{}〔〕]*)[\])）】}〕]/g;
const OST = /\s*(?:(?<![a-z])(?:ost(?![a-z])\.?|o\.s\.t\.?)|เพลงประกอบ|ประกอบ(?:ละคร|ซีรี|ภาพยนตร์))[^|｜\-–—「」『』《》“”"()[\]【】]*/gi;
const HEAD = /^\s*(?:(?:offici?a?l\s+)?(?:m\/?v|lyric\s*video|lyrics|audio)\s*[|｜:：\-–—]|offici?a?l\s+(?:m\/?v|music\s+video|video|audio)\s*[|｜:：\-–—]?|m\/?v\s|เนื้อเพลง|คาราโอเกะ|เพลง\s)\s*/i;
const TAIL = /(?:^|\s|[|｜:：\-–—])\s*(?:offici?a?l(?:\s*(?:music\s*)?(?:video|audio|mv|m\/v|lyrics?(?:\s*video)?|visuali[sz]er))?|music\s*video|lyrics?\s*video|lyrics|m\/?v|4k|hd)\s*$/i;
const THAI_TAIL = /\s*(?:เนื้อเพลง|คาราโอเกะ)\s*$/;
const CREDIT_TAIL = /\s+(?:prod\.?(?:\s*by)?|cover(?:ed)?\s*by)\s+[^|｜\-–—]*$/i;
const FEAT_TAIL = /\s+(?:feat\.?|ft\.?|featuring)\s.*$/i;
const EDGES = /^[\s|｜:：\-–—,_]+|[\s|｜:：\-–—,_]+$/g;
const SEPARATOR = /\s+[-–—]+\s*|\s*[-–—]+\s+|\s*[|｜]+\s*|\s+\/\/?\s+|\s+[:：]\s+/;
const QUOTED = /[「『《“"]\s*([^「」『』《》“”"]{1,80}?)\s*[」』》”"]/;
// วงเล็บที่เป็นคำขยาย เช่น "โต๊ะริม (Melt)" แต่ไม่ใช่ "ซ่อน(ไม่)หา"
const ANNOTATION = /(?<=^|\s)[[(（【「『]([^[\]()（）【】「」『』]*)[\])）】」』]/g;
const VERSION_ONLY = /^(?:remix|live|acoustic|instrumental|inst|karaoke|original|demo|sped up|slowed|อะคูสติก|รีมิกซ์)?(?: ?version| ?ver)?$/;
const LABEL = /record|music|entertainment|studio|channel|production|network|เรคคอร์ด|แกรมมี่|grammy|genie|rsiam|อาร์สยาม|what ?the ?duck|smallroom|love ?is|boxx|muzik ?move|spicy ?disc|warner|sony|universal|believe|gmm|thailand/i;
const THAI = /\p{Script=Thai}/u;
const SCRIPTS = [THAI, /\p{Script=Latin}/u, /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u, /\p{Script=Hangul}/u];

export function spaced(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f\u200B-\u200D\uFEFF'’]/g, '').normalize('NFC')
    .replace(/\u0E4D([\u0E48-\u0E4B]?)\u0E32/g, '$1\u0E33') // สระอำ
    .replace(/เเ/g, 'แ')
    .replace(/(?<=[\u0E00-\u0E7F])[()](?=[\u0E00-\u0E7F])/g, '') // "ซ่อน(ไม่)หา" เป็นคำเดียว
    .toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

export const fold = (value: string) => spaced(value).replace(/ /g, '');
const key = (value: string) => value.replace(/ /g, '');
// ต้องตรงเป็นคำ ๆ: "รัก" ไม่ถือว่าอยู่ใน "รักเธอ"
const contains = (hay: string, needle: string) => key(needle).length >= 2 && ` ${hay} `.includes(` ${needle} `);

export function stripNoise(value: string): string {
  const drop = (whole: string, inner: string) => (NOISE.test(inner) ? ' ' : whole);
  let text = value.normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, ' ')
    .replace(/#[^\s#|]+/g, ' ')
    .replace(BRACKET, drop).replace(BRACKET, drop)
    .replace(OST, ' ')
    .replace(HEAD, '')
    .replace(/\s+/g, ' ');
  for (let before = ''; before !== text;) {
    before = text;
    text = text.replace(EDGES, '').replace(TAIL, '').replace(THAI_TAIL, '').replace(CREDIT_TAIL, '');
  }
  return text;
}

type Variants = { main: string[]; alt: string[] };

function variants(raw: string): Variants {
  const main = new Set<string>();
  const alt = new Set<string>();
  const add = (set: Set<string>, value: string) => {
    const text = spaced(value);
    if (key(text).length >= 2 && !VERSION_ONLY.test(text)) set.add(text);
  };
  const base = raw.replace(FEAT_TAIL, '');
  const outside = base.replace(ANNOTATION, ' ');
  [raw, base, outside].forEach((v) => add(main, v));
  for (const match of base.matchAll(ANNOTATION)) add(alt, match[1]);
  // ชื่อสองภาษาในบรรทัดเดียว
  const thai = outside.match(/[\u0E00-\u0E7F]+/g)?.join(' ') ?? '';
  const latin = outside.replace(/[\u0E00-\u0E7F]+/g, ' ');
  if (thai && /\p{Script=Latin}{2}/u.test(latin)) {
    add(alt, thai);
    add(alt, latin);
  }
  return { main: [...main], alt: [...alt] };
}

/** ชื่อเพลงทุกแบบที่ควรลองค้น เรียงแกนชื่อสั้นก่อน */
export function titleNames(title: string): string[] {
  const { main, alt } = variants(title);
  return [...new Set([...main.sort((a, b) => a.length - b.length), ...alt])];
}

function sameTitle(a: Variants, b: Variants): boolean {
  const meets = (x: string[], y: string[]) => x.some((i) => y.some((j) => key(i) === key(j)));
  return meets(a.main, [...b.main, ...b.alt]) || meets(a.alt, b.main);
}

export const sameSongName = (a: string, b: string) => sameTitle(variants(a), variants(b));

function artistNames(raw: string): string[] {
  const parts = [raw, ...raw.split(/\s*(?:,|&|\+|\/|、|，)\s*|\s+(?:x|feat\.?|ft\.?|featuring|with|และ)\s+/i)];
  return [...new Set(parts.flatMap((part) => {
    const { main, alt } = variants(part);
    return [...main, ...alt];
  }))];
}

function sameArtist(a: string, b: string): boolean {
  if (key(a) === key(b)) return key(a).length > 0;
  return Math.min(key(a).length, key(b).length) >= 3 && (contains(a, b) || contains(b, a));
}

const versionsOf = (value: string) =>
  (value.match(/(?<![a-z])(?:remix|live|acoustic|instrumental|karaoke|sped\s*up|slowed)(?![a-z])|อะคูสติก|รีมิกซ์/gi) ?? [])
    .map((word) => word.toLowerCase()).sort().join();

export function parseTitle(rawTitle: string, rawChannel = '', duration = 0): ParsedTitle {
  const isTopic = /-\s*topic\s*$/i.test(rawChannel);
  const name = rawChannel
    .replace(/\s*-\s*topic\s*$|vevo\s*$|offici?a?l(?:\s*(?:channel|music))?|ออฟฟิเชียล/gi, ' ')
    .replace(/\s+/g, ' ').trim();
  const channel = isTopic || !LABEL.test(name) ? name : '';
  const clean = stripNoise(rawTitle) || rawTitle.trim();

  const guesses: Guess[] = [];
  const add = (song: string, artist: string) => {
    const s = song.replace(FEAT_TAIL, '').replace(EDGES, '');
    const a = artist.replace(EDGES, '');
    if (fold(s) && !guesses.some((g) => fold(g.song) === fold(s) && fold(g.artist) === fold(a))) guesses.push({ song: s, artist: a });
  };

  const quoted = clean.match(QUOTED);
  if (quoted) add(quoted[1], clean.replace(quoted[0], ' ').split(SEPARATOR).find((p) => fold(p)) || channel);

  const pieces = clean.split(SEPARATOR).map((p) => p.replace(EDGES, '')).filter((p) => fold(p));
  if (pieces.length > 1) {
    const [a, b] = pieces;
    const isChannel = (piece: string) => Boolean(channel) && sameArtist(spaced(piece), spaced(channel));
    if (isChannel(a)) add(b, a);
    else if (isChannel(b)) add(a, b);
    // มีชิ้นเดียวที่เป็นภาษาไทย ชิ้นนั้นมักเป็นชื่อเพลง
    else if (THAI.test(a) && !THAI.test(b)) add(a, b);
    add(b, a);
    add(a, b);
  } else {
    const only = pieces[0] || clean;
    add(only, channel);
    // "ชื่อเพลง ARTIST" ที่ไม่มีขีดคั่น
    const thai = only.match(/[\u0E00-\u0E7F]+/g)?.join(' ') ?? '';
    const latin = only.replace(/[\u0E00-\u0E7F]+/g, ' ').trim();
    if (thai && /\p{Script=Latin}{2}/u.test(latin)) add(thai, latin);
  }
  if (!guesses.length) guesses.push({ song: rawTitle.trim(), artist: channel });

  return {
    clean,
    channel,
    guesses,
    versions: versionsOf(rawTitle),
    isCover: /(?<![a-z])cover(?![a-z])(?!\s*art)|คัฟเวอร์|โคฟเวอร์/i.test(rawTitle),
    isCompilation: duration > 900 || /รวมเพลง|รวมฮิต|เพลงรวม|ฟังต่อเนื่อง|playlist|non[\s-]?stop/i.test(rawTitle),
  };
}

const RANK: Record<ArtistCheck, number> = { same: 3, unknown: 2, 'other-script': 1, different: 0 };
const BASE_SCORE: Record<ArtistCheck, number> = { same: 100, unknown: 60, 'other-script': 50, different: 20 };

/** คืน null เมื่อไม่ใช่เพลงเดียวกัน */
export function matchSong(parsed: ParsedTitle, candidate: Candidate, duration = 0): Match | null {
  const artists = artistNames(candidate.artist);
  let title = stripNoise(candidate.title) || candidate.title;
  // บางรายการในคลังตั้งชื่อเพลงเป็น "ศิลปิน - เพลง"
  const halves = title.split(SEPARATOR);
  if (halves.length === 2) {
    const at = halves.findIndex((half) => artists.some((a) => key(a) === fold(half)));
    if (at >= 0) title = halves[1 - at];
  }
  const found = variants(title);
  const channel = spaced(parsed.channel);
  const segments = parsed.clean.split(SEPARATOR).flatMap((piece) => {
    const { main, alt } = variants(piece);
    return [...main, ...alt];
  });

  const hits: { artist: ArtistCheck; title: string }[] = [];
  // 1) ชื่อเพลงและศิลปินอยู่ในชื่อคลิปทั้งคู่ ไม่ว่าลำดับไหน
  // ชื่อเพลงต้องเต็มท่อน: "Me" ไม่ถือว่าตรงกับ "Let Me Go"
  for (const song of found.main) {
    const named = (a: string) => segments.some((seg) => key(seg) !== key(song) && contains(seg, a)) ||
      (key(song) !== key(channel) && sameArtist(a, channel));
    const both = artists.some((a) => segments.some((seg) =>
      (key(seg) === key(song) && named(a)) || (contains(seg, a) && key(` ${seg} `.replace(` ${a} `, ' ')) === key(song))));
    if (both) hits.push({ artist: 'same', title: song });
  }
  // 2) อ่านชื่อคลิปเป็น เพลง/ศิลปิน แล้วชื่อเพลงตรงกัน
  for (const guess of parsed.guesses) {
    if (channel && parsed.guesses.length > 1 && fold(guess.song) === key(channel)) continue;
    if (!sameTitle(variants(guess.song), found)) continue;
    const hints = [...artistNames(guess.artist), ...artistNames(parsed.channel)];
    let check: ArtistCheck = 'different';
    if (artists.some((a) => hints.some((h) => sameArtist(a, h)))) check = 'same';
    else if (!hints.length) check = 'unknown';
    else if (!SCRIPTS.some((re) => re.test(candidate.artist) && re.test(hints.join(' ')))) check = 'other-script';
    hits.push({ artist: check, title: guess.song });
  }
  if (!hits.length) return null;
  const best = hits.reduce((a, b) => (RANK[b.artist] > RANK[a.artist] ? b : a));

  const gap = duration > 0 && candidate.duration ? Math.abs(duration - candidate.duration) : null;
  const durationClose = gap !== null && gap <= 4;
  const score = BASE_SCORE[best.artist] + (durationClose ? 15 : 0) - (gap !== null ? Math.min(10, gap / 10) : 0) -
    (versionsOf(candidate.title) === parsed.versions ? 0 : 12);
  return { ...best, durationClose, score };
}

function matches<T extends Candidate>(parsed: ParsedTitle, candidates: T[], duration: number) {
  return candidates
    .flatMap((item) => {
      const match = matchSong(parsed, item, duration);
      return match ? [{ item, match }] : [];
    })
    .sort((a, b) => b.match.score - a.match.score);
}

/** สำหรับปก/Canvas: ไม่มั่นใจให้คืน null แล้วใช้รูปของคลิปเอง ดีกว่าขึ้นปกเพลงอื่น */
export function pickArtworkMatch<T extends Candidate>(parsed: ParsedTitle, candidates: T[], duration = 0): T | null {
  const found = matches(parsed, candidates, duration);
  const same = found.find((f) => f.match.artist === 'same');
  if (same) return same.item;
  const timed = found.find((f) => f.match.artist !== 'different' && f.match.durationClose && fold(f.match.title).length >= 4);
  if (timed) return timed.item;
  // ไม่มีข้อมูลศิลปินเลย: รับเมื่อชื่อเพลงยาวพอ และมีศิลปินคนเดียวที่ใช้ชื่อนี้
  const unknown = found.filter((f) => f.match.artist === 'unknown');
  const oneArtist = new Set(unknown.map((f) => fold(f.item.artist))).size === 1;
  return oneArtist && fold(unknown[0].match.title).length >= 6 ? unknown[0].item : null;
}

/** สำหรับเนื้อเพลง: ยอมหลวมกว่าปก เพราะมีปุ่ม "หาเนื้อใหม่" ให้เปลี่ยน */
export function rankLyricsMatches<T extends Candidate>(parsed: ParsedTitle, candidates: T[], duration = 0) {
  return matches(parsed, candidates, duration).filter(({ match }) =>
    match.artist !== 'different' || parsed.isCover || match.durationClose || fold(match.title).length >= 10);
}
