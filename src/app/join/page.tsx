'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { AlertCircle, ArrowLeft, Hash, KeyRound, LogIn, Monitor, Smartphone, User } from 'lucide-react';
import { getRoomSession, getUserSession, saveRoomSession, saveUserSession } from '@/lib/cookies';
import { MdTextField } from '@/components/MaterialWrappers';
import { PortalLoader } from '@/components/PortalLoader';
import { RejoinRoomBanner } from '@/components/RejoinRoomBanner';

function JoinForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const defaultId = (searchParams?.get('id') || '').toUpperCase();
  const defaultMode = searchParams?.get('mode') === 'car' ? 'car' : 'queue';

  const { data: nextAuthSession } = useSession();
  const [form, setForm] = useState({ roomId: defaultId, password: '', nickname: '', enterAs: defaultMode as 'queue' | 'car' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [key, setKey] = useState('');

  useEffect(() => {
    const k = new URLSearchParams(window.location.hash.slice(1)).get('k');
    if (k && defaultId) setKey(k); // eslint-disable-line react-hooks/set-state-in-effect
  }, [defaultId]);

  useEffect(() => {
    const cookieUser = getUserSession();
    if (cookieUser?.name) setForm((p) => ({ ...p, nickname: p.nickname || cookieUser.name }));
    else if (nextAuthSession?.user?.name) setForm((p) => ({ ...p, nickname: p.nickname || nextAuthSession.user?.name || '' }));
  }, [nextAuthSession]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!form.roomId.trim() || (!key && !form.password.trim())) {
      setError('กรุณากรอก Room ID และรหัสผ่าน');
      return;
    }
    if (form.enterAs === 'queue' && !form.nickname.trim()) {
      setError('กรุณากรอกชื่อเล่นสำหรับใช้งานรีโมท');
      return;
    }

    setLoading(true);
    try {
      const cleanId = form.roomId.trim().toUpperCase();
      const nickToUse = form.enterAs === 'car' ? 'จอภาพ' : form.nickname.trim();
      const res = await fetch(`/api/rooms/${cleanId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: form.password, access: key || undefined, nickname: nickToUse }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(key && res.status === 401 ? 'QR นี้ใช้ไม่ได้แล้ว กรุณาใส่รหัสห้อง' : data.error || 'เข้าร่วมห้องไม่สำเร็จ');
        if (res.status === 401) setKey('');
        setLoading(false);
        return;
      }

      if (form.enterAs === 'queue' && !getUserSession()) {
        saveUserSession({ id: `user_${Date.now()}`, name: nickToUse, avatarColor: '#ff0033', provider: 'guest', loggedInAt: new Date().toISOString() });
      }

      if (form.password) { try { localStorage.setItem(`pin:${cleanId}`, form.password); } catch {} }

      // Preserve existing hostSecret if the real host is re-entering their own room!
      const existing = getRoomSession(cleanId);
      saveRoomSession({
        roomId: data.roomId,
        name: data.name,
        access: data.access,
        nickname: nickToUse,
        isHost: Boolean(existing?.hostSecret),
        hostSecret: existing?.hostSecret,
        role: form.enterAs,
        lastVisited: new Date().toISOString(),
      });

      router.push(`/room/${data.roomId}/${form.enterAs}`);
    } catch {
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
      setLoading(false);
    }
  };

  return (
    <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px 16px' }}>
      <PortalLoader loading={loading} corner="bottom-right" label={form.enterAs === 'car' ? 'กำลังเปิดจอภาพ...' : 'กำลังเข้าห้อง...'} />
      <RejoinRoomBanner />

      <div style={{ width: '100%', maxWidth: '430px' }} className="animate-spring-up">
        <div style={{ marginBottom: '16px' }}>
          <Link href="/" className="btn btn-ghost btn-sm"><ArrowLeft size={16} /> กลับหน้าแรก</Link>
        </div>

        <div className="card" style={{ padding: '30px 26px', borderRadius: '18px' }}>
          <h1 style={{ fontSize: '22px', fontWeight: 700, marginBottom: '4px' }}>เข้าร่วมห้อง</h1>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '18px' }}>
            {key ? `ห้อง ${form.roomId} ใส่ชื่อแล้วเข้าได้เลย` : 'เลือกเป็นรีโมทเพิ่มเพลง หรือเปิดเป็นจอภาพอัตโนมัติ'}
          </p>

          <div style={{ display: key ? 'none' : 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '18px' }}>
            <button type="button" className={`chip ${form.enterAs === 'queue' ? 'active' : ''}`} style={{ justifyContent: 'center', height: '40px' }} onClick={() => setForm((p) => ({ ...p, enterAs: 'queue' }))}>
              <Smartphone size={15} /> รีโมท / คิว
            </button>
            <button type="button" className={`chip ${form.enterAs === 'car' ? 'active' : ''}`} style={{ justifyContent: 'center', height: '40px' }} onClick={() => setForm((p) => ({ ...p, enterAs: 'car' }))}>
              <Monitor size={15} /> จอภาพ (Auto)
            </button>
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
            {!key && <MdTextField label="Room ID" placeholder="เช่น ABC123" value={form.roomId} onValueChange={(v) => setForm((p) => ({ ...p, roomId: v.toUpperCase() }))} maxLength={6} leadingIcon={<Hash size={16} />} />}

            {form.enterAs === 'queue' ? (
              <MdTextField label="ชื่อเล่น" placeholder="ชื่อที่จะแสดงบนหน้าจอตอนขอเพลง" value={form.nickname} onValueChange={(v) => setForm((p) => ({ ...p, nickname: v }))} maxLength={24} leadingIcon={<User size={16} />} />
            ) : (
              <div style={{ padding: '10px 12px', borderRadius: '10px', background: '#111', border: '1px solid var(--border)', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                โหมดจอภาพไม่ต้องตั้งชื่อ ระบบจะขึ้นเป็น &ldquo;จอภาพ 1&rdquo;, &ldquo;จอภาพ 2&rdquo; อัตโนมัติ
              </div>
            )}

            {!key && <MdTextField label="รหัสผ่านห้อง" type="password" placeholder="รหัสผ่านห้อง" value={form.password} onValueChange={(v) => setForm((p) => ({ ...p, password: v }))} leadingIcon={<KeyRound size={16} />} />}

            {error && <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#ff8a84', fontSize: '13px' }}><AlertCircle size={15} /> {error}</div>}

            <button type="submit" className="btn btn-white btn-lg" style={{ width: '100%' }} disabled={loading}>
              <LogIn size={17} /> {form.enterAs === 'car' ? 'เปิดเป็นจอภาพ' : 'เข้าร่วมห้อง'}
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}

export default function JoinPage() {
  return (
    <Suspense fallback={<PortalLoader loading={true} corner="bottom-right" label="กำลังโหลด..." />}>
      <JoinForm />
    </Suspense>
  );
}
