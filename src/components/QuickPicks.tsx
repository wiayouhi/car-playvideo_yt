'use client';
/* eslint-disable @next/next/no-img-element */

import { Check, Plus } from 'lucide-react';

type Pick = { videoId: string; title: string; thumbnail: string; channelTitle: string };

export function QuickPicks<T extends Pick>({ items, added, onAdd }: { items: T[]; added: Record<string, boolean>; onAdd: (t: T) => void }) {
  if (!items.length) return null;
  return (
    <section className="qp">
      <h2>เลือกด่วน</h2>
      <div className="qp-strip">
        {items.slice(0, 8).map((t) => (
          <article key={t.videoId}>
            <img src={t.thumbnail} alt="" loading="lazy" />
            <div><b>{t.title}</b><small>{t.channelTitle}</small></div>
            <button type="button" aria-label={`เพิ่ม ${t.title}`} onClick={() => onAdd(t)}>{added[t.videoId] ? <Check size={24} /> : <Plus size={26} />}</button>
          </article>
        ))}
      </div>
    </section>
  );
}
