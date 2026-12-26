'use client';
import { useEffect, useRef, useState } from 'react';
import { CrossfadeMedia, canPlayNativeHls } from './NowPlayingCanvas';
import { isHlsUrl, isVideoUrl, type CanvasApiResponse } from '@/lib/canvas';
import { getSocket } from '@/lib/socket';
import { emptyLyricClock, readLyricClock, sampleLyricClock } from '@/lib/lyricClock';
import { lyricIndexAt, parseLyrics } from '@/lib/lyrics';

type Track = { videoId: string; title: string; channelTitle?: string; duration?: string; thumbnail?: string };

export default function SidePlayer({ track, playing, onOpen, onArtist, children }: { children?: React.ReactNode; track: Track; playing: boolean; onOpen: () => void; onArtist: (name: string) => void }) {
  const [wide, setWide] = useState(false);
  const [lines, setLines] = useState<ReturnType<typeof parseLyrics>>([]);
  const [at, setAt] = useState(-1);
  const clock = useRef(emptyLyricClock());
  const box = useRef<HTMLDivElement>(null);
  const [tr, setTr] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(() => typeof window === 'undefined' || localStorage.getItem('side') !== '0');
  useEffect(() => { localStorage.setItem('side', open ? '1' : '0'); }, [open]);
  const [leaving, setLeaving] = useState(false);
  const [width, setWidth] = useState(() => (typeof window !== 'undefined' && Number(localStorage.getItem('sideW'))) || 360);
  useEffect(() => { document.body.style.setProperty('--side-w', `${width}px`); localStorage.setItem('sideW', String(width)); }, [width]);
  const toggle = () => { setLeaving(true); setTimeout(() => { setOpen((v) => !v); setLeaving(false); }, 450); };
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget; el.setPointerCapture(e.pointerId);
    el.onpointermove = (m: PointerEvent) => setWidth(Math.min(560, Math.max(300, window.innerWidth - m.clientX)));
    el.onpointerup = el.onpointercancel = () => { el.onpointermove = null; };
  };
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      if (clock.current.sampled) {
        const t = readLyricClock(clock.current, performance.now());
        setAt(lyricIndexAt(lines, t));
        box.current?.querySelectorAll<HTMLElement>('.on [data-s]').forEach((w) => {
          const a = Number(w.dataset.s), b = Number(w.dataset.e);
          w.style.setProperty('--fill', `${Math.min(100, Math.max(0, ((t - a) / Math.max(0.05, b - a)) * 100))}%`);
        });
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [lines, open]);
  const [canvas, setCanvas] = useState('');
  useEffect(() => {
    setCanvas('');
    if (!wide) return;
    const c = new AbortController();
    fetch('/api/canvas?' + new URLSearchParams({ title: track.title, artist: track.channelTitle || '', duration: track.duration || '' }), { signal: c.signal })
      .then((r) => r.json()).then((d: CanvasApiResponse) => setCanvas([d.portraitVideoUrl, d.squareVideoUrl, d.hlsUrl].find((u) => u && (!isHlsUrl(u) || canPlayNativeHls())) || d.artworkUrl || '')).catch(() => {});
    return () => c.abort();
  }, [wide, track.videoId, track.title, track.channelTitle, track.duration]);
  useEffect(() => {
    setTr({});
    const texts = lines.map((l) => l.main).filter(Boolean);
    if (!texts.length) return;
    const c = new AbortController();
    fetch('/api/lyrics', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texts }), signal: c.signal })
      .then((r) => r.json()).then((d) => setTr(d.tr || {})).catch(() => {});
    return () => c.abort();
  }, [lines]);
  useEffect(() => {
    const el = box.current?.children[at] as HTMLElement | undefined;
    if (el && box.current) box.current.scrollTo({ top: el.offsetTop - box.current.clientHeight / 3, behavior: 'smooth' });
  }, [at]);
  useEffect(() => {
    const m = window.matchMedia('(min-width: 1200px)');
    const sync = () => setWide(m.matches);
    sync(); m.addEventListener('change', sync);
    return () => m.removeEventListener('change', sync);
  }, []);
  useEffect(() => {
    setLines([]); setAt(-1); clock.current = emptyLyricClock();
    if (!wide) return;
    const c = new AbortController();
    fetch('/api/lyrics?' + new URLSearchParams({ title: track.title, artist: track.channelTitle || '', duration: track.duration || '', skip: '0' }), { signal: c.signal })
      .then((r) => r.json()).then((d) => setLines(parseLyrics(d.synced || ''))).catch(() => {});
    return () => c.abort();
  }, [wide, track.videoId, track.title, track.channelTitle, track.duration]);
  useEffect(() => {
    const socket = getSocket();
    const onProgress = (p: { time: number; videoId?: string; playing?: boolean }) => {
      if (!Number.isFinite(p?.time) || (p.videoId && p.videoId !== track.videoId)) return;
      clock.current = sampleLyricClock(clock.current, p.time, p.playing ?? playing, performance.now());
    };
    socket.on('progress', onProgress);
    return () => { socket.off('progress', onProgress); };
  }, [lines, playing, track.videoId]);
  if (!wide) return null;
  const names = (track.channelTitle || '').replace(/ - Topic$/, '').split(/\s*(?:,|&| และ | feat\.? | ft\.? )\s*/).filter(Boolean);
  return (
    !open ? (
    <div className={`dock ${leaving ? 'bye' : ''}`}>
      <button type="button" className="dock-art" onClick={onOpen} aria-label="เปิดหน้าเพลง"><img src={track.thumbnail} alt="" /></button>
      <div className="dock-text"><b>{track.title}</b><small>{names.join(', ')}</small></div>
      <div className="side-ctl">{children}</div>
      <button type="button" className="dock-open" onClick={toggle}>ขยายแผง</button>
    </div>
    ) : (
    <aside className={`side ${leaving ? 'bye' : ''}`}>
      <div className="side-grip" onPointerDown={drag} />
      <button type="button" className="side-close" onClick={toggle} aria-label="ย่อแผง">✕</button>
      <div className="side-bg" style={{ backgroundImage: `url("${track.thumbnail}")` }} />
      <button type="button" className="side-cover" onClick={onOpen} aria-label="เปิดหน้าเพลง" style={{ backgroundImage: `url("${track.thumbnail}")` }}>
        {canvas && <CrossfadeMedia src={canvas} kind={isVideoUrl(canvas) || canvas.includes('.m3u8') ? 'video' : 'image'} className="side-canvas" mediaClassName="side-media" />}
        <span><b>{track.title}</b></span>
      </button>
      <p>{names.map((n) => <button type="button" key={n} onClick={() => onArtist(n)}>{n}</button>)}</p>
      <div className="side-lyrics" ref={box} onClick={onOpen}>
        {!lines.length && <div className="on">ยังไม่มีเนื้อเพลง</div>}
        {lines.map((l, i) => <div key={i} className={i === at ? 'on' : ''}>
          {l.mainParts?.length ? l.mainParts.map((p, j) => <span key={j} data-s={p.start} data-e={p.end}>{p.text}</span>) : (l.main || !l.backGroups.length) && <span data-s={l.at} data-e={l.end}>{l.main || '• • •'}</span>}
          {l.backGroups.map((g, k) => <em key={k} className="side-back">({g.parts.length ? g.parts.map((p, j) => <span key={j} data-s={p.start} data-e={p.end}>{p.text}</span>) : <span data-s={g.start} data-e={g.end}>{g.text}</span>})</em>)}
          {tr[l.main] && <small>{tr[l.main]}</small>}
        </div>)}
      </div>
      <div className="side-ctl">{children}</div>
    </aside>
    )
  );
}
