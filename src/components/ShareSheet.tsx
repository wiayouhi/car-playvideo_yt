'use client';

import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, Eye, EyeOff, Smartphone, X } from 'lucide-react';

interface ShareSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  text: string;
  url: string;
  roomId?: string;
  hideCode?: boolean;
  onHideCode?: (hidden: boolean) => void;
}

export function ShareSheet({ open, onClose, title, text, url, roomId, hideCode, onHideCode }: ShareSheetProps) {
  const [copied, setCopied] = useState(false);

  const [closing, setClosing] = useState(false);
  const close = () => {
    setClosing(true);
    setTimeout(() => { setClosing(false); onClose(); }, 320);
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!open) return null;

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleNativeShare = async () => {
    if (canNativeShare) {
      try {
        await navigator.share({ title, text, url });
        close();
      } catch {
        // cancelled
      }
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleAppShare = async (appUrl: string) => {
    // Copy link first so Instagram / TikTok users can paste immediately!
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // ignore
    }
    window.open(appUrl, '_blank', 'noopener,noreferrer');
  };

  const encodedUrl = encodeURIComponent(url);
  const encodedText = encodeURIComponent(`${text}\n${url}`);

  const apps = [
    {
      name: 'Instagram',
      bg: 'linear-gradient(135deg, #f58529, #dd2a7b, #8134af)',
      label: 'IG',
      onClick: () => handleAppShare('https://www.instagram.com/direct/inbox/'),
    },
    {
      name: 'TikTok',
      bg: '#000000',
      label: 'TT',
      border: '1px solid rgba(255,255,255,0.28)',
      onClick: () => handleAppShare('https://www.tiktok.com/messages'),
    },
    {
      name: 'LINE',
      bg: '#06C755',
      label: 'LINE',
      onClick: () => window.open(`https://social-plugins.line.me/lineit/share?url=${encodedUrl}`, '_blank', 'noopener,noreferrer'),
    },
    {
      name: 'Facebook',
      bg: '#1877F2',
      label: 'f',
      onClick: () => window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`, '_blank', 'noopener,noreferrer'),
    },
    {
      name: 'WhatsApp',
      bg: '#25D366',
      label: 'WA',
      onClick: () => window.open(`https://api.whatsapp.com/send?text=${encodedText}`, '_blank', 'noopener,noreferrer'),
    },
    {
      name: 'X',
      bg: '#1d1d1d',
      label: '𝕏',
      border: '1px solid rgba(255,255,255,0.2)',
      onClick: () => window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodedUrl}`, '_blank', 'noopener,noreferrer'),
    },
  ];

  return (
    <div className={`shr ${closing ? 'out' : ''}`} onClick={close}>
      <div className="shr-card" role="dialog" aria-label="แชร์ห้องเพลง" onClick={(e) => e.stopPropagation()}>
        <header>
          <div><h3>แชร์ห้องเพลง</h3>{roomId && <p>รหัสห้อง {roomId}</p>}</div>
          <button type="button" onClick={close} aria-label="ปิด"><X size={18} /></button>
        </header>
        <div className="shr-qr">
          <div className="qr-card"><QRCodeSVG value={url} size={190} level="H" fgColor="#0b1026" /></div>
          <p>สแกนเพื่อเข้าห้อง</p>
        </div>
        <div className="shr-side">
          <button type="button" className="shr-link" onClick={handleCopy}>
            <span>{url}</span>
            <b>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'คัดลอกแล้ว' : 'คัดลอก'}</b>
          </button>
          <div className="shr-apps">
            {apps.map((app, i) => (
              <button key={app.name} type="button" onClick={app.onClick} style={{ animationDelay: `${180 + i * 45}ms` }}>
                <i style={{ background: app.bg, border: app.border }}>{app.label}</i>{app.name}
              </button>
            ))}
          </div>
          {canNativeShare && <button type="button" className="shr-more" onClick={handleNativeShare}><Smartphone size={17} /> แชร์ผ่านแอปอื่น</button>}
          {onHideCode && (
            <button type="button" className="shr-hide" role="switch" aria-checked={Boolean(hideCode)} onClick={() => onHideCode(!hideCode)}>
              {hideCode ? <EyeOff size={18} /> : <Eye size={18} />}<span>ซ่อนรหัสบนจอภาพ</span><i />
            </button>
          )}
          <small>กด Instagram หรือ TikTok ระบบจะคัดลอกลิงก์ให้ก่อน</small>
        </div>
      </div>
    </div>
  );
}
