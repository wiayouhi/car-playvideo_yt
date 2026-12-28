'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, X } from 'lucide-react';
import { rankOf, searchSources, type Found, type PickedLyrics, type Track } from '@/lib/lyricsSources';
import './lyrics-picker.css';

const LABEL = { word: 'คำต่อคำ', line: 'ทีละบรรทัด', plain: 'ข้อความ' };
const FILTERS = [['all', 'ทั้งหมด'], ['word', 'คำต่อคำ'], ['duet', 'แยกคนร้อง']] as const;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// โครงร่างระหว่างโหลด: หน้าเนื้อเพลงเป็นบรรทัด หน้าเลือกเนื้อเป็นการ์ด
export function LyricsLoading({ done, total }: { done?: number; total?: number }) {
  return (
    <div className={'lp-loading ' + (total ? 'cards' : 'lines')} role="status" aria-label="กำลังหาเนื้อเพลง">
      {total ? <><span>กำลังหาเนื้อเพลง {done}/{total} แหล่ง</span><div className="lp-bar"><span style={{ width: `${((done || 0) / total) * 100}%` }} /></div></> : null}
      {Array.from({ length: total ? 4 : 6 }, (_, i) => total
        ? <div className="sk-card" key={i} aria-hidden="true"><i className="sk sk-icon" /><span><i className="sk" /><i className="sk" /><i className="sk" /></span></div>
        : <i className="sk sk-line" key={i} aria-hidden="true" />)}
    </div>
  );
}

type Props = { track: Track; onPick: (d: PickedLyrics) => void; onAuto: () => void; onClose: () => void };

export default function LyricsPicker({ track, onPick, onAuto, onClose }: Props) {
  const [items, setItems] = useState<Found[]>([]);
  const [status, setStatus] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState({ done: 0, total: 0, loading: true });
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all');
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const mounted = useRef(true);

  // ปิดด้วยตัวจับเวลา ไม่รอเหตุการณ์จากอนิเมชั่น หน้าต่างจึงไม่ค้างบังจอ
  const close = () => { setClosing(true); window.setTimeout(onClose, 230); };

  useEffect(() => {
    mounted.current = true;
    let alive = true;
    const runs = searchSources(track);
    let done = 0;
    setProgress({ done, total: runs.length, loading: true });
    const tick = () => { done += 1; if (alive) setProgress({ done, total: runs.length, loading: true }); };
    // รอครบทุกแหล่งแล้วค่อยแสดงพร้อมกัน
    Promise.all(runs.map(({ source, result }) => result.then(
      (found) => { tick(); return { source, found, note: found.length ? `${found.length} รายการ` : 'ไม่พบ' }; },
      () => { tick(); return { source, found: [] as Found[], note: 'ใช้ไม่ได้' }; },
    ))).then((all) => {
      if (!alive) return;
      setItems(all.flatMap((a) => a.found).sort((a, b) => rankOf(b) - rankOf(a)));
      setStatus(Object.fromEntries(all.map((a) => [a.source, a.note])));
      setProgress({ done: runs.length, total: runs.length, loading: false });
    });
    return () => { alive = false; mounted.current = false; };
  }, [track.videoId, track.title, track.artist, track.duration]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = async (item: Found) => {
    setBusy(item.source + item.id); setError('');
    try {
      const data = await item.load();
      if (!mounted.current) return;
      onPick(data);
      close();
    } catch {
      setError('โหลดรายการนี้ไม่สำเร็จ ลองรายการอื่น');
    }
    setBusy('');
  };

  const shown = items.filter((i) => filter === 'all' || (filter === 'word' ? i.kind === 'word' : i.duet));
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return createPortal(
    <div className={'lp-back' + (closing ? ' out' : '')} onPointerDown={stop} onTouchStart={stop}
      onClick={(e) => { e.stopPropagation(); close(); }}>
      <div className="lp" role="dialog" aria-modal="true" aria-label="เปลี่ยนเนื้อเพลง" onClick={stop}
        onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
        <div className="lp-head">
          <div><h2>เปลี่ยนเนื้อเพลง</h2><p>{track.title}</p></div>
          <button type="button" className="lp-x" aria-label="ปิด" autoFocus onClick={close}><X size={18} /></button>
        </div>
        <button type="button" className="lp-auto" onClick={() => { onAuto(); close(); }}>
          <Sparkles size={20} /><span><b>ใช้แบบอัตโนมัติ</b><small>ให้ระบบเลือกแหล่งให้</small></span>
        </button>
        <div className="lp-filters">
          {FILTERS.map(([key, name]) => <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{name}</button>)}
        </div>
        {error && <p className="lp-note" role="alert">{error}</p>}
        {progress.loading ? <LyricsLoading done={progress.done} total={progress.total} /> : <ul>
          {shown.map((item) => (
            <li key={item.source + item.id}>
              <button type="button" disabled={!!busy} onClick={() => pick(item)}>
                <span className={'lp-glyph ' + item.kind} aria-hidden="true"><i /><i /><i /></span>
                <span className="lp-info">
                  <b>{item.title}</b>
                  <small>{item.artist}{item.duration ? `, ${clock(item.duration)}` : ''}</small>
                  {item.preview && <q>{item.preview}</q>}
                  <span className="lp-tags">
                    <em>{item.source}</em>
                    <em className={item.kind}>{busy === item.source + item.id ? 'กำลังโหลด' : LABEL[item.kind]}</em>
                    {item.duet && <em className="duet">แยกคนร้อง</em>}
                    {item.back && <em className="backv">เสียงประสาน</em>}
                  </span>
                </span>
              </button>
            </li>
          ))}
          {!shown.length && <li className="lp-note">{filter === 'all' ? 'ไม่พบเนื้อเพลงของเพลงนี้' : 'ไม่มีผลแบบนี้ กด “ทั้งหมด” เพื่อดูรายการอื่น'}</li>}
        </ul>}
        <div className="lp-status">{Object.entries(status).map(([name, s]) => <span key={name}>{name}: {s}</span>)}</div>
      </div>
    </div>, document.body);
}
