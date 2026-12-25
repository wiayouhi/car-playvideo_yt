'use client';
/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from 'react';
import { Crown } from 'lucide-react';
import type { BreakPost } from '@/lib/roomVote';

// รูปพื้นหลังเห็นเต็มทั้งรูป ด้านหลังเป็นรูปเดียวกันเบลอเติมขอบ
export function BreakBackdrop({ images }: { images: string[] }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (images.length < 2) return;
    const t = setInterval(() => setN((v) => v + 1), 8000);
    return () => clearInterval(t);
  }, [images.length]);
  return (
    <div className="bd" aria-hidden="true">
      {images.map((src, i) => (
        <div key={i} className={i === n % images.length ? 'on' : ''}>
          <img src={src} alt="" />
          <img src={src} alt="" />
        </div>
      ))}
    </div>
  );
}

export function BreakComments({ posts, max = 6 }: { posts: BreakPost[]; max?: number }) {
  const list = [...posts].sort((a, b) => a.createdAt - b.createdAt).slice(-max);
  return (
    <ul className="cm">
      {list.map((p) => (
        <li key={p.id}>
          <i>{(p.author || '?').slice(0, 1)}</i>
          <div>
            <b>{p.author}{p.isAdmin && <Crown size={12} />}</b>
            {p.text && <p>{p.text}</p>}
            {p.photo && <img src={p.photo} alt="" />}
          </div>
        </li>
      ))}
    </ul>
  );
}
