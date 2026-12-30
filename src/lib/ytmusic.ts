export type MItem = { videoId?: string; browseId?: string; title: string; sub: string; thumbnail: string; duration?: string; artist?: boolean; by?: string; byId?: string };
export type Section = { title: string; items: MItem[]; more?: { browseId: string; params?: string } };
export type Page = { top?: MItem; header?: { title: string; sub: string; description: string; thumbnail: string }; sections: Section[]; more?: string };

/* eslint-disable @typescript-eslint/no-explicit-any */
import { limiter } from './limiter';

// คำค้นต่างกันจำนวนมากต้องเข้าคิว ไม่ยิงออกพร้อมกันทั้งหมด
const searchSlot = limiter(16, 500, 15000);
const text = (t: any): string => t?.simpleText || t?.runs?.map((r: any) => r.text).join('') || '';
function find(n: any, key: string): any {
  if (!n || typeof n !== 'object') return;
  if (n[key] !== undefined) return n[key];
  for (const v of Object.values(n)) { const hit = find(v, key); if (hit !== undefined) return hit; }
}
const thumb = (n: any): string => String(find(n, 'thumbnails')?.at(-1)?.url || '').replace(/=w\d+-h\d+/, '=w544-h544');

function item(node: any): MItem | null {
  const r = node.musicResponsiveListItemRenderer || node.musicTwoRowItemRenderer;
  if (!r) return null;
  const cols = r.flexColumns?.map((c: any) => text(c.musicResponsiveListItemFlexColumnRenderer?.text));
  const title = cols ? cols[0] : text(r.title);
  const sub: string = cols ? cols.slice(1).filter(Boolean).join(' • ') : text(r.subtitle);
  const browseId: string | undefined = r.navigationEndpoint?.browseEndpoint?.browseId;
  const videoId: string | undefined = browseId ? undefined : r.playlistItemData?.videoId || find(r, 'watchEndpoint')?.videoId;
  if (!title || (!browseId && !videoId)) return null;
  const runs: any[] = r.flexColumns ? r.flexColumns.slice(1).flatMap((c: any) => c.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []) : r.subtitle?.runs || [];
  const link = runs.find((x) => x.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('UC'));
  const by: string | undefined = link?.text || (videoId ? sub.split(' • ').find((x) => !['เพลง', 'วิดีโอ'].includes(x)) : undefined);
  return {
    by, byId: link?.navigationEndpoint.browseEndpoint.browseId,
    videoId, browseId, title, sub, artist: browseId?.startsWith('UC'),
    thumbnail: thumb(r) || (videoId ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : ''),
    duration: text(r.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text) || sub.match(/\b\d+(:\d\d)+\b/)?.[0],
  };
}

function collect(n: any, out: Section[], current?: Section) {
  if (!n || typeof n !== 'object') return;
  const it = item(n);
  if (it) {
    if (!current) { current = out.find((s) => !s.title) || { title: '', items: [] }; if (!out.includes(current)) out.push(current); }
    current.items.push(it);
    return;
  }
  const shelf = n.musicShelfRenderer || n.musicCarouselShelfRenderer || n.musicPlaylistShelfRenderer;
  if (shelf) {
    current = { title: text(shelf.title) || text(find(shelf.header, 'title')), items: [], more: n.musicCarouselShelfRenderer ? find(shelf.header, 'browseEndpoint') : undefined };
    out.push(current);
  }
  for (const v of Object.values(shelf || n)) collect(v, out, current);
}

