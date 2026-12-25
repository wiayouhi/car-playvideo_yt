'use client';
import { useEffect, useRef, useState } from 'react';
import { Crown, Hand, SkipForward } from 'lucide-react';
import { getSocket } from '@/lib/socket';
import type { VoteMode } from '@/lib/roomVote';

export default function VoteBurst({
  count,
  need,
  mode = 'auto',
  percent = 50,
}: {
  count: number;
  need?: number;
  mode?: VoteMode;
  percent?: number;
}) {
  const [show, setShow] = useState<{ key: number; skipped: boolean; waitingAdmin: boolean } | null>(null);
  const last = useRef(count);

  useEffect(() => {
    if (count > last.current) {
      const reached = Boolean(need && count >= need);
      setShow({
        key: Date.now(),
        skipped: false,
        waitingAdmin: mode === 'admin' && reached,
      });
    }
    last.current = count;
  }, [count, need, mode]);

  useEffect(() => {
    const onChange = (d: { reason?: string }) => {
      if (d.reason !== 'ended') setShow({ key: Date.now(), skipped: true, waitingAdmin: false });
    };
    const s = getSocket();
    s.on('track-changing', onChange);
    return () => { s.off('track-changing', onChange); };
  }, []);

  useEffect(() => {
    if (!show) return;
    const t = setTimeout(() => setShow(null), 2400);
    return () => clearTimeout(t);
  }, [show]);

  if (!show) return null;
  const pct = show.skipped || !need ? 100 : Math.min(100, Math.round((count / need) * 100));
  const statusClass = show.skipped ? 'is-skipped' : show.waitingAdmin ? 'is-admin-wait' : 'is-voting';

  return (
    <div className={`vote ${statusClass}`} key={show.key} role="status">
      <div className="ring" style={{ '--p': pct } as React.CSSProperties}>
        <span>{show.skipped ? <SkipForward size={26} /> : show.waitingAdmin ? <Crown size={26} /> : <Hand size={26} />}</span>
      </div>
      <div className="vote-label">
        <b>
          {show.skipped
            ? 'ข้ามเพลงแล้ว'
            : show.waitingAdmin
              ? `โหวตครบ ${count}/${need} · รอแอดมิน`
              : `โหวตข้าม ${count}${need ? `/${need}` : ''}`}
        </b>
        {!show.skipped && (
          <small>
            {mode === 'admin'
              ? `เกณฑ์ ${percent}% · แอดมินอนุมัติ`
              : `เกณฑ์ ${percent}% · ข้ามอัตโนมัติ`}
          </small>
        )}
      </div>
      {Array.from({ length: 12 }, (_, i) => (
        <i key={i} style={{ rotate: `${i * 30}deg`, animationDelay: `${(i % 3) * 0.04}s` }} />
      ))}
    </div>
  );
}
