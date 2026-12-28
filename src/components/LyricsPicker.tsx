'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { searchSources, type Found, type PickedLyrics, type Track } from '@/lib/lyricsSources';
import './lyrics-picker.css';

const LABEL = { word: 'คำต่อคำ', line: 'ทีละบรรทัด', plain: 'ข้อความ' };
const RANK = { word: 0, line: 1, plain: 2 };

export default function LyricsPicker({ track, onPick, onClose }: { track: Track; onPick: (d: PickedLyrics) => void; onClose: () => void }) {
  const [items, setItems] = useState<Found[]>([]);
  const [status, setStatus] = useState<Record<string, string>>({});
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  // ค้นเมื่อเปิดหน้านี้เท่านั้น
  useEffect(() => {
    let alive = true;
    for (const { source, result } of searchSources(track)) {
      setStatus((s) => ({ ...s, [source]: 'กำลังค้น' }));
      result.then((found) => {
        if (!alive) return;
        setItems((old) => [...old.filter((o) => o.source !== source), ...found].sort((a, b) => RANK[a.kind] - RANK[b.kind]));
        setStatus((s) => ({ ...s, [source]: String(found.length) }));
      }).catch(() => { if (alive) setStatus((s) => ({ ...s, [source]: 'ใช้ไม่ได้' })); });
    }
    return () => { alive = false; };
  }, [track.videoId, track.title, track.artist, track.duration]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = async (item: Found) => {
    setBusy(item.id); setError('');
    try {
      onPick(await item.load());
      setClosing(true);
    } catch {
      setError('โหลดเนื้อเพลงนี้ไม่สำเร็จ ลองรายการอื่น');
    }
    setBusy('');
  };

  return createPortal(
    <div className={'lp-back' + (closing ? ' out' : '')} onClick={() => setClosing(true)}
      onAnimationEnd={(e) => { if (closing && e.target === e.currentTarget) onClose(); }}>
      <div className="lp" role="dialog" aria-modal="true" aria-label="เลือกเนื้อเพลง" onClick={(e) => e.stopPropagation()}>
        <header><h2>เลือกเนื้อเพลง</h2><button type="button" onClick={() => setClosing(true)}>ปิด</button></header>
        <p>{Object.entries(status).map(([name, s]) => <span key={name}>{name} {s}</span>)}</p>
        {error && <p role="alert">{error}</p>}
        <ul>
          {items.map((item) => (
            <li key={item.source + item.id}>
              <button type="button" disabled={!!busy} onClick={() => pick(item)}>
                <span><b>{item.title}</b><small>{item.artist}</small>
                  <small>{item.source}{item.duration ? `, ${Math.floor(item.duration / 60)}:${String(Math.round(item.duration) % 60).padStart(2, '0')}` : ''}</small></span>
                <em className={item.kind}>{busy === item.id ? 'กำลังโหลด' : LABEL[item.kind]}</em>
              </button>
            </li>
          ))}
        </ul>
        {!items.length && Object.values(status).every((s) => s !== 'กำลังค้น') && <p>ไม่พบเนื้อเพลงของเพลงนี้</p>}
      </div>
    </div>, document.body);
}
