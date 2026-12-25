'use client';
/* eslint-disable @next/next/no-img-element */
import { Check, Plus, SkipForward } from 'lucide-react';

type Item = { videoId: string; title: string; thumbnail: string; channelTitle: string; duration?: string };

export function FeedList<T extends Item>({ items, added, onAdd, onNext }: {
  items: T[]; added: Record<string, boolean>; onAdd: (t: T) => void; onNext?: (t: T) => void;
}) {
  if (!items.length) return null;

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
  const card = (t: T, i: number) => (
    <article key={t.videoId} className={`fd-card ${added[t.videoId] ? 'picked' : ''}`} style={{ animationDelay: `${Math.min(i, 8) * 45}ms` }} onClick={addOnTap(t)}>
      <div className="fd-media">{cover(t)}{actions(t)}</div>
      <b>{t.title}</b>
      <span>{t.channelTitle}</span>
    </article>
  );

  return (
    <>
      <h3 className="fd-head">หยิบฟังเร็วๆ</h3>
      {/* inline overflowX กันการปัดแถวนี้ไปเปลี่ยนแท็บ */}
      <div className="fd-strip" style={{ overflowX: 'auto' }}>{items.slice(0, 8).map(card)}</div>
      {items.length > 8 && (
        <>
          <h3 className="fd-head">เลือกเพิ่มอีกเพียบ</h3>
          <div className="fd-grid">{items.slice(8).map(card)}</div>
        </>
      )}
    </>
  );
}
