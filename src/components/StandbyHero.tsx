'use client';
/* eslint-disable @next/next/no-img-element */

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Digit } from '@/components/CarExtras';
import { getSocket } from '@/lib/socket';

type Song = { id: string; title: string; thumbnail: string; addedBy: string };
type Props = { roomId: string; message?: string; canControl: boolean; now?: Song; next: Song[]; onSearch: () => void; hidden: boolean; onControl: () => void; onOff: () => void; composer: ReactNode };

export function StandbyHero({ roomId, message, canControl, now, next, onSearch, hidden, onControl, onOff, composer }: Props) {
  const [time, setTime] = useState(() => new Date());
  const [full, setFull] = useState(true);
  const [notes, setNotes] = useState<string[]>([]);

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
    const onContent = (c?: { messages?: unknown[] }) => setNotes((c?.messages || []).filter((m): m is string => typeof m === 'string' && Boolean(m)));
    socket.on('break-content', onContent);
    socket.emit('get-break', { roomId });
    return () => { socket.off('break-content', onContent); };
  }, [roomId]);

  const clock = time.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const texts = [...new Set([message || 'แวะพักสักครู่ เดี๋ยวกลับมาฟังกันต่อ', ...notes])];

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
    <section className="sbh" onTouchStart={(e) => e.stopPropagation()} onTouchEnd={(e) => e.stopPropagation()}>
      <p className="sbh-date">{time.toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <div className="sbh-clock" role="img" aria-label={clock}>
        {clock.split('').map((c, i) => (c === ':' ? <i key={i}>:</i> : <Digit key={i} value={c} />))}
      </div>
      <div className="sbh-mid">
      <div className="sbh-msg">{texts.map((t) => <p key={t}>{t}</p>)}</div>
      {now && (
        <div className="sbh-card">
          <h3>ค้างไว้ที่เพลงนี้</h3>
          <div className="sbh-song"><img src={now.thumbnail} alt="" /><span><b>{now.title}</b><small>ขอโดย {now.addedBy}</small></span></div>
        </div>
      )}
      {next.length > 0 && (
        <div className="sbh-card">
          <h3>เพลงถัดไป</h3>
          {next.slice(0, 3).map((s) => (
            <div className="sbh-song" key={s.id}><img src={s.thumbnail} alt="" /><span><b>{s.title}</b><small>ขอโดย {s.addedBy}</small></span></div>
          ))}
        </div>
      )}
      </div>
      <div className="sbh-actions">
        <button type="button" className="sbh-main" onClick={onSearch}>เพิ่มเพลงรอไว้</button>
        <button type="button" onClick={() => { if (canControl) { setFull(false); onControl(); } else setSheet(true); }}>{canControl ? 'ควบคุมห้อง / ส่งข้อความ' : 'ส่งข้อความขึ้นจอ'}</button>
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
