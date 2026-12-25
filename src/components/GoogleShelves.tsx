'use client';
import { useEffect, useState } from 'react';

type Item = { videoId: string; title: string; thumbnail: string; channelTitle: string };
type Shelf<T> = { id: string; title: string; items: T[] };

export default function GoogleShelves<T extends Item>({ onAdd, added }: { onAdd: (t: T) => void; added: Record<string, boolean> }) {
  const [shelves, setShelves] = useState<Shelf<T>[]>([]);
  useEffect(() => {
    let live = true;
    (async () => {
      const d = await (await fetch('/api/youtube/my-playlists')).json();
      const all = await Promise.all([{ id: 'LL', title: 'เพลงที่คุณกดถูกใจ' }, ...(d.playlists || []).slice(0, 4)].map(async (p: { id: string; title: string }) => ({
        ...p, items: (await (await fetch(`/api/youtube/my-playlists?playlistId=${encodeURIComponent(p.id)}`)).json()).items || [],
      })));
      if (live) setShelves(all.filter((s) => s.items.length));
    })().catch(() => {});
    return () => { live = false; };
  }, []);
  return shelves.map((s) => (
    <section key={s.id} className="shelf">
      <h3>{s.title}</h3>
      <div style={{ overflowX: 'auto' }}>
        {s.items.slice(0, 20).map((t, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <button type="button" key={t.videoId + i} className={added[t.videoId] ? 'picked' : ''} style={{ animationDelay: `${Math.min(i, 8) * 45}ms` }} onClick={() => onAdd(t)}><span className="fd-cover"><img loading="lazy" decoding="async" src={t.thumbnail} alt="" /></span><span>{t.title}</span></button>
        ))}
      </div>
    </section>
  ));
}
