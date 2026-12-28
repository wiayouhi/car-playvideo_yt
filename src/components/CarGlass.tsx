'use client';

import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Eye, EyeOff, X } from 'lucide-react';
import { getSocket } from '@/lib/socket';

/** true อยู่ `ms` หลัง key เปลี่ยน แล้วเป็น false (key ว่าง = ซ่อน) */
export function useBriefly(key: string, ms: number) {
  const [done, setDone] = useState('');
  if (!key && done) setDone('');
  useEffect(() => {
    if (!key) return;
    const t = setTimeout(() => setDone(key), ms);
    return () => clearTimeout(t);
  }, [key, ms]);
  return Boolean(key) && done !== key;
}

/** แถบข้อมูลโผล่เมื่อเปลี่ยนเพลงหรือแตะจอ แล้วออกไปเองหลัง `ms`; hold = ค้างไว้ */
export function useHud(trackKey: string, hold: boolean, ms: number) {
  const [on, setOn] = useState(true);
  useEffect(() => {
    if (hold) return;
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (window.matchMedia('(hover: hover)').matches && document.querySelector('.hud-item:hover')) arm();
        else setOn(false);
      }, ms);
    };
    const wake = () => { setOn(true); arm(); };
    const first = setTimeout(wake, 0);
    const events = ['pointermove', 'pointerdown', 'keydown'] as const;
    events.forEach((e) => window.addEventListener(e, wake));
    return () => {
      clearTimeout(first);
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, wake));
    };
  }, [trackKey, hold, ms]);
  return on || hold;
}

export function PingChip({ connected }: { connected: boolean }) {
  const [ms, setMs] = useState<number | null>(null);
  useEffect(() => {
    const check = () => {
      const socket = getSocket();
      if (!socket.connected) return setMs(null);
      const start = performance.now();
      socket.timeout(4000).emit('latency', (err: Error | null) => setMs(err ? null : Math.round(performance.now() - start)));
    };
    const first = setTimeout(check, 600);
    const timer = setInterval(check, 5000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [connected]);

  const level = !connected ? 'bad' : ms === null || ms < 150 ? 'good' : ms < 400 ? 'mid' : 'bad';
  return (
    <div className={`ping ${level}`} title="ความหน่วงถึงเซิร์ฟเวอร์">
      <i />{!connected ? 'ออฟไลน์' : ms === null ? '— ms' : `${ms} ms`}
    </div>
  );
}

/** หน้าชวนเข้าห้องเต็มจอ: ใช้ตอนไม่มีเพลง และตอนกดปุ่ม QR */
export function InviteStage({ url, roomId, roomName, pin, onClose }: {
  url: string; roomId: string; roomName: string; pin: string; onClose?: () => void;
}) {
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const [out, setOut] = useState(false);
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('inv_hide_code') === '1'; } catch { return false; } });
  // ขยายออกจากปุ่มที่กด
  const [origin] = useState(() => {
    const r = typeof document === 'undefined' ? null : document.activeElement?.getBoundingClientRect();
    return (r && r.width < window.innerWidth / 2 ? { '--ox': `${r.x + r.width / 2}px`, '--oy': `${r.y + r.height / 2}px` } : {}) as React.CSSProperties;
  });
  const close = onClose && (() => { setOut(true); setTimeout(onClose, 450); });

  const host = url ? new URL(url).host : '';
  const code = (label: string, value: string) => (
    <div className="inv-code">
      <span>{label}</span>
      <div aria-label={hidden ? 'ซ่อนรหัสอยู่' : value}>{Array.from(value).map((c, i) => <b key={`${i}${hidden}`}>{hidden ? '•' : c}</b>)}</div>
    </div>
  );

  return (
    <section className={`inv plain ${onClose ? 'inv-modal' : ''} ${out ? 'out' : ''}`} style={origin} onClick={close}>
      <div className="inv-body">
        <div className="inv-qr">
          <div>{url && <QRCodeSVG value={url} size={512} level="M" fgColor="#0b1026" />}</div>
        </div>
        <div className="inv-info hud-glass">
          <p>ห้อง {roomName}</p>
          <h1>สแกนเพื่อขอเพลง</h1>
          {code('รหัสห้อง', roomId)}
          {pin && code('รหัสเข้าห้อง', pin)}
          {host && <p>หรือเปิด {host}/join แล้วใส่รหัส</p>}
          <button type="button" className="inv-eye hud-glass" aria-pressed={hidden} onClick={(e) => {
            e.stopPropagation();
            try { localStorage.setItem('inv_hide_code', hidden ? '0' : '1'); } catch {}
            setHidden(!hidden);
          }}>{hidden ? <Eye size={18} /> : <EyeOff size={18} />} {hidden ? 'แสดงรหัสห้อง' : 'ซ่อนรหัสห้อง'}</button>
        </div>
      </div>
      {onClose && <button type="button" className="inv-close hud-glass" aria-label="ปิด" onClick={close}><X size={22} /></button>}
    </section>
  );
}
