'use client';

import { useState } from 'react';
import { Crown } from 'lucide-react';
import type { BreakPost } from '@/lib/roomVote';

// 12 ช่องบนกระดาน: กระจายให้เต็มก่อน แล้วค่อยซ้อนทับ
const X = [0, .67, .34, 1, 0, .67, .34, 1, 0, .67, .34, 1];
const Y = [0, 0, .5, .5, 1, 1, 0, 0, .5, .5, 1, 1];
const clamp = (v: number) => Math.max(0, Math.min(1, v));

function spot(key: string, slot = 0) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
  return {
    ['--x' as string]: clamp(X[slot] + ((h % 100) - 50) / 1000),
    ['--y' as string]: clamp(Y[slot] + (((h >>> 10) % 100) - 50) / 700),
    rotate: `${((h >>> 20) % 11) - 5}deg`,
  };
}

export default function PinBoard({ posts, messages = [] }: { posts: BreakPost[]; messages?: string[] }) {
  const texts = messages.filter((m) => m.trim()).map((m, i) => ({ id: 'm' + i + m, m }));
  const ids = [...texts, ...posts].map((item) => item.id);
  const [slots, setSlots] = useState<Record<string, number>>({});
  if (ids.some((id) => slots[id] === undefined)) {
    // ใบเดิมอยู่ช่องเดิมเสมอ ใบใหม่ไปช่องที่ว่างที่สุด
    const next: Record<string, number> = {};
    const used: number[] = X.map(() => 0);
    for (const id of ids) if (slots[id] !== undefined) used[(next[id] = slots[id])]++;
    for (const id of ids) if (next[id] === undefined) used[(next[id] = used.indexOf(Math.min(...used)))]++;
    setSlots(next);
  }

  return (
    <div className="pin-board">
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Itim&display=swap" precedence="default" />
      {texts.map(({ id, m }) => (
        <figure key={id} className="pin-note pin-admin" style={spot(id, slots[id])}>
          <figcaption><b>{m}</b></figcaption>
        </figure>
      ))}
      {posts.map((p) => (
        <figure key={p.id} className={`pin-note pin-${p.style} ${p.photo ? 'has-photo' : ''}`} style={spot(p.id, slots[p.id])}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {p.photo && <img src={p.photo} alt={p.text || 'รูปจาก ' + p.author} />}
          <figcaption>
            {p.text && <b>{p.text}</b>}
            <small>{p.isAdmin && <Crown size={12} />} {p.author}</small>
          </figcaption>
        </figure>
      ))}
      {!posts.length && <p className="pin-empty">ส่งข้อความหรือรูปจากมือถือ มาแปะบนกระดานนี้ได้เลย</p>}
    </div>
  );
}
