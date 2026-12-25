'use client';
/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from 'react';

type Slide = { text: string; photo?: string; name?: string };

// ข้อความ / รูป ทีละอันเต็มจอ สลับพร้อมอนิเมชั่นเข้าออก
export function BreakSlides({ slides }: { slides: Slide[] }) {
  const [n, setN] = useState(0);
  const many = slides.length > 1;
  useEffect(() => {
    if (!many) return;
    const t = setInterval(() => setN((v) => v + 1), 7000);
    return () => clearInterval(t);
  }, [many]);
  const s = slides[n % slides.length];
  if (!s) return null;
  const size = Math.max(6, Math.min(16, 70 / Math.sqrt(Math.max(s.text.length, 4))));
  return (
    <div key={n} className={`bs ${many ? 'many' : ''}`}>
      {s.photo && <img src={s.photo} alt="" />}
      {s.text && <p style={{ fontSize: `clamp(24px, ${size}vmin, 200px)` }}>{s.text}</p>}
      {s.name && <small>{s.name}</small>}
    </div>
  );
}
