'use client';

import { useEffect, useRef, useState } from 'react';
import { getSocket } from '@/lib/socket';
import { emptyLyricClock, readLyricClock, sampleLyricClock } from '@/lib/lyricClock';
import { packetAge } from '@/lib/serverTime';

type Packet = { at?: number; time: number; videoId?: string; playing?: boolean; duration?: number };

const format = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor(t / 60) % 60;
  const sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

/** แถบเวลาเพลง: มี onSeek (แอดมิน) ลากเลื่อนได้ ไม่มีคือดูอย่างเดียว */
export default function Timeline({ videoId, fallback, onSeek }: { videoId?: string; fallback?: string; onSeek?: (time: number) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const nowLabel = useRef<HTMLSpanElement>(null);
  const clock = useRef(emptyLyricClock());
  const shown = useRef(0);
  const drag = useRef<number | null>(null);
  const pending = useRef<{ time: number; until: number } | null>(null);
  const totalRef = useRef(0);
  const [total, setTotal] = useState(() => (fallback || '').split(':').reduce((sum, v) => sum * 60 + (Number(v) || 0), 0));
  const [ready, setReady] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => { totalRef.current = total; }, [total]);

  useEffect(() => {
    const socket = getSocket();
    const onProgress = (p: Packet) => {
      if (p.videoId && videoId && p.videoId !== videoId) return;
      if (p.duration && p.duration > 0) setTotal(Math.round(p.duration));
      const now = performance.now();
      // หลังเลื่อนเวลา ไม่เอาค่าเก่าจากจอมาดึงแถบกลับ
      const wait = pending.current;
      if (wait && now < wait.until && Math.abs(p.time - wait.time) > 3) return;
      pending.current = null;
      clock.current = sampleLyricClock(clock.current, p.time + ((p.playing ?? true) ? packetAge(p.at) : 0), p.playing ?? true, now);
      setReady(true);
    };
    socket.on('progress', onProgress);

    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(100, now - last);
      last = now;
      const length = totalRef.current;
      const target = drag.current ?? Math.min(length, readLyricClock(clock.current, now));
      shown.current = drag.current !== null ? target : shown.current + (target - shown.current) * (1 - Math.exp(-dt / 90));
      const ratio = (length ? Math.min(1, Math.max(0, shown.current / length)) : 0).toFixed(4);
      if (root.current && root.current.style.getPropertyValue('--tl') !== ratio) root.current.style.setProperty('--tl', ratio);
      const text = clock.current.sampled || drag.current !== null ? format(target) : '--:--';
      if (nowLabel.current && nowLabel.current.textContent !== text) {
        nowLabel.current.textContent = text;
        track.current?.setAttribute('aria-valuenow', String(Math.floor(target)));
        track.current?.setAttribute('aria-valuetext', text);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); socket.off('progress', onProgress); };
  }, [videoId]);

  const seekable = Boolean(onSeek) && ready && total > 0;

  const timeAt = (x: number) => {
    const box = track.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (x - box.left) / box.width)) * total;
  };
  const commit = (time: number) => {
    const to = Math.min(Math.max(0, time), Math.max(0, total - 1));
    const now = performance.now();
    pending.current = { time: to, until: now + 2000 };
    clock.current = { ...clock.current, time: to, receivedAt: now };
    onSeek?.(to);
  };
  const stop = () => { drag.current = null; setDragging(false); };

  return (
    <div ref={root} className={['np-time', seekable ? 'can-seek' : '', dragging ? 'is-dragging' : ''].filter(Boolean).join(' ')}>
      <div
        ref={track}
        className="np-time-track"
        role={onSeek ? 'slider' : 'progressbar'}
        aria-label="เวลาเพลง"
        aria-valuemin={0}
        aria-valuemax={total}
        tabIndex={seekable ? 0 : undefined}
        onPointerDown={(e) => {
          if (!seekable || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = timeAt(e.clientX);
          setDragging(true);
        }}
        onPointerMove={(e) => { if (drag.current !== null) drag.current = timeAt(e.clientX); }}
        onPointerUp={() => { if (drag.current !== null) { commit(drag.current); stop(); } }}
        onPointerCancel={stop}
        onKeyDown={(e) => {
          if (!seekable || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
          e.preventDefault();
          commit(readLyricClock(clock.current, performance.now()) + (e.key === 'ArrowLeft' ? -5 : 5));
        }}
      >
        <div className="np-time-rail"><i /></div>
        <div className="np-time-head"><b /></div>
      </div>
      <div className="np-time-labels">
        <span ref={nowLabel}>--:--</span>
        {!ready && <em>เปิดจอภาพเพื่อดูเวลา</em>}
        <span>{total ? format(total) : '--:--'}</span>
      </div>
    </div>
  );
}
