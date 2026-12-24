'use client';
import { useEffect } from 'react';
import { useParams } from 'next/navigation';
import { removeRecentRoom } from '@/lib/cookies';

// ห้องที่ถูกปิด/ลบแล้วเข้าไม่ได้
export default function RoomLayout({ children }: { children: React.ReactNode }) {
  const id = useParams<{ id: string }>()?.id ?? "";
  useEffect(() => {
    if (!id) return;
    fetch('/api/rooms/' + id, { cache: 'no-store' }).then((r) => {
      if (r.status === 404) { removeRecentRoom(id.toUpperCase()); window.location.replace('/'); }
    }).catch(() => {});
  }, [id]);
  return children;
}
