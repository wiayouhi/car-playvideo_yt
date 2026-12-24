'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSession, signOut } from 'next-auth/react';
import {
  ArrowRight,
  Crown,
  Heart,
  Infinity as InfinityIcon,
  ListMusic,
  LogIn,
  LogOut,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  Share2,
  ShieldCheck,
  Smartphone,
  Users,
  Vote,
} from 'lucide-react';
import {
  clearUserSession,
  getRecentRooms,
  removeRecentRoom,
  getUserSession,
  RecentRoomItem,
  UserCookieSession,
} from '@/lib/cookies';
import { PortalLoader } from '@/components/PortalLoader';
import { RejoinRoomBanner } from '@/components/RejoinRoomBanner';
import { HeroSvgArt, StepCreateSvg, StepQueueSvg, StepSyncSvg } from '@/components/HeroSvgArt';

interface Room {
  roomId: string;
  name: string;
  hostNickname: string;
  queue: { id: string }[];
  members?: { nickname: string }[];
  displays?: { displayNumber: number; label: string }[];
  updatedAt: string;
}

export default function HomePage() {
  const { data: nextAuthSession } = useSession();

  const [user, setUser] = useState<UserCookieSession | null>(null);
  const [recentRooms, setRecentRooms] = useState<RecentRoomItem[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchRooms = useCallback(async () => {
    try {
      const res = await fetch('/api/rooms', { cache: 'no-store' });
      const data = await res.json();
      setRooms(data.rooms || []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const cookieUser = getUserSession();
    if (cookieUser) {
      setUser(cookieUser);
    } else if (nextAuthSession?.user?.name) {
      setUser({
        id: 'google',
        name: nextAuthSession.user.name,
        avatarColor: '#3b82f6',
        provider: 'google',
        image: nextAuthSession.user.image || undefined,
        loggedInAt: new Date().toISOString(),
      });
    }
    // แสดงเฉพาะห้องที่ยังมีอยู่
    Promise.all(getRecentRooms().map(async (r) => {
      const status = await fetch('/api/rooms/' + r.roomId, { cache: 'no-store' }).then((x) => x.status).catch(() => 0);
      if (status === 404) removeRecentRoom(r.roomId);
      return status === 404 ? null : r;
    })).then((list) => setRecentRooms(list.flatMap((r) => (r ? [r] : []))));
    fetchRooms();
    const interval = setInterval(fetchRooms, 10000);
    return () => clearInterval(interval);
  }, [fetchRooms, nextAuthSession]);

  const handleLogout = async () => {
    clearUserSession();
    setUser(null);
    try {
      await signOut({ redirect: false });
    } catch {
      // ignore
    }
  };

  return (
    <div style={{ position: 'relative', zIndex: 1, minHeight: '100vh', paddingBottom: '88px' }}>
      <PortalLoader loading={loading} corner="bottom-right" label="กำลังโหลดห้องสด..." accent="#38bdf8" />
      <RejoinRoomBanner />

      {/* Glass Navbar */}
      <header className="ytm-topbar">
        <div className="container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 0 }}>
          <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ width: '32px', height: '32px', borderRadius: '10px', background: 'rgba(255,255,255,0.16)', border: '1px solid rgba(255,255,255,0.28)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Play size={15} color="#fff" fill="#fff" style={{ marginLeft: '2px' }} />
            </div>
            <span style={{ fontSize: '18px', fontWeight: 700, letterSpacing: '-0.02em' }}>CarTune</span>
          </Link>

          <nav style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <a href="#how-it-works" className="btn btn-ghost btn-sm">วิธีใช้งาน</a>
            <a href="#rooms" className="btn btn-ghost btn-sm">ห้องที่เปิดอยู่</a>
            {user ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '3px 6px 3px 12px', borderRadius: '999px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.16)' }}>
                <span style={{ fontSize: '13px', fontWeight: 500, maxWidth: '120px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.name}</span>
                <button type="button" className="btn-icon" style={{ width: '28px', height: '28px' }} onClick={handleLogout} title="ออกจากระบบ"><LogOut size={14} /></button>
              </div>
            ) : (
              <Link href="/login" className="btn btn-white btn-sm"><LogIn size={14} /> เข้าสู่ระบบ</Link>
            )}
          </nav>
        </div>
      </header>

      {/* Full-Width Split Hero (uses desktop space naturally!) */}
      <section className="container" style={{ paddingTop: 'clamp(40px, 6vw, 76px)', paddingBottom: '56px' }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))',
            gap: '36px',
            alignItems: 'center',
          }}
        >
          {/* Left: Product Intro & Actions */}
          <div className="animate-fade-up">
            <span className="pill-badge" style={{ marginBottom: '18px' }}>
              <span className="live-dot" style={{ width: '6px', height: '6px' }} />
              ซิงก์คิว YouTube เรียลไทม์สำหรับรถและหน้าจอ
            </span>
            <h1 style={{ fontSize: 'clamp(34px, 4.6vw, 58px)', fontWeight: 800, lineHeight: 1.12, letterSpacing: '-0.035em' }}>
              เปิดเพลงด้วยกัน
              <br />
              <span style={{ color: 'rgba(255,255,255,0.58)' }}>ง่าย สะอาด เรียลไทม์</span>
            </h1>
            <p style={{ marginTop: '18px', fontSize: 'clamp(15px, 1.5vw, 17.5px)', color: 'var(--text-secondary)', maxWidth: '520px', lineHeight: 1.6 }}>
              สร้างห้องแชร์คิว YouTube ให้ทุกคนในรถเพิ่มเพลงจากมือถือ เปิดขึ้นจอภาพอัตโนมัติ พร้อมโหวตข้ามเพลง อิโมจิลอยขึ้นจอ และซิงก์เพลย์ลิสต์ YouTube ส่วนตัวผ่าน Google
            </p>
            <div style={{ marginTop: '28px', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <Link href="/create" className="btn btn-white btn-lg"><Plus size={18} /> สร้างห้องใหม่</Link>
              <Link href="/join" className="btn btn-secondary btn-lg">เข้าร่วมด้วยรหัสห้อง <ArrowRight size={17} /></Link>
            </div>
          </div>

          {/* Right: Animated SVG Illustration + Compact Stats */}
          <div className="glass animate-fade-up delay-2" style={{ padding: '24px', borderRadius: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <HeroSvgArt />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px', textAlign: 'center' }}>
              <div style={{ padding: '10px 8px', borderRadius: '14px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}>
                <div style={{ fontSize: '20px', fontWeight: 800 }}>{rooms.length}</div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>ห้องสด</div>
              </div>
              <div style={{ padding: '10px 8px', borderRadius: '14px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}>
                <div style={{ fontSize: '20px', fontWeight: 800 }}>∞</div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>ค้นหาไม่จำกัด</div>
              </div>
              <div style={{ padding: '10px 8px', borderRadius: '14px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}>
                <div style={{ fontSize: '20px', fontWeight: 800 }}>Auto</div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>จอภาพ</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How To Use */}
      <section id="how-it-works" className="container" style={{ marginBottom: '56px' }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '20px' }}>
          <div>
            <h2 style={{ fontSize: '24px', fontWeight: 700, letterSpacing: '-0.02em' }}>วิธีใช้งานใน 3 ขั้นตอน</h2>
            <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginTop: '4px' }}>ไม่ต้องติดตั้งแอป เปิดผ่านเบราว์เซอร์ได้ทั้งคอมและมือถือ</p>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
          {[
            { step: '01', art: <StepCreateSvg />, title: 'สร้างห้องและตั้งรหัส', desc: 'เจ้าของห้องตั้งชื่อและรหัสผ่าน ระบบออกรหัส 6 หลักพร้อมสิทธิ์แอดมินที่ผูกกับคีย์ลับโดยเฉพาะ' },
            { step: '02', art: <StepSyncSvg />, title: 'เปิดจอภาพ & แชร์ให้เพื่อน', desc: 'เปิดโหมดจอภาพได้ทันทีไม่ต้องตั้งชื่อ แล้วแชร์ลิงก์ผ่าน IG, TikTok, LINE หรือ QR Code' },
            { step: '03', art: <StepQueueSvg />, title: 'เลือกเพลง ซิงก์ และส่งอิโมจิ', desc: 'เพิ่มเพลงจากฟีดหรือค้นหาไม่จำกัด ล็อกอิน Google เพื่อซิงก์เพลย์ลิสต์ตัวเอง โหวตข้าม หรือส่งอิโมจิขึ้นจอ' },
          ].map((s, idx) => (
            <div key={s.step} className={`glass glass-hover animate-fade-up delay-${idx + 1}`} style={{ padding: '24px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.08em' }}>STEP {s.step}</span>
              </div>
              <div style={{ marginBottom: '14px' }}>{s.art}</div>
              <h3 style={{ fontSize: '17px', fontWeight: 700, marginBottom: '6px' }}>{s.title}</h3>
              <p style={{ fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Feature Grid (full-width balanced 3x2 on desktop) */}
      <section className="container" style={{ marginBottom: '56px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '14px' }}>
          {[
            { icon: <InfinityIcon size={20} />, title: 'ค้นหาไร้โควต้า', desc: 'ค้นหาชื่อเพลงหรือวางลิงก์ YouTube ได้ไม่จำกัดครั้ง' },
            { icon: <Smartphone size={20} />, title: 'ซิงก์ Google แยกบัญชี', desc: 'ล็อกอิน Google เพื่อดึงเพลย์ลิสต์ส่วนตัวของคุณเองเท่านั้น' },
            { icon: <Vote size={20} />, title: 'โหวตข้ามเพลง', desc: 'ทุกคนในห้องมีสิทธิ์โหวตข้ามเพลงที่กำลังเล่นได้' },
            { icon: <Heart size={20} />, title: 'อิโมจิ & ชื่อคนขอ', desc: 'แสดงชื่อคนขอเพลงพร้อมอิโมจิลอยขึ้นหน้าจอแบบเรียลไทม์' },
            { icon: <Share2 size={20} />, title: 'แชร์เปิดแอปทันที', desc: 'รองรับ Instagram, TikTok, LINE และแอปแชร์ในมือถือ' },
            { icon: <ShieldCheck size={20} />, title: 'ป้องกันแอบอ้างแอดมิน', desc: 'สิทธิ์แอดมินผูกกับคีย์ลับ คนตั้งชื่อซ้ำก็เอาสิทธิ์ไม่ได้' },
          ].map((f, i) => (
            <div key={i} className="glass" style={{ padding: '20px', display: 'flex', gap: '14px', alignItems: 'flex-start' }}>
              <div style={{ color: 'rgba(255,255,255,0.9)', padding: '9px', borderRadius: '11px', background: 'rgba(255,255,255,0.08)', flexShrink: 0 }}>{f.icon}</div>
              <div>
                <h3 style={{ fontSize: '15px', fontWeight: 700, marginBottom: '3px' }}>{f.title}</h3>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>{f.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Recent Rooms */}
      {recentRooms.length > 0 && (
        <section className="container" style={{ marginBottom: '44px' }}>
          <h2 style={{ fontSize: '19px', fontWeight: 700, marginBottom: '12px' }}>ห้องที่คุณเข้าล่าสุด</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '12px' }}>
            {recentRooms.map((rr) => (
              <Link key={rr.roomId} href={`/room/${rr.roomId}/${rr.role}`} className="glass glass-hover" style={{ padding: '16px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '15px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rr.name}</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{rr.roomId} · {rr.role === 'car' ? 'จอภาพ' : 'รีโมท/คิว'}</div>
                </div>
                <ArrowRight size={16} color="rgba(255,255,255,0.65)" />
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Live Public Rooms */}
      <section id="rooms" className="container">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', gap: '12px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span className="live-dot" />
            <h2 style={{ fontSize: '22px', fontWeight: 700 }}>ห้องที่เปิดอยู่ตอนนี้</h2>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={fetchRooms}><RefreshCw size={14} /> รีเฟรช</button>
        </div>

        {rooms.length === 0 ? (
          <div className="glass" style={{ padding: '42px 24px', textAlign: 'center' }}>
            <p style={{ fontSize: '15.5px', fontWeight: 600 }}>ยังไม่มีห้องสาธารณะที่เปิดอยู่ในขณะนี้</p>
            <p style={{ fontSize: '13.5px', color: 'var(--text-secondary)', marginTop: '6px', marginBottom: '18px' }}>เริ่มต้นสร้างห้องแรกของคุณได้เลย</p>
            <Link href="/create" className="btn btn-white"><Plus size={16} /> สร้างห้องใหม่</Link>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '16px' }}>
            {rooms.map((room) => (
              <Link key={room.roomId} href={`/join?id=${room.roomId}`} className="glass glass-hover" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span className="pill-badge pill-green">{room.roomId}</span>
                  <span className="pill-badge pill-cyan"><Monitor size={11} /> {room.displays?.length || 0} จอ</span>
                </div>
                <div style={{ fontSize: '16.5px', fontWeight: 700 }}>{room.name}</div>
                <div style={{ display: 'flex', gap: '12px', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><Crown size={13} /> {room.hostNickname}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><ListMusic size={13} /> {room.queue?.length || 0} เพลง</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><Users size={13} /> {room.members?.length || 0}</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Social Follow Footer with Brand SVG Logos */}
      <footer className="container wow-foot" style={{ marginTop: '72px' }}>
        <div
          className="glass"
          style={{
            padding: '28px 30px',
            borderRadius: '24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '20px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: '38px', height: '38px', borderRadius: '12px', background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.22)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Play size={17} color="#fff" fill="#fff" style={{ marginLeft: '2px' }} />
            </div>
            <div>
              <div style={{ fontSize: '17px', fontWeight: 800 }}>CarTune</div>
              <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>ติดตามข่าวสาร โค้ด และอัปเดตเวอร์ชันใหม่</div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <a href="https://instagram.com/thanawat.wia" target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm" style={{ gap: '8px' }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="2" width="20" height="20" rx="5" />
                <circle cx="12" cy="12" r="4" />
                <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
              </svg>
              <span>IG thanawat.wia</span>
            </a>

            <a href="https://github.com/wiayouhi" target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm" style={{ gap: '8px' }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
              </svg>
              <span>GitHub wiayouhi</span>
            </a>

            <a href="https://wianodehost.web.app/" target="_blank" rel="noopener noreferrer" className="btn btn-white btn-sm" style={{ gap: '8px' }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <path d="M2 12h20" />
                <path d="M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z" />
              </svg>
              <span>wianodehost.web.app</span>
            </a>
            <Link href="/status" className="btn btn-secondary btn-sm">สถานะเซิร์ฟเวอร์</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
