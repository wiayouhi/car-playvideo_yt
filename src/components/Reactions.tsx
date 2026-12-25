'use client';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Crown, Flame, Heart, HeartCrack, Laugh, Music, PartyPopper, Rocket, Sparkles, Star, ThumbsUp, Zap } from 'lucide-react';
import s from './Reactions.module.css';

// id ต้องไม่เกิน 8 ตัวอักษร เพราะ server ตัดข้อความที่ 8
const LIST = [
  { id: 'heart', label: 'หัวใจ', Icon: Heart, color: '#ff4d6d' },
  { id: 'fire', label: 'ไฟลุก', Icon: Flame, color: '#ff8a3d' },
  { id: 'like', label: 'ถูกใจ', Icon: ThumbsUp, color: '#4da3ff' },
  { id: 'party', label: 'ปาร์ตี้', Icon: PartyPopper, color: '#c77dff' },
  { id: 'music', label: 'เพลงเพราะ', Icon: Music, color: '#3ddc97' },
  { id: 'star', label: 'ดาว', Icon: Star, color: '#ffd23f' },
  { id: 'laugh', label: 'ขำ', Icon: Laugh, color: '#ffb703' },
  { id: 'zap', label: 'มันส์', Icon: Zap, color: '#f9f871' },
  { id: 'sparkle', label: 'ว้าว', Icon: Sparkles, color: '#7ae7ff' },
  { id: 'rocket', label: 'สุดยอด', Icon: Rocket, color: '#ff6fb5' },
  { id: 'crown', label: 'ตัวแม่', Icon: Crown, color: '#f4c04e' },
  { id: 'sad', label: 'เศร้า', Icon: HeartCrack, color: '#9db4ff' },
];
const find = (id: string) => LIST.find((r) => r.id === id) || LIST[0];
export const reactionLabel = (id: string) => find(id).label;

export function ReactionIcon({ id, size }: { id: string; size: number }) {
  const { Icon, color } = find(id);
  return <Icon size={size} color={color} fill={color} fillOpacity={0.3} />;
}

export function ReactionButton({ onSend }: { onSend: (id: string) => void }) {
  const [bottom, setBottom] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  const [fly, setFly] = useState<{ key: number; id: string; x: number; y: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const armed = useRef(false);
  const send = (id: string) => {
    const r = btn.current?.getBoundingClientRect();
    if (r) setFly({ key: Date.now(), id, x: r.x + r.width / 2, y: r.y });
    onSend(id);
  }; // กันการปล่อยนิ้วหลังกดค้างไปปิดเมนูทันที

  const cancel = () => clearTimeout(timer.current);
  const open = (el: HTMLElement) => {
    cancel();
    held.current = true;
    armed.current = false;
    setBottom(window.innerHeight - el.getBoundingClientRect().top + 14);
  };
  const close = () => { held.current = false; setBottom(null); };

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`mp-love ${s.love}`}
        aria-label="ส่งหัวใจ กดค้างเพื่อเลือกรีแอคชันอื่น"
        onPointerDown={(e) => { const el = e.currentTarget; held.current = false; cancel(); timer.current = setTimeout(() => open(el), 350); }}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onContextMenu={(e) => { e.preventDefault(); open(e.currentTarget); }}
        onClick={(e) => { e.stopPropagation(); if (!held.current) send('heart'); held.current = false; }}
      >
        <ReactionIcon id="heart" size={20} />
      </button>
      {fly && createPortal(
        <span key={fly.key} className={s.fly} style={{ left: fly.x, top: fly.y }} onAnimationEnd={() => setFly(null)}><ReactionIcon id={fly.id} size={64} /></span>,
        document.body,
      )}
      {bottom !== null && createPortal(
        <div
          className={s.veil}
          onPointerDown={(e) => { armed.current = e.target === e.currentTarget; }}
          onClick={(e) => { e.stopPropagation(); if (armed.current && e.target === e.currentTarget) close(); }}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
        >
          <div className={s.tray} style={{ bottom }}>
            {LIST.map(({ id, label }, i) => (
              <button key={id} type="button" style={{ animationDelay: `${i * 28}ms` }} onClick={() => { send(id); close(); }}>
                <ReactionIcon id={id} size={28} />
                <small>{label}</small>
              </button>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
