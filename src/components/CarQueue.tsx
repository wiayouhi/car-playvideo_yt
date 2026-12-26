'use client';
/* eslint-disable @next/next/no-img-element */

import { useLayoutEffect, useRef, useState } from 'react';

type Item = { id: string; title: string; thumbnail: string; addedBy: string };
type Row = { item: Item; gone: boolean };

export function CarQueue({ open, pinned, current, items }: { open: boolean; pinned?: boolean; current?: Item | null; items: Item[] }) {
  const sig = items.map((t) => t.id).join('|');
  const [state, setState] = useState<{ sig: string; rows: Row[] }>(() => ({ sig, rows: items.map((item) => ({ item, gone: false })) }));

  // keep removed songs on screen until their exit animation ends
  if (state.sig !== sig) {
    const rows: Row[] = items.map((item) => ({ item, gone: false }));
    state.rows.forEach((r, i) => {
      if (!items.some((t) => t.id === r.item.id)) rows.splice(Math.min(i, rows.length), 0, { item: r.item, gone: true });
    });
    setState({ sig, rows });
  }

  // glide rows to their new place when the order changes
  const nodes = useRef(new Map<string, HTMLLIElement>());
  const tops = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    nodes.current.forEach((el, id) => {
      const top = el.offsetTop;
      const before = tops.current.get(id);
      if (before !== undefined && before !== top) {
        el.animate([{ transform: `translateY(${before - top}px)` }, { transform: 'none' }], { duration: 480, easing: 'cubic-bezier(.22,1,.36,1)' });
      }
      tops.current.set(id, top);
    });
  });

  const drop = (id: string) => {
    nodes.current.delete(id);
    tops.current.delete(id);
    setState((s) => ({ ...s, rows: s.rows.filter((r) => !(r.gone && r.item.id === id)) }));
  };

  let n = 0;
  return (
    <aside className={`cq ${open ? 'on' : ''} ${pinned ? 'pin' : ''}`} aria-hidden={!open}>
      <div className="cq-inner">
        {current && (
          <div className="cq-now" key={current.id}>
            <img src={current.thumbnail} alt="" />
            <div>
              <span><i /><i /><i /> กำลังเล่น</span>
              <b>{current.title}</b>
              <small>ขอโดย {current.addedBy}</small>
            </div>
          </div>
        )}
        <h3>ต่อไป <em key={items.length}>{items.length}</em></h3>
        <ol>
          {state.rows.map(({ item, gone }) => {
            const pos = gone ? 0 : ++n;
            return (
              <li
                key={item.id}
                ref={(el) => { if (el) nodes.current.set(item.id, el); }}
                className={gone ? 'gone' : pos === 1 ? 'first' : ''}
                style={{ '--d': `${Math.min(pos, 8) * 60}ms` } as React.CSSProperties}
                onAnimationEnd={(e) => { if (gone && e.target === e.currentTarget) drop(item.id); }}
              >
                <em>{pos || ''}</em>
                <img src={item.thumbnail} alt="" />
                <div><b>{item.title}</b><small>{item.addedBy}</small></div>
              </li>
            );
          })}
        </ol>
        {!state.rows.length && <p>ยังไม่มีเพลงรอ สแกน QR เพื่อเพิ่มเพลงได้เลย</p>}
      </div>
    </aside>
  );
}
