'use client';

import { QRCodeSVG } from 'qrcode.react';

export function EndInvite({ on, url, roomId, pin, quick }: { on: boolean; url: string; roomId: string; pin: string; quick: boolean }) {
  return (
    <aside className={`endi ${on ? 'on' : ''}`} aria-hidden={!on}>
      <div className="endi-qr"><QRCodeSVG value={url} size={148} level="M" fgColor="#0b1026" /></div>
      <div className="endi-info">
        <b>{quick ? 'สแกน ใส่ชื่อ แล้วขอเพลงได้เลย' : 'สแกนเพื่อขอเพลง'}</b>
        <div className="endi-row"><span>รหัสห้อง</span><strong>{roomId}</strong></div>
        {pin && <div className="endi-row"><span>รหัสเข้าห้อง</span><strong>{pin}</strong></div>}
      </div>
    </aside>
  );
}
