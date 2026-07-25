'use client';

import { useState, Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { ArrowLeft, KeyRound, Smartphone, Car, Loader2, Sparkles, AlertCircle, LogIn, User as UserIcon } from 'lucide-react';
import styles from './join.module.css';

function JoinForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const defaultId = searchParams?.get('id') || '';

  const { data: session } = useSession();
  const [form, setForm] = useState({
    roomId: defaultId,
    password: '',
    nickname: '',
    enterAs: 'queue' as 'queue' | 'car',
  });

  useEffect(() => {
    if (session?.user?.name && !form.nickname) {
      setForm((prev) => ({ ...prev, nickname: session?.user?.name || '' }));
    }
  }, [session, form.nickname]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!form.roomId.trim() || !form.password.trim() || !form.nickname.trim()) {
      setError('กรุณากรอกข้อมูลให้ครบ');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/rooms/${form.roomId.toUpperCase()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: form.password,
          nickname: form.nickname,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error === 'Wrong password' ? 'รหัสผ่านไม่ถูกต้อง' : data.error || 'เกิดข้อผิดพลาด');
        return;
      }

      // Save session
      localStorage.setItem(`room_${data.roomId}`, JSON.stringify({
        nickname: form.nickname,
        password: form.password,
        isHost: data.isHost,
      }));

      const view = form.enterAs === 'car' ? 'car' : 'queue';
      router.push(`/room/${data.roomId}/${view}`);
    } catch {
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className={styles.main}>
      <div className={styles.container}>
        <Link href="/" className={styles.backBtn}>
          <ArrowLeft size={16} /> กลับหน้าแรก
        </Link>

        <div className={`glass-card ${styles.card} animate-scale-fade`}>
          <div className={styles.cardHeader}>
            <div className={styles.cardIconSvg}><KeyRound size={24} /></div>
            <h1 className={styles.cardTitle}>เข้าร่วมห้อง</h1>
            <p className={styles.cardSub}>ใส่รหัสห้องและรหัสผ่านเพื่อเข้าร่วม</p>
          </div>

          <form onSubmit={handleSubmit} className={styles.form}>
            <div className="input-group">
              <label className="input-label">Room ID</label>
              <input
                id="join-room-id"
                className={`input ${styles.inputUpper}`}
                type="text"
                placeholder="เช่น ABC123"
                value={form.roomId}
                onChange={(e) => setForm({ ...form, roomId: e.target.value.toUpperCase() })}
                maxLength={6}
              />
            </div>

            <div className="input-group">
              <label className="input-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
                ชื่อเล่น
                {session?.user && <span style={{ fontSize: '12px', color: 'var(--primary)', display: 'flex', alignItems: 'center', gap: '4px' }}><UserIcon size={12}/> ล็อกอินแล้ว</span>}
              </label>
              <input
                id="join-nickname"
                className="input"
                type="text"
                placeholder="ชื่อที่คนอื่นจะเห็น"
                value={form.nickname}
                onChange={(e) => setForm({ ...form, nickname: e.target.value })}
                maxLength={20}
              />
            </div>

            <div className="input-group">
              <label className="input-label">รหัสผ่าน</label>
              <input
                id="join-password"
                className="input"
                type="password"
                placeholder="รหัสผ่านห้อง"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </div>

            {/* Enter As Toggle */}
            <div className={styles.enterAsGroup}>
              <p className={styles.enterAsLabel}>เข้าในฐานะ</p>
              <div className={styles.enterAsTabs}>
                <button
                  type="button"
                  id="enter-as-queue"
                  className={`${styles.enterTab} ${form.enterAs === 'queue' ? styles.enterTabActive : ''}`}
                  onClick={() => setForm({ ...form, enterAs: 'queue' })}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Smartphone size={16} /> ผู้เพิ่มคิว
                </button>
                <button
                  type="button"
                  id="enter-as-car"
                  className={`${styles.enterTab} ${form.enterAs === 'car' ? styles.enterTabActive : ''}`}
                  onClick={() => setForm({ ...form, enterAs: 'car' })}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Car size={16} /> หน้าจอรถ
                </button>
              </div>
            </div>

            {error && (
              <div className={styles.errorMsg}>
                <AlertCircle size={16} /> {error}
              </div>
            )}

            <button
              id="join-submit-btn"
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', padding: '16px', display: 'flex', gap: '8px', justifyContent: 'center' }}
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 className="animate-spin" size={18} />
                  กำลังเข้าร่วม...
                </>
              ) : (
                <>
                  <LogIn size={18} /> เข้าร่วมห้อง
                </>
              )}
            </button>
          </form>

          <div className={styles.divider}>
            <span>หรือ</span>
          </div>

          <Link href="/create" className={`btn btn-ghost ${styles.createLink}`}>
            <Sparkles size={16} /> สร้างห้องใหม่
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function JoinPage() {
  return (
    <Suspense fallback={<div style={{ color: 'white', textAlign: 'center', padding: '40px' }}>Loading...</div>}>
      <JoinForm />
    </Suspense>
  );
}
