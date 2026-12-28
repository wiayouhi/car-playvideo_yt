'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import './marquee-title.css';

const HOLD = 3600; // เวลาแสดงแต่ละช่วง (ms)
const LEAVE = 700; // เวลาสลายก่อนขึ้นช่วงใหม่ (ms)

const split = (text: string, granularity: 'word' | 'grapheme') =>
  typeof Intl.Segmenter === 'function'
    ? Array.from(new Intl.Segmenter('th', { granularity }).segment(text), (s) => s.segment)
    : granularity === 'word' ? text.split(/(\s+)/) : Array.from(text);

// อักษรที่ต้องเชื่อมรูปกัน (อาหรับ อินเดีย ฯลฯ) ขยับทีละคำ ไม่แยกตัว
const units = (text: string) => split(text, /[\u0590-\u08FF\u0900-\u0DFF\u1780-\u17FF]/.test(text) ? 'word' : 'grapheme');

// ชื่อเพลงบรรทัดเดียว ถ้ายาวเกินจะแบ่งเป็นช่วงแล้วสลับให้เห็นครบ
export default function MarqueeTitle({ text, className }: { text: string; className: string }) {
  const box = useRef<HTMLHeadingElement>(null);
  const [pages, setPages] = useState<string[]>([text]);
  const [page, setPage] = useState(0);
  const [leaving, setLeaving] = useState(false);

  useLayoutEffect(() => {
    const el = box.current;
    const ctx = document.createElement('canvas').getContext('2d');
    if (!el || !ctx) return;
    let last = '';
    let alive = true; // กันชื่อเพลงเก่าเขียนทับหลังเปลี่ยนเพลง
    const fit = () => {
      const style = getComputedStyle(el);
      ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const spacing = parseFloat(style.letterSpacing) || 0;
      const size = (t: string) => ctx.measureText(t).width + spacing * t.length;
      const max = el.clientWidth - 12;
      let next = [text];
      if (max > 0 && size(text) > max && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const target = size(text) / Math.ceil(size(text) / max); // แบ่งให้แต่ละช่วงยาวใกล้กัน
        next = [];
        let line = '';
        for (const word of split(text, 'word').flatMap((w) => (size(w) > max ? split(w, 'grapheme') : [w]))) {
          if (line.trim() && word.trim() && (size(line + word) > max || size(line) >= target)) {
            next.push(line.trim());
            line = '';
          }
          line += word;
        }
        if (line.trim()) next.push(line.trim());
      }
      const key = next.join('\n');
      if (key === last) return;
      last = key;
      setPages(next); setPage(0); setLeaving(false);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    document.fonts?.ready.then(() => { if (alive) { last = ''; fit(); } });
    fit();
    return () => { alive = false; observer.disconnect(); };
  }, [text]);

  useEffect(() => {
    if (pages.length < 2) return;
    const out = window.setTimeout(() => setLeaving(true), HOLD);
    const next = window.setTimeout(() => { setLeaving(false); setPage((p) => (p + 1) % pages.length); }, HOLD + LEAVE);
    return () => { window.clearTimeout(out); window.clearTimeout(next); };
  }, [pages, page]);

  const shown = pages[page] ?? text;
  const letters = units(shown);
  const step = Math.min(32, 600 / letters.length);

  return (
    <h2 ref={box} className={'mq' + (pages.length > 1 ? ' is-paged' : '') + (leaving ? ' is-leaving' : '')} title={text} aria-label={text}>
      <span className={'mq-line ' + className} aria-hidden="true" key={page + shown}>
        {letters.map((letter, i) => <span key={i} style={{ '--d': `${i * step}ms` } as CSSProperties}>{letter}</span>)}
      </span>
      {pages.length > 1 && (
        <span className="mq-dots" aria-hidden="true">{pages.map((_, i) => <i key={i} className={i === page ? 'on' : ''} />)}</span>
      )}
    </h2>
  );
}
