'use client';

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ListMusic, ListPlus, MessageSquareQuote, Pause, Play, Plus, SkipForward } from 'lucide-react';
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

function LyricRow({ line, index, current, active, synced }: {
  line: LyricLine; index: number; current: number; active: boolean; synced: boolean;
}) {
  const gap = !line.main && !line.back;
  return (
    <div
      data-lyric-index={index}
      aria-current={synced && active ? 'true' : undefined}
      className={[
        'np-line', line.side, gap ? 'gap' : '',
        synced && active ? 'is-active' : '',
        synced && !active && index <= current ? 'is-past' : '',
      ].filter(Boolean).join(' ')}
    >
      {gap ? (
        <span className="np-dots" aria-hidden="true"><i /><i /><i /></span>
      ) : (
        <>
          {line.main && <span className="np-main"><Words parts={line.mainParts} text={line.main} /></span>}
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
  const [lyr, setLyr] = useState<{ synced: string; plain: string; lines?: LyricLine[] } | null>(null);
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
      title: track.title, artist: track.channelTitle || '', duration: track.duration || '',
    });
    fetch('/api/lyrics?' + query.toString(), {
      signal: controller.signal,
    })
      .then((r) => r.ok ? r.json() : { synced: '', plain: '' })
      .then((data: { synced: string; plain: string; lines?: LyricLine[] }) => { if (!controller.signal.aborted) setLyr(data); })
      .catch(() => { if (!controller.signal.aborted) setLyr({ synced: '', plain: '' }); });
    return () => controller.abort();
  }, [track.videoId, track.title, track.channelTitle, track.duration]);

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
    const tick = () => {
      const time = readLyricClock(clock.current, performance.now()) + offsetRef.current;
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
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      for (const back of backs) back.classList.remove('is-in');
    };
  }, [view, hasSyncClock, lines, maxEnds, reading]);

  // Animate only on a line change. A new target starts from the current scroll
  // position, so rapid lines and seeks never queue competing scroll animations.
  useLayoutEffect(() => {
    const container = body.current;
    if (reading || view !== 'lyrics' || !hasSyncClock || !container) return;
    const row = container.querySelector<HTMLElement>('[data-lyric-index="' + current + '"]');
    const target = row
      ? Math.max(0, container.scrollTop + row.getBoundingClientRect().top - container.getBoundingClientRect().top - container.clientHeight * 0.32)
      : 0;
    const rows = Array.from(container.querySelectorAll<HTMLElement>('.np-line'));
    // back vocals above the new line are about to collapse: aim for the final position
    const shrink = rows.slice(0, Math.max(0, current)).reduce((sum, el) =>
      sum + Array.from(el.querySelectorAll<HTMLElement>('.np-back:not(.is-in)')).reduce((h, back) => h + back.offsetHeight, 0), 0);
    const start = container.scrollTop;
    container.scrollTop = Math.max(0, target - shrink);
    const delta = container.scrollTop - start;
    if (Math.abs(delta) < 1 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const view0 = container.getBoundingClientRect();
    let order = 0;
    for (const el of rows) {
      const box = el.getBoundingClientRect();
      if (box.bottom + delta < view0.top || box.top > view0.bottom + Math.abs(delta)) continue;
      el.animate([{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }], {
        duration: 620, delay: Math.min(order++, 9) * 45, easing: 'cubic-bezier(.25,.8,.25,1)', fill: 'backwards', composite: 'add',
      });
    }
  }, [current, view, hasSyncClock, lines, reading]);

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
          <div className={'np-lyrics ' + (!hasSyncClock ? 'is-unsynced' : '')}>
            {!hasSyncClock && <small className="np-hint">เปิดจอภาพเพื่อให้เนื้อเพลงซิงค์ตามเวลาจริง</small>}
            {lines.map((line, i) => <LyricRow key={i} line={line} index={i} current={current} active={activeIndexes.includes(i)} synced={hasSyncClock} />)}
          </div>
        ) : <p className="np-plain-lyrics">{lyr.plain || lines.map((l) => [l.main, l.back && `(${l.back})`].filter(Boolean).join(' ')).join('\n') || 'ไม่พบเนื้อเพลงนี้'}</p>}
      </div>
      {view === 'lyrics' && lines.length > 0 && (
        <div className="np-sync">
          {!reading && <>
            <button type="button" onClick={() => setOffset((v) => v - 0.25)}>ช้าลง</button>
            <button type="button" onClick={() => setOffset(0)} aria-label="รีเซ็ตซิงค์">{offset > 0 ? '+' : ''}{offset.toFixed(2)} วิ</button>
            <button type="button" onClick={() => setOffset((v) => v + 0.25)}>เร็วขึ้น</button>
          </>}
          <button type="button" onClick={() => setReading(!reading)}>{reading ? 'ซิงค์ตามเพลง' : 'อ่านเอง'}</button>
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
