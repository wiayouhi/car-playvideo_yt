'use client';
/* eslint-disable @next/next/no-img-element */

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BreakBackdrop, BreakComments } from '@/components/BreakParts';
import type { BreakContent, BreakPost } from '@/lib/roomVote';
import { Digit } from '@/components/CarExtras';
import { getSocket } from '@/lib/socket';

type Song = { id: string; title: string; thumbnail: string; addedBy: string };
type Props = { roomId: string; message?: string; canControl: boolean; now?: Song; next: Song[]; onSearch: () => void; hidden: boolean; onControl: () => void; onOff: () => void; composer: ReactNode };

export function StandbyHero({ roomId, message, canControl, onSearch, hidden, onControl, onOff, composer }: Props) {
  const [time, setTime] = useState(() => new Date());
  const [full, setFull] = useState(true);
  const [posts, setPosts] = useState<BreakPost[]>([]);
  const [photos, setPhotos] = useState<string[]>([]);
  const [out, setOut] = useState(false);

  const [sheet, setSheet] = useState(false);
  // สมาชิกปิดหน้าพักไม่ได้ ส่วนการค้นหาจะซ่อนหน้าพักไว้ชั่วคราว
  const covering = !hidden && (!canControl || full);

  useEffect(() => {
    if (!covering) return;
    const els = [document.documentElement, document.body];
    const old = els.map((el) => el.style.overflow);
    els.forEach((el) => { el.style.overflow = 'hidden'; });
    return () => els.forEach((el, i) => { el.style.overflow = old[i]; });
  }, [covering]);

  useEffect(() => {
    const t = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const socket = getSocket();
    const onContent = (c?: Partial<BreakContent>) => {
      setPosts(c?.posts || []);
      setPhotos(c?.photos?.length ? c.photos : c?.photo ? [c.photo] : []);
    };
    socket.on('break-content', onContent);
    socket.emit('get-break', { roomId });
    return () => { socket.off('break-content', onContent); };
  }, [roomId]);

  const clock = time.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

  if (hidden) return null;
  if (!covering) return (
    <div className="sbh-on" role="status">
      <i />
      <span><b>โหมดพักหน้าจอเปิดอยู่</b><small>สมาชิกยังเห็นหน้าพัก</small></span>
      <button type="button" onClick={() => setFull(true)}>กลับหน้าพัก</button>
      <button type="button" onClick={onOff}>ปิดโหมด</button>
    </div>
  );

  return createPortal(
    <section className={`sbh ${out ? 'out' : ''}`} onTouchStart={(e) => e.stopPropagation()} onTouchEnd={(e) => e.stopPropagation()}>
      <BreakBackdrop images={photos} />
      <div className="sbh-mid cm-wrap">
        <p className="sbh-head">{message || 'แวะพักสักครู่ เดี๋ยวกลับมาฟังกันต่อ'}</p>
        <BreakComments posts={posts} max={5} />
      </div>
      <div className="sbh-time">
        <p className="sbh-date">{time.toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <div className="sbh-clock" role="img" aria-label={clock}>
          {clock.split('').map((c, i) => (c === ':' ? <i key={i}>:</i> : <Digit key={i} value={c} />))}
        </div>
      </div>
      <div className="sbh-actions">
        <button type="button" className="sbh-main" onClick={onSearch}>เพิ่มเพลงรอไว้</button>
        <button type="button" onClick={() => { if (!canControl) { setSheet(true); return; } setOut(true); setTimeout(() => { setOut(false); setFull(false); onControl(); }, 450); }}>{canControl ? 'ควบคุมห้อง / ส่งข้อความ' : 'ส่งข้อความขึ้นจอ'}</button>
      </div>
      {sheet && !canControl && (
        <div className="sbh-sheet" onClick={(e) => { if (e.target === e.currentTarget) setSheet(false); }}>
          <div className="ytm-shell">
            {composer}
            <button type="button" className="btn btn-secondary" onClick={() => setSheet(false)}>ปิด</button>
          </div>
        </div>
      )}
    </section>,
    document.body,
  );
}
