'use client';
import { useCallback, useEffect, useState , useRef } from 'react';
import { ArrowLeft, Check, History, Play, Plus, Search, SkipForward, X } from 'lucide-react';
import { addRecentSearch, getRecentSearches } from '@/lib/cookies';
import type { MItem, Page } from '@/lib/ytmusic';
import './search-music.css';

type Item = { videoId: string; title: string; thumbnail: string; channelTitle: string; duration?: string };
const TABS = [['all', 'ทั้งหมด'], ['songs', 'เพลง'], ['mv', 'MV'], ['videos', 'วิดีโอ'], ['albums', 'อัลบั้ม'], ['artists', 'ศิลปิน'], ['featured', 'เพลย์ลิสต์แนะนำ'], ['community', 'เพลย์ลิสต์ชุมชน']] as const;
const GENRES = ['เพลงไทยป๊อป', 'ลูกทุ่ง', 'เพลงร็อกไทย', 'ฮิปฮอปไทย', 'T-Pop', 'K-Pop', 'อินดี้ไทย', 'Lo-fi', 'EDM', 'เพลงสากลฮิต'];

const cache = new Map<string, Promise<unknown>>();
function get<T>(url: string): Promise<T> {
  let hit = cache.get(url);
  if (!hit) {
    // เซิร์ฟเวอร์คิวเต็ม (503) ให้รอแล้วลองอีกครั้ง ผลบางหมวดจะได้ไม่หาย
    const request = () => fetch(url).then((r) => (r.status === 503 ? new Promise<void>((done) => setTimeout(done, 3000)).then(() => fetch(url)) : r));
    cache.set(url, hit = request().then(async (r) => {
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'โหลดไม่สำเร็จ');
      return d;
    }));
    hit.then(() => setTimeout(() => cache.delete(url), 300000), () => cache.delete(url));
  }
  return hit as Promise<T>;
}
const find = (q: string, tab: string) => get<{ items: MItem[] }>(`/api/youtube/music?tab=${tab === 'mv' ? 'videos' : tab}&q=${encodeURIComponent(tab === 'mv' ? `${q} official music video` : q)}`).then((d) => d.items);
const legacy = (q: string) => get<{ results: Item[] }>(`/api/youtube/search?limit=30&q=${encodeURIComponent(q)}`)
  .then((d) => d.results.map((v): MItem => ({ ...v, by: cleanName(v.channelTitle), sub: cleanName(v.channelTitle) })));
const cleanName = (n = '') => n.replace(/\s*-\s*Topic$|VEVO$|\s+official.*$/i, '').trim() || n;
const artistTarget = (name: string, browseId?: string, thumbnail = ''): MItem => ({ title: cleanName(name), browseId, thumbnail, sub: 'ศิลปิน', artist: true });

// หาหน้าศิลปินจาก YouTube Music ถ้าไม่ได้ ให้รวมเพลงจากการค้นหาปกติแทน
async function loadDetail(t: MItem): Promise<Page> {
  const id = t.browseId || (await find(t.title, 'artists').catch(() => [] as MItem[]))[0]?.browseId;
  if (id) {
    try {
      const page = await get<Page>(`/api/youtube/music?id=${id}`);
      if (page.sections.length || !t.artist) return page;
    } catch (e) { if (!t.artist) throw e; }
  }
  return { sections: [{ title: 'เพลงของ ' + t.title, items: await legacy(t.title) }] };
}

async function searchPage(q: string, tab: string, partial?: (page: Page) => void): Promise<Page> {
  if (/^https?:/i.test(q)) return { sections: [{ title: 'จากลิงก์', items: await legacy(q) }] };
  const keys = tab === 'all' ? TABS.slice(1).map((t) => t[0]) : [tab];
  const lists: MItem[][] = keys.map(() => []);
  const fetchKeys = (group: readonly string[]) => Promise.all(group.map(async (k) => {
    lists[keys.indexOf(k as (typeof keys)[number])] = await find(q, k).catch(() => [] as MItem[]);
  }));
  // แท็บทั้งหมด: แสดงหมวดหลักก่อน แล้วค่อยเติมหมวดที่เหลือ
  const first = tab === 'all' ? ['songs', 'videos', 'artists'] : keys;
  await fetchKeys(first);
  const rest = keys.filter((k) => !first.includes(k));
  if (rest.length) {
    if (lists.some((l) => l.length)) partial?.(arrange(q, tab, keys, lists));
    await fetchKeys(rest);
  }
  // YouTube Music ไม่ตอบ: ใช้ตัวค้นหาเดิม
  if (!lists.some((l) => l.length) && ['all', 'songs', 'videos'].includes(tab)) {
    return arrange(q, tab, ['songs'], [await legacy(q)], 'ผลการค้นหา');
  }
  return arrange(q, tab, keys, lists);
}

