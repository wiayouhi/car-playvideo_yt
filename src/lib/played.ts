// ประวัติเพลงที่เลือกเอง เก็บในเครื่องของแต่ละคน
type Item = { videoId: string };
type Rec<T> = { item: T; n: number; at: number };
const read = <T,>(): Record<string, Rec<T>> => {
  try { return JSON.parse(localStorage.getItem('played') || '{}'); } catch { return {}; }
};
export function recordPlayed<T extends Item>(item: T) {
  const all = read<T>();
  all[item.videoId] = { item, n: (all[item.videoId]?.n || 0) + 1, at: Date.now() };
  const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 300);
  try { localStorage.setItem('played', JSON.stringify(Object.fromEntries(keep))); } catch {}
}
export const MY_CATEGORIES = [
  { id: 'my-again', label: 'ฟังต่อ' },
  { id: 'my-fav', label: 'รายการโปรด' },
  { id: 'my-forgotten', label: 'เพลงถูกลืม' },
];
export function myFeed<T>(id: string): T[] {
  let list = Object.values(read<T>());
  if (id === 'my-fav') list = list.filter((r) => r.n >= 2).sort((a, b) => b.n - a.n);
  else if (id === 'my-forgotten') list = list.filter((r) => Date.now() - r.at > 14 * 864e5).sort((a, b) => a.at - b.at);
  else list.sort((a, b) => b.at - a.at);
  return list.slice(0, 60).map((r) => r.item);
}
export const isFrequent = (videoId: string) => (read()[videoId]?.n || 0) >= 2;
// คำตั้งต้นของฟีด: ศิลปินที่เพิ่มบ่อย แล้วตามด้วยคำค้นล่าสุด
export function tasteSeeds(recent: string[]) {
  const score: Record<string, number> = {};
  Object.values(read<{ videoId: string; channelTitle?: string }>()).forEach((r) => {
    const a = (r.item.channelTitle || '').replace(/- Topic|official|VEVO/gi, '').trim();
    if (a) score[a] = (score[a] || 0) + r.n;
  });
  const top = Object.entries(score).sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]);
  return [...new Set([...top, ...recent.slice(0, 2)])].slice(0, 4);
}
