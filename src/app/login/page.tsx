'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { signIn, signOut, useSession } from 'next-auth/react';
import { ArrowLeft, Cookie, LogIn, LogOut, Play, ShieldCheck, User } from 'lucide-react';
import {
  AVATAR_COLORS,
  clearUserSession,
  getUserSession,
  saveUserSession,
  UserCookieSession,
} from '@/lib/cookies';
import { MdTextField } from '@/components/MaterialWrappers';
import { PortalLoader } from '@/components/PortalLoader';

export default function LoginPage() {
  const router = useRouter();
  const { data: nextAuthSession } = useSession();

  const [name, setName] = useState('');
  const [avatarColor, setAvatarColor] = useState('#ff0033');
  const [savedUser, setSavedUser] = useState<UserCookieSession | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const existing = getUserSession();
    if (existing) {
      setSavedUser(existing);
      setName(existing.name);
      setAvatarColor(existing.avatarColor || '#ff0033');
    } else if (nextAuthSession?.user?.name) {
      const synced: UserCookieSession = {
        id: (nextAuthSession.user as { id?: string }).id || `google_${Date.now()}`,
        name: nextAuthSession.user.name,
        avatarColor: '#ff0033',
        provider: 'google',
        image: nextAuthSession.user.image || undefined,
        loggedInAt: new Date().toISOString(),
      };
      saveUserSession(synced);
      setSavedUser(synced);
      setName(synced.name);
    }
  }, [nextAuthSession]);

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) {
      setError('กรุณากรอกชื่อเล่นของคุณ');
      return;
    }
    setError('');
    setLoading(true);
    saveUserSession({
      id: `user_${Date.now()}`,
      name: clean,
      avatarColor,
      provider: 'guest',
      loggedInAt: new Date().toISOString(),
    });
    setTimeout(() => router.push('/'), 300);
  };

  const handleLogout = async () => {
    setLoading(true);
    clearUserSession();
    setSavedUser(null);
    setName('');
    try {
      await signOut({ redirect: false });
    } catch {
      // ignore
    }
    setLoading(false);
  };

  return (
    <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px 16px', background: '#030303' }}>
      <PortalLoader loading={loading} corner="bottom-right" label="กำลังดำเนินการ..." />

      <div style={{ width: '100%', maxWidth: '410px' }} className="animate-spring-up">
        <div style={{ marginBottom: '16px' }}>
          <Link href="/" className="btn btn-ghost btn-sm"><ArrowLeft size={16} /> กลับหน้าแรก</Link>
        </div>

        <div className="card" style={{ padding: '30px 26px', borderRadius: '18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '20px' }}>
            <div style={{ width: '38px', height: '38px', borderRadius: '50%', background: '#ff0033', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Play size={18} color="#fff" fill="#fff" style={{ marginLeft: '2px' }} />
            </div>
            <div>
              <h1 style={{ fontSize: '20px', fontWeight: 700 }}>{savedUser ? 'บัญชีของคุณ' : 'เข้าสู่ระบบ'}</h1>
              <p style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>บันทึกด้วยคุกกี้ กลับมาใช้ต่อได้ทันที</p>
            </div>
          </div>

          {savedUser ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px', borderRadius: '12px', background: '#0f0f0f', border: '1px solid var(--border)' }}>
                <div style={{ width: '44px', height: '44px', borderRadius: '50%', background: savedUser.avatarColor || '#ff0033', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '18px', fontWeight: 700 }}>
                  {savedUser.name.slice(0, 1).toUpperCase()}
                </div>
                <div>
                  <div style={{ fontSize: '15px', fontWeight: 700 }}>{savedUser.name}</div>
                  <span className="pill-badge pill-green" style={{ marginTop: '3px' }}><ShieldCheck size={11} /> บันทึกในคุกกี้แล้ว</span>
                </div>
              </div>
              <Link href="/" className="btn btn-white" style={{ width: '100%' }}>กลับหน้าแรก</Link>
              <button type="button" className="btn btn-danger" style={{ width: '100%' }} onClick={handleLogout}>
                <LogOut size={16} /> ออกจากระบบ
              </button>
            </div>
          ) : (
            <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <MdTextField label="ชื่อเล่นของคุณ" placeholder="เช่น ปิ๊ก, บีม" value={name} onValueChange={setName} maxLength={24} autoFocus leadingIcon={<User size={16} />} />

              <div>
                <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '8px' }}>สีโปรไฟล์</div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {['#ff0033', ...AVATAR_COLORS.slice(0, 6)].map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setAvatarColor(color)}
                      style={{
                        width: '30px',
                        height: '30px',
                        borderRadius: '50%',
                        background: color,
                        border: avatarColor === color ? '2.5px solid #fff' : '2px solid transparent',
                        cursor: 'pointer',
                      }}
                    />
                  ))}
                </div>
              </div>

              {error && <div style={{ fontSize: '12.5px', color: '#ff8a84' }}>{error}</div>}

              <button type="submit" className="btn btn-white btn-lg" style={{ width: '100%' }}>
                <LogIn size={17} /> เข้าสู่ระบบ
              </button>

              <button type="button" className="btn btn-secondary" style={{ width: '100%' }} onClick={() => signIn('google', { callbackUrl: '/' })}>
                เข้าสู่ระบบด้วย Google
              </button>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: 'var(--text-muted)' }}>
                <Cookie size={14} /> จดจำสถานะไว้ในคุกกี้นาน 30 วัน
              </div>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
