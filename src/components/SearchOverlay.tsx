'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, History, Plus, Search, SkipForward, X } from 'lucide-react';
import { LoadMore, Loader } from './Scroll';
import { addRecentSearch, getRecentSearches } from '@/lib/cookies';

type Item = { videoId: string; title: string; thumbnail: string; channelTitle: string; duration?: string };
const GENRES = ['เพลงไทยป๊อป', 'ลูกทุ่ง', 'เพลงร็อกไทย', 'ฮิปฮอปไทย', 'T-Pop', 'K-Pop', 'อินดี้ไทย', 'Lo-fi', 'EDM', 'เพลงสากลฮิต'];
const covers: Record<string, string> = {};
let queue: Promise<unknown> = Promise.resolve();
const load = async (q: string, limit: number, page: number) => {
  const response = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}&limit=${limit}&page=${page}`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'ค้นหาไม่สำเร็จ');
  return data.results || [];
};

const found = new Map<string, ReturnType<typeof load>>();
const search = (q: string, limit: number, page = 1) => {
  const key = `${q.toLowerCase()}|${limit}|${page}`;
  let hit = found.get(key);
  if (!hit) {
    found.set(key, hit = load(q, limit, page));
    hit.then((r) => { if (!r.length) found.delete(key); else setTimeout(() => found.delete(key), 300000); }, () => found.delete(key));
  }
  return hit;
};

function Genre({ name, onPick }: { name: string; onPick: (s: string) => void }) {
  const [img, setImg] = useState(() => covers[name] || (typeof window === 'undefined' ? '' : localStorage.getItem('cover:' + name) || ''));
  useEffect(() => {
    let live = true;
    if (!img) queue = queue.then(async () => {
      if (!live) return;
      const r = await search(name, 1);
      if (r[0]) { localStorage.setItem('cover:' + name, (covers[name] = r[0].thumbnail)); setImg(r[0].thumbnail); }
    }).catch(() => {});
    return () => { live = false; };
  }, [name, img]);
  return (
    <button type="button" className="so-genre" onClick={() => onPick(name)} style={img ? { backgroundImage: `linear-gradient(transparent 30%,#000c),url(${img})` } : undefined}>{name}</button>
  );
}

export default function SearchOverlay<T extends Item>({ onClose, onAdd, onRequestNext, added }: { onClose: () => void; onAdd: (t: T) => void; onRequestNext?: (t: T) => void; added: Record<string, boolean> }) {
  const [q, setQ] = useState('');
  const [sug, setSug] = useState<string[]>([]);
  const [results, setResults] = useState<T[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const seq = useRef(0);
  const page = useRef(1);
  const [closing, setClosing] = useState(false);
  const close = () => { setClosing(true); setTimeout(onClose, 300); };
  const more = async () => {
    const id = seq.current;
    try {
      const next: T[] = await search(q.trim(), 60, ++page.current);
      if (id === seq.current) setResults((old) => [...new Map([...(old || []), ...next].map((t) => [t.videoId, t])).values()]);
    } catch {
      page.current = Math.max(1, page.current - 1);
    }
  };
  const input = useRef<HTMLInputElement>(null);

  // แนะนำคำค้นเฉพาะตอนกำลังพิมพ์ ผลเพลงจะโหลดเมื่อกดค้นหา/เลือกคำเท่านั้น รายการจึงไม่เด้งใต้นิ้ว
  useEffect(() => {
    if (!q.trim() || results || loading) return;
    let live = true;
    const t = setTimeout(async () => {
      try {
        const d = await (await fetch(`/api/youtube/suggest?q=${encodeURIComponent(q.trim())}`)).json();
        if (live) setSug(d.suggestions || []);
      } catch {}
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, results, loading]);

  // โหลดผลล่วงหน้าเมื่อหยุดพิมพ์ กดค้นหาแล้วได้ผลเร็วขึ้น
  useEffect(() => {
    const text = q.trim();
    if (text.length < 3 || /^https?:/i.test(text)) return;
    const t = setTimeout(() => { search(text, 60).catch(() => {}); }, 500);
    return () => clearTimeout(t);
  }, [q]);

  const reset = (v: string) => { seq.current++; setQ(v); setResults(null); setSug([]); setLoading(false); setError(''); };
  const run = async (v: string) => {
    if (!v.trim()) return;
    reset(v);
    page.current = 1;
    const id = seq.current;
    setLoading(true);
    input.current?.blur();
    try {
      const r = await search(v.trim(), 60);
      if (id !== seq.current) return;
      setResults(r);
      if (r.length) addRecentSearch(v.trim());
    } catch (err) { if (id === seq.current) setError(err instanceof Error ? err.message : 'ค้นหาไม่สำเร็จ'); }
    if (id === seq.current) setLoading(false);
  };

  const words = q.trim() ? sug : getRecentSearches().slice(0, 6);
  return (
    <div className={`so ${closing ? 'bye' : ''}`}>
      <form className="so-bar" onSubmit={(e) => { e.preventDefault(); run(q); }}>
        <button type="button" onClick={close} aria-label="กลับ"><ArrowLeft size={22} /></button>
        <input type="search" ref={input} autoFocus value={q} onChange={(e) => reset(e.target.value)} placeholder="ค้นหาเพลง วิดีโอ หรือลิงก์ YouTube" enterKeyHint="search" />
        {q && <button type="button" onClick={() => { reset(''); input.current?.focus(); }} aria-label="ล้าง"><X size={20} /></button>}
      </form>
      {loading ? (
        <Loader />
      ) : error ? <p>{error}</p> : results ? (
        results.length ? <>{results.map((t) => (
          <div key={t.videoId} className="so-result">
            <button type="button" className="so-row" onClick={() => onAdd(t)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img loading="lazy" decoding="async" src={t.thumbnail} alt="" />
              <span><b>{t.title}</b><small>{t.channelTitle} {t.duration}</small></span>
              {added[t.videoId] ? <Check size={22} color="#30d158" /> : <Plus size={22} />}
            </button>
            {onRequestNext && <button type="button" className="btn-icon so-next" title="ขอเล่นถัดไป" aria-label={`ขอเล่นถัดไป ${t.title}`} onClick={() => onRequestNext(t)}><SkipForward size={20} /></button>}
          </div>
        ))}<LoadMore onMore={more} /></> : <p>ไม่พบเพลง ลองคำอื่น</p>
      ) : (
        <>
          {words.map((s) => (
            <button type="button" key={s} className="so-row" onClick={() => run(s)}>
              {q ? <Search size={18} /> : <History size={18} />}<span>{s}</span>
            </button>
          ))}
          {!q && <><h3>แนวเพลง</h3><div className="so-grid">{GENRES.map((g) => <Genre key={g} name={g} onPick={run} />)}</div></>}
        </>
      )}
    </div>
  );
}
