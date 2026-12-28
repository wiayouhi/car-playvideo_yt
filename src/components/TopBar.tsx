'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { Cast, Crown, ListMusic, LogOut, Search, Share2 } from 'lucide-react';

export default function TopBar({ name, roomId, connected, playing, isHost, screens, requests, canCast, searchOpen, onSearch, onCloseSearch, onRequests, onShare, onLeave }: {
  name: string; roomId: string; connected: boolean; playing: boolean; isHost: boolean; screens: number; requests: number; canCast: boolean;
  searchOpen: boolean; onSearch: () => void; onCloseSearch: () => void; onRequests: () => void; onShare: () => void; onLeave: () => void;
}) {
  const keys = useRef({ searchOpen, onSearch, onCloseSearch });
  useEffect(() => { keys.current = { searchOpen, onSearch, onCloseSearch }; });
  useEffect(() => {
    // ใช้ e.code จึงกดได้แม้แป้นพิมพ์เป็นภาษาไทย
    const onKey = (e: KeyboardEvent) => {
      const k = keys.current;
      if (e.key === 'Escape') { if (k.searchOpen) k.onCloseSearch(); return; }
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      const combo = (e.ctrlKey || e.metaKey) && e.code === 'KeyK';
      const slash = e.code === 'Slash' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
      if (!combo && !slash) return;
      e.preventDefault();
      if (!k.searchOpen) k.onSearch();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <header className="ytm-topbar tb">
      <div className="tb-room">
        <span className={`tb-eq ${playing ? 'on' : ''}`} aria-hidden="true"><i /><i /><i /><i /></span>
        <div>
          <p><b>{name}</b>{isHost && <em><Crown size={11} /> แอดมิน</em>}</p>
          <small><i className={connected ? 'live' : ''} />{connected ? 'สด' : 'กำลังต่อ...'}<span>{roomId}</span><span>{screens} จอ</span></small>
        </div>
      </div>

      <button type="button" className="tb-search" onClick={onSearch} aria-keyshortcuts="/ Control+K Meta+K">
        <Search size={18} />
        <span>ค้นหาเพลง ศิลปิน หรือวางลิงก์</span>
        <kbd>/</kbd>
      </button>

      <nav className="tb-actions">
        {requests > 0 && (
          <button type="button" className="request-badge" title="คำขอเพลงรออนุมัติ" aria-label={`คำขอเพลงรออนุมัติ ${requests} รายการ`} onClick={onRequests}>
            <ListMusic size={19} /><small>{requests}</small>
          </button>
        )}
        <button type="button" title="แชร์ห้อง" aria-label="แชร์ห้อง" onClick={onShare}><Share2 size={19} /></button>
        {canCast && <Link href={`/room/${roomId}/car`} title="เปิดจอภาพ" aria-label="เปิดจอภาพ"><Cast size={19} /></Link>}
        <button type="button" className="tb-leave" title="ออกจากห้อง" aria-label="ออกจากห้อง" onClick={onLeave}><LogOut size={19} /></button>
      </nav>
    </header>
  );
}
