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
        const sum = [0, 0, 0];
        let total = 0;
        for (let i = 0; i < d.length; i += 4) {
          const rgb = [d[i], d[i + 1], d[i + 2]];
          const w = (Math.max(...rgb) - Math.min(...rgb)) ** 2 + 1;
          rgb.forEach((v, k) => { sum[k] += v * w; });
          total += w;
        }
        const rgb = sum.map((v) => v / total);
        // lift dark covers, but keep white text readable
        const k = 190 / Math.max(...rgb, 1);
        document.documentElement.style.setProperty('--accent', `rgb(${rgb.map((v) => Math.round(v * k)).join(',')})`);
        document.documentElement.classList.add('covered');
      } catch {
        // cover without CORS: keep the current colour
      }
    };
    img.src = src;
    return () => { live = false; };
  }, [src]);

  useEffect(() => () => {
    document.documentElement.style.removeProperty('--accent');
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
