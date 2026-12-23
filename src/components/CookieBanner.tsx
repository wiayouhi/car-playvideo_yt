'use client';

import React, { useEffect, useState } from 'react';
import { Cookie, ShieldCheck, X } from 'lucide-react';
import { getCookiePreferences, saveCookiePreferences } from '@/lib/cookies';

export function CookieBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const prefs = getCookiePreferences();
    if (!prefs?.accepted) {
      const timer = setTimeout(() => setVisible(true), 800);
      return () => clearTimeout(timer);
    }
  }, []);

  if (!visible) return null;

  const acceptAll = () => {
    saveCookiePreferences({ accepted: true, saveHistory: true, autoResume: true });
    setVisible(false);
  };

  const acceptEssential = () => {
    saveCookiePreferences({ accepted: true, saveHistory: false, autoResume: true });
    setVisible(false);
  };

  return (
    <div
      className="animate-spring-up"
      style={{
        position: 'fixed',
        bottom: '18px',
        left: 0,
        right: 0,
        margin: '0 auto',
        zIndex: 9000,
        width: 'min(94vw, 660px)',
        padding: '14px 18px',
        borderRadius: '22px',
        background: 'rgba(16, 16, 28, 0.94)',
        border: '1px solid rgba(168, 85, 247, 0.38)',
        backdropFilter: 'blur(24px)',
        WebkitBackdropFilter: 'blur(24px)',
        boxShadow: '0 20px 60px rgba(0,0,0,0.6)',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '12px',
      }}
      role="dialog"
      aria-label="ตั้งค่าคุกกี้"
    >
      <div
        style={{
          width: '40px',
          height: '40px',
          borderRadius: '13px',
          background: 'rgba(168, 85, 247, 0.18)',
          color: '#c084fc',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <Cookie size={20} />
      </div>

      <div style={{ flex: '1 1 220px', minWidth: '180px' }}>
        <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <ShieldCheck size={14} color="#34d399" />
          เราใช้คุกกี้เพื่อจดจำสถานะของคุณ
        </div>
        <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
          บันทึกการล็อกอิน ห้องล่าสุด และประวัติการค้นหา กลับมาใช้งานต่อได้ทันที
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
        <button type="button" className="btn btn-ghost btn-sm" onClick={acceptEssential}>
          เฉพาะจำเป็น
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={acceptAll}>
          ยอมรับทั้งหมด
        </button>
        <button type="button" className="btn-icon" onClick={acceptEssential} aria-label="ปิด" style={{ width: '32px', height: '32px' }}>
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
