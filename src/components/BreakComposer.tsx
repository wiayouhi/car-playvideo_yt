'use client';

import { BreakBackdrop, BreakComments } from '@/components/BreakParts';
import { useEffect, useState } from 'react';
import { Check, ImagePlus, Lock, Send, Sparkles, X } from 'lucide-react';
import { getSocket } from '@/lib/socket';
import { type BreakPost, type BreakStyle } from '@/lib/roomVote';

export default function BreakComposer({
  roomId,
  hostSecret,
  nickname,
  allowed,
  isAdmin,
  standbyMode,
}: {
  roomId: string;
  hostSecret?: string;
  nickname: string;
  allowed: boolean;
  isAdmin: boolean;
  standbyMode: boolean;
}) {
  const [text, setText] = useState('');
  const [style] = useState<BreakStyle>('aurora');
  const [photo, setPhoto] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const canPost = allowed || isAdmin;

  // ให้มือถือเห็นกระดานเดียวกับบนจอ
  const [posts, setPosts] = useState<BreakPost[]>([]);
  useEffect(() => {
    const socket = getSocket();
    const onContent = (next?: { posts?: BreakPost[] }) => setPosts(next?.posts || []);
    socket.on('break-content', onContent);
    socket.emit('get-break', { roomId });
    return () => { socket.off('break-content', onContent); };
  }, [roomId]);

  const pickPhoto = (file?: File) => {
    if (!file) return;
    setBusy(true);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 960 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * k));
      canvas.height = Math.max(1, Math.round(img.height * k));
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
      setPhoto(dataUrl);
      setBusy(false);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => setBusy(false);
    img.src = URL.createObjectURL(file);
  };

  const send = () => {
    const clean = text.trim();
    if (!canPost || (!clean && !photo)) return;
    getSocket().emit('post-break-item', {
      roomId,
      hostSecret,
      text: clean,
      photo,
      style,
      author: nickname,
    });
    setText('');
    setPhoto('');
    setSent(true);
    setTimeout(() => setSent(false), 1800);
  };

  if (!canPost) {
    return (
      <section className="brk-composer is-locked">
        <div className="brk-composer-head">
          <Lock size={16} />
          <span>{standbyMode ? 'แอดมินปิดการส่งข้อความและรูปชั่วคราว' : 'ปิดการส่งข้อความหน้าพัก'}</span>
        </div>
        <small>ตอนนี้สามารถเพิ่มเพลงเข้าคิวรอไว้ได้เลยครับ</small>
        <BreakComments posts={posts} max={30} />
      </section>
    );
  }

  return (
    <section className="brk-composer" aria-label="ส่งข้อความหรือรูปขึ้นจอพัก">
      <div className="brk-composer-head">
        <Sparkles size={16} />
        <b>คอมเมนต์ขึ้นจอพัก</b>
      </div>


      <BreakComments posts={posts} max={30} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photo && <img src={photo} alt="รูปที่เลือก" style={{ maxHeight: 140, borderRadius: 16 }} />}

      <div className="brk-composer-input-row">
        <input
          type="text"
          maxLength={90}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              send();
            }
          }}
          placeholder="พิมพ์ข้อความขึ้นจอพัก (สูงสุด 90 ตัวอักษร)"
        />
        <label className="brk-upload-btn" title="อัปโหลดรูปขึ้นหน้าพัก">
          <ImagePlus size={18} />
          <input type="file" accept="image/*" hidden onChange={(e) => pickPhoto(e.target.files?.[0])} />
        </label>
        {photo && (
          <button type="button" className="brk-clear-photo" onClick={() => setPhoto('')} aria-label="ลบรูป">
            <X size={16} />
          </button>
        )}
      </div>

      <button
        type="button"
        className={`brk-send-btn ${sent ? 'is-sent' : ''}`}
        disabled={busy || (!text.trim() && !photo)}
        onClick={send}
      >
        {sent ? <><Check size={16} /> ส่งขึ้นจอแล้ว!</> : busy ? 'กำลังเตรียมรูป...' : <><Send size={15} /> ส่งขึ้นหน้าจอพัก</>}
      </button>
    </section>
  );
}
