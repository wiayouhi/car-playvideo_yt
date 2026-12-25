'use client';
import { useEffect, useState } from 'react';
import PinBoard from './PinBoard';
import { Image as ImageIcon, ListMusic, MessageCircleHeart } from 'lucide-react';
import { getSocket } from '@/lib/socket';
import { defaultBreakContent, type BreakContent } from '@/lib/roomVote';

type Track = { videoId: string; title: string; thumbnail: string; addedBy?: string };
type Note = { title: string; subtitle?: string; thumbnail?: string };

/* eslint-disable @next/next/no-img-element */
// แจ้งเตือนทรง Dynamic Island: ใช้ทั้งตอนเพิ่มเพลง
export function Island({ note: v, leaving }: { note: Note | null; leaving: boolean }) {
  if (!v) return null;
  return (
    <div key={v.title + v.subtitle} className={`island ${leaving ? 'out' : ''}`} role="status">
      <span className="island-art">
        {v.thumbnail && <img className="new" src={v.thumbnail} alt="" />}
      </span>
      <span className="island-text"><b>{v.title}</b><small>{v.subtitle}</small></span>
      <svg width="28" height="24" fill="#30d158">{[0, 1, 2, 3].map((i) => (
        <rect key={i} x={i * 8} y="8" width="4" height="8" rx="2">
          <animate attributeName="height" values="6;22;6" dur=".8s" begin={`${i * 0.15}s`} repeatCount="indefinite" />
          <animate attributeName="y" values="9;1;9" dur=".8s" begin={`${i * 0.15}s`} repeatCount="indefinite" />
        </rect>))}</svg>
    </div>
  );
}

const ORBS = [
  { x: '12%', y: '18%', size: 280, delay: '0s', dur: '16s', color: 'rgba(56, 189, 248, 0.34)' },
  { x: '78%', y: '14%', size: 320, delay: '-4s', dur: '19s', color: 'rgba(168, 85, 247, 0.32)' },
  { x: '62%', y: '72%', size: 260, delay: '-8s', dur: '15s', color: 'rgba(244, 63, 94, 0.28)' },
  { x: '22%', y: '76%', size: 240, delay: '-11s', dur: '21s', color: 'rgba(34, 211, 238, 0.24)' },
];

// เลื่อนแถบ 0-9 ไปยังเลขปัจจุบัน จึงมีอนิเมชันเฉพาะหลักที่เปลี่ยน
export function Digit({ value }: { value: string }) {
  const [pair, setPair] = useState({ now: value, old: '' });
  if (pair.now !== value) setPair({ now: value, old: pair.now });
  return (
    <span className="clk-d" aria-hidden="true">
      {pair.old && <span key={'o' + pair.old + pair.now} className="clk-out">{pair.old}</span>}
      <span key={pair.now} className={pair.old ? 'clk-in' : ''}>{pair.now}</span>
    </span>
  );
}

