// แยกนักร้องอัตโนมัติ: ยืมป้ายคนร้องจากเนื้อเพลงเวอร์ชันอื่นของเพลงเดียวกัน แล้วจับคู่ด้วยข้อความของบรรทัด
export type SideHints = Record<string, 'left' | 'right'>;

export const sideKey = (text: string) =>
  text.replace(/<[^>]*>/g, '').normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');

// "ช: ..." "F: ..." "v2: ..." หรือหัวท่อนแบบ "[Verse 1: ชื่อคนร้อง]"
const PREFIX = /^(ผู้ชาย|ผู้หญิง|ชาย|หญิง|ช|ญ|male|female|M|F|A|B|v1|v2)\s*[:：]\s*/i;
const SECTION = /^\[(?:verse|chorus|pre-chorus|post-chorus|bridge|intro|outro|hook|refrain|rap)[^\]:]*(?::\s*([^\]]+))?\]$/i;
const WOMAN = /^(ผู้หญิง|หญิง|ญ|female|f|b|v2)$/i;
const TOGETHER = /[&,+/]|\b(?:and|both|all)\b|พร้อม/i;

function hintsFrom(text: string): SideHints {
  const hints: SideHints = {};
  const singers: string[] = []; // ชื่อคนแรกชิดซ้าย คนที่สองชิดขวา
  let side: 'left' | 'right' | '' = '';
  let seenLeft = false;
  let seenRight = false;
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.replace(/^(\s*\[\d+:\d+(?:\.\d+)?\])+/, '').trim();
    const section = line.match(SECTION);
    if (section) {
      const name = section[1]?.trim().toLocaleLowerCase();
      if (!name) side = '';
      else if (TOGETHER.test(name)) side = 'left';
      else {
        if (!singers.includes(name)) singers.push(name);
        side = singers.indexOf(name) % 2 ? 'right' : 'left';
      }
      continue;
    }
    const prefix = line.match(PREFIX);
    if (prefix) {
      side = WOMAN.test(prefix[1]) ? 'right' : 'left';
      line = line.slice(prefix[0].length);
    }
    const key = sideKey(line);
    if (!key || !side) continue;
    hints[key] = side;
    if (side === 'right') seenRight = true;
    else seenLeft = true;
  }
  return seenLeft && seenRight ? hints : {};
}

// เลือกเวอร์ชันที่ป้ายตรงกับบรรทัดของเนื้อที่กำลังแสดงมากที่สุด
export function findSideHints(shown: string, others: string[]): SideHints {
  const keys = shown.split(/\r?\n/)
    .map((l) => sideKey(l.replace(/^(\s*\[[^\]]*\])+/, '').trim().replace(PREFIX, '')))
    .filter(Boolean);
  let best: SideHints = {};
  let score = 0;
  for (const text of others) {
    const hints = hintsFrom(text);
    const matched = keys.filter((k) => hints[k]).length;
    if (matched > score && matched >= keys.length * 0.4) { best = hints; score = matched; }
  }
  return best;
}
