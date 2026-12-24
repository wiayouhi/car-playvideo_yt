'use client';

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ListMusic, ListPlus, MessageSquareQuote, Pause, Play, Plus, SkipForward, SlidersHorizontal, RefreshCw, BookOpen, X } from 'lucide-react';
import SongRequests, { type RequestVoting, type SongRequestSummary } from './SongRequests';
import { getSocket } from '@/lib/socket';
import { lyricIndexAt, parseLyrics, withGaps, wordProgress, type LyricLine, type LyricPart } from '@/lib/lyrics';
import { emptyLyricClock, readLyricClock, sampleLyricClock } from '@/lib/lyricClock';

type Track = { id?: string; videoId?: string; title: string; thumbnail: string; addedBy?: string; channelTitle?: string; duration?: string };
type Props = {
  track: Track;
  next: Track[];
  playing: boolean;
  onClose: () => void;
  onToggle?: () => void;
  onSkip: () => void;
  roomName: string;
  onMenu: (m: 'feed' | 'search' | 'playlist') => void;
  requests: SongRequestSummary[];
  canApproveRequests: boolean;
  onRequestTrack: (id: string) => void;
  onRequestJump: (id: string) => void;
  onRequestDecision: (id: string, approved: boolean) => void;
  requestVoting: RequestVoting;
  hasVotedSkip: boolean;
  skipVoteCount: number;
};

type Progress = { time: number; videoId?: string; playing?: boolean };
type View = 'art' | 'lyrics' | 'queue';

function Words({ parts, text }: { parts: LyricPart[]; text: string }) {
  if (!parts.length) return <>{text}</>;
  return (
    <>
      {parts.map((part, i) => {
        const [, before, word, after] = part.text.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
        return (
          <Fragment key={i}>
            {before}
            {word && <span className="np-word" data-start={part.start} data-end={part.end} data-long={part.end - part.start >= 0.9 || undefined}>{word}</span>}
            {after}
          </Fragment>
        );
      })}
    </>
  );
}

function LyricRow({ line, index, current, active, synced, translation, onPick }: {
  line: LyricLine; index: number; current: number; active: boolean; synced: boolean; translation?: string; onPick?: () => void;
}) {
  const gap = !line.main && !line.back;
  return (
    <div
      data-lyric-index={index}
      onClick={gap ? undefined : onPick}
      aria-current={synced && active ? 'true' : undefined}
      className={[
        'np-line', line.side, gap ? 'gap' : '', gap && line.end - line.at < 2.5 ? 'short' : '',
        synced && active ? 'is-active' : '',
        synced && !active && index <= current ? 'is-past' : '',
      ].filter(Boolean).join(' ')}
    >
      {gap ? (
        <span className="np-dots" aria-hidden="true"><i /><i /><i /></span>
      ) : (
        <>
          {line.main && <span className="np-main"><Words parts={line.mainParts} text={line.main} /></span>}
          {translation && <span className="np-tr">{translation}</span>}
          {line.backGroups.map((back, i) => (
            <span className="np-back" data-start={back.start} data-end={Math.max(back.end + 0.6, line.end)} key={i}>
              <span><span>(<Words parts={back.parts} text={back.text} />)</span></span>
            </span>
          ))}
        </>
      )}
    </div>
  );
}

export default function NowPlaying(props: Props) {
  const [view, setView] = useState<View>('art');
  const { videoId, title, channelTitle, duration } = props.track;
  return <NowPlayingContent key={JSON.stringify([videoId, title, channelTitle, duration])} {...props} view={view} setView={setView} />;
}

