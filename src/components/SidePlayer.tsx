'use client';
import { useEffect, useRef, useState } from 'react';
import { getSocket } from '@/lib/socket';
import { emptyLyricClock, readLyricClock, sampleLyricClock } from '@/lib/lyricClock';
import { lyricIndexAt, parseLyrics } from '@/lib/lyrics';

type Track = { videoId: string; title: string; channelTitle?: string; duration?: string; thumbnail?: string };

export default function SidePlayer({ track, playing, onOpen, onArtist }: { track: Track; playing: boolean; onOpen: () => void; onArtist: (name: string) => void }) {
  const [wide, setWide] = useState(false);
  const [lines, setLines] = useState<ReturnType<typeof parseLyrics>>([]);
  const [at, setAt] = useState(-1);
  const clock = useRef(emptyLyricClock());
  useEffect(() => {
    const m = window.matchMedia('(min-width: 1200px)');
    const sync = () => setWide(m.matches);
    sync(); m.addEventListener('change', sync);
    return () => m.removeEventListener('change', sync);
  }, []);
  useEffect(() => {
    setLines([]); setAt(-1); clock.current = emptyLyricClock();
    if (!wide) return;
    const c = new AbortController();
    fetch('/api/lyrics?' + new URLSearchParams({ title: track.title, artist: track.channelTitle || '', duration: track.duration || '', skip: '0' }), { signal: c.signal })
      .then((r) => r.json()).then((d) => setLines(parseLyrics(d.synced || ''))).catch(() => {});
    return () => c.abort();
  }, [wide, track.videoId, track.title, track.channelTitle, track.duration]);
  useEffect(() => {
    const socket = getSocket();
    const onProgress = (p: { time: number; videoId?: string; playing?: boolean }) => {
      if (!Number.isFinite(p?.time) || (p.videoId && p.videoId !== track.videoId)) return;
      clock.current = sampleLyricClock(clock.current, p.time, p.playing ?? playing, performance.now());
    };
    socket.on('progress', onProgress);
    const timer = setInterval(() => { if (clock.current.sampled) setAt(lyricIndexAt(lines, readLyricClock(clock.current, performance.now()))); }, 250);
    return () => { socket.off('progress', onProgress); clearInterval(timer); };
  }, [lines, playing, track.videoId]);
  if (!wide) return null;
  const names = (track.channelTitle || '').replace(/ - Topic$/, '').split(/\s*(?:,|&| และ | feat\.? | ft\.? )\s*/).filter(Boolean);
  const from = Math.max(at, 0);
  return (
    <aside className="side">
      <div className="side-bg" style={{ backgroundImage: `url("${track.thumbnail}")` }} />
      <button type="button" className="side-cover" onClick={onOpen} aria-label="เปิดหน้าเพลง"><img key={track.videoId} src={track.thumbnail} alt="" /></button>
      <h3>{track.title}</h3>
      <p>{names.map((n) => <button type="button" key={n} onClick={() => onArtist(n)}>{n}</button>)}</p>
      <div className="side-lyrics" onClick={onOpen}>
        {lines.slice(from, from + 4).map((l, i) => <div key={from + i} className={from + i === at ? 'on' : ''}>{l.main}</div>)}
      </div>
    </aside>
  );
}
