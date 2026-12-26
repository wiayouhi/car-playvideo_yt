'use client';
import { useEffect } from 'react';

// ให้แถวเลื่อนข้างบนคอมลากด้วยเมาส์และหมุนลูกกลิ้งได้
function row(t: EventTarget | null) {
  for (let el = t as HTMLElement | null; el && el !== document.body; el = el.parentElement) {
    if (el.matches?.('input,textarea,select')) return null;
    if (el.scrollWidth > el.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return el;
  }
  return null;
}

export default function DragScroll() {
  useEffect(() => {
    let el: HTMLElement | null = null, x = 0, left = 0, moved = false;
    const down = (e: MouseEvent) => { moved = false; el = e.button === 0 ? row(e.target) : null; if (el) { x = e.clientX; left = el.scrollLeft; } };
    const move = (e: MouseEvent) => {
      if (!el) return;
      if (!moved && Math.abs(e.clientX - x) < 6) return;
      moved = true;
      el.classList.add('dragging');
      el.scrollLeft = left - (e.clientX - x);
      window.getSelection()?.removeAllRanges();
      e.preventDefault();
    };
    const up = () => { el?.classList.remove('dragging'); el = null; };
    const click = (e: MouseEvent) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } };
    const drag = (e: DragEvent) => { if (row(e.target)) e.preventDefault(); };
    const wheel = (e: WheelEvent) => {
      const r = row(e.target);
      if (!r || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || r.scrollHeight > r.clientHeight + 2) return;
      const next = Math.max(0, Math.min(r.scrollWidth - r.clientWidth, r.scrollLeft + e.deltaY));
      if (Math.abs(next - r.scrollLeft) < 1) return;
      r.scrollLeft = next;
      e.preventDefault();
    };
    window.addEventListener('mousedown', down); window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
    window.addEventListener('click', click, true); window.addEventListener('dragstart', drag);
    window.addEventListener('wheel', wheel, { passive: false });
    return () => {
      window.removeEventListener('mousedown', down); window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up);
      window.removeEventListener('click', click, true); window.removeEventListener('dragstart', drag); window.removeEventListener('wheel', wheel);
    };
  }, []);
  return null;
}
