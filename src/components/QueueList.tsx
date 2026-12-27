'use client';
import { memo, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, GripVertical, Heart, ListStart, MoreHorizontal, Play, Plus, SkipForward, Trash2 } from 'lucide-react';
import { getSocket } from '@/lib/socket';
import { useDragSort } from '@/lib/useDragSort';

type Song = { id: string; videoId: string; title: string; thumbnail: string; channelTitle?: string; duration?: string; addedBy: string; ownerId?: string };
type Props = {
  queue: Song[]; currentIndex: number; canControl: boolean; canRemoveOwn?: boolean; myId?: string; locked?: boolean; skipLabel: string;
  onSkip: () => void; onNext: (id: string) => void; onJump: (id: string) => void; onRemove: (id: string) => void;
  onPlayNow: (id: string, index: number) => void; onMove?: (action: 'next' | 'up' | 'down', id: string) => void; onAdd: (s: Song) => void;
  onReorder?: (id: string, toId: string) => void;
};

const seconds = (d = '') => (/^\d+(:\d+)+$/.test(d) ? d.split(':').reduce((t, n) => t * 60 + Number(n), 0) : 0);
const clock = (ms: number) => new Date(ms).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
const favorite = (s: Song) => {
  try {
    const list: Song[] = JSON.parse(localStorage.getItem('favorites') || '[]');
    const next = list.some((f) => f.videoId === s.videoId) ? list.filter((f) => f.videoId !== s.videoId) : [s, ...list];
    localStorage.setItem('favorites', JSON.stringify(next));
    window.dispatchEvent(new Event('favorites'));
  } catch { /* storage unavailable */ }
};

const Row = memo(function Row({ song, label, eta, open, mine, grip, onToggle, children }: { song: Song; label: string; eta?: string; open: boolean; mine?: boolean; grip?: React.ReactNode; onToggle: (id: string) => void; children: React.ReactNode }) {
  return (
    <li className={`ql-row ${open ? 'open' : ''}`}>
      <div className="ql-line">
      <button type="button" className="ql-main" aria-expanded={open} onClick={() => onToggle(song.id)}>
        <em>{label}</em>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={song.thumbnail} alt="" loading="lazy" decoding="async" draggable={false} />
        <span><b>{song.title}</b><small>{mine ? 'เพลงของคุณ' : `ขอโดย ${song.addedBy}`}{song.duration ? ` · ${song.duration}` : ''}</small>{eta && <small className="ql-eta">{eta}</small>}</span>
        <MoreHorizontal size={18} />
      </button>
      {grip}
      </div>
      {open && <div className="ql-acts">{children}</div>}
    </li>
  );
});

