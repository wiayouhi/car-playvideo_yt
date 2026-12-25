'use client';
/* eslint-disable @next/next/no-img-element */

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Digit } from '@/components/CarExtras';
import { getSocket } from '@/lib/socket';

type Song = { id: string; title: string; thumbnail: string; addedBy: string };
type Props = { roomId: string; message?: string; canControl: boolean; now?: Song; next: Song[]; onSearch: () => void };

export function StandbyHero({ roomId, message, canControl, now, next, onSearch }: Props) {
  const [time, setTime] = useState(() => new Date());
  const [full, setFull] = useState(true);
  const [notes, setNotes] = useState<string[]>([]);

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

  if (!full) return <button type="button" className="btn btn-secondary" onClick={() => setFull(true)}>เปิดหน้าพักเต็มจอ</button>;

  return createPortal(
    <section className="sbh">
      <p className="sbh-date">{time.toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <div className="sbh-clock" role="img" aria-label={clock}>
        {clock.split('').map((c, i) => (c === ':' ? <i key={i}>:</i> : <Digit key={i} value={c} />))}
      </div>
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
      <div className="sbh-actions">
        <button type="button" className="sbh-main" onClick={onSearch}>เพิ่มเพลงรอไว้</button>
        <button type="button" onClick={() => setFull(false)}>{canControl ? 'ควบคุมห้อง / ส่งข้อความ' : 'ส่งข้อความขึ้นจอ'}</button>
      </div>
    </section>,
    document.body,
  );
}
