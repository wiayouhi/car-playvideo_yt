'use client';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ListMusic, MessageSquareQuote, Pause, Play, SkipForward, Volume2 } from 'lucide-react';
import { getSocket } from '@/lib/socket';

type Track = { title: string; thumbnail: string; addedBy?: string; channelTitle?: string };
type Props = { track: Track; next: Track[]; playing: boolean; onClose: () => void; onToggle?: () => void; onSkip: () => void; onVolume?: (v: number) => void; onMenu: (m: 'feed' | 'search' | 'playlist') => void };

export default function NowPlaying({ track, next, playing, onClose, onToggle, onSkip, onVolume, onMenu }: Props) {
  const [view, setView] = useState<'art' | 'lyrics' | 'queue'>('art');
  const [lyr, setLyr] = useState<{ synced: string; plain: string } | null>(null);
  const [time, setTime] = useState<number | null>(null);
  const active = useRef<HTMLButtonElement>(null);
  const offset = useRef(0);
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
    return m ? [{ at: +m[1] * 60 + +m[2], text: m[3].replace(/<[\d:.]+>/g, '').trim() }] : [];
  });
  if (lines.length && lines[0].at > 5) lines.unshift({ at: 0, text: '' });
  const cur = time === null ? -1 : lines.filter((l) => l.at <= time).length - 1;
  useEffect(() => { active.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [cur, view]);

  return (
    <div className="np"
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
        if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) onMenu(dx > 0 ? 'feed' : 'playlist');
        else if (top && dy > 110 && dy > Math.abs(dx) * 1.5) onClose();
      }}>
      <div className="np-bg" style={{ backgroundImage: `url(${track.thumbnail})` }} />
      <div className="np-top">
        <button type="button" onClick={onClose} aria-label="ปิด"><ChevronDown size={28} /></button>
        <button type="button" onClick={() => onMenu('feed')}>หน้าแรก</button>
        <button type="button" onClick={() => onMenu('search')}>ค้นหา</button>
        <button type="button" onClick={() => onMenu('playlist')}>คลังเพลง</button>
      </div>
      <div className="np-body">
        {view === 'art' ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={track.thumbnail} alt="" className={playing ? 'on' : ''} />
        ) : view === 'queue' ? (
          next.length ? next.map((t, i) => <p key={i}>{t.title}<small>{t.addedBy}</small></p>) : <p>ยังไม่มีเพลงถัดไป</p>
        ) : !lyr ? <p>กำลังหาเนื้อเพลง...</p> : lines.length ? (
          <>
            {time === null && <small>เปิดจอภาพเพื่อให้เนื้อเพลงเลื่อนตามเพลง</small>}
            {lines.map((l, i) => (
              <button type="button" key={i} ref={i === cur ? active : undefined} className={`np-line ${i === cur ? 'on' : ''}`}
                onClick={() => { if (time === null) return; const d = l.at - time; offset.current += d; setTime(l.at); }}>
                {l.text || <span className="np-dots"><i /><i /><i /></span>}
              </button>
            ))}
          </>
        ) : <p style={{ whiteSpace: 'pre-line' }}>{lyr.plain || 'ไม่พบเนื้อเพลงนี้'}</p>}
      </div>
      <h2>{track.title}</h2>
      <small>{track.channelTitle || track.addedBy}</small>
      {onVolume && (
        <label className="vol"><Volume2 size={18} />
          <input type="range" min={0} max={100} defaultValue={100} aria-label="ระดับเสียง" onPointerUp={(e) => onVolume(+e.currentTarget.value)} onKeyUp={(e) => onVolume(+e.currentTarget.value)} />
        </label>
      )}
      <div className="np-ctl">
        <button type="button" onClick={() => setView(view === 'lyrics' ? 'art' : 'lyrics')} aria-label="เนื้อเพลง" aria-pressed={view === 'lyrics'}><MessageSquareQuote /></button>
        {onToggle && <button type="button" onClick={onToggle} aria-label={playing ? 'พัก' : 'เล่น'}>{playing ? <Pause size={38} /> : <Play size={38} />}</button>}
        <button type="button" onClick={onSkip} aria-label="ข้าม"><SkipForward size={30} /></button>
        <button type="button" onClick={() => setView(view === 'queue' ? 'art' : 'queue')} aria-label="คิว" aria-pressed={view === 'queue'}><ListMusic /></button>
      </div>
    </div>
  );
}