export default function QueueList(p: Props) {
  const [open, setOpen] = useState('');
  const [limit, setLimit] = useState(30);
  const [history, setHistory] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const progress = useRef({ videoId: '', time: 0, at: 0 });
  const toggle = useRef((id: string) => setOpen((v) => (v === id ? '' : id))).current;
  const current = p.queue[p.currentIndex];
  const upcoming = current ? p.queue.slice(p.currentIndex + 1) : [];
  const played = p.queue.slice(0, current ? p.currentIndex : p.queue.length).reverse();
  const { sorted, listRef, grip } = useDragSort(upcoming.slice(0, limit), p.onReorder);
  const isMine = (s: Song) => Boolean(p.myId) && s.ownerId === p.myId;

  useEffect(() => {
    const socket = getSocket();
    const onProgress = (d: { time: number; videoId?: string }) => { if (Number.isFinite(d?.time)) progress.current = { videoId: d.videoId || '', time: d.time, at: Date.now() }; };
    socket.on('progress', onProgress);
    const t = setInterval(() => setNow(Date.now()), 10000);
    return () => { socket.off('progress', onProgress); clearInterval(t); };
  }, []);

  // เวลาที่จะได้ฟัง = เวลาที่เหลือของเพลงปัจจุบัน + ความยาวเพลงก่อนหน้า
  const pr = progress.current;
  const elapsed = current && pr.videoId === current.videoId ? pr.time : 0;
  let wait = current ? Math.max(0, (seconds(current.duration) || 210) - elapsed) : 0;
  const etas = [...sorted, ...upcoming.slice(limit)].map((s) => {
    const text = wait < 60 ? `อีกไม่ถึง 1 นาที · ประมาณ ${clock(now + wait * 1000)} น.` : `อีกราว ${Math.round(wait / 60)} นาที · ประมาณ ${clock(now + wait * 1000)} น.`;
    wait += seconds(s.duration) || 210;
    return text;
  });

  const act = (label: string, icon: React.ReactNode, run: () => void, danger = false) => (
    <button type="button" className={danger ? 'danger' : ''} onClick={run}>{icon}{label}</button>
  );
  const remove = (s: Song, waiting = false) => (p.canControl || (waiting && p.canRemoveOwn && isMine(s))) && act('ลบ', <Trash2 size={15} />, () => p.onRemove(s.id), true);
  const fav = (s: Song) => act('เพลงโปรด', <Heart size={15} />, () => favorite(s));

  return (
    <div className="ql">
      {current && (
        <section className="ql-now">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={current.thumbnail} alt="" />
          <div><small>กำลังเล่น · ขอโดย {current.addedBy}</small><b>{current.title}</b>
            <div className="ql-acts">
              {!p.locked && act(p.skipLabel, <SkipForward size={15} />, p.onSkip)}
              {fav(current)}{remove(current)}
            </div>
          </div>
        </section>
      )}
      {upcoming.length > 0 && <h3>ต่อไป {upcoming.length} เพลง</h3>}
      {p.onReorder && upcoming.length > 1 && <small className="ql-hint">ลากปุ่ม <GripVertical size={13} /> เพื่อสลับลำดับเพลง</small>}
      <ul ref={listRef} className="drag-list">
        {sorted.map((s, i) => {
          // สมาชิกจัดการได้เฉพาะเพลงที่ตัวเองขอ
          const mayAsk = !p.locked && (p.canControl || isMine(s));
          return (
            <Row key={s.id} song={s} label={String(i + 1)} eta={etas[i]} open={open === s.id} mine={isMine(s)} onToggle={toggle}
              grip={p.onReorder && sorted.length > 1 && <button type="button" className="drag-grip" aria-label={`ย้าย ${s.title} (ลาก หรือกดลูกศรขึ้นลง)`} {...grip(s.id)}><GripVertical size={20} /></button>}>
              {mayAsk && i > 0 && act(p.canControl ? 'เล่นถัดไป' : 'ขอแซงคิว', <ListStart size={15} />, () => p.onNext(s.id))}
              {mayAsk && act(p.canControl ? 'เล่นเลย' : 'ขอข้ามไปเพลงนี้', <Play size={15} />, () => p.onJump(s.id))}
              {p.onMove && i > 0 && act('เลื่อนขึ้น', <ArrowUp size={15} />, () => p.onMove!('up', s.id))}
              {p.onMove && i < upcoming.length - 1 && act('เลื่อนลง', <ArrowDown size={15} />, () => p.onMove!('down', s.id))}
              {fav(s)}{remove(s, true)}
            </Row>
          );
        })}
      </ul>
      {upcoming.length > limit && <button type="button" className="ql-more" onClick={() => setLimit(limit + 30)}>ดูเพิ่มอีก {upcoming.length - limit} เพลง</button>}
      {played.length > 0 && (
        <>
          <button type="button" className={`ql-more ${history ? 'open' : ''}`} onClick={() => setHistory(!history)}>เล่นไปแล้ว {played.length} เพลง <ChevronDown size={16} /></button>
          {history && <ul>
            {played.slice(0, limit).map((s) => (
              <Row key={s.id} song={s} label="✓" open={open === s.id} onToggle={toggle}>
                {act('เพิ่มอีกครั้ง', <Plus size={15} />, () => p.onAdd(s))}
                {p.canControl && act('เล่นเลย', <Play size={15} />, () => p.onPlayNow(s.id, p.queue.indexOf(s)))}
                {fav(s)}{remove(s)}
              </Row>
            ))}
          </ul>}
        </>
      )}
    </div>
  );
}
