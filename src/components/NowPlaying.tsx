'use client';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ListMusic, MessageSquareQuote, Pause, Play, SkipForward } from 'lucide-react';
import { getSocket } from '@/lib/socket';

type Track = { title: string; thumbnail: string; addedBy?: string; channelTitle?: string };
type Props = { track: Track; next: Track[]; playing: boolean; onClose: () => void; onToggle?: () => void; onSkip: () => void; roomName: string; onMenu: (m: 'feed' | 'search' | 'playlist') => void };

// ระบายสีต่อเนื่องทั้งบรรทัด ถ้ามีเวลารายคำจะหยุดรอตามจริง
function Fill({ text, raw, at, span, time, playing }: { text: string; raw: string; at: number; span: number; time: number; playing: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const anim = useRef<Animation | null>(null);
  useEffect(() => {
    const tags = [...raw.matchAll(/<(\d+):([\d.]+)>([^<]*)/g)];
    const last = tags.length ? +tags[tags.length - 1][1] * 60 + +tags[tags.length - 1][2] - at + 0.6 : 0;
    const dur = Math.max(0.5, last || Math.min(span * 0.95, text.length * 0.35 + 1));
    const total = tags.reduce((n, m) => n + m[3].length, 0) || 1;
    let done = 0;
    const frames = tags.map((m) => {
      const f = { offset: Math.min(1, Math.max(0, (+m[1] * 60 + +m[2] - at) / dur)), backgroundPositionX: `${100 - (done / total) * 100}%` };
      done += m[3].length;
      return f;
    });
    anim.current = ref.current!.animate(
      [{ offset: 0, backgroundPositionX: '100%' }, ...frames, { offset: 1, backgroundPositionX: '0%' }],
      { duration: dur * 1000, fill: 'both' });
    return () => anim.current?.cancel();
  }, [text, raw, at, span]);
  useEffect(() => {
    const a = anim.current;
    if (!a) return;
    const want = (time - at) * 1000;
    if (Math.abs(Number(a.currentTime) - want) > 600) a.currentTime = want;
    if (playing) a.play(); else a.pause();
  }, [time, playing, at]);
  return <span ref={ref} className="fill">{text}</span>;
}

export default function NowPlaying({ track, next, playing, onClose, onToggle, onSkip, onMenu, roomName }: Props) {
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
  // นักร้องคู่ (เมื่อไฟล์ระบุ), เสียงประสานในวงเล็บ และท่อนที่ร้องซ้ำ
  let side = '';
  const duet = lines.map((l) => {
    const m = l.text.match(/^(ชาย|หญิง|M|F|v1|v2)\s*[:：]\s*/i);
    if (m) side = /หญิง|f|v2/i.test(m[1]) ? 'right' : '';
    const text = m ? l.text.slice(m[0].length) : l.text;
    const back = (text.match(/[(（][^)）]*[)）]/g) || []).join(' ');
    const main = text.replace(/[(（][^)）]*[)）]/g, '').trim();
    return { ...l, side, text, main: main || text, back: main ? back : '' };
  });
  const cur = time === null ? -1 : lines.filter((l) => l.at <= time).length - 1;
  useEffect(() => { const b = body.current, el = active.current;
    if (b && el) b.scrollTo({ top: el.offsetTop - b.clientHeight / 3, behavior: 'smooth' }); }, [cur, view]);

  const hook = cur >= 0 && duet[cur].main.length > 5 && duet.filter((l) => l.main === duet[cur].main).length > 1;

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
      <div className={`hookfx ${hook ? 'on' : ''}`} />
      <small className="np-room">กำลังเล่นในห้อง {roomName}</small>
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
            {duet.map((l, i) => (
              <button type="button" key={i} ref={i === cur ? active : undefined} className={`np-line ${l.side} ${i === cur ? 'on' : ''} ${l.text ? '' : 'gap'}`} style={{ animationDelay: `${Math.min(i, 8) * 60}ms` }}
                onClick={() => { if (time === null) return; const d = l.at - time; offset.current += d; setTime(l.at); }}>
                {l.text ? (
                  <>
                    {i === cur ? <Fill text={l.main} raw={l.back ? '' : l.raw} at={l.at} span={(lines[i + 1]?.at ?? l.at + 6) - l.at} time={time!} playing={playing} /> : l.main}
                    {l.back && <em>{l.back}</em>}
                  </>
                ) : <span className="np-dots"><i /><i /><i /></span>}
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
