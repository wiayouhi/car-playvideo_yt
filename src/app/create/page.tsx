'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { AlertCircle, ArrowLeft, Globe, KeyRound, Music, Plus, User } from 'lucide-react';
import { getUserSession, saveRoomSession, saveUserSession } from '@/lib/cookies';
import { MdSwitch, MdTextField } from '@/components/MaterialWrappers';
import { PortalLoader } from '@/components/PortalLoader';

export default function CreatePage() {
  const router = useRouter();
  const { data: nextAuthSession } = useSession();
  const [form, setForm] = useState({ name: '', password: '', hostNickname: '', isPublic: true });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const cookieUser = getUserSession();
    if (cookieUser?.name) setForm((p) => ({ ...p, hostNickname: p.hostNickname || cookieUser.name }));
    else if (nextAuthSession?.user?.name) setForm((p) => ({ ...p, hostNickname: p.hostNickname || nextAuthSession.user?.name || '' }));
  }, [nextAuthSession]);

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
        setError(data.error || 'สร้างห้องไม่สำเร็จ');
        setLoading(false);
        return;
      }

      if (!getUserSession()) {
        saveUserSession({ id: `user_${Date.now()}`, name: form.hostNickname.trim(), avatarColor: '#ff0033', provider: 'guest', loggedInAt: new Date().toISOString() });
      }
      try { localStorage.setItem(`pin:${String(data.roomId || data.room?.roomId).toUpperCase()}`, form.password); } catch {}
      saveRoomSession({
        roomId: data.roomId,
        name: data.name,
        nickname: form.hostNickname.trim(),
        isHost: true,
        hostSecret: data.hostSecret,
        role: 'queue',
        lastVisited: new Date().toISOString(),
      });
      router.push(`/room/${data.roomId}/queue`);
    } catch {
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
      setLoading(false);
    }
  };

  return (
    <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px 16px', background: '#030303' }}>
      <PortalLoader loading={loading} corner="bottom-right" label="กำลังสร้างห้อง..." />

      <div style={{ width: '100%', maxWidth: '430px' }} className="animate-spring-up">
        <div style={{ marginBottom: '16px' }}>
          <Link href="/" className="btn btn-ghost btn-sm"><ArrowLeft size={16} /> กลับหน้าแรก</Link>
        </div>

        <div className="card" style={{ padding: '30px 26px', borderRadius: '18px' }}>
          <h1 style={{ fontSize: '22px', fontWeight: 700, marginBottom: '4px' }}>สร้างห้องเพลงใหม่</h1>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '22px' }}>
            คุณจะได้สิทธิ์แอดมินของห้องนี้แบบผูกกับคีย์ลับ คนอื่นตั้งชื่อซ้ำก็เอาสิทธิ์ไม่ได้
          </p>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
            <MdTextField label="ชื่อห้อง" placeholder="เช่น รถเพื่อนปิ๊ก" value={form.name} onValueChange={(v) => setForm((p) => ({ ...p, name: v }))} maxLength={50} autoFocus leadingIcon={<Music size={16} />} />
            <MdTextField label="ชื่อเล่นแอดมิน" placeholder="ชื่อที่เพื่อนจะเห็น" value={form.hostNickname} onValueChange={(v) => setForm((p) => ({ ...p, hostNickname: v }))} maxLength={24} leadingIcon={<User size={16} />} />
            <MdTextField label="รหัสผ่านห้อง" type="password" placeholder="อย่างน้อย 4 ตัวอักษร" value={form.password} onValueChange={(v) => setForm((p) => ({ ...p, password: v }))} maxLength={30} leadingIcon={<KeyRound size={16} />} />

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderRadius: '10px', background: '#0f0f0f', border: '1px solid var(--border)' }}>
              <span style={{ fontSize: '13px', display: 'flex', alignItems: 'center', gap: '8px' }}><Globe size={16} /> แสดงห้องในหน้าแรก</span>
              <MdSwitch checked={form.isPublic} onChange={(c) => setForm((p) => ({ ...p, isPublic: c }))} />
            </div>

            {error && <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#ff8a84', fontSize: '13px' }}><AlertCircle size={15} /> {error}</div>}

            <button type="submit" className="btn btn-white btn-lg" style={{ width: '100%' }} disabled={loading}>
              <Plus size={18} /> สร้างห้องและเริ่มเลย
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
