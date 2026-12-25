'use client';
/* eslint-disable @next/next/no-img-element */

import { useEffect, useState } from 'react';

/** Tints the whole page with the most vivid colour of the current cover. */
export function CoverTheme({ src }: { src?: string }) {
  useEffect(() => {
    if (!src) return;
    let live = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!live) return;
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 24;
        const g = c.getContext('2d')!;
        g.drawImage(img, 0, 0, 24, 24);
        const d = g.getImageData(0, 0, 24, 24).data;
        // group pixels by hue and keep the three strongest groups
        const bins = Array.from({ length: 12 }, () => ({ w: 0, x: 0, y: 0 }));
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], gr = d[i + 1], bl = d[i + 2];
          const max = Math.max(r, gr, bl), c = max - Math.min(r, gr, bl);
          if (c < 24 || max < 40) continue;
          const hue = (60 * (max === r ? (gr - bl) / c : max === gr ? 2 + (bl - r) / c : 4 + (r - gr) / c) + 360) % 360;
          const bin = bins[Math.floor(hue / 30)];
          const rad = (hue * Math.PI) / 180;
          bin.w += c; bin.x += Math.cos(rad) * c; bin.y += Math.sin(rad) * c;
        }
        const top = bins.filter((n) => n.w > 0).sort((m, n) => n.w - m.w)
          .map((n) => Math.round((Math.atan2(n.y, n.x) * 180) / Math.PI + 360) % 360);
        const grey = !top.length;
        const first = grey ? 220 : top[0];
        // สีรองต้องห่างกันอย่างน้อย 60 องศา ชิ้นส่วนจะได้ตัดกัน
        const hues = [first];
        for (const h of [...top.slice(1), first + 150, first + 210, first + 90]) {
          if (hues.length < 3 && hues.every((p) => Math.abs(((h - p + 540) % 360) - 180) >= 60)) hues.push(h % 360);
        }
        ['--accent', '--accent2', '--accent3'].forEach((name, i) => {
          document.documentElement.style.setProperty(name, `hsl(${(hues[i] + 360) % 360} ${grey ? 12 : 72}% 60%)`);
        });
        document.documentElement.classList.add('covered');
      } catch {
        // cover without CORS: keep the current colour
      }
    };
    img.src = src;
    return () => { live = false; };
  }, [src]);

  useEffect(() => () => {
    ['--accent', '--accent2', '--accent3'].forEach((n) => document.documentElement.style.removeProperty(n));
    document.documentElement.classList.remove('covered');
  }, []);

  return null;
}

/** The old cover melts into the new one when the track changes. */
export function CoverMorph({ id, src, title }: { id: string; src: string; title: string }) {
  const [pair, setPair] = useState({ id, src, old: '' });
  if (pair.id !== id) setPair({ id, src, old: pair.src });
  if (!pair.old) return null;
  return (
    <div className="morph" key={pair.id} aria-hidden="true" onAnimationEnd={(e) => { if (e.target === e.currentTarget) setPair((p) => ({ ...p, old: '' })); }}>
      <img className="morph-bg" src={pair.src} alt="" />
      <div className="morph-art">
        <img className="morph-old" src={pair.old} alt="" />
        <img className="morph-new" src={pair.src} alt="" />
      </div>
      <b>{title}</b>
    </div>
  );
}

/** Marks the page while the person scrolls down, so the player can tuck in. */
export function DockOnScroll() {
  useEffect(() => {
    const root = document.documentElement;
    const last = new WeakMap<EventTarget, number>();
    const onScroll = (e: Event) => {
      const el = e.target === document ? document.scrollingElement! : (e.target as HTMLElement);
      const y = el.scrollTop;
      const before = last.get(el) ?? 0;
      if (Math.abs(y - before) < 8) return; // ignores sideways strips and jitter
      root.classList.toggle('dock-low', y > before && y > 80);
      last.set(el, y);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      root.classList.remove('dock-low');
    };
  }, []);
  return null;
}