async function call(endpoint: 'search' | 'browse' | 'next', body: object) {
  const res = await fetch(`https://music.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://music.youtube.com' },
    body: JSON.stringify({ context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20250101.01.00', hl: 'th', gl: 'TH' } }, ...body }),
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`ytmusic ${res.status}`);
  return res.json();
}

const P = 'AWoMEA4QChADEAQQCRAF';
const F = 'agwQDhAKEAMQBBAJEAU%3D';
const FILTERS: Record<string, string> = {
  songs: 'EgWKAQII' + P, videos: 'EgWKAQIQ' + P,
  albums: 'EgWKAQIY' + P, artists: 'EgWKAQIg' + P,
  featured: 'EgeKAQQoADgB' + F, community: 'EgeKAQQoAEAB' + F,
};

// ตัวตัดวงจร: ล้มติดกันหลายครั้งให้พักการเรียก 60 วินาที หน้าเว็บจะไปใช้ตัวค้นหาสำรองได้ทันที
let fails = 0;
let pausedUntil = 0;
async function guardedSearch(body: object) {
  if (Date.now() < pausedUntil) throw new Error('ytmusic paused');
  try {
    const data = await call('search', body);
    fails = 0;
    return data;
  } catch (err) {
    if (++fails >= 5) {
      pausedUntil = Date.now() + 60_000;
      console.warn('ytmusic: พักการเรียก 60 วินาที', String(err));
    }
    throw err;
  }
}

export async function musicSearch(query: string, tab: string): Promise<MItem[]> {
  if (!FILTERS[tab]) return [];
  const out: Section[] = [];
  collect(await searchSlot(() => guardedSearch({ query, params: FILTERS[tab] })), out);
  return out.flatMap((s) => s.items).filter((m) => (tab === 'songs' || tab === 'videos' ? m.videoId : tab === 'artists' ? m.artist : m.browseId && !m.artist));
}

export async function musicBrowse(browseId: string): Promise<Page> {
  const data = await call('browse', { browseId });
  const h = find(data, 'musicImmersiveHeaderRenderer') || find(data, 'musicResponsiveHeaderRenderer') || find(data, 'musicVisualHeaderRenderer');
  const sections: Section[] = [];
  collect(data.contents, sections);
  const subs = text(find(h, 'subscriberCountText'));
  const shelf = find(data.contents, 'musicShelfRenderer');
  const all: string | undefined = browseId.startsWith('UC') ? find(shelf?.bottomEndpoint || shelf?.title, 'browseId') : undefined;
  // เพลงยอดนิยม: หน้าศิลปินให้มาแค่ 5 เพลง จึงดึงจากรายการเต็มมาเติมเป็น 30
  const popular = sections.find((s) => !s.more && s.items.some((m) => m.videoId));
  if (all && popular) {
    popular.title = 'เพลงยอดนิยม';
    const full = await musicSongs(all).catch(() => null);
    if (full && full.items.length > popular.items.length) popular.items = full.items.slice(0, 30);
  }
  // เปิด "ดูทั้งหมด" ของแต่ละแถว เช่น อัลบั้ม ซิงเกิล วิดีโอ
  if (browseId.startsWith('UC')) await Promise.all(sections.filter((s) => s.more).map(async (s) => {
    const full = await browseAll(s.more!).catch(() => [] as MItem[]);
    if (full.length > s.items.length) s.items = full;
    delete s.more;
  }));
  const about = find(data.contents, 'musicDescriptionShelfRenderer');
  return {
    more: all,
    header: h && {
      title: text(h.title),
      sub: [text(h.monthlyListenerCount), subs && `ผู้ติดตาม ${subs}`, text(about?.subheader), text(h.subtitle), text(h.secondSubtitle)].filter(Boolean).join(' • '),
      description: text(about?.description) || text(find(h.description, 'description') || h.description),
      thumbnail: thumb(h),
    },
    sections: sections.filter((s) => s.items.length),
  };
}

async function browseAll(target: { browseId: string; params?: string }) {
  let data = await call('browse', { browseId: target.browseId, params: target.params });
  const items: MItem[] = [];
  for (let page = 0; page < 5; page++) {
    const out: Section[] = [];
    collect(data.contents || data.continuationContents || data.onResponseReceivedActions, out);
    items.push(...out.flatMap((s) => s.items));
    const token = find(data, 'continuationCommand')?.token || find(data, 'nextContinuationData')?.continuation;
    if (!token) break;
    data = await call('browse', { continuation: token });
  }
  return items;
}

export async function musicSongs(id: string, token?: string): Promise<{ items: MItem[]; next?: string }> {
  const data = await call('browse', token ? { continuation: token } : { browseId: id });
  const scope = token ? data : find(data, 'musicPlaylistShelfRenderer') || data;
  const out: Section[] = [];
  collect(scope, out);
  return { items: out.flatMap((s) => s.items).filter((m) => m.videoId), next: find(scope, 'continuationCommand')?.token || find(scope, 'nextContinuationData')?.continuation };
}

// คิวอัตโนมัติ (radio) ของ YouTube Music จากเพลงตั้งต้น
export async function musicRadio(videoId: string) {
  const data = await call('next', { videoId, playlistId: `RDAMVM${videoId}`, isAudioOnly: true });
  const out: { videoId: string; title: string; channelTitle: string; duration: string; thumbnail: string }[] = [];
  const walk = (n: any) => {
    if (!n || typeof n !== 'object') return;
    const r = n.playlistPanelVideoRenderer;
    if (r?.videoId) out.push({ videoId: r.videoId, title: text(r.title), channelTitle: text(r.longBylineText).split(' • ')[0], duration: text(r.lengthText), thumbnail: thumb(r) || `https://i.ytimg.com/vi/${r.videoId}/mqdefault.jpg` });
    else Object.values(n).forEach(walk);
  };
  walk(data);
  return out;
}
