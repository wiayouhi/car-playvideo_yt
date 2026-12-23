'use client';
import { useEffect, useState } from 'react';

type Track = { videoId: string; title: string; thumbnail: string };
type Note = { title: string; subtitle?: string; thumbnail?: string };

/* eslint-disable @next/next/no-img-element */
// แจ้งเตือนทรง Dynamic Island: ใช้ทั้งตอนเพิ่มเพลง
export function Island({ note: v, leaving }: { note: Note | null; leaving: boolean }) {
  if (!v) return null;
  return (
    <div key={v.title + v.subtitle} className={`island ${leaving ? 'out' : ''}`} role="status">
      <span className="island-art">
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

export function BreakScreen({ on, clock, message, queue }: { on: boolean; clock: string; message: string; queue: Track[] }) {
  const [bg, setBg] = useState('');
  useEffect(() => setBg(localStorage.getItem('brk-bg') || ''), []);
  const pick = (file?: File) => {
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1920 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = img.width * k; c.height = img.height * k;
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', 0.82);
      setBg(url);
      try { localStorage.setItem('brk-bg', url); } catch {}
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(file);
  };
  return (
    <div className={`brk ${on ? 'on' : ''}`} aria-hidden={!on}>
      {bg && <img className="brk-bg" src={bg} alt="" />}
      <div className="brk-tools">
        <label>ใส่รูปพื้นหลัง<input type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} /></label>
        {bg && <button type="button" onClick={() => { setBg(''); localStorage.removeItem('brk-bg'); }}>เอารูปออก</button>}
      </div>
      <div className="brk-main"><strong>{clock}</strong><h2>{message}</h2></div>
      <div className="brk-side">
        {queue.slice(0, 5).map((t, i) => (
          <div className="q-card" key={t.videoId + i} style={{ animationDelay: `${i * 0.12}s` }}><img src={t.thumbnail} alt="" /><span><b>{t.title}</b></span></div>
        ))}
      </div>
      <svg className="brk-wave" viewBox="0 0 1200 120" preserveAspectRatio="none" aria-hidden="true">
        {[0.5, 0.3, 0.18].map((o, i) => (
          <path key={o} fill="#8ea2ff" opacity={o} d="M0 60Q150 0 300 60T600 60T900 60T1200 60T1500 60T1800 60V120H0Z">
            <animateTransform attributeName="transform" type="translate" from="0 0" to="-600 0" dur={`${7 + i * 4}s`} repeatCount="indefinite" />
          </path>))}
      </svg>
    </div>
  );
}
