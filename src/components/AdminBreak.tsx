'use client';
import { useEffect, useState, useRef } from 'react';
import { Check, ImagePlus, MessageSquare, Sparkles, Trash2, Users } from 'lucide-react';
import { getSocket } from '@/lib/socket';
import { defaultBreakContent, type BreakContent, type BreakMode } from '@/lib/roomVote';

const MODES: [BreakMode, string][] = [
  ['auto', 'สลับเอง'],
  ['message', 'ข้อความ'],
  ['queue', 'ตารางคิว'],
  ['photo', 'รูป'],
];

export default function AdminBreak({
  roomId,
  hostSecret,
  allowMemberPosts = true,
}: {
  roomId: string;
  hostSecret: string;
  allowMemberPosts?: boolean;
}) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState<BreakMode>('auto');
  const [photos, setPhotos] = useState<string[]>([]);
  const restored = useRef(false);
  const [sent, setSent] = useState(false);
  const [content, setContent] = useState<BreakContent>(() => defaultBreakContent(allowMemberPosts));

  useEffect(() => {
    const socket = getSocket();
    const onBreak = (next: Partial<BreakContent>) => {
      if (!next) return;
      if (!restored.current) { restored.current = true; setPhotos(next.photos || []); }
      setContent({
        mode: next.mode || 'auto',
        photo: next.photo || '',
        messages: Array.isArray(next.messages) ? next.messages : [],
        allowMemberPosts: next.allowMemberPosts !== false,
        posts: Array.isArray(next.posts) ? next.posts : [],
      });
    };
    socket.on('break-content', onBreak);
    socket.emit('get-break', { roomId });
    return () => { socket.off('break-content', onBreak); };
  }, [roomId]);

  const effectiveAllow = typeof allowMemberPosts === 'boolean' ? allowMemberPosts : content.allowMemberPosts;

  const pick = (file?: File) => {
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k));
      c.height = Math.max(1, Math.round(img.height * k));
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', 0.72);
      setPhotos((cur) => [...cur, url].slice(0, 5));
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(file);
  };

  const send = () => {
    getSocket().emit('set-break', {
      roomId,
      hostSecret,
      mode,
      photo: photos[0] || '',
      photos,
      messages: text.split('\n'),
      allowMemberPosts: effectiveAllow,
    });
    setSent(true);
    setTimeout(() => setSent(false), 1800);
  };

  const toggleInteract = () => {
    getSocket().emit('toggle-break-interact', {
      roomId,
      hostSecret,
      allowMemberPosts: !effectiveAllow,
    });
  };

  return (
    <div className="ab">
      <div className="ab-head">
        <h3><Sparkles size={17} /> หน้าจอตอนพัก</h3>
        <button
          type="button"
          className={`vote-switch ${effectiveAllow ? 'on' : ''}`}
          aria-pressed={effectiveAllow}
          onClick={toggleInteract}
        >
          <i />
          <span><Users size={13} /> ส่งข้อความ/รูป{effectiveAllow ? 'เปิด' : 'ปิด'}</span>
        </button>
      </div>

      <textarea
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="ข้อความหลักของแอดมิน (บรรทัดละหนึ่งข้อความ จะสลับกันบนจอ)"
      />

      <div className="ab-modes">
        {MODES.map(([id, label]) => (
          <button type="button" key={id} aria-pressed={mode === id} onClick={() => setMode(id)}>
            {label}
          </button>
        ))}
      </div>

      <div className="ab-photo-row" style={{ flexWrap: 'wrap' }}>
        <label>
          <ImagePlus size={15} /> เพิ่มรูปพื้นหลัง ({photos.length}/5)
          <input type="file" accept="image/*" multiple hidden onChange={(e) => { Array.from(e.target.files || []).forEach(pick); e.target.value = ''; }} />
        </label>
        {photos.map((p, i) => (
          <button type="button" key={p.slice(-40) + i} title="แตะเพื่อเอารูปออก" style={{ padding: 0 }} onClick={() => setPhotos((cur) => cur.filter((_, n) => n !== i))}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p} alt={`เอารูปที่ ${i + 1} ออก`} />
          </button>
        ))}
      </div>

      <button type="button" className="ab-send" onClick={send}>
        {sent ? <><Check size={16} /> ส่งขึ้นจอแล้ว</> : 'อัปเดตหน้าจอพัก'}
      </button>

      {content.posts.length > 0 && (
        <div className="ab-posts">
          <div className="ab-posts-head">
            <span><MessageSquare size={14} /> ข้อความ/รูปจากสมาชิก ({content.posts.length})</span>
            <button
              type="button"
              onClick={() => getSocket().emit('delete-break-post', { roomId, hostSecret, clearAll: true })}
            >
              ล้างทั้งหมด
            </button>
          </div>
          <div className="ab-posts-list">
            {[...content.posts].reverse().slice(0, 8).map((p) => (
              <div key={p.id} className="ab-post-row">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p.photo && <img src={p.photo} alt="" />}
                <span>
                  <b>{p.text || '(รูปภาพ)'}</b>
                  <small>{p.author}</small>
                </span>
                <button
                  type="button"
                  aria-label="ลบโพสต์"
                  onClick={() => getSocket().emit('delete-break-post', { roomId, hostSecret, postId: p.id })}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
