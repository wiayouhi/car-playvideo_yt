'use client';
import { useEffect, useRef, useState } from 'react';

const scrollParent = (el: HTMLElement) => {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
};

// ลากเรียงรายการ ใช้ได้ทั้งนิ้วและเมาส์ ลูกของกล่องที่ผูก listRef ต้องเรียงตรงกับ sorted
export function useDragSort<T extends { id?: string }>(items: T[], onDrop?: (id: string, toId: string) => void) {
  const list = useRef<HTMLElement | null>(null);
  const cancel = useRef<() => void>(() => {});
  const sig = items.map((t) => t.id).join('|');
  // แสดงลำดับใหม่ทันทีระหว่างรอเซิร์ฟเวอร์ตอบ
  const [moved, setMoved] = useState<{ sig: string; ids: (string | undefined)[] } | null>(null);
  const sorted = moved?.sig === sig ? moved.ids.map((id) => items.find((t) => t.id === id)!) : items;

  useEffect(() => () => cancel.current(), [sig]); // คิวเปลี่ยนระหว่างลาก: ยกเลิกการลาก
  useEffect(() => {
    if (!moved) return;
    const t = setTimeout(() => setMoved(null), 3000); // เซิร์ฟเวอร์ไม่รับ: กลับลำดับเดิม
    return () => clearTimeout(t);
  }, [moved]);

  const commit = (from: number, to: number) => {
    const ids = sorted.map((t) => t.id);
    const id = ids[from];
    const toId = ids[to];
    if (from === to || !id || !toId) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    setMoved({ sig, ids });
    onDrop?.(id, toId);
  };

  const start = (id: string, e: React.PointerEvent) => {
    const box = list.current;
    if (!box || e.button !== 0) return;
    e.preventDefault();
    cancel.current();
    const rows = Array.from(box.children) as HTMLElement[];
    const from = sorted.findIndex((t) => t.id === id);
    const row = rows[from];
    if (!row) return;
    const gap = rows.length > 1 ? rows[1].offsetTop - rows[0].offsetTop - rows[0].offsetHeight : 0;
    const scroller = scrollParent(box);
    const startY = e.clientY;
    const startInList = e.clientY - box.getBoundingClientRect().top;
    let y = e.clientY;
    let to = from;
    let frame = 0;

    const place = () => {
      // คิดตำแหน่งเทียบกับตัวรายการ จึงยังตรงแม้หน้าเลื่อนระหว่างลาก
      const dy = y - box.getBoundingClientRect().top - startInList;
      row.style.transform = `translateY(${dy}px)`;
      const center = row.offsetTop + row.offsetHeight / 2 + dy;
      to = from;
      rows.forEach((r, i) => {
        const middle = r.offsetTop + r.offsetHeight / 2;
        if (i < from && center < middle) to = Math.min(to, i);
        if (i > from && center > middle) to = Math.max(to, i);
      });
      const shift = row.offsetHeight + gap;
      rows.forEach((r, i) => {
        if (i === from) return;
        const s = i >= to && i < from ? shift : i <= to && i > from ? -shift : 0;
        r.style.transform = s ? `translateY(${s}px)` : '';
      });
    };

    // ลากเข้าใกล้ขอบจอแล้วเลื่อนหน้าให้ (ขอบล่างเผื่อแถบเมนูกับมินิเพลเยอร์)
    const autoScroll = () => {
      const view = scroller?.getBoundingClientRect();
      const top = view ? view.top + 60 : 100;
      const bottom = view ? view.bottom - 60 : window.innerHeight - 180;
      const speed = y < top && y < startY - 8 ? -Math.min(14, (top - y) / 5 + 2)
        : y > bottom && y > startY + 8 ? Math.min(14, (y - bottom) / 5 + 2) : 0;
      if (speed) { (scroller || window).scrollBy(0, speed); place(); }
      frame = requestAnimationFrame(autoScroll);
    };

    const move = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) { y = ev.clientY; place(); } };
    const finish = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', stop);
      delete box.dataset.sorting; // ปิด transition ก่อน แถวจะได้ไม่เด้งตอนสลับจริง
      delete row.dataset.dragging;
      rows.forEach((r) => { r.style.transform = ''; });
      cancel.current = () => {};
    };
    const up = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) { finish(); commit(from, to); } };
    const stop = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) finish(); };

    box.dataset.sorting = '1';
    row.dataset.dragging = '1';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', stop);
    cancel.current = finish;
    frame = requestAnimationFrame(autoScroll);
  };

  return {
    sorted,
    listRef: (el: HTMLElement | null) => { list.current = el; },
    grip: (id: string) => ({
      onPointerDown: (e: React.PointerEvent) => start(id, e),
      onKeyDown: (e: React.KeyboardEvent) => {
        const from = sorted.findIndex((t) => t.id === id);
        const to = e.key === 'ArrowUp' ? from - 1 : e.key === 'ArrowDown' ? from + 1 : -1;
        if (to < 0 || to >= sorted.length) return;
        e.preventDefault();
        commit(from, to);
      },
    }),
  };
}