export function BreakScreen({
  roomId,
  on,
  clock,
  message,
  queue,
}: {
  roomId: string;
  on: boolean;
  clock: string;
  message: string;
  queue: Track[];
}) {
  const [bg, setBg] = useState('');
  const [content, setContent] = useState<BreakContent>(() => defaultBreakContent(true));
  const [bursts, setBursts] = useState<{ id: number; x: number; y: number }[]>([]);
  const [dateLabel, setDateLabel] = useState('');

  useEffect(() => {
    const socket = getSocket();
    const onContent = (next: Partial<BreakContent>) => {
      if (!next) return;
      setContent({
        mode: next.mode || 'auto',
        photo: next.photo || '',
        messages: Array.isArray(next.messages) ? next.messages : [],
        allowMemberPosts: next.allowMemberPosts !== false,
        posts: Array.isArray(next.posts) ? next.posts : [],
        updatedAt: next.updatedAt || 0,
      });
    };
    socket.on('break-content', onContent);
    socket.emit('get-break', { roomId });
    return () => { socket.off('break-content', onContent); };
  }, [roomId, on]);

  useEffect(() => {
    if (!on) return;
    const updateDate = () => {
      try {
        setDateLabel(
          new Date().toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'short' })
        );
      } catch {
        setDateLabel('');
      }
    };
    updateDate();
    const d = setInterval(updateDate, 60_000);
    return () => {
      clearInterval(d);
    };
  }, [on]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try { setBg(localStorage.getItem('brk-bg') || ''); } catch {}
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const pick = (file?: File) => {
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k));
      c.height = Math.max(1, Math.round(img.height * k));
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', 0.8);
      setBg(url);
      try { localStorage.setItem('brk-bg', url); } catch {}
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(file);
  };

  const posts = content.posts || [];
  const { mode } = content;
  const notes = mode === 'photo' ? posts.filter((x) => x.photo) : mode === 'message' ? posts.filter((x) => !x.photo) : posts;
  const messages = mode === 'photo' ? [] : content.messages.length ? content.messages : [message];
  const bgPhoto = content.photo || bg || '';

  const [hourPart, minutePart] = (clock || '--:--').split(':');

  return (
    <div
      className={`brk ${on ? 'on' : ''}`}
      aria-hidden={!on}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button,label,input')) return;
        const r = e.currentTarget.getBoundingClientRect();
        const id = Date.now() + Math.random();
        setBursts((b) => [...b.slice(-5), { id, x: e.clientX - r.left, y: e.clientY - r.top }]);
        setTimeout(() => setBursts((b) => b.filter((item) => item.id !== id)), 950);
      }}
    >
      {/* Looping Ambient Aurora & Floating Orbs */}
      <div className="brk-atmosphere" aria-hidden="true">
        {bgPhoto && <img key={bgPhoto.slice(-32)} className="brk-bg" src={bgPhoto} alt="" />}
        <div className="brk-aurora" />
        {ORBS.map((orb, i) => (
          <span
            key={i}
            className="brk-orb"
            style={{
              left: orb.x,
              top: orb.y,
              width: orb.size,
              height: orb.size,
              background: `radial-gradient(circle, ${orb.color} 0%, transparent 72%)`,
              animationDelay: orb.delay,
              animationDuration: orb.dur,
            }}
          />
        ))}
        <div className="brk-rings">
          <span className="brk-ring r1" />
          <span className="brk-ring r2" />
          <span className="brk-ring r3" />
        </div>
        <div className="brk-scrim" />
      </div>

      {/* Tap Sparkle Bursts */}
      {bursts.map((b) => (
        <svg key={b.id} className="burst" style={{ left: b.x, top: b.y }} viewBox="-50 -50 100 100">
          {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
            <path key={a} transform={`rotate(${a})`} d="M0-20l4-10-4-12-4 12z" fill={a % 90 ? '#7dd3fc' : '#fde68a'} />
          ))}
        </svg>
      ))}

      {/* Top Glass Header */}
      <div className="brk-top">
        <div className="brk-status-pill">
          <span className="brk-live-dot" />
          <span>โหมดพักหน้าจอ</span>
          <small>ห้อง {roomId}</small>
        </div>
        <div className="brk-tools">
          <label>
            <ImageIcon size={14} /> รูปพื้นหลังจอ
            <input type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
          </label>
          {bg && (
            <button
              type="button"
              onClick={() => {
                setBg('');
                try { localStorage.removeItem('brk-bg'); } catch {}
              }}
            >
              เอารูปออก
            </button>
          )}
        </div>
      </div>

      <div className="brk-stage pin-stage">
        <div className="brk-main">
          {dateLabel && <div className="brk-date">{dateLabel}</div>}
          <div className="brk-clock" aria-label={clock}>
            {(hourPart || '--').split('').map((d, i) => <Digit key={'h' + i} value={d} />)}
            <i className="brk-colon">:</i>
            {(minutePart || '--').split('').map((d, i) => <Digit key={'m' + i} value={d} />)}
          </div>
          {mode !== 'queue' && queue.length > 0 && (
            <ol className="pin-next" aria-label="เพลงถัดไป">
              {queue.slice(0, 3).map((t, i) => <li key={t.videoId + i}>{t.title}</li>)}
            </ol>
          )}
        </div>

        {mode === 'queue' ? (
          <aside className="brk-side">
            <div className="brk-side-head">
              <ListMusic size={16} />
              <h3>คิวเพลงที่รออยู่ ({queue.length})</h3>
            </div>
            {queue.length > 0 ? (
              <div className="brk-queue-list">
                {queue.slice(0, 5).map((t, i) => (
                  <div className="brk-q-item" key={t.videoId + i} style={{ animationDelay: `${i * 0.09}s` }}>
                    <em>{i + 1}</em>
                    <img src={t.thumbnail} alt="" />
                    <span>
                      <b>{t.title}</b>
                      <small>{t.addedBy || 'สมาชิก'}</small>
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="brk-empty-q">
                <MessageCircleHeart size={24} />
                <span>เพิ่มเพลงรอไว้ในคิวได้เลย</span>
              </div>
            )}
          </aside>
        ) : (
          <PinBoard posts={notes} messages={messages} />
        )}
      </div>

      {/* Bottom Auto-Slide Progress Bar */}
      <div className="brk-footer">
        <div className="brk-hint">
          {content.allowMemberPosts ? 'เพิ่มเพลง · ส่งข้อความ · อัปรูปขึ้นจอได้จากมือถือ' : 'ตอนนี้เพิ่มเพลงเข้าคิวรอไว้ได้เลย'}
        </div>
      </div>
    </div>
  );
}
