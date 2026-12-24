'use client';

import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, Share2, Smartphone, X } from 'lucide-react';

interface ShareSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  text: string;
  url: string;
  roomId?: string;
}

export function ShareSheet({ open, onClose, title, text, url, roomId }: ShareSheetProps) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleNativeShare = async () => {
    if (canNativeShare) {
      try {
        await navigator.share({ title, text, url });
        onClose();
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
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9500,
        background: 'rgba(0,0,0,0.75)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={onClose}
    >
      <div
        className="animate-spring-up"
        style={{
          width: '100%',
          maxWidth: '460px',
          padding: '22px',
          borderRadius: '20px',
          background: '#161616',
          border: '1px solid rgba(255,255,255,0.12)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.7)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
          <div>
            <div style={{ fontSize: '17px', fontWeight: 700, color: '#fff' }}>แชร์ห้องเพลง</div>
            {roomId && <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.58)' }}>Room ID: {roomId}</div>}
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="ปิด">
            <X size={18} />
          </button>
        </div>

        {/* Native OS Share Sheet */}
        {canNativeShare && (
          <button
            type="button"
            className="btn btn-white"
            style={{ width: '100%', marginBottom: '16px', height: '46px' }}
            onClick={handleNativeShare}
          >
            <Smartphone size={17} />
            แชร์ผ่านแอปในมือถือ (IG / TikTok / LINE / อื่นๆ)
          </button>
        )}

        {/* Quick App Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', marginBottom: '16px' }}>
          {apps.map((app) => (
            <button
              key={app.name}
              type="button"
              onClick={app.onClick}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '6px',
                padding: '12px 6px',
                borderRadius: '14px',
                background: '#222',
                border: '1px solid rgba(255,255,255,0.08)',
                color: '#fff',
                cursor: 'pointer',
              }}
            >
              <div
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '12px',
                  background: app.bg,
                  border: app.border || 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: app.label.length > 2 ? '11px' : '16px',
                  fontWeight: 800,
                }}
              >
                {app.label}
              </div>
              <span style={{ fontSize: '12px', fontWeight: 500, color: 'rgba(255,255,255,0.85)' }}>{app.name}</span>
            </button>
          ))}
        </div>

        {/* Note for IG / TikTok */}
        <div style={{ fontSize: '11.5px', color: 'rgba(255,255,255,0.55)', marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Share2 size={13} />
          <span>กด Instagram หรือ TikTok ระบบจะคัดลอกลิงก์ให้พร้อมวางทันที</span>
        </div>

        {/* QR + Link */}
        <div style={{ display: 'flex', flexDirection: 'column', textAlign: 'center', alignItems: 'center', gap: '12px', padding: '16px', borderRadius: '14px', background: '#0e0e0e', border: '1px solid rgba(255,255,255,0.08)', marginBottom: '12px' }}>
          <div className="qr-card">
            <QRCodeSVG value={url} size={220} level="H" fgColor="#0b1026" />
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: '12.5px', fontWeight: 600 }}>สแกน QR เข้าห้อง</div>
            <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.5)', marginTop: '3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {url}
            </div>
          </div>
        </div>

        <button type="button" className="btn btn-secondary" style={{ width: '100%' }} onClick={handleCopy}>
          {copied ? <Check size={16} color="#34d399" /> : <Copy size={16} />}
          {copied ? 'คัดลอกลิงก์แล้ว!' : 'คัดลอกลิงก์ห้อง'}
        </button>
      </div>
    </div>
  );
}
