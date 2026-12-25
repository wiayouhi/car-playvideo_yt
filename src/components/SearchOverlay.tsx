'use client';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, Check, Plus, Search, SkipForward, X } from 'lucide-react';
import { addRecentSearch, getRecentSearches } from '@/lib/cookies';
import type { MItem, Page } from '@/lib/ytmusic';
import './search-music.css';

type Item = { videoId: string; title: string; thumbnail: string; channelTitle: string; duration?: string };
const TABS = [['all', 'ทั้งหมด'], ['songs', 'เพลง'], ['videos', 'วิดีโอ'], ['albums', 'อัลบั้ม'], ['artists', 'ศิลปิน'], ['featured', 'เพลย์ลิสต์แนะนำ'], ['community', 'เพลย์ลิสต์ชุมชน']] as const;
const GENRES = ['เพลงไทยป๊อป', 'ลูกทุ่ง', 'เพลงร็อกไทย', 'ฮิปฮอปไทย', 'T-Pop', 'K-Pop', 'อินดี้ไทย', 'Lo-fi', 'EDM', 'เพลงสากลฮิต'];

const cache = new Map<string, Promise<unknown>>();
function get<T>(url: string): Promise<T> {
  let hit = cache.get(url);
  if (!hit) {
    cache.set(url, hit = fetch(url).then(async (r) => {
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'โหลดไม่สำเร็จ');
      return d;
    }));
    hit.then(() => setTimeout(() => cache.delete(url), 300000), () => cache.delete(url));
  }
  return hit as Promise<T>;
}
const find = (q: string, tab: string) => get<{ items: MItem[] }>(`/api/youtube/music?tab=${tab}&q=${encodeURIComponent(q)}`).then((d) => d.items);
const legacy = (q: string) => get<{ results: Item[] }>(`/api/youtube/search?limit=30&q=${encodeURIComponent(q)}`)
  .then((d) => d.results.map((v): MItem => ({ ...v, sub: v.channelTitle })));

async function searchPage(q: string, tab: string): Promise<Page> {
  if (/^https?:/i.test(q)) return { sections: [{ title: 'จากลิงก์', items: await legacy(q) }] };
  const keys = tab === 'all' ? TABS.slice(1).map((t) => t[0]) : [tab];
  const lists = await Promise.all(keys.map((k) => find(q, k).catch(() => [] as MItem[])));
  let sections: Page['sections'] = keys.map((k, i) => ({ title: TABS.find((t) => t[0] === k)![1], items: tab === 'all' ? lists[i].slice(0, k === 'songs' ? 5 : 10) : lists[i] })).filter((s) => s.items.length);
  // YouTube Music ไม่ตอบ: ใช้ตัวค้นหาเดิม
  if (!sections.length && ['all', 'songs', 'videos'].includes(tab)) sections = [{ title: 'ผลการค้นหา', items: await legacy(q) }];
  return { sections };
}

