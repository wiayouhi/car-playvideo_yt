'use client';
import { useEffect, useRef, useState } from 'react';

export function Loader({ text = 'กำลังหาเพลง...' }: { text?: string }) {
  return (
    <div className="so-load" role="status">
      <svg width="56" height="56" viewBox="0 0 56 56" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round">
        <circle cx="28" cy="28" r="23" strokeDasharray="40 105"><animateTransform attributeName="transform" type="rotate" from="0 28 28" to="360 28 28" dur="1s" repeatCount="indefinite" /></circle>
        {[20, 28, 36].map((x, i) => <path key={x} d={`M${x} 22V34`}><animate attributeName="d" values={`M${x} 25V31;M${x} 19V37;M${x} 25V31`} dur=".8s" begin={`${i * 0.15}s`} repeatCount="indefinite" /></path>)}
      </svg>
      {text}
    </div>
  );
}

// เลื่อนถึงท้ายรายการแล้วโหลดต่อ
export function LoadMore({ onMore }: { onMore: () => Promise<void> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (busy || !ref.current) return;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      setBusy(true);
      onMore().catch(() => {}).finally(() => setTimeout(() => setBusy(false), 600));
    }, { rootMargin: '300px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [busy, onMore]);
  return <div ref={ref} style={{ minHeight: 40 }}>{busy && <Loader text="กำลังโหลดเพิ่ม..." />}</div>;
}

export function PullRefresh({ onRefresh }: { onRefresh: () => void }) {
  const [pull, setPull] = useState(0);
  useEffect(() => {
    let y: number | null = null, d = 0;
    const start = (e: TouchEvent) => { y = window.scrollY <= 0 && !(e.target as HTMLElement).closest('.so,.np,.drag-grip') ? e.touches[0].clientY : null; d = 0; };
    const move = (e: TouchEvent) => { if (y !== null) setPull(d = Math.max(0, Math.min(110, (e.touches[0].clientY - y) / 2))); };
    const end = () => { if (d > 70) onRefresh(); d = 0; y = null; setPull(0); };
    window.addEventListener('touchstart', start); window.addEventListener('touchmove', move); window.addEventListener('touchend', end);
    return () => { window.removeEventListener('touchstart', start); window.removeEventListener('touchmove', move); window.removeEventListener('touchend', end); };
  }, [onRefresh]);
  return <div className="pull" style={{ height: pull, opacity: pull / 70 }}>{pull > 70 ? 'ปล่อยเพื่อรีเฟรช' : 'ดึงลงเพื่อรีเฟรช'}</div>;
}
