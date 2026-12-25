'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, History, Plus, Search, SkipForward, Sparkles, X } from 'lucide-react';
import { LoadMore, Loader } from './Scroll';
import { addRecentSearch, getRecentSearches } from '@/lib/cookies';
import { normalizeMatchText } from '@/lib/lyrics';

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

/**
 * Promote an exact/stronger title match from the top few results into the featured hero slot
 * while preserving YouTube's order for everything else.
 */
function pickFeaturedMatch<T extends Item>(results: T[], query: string): { top: T | null; rest: T[] } {
  if (!results.length) return { top: null, rest: [] };
  const target = normalizeMatchText(query);
  if (!target || results.length === 1) return { top: results[0], rest: results.slice(1) };

  const tokens = query.toLowerCase().trim().split(/\s+/).map(normalizeMatchText).filter((t) => t.length >= 2);
  let bestIdx = 0;
  let bestScore = -1;
  const scanLimit = Math.min(results.length, 6);
  for (let i = 0; i < scanLimit; i++) {
    const item = results[i];
    const titleNorm = normalizeMatchText(item.title);
    const channelNorm = normalizeMatchText(item.channelTitle);
    const combined = `${titleNorm} ${channelNorm}`;
    let score = Math.max(0, 14 - i * 3); // slight preference for YouTube's own ranking
    if (titleNorm === target) score += 80;
    else if (titleNorm.includes(target)) score += 48;
    else if (combined.includes(target)) score += 28;
    if (tokens.length) {
      const matched = tokens.filter((tk) => combined.includes(tk)).length;
      score += (matched / tokens.length) * 32;
    }
    if (/official\s*(?:music\s*video|audio|mv)|topic/i.test(`${item.title} ${item.channelTitle}`)) score += 8;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  const top = results[bestIdx];
  const rest = results.filter((_, idx) => idx !== bestIdx);
  return { top, rest };
}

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
    <button type="button" className="so-genre" onClick={() => onPick(name)} style={img ? { backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.08) 15%, rgba(0,0,0,0.82) 100%),url(${img})` } : undefined}>
      <span>{name}</span>
    </button>
  );
}

export default function SearchOverlay<T extends Item>({ onClose, onAdd, onRequestNext, added }: { onClose: () => void; onAdd: (t: T) => void; onRequestNext?: (t: T) => void; added: Record<string, boolean> }) {
  const [q, setQ] = useState('');
  const [submittedQ, setSubmittedQ] = useState('');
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
    const clean = v.trim();
    if (!clean) return;
    reset(clean);
    setSubmittedQ(clean);
    page.current = 1;
    const id = seq.current;
    setLoading(true);
    input.current?.blur();
    try {
      const r = await search(clean, 60);
      if (id !== seq.current) return;
      setResults(r);
      if (r.length) addRecentSearch(clean);
    } catch (err) { if (id === seq.current) setError(err instanceof Error ? err.message : 'ค้นหาไม่สำเร็จ'); }
    if (id === seq.current) setLoading(false);
  };

  const words = q.trim() ? sug : getRecentSearches().slice(0, 6);
  const [kind, setKind] = useState<'all' | 'short' | 'long'>('all');
  const shown = useMemo(() => {
    const secs = (d?: string) => String(d || '').split(':').reduce((n, p) => n * 60 + Number(p), 0);
    return (results || []).filter((t) => kind === 'all' || (kind === 'short') === (secs((t as { duration?: string }).duration) <= 420));
  }, [results, kind]);
  const { top, rest } = useMemo(
    () => (results ? pickFeaturedMatch(shown, submittedQ || q) : { top: null, rest: [] }),
    [results, shown, submittedQ, q]
  );

  return (
    <div className={`so ${closing ? 'bye' : ''}`}>
      <div className="so-inner">
        <form className="so-bar" onSubmit={(e) => { e.preventDefault(); run(q); }}>
          <button type="button" className="so-bar-btn" onClick={close} aria-label="กลับ"><ArrowLeft size={22} /></button>
          <div className="so-input-wrap">
            <Search size={18} className="so-input-icon" aria-hidden="true" />
            <input
              type="search"
              ref={input}
              autoFocus
              value={q}
              onChange={(e) => reset(e.target.value)}
              placeholder="ค้นหาเพลง วิดีโอ หรือลิงก์ YouTube"
              enterKeyHint="search"
            />
            {q && (
              <button type="button" className="so-clear" onClick={() => { reset(''); input.current?.focus(); }} aria-label="ล้าง">
                <X size={18} />
              </button>
            )}
          </div>
        </form>

        {loading ? (
          <Loader />
        ) : error ? (
          <div className="so-empty">{error}</div>
        ) : results ? (
          results.length ? (
            <div className="so-results">
              <div className="so-kinds">
                {([['all', 'ทั้งหมด'], ['short', 'เพลง'], ['long', 'รวมเพลง / ยาว']] as const).map(([k, label]) => (
                  <button type="button" key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{label}</button>
                ))}
              </div>
              {!top && <div className="so-empty">ไม่มีผลลัพธ์ในหมวดนี้</div>}
              {top && (
              <section className="so-hero" aria-label="ผลลัพธ์ที่ตรงที่สุด">
                <div
                  className="so-hero-bg"
                  style={{ backgroundImage: `url(${top.thumbnail})` }}
                  aria-hidden="true"
                />
                <div className="so-hero-scrim" aria-hidden="true" />
                <div className="so-hero-content">
                  <div className="so-hero-media" onClick={() => onAdd(top)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={top.thumbnail} alt="" decoding="async" />
                    {top.duration && <span className="so-dur">{top.duration}</span>}
                  </div>
                  <div className="so-hero-info">
                    <span className="so-hero-badge"><Sparkles size={13} /> ผลลัพธ์ที่ตรงที่สุด</span>
                    <h3 className="so-hero-title">{top.title}</h3>
                    <p className="so-hero-meta">{top.channelTitle}</p>
                    <div className="so-hero-actions">
                      <button
                        type="button"
                        className={`so-hero-add ${added[top.videoId] ? 'is-added' : ''}`}
                        onClick={() => onAdd(top)}
                      >
                        {added[top.videoId] ? <Check size={17} /> : <Plus size={18} />}
                        {added[top.videoId] ? 'เพิ่มเข้าคิวแล้ว' : 'เพิ่มเข้าคิว'}
                      </button>
                      {onRequestNext && (
                        <button
                          type="button"
                          className="so-hero-next"
                          aria-label={`ขอเล่นถัดไป ${top.title}`}
                          onClick={() => onRequestNext(top)}
                        >
                          <SkipForward size={16} /> เล่นถัดไป
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </section>
              )}

              {rest.length > 0 && (
                <>
                  <h4 className="so-section-title">ผลลัพธ์อื่นๆ</h4>
                  <div className="so-list">
                    {rest.map((t) => (
                      <div key={t.videoId} className="so-result">
                        <button type="button" className="so-row" onClick={() => onAdd(t)}>
                          <div className="so-thumb">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img loading="lazy" decoding="async" src={t.thumbnail} alt="" />
                            {t.duration && <span className="so-dur-sm">{t.duration}</span>}
                          </div>
                          <span className="so-row-text">
                            <b>{t.title}</b>
                            <small>{t.channelTitle}</small>
                          </span>
                          <span className={`so-add-pill ${added[t.videoId] ? 'is-added' : ''}`} aria-hidden="true">
                            {added[t.videoId] ? <Check size={18} /> : <Plus size={19} />}
                          </span>
                        </button>
                        {onRequestNext && (
                          <button
                            type="button"
                            className="so-next-btn"
                            title="ขอเล่นถัดไป"
                            aria-label={`ขอเล่นถัดไป ${t.title}`}
                            onClick={() => onRequestNext(t)}
                          >
                            <SkipForward size={18} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
              <LoadMore onMore={more} />
            </div>
          ) : (
            <div className="so-empty">ไม่พบเพลง ลองค้นหาด้วยคำอื่น</div>
          )
        ) : (
          <div className="so-discover">
            {words.length > 0 && (
              <div className="so-suggest-group">
                {!q && <h4 className="so-section-title">ค้นหาล่าสุด</h4>}
                {words.map((s) => (
                  <button type="button" key={s} className="so-suggest-row" onClick={() => run(s)}>
                    <span className="so-suggest-icon">{q ? <Search size={17} /> : <History size={17} />}</span>
                    <span>{s}</span>
                  </button>
                ))}
              </div>
            )}
            {!q && (
              <>
                <h4 className="so-section-title">สำรวจแนวเพลง</h4>
                <div className="so-grid">{GENRES.map((g) => <Genre key={g} name={g} onPick={run} />)}</div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
