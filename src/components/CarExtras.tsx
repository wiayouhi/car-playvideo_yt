'use client';
import { useEffect, useState } from 'react';
import { getSocket } from '@/lib/socket';

type Track = { videoId: string; title: string; thumbnail: string; addedBy?: string };
type Content = { mode: string; photo: string; messages: string[] };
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

export function BreakScreen({ roomId, on, clock, message, queue }: { roomId: string; on: boolean; clock: string; message: string; queue: Track[] }) {
  const [bg, setBg] = useState('');
  const [content, setContent] = useState<Content>({ mode: 'auto', photo: '', messages: [] });
  const [tick, setTick] = useState(0);
  const [bursts, setBursts] = useState<{ id: number; x: number; y: number }[]>([]);
  useEffect(() => {
    const socket = getSocket();
    socket.on('break-content', setContent);
    socket.emit('get-break', { roomId });
    return () => { socket.off('break-content', setContent); };
  }, [roomId, on]);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setTick((n) => n + 1), 7000);
    return () => clearInterval(t);
  }, [on]);
  const texts = content.messages.length ? content.messages : [message, 'แตะจอเพื่อปล่อยประกายดาว', 'เพิ่มเพลงรอไว้ได้เลย'];
  const view = content.mode === 'auto' ? ['message', 'queue', content.photo ? 'photo' : 'message'][tick % 3] : content.mode;
  const photo = content.photo || bg;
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
    <div className={`brk v-${view} ${on ? 'on' : ''}`} aria-hidden={!on}
      onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setBursts((b) => [...b.slice(-5), { id: Date.now(), x: e.clientX - r.left, y: e.clientY - r.top }]);
      }}>
      {bursts.map((b) => (
        <svg key={b.id} className="burst" style={{ left: b.x, top: b.y }} viewBox="-50 -50 100 100">
          {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => <path key={a} transform={`rotate(${a})`} d="M0-22l4-10-4-10-4 10z" fill={a % 90 ? '#8ea2ff' : '#ffd36e'} />)}
        </svg>))}
      {photo && <img className="brk-bg" src={photo} alt="" />}
      <div className="brk-tools">
        <label>ใส่รูปพื้นหลัง<input type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} /></label>
        {bg && <button type="button" onClick={() => { setBg(''); localStorage.removeItem('brk-bg'); }}>เอารูปออก</button>}
      </div>
      <div className="brk-main"><strong>{clock}</strong><h2 key={tick} className={`fx${tick % 3}`}>{texts[tick % texts.length]}</h2></div>
      <div className="brk-side">
        <h3>คิวถัดไป {queue.length} เพลง</h3>
        {queue.slice(0, 6).map((t, i) => (
          <div className="q-card" key={t.videoId + i} style={{ animationDelay: `${i * 0.12}s` }}><em>{i + 1}</em><img src={t.thumbnail} alt="" /><span><b>{t.title}</b><small>{t.addedBy}</small></span></div>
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
