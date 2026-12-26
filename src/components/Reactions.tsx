'use client';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import s from './Reactions.module.css';

// id ต้องไม่เกิน 8 ตัวอักษร เพราะ server ตัดข้อความที่ 8
const LIST = [
  { id: 'heart', char: '❤️', label: 'หัวใจ', color: '#ff4d6d' },
  { id: 'fire', char: '🔥', label: 'ไฟลุก', color: '#ff8a3d' },
  { id: 'like', char: '👍', label: 'ถูกใจ', color: '#4da3ff' },
  { id: 'party', char: '🥳', label: 'ปาร์ตี้', color: '#c77dff' },
  { id: 'music', char: '🎶', label: 'เพลงเพราะ', color: '#3ddc97' },
  { id: 'star', char: '🌟', label: 'ดาว', color: '#ffd23f' },
  { id: 'laugh', char: '😂', label: 'ขำ', color: '#ffb703' },
  { id: 'zap', char: '⚡', label: 'มันส์', color: '#f9f871' },
  { id: 'sparkle', char: '🤩', label: 'ว้าว', color: '#7ae7ff' },
  { id: 'rocket', char: '🚀', label: 'สุดยอด', color: '#ff6fb5' },
  { id: 'crown', char: '👑', label: 'ตัวแม่', color: '#f4c04e' },
  { id: 'sad', char: '🥹', label: 'เศร้า', color: '#9db4ff' },
];
const find = (id: string) => LIST.find((r) => r.id === id) || LIST[0];
export const reactionLabel = (id: string) => find(id).label;

export function ReactionIcon({ id, size }: { id: string; size: number }) {
  return <span style={{ fontSize: size, lineHeight: 1 }}>{find(id).char}</span>;
}

export function ReactionButton({ onSend }: { onSend: (id: string, text?: string) => void }) {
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

  const [text, setText] = useState('');
  const say = () => { const t = text.trim(); if (!t) return; onSend('heart', t); setText(''); close(); };
  const cancel = () => clearTimeout(timer.current);
  const open = (el: HTMLElement) => {
    cancel();
    window.getSelection()?.removeAllRanges();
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
            <form onSubmit={(e) => { e.preventDefault(); say(); }}>
              <input value={text} onChange={(e) => setText(e.target.value)} maxLength={60} placeholder="พิมพ์ข้อความขึ้นจอ" aria-label="ข้อความ" />
              <button type="submit">ส่ง</button>
            </form>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
