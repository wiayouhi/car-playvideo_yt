'use client';
/* eslint-disable @next/next/no-img-element */
import { Check, Plus, SkipForward } from 'lucide-react';

type Item = { videoId: string; title: string; thumbnail: string; channelTitle: string; duration?: string };

export function FeedList<T extends Item>({ items, added, onAdd, onNext }: {
  items: T[]; added: Record<string, boolean>; onAdd: (t: T) => void; onNext?: (t: T) => void;
}) {
  const [top, ...rest] = items;
  if (!top) return null;

  const cover = (t: T) => (
    <div className="fd-cover">
      <img src={t.thumbnail} alt="" loading="lazy" decoding="async" />
      {t.duration && <small>{t.duration}</small>}
    </div>
  );
  const actions = (t: T) => (
    <div className="fd-actions">
      {onNext && <button type="button" className="fd-next" title="ขอเล่นถัดไป" aria-label={`ขอเล่นถัดไป ${t.title}`} onClick={() => onNext(t)}><SkipForward size={16} /></button>}
      <button type="button" className={`fd-add ${added[t.videoId] ? 'done' : ''}`} title="เพิ่มเข้าคิว" aria-label={`เพิ่มเข้าคิว ${t.title}`} onClick={() => onAdd(t)}>
        {added[t.videoId] ? <Check size={18} /> : <Plus size={20} />}
      </button>
    </div>
  );
  const addOnTap = (t: T) => (e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest('button')) onAdd(t); };
  const card = (t: T) => (
    <article key={t.videoId} className="fd-card" onClick={addOnTap(t)}>
      <div className="fd-media">{cover(t)}{actions(t)}</div>
      <b>{t.title}</b>
      <span>{t.channelTitle}</span>
    </article>
  );

  return (
    <>
      <div className="fd-top" onClick={addOnTap(top)}>
        {cover(top)}
        <div>
          <em>แนะนำเด่น</em>
          <b>{top.title}</b>
          <span>{top.channelTitle}</span>
          {actions(top)}
        </div>
      </div>
      {rest.length > 0 && (
        <>
          <h3 className="fd-head">หยิบฟังเร็วๆ</h3>
          {/* inline overflowX กันการปัดแถวนี้ไปเปลี่ยนแท็บ */}
          <div className="fd-strip" style={{ overflowX: 'auto' }}>{rest.slice(0, 8).map(card)}</div>
        </>
      )}
      {rest.length > 8 && (
        <>
          <h3 className="fd-head">เลือกเพิ่มอีกเพียบ</h3>
          <div className="fd-grid">{rest.slice(8).map(card)}</div>
        </>
      )}
    </>
  );
}
