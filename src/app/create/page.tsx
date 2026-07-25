'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Music, Sparkles, AlertCircle, Lightbulb, Loader2 } from 'lucide-react';
import styles from './create.module.css';

export default function CreatePage() {
  const router = useRouter();
  const [form, setForm] = useState({
    name: '',
    password: '',
    hostNickname: '',
    isPublic: true,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!form.name.trim() || !form.password.trim() || !form.hostNickname.trim()) {
      setError('กรุณากรอกข้อมูลให้ครบทุกช่อง');
      return;
    }

    if (form.password.length < 4) {
      setError('รหัสผ่านต้องมีอย่างน้อย 4 ตัวอักษร');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'เกิดข้อผิดพลาด');
        return;
      }

      // Save session info
      localStorage.setItem(`room_${data.roomId}`, JSON.stringify({
        nickname: form.hostNickname,
        password: form.password,
        isHost: true,
      }));

      // Host goes to car view
      router.push(`/room/${data.roomId}/car`);
    } catch {
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className={styles.main}>
      <div className={styles.container}>
        {/* Back */}
        <Link href="/" className={styles.backBtn}>
          <ArrowLeft size={16} /> กลับหน้าแรก
        </Link>

        <div className={`glass-card ${styles.card}`}>
          <div className={styles.cardHeader}>
            <div className={styles.cardIconSvg}><Music size={24} /></div>
            <h1 className={styles.cardTitle}>สร้างห้องใหม่</h1>
            <p className={styles.cardSub}>ตั้งค่าห้องดนตรีของคุณ</p>
          </div>

          <form onSubmit={handleSubmit} className={styles.form}>
            <div className="input-group">
              <label className="input-label">ชื่อห้อง</label>
              <input
                id="room-name"
                className="input"
                type="text"
                placeholder="เช่น รถเพื่อนปิ๊ก, ทริปเขาใหญ่"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                maxLength={50}
                autoFocus
              />
            </div>

            <div className="input-group">
              <label className="input-label">ชื่อเล่นของคุณ (หัวห้อง)</label>
              <input
                id="host-nickname"
                className="input"
                type="text"
                placeholder="เช่น ปิ๊ก"
                value={form.hostNickname}
                onChange={(e) => setForm({ ...form, hostNickname: e.target.value })}
                maxLength={20}
              />
            </div>

            <div className="input-group">
              <label className="input-label">รหัสผ่านห้อง</label>
              <input
                id="room-password"
                className="input"
                type="password"
                placeholder="อย่างน้อย 4 ตัวอักษร"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                maxLength={30}
              />
            </div>

            <label className={styles.checkboxRow}>
              <div className={`${styles.toggle} ${form.isPublic ? styles.toggleOn : ''}`}
                onClick={() => setForm({ ...form, isPublic: !form.isPublic })}
                role="switch"
                aria-checked={form.isPublic}
                tabIndex={0}
                onKeyDown={(e) => e.key === ' ' && setForm({ ...form, isPublic: !form.isPublic })}
              >
                <div className={styles.toggleThumb} />
              </div>
              <span className={styles.checkboxLabel}>
                แสดงห้องในหน้าแรก (สาธารณะ)
              </span>
            </label>

            {error && (
              <div className={styles.errorMsg}>
                <AlertCircle size={16} /> {error}
              </div>
            )}

            <button
              id="create-room-btn"
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', padding: '16px', display: 'flex', gap: '8px', justifyContent: 'center' }}
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 className="animate-spin" size={18} />
                  กำลังสร้างห้อง...
                </>
              ) : (
                <>
                  <Sparkles size={18} /> สร้างห้องและเริ่มเลย
                </>
              )}
            </button>
          </form>

          <div className={styles.infoBox}>
            <p style={{ display: 'flex', gap: '8px' }}>
              <Lightbulb size={18} style={{ flexShrink: 0, color: 'var(--accent-primary)' }} /> 
              <span>หลังสร้างห้อง คุณจะเข้าสู่หน้าจอรถอัตโนมัติ แชร์ Room ID ให้เพื่อนในรถได้เลย!</span>
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