function arrange(q: string, tab: string, keys: readonly string[], lists: MItem[][], heading?: string): Page {
  const sections: Page['sections'] = keys.map((k, i) => ({ title: heading || TABS.find((t) => t[0] === k)![1], items: tab === 'all' && !heading ? lists[i].slice(0, 10) : [...lists[i]] })).filter((s) => s.items.length);
  if (tab !== 'all') return { sections };
  const norm = (v: string) => v.toLowerCase().replace(/\s+/g, '');
  const n = norm(q);
  const artist = lists[keys.indexOf('artists')]?.find((m) => norm(m.title).includes(n));
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const score = (m: MItem) => words.filter((w) => `${m.title} ${m.sub}`.toLowerCase().includes(w)).length;
  sections.forEach((x) => x.items.sort((l, r) => score(r) - score(l)));
  const top = artist || sections.find((x) => x.items[0]?.videoId)?.items[0] || sections[0]?.items[0];
  return { top, sections: sections.map((x) => ({ ...x, items: x.items.filter((m) => m !== top) })).filter((x) => x.items.length) };
}

function Genre({ name, i, onPick }: { name: string; i: number; onPick: (s: string) => void }) {
  const [img, setImg] = useState('');
  useEffect(() => {
    let live = true;
    find(name, 'featured').catch(() => [] as MItem[])
      .then(async (r) => r[0]?.thumbnail || (await legacy(name))[0]?.thumbnail || '')
      .then((src) => live && setImg(src), () => {});
    return () => { live = false; };
  }, [name]);
  return (
    <button type="button" className="sv-genre sv-pop" style={{ animationDelay: `${i * 55}ms` }} onClick={() => onPick(name)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {img && <img src={img} alt="" />}
      <span>{name}</span>
    </button>
  );
}

function Discover({ a, onPick }: { a: Actions; onPick: (s: string) => void }) {
  const [genre, setGenre] = useState(GENRES[0]);
  return (
    <>
      <h4 className="sv-title">สำรวจแนวเพลง</h4>
      <div className="sv-genres">{GENRES.map((g, i) => <Genre key={g} name={g} i={i} onPick={onPick} />)}</div>
      <h4 className="sv-title">ฟังตามแนว</h4>
      <nav className="sv-tabs">{GENRES.map((g) => <button type="button" key={g} className={genre === g ? 'on' : ''} onClick={() => setGenre(g)}>{g}</button>)}</nav>
      <div key={genre} className="sv-enter">
        <Results q={genre} tab="songs" a={a} limit={8} />
        <Results q={genre} tab="featured" a={a} limit={10} />
      </div>
    </>
  );
}

function useLoad(load: ((partial: (page: Page) => void) => Promise<Page>) | null, key: string) {
  const [state, setState] = useState<{ key: string; data?: Page; error?: string }>({ key: '' });
  useEffect(() => {
    if (!load) return;
    let live = true;
    load((data) => { if (live) setState({ key, data }); }).then((data) => live && setState({ key, data }), (e) => live && setState({ key, error: e.message }));
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state.key === key ? state : { key };
}

const Skeleton = () => <div aria-label="กำลังโหลด">{Array.from({ length: 7 }, (_, i) => <div key={i} className="sv-skel" style={{ animationDelay: `${i * 70}ms` }}><i /><span /></div>)}</div>;

type Actions = { artist: (m: MItem) => void; open: (m: MItem) => void; add: (m: MItem) => void; next?: (m: MItem) => void; added: Record<string, boolean>; nextLabel: string };

function By({ m, a }: { m: MItem; a: Actions }) {
  if (!m.by) return <small>{m.sub}</small>;
  const rest = m.sub.split(' • ').filter((x) => x !== m.by).join(' • ');
  return <small>{m.by!.split(/\s*(?:,|&| และ | feat\.? | ft\.? )\s*/).filter(Boolean).map((name, i) => <button type="button" key={name} className="sv-by" onClick={(e) => { e.stopPropagation(); a.artist({ ...m, by: name, byId: name === m.by ? m.byId : undefined }); }}>{i > 0 && ', '}{name}</button>)}{rest && ` • ${rest}`}</small>;
}

function Big({ m, a, label }: { m: MItem; a: Actions; label: string }) {
  const go = () => (m.videoId ? a.add(m) : a.open(m));
  return (
    <section className={`sv-big ${m.artist ? 'artist' : ''}`} onClick={go}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={m.thumbnail} alt="" />
      <div>
        <em>{label}</em>
        <h3>{m.title}</h3>
        <By m={m} a={a} />
        <span className="sv-big-btns">
          <button type="button" className="add" onClick={(e) => { e.stopPropagation(); go(); }}>{!m.videoId ? (m.artist ? 'ดูศิลปิน' : 'เปิดดู') : a.added[m.videoId] ? 'เพิ่มเข้าคิวแล้ว' : 'เพิ่มเข้าคิว'}</button>
          {m.videoId && a.next && <button type="button" onClick={(e) => { e.stopPropagation(); a.next!(m); }}>{a.nextLabel}</button>}
        </span>
      </div>
    </section>
  );
}

// MV ของผลลัพธ์ที่ตรงที่สุด แยกเป็นการ์ดของตัวเอง เพิ่มเข้าคิวได้เฉพาะเมื่อกดปุ่ม และได้ตัว MV ไม่ใช่เพลง
function MvCard({ m, a }: { m: MItem; a: Actions }) {
  const [mv, setMv] = useState<{ key: string; item: MItem } | null>(null);
  const [stopped, setStopped] = useState(false);
  const key = m.artist ? `${m.title} official MV` : `${m.title} ${m.by || ''} official MV`;
  useEffect(() => {
    const stop = () => setStopped(true);
    window.addEventListener('mv-stop', stop);
    return () => window.removeEventListener('mv-stop', stop);
  }, []);
  useEffect(() => {
    let live = true;
    const name = m.artist ? '' : m.title.toLowerCase().split(/[([]/)[0].trim();
    const singer = (m.artist ? m.title : m.by || m.sub.split(' • ')[0] || '').toLowerCase().split(/,|&/)[0].trim();
    const match = (list: MItem[]) => list.find((v) => v.videoId && v.title.toLowerCase().includes(name)
      && `${v.title} ${v.sub || ''} ${v.by || ''}`.toLowerCase().includes(singer));
    // หาในหมวดวิดีโอของ YouTube Music ก่อน ไม่เจอค่อยค้น YouTube ทั่วไป
    find(key, 'videos').then(match, () => undefined)
      .then(async (hit) => hit || match(await legacy(key)))
      .then((hit) => { if (live && hit?.videoId) setMv({ key, item: { ...hit, thumbnail: hit.thumbnail || `https://i.ytimg.com/vi/${hit.videoId}/hqdefault.jpg` } }); }, () => {});
    return () => { live = false; };
  }, [key, m.title, m.artist, m.by, m.sub]);
  if (mv?.key !== key) return null;
  const v = mv.item;
  return (
    <section className="sv-big sv-mvcard">
      {stopped ? (
        <button type="button" className="sv-mv sv-mv-play" aria-label="เล่นตัวอย่าง MV" onClick={() => setStopped(false)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={v.thumbnail} alt="" />
          <Play size={28} fill="currentColor" />
        </button>
      ) : (
        <iframe className="sv-mv" title="MV" src={`https://www.youtube.com/embed/${v.videoId}?autoplay=1&mute=1&playsinline=1&rel=0`} allow="autoplay; encrypted-media; fullscreen" allowFullScreen />
      )}
      <div>
        <em>MV แนะนำ</em>
        <h3>{v.title}</h3>
        <By m={v} a={a} />
        <span className="sv-big-btns">
          <button type="button" className="add" onClick={() => a.add(v)}>{a.added[v.videoId!] ? 'เพิ่มเข้าคิวแล้ว' : 'เพิ่ม MV เข้าคิว'}</button>
          {a.next && <button type="button" onClick={() => a.next!(v)}>{a.nextLabel}</button>}
        </span>
      </div>
    </section>
  );
}

function Sections({ page, a, grid, fallback }: { page: Page; a: Actions; grid: boolean; fallback?: string }) {
  const reveal = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { el.classList.add('in'); io.disconnect(); } });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  if (!page.sections.length) return <div className="so-empty">ไม่พบข้อมูล</div>;
  return page.sections.map((s, si) => {
    const rows = s.items.some((m) => m.videoId && (m.duration || !s.title)) || (!grid && s.items[0]?.videoId);
    return (
      <section key={s.title + si}>
        {s.title && <h4 className="sv-title">{s.title}</h4>}
        <div className={rows ? (s.items.length > 6 ? 'sv-cols' : '') : grid ? 'sv-grid' : 'sv-rail'}>
          {s.items.map((m, i) => (
            <div ref={reveal} key={(m.videoId || m.browseId) + '-' + i} style={{ transitionDelay: `${(i % 8) * 45}ms` }} className={`sv-reveal ${rows ? 'sv-row' : 'sv-card'} ${m.artist ? 'artist' : ''}`}>
              <div role="button" tabIndex={0} className="sv-main" onClick={() => (m.videoId ? a.add(m) : a.open(m))}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={m.thumbnail || fallback} alt="" loading="lazy" />
                <span><b>{m.title}</b><By m={m} a={a} /></span>
              </div>
              {m.videoId && (
                <div className="sv-acts">
                  {a.next && <button type="button" onClick={() => a.next!(m)} className="sv-next" aria-label={a.nextLabel}><SkipForward size={16} />{a.nextLabel}</button>}
                  <button type="button" className="add" onClick={() => a.add(m)} aria-label="เพิ่มเข้าคิว">{a.added[m.videoId] ? <Check size={17} /> : <Plus size={17} />}</button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    );
  });
}

function Detail({ target, a, onBack }: { target: MItem; a: Actions; onBack: () => void }) {
  const [closing, setClosing] = useState(false);
  const [more, setMore] = useState(false);
  const { data, error } = useLoad(() => loadDetail(target), target.browseId || target.title);
  const h = data?.header;
  const songs = data?.sections.flatMap((x) => x.items).filter((m) => m.videoId) || [];
  const year = (m: MItem) => Number(m.sub.match(/(19|20)\d\d/)?.[0] || 0);
  const latest = data?.sections.filter((x) => /อัลบั้ม|ซิงเกิล|album|single/i.test(x.title)).flatMap((x) => x.items).sort((x, y) => year(y) - year(x))[0];
  return (
    <div className={`so sv sv-layer sv-detail ${closing ? 'bye' : ''}`}>
      <div className="so-inner">
        <button type="button" className="sv-back" aria-label="กลับ" onClick={() => { setClosing(true); setTimeout(onBack, 260); }}><ArrowLeft size={22} /></button>
        <header className={`sv-hero ${target.artist ? 'artist' : ''}`} style={{ backgroundImage: `url("${h?.thumbnail || target.thumbnail || songs[0]?.thumbnail || ''}")` }}>
          <div><h2>{h?.title || target.title}</h2><p>{h?.sub || target.sub}</p></div>
        </header>
        {h?.description && <p className={`sv-desc ${more ? 'open' : ''}`} onClick={() => setMore(!more)}>{h.description}</p>}
        {target.artist && songs.length > 0 && (
          <div className="sv-big-btns">
            <button type="button" className="add" onClick={() => a.add(songs[0])}>เพิ่มเพลงฮิต</button>
            <button type="button" onClick={() => a.add(songs[Math.floor(Math.random() * songs.length)])}>สุ่มเพลง</button>
          </div>
        )}
        {target.artist && latest && <Big m={latest} a={a} label="ผลงานล่าสุด" />}
        {error ? <div className="so-empty">{error}</div> : data ? <Sections page={data} a={a} grid={false} fallback={h?.thumbnail || target.thumbnail} /> : <Skeleton />}
        {target.artist && data?.more && <AllSongs key={data.more} id={data.more} a={a} />}
      </div>
    </div>
  );
}

function AllSongs({ id, a }: { id: string; a: Actions }) {
  const [items, setItems] = useState<MItem[]>([]);
  const [next, setNext] = useState<string | undefined>('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (next === undefined || !end.current) return;
    let busy = false;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting || busy) return;
      busy = true;
      get<{ items: MItem[]; next?: string }>(`/api/youtube/music?list=${id}${next ? `&token=${encodeURIComponent(next)}` : ''}`)
        .then((d) => { setItems((s) => [...s, ...d.items]); setNext(d.items.length ? d.next : undefined); })
        .catch(() => setNext(undefined));
    }, { root: end.current.parentElement, rootMargin: '0px 400px 0px 0px' });
    io.observe(end.current);
    return () => io.disconnect();
  }, [id, next]);
  const move = (d: number) => end.current?.parentElement?.scrollBy({ left: d, behavior: 'smooth' });
  return <section className="as"><h3>เพลงทั้งหมด <button type="button" onClick={() => move(-600)} aria-label="เลื่อนซ้าย">‹</button><button type="button" onClick={() => move(600)} aria-label="เลื่อนขวา">›</button></h3><div className="as-strip">
    {items.map((m, i) => <div key={`${m.videoId}-${i}`} className="as-item"><img src={m.thumbnail} alt="" loading="lazy" /><span>{m.title}</span><div><button type="button" onClick={() => a.add(m)}>{a.added[m.videoId!] ? '✓ เพิ่มแล้ว' : '+ คิว'}</button>{a.next && <button type="button" onClick={() => a.next!(m)}>{a.nextLabel}</button>}</div></div>)}
    <div ref={end}>{next !== undefined && 'กำลังโหลด…'}</div></div></section>;
}

function Results({ q, tab, a, limit }: { q: string; tab: string; a: Actions; limit?: number }) {
  const { data, error } = useLoad((partial) => searchPage(q, tab, partial), `${tab}|${q}`);
  if (error) return <div className="so-empty">{error}</div>;
  if (!data) return <Skeleton />;
  if (limit) return <Sections page={{ sections: data.sections.map((x) => ({ title: tab === 'featured' ? 'เพลย์ลิสต์แนวนี้' : 'เพลงแนวนี้', items: x.items.slice(0, limit) })) }} a={a} grid={false} />;
  return (
    <div className={data.top && data.sections.length ? 'sv-all' : ''}>
      {data.top && <div className="sv-hit"><Big m={data.top} a={a} label="ผลลัพธ์ที่ตรงที่สุด" /><MvCard m={data.top} a={a} /></div>}
      {(!data.top || data.sections.length > 0) && <div className="sv-col"><Sections page={data} a={a} grid={tab !== 'all'} /></div>}
    </div>
  );
}

export default function SearchOverlay<T extends Item>({ onClose, onAdd, onRequestNext, added, initialArtist, nextLabel = 'เล่นถัดไป' }: {
  nextLabel?: string; onClose: () => void; onAdd: (t: T) => void; onRequestNext?: (t: T) => void;  initialArtist?: string; added: Record<string, boolean> }) {
  const [q, setQ] = useState('');
  const [sent, setSent] = useState('');
  const [tab, setTab] = useState('all');
  const [stack, setStack] = useState<MItem[]>(() => (initialArtist ? [artistTarget(initialArtist)] : []));
  const [sug, setSug] = useState<string[]>([]);
  const [closing, setClosing] = useState(false);
  const [live, setLive] = useState('');

  const [leaving, setLeaving] = useState(false);
  const swap = (change: () => void) => { setLeaving(true); setTimeout(() => { change(); setLeaving(false); }, 180); };

  // ผลลัพธ์ขึ้นระหว่างพิมพ์ เมื่อหยุดพิมพ์ครู่หนึ่ง
  useEffect(() => {
    const t = setTimeout(() => setLive(/^https?:/i.test(q.trim()) ? '' : q.trim()), 450);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (!q.trim() || q === sent) return;
    let live = true;
    const t = setTimeout(() => get<{ suggestions?: string[] }>(`/api/youtube/suggest?q=${encodeURIComponent(q.trim())}`)
      .then((d) => live && setSug(d.suggestions || []), () => {}), 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, sent]);

  const run = (v: string) => {
    const clean = v.trim();
    if (!clean) return;
    setQ(clean); setLive(clean); setSent(clean); setTab('all'); addRecentSearch(clean);
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const track = (m: MItem) => ({ videoId: m.videoId!, title: m.title, thumbnail: m.thumbnail || stack.at(-1)?.thumbnail || '', channelTitle: m.sub.split(' • ').find((p) => !['เพลง', 'วิดีโอ'].includes(p)) || stack.at(-1)?.title || '', duration: m.duration }) as T;
  const openArtist = (m: MItem) => setStack((s) => [...s, artistTarget(m.by!, m.byId, m.thumbnail)]);
  const stopMv = () => window.dispatchEvent(new Event('mv-stop')); // เปิดหน้าอื่นทับ ให้ MV หยุด (การเพิ่มเข้าคิวไม่ปิด MV)
  const a: Actions = { added, nextLabel, artist: (m) => { stopMv(); openArtist(m); }, open: (m) => { stopMv(); setStack((s) => [...s, m]); }, add: (m) => onAdd(track(m)), next: onRequestNext && ((m) => onRequestNext(track(m))) };
  const typing = !!q.trim() && q !== sent;
  const query = typing ? live : sent;
  const searching = !!q.trim();
  const words: string[] = typing ? sug.slice(0, 4) : sent ? [] : getRecentSearches().slice(0, 6);

  return (
    <>
      <div className={`so sv ${closing ? 'bye' : ''}`}>
        <div className="so-inner">
          <form className="so-bar" onSubmit={(e) => { e.preventDefault(); run(q); }}>
            <button type="button" className="so-bar-btn" onClick={() => { setClosing(true); setTimeout(onClose, 300); }} aria-label="กลับ"><ArrowLeft size={22} /></button>
            <div className="so-input-wrap">
              <Search size={18} className="so-input-icon" aria-hidden="true" />
              <input type="search" autoFocus={!initialArtist} enterKeyHint="search" value={q} placeholder="ค้นหาเพลง วิดีโอ หรือลิงก์ YouTube" onChange={(e) => { setQ(e.target.value); setSug([]); if (!e.target.value) { setSent(''); setTab('all'); } }} />
              {q && <button type="button" className="so-clear" onClick={() => swap(() => { setQ(''); setSent(''); setTab('all'); })} aria-label="ล้าง"><X size={18} /></button>}
            </div>
          </form>
          <div key={searching ? 'results' : 'discover'} className={`sv-enter ${leaving ? 'sv-leave' : ''}`}>
          {searching ? (
            <>
              <div className="sv-words">{words.map((w) => <button type="button" key={w} onClick={() => swap(() => run(w))}>{w}</button>)}</div>
              <nav className="sv-tabs">{TABS.map(([k, label]) => <button type="button" key={k} className={tab === k ? 'on' : ''} onClick={() => k !== tab && swap(() => setTab(k))}>{label}</button>)}</nav>
              <div key={`${tab}|${query}`} className="sv-enter">{query ? <Results q={query} tab={tab} a={a} /> : <Skeleton />}</div>
            </>
          ) : (
            <div className="so-discover">
              {words.length > 0 && (
                <div className="so-suggest-group">
                  <h4 className="so-section-title">ค้นหาล่าสุด</h4>
                  {words.map((w) => (
                    <button type="button" key={w} className="so-suggest-row sv-pop" onClick={() => swap(() => run(w))}>
                      <span className="so-suggest-icon"><History size={17} /></span><span>{w}</span>
                    </button>
                  ))}
                </div>
              )}
              <Discover a={a} onPick={(g) => swap(() => run(g))} />
            </div>
          )}
          </div>
        </div>
      </div>
      {stack.map((m, i) => <Detail key={`${i}-${m.browseId || m.title}`} target={m} a={a} onBack={() => (initialArtist && i === 0 ? onClose() : setStack((s) => s.slice(0, i)))} />)}
    </>
  );
}
