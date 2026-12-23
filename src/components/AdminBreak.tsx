'use client';
import { useState } from 'react';
import { getSocket } from '@/lib/socket';

const MODES = [['auto', 'สลับเอง'], ['message', 'ข้อความ'], ['queue', 'ตารางคิว'], ['photo', 'รูป']];

export default function AdminBreak({ roomId, hostSecret }: { roomId: string; hostSecret: string }) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState('auto');
  const [photo, setPhoto] = useState('');
  const [sent, setSent] = useState(false);
  const pick = (file?: File) => {
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = img.width * k; c.height = img.height * k;
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      setPhoto(c.toDataURL('image/jpeg', 0.7));
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(file);
  };
  const send = () => {
    getSocket().emit('set-break', { roomId, hostSecret, mode, photo, messages: text.split('\n') });
    setSent(true);
    setTimeout(() => setSent(false), 1800);
  };
  return (
    <div className="ab">
      <h3>หน้าจอตอนพัก</h3>
      <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="ข้อความ บรรทัดละหนึ่งข้อความ จะสลับกันบนจอ" />
      <div>{MODES.map(([id, label]) => <button type="button" key={id} aria-pressed={mode === id} onClick={() => setMode(id)}>{label}</button>)}</div>
      <div>
        <label>{photo ? 'เปลี่ยนรูป' : 'เลือกรูป'}<input type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} /></label>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photo && <><img src={photo} alt="" /><button type="button" onClick={() => setPhoto('')}>เอารูปออก</button></>}
      </div>
      <button type="button" className="ab-send" onClick={send}>{sent ? 'ส่งแล้ว' : 'ส่งขึ้นจอ'}</button>
    </div>
  );
}