function NowPlayingContent({ track, next, playing, onClose, onToggle, onSkip, onMenu, roomName, requests, canApproveRequests, onRequestTrack, onRequestJump, onRequestDecision, requestVoting, hasVotedSkip, skipVoteCount, view, setView }: Props & {
  view: View; setView: (view: View) => void;
}) {
  const [lyr, setLyr] = useState<{ synced: string; plain: string; lines?: LyricLine[]; total?: number } | null>(null);
  const versionKey = 'lyric-version:' + (track.videoId || track.title);
  const [skip, setSkip] = useState(() => { try { return Number(localStorage.getItem(versionKey)) || 0; } catch { return 0; } });
  const [tools, setTools] = useState(false);
  const [tr, setTr] = useState<Record<string, string>>({});
  const [hasSyncClock, setHasSyncClock] = useState(false);
  const [current, setCurrent] = useState(-1);
  const [activeIndexes, setActiveIndexes] = useState<number[]>([]);
  const [closing, setClosing] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const clock = useRef(emptyLyricClock());
  const currentRef = useRef(-1);
  const activeKeyRef = useRef('');
  const playingRef = useRef(playing);
  const touch = useRef<[number, number, boolean] | null>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { playingRef.current = playing; }, [playing]);
  useEffect(() => () => { if (leaveTimer.current) clearTimeout(leaveTimer.current); }, []);

  const leave = (then: () => void) => {
    if (leaveTimer.current) return;
    setClosing(true);
    leaveTimer.current = setTimeout(then, 280);
  };

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({
      title: track.title, artist: track.channelTitle || '', duration: track.duration || '', skip: String(skip),
    });
    fetch('/api/lyrics?' + query.toString(), {
      signal: controller.signal,
    })
      .then((r) => r.ok ? r.json() : { synced: '', plain: '' })
      .then((data: { synced: string; plain: string; lines?: LyricLine[]; total?: number }) => { if (!controller.signal.aborted) setLyr(data); })
      .catch(() => { if (!controller.signal.aborted) setLyr({ synced: '', plain: '' }); });
    return () => controller.abort();
  }, [track.videoId, track.title, track.channelTitle, track.duration, skip]);

  useEffect(() => {
    const socket = getSocket();
    const onProgress = (packet: Progress) => {
      if (!packet || !Number.isFinite(packet.time) || packet.time < 0) return;
      if (packet.videoId && track.videoId && packet.videoId !== track.videoId) return;
      const now = performance.now();
      const c = clock.current;
      const isPlaying = typeof packet.playing === 'boolean' ? packet.playing : playingRef.current;
      clock.current = sampleLyricClock(c, packet.time, isPlaying, now);
      if (!c.sampled) setHasSyncClock(true);
    };
    socket.on('progress', onProgress);
    return () => { socket.off('progress', onProgress); };
  }, [track.videoId, track.title]);

  const lines = useMemo(() => withGaps(lyr?.lines?.length ? lyr.lines : parseLyrics(lyr?.synced || '')), [lyr]);
  useEffect(() => {
    const texts = [...new Set([...lines.map((l) => l.main), ...(lyr?.plain || '').split('\n')].map((t) => t.trim()).filter(Boolean))];
    if (!texts.length) return;
    const controller = new AbortController();
    fetch('/api/lyrics', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texts }), signal: controller.signal })
      .then((r) => r.json())
      .then((data: { tr?: Record<string, string> }) => setTr(data.tr || {}))
      .catch(() => {});
    return () => controller.abort();
  }, [lines, lyr]);
  const [reading, setReading] = useState(false);
  const offsetKey = 'lyric-offset:' + (track.videoId || track.title);
  const [offset, setOffset] = useState(() => { try { return Number(localStorage.getItem(offsetKey)) || 0; } catch { return 0; } });
  const offsetRef = useRef(offset);
  useEffect(() => { offsetRef.current = offset; try { localStorage.setItem(offsetKey, String(offset)); } catch {} }, [offset, offsetKey]);
  const maxEnds = useMemo(() => {
    const ends: number[] = [];
    for (const line of lines) ends.push(Math.max(ends.at(-1) ?? 0, line.end));
    return ends;
  }, [lines]);

  useEffect(() => {
    if (reading || view !== 'lyrics' || !hasSyncClock || !lines.length) return;
    let frame = 0;
    let words: HTMLElement[] = [];
    let backs: HTMLElement[] = [];
    let index = -2;
    let activeKey = '';
    let gaps: { el: HTMLElement; end: number }[] = [];
    let shown = -Infinity;
    const tick = () => {
      const raw = readLyricClock(clock.current, performance.now()) + offsetRef.current;
      // กันเนื้อเด้งย้อน: ถอยหลังไม่ถึง 0.4 วิ ถือว่าเป็นสัญญาณแกว่ง
      const time = raw < shown && shown - raw < 0.4 ? shown : raw;
      shown = time;
      const nextIndex = lyricIndexAt(lines, time);
      const singing: number[] = [];
      for (let i = nextIndex; i >= 0 && maxEnds[i] > time; i--) {
        if (lines[i].end > time) singing.push(i);
      }
      singing.reverse();
      const key = singing.join(',');
      if (nextIndex !== index || key !== activeKey) {
        index = nextIndex;
        activeKey = key;
        const rows = singing.map((i) => ({
          line: lines[i],
          element: body.current?.querySelector<HTMLElement>('[data-lyric-index="' + i + '"]'),
        }));
        words = rows.flatMap(({ element }) => element ? Array.from(element.querySelectorAll<HTMLElement>('.np-word')) : []);
        backs = Array.from(body.current?.querySelectorAll<HTMLElement>('.np-back') ?? []);
        gaps = rows.flatMap(({ line, element }) => element && !line.main && !line.back ? [{ el: element, end: line.end }] : []);
        if (currentRef.current !== index) {
          currentRef.current = index;
          setCurrent(index);
        }
        if (activeKeyRef.current !== key) {
          activeKeyRef.current = key;
          setActiveIndexes(singing);
        }
      }
      for (const word of words) {
        const fill = wordProgress(time, Number(word.dataset.start), Number(word.dataset.end));
        word.style.setProperty('--fill', fill.toFixed(1));
        word.classList.toggle('is-sung', fill > 0);
        word.classList.toggle('is-glow', word.dataset.long === 'true' && fill > 0 && fill < 100);
      }
      for (const back of backs) {
        back.classList.toggle('is-in', time >= Number(back.dataset.start) && time < Number(back.dataset.end));
      }
      for (const { el, end } of gaps) {
        const left = end - time;
        el.dataset.lit = String(Math.max(0, Math.min(3, 4 - Math.ceil(left / 0.9))));
        el.classList.toggle('is-out', left <= 0.5);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      for (const back of backs) back.classList.remove('is-in');
    };
  }, [view, hasSyncClock, lines, maxEnds, reading]);

  // เลื่อนแบบหน่วงนุ่ม ไม่เลยเป้า จึงไม่เด้งกลับ
  useLayoutEffect(() => {
    const container = body.current;
    if (reading || view !== 'lyrics' || !hasSyncClock || !container) return;
    const row = container.querySelector<HTMLElement>('[data-lyric-index="' + current + '"]');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0, pos = container.scrollTop, last = performance.now();
    const until = last + 1100;
    const step = (now: number) => {
      const goal = row ? Math.max(0, Math.min(container.scrollHeight - container.clientHeight,
        container.scrollTop + row.getBoundingClientRect().top - container.getBoundingClientRect().top - container.clientHeight * 0.3)) : 0;
      pos = reduce ? goal : pos + (goal - pos) * (1 - Math.exp(-Math.max(0, now - last) / 140));
      last = now;
      container.scrollTop = pos;
      if (now < until) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    const stop = () => cancelAnimationFrame(frame);
    container.addEventListener('touchstart', stop, { passive: true });
    container.addEventListener('wheel', stop, { passive: true });
    return () => { stop(); container.removeEventListener('touchstart', stop); container.removeEventListener('wheel', stop); };
  }, [current, view, hasSyncClock, lines, reading, tr]);

  const plainText = lyr?.plain || lines.map((l) => [l.main, l.back && `(${l.back})`].filter(Boolean).join(' ')).join('\n');
  const hook = current >= 0 && lines[current]?.main.length > 5 &&
    lines.filter((line) => line.main === lines[current].main).length > 1;

  return (
    <div
      className={'np ' + (closing ? 'bye' : '')}
      onTouchStart={(e) => {
        const el = e.target as HTMLElement;
        const top = !el.closest('.np-body') || el.closest('.np-body')!.scrollTop <= 0;
        touch.current = el.closest('input') ? null : [e.touches[0].clientX, e.touches[0].clientY, top];
      }}
      onTouchEnd={(e) => {
        if (!touch.current) return;
        const [x, y, top] = touch.current;
        const dx = e.changedTouches[0].clientX - x;
        const dy = e.changedTouches[0].clientY - y;
        if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) leave(() => onMenu(dx > 0 ? 'feed' : 'playlist'));
        else if (top && dy > 110 && dy > Math.abs(dx) * 1.5) leave(onClose);
        touch.current = null;
      }}
    >
      <div className="np-bg" style={{ backgroundImage: 'url(' + track.thumbnail + ')' }} />
      <div className={'np-aura ' + (hook ? 'is-hook' : '')} aria-hidden="true" />
      <small className="np-room">กำลังเล่นในห้อง {roomName}</small>
      <div className="np-top">
        <button type="button" onClick={() => leave(onClose)} aria-label="ปิด"><ChevronDown size={28} /></button>
        <button type="button" onClick={() => leave(() => onMenu('feed'))}>หน้าแรก</button>
        <button type="button" onClick={() => leave(() => onMenu('search'))}>ค้นหา</button>
        <button type="button" onClick={() => leave(() => onMenu('playlist'))}>คลังเพลง</button>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {view !== 'art' && <img className="np-side" src={track.thumbnail} alt="" />}
      <div className="np-body" ref={body} key={view}>
        {view === 'art' ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={track.thumbnail} alt="" className={'np-cover ' + (playing ? 'is-playing' : '')} />
        ) : view === 'queue' ? (
          <>
            <div className="np-queue-actions">
              <button type="button" onClick={onSkip} aria-pressed={!canApproveRequests && hasVotedSkip}>
                <SkipForward size={17} /> {canApproveRequests ? 'ข้ามเพลงปัจจุบัน' : hasVotedSkip ? (requestVoting.enabled ? 'ยกเลิกโหวตข้าม' : 'ยกเลิกคำขอข้าม') : 'ขอข้ามเพลงปัจจุบัน'}
                {requestVoting.enabled && skipVoteCount > 0 && <small>{skipVoteCount}/{requestVoting.threshold}</small>}
              </button>
              <button type="button" onClick={() => leave(() => onMenu('search'))}><Plus size={17} /> ค้นหาเพื่อขอเพลง</button>
            </div>
            <SongRequests requests={requests} canApprove={canApproveRequests} onDecision={onRequestDecision} voting={requestVoting} />
            {next.length ? next.map((t, i) => (
              <div key={t.id || i} className="q-card">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={t.thumbnail} alt="" />
                <span><b>{t.title}</b><small>{i === 0 ? 'เพลงถัดไป · ' : ''}ขอโดย {t.addedBy}</small></span>
                {t.id && <div className="np-track-actions">
                  {i > 0 && <button type="button" className="queue-request-button" onClick={() => onRequestTrack(t.id!)}><ListPlus size={16} /> {canApproveRequests ? 'แซงคิว' : 'ขอแซงคิว'}</button>}
                  <button type="button" className="queue-request-button" onClick={() => onRequestJump(t.id!)}><Play size={16} /> {canApproveRequests ? 'ข้ามไป' : 'ขอข้ามไป'}</button>
                </div>}
              </div>
            )) : <p>ยังไม่มีเพลงถัดไป</p>}
          </>
        ) : !lyr ? <p>กำลังหาเนื้อเพลง...</p> : lines.length && !reading ? (
          <div className={'np-lyrics ' + (!hasSyncClock ? 'is-unsynced' : tools ? 'picking' : '')}>
            {!hasSyncClock && <small className="np-hint">เปิดจอภาพเพื่อให้เนื้อเพลงซิงค์ตามเวลาจริง</small>}
            {lines.map((line, i) => <LyricRow key={i} line={line} index={i} current={current} active={activeIndexes.includes(i)} synced={hasSyncClock} translation={tr[line.main]} onPick={tools && hasSyncClock ? () => setOffset(line.at - readLyricClock(clock.current, performance.now())) : undefined} />)}
          </div>
        ) : <div className="np-plain-lyrics">{plainText ? plainText.split('\n').map((t, i) => <div key={i}>{t || '\u00a0'}{tr[t.trim()] && <span className="np-tr">{tr[t.trim()]}</span>}</div>) : 'ไม่พบเนื้อเพลงนี้'}</div>}
      </div>
      {view === 'lyrics' && lyr && (
        <div className="np-sync">
          <div className={'np-tools ' + (tools ? 'open' : '')}>
            <div>
              {!reading && lines.length > 0 && <p>แตะบรรทัดที่กำลังร้อง เพื่อซิงค์ให้ตรง</p>}
              <button type="button" onClick={() => setOffset((v) => v - 0.25)}>ช้าลง</button>
              <button type="button" onClick={() => setOffset(0)} aria-label="รีเซ็ตซิงค์">{offset > 0 ? '+' : ''}{offset.toFixed(2)} วิ</button>
              <button type="button" onClick={() => setOffset((v) => v + 0.25)}>เร็วขึ้น</button>
              <button type="button" onClick={() => {
                const next = skip + 1;
                try { localStorage.setItem(versionKey, String(next)); } catch {}
                setLyr(null); setOffset(0); setSkip(next);
              }}><RefreshCw size={15} /> หาเนื้อใหม่{lyr.total ? ` ${skip % lyr.total + 1}/${lyr.total}` : ''}</button>
              <button type="button" onClick={() => setReading(!reading)}><BookOpen size={15} /> {reading ? 'ซิงค์ตามเพลง' : 'อ่านเอง'}</button>
            </div>
          </div>
          <button type="button" className="np-fab" onClick={() => setTools(!tools)} aria-expanded={tools}>
            {tools ? <><X size={16} /> ซ่อน</> : <><SlidersHorizontal size={16} /> ปรับเนื้อเพลง</>}
          </button>
        </div>
      )}
      <h2>{track.title}</h2>
      <small>{track.channelTitle || track.addedBy}</small>
      <div className="np-ctl">
        <button type="button" onClick={() => setView(view === 'lyrics' ? 'art' : 'lyrics')} aria-label="เนื้อเพลง" aria-pressed={view === 'lyrics'}><MessageSquareQuote /></button>
        {onToggle && <button type="button" onClick={onToggle} aria-label={playing ? 'พัก' : 'เล่น'}>{playing ? <Pause size={38} /> : <Play size={38} />}</button>}
        <button type="button" onClick={onSkip} aria-label={canApproveRequests ? 'ข้ามเพลง' : 'ขอข้ามเพลง'} aria-pressed={!canApproveRequests && hasVotedSkip}><SkipForward size={30} /></button>
        <button type="button" className="request-badge" onClick={() => setView(view === 'queue' ? 'art' : 'queue')} aria-label={canApproveRequests && requests.length ? `คิว มีคำขอรออนุมัติ ${requests.length} รายการ` : 'คิว'} aria-pressed={view === 'queue'}>
          <ListMusic />{canApproveRequests && requests.length > 0 && <small>{requests.length}</small>}
        </button>
      </div>
    </div>
  );
}
