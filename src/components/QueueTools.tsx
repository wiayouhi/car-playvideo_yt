'use client';
import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Heart, ListStart, Lock, LockOpen, Plus, SkipForward } from 'lucide-react';
import { getSocket } from '@/lib/socket';

type Song = { id?: string; videoId: string; title: string; thumbnail: string; channelTitle: string; duration: string };
type Props = { roomId: string; hostSecret: string; canManage: boolean; locked?: boolean; hidden?: boolean; queue: Song[]; currentIndex: number; onAdd: (s: Song) => void; onRequestNext?: (s: Song) => void };

export default function QueueTools({ roomId, hostSecret, canManage, locked, hidden, queue, currentIndex, onAdd, onRequestNext }: Props) {
  const [favs, setFavs] = useState<Song[]>([]);
  useEffect(() => { try { setFavs(JSON.parse(localStorage.getItem('favorites') || '[]')); } catch { /* empty */ } }, []);
  const toggle = (s: Song) => {
    const next = favs.some((f) => f.videoId === s.videoId) ? favs.filter((f) => f.videoId !== s.videoId) : [s, ...favs];
    setFavs(next);
    try { localStorage.setItem('favorites', JSON.stringify(next)); } catch { /* full */ }
  };
  const act = (action: string, id?: string) => getSocket().emit('admin-queue', { roomId, hostSecret, action, id });
  const icon = (label: string, onClick: () => void, child: React.ReactNode) => (
    <button type="button" className="btn-icon" aria-label={label} title={label} onClick={onClick}>{child}</button>
  );
  const list = (title: string, songs: Song[], manage = false) => songs.length > 0 && (
    <section className="card sug">
      <h3 style={{ padding: 8, fontSize: 15 }}>{title}</h3>
      {songs.map((s, i) => (
        <div key={(s.id || s.videoId) + i} style={{ alignItems: 'center', gap: 8, padding: 6 }}>
          <img src={s.thumbnail} alt="" width={56} height={32} style={{ objectFit: 'cover', borderRadius: 6 }} />
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 13 }}>{s.title}</span>
          {manage ? <>
            {icon('เล่นเป็นเพลงถัดไป', () => act('next', s.id), <ListStart size={16} />)}
            {icon('เลื่อนขึ้น', () => act('up', s.id), <ArrowUp size={16} />)}
            {icon('เลื่อนลง', () => act('down', s.id), <ArrowDown size={16} />)}
          </> : <>
            {icon('เพลงโปรด', () => toggle(s), <Heart size={16} fill={favs.some((f) => f.videoId === s.videoId) ? '#ff2d55' : 'none'} />)}
            {icon('เพิ่มเข้าคิว', () => onAdd(s), <Plus size={16} />)}
            {onRequestNext && icon('ขอเล่นถัดไป', () => onRequestNext(s), <SkipForward size={16} />)}
          </>}
        </div>
      ))}
    </section>
  );
  const played = queue.slice(0, currentIndex < 0 ? queue.length : currentIndex).reverse().slice(0, 10);
  return (
    <div style={{ maxWidth: 860, margin: '16px auto' }}>
      {canManage && <button type="button" className="btn btn-secondary btn-sm" style={{ marginBottom: 12 }} onClick={() => act('lock')}>
        {locked ? <Lock size={14} /> : <LockOpen size={14} />} {locked ? 'ปิดรับเพลงอยู่ กดเพื่อเปิด' : 'ปิดรับเพลง'}
      </button>}
      {canManage && <button type="button" className="btn btn-secondary btn-sm" style={{ marginBottom: 12, marginLeft: 8 }} onClick={() => act('visibility')}>
        {hidden ? 'ห้องส่วนตัว (ซ่อนจากหน้าแรก)' : 'ห้องสาธารณะ กดเพื่อซ่อน'}
      </button>}
      {canManage && list('จัดลำดับคิว', queue.slice(currentIndex + 1), true)}
      {currentIndex >= 0 && list('กำลังเล่น', queue.slice(currentIndex, currentIndex + 1))}
      {list('เล่นไปแล้ว', played)}
      {list('เพลงโปรดของฉัน', favs)}
    </div>
  );
}
