'use client';
import { useEffect, useRef, useState } from 'react';
import { getSocket } from '@/lib/socket';

export default function VoteBurst({ count, need }: { count: number; need?: number }) {
  const [show, setShow] = useState<{ key: number; skipped: boolean } | null>(null);
  const last = useRef(count);
  useEffect(() => {
    if (count > last.current) setShow({ key: Date.now(), skipped: false });
    last.current = count;
  }, [count]);
  useEffect(() => {
    const onChange = (d: { reason?: string }) => { if (d.reason !== 'ended') setShow({ key: Date.now(), skipped: true }); };
    const s = getSocket();
    s.on('track-changing', onChange);
    return () => { s.off('track-changing', onChange); };
  }, []);
  useEffect(() => {
    if (!show) return;
    const t = setTimeout(() => setShow(null), 2200);
    return () => clearTimeout(t);
  }, [show]);
  if (!show) return null;
  return (
    <div className="vote" key={show.key} role="status">
      <div className="ring" style={{ '--p': show.skipped || !need ? 100 : Math.min(100, (count / need) * 100) } as React.CSSProperties}>
        <span>{show.skipped ? '⏭' : '🙋'}</span>
      </div>
      <b>{show.skipped ? 'ข้ามเพลงแล้ว' : `โหวตข้าม ${count}${need ? `/${need}` : ''}`}</b>
      {Array.from({ length: 12 }, (_, i) => <i key={i} style={{ rotate: `${i * 30}deg` }} />)}
    </div>
  );
}
