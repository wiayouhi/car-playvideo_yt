'use client';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ListMusic, MessageSquareQuote, Pause, Play, SkipForward } from 'lucide-react';
import { getSocket } from '@/lib/socket';

type Track = { title: string; thumbnail: string; addedBy?: string; channelTitle?: string };
type Props = { track: Track; next: Track[]; playing: boolean; onClose: () => void; onToggle?: () => void; onSkip: () => void; onMenu: (m: 'feed' | 'search' | 'playlist') => void };

// ใช้เวลารายคำจริงถ้ามีในไฟล์ ไม่มีก็ประมาณตามความยาวคำ
function words(l: { at: number; text: string; raw: string }, span: number) {
  const tagged = [...l.raw.matchAll(/<(\d+):([\d.]+)>([^<]*)/g)];
  if (tagged.length) return tagged.map((m) => ({ text: m[3], at: Math.max(0, +m[1] * 60 + +m[2] - l.at) }));
  const parts = Array.from(new Intl.Segmenter('th', { granularity: 'word' }).segment(l.text), (s) => s.segment);
  let done = 0;
  const dur = Math.min(span, l.text.length * 0.18 + 0.5);
  return parts.map((text) => { const at = (done / l.text.length) * dur; done += text.length; return { text, at }; });
}

export default function NowPlaying({ track, next, playing, onClose, onToggle, onSkip, onMenu }: Props) {
  const [view, setView] = useState<'art' | 'lyrics' | 'queue'>('art');
  const [lyr, setLyr] = useState<{ synced: string; plain: string } | null>(null);
  const [time, setTime] = useState<number | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const active = useRef<HTMLButtonElement>(null);
  const offset = useRef(0);
  const [closing, setClosing] = useState(false);
  const leave = (then: () => void) => { setClosing(true); setTimeout(then, 300); };
  useEffect(() => {
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = old; };
  }, []);
  const touch = useRef<[number, number, boolean] | null>(null);

  useEffect(() => {
    let live = true;
    setLyr(null); setTime(null); offset.current = 0;
    fetch(`/api/lyrics?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.channelTitle || '')}`)
      .then((r) => r.json()).then((d) => live && setLyr(d)).catch(() => live && setLyr({ synced: '', plain: '' }));
    return () => { live = false; };
  }, [track.title, track.channelTitle]);

  // เวลาเพลงมาจากจอที่เปิดเล่นอยู่
  useEffect(() => {
    const socket = getSocket();
    const on = ({ time: t }: { time: number }) => setTime(t + offset.current);
    socket.on('progress', on);
    return () => { socket.off('progress', on); };
  }, [track.title]);

  const lines = (lyr?.synced || '').split('\n').flatMap((l) => {
    const m = l.match(/^\[(\d+):(\d+(?:\.\d+)?)\](.*)/);
    return m ? [{ at: +m[1] * 60 + +m[2], text: m[3].replace(/<[\d:.]+>/g, '').trim(), raw: m[3] }] : [];
  });
  if (lines.length && lines[0].at > 5) lines.unshift({ at: 0, text: '', raw: '' });
  const cur = time === null ? -1 : lines.filter((l) => l.at <= time).length - 1;
  useEffect(() => { const b = body.current, el = active.current;
    if (b && el) b.scrollTo({ top: el.offsetTop - b.clientHeight / 3, behavior: 'smooth' }); }, [cur, view]);

  return (
    <div className={`np ${closing ? 'bye' : ''}`}
      onTouchStart={(e) => {
        const el = e.target as HTMLElement;
        const top = !el.closest('.np-body') || el.closest('.np-body')!.scrollTop <= 0;
        touch.current = el.closest('input') ? null : [e.touches[0].clientX, e.touches[0].clientY, top];
      }}
      onTouchEnd={(e) => {
        if (!touch.current) return;
        const [x, y, top] = touch.current;
        const dx = e.changedTouches[0].clientX - x;
        const dy = e.changedTouches[0].clientY - y;
        if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) leave(() => onMenu(dx > 0 ? 'feed' : 'playlist'));
        else if (top && dy > 110 && dy > Math.abs(dx) * 1.5) leave(onClose);
      }}>
      <div className="np-bg" style={{ backgroundImage: `url(${track.thumbnail})` }} />
      <div className="np-top">
        <button type="button" onClick={() => leave(onClose)} aria-label="ปิด"><ChevronDown size={28} /></button>
        <button type="button" onClick={() => leave(() => onMenu('feed'))}>หน้าแรก</button>
        <button type="button" onClick={() => leave(() => onMenu('search'))}>ค้นหา</button>
        <button type="button" onClick={() => leave(() => onMenu('playlist'))}>คลังเพลง</button>
      </div>
      <div className="np-body" ref={body} key={view}>
        {view === 'art' ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={track.thumbnail} alt="" className={playing ? 'on' : ''} />
        ) : view === 'queue' ? (
          next.length ? next.map((t, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <div key={i} className="q-card" style={{ animationDelay: `${Math.min(i, 8) * 60}ms` }}><img src={t.thumbnail} alt="" /><span><b>{t.title}</b><small>ขอโดย {t.addedBy}</small></span></div>
          )) : <p>ยังไม่มีเพลงถัดไป</p>
        ) : !lyr ? <p>กำลังหาเนื้อเพลง...</p> : lines.length ? (
          <>
            {time === null && <small>เปิดจอภาพเพื่อให้เนื้อเพลงเลื่อนตามเพลง</small>}
            {lines.map((l, i) => (
              <button type="button" key={i} ref={i === cur ? active : undefined} className={`np-line ${i === cur ? 'on' : ''} ${l.text ? '' : 'gap'}`} style={{ animationDelay: `${Math.min(i, 8) * 60}ms` }}
                onClick={() => { if (time === null) return; const d = l.at - time; offset.current += d; setTime(l.at); }}>
                {l.text ? words(l, (lines[i + 1]?.at ?? l.at + 5) - l.at).map((w, k) => (
                  <span key={k} className="w" style={i === cur ? { animationDelay: `${w.at}s`, animationPlayState: playing ? 'running' : 'paused' } : undefined}>{w.text}</span>
                )) : <span className="np-dots"><i /><i /><i /></span>}
              </button>
            ))}
          </>
        ) : <p style={{ whiteSpace: 'pre-line' }}>{lyr.plain || 'ไม่พบเนื้อเพลงนี้'}</p>}
      </div>
      <h2>{track.title}</h2>
      <small>{track.channelTitle || track.addedBy}</small>
      <div className="np-ctl">
        <button type="button" onClick={() => setView(view === 'lyrics' ? 'art' : 'lyrics')} aria-label="เนื้อเพลง" aria-pressed={view === 'lyrics'}><MessageSquareQuote /></button>
        {onToggle && <button type="button" onClick={onToggle} aria-label={playing ? 'พัก' : 'เล่น'}>{playing ? <Pause size={38} /> : <Play size={38} />}</button>}
        <button type="button" onClick={onSkip} aria-label="ข้าม"><SkipForward size={30} /></button>
        <button type="button" onClick={() => setView(view === 'queue' ? 'art' : 'queue')} aria-label="คิว" aria-pressed={view === 'queue'}><ListMusic /></button>
      </div>
    </div>
  );
}
