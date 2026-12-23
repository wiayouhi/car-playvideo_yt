'use client';
import { useEffect, useRef, useState } from 'react';

type Track = { videoId: string; title: string; thumbnail: string };
type Note = { title: string; subtitle?: string; thumbnail?: string };

/* eslint-disable @next/next/no-img-element */
// แจ้งเตือนทรง Dynamic Island: ใช้ทั้งตอนเพิ่มเพลงและตอนเปลี่ยนเพลง
export function Island({ note, leaving, track }: { note: Note | null; leaving: boolean; track?: Track }) {
  const last = useRef<Track | undefined>(undefined);
  const [change, setChange] = useState<{ from?: Track; to: Track } | null>(null);
  useEffect(() => {
    if (!track || last.current?.videoId === track.videoId) return;
    setChange({ from: last.current, to: track });
    last.current = track;
    const t = setTimeout(() => setChange(null), 4500);
    return () => clearTimeout(t);
  }, [track]);

  const v = note || (change && { title: change.to.title, subtitle: 'กำลังเล่น', thumbnail: change.to.thumbnail });
  if (!v) return null;
  return (
    <div key={v.title + v.subtitle} className={`island ${note && leaving ? 'out' : ''}`} role="status">
      <span className="island-art">
        {!note && change?.from && <img className="old" src={change.from.thumbnail} alt="" />}
        {v.thumbnail && <img className="new" src={v.thumbnail} alt="" />}
      </span>
      <span className="island-text"><b>{v.title}</b><small>{v.subtitle}</small></span>
      <svg width="28" height="24" fill="#30d158">{[0, 1, 2, 3].map((i) => (
        <rect key={i} x={i * 8} y="8" width="4" height="8" rx="2">
          <animate attributeName="height" values="6;22;6" dur=".8s" begin={`${i * 0.15}s`} repeatCount="indefinite" />
          <animate attributeName="y" values="9;1;9" dur=".8s" begin={`${i * 0.15}s`} repeatCount="indefinite" />
        </rect>))}</svg>
    </div>
  );
}

export function BreakScreen({ clock, message, queue }: { clock: string; message: string; queue: Track[] }) {
  return (
    <div className="brk">
      <svg viewBox="0 0 200 200" aria-hidden="true">
        <g>
          <animateTransform attributeName="transform" type="rotate" from="0 100 100" to="360 100 100" dur="8s" repeatCount="indefinite" />
          <circle cx="100" cy="100" r="90" fill="#0d0d12" stroke="#ffffff33" />
          {[74, 62, 50].map((r) => <circle key={r} cx="100" cy="100" r={r} fill="none" stroke="#ffffff1f" strokeDasharray="90 30" />)}
          <circle cx="100" cy="100" r="32" fill="#ff2d55" />
          <circle cx="100" cy="82" r="6" fill="#fff" />
        </g>
        <circle cx="100" cy="100" r="4" fill="#090a10" />
      </svg>
      <strong>{clock}</strong>
      <h2>{message}</h2>
      <div className="brk-list">
        {queue.slice(0, 4).map((t, i) => (
          <span key={t.videoId + i} style={{ animationDelay: `${i * 0.12}s` }}><img src={t.thumbnail} alt="" /><small>{t.title}</small></span>
        ))}
      </div>
    </div>
  );
}