function useLoad(load: (() => Promise<Page>) | null, key: string) {
  const [state, setState] = useState<{ key: string; data?: Page; error?: string }>({ key: '' });
  useEffect(() => {
    if (!load) return;
    let live = true;
    load().then((data) => live && setState({ key, data }), (e) => live && setState({ key, error: e.message }));
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state.key === key ? state : { key };
}

const Skeleton = () => <div aria-label="กำลังโหลด">{Array.from({ length: 7 }, (_, i) => <div key={i} className="sv-skel" style={{ animationDelay: `${i * 70}ms` }}><i /><span /></div>)}</div>;

type Actions = { open: (m: MItem) => void; add: (m: MItem) => void; next?: (m: MItem) => void; added: Record<string, boolean> };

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
        <div className={rows ? '' : grid ? 'sv-grid' : 'sv-rail'}>
          {s.items.map((m, i) => (
            <div ref={reveal} key={(m.videoId || m.browseId) + '-' + i} className={`sv-reveal ${rows ? 'sv-row' : 'sv-card'} ${m.artist ? 'artist' : ''}`}>
              <button type="button" className="sv-main" onClick={() => (m.videoId ? a.add(m) : a.open(m))}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={m.thumbnail || fallback} alt="" loading="lazy" />
                <span><b>{m.title}</b><small>{m.sub}</small></span>
              </button>
              {m.videoId && (
                <div className="sv-acts">
                  {a.next && <button type="button" onClick={() => a.next!(m)} aria-label="เล่นถัดไป"><SkipForward size={16} /></button>}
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
  const { data, error } = useLoad(() => get<Page>(`/api/youtube/music?id=${target.browseId}`), target.browseId!);
  const h = data?.header;
  return (
    <div className={`so sv sv-layer ${closing ? 'bye' : ''}`}>
      <div className="so-inner">
        <button type="button" className="sv-back" aria-label="กลับ" onClick={() => { setClosing(true); setTimeout(onBack, 260); }}><ArrowLeft size={22} /></button>
        <header className={`sv-hero ${target.artist ? 'artist' : ''}`} style={{ backgroundImage: `url("${h?.thumbnail || target.thumbnail}")` }}>
          <div><h2>{h?.title || target.title}</h2><p>{h?.sub || target.sub}</p></div>
        </header>
        {h?.description && <p className={`sv-desc ${more ? 'open' : ''}`} onClick={() => setMore(!more)}>{h.description}</p>}
        {error ? <div className="so-empty">{error}</div> : data ? <Sections page={data} a={a} grid={false} fallback={h?.thumbnail || target.thumbnail} /> : <Skeleton />}
      </div>
    </div>
  );
}

function Results({ q, tab, a }: { q: string; tab: string; a: Actions }) {
  const { data, error } = useLoad(() => searchPage(q, tab), `${tab}|${q}`);
  if (error) return <div className="so-empty">{error}</div>;
  return data ? <Sections page={data} a={a} grid={tab !== 'all'} /> : <Skeleton />;
}

export default function SearchOverlay<T extends Item>({ onClose, onAdd, onRequestNext, added }: { onClose: () => void; onAdd: (t: T) => void; onRequestNext?: (t: T) => void; added: Record<string, boolean> }) {
  const [q, setQ] = useState('');
  const [sent, setSent] = useState('');
  const [tab, setTab] = useState('all');
  const [stack, setStack] = useState<MItem[]>([]);
  const [sug, setSug] = useState<string[]>([]);
  const [closing, setClosing] = useState(false);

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
    setQ(clean); setSent(clean); setTab('all'); addRecentSearch(clean);
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const track = (m: MItem) => ({ videoId: m.videoId!, title: m.title, thumbnail: m.thumbnail || stack.at(-1)?.thumbnail || '', channelTitle: m.sub.split(' • ').find((p) => !['เพลง', 'วิดีโอ'].includes(p)) || stack.at(-1)?.title || '', duration: m.duration }) as T;
  const a: Actions = { added, open: (m) => setStack((s) => [...s, m]), add: (m) => onAdd(track(m)), next: onRequestNext && ((m) => onRequestNext(track(m))) };
  const typing = q.trim() && q !== sent;
  const words: string[] = typing ? sug : sent ? [] : getRecentSearches().slice(0, 6);

  let body: ReactNode = null;
  if (!typing && sent) body = <Results q={sent} tab={tab} a={a} />;
  else if (!typing) body = (
    <>
      <h4 className="sv-title">สำรวจแนวเพลง</h4>
      <div className="sv-genres">{GENRES.map((g) => <button type="button" key={g} onClick={() => run(g)}>{g}</button>)}</div>
      <h4 className="sv-title">เพลย์ลิสต์แนะนำ</h4>
      <Results q="เพลงไทยฮิต" tab="featured" a={a} />
      <h4 className="sv-title">จากชุมชน</h4>
      <Results q="เพลงไทยฮิต" tab="community" a={a} />
    </>
  );

  return (
    <>
      <div className={`so sv ${closing ? 'bye' : ''}`}>
        <div className="so-inner">
          <div className="sv-top">
            <form className="sv-bar" onSubmit={(e) => { e.preventDefault(); run(q); }}>
              <button type="button" aria-label="กลับ" onClick={() => { setClosing(true); setTimeout(onClose, 300); }}><ArrowLeft size={22} /></button>
              <label><Search size={18} /><input type="search" autoFocus enterKeyHint="search" value={q} placeholder="เพลง ศิลปิน อัลบั้ม หรือลิงก์" onChange={(e) => { setQ(e.target.value); setSug([]); if (!e.target.value) setSent(''); }} /></label>
              {q && <button type="button" aria-label="ล้าง" onClick={() => { setQ(''); setSent(''); }}><X size={18} /></button>}
            </form>
            {sent && !typing && <nav className="sv-tabs">{TABS.map(([k, label]) => <button type="button" key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>)}</nav>}
          </div>
          <div className="sv-words">{words.map((w) => <button type="button" key={w} onClick={() => run(w)}>{w}</button>)}</div>
          {body}
        </div>
      </div>
      {stack.map((m, i) => <Detail key={`${i}-${m.browseId}`} target={m} a={a} onBack={() => setStack((s) => s.slice(0, i))} />)}
    </>
  );
}
