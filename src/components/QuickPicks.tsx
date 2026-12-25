'use client';
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef } from 'react';
import { Check, Plus } from 'lucide-react';
import s from './QuickPicks.module.css';

type Pick = { videoId: string; title: string; thumbnail: string; channelTitle: string };

export function QuickPicks<T extends Pick>({ items, added, onAdd, loading }: { loading?: boolean; items: T[]; added: Record<string, boolean>; onAdd: (t: T) => void }) {
  const strip = useRef<HTMLDivElement>(null);

  // --p: 0 = card in the middle, 1 = one card away. CSS animates from it.
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    let frame = 0;
    const paint = () => {
      frame = 0;
      const mid = el.scrollLeft + el.clientWidth / 2;
      el.querySelectorAll<HTMLElement>('article').forEach((card) => {
        const d = (card.offsetLeft + card.offsetWidth / 2 - mid) / card.offsetWidth;
        card.style.setProperty('--d', String(Math.max(-1, Math.min(1, d))));
        card.style.setProperty('--p', String(Math.min(1, Math.abs(d))));
      });
    };
    const onScroll = () => { frame ||= requestAnimationFrame(paint); };
    paint();
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [items]);

  if (!items.length) return loading ? <div className={`skeleton ${s.skel}`} /> : null;
  return (
    // keep sideways swipes here, so the page does not switch tabs
    <section className={s.wrap} onTouchStart={(e) => e.stopPropagation()} onTouchEnd={(e) => e.stopPropagation()}>
      <h2>เลือกด่วน</h2>
      <div className={s.strip} ref={strip}>
        {items.slice(0, 8).map((t, i) => (
          <article key={t.videoId} data-picked={added[t.videoId] || undefined} style={{ animationDelay: `${i * 70}ms` }}>
            <img src={t.thumbnail} alt="" loading="lazy" />
            <div><b>{t.title}</b><small>{t.channelTitle}</small></div>
            <button type="button" aria-label={`เพิ่ม ${t.title}`} onClick={() => onAdd(t)}>
              {added[t.videoId] ? <Check key="ok" size={24} /> : <Plus key="add" size={26} />}
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}
