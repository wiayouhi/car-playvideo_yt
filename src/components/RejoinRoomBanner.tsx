'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { ArrowRight, History, Monitor, Smartphone, X } from 'lucide-react';
import { getRecentRooms, getRoomSession } from '@/lib/cookies';

interface RejoinCandidate {
  roomId: string;
  name: string;
  role: 'queue' | 'car';
  nickname: string;
}

export function RejoinRoomBanner() {
  const [candidate, setCandidate] = useState<RejoinCandidate | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const recents = getRecentRooms();
    if (!recents.length) return;
    const latest = recents[0];
    const session = getRoomSession(latest.roomId);
    if (!session || sessionStorage.getItem('rejoin-closed') === latest.roomId) return;

    // Verify room still exists on server before prompting user
    let active = true;
    fetch(`/api/rooms/${latest.roomId}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.room) return;
        setCandidate({
          roomId: latest.roomId,
          name: data.room.name || latest.name,
          role: latest.role || session.role || 'queue',
          nickname: session.nickname || '',
        });
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  if (!candidate || dismissed) return null;

  // portal ไป body เพื่อให้ fixed ยึดกับขอบจอจริง ไม่ยึดกับหน้าที่มี transform
  return createPortal(
    <div
      className="animate-spring-up"
      style={{
        position: 'fixed',
        bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))',
        left: 12,
        right: 12,
        margin: '0 auto',
        zIndex: 85,
        maxWidth: 440,
        padding: '10px 12px',
        borderRadius: '18px',
        background: 'rgba(18, 20, 30, 0.88)',
        border: '1px solid rgba(255, 255, 255, 0.24)',
        backdropFilter: 'blur(24px) saturate(160%)',
        WebkitBackdropFilter: 'blur(24px) saturate(160%)',
        boxShadow: '0 20px 50px rgba(0, 0, 0, 0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        flexWrap: 'wrap',
      }}
      role="dialog"
      aria-label="กลับเข้าห้องเดิม"
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: '1 1 220px' }}>
        <div
          style={{
            width: '40px',
            height: '40px',
            borderRadius: '12px',
            background: 'rgba(48, 209, 88, 0.2)',
            border: '1px solid rgba(48, 209, 88, 0.4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <History size={20} color="#a7f3be" />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '12px', fontWeight: 600, color: '#a7f3be' }}>ต้องการกลับเข้าห้องเดิมไหม?</div>
          <div style={{ fontSize: '14.5px', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {candidate.name} <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>({candidate.roomId})</span>
          </div>
          <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            {candidate.role === 'car' ? <Monitor size={12} /> : <Smartphone size={12} />}
            {candidate.role === 'car' ? 'โหมดจอภาพ' : `รีโมท · ${candidate.nickname}`} · ไม่ต้องกรอกรหัสใหม่
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
        <Link href={`/room/${candidate.roomId}/${candidate.role}`} className="btn btn-white btn-sm">
          เข้าห้องเดิม <ArrowRight size={14} />
        </Link>
        <button type="button" className="btn-icon" style={{ width: '32px', height: '32px' }} onClick={() => { sessionStorage.setItem('rejoin-closed', candidate.roomId); setDismissed(true); }} aria-label="ปิด">
          <X size={16} />
        </button>
      </div>
    </div>,
    document.body
  );
}
