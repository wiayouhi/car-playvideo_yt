'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSession, signIn, signOut } from 'next-auth/react';
import { Music, Sparkles, Car, Headphones, Crown, ListMusic, Search, Smartphone, Zap, Lock, RefreshCw, LogIn, LogOut, User as UserIcon } from 'lucide-react';
import styles from './page.module.css';

interface Room {
  roomId: string;
  name: string;
  hostNickname: string;
  queue: { id: string }[];
  members?: { socketId: string; nickname: string }[];
  createdAt: string;
  updatedAt: string;
}

export default function HomePage() {
  const { data: session } = useSession();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchRooms();
    const interval = setInterval(fetchRooms, 10000);
    return () => clearInterval(interval);
  }, []);

  const fetchRooms = async () => {
    try {
      const res = await fetch('/api/rooms');
      const data = await res.json();
      setRooms(data.rooms || []);
    } catch {
      console.error('Failed to fetch rooms');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className={styles.main}>
      {/* Auth Header */}

      <div style={{ position: 'absolute', top: '24px', right: '24px', zIndex: 10 }}>
        {session ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', background: 'rgba(255,255,255,0.05)', padding: '6px 12px', borderRadius: '24px', backdropFilter: 'blur(10px)', border: '1px solid rgba(255,255,255,0.1)' }}>
            {session.user?.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={session.user.image} alt="Profile" style={{ width: '28px', height: '28px', borderRadius: '50%' }} />
            ) : (
              <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <UserIcon size={16} />
              </div>
            )}
            <span style={{ fontSize: '14px', fontWeight: 500, color: '#fff' }}>{session.user?.name}</span>
            <button onClick={() => signOut()} className="btn btn-ghost btn-sm btn-icon" title="ออกจากระบบ">
              <LogOut size={16} />
            </button>
          </div>
        ) : (
          <button onClick={() => signIn('google')} className="btn btn-ghost btn-sm" style={{ display: 'flex', gap: '8px', alignItems: 'center', background: 'rgba(255,255,255,0.05)', backdropFilter: 'blur(10px)' }}>
            <LogIn size={16} />
            เข้าสู่ระบบ
          </button>
        )}
      </div>

      {/* Hero Section */}
      <section className={styles.hero}>
        <div className={styles.heroInner}>
          <div className={styles.logoBadge}>
            <Music size={18} className={styles.logoIconSvg} />
            <span className={styles.logoText}>CarTune</span>
          </div>

          <h1 className={styles.heroTitle}>
            เปิดเพลงในรถ
            <br />
            <span className={styles.heroGradient}>ให้ทุกคนในรถ</span>
            <br />
            เพิ่มคิวได้เอง
          </h1>

          <p className={styles.heroSub}>
            สร้างห้องดนตรี · แชร์ลิ้งให้เพื่อน · ค้นหาและเพิ่มเพลง YouTube ได้ทันที
          </p>

          <div className={styles.heroActions}>
            <Link href="/create" className="btn btn-primary">
              <Sparkles size={18} />
              สร้างห้องใหม่
            </Link>
            <Link href="/join" className="btn btn-ghost">
              <Car size={18} />
              เข้าร่วมด้วย ID
            </Link>
          </div>

          <div className={styles.heroStats}>
            <div className={styles.statItem}>
              <span className={styles.statNum}>{rooms.length}</span>
              <span className={styles.statLabel}>ห้องที่เปิดอยู่</span>
            </div>
            <div className={styles.statDivider} />
            <div className={styles.statItem}>
              <span className={styles.statNum}>∞</span>
              <span className={styles.statLabel}>เพลงไม่จำกัด</span>
            </div>
            <div className={styles.statDivider} />
            <div className={styles.statItem}>
              <span className={styles.statNum}>Real-time</span>
              <span className={styles.statLabel}>อัปเดตทันที</span>
            </div>
          </div>
        </div>

        {/* Floating Music Notes - SVG version */}
        <div className={styles.musicNotes} aria-hidden="true">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <span key={i} className={styles.note} style={{ '--i': i } as React.CSSProperties}>
              <Music size={24} />
            </span>
          ))}
        </div>
      </section>

      {/* Rooms Section */}
      <section className={styles.roomsSection}>
        <div className="container">
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>
              <span className={styles.liveIndicator} />
              ห้องที่เปิดอยู่ตอนนี้
            </h2>
            <button onClick={fetchRooms} className="btn btn-ghost btn-sm" style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <RefreshCw size={14} /> รีเฟรช
            </button>
          </div>

          {loading ? (
            <div className={`${styles.roomsGrid} stagger`}>
              {[1, 2, 3].map((i) => (
                <div key={i} className={`glass-card ${styles.roomCard} ${styles.skeletonCard}`}>
                  <div className={`skeleton ${styles.skeletonLine}`} style={{ width: '60%', height: '20px' }} />
                  <div className={`skeleton ${styles.skeletonLine}`} style={{ width: '40%', height: '14px', marginTop: '8px' }} />
                  <div className={`skeleton ${styles.skeletonLine}`} style={{ width: '80%', height: '14px', marginTop: '16px' }} />
                </div>
              ))}
            </div>
          ) : rooms.length === 0 ? (
            <div className={`glass-card ${styles.emptyState} animate-spring-up`}>
              <Headphones size={48} className={styles.emptyIconSvg} strokeWidth={1.5} />
              <h3>ยังไม่มีห้องที่เปิดอยู่</h3>
              <p>สร้างห้องแรกของคุณได้เลย!</p>
              <Link href="/create" className="btn btn-primary" style={{ marginTop: '16px' }}>
                สร้างห้อง
              </Link>
            </div>
          ) : (
            <div className={`${styles.roomsGrid} stagger`}>
              {rooms.map((room) => (
                <RoomCard key={room.roomId} room={room} />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Features Section */}
      <section className={styles.featuresSection}>
        <div className="container">
          <h2 className={styles.sectionTitle} style={{ textAlign: 'center', marginBottom: '48px' }}>
            ทำอะไรได้บ้าง?
          </h2>
          <div className={styles.featuresGrid}>
            {features.map((f, i) => (
              <div key={i} className={`glass-card ${styles.featureCard}`}
                style={{ '--delay': `${i * 80}ms` } as React.CSSProperties}>
                <div className={styles.featureIconSvg}>{f.icon}</div>
                <h3 className={styles.featureTitle}>{f.title}</h3>
                <p className={styles.featureSub}>{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}

function RoomCard({ room }: { room: Room }) {
  const timeAgo = (dateStr: string) => {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'เพิ่งสร้าง';
    if (mins < 60) return `${mins} นาทีที่แล้ว`;
    const hrs = Math.floor(mins / 60);
    return `${hrs} ชั่วโมงที่แล้ว`;
  };

  return (
    <Link href={`/join?id=${room.roomId}`} className={`glass-card ${styles.roomCard}`}>
      <div className={styles.roomCardHeader}>
        <div className={styles.roomIconSvg}>
          <Music size={20} />
        </div>
        <div className={styles.roomCardBadge}>
          <span className={styles.liveDot} />
          LIVE
        </div>
      </div>
      <h3 className={styles.roomName}>{room.name}</h3>
      <div className={styles.roomMeta}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <Crown size={14} /> {room.hostNickname}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <ListMusic size={14} /> {room.queue?.length || 0} เพลง
        </span>
      </div>
      <div className={styles.roomTime}>{timeAgo(room.updatedAt)}</div>
      <div className={styles.roomJoinBtn}>
        เข้าร่วม →
      </div>
    </Link>
  );
}

const features = [
  {
    icon: <Car size={24} />,
    title: 'หน้าจอสำหรับรถ',
    desc: 'แสดงวิดีโอ YouTube เต็มจอ พร้อมคิวเพลงและ widget แจ้งเตือนเพลงถัดไป',
  },
  {
    icon: <Smartphone size={24} />,
    title: 'เพิ่มคิวจากมือถือ',
    desc: 'คนในรถสแกน QR หรือใส่ ID เพื่อเพิ่มเพลงเข้าคิวได้ทันที',
  },
  {
    icon: <Search size={24} />,
    title: 'ค้นหาหรือใส่ลิ้ง',
    desc: 'ค้นหาด้วยชื่อเพลงหรือวางลิ้ง YouTube ได้เลย ง่ายมาก',
  },
  {
    icon: <Crown size={24} />,
    title: 'ระบบหัวห้อง',
    desc: 'หัวห้องควบคุมทุกอย่าง ลบคิว ข้ามเพลง หรือส่งสิทธิ์ให้คนอื่นได้',
  },
  {
    icon: <Zap size={24} />,
    title: 'Real-time Sync',
    desc: 'ทุกอย่างอัปเดตแบบ real-time ด้วย WebSocket ไม่ต้องรีเฟรช',
  },
  {
    icon: <Lock size={24} />,
    title: 'ปลอดภัยด้วยรหัส',
    desc: 'ทุกห้องมีรหัสผ่าน คนที่รู้รหัสเท่านั้นถึงเข้าได้',
  },
];
