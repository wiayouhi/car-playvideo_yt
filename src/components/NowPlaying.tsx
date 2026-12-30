'use client';

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronDown, ListMusic, ListPlus, MessageSquareQuote, Pause, Play, Plus, SkipForward, SlidersHorizontal, RefreshCw, BookOpen, Trash2, GripVertical, X, ChevronLeft, ChevronRight, Pin, PinOff } from 'lucide-react';
import SongRequests, { type RequestVoting, type SongRequestSummary } from './SongRequests';
import Timeline from './Timeline';
import LyricsPicker, { LyricsLoading } from './LyricsPicker';
import './lyrics-gap.css';
import './np-leave.css';
import MarqueeTitle from './MarqueeTitle';
import { getBestLyrics, getCanvas, getLyrics, getTranslation } from '@/lib/clientData';
import { createLyricDust } from '@/lib/lyricDust';
import { sideKey, type SideHints } from '@/lib/singerSides';
import { AmbientCanvas, CrossfadeMedia, canPlayNativeHls } from './NowPlayingCanvas';
import { getSocket } from '@/lib/socket';
import { useDragSort } from '@/lib/useDragSort';
import { classifyCanvasAspect, isHlsUrl, isVideoUrl, type CanvasApiResponse, type CanvasAspect } from '@/lib/canvas';
import {
  computeLyricFocusIndex,
  computeTitleWordFlags,
  estimateBackTiming,
  isEchoBack,
  repeatedWordFlags,
  extractTrackSongName,
  lyricIndexAt,
  parseLyrics,
  splitTextByTitle,
  withGaps,
  wordProgress,
  type LyricLine,
  type LyricPart,
} from '@/lib/lyrics';
import { emptyLyricClock, readLyricClock, sampleLyricClock } from '@/lib/lyricClock';
import { packetAge } from '@/lib/serverTime';
import { fitsSongVersion, getNonMusic, removedBefore, type Segment } from '@/lib/autoSync';

type Track = {
  id?: string;
  videoId?: string;
  title: string;
  thumbnail: string;
  addedBy?: string;
  ownerId?: string;
  channelTitle?: string;
  duration?: string;
  canvasUrl?: string;
  canvasType?: 'video' | 'image';
  canvasAspect?: CanvasAspect;
};

type Props = {
  track: Track;
  next: Track[];
  playing: boolean;
  onClose: () => void;
  onLeave?: (target?: 'feed' | 'search' | 'playlist') => void;
  onSaveOffset?: (videoId: string, offset: number) => void;
  onSaveSides?: (videoId: string, sides: Record<string, 'left' | 'right'>) => void;
  onArtist?: (name: string) => void;
  onToggle?: () => void;
  onSeek?: (time: number) => void;
  onSkip: () => void;
  roomName: string;
  roomLine?: React.ReactNode;
  onMenu: (m: 'feed' | 'search' | 'playlist') => void;
  requests: SongRequestSummary[];
  canApproveRequests: boolean;
  canSkip: boolean;
  onRequestTrack: (id: string) => void;
  onRequestJump: (id: string) => void;
  onRemoveTrack?: (id: string) => void;
  allowMemberRemove?: boolean;
  onToggleMemberRemove?: () => void;
  myId?: string;
  onReorder?: (id: string, toId: string) => void;
  onRequestDecision: (id: string, approved: boolean) => void;
  requestVoting: RequestVoting;
  hasVotedSkip: boolean;
  skipVoteCount: number;
  standbyLocked?: boolean;
  voteMode?: 'auto' | 'admin';
  votePercent?: number;
};

type Progress = { at?: number; time: number; videoId?: string; playing?: boolean };
type View = 'art' | 'lyrics' | 'queue';
type LyricsData = {
  duration?: number; synced: string; plain: string; lines?: LyricLine[]; total?: number; sideHints?: SideHints; source?: string };

function readStoredNumber(key: string): number {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
}

function Words({ parts, text, songTitle }: { parts: LyricPart[]; text: string; songTitle: string }) {
  const titleFlags = useMemo(
    () => (parts.length && songTitle ? computeTitleWordFlags(parts, songTitle) : []),
    [parts, songTitle]
  );
  const echoFlags = useMemo(() => repeatedWordFlags(parts), [parts]);
  const plainSegments = useMemo(
    () => (!parts.length && songTitle ? splitTextByTitle(text, songTitle) : []),
    [parts.length, text, songTitle]
  );

  if (!parts.length) {
    if (!songTitle || !plainSegments.length) return <>{text}</>;
    return (
      <>
        {plainSegments.map((seg, i) =>
          seg.isTitle ? <span key={i} className="np-title-glow">{seg.text}</span> : <Fragment key={i}>{seg.text}</Fragment>
        )}
      </>
    );
  }

  return (
    <>
      {parts.map((part, i) => {
        const [, before, word, after] = part.text.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
        const isTitle = Boolean(titleFlags[i]);
        // ลากเสียง = คำเดี่ยวสั้น ๆ ที่ค้างนาน ไฟล์ที่ซิงก์เป็นท่อน/ประโยคจะไม่ติดเอฟเฟกต์
        const bare = word.replace(/\p{M}/gu, '');
        const isLong = part.end - part.start >= 1.2 && bare.length <= 10 && !/\s/.test(bare);
        const isEcho = echoFlags[i] || Boolean(echoFlags[i + 1]); // ทุกคำในชุดที่ร้องซ้ำ
        const wordEl = word ? (
          <span
            className={isTitle ? 'np-word is-title' : 'np-word'}
            data-start={part.start}
            data-end={part.end}
            data-title={isTitle ? 'true' : undefined}
            data-long={isLong ? 'true' : undefined}
            data-echo={isEcho ? 'true' : undefined}
            data-text={word}
          >
            {word}
          </span>
        ) : null;
        return (
          <Fragment key={i}>
            {before}
            {wordEl && (isTitle || isLong || isEcho ? <span className="np-word-fx">{wordEl}</span> : wordEl)}
            {after}
          </Fragment>
        );
      })}
    </>
  );
}

function LyricRow({ line, previous, index, current, focus, active, synced, translation, songTitle, onPick }: {
  line: LyricLine;
  previous?: string;
  index: number;
  current: number;
  focus: number;
  active: boolean;
  synced: boolean;
  translation?: string;
  songTitle: string;
  onPick?: () => void;
}) {
  const gap = !line.main && !line.back;
  const backOnly = !line.main && Boolean(line.back);
  const waiting = synced && !active && index === focus && index > current && !gap;
  return (
    <div
      data-lyric-index={index}
      onClick={gap ? undefined : onPick}
      aria-current={synced && active ? 'true' : undefined}
      className={[
        'np-line',
        line.side,
        gap ? 'gap' : '',
        gap && line.end - line.at < 2.5 ? 'short' : '',
        backOnly ? 'back-only' : '',
        synced && active ? 'is-active' : '',
        waiting ? 'is-waiting' : '',
        synced && !active && index <= current ? 'is-past' : '',
      ].filter(Boolean).join(' ')}
    >
      {gap ? (
        <span className="np-dots" aria-hidden="true"><i /><i /><i /></span>
      ) : (
        <>
          {line.main && (
            <span className="np-main">
              <Words parts={line.mainParts} text={line.main} songTitle={songTitle} />
            </span>
          )}
          {translation && <span className="np-tr">{translation}</span>}
          {line.backGroups.map((group, i) => {
            const back = estimateBackTiming(line, group);
            return (
              <span className={isEchoBack(back.text, line.main, previous || '') ? 'np-back is-echo' : 'np-back'} data-start={back.start} data-end={back.end} key={i}>
                <span><span>(<Words parts={back.parts} text={back.text} songTitle="" />)</span></span>
              </span>
            );
          })}
        </>
      )}
    </div>
  );
}

export default function NowPlaying({
  track,
  next,
  playing,
  onClose,
  onLeave,
  onSaveOffset, onSaveSides, onArtist,
  onToggle,
  onSeek,
  onSkip,
  onMenu,
  roomName,
  roomLine,
  requests,
  canApproveRequests,
  canSkip,
  onRequestTrack,
  onRequestJump,
  onRemoveTrack,
  allowMemberRemove = false,
  onToggleMemberRemove,
  myId,
  onReorder,
  onRequestDecision,
  requestVoting,
  hasVotedSkip,
  skipVoteCount,
  standbyLocked = false,
  voteMode = 'auto',
  votePercent = 50,
}: Props) {
  const [view, setView] = useState<View>(() => {
    try { const saved = localStorage.getItem('np_view'); if (saved) return saved as View; } catch {}
    return typeof window !== 'undefined' && window.matchMedia('(min-width: 900px)').matches ? 'lyrics' : 'art';
  });
  useEffect(() => { try { localStorage.setItem('np_view', view); } catch {} }, [view]);
  const [tools, setTools] = useState(false);
  const [reading, setReading] = useState(false);
  const [closing, setClosing] = useState(false);
  // แถบปุ่มด้านขวา (จอคอม): ซ่อนเอง / ปิดเปิดได้
  const [dockOff, setDockOff] = useState(() => { try { return localStorage.getItem('np_dock_off') === '1'; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem('np_dock_off', dockOff ? '1' : '0'); } catch {} }, [dockOff]);
  const [idle, setIdle] = useState(false);
  const [dockAuto, setDockAuto] = useState(() => { try { return localStorage.getItem('np_dock_auto') !== '0'; } catch { return true; } });
  const dockShown = !dockOff && !(dockAuto && idle && !tools);
  useEffect(() => {
    if (!dockAuto) return;
    let timer = 0;
    const arm = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => { if (document.querySelector('.np-ctl:hover')) arm(); else setIdle(true); }, 4000);
    };
    const wake = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('.np-handle')) return;
      setIdle(false);
      arm();
    };
    const events = ['pointermove', 'pointerdown', 'keydown'];
    events.forEach((n) => window.addEventListener(n, wake));
    arm();
    return () => { clearTimeout(timer); events.forEach((n) => window.removeEventListener(n, wake)); };
  }, [dockAuto]);
  const { sorted: waiting, listRef: queueRef, grip } = useDragSort(next, onReorder);

  const trackKey = JSON.stringify([track.videoId, track.title, track.channelTitle, track.duration]);
  const versionKey = 'lyric-version2:' + (track.videoId || track.title);
  const offsetKey = 'lyric-offset2:' + (track.videoId || track.title);

  // Scoped per-track state so changing tracks never remounts or bounces the sheet.
  const [skipOverrides, setSkipOverrides] = useState<Record<string, number>>({});
  const [offsetOverrides, setOffsetOverrides] = useState<Record<string, number>>({});
  const skip = skipOverrides[versionKey] ?? readStoredNumber(versionKey);
  const [shared, setShared] = useState<{ key: string; value: number } | null>(null);
  const offset = offsetOverrides[offsetKey] ?? (shared?.key === offsetKey ? shared.value : readStoredNumber(offsetKey));
  // แยกนักร้องเอง: เก็บเฉพาะบรรทัดที่แก้ฝั่ง (อ้างอิงด้วยเวลาเริ่มบรรทัด)
  const sidesKey = 'lyric-sides:' + (track.videoId || track.title);
  const [sidesState, setSidesState] = useState<{ key: string; map: Record<string, 'left' | 'right'> } | null>(null);
  const [assigning, setAssigning] = useState(false);
  const sides = sidesState?.key === sidesKey ? sidesState.map : {};
  useEffect(() => {
    let alive = true;
    try {
      const stored = JSON.parse(localStorage.getItem(sidesKey) || 'null');
      if (stored) setSidesState({ key: sidesKey, map: stored });
    } catch {}
    const id = track.videoId;
    if (!id) return;
    const socket = getSocket();
    const apply = (map: Record<string, 'left' | 'right'>) => setSidesState({ key: sidesKey, map });
    socket.emit('lyric-sides-get', id, (map: Record<string, 'left' | 'right'> | null) => { if (alive && map) apply(map); });
    const onShared = (p: { videoId: string; sides: Record<string, 'left' | 'right'> }) => { if (p.videoId === id) apply(p.sides); };
    socket.on('lyric-sides', onShared);
    return () => { alive = false; socket.off('lyric-sides', onShared); };
  }, [track.videoId, sidesKey]);
  const saveSides = (map: Record<string, 'left' | 'right'>) => {
    setSidesState({ key: sidesKey, map });
    try { localStorage.setItem(sidesKey, JSON.stringify(map)); } catch {}
    if (track.videoId) onSaveSides?.(track.videoId, map);
  };
  const sideOf = (line: LyricLine): LyricLine['side'] => {
    const own = sides[Math.round(line.at * 1000)];
    // ลำดับ: ที่แอดมินแก้เอง > ที่หาเจออัตโนมัติ > ป้ายในเนื้อเพลง
    const picked = own || lyr?.sideHints?.[sideKey(line.main)];
    return picked ? (picked === 'right' ? 'right' : '') : line.side;
  };
  const [nonMusic, setNonMusic] = useState<{ id?: string; list: Segment[] }>({ list: [] });
  const segmentsRef = useRef<Segment[]>([]);
  useEffect(() => {
    const id = track.videoId;
    if (!id) return;
    let alive = true;
    getNonMusic(id).then((list) => { if (alive) setNonMusic({ id, list }); });
    const socket = getSocket();
    const apply = (value: number) => {
      setShared({ key: offsetKey, value });
      setOffsetOverrides((prev) => { const rest = { ...prev }; delete rest[offsetKey]; return rest; });
    };
    socket.emit('lyric-offset-get', id, (value: number | null) => { if (alive && value !== null) apply(value); });
    const onShared = (p: { videoId: string; offset: number }) => { if (p.videoId === id) apply(p.offset); };
    socket.on('lyric-offset', onShared);
    return () => { alive = false; socket.off('lyric-offset', onShared); };
  }, [track.videoId, offsetKey]);

  const [picking, setPicking] = useState(false);
  const [reload, setReload] = useState(0);
  const [lyrState, setLyrState] = useState<{ key: string; skip: number; data: LyricsData } | null>(null);
  const lyr = lyrState && lyrState.key === trackKey && lyrState.skip === skip ? lyrState.data : null;

  const [trState, setTrState] = useState<{ key: string; map: Record<string, string> }>({ key: '', map: {} });
  const tr = trState.key === trackKey ? trState.map : {};

  const [syncState, setSyncState] = useState<{ key: string; ready: boolean; current: number; focus: number; activeIndexes: number[] }>({
    key: trackKey,
    ready: false,
    current: -1,
    focus: -1,
    activeIndexes: [],
  });
  const hasSyncClock = syncState.key === trackKey && syncState.ready;
  const current = syncState.key === trackKey ? syncState.current : -1;
  const focus = syncState.key === trackKey ? syncState.focus : -1;
  const activeIndexes = syncState.key === trackKey ? syncState.activeIndexes : [];
  const activeKey = activeIndexes.join(',');

  const [canvasState, setCanvasState] = useState<{ key: string; data: CanvasApiResponse } | null>(null);
  const [aspectMap, setAspectMap] = useState<Record<string, CanvasAspect>>({});
  const [failedMedia, setFailedMedia] = useState<Record<string, boolean>>({});
  const [nativeHls, setNativeHls] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setNativeHls(canPlayNativeHls()));
    return () => cancelAnimationFrame(frame);
  }, []);

  // Smooth metadata crossfade on track change without vertical bounce.
  const [shownMeta, setShownMeta] = useState(() => ({
    key: trackKey,
    title: track.title,
    subtitle: track.channelTitle || track.addedBy || '',
  }));
  const [metaFading, setMetaFading] = useState(false);

  const body = useRef<HTMLDivElement>(null);
  const clock = useRef(emptyLyricClock());
  const currentRef = useRef(-1);
  const focusRef = useRef(-1);
  const activeKeyRef = useRef('');
  const playingRef = useRef(playing);
  const offsetRef = useRef(offset);
  const touch = useRef<[number, number, boolean] | null>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastScrollFocusRef = useRef(-2);
  const lastViewRef = useRef<View>(view);
  const lastTrackKeyRef = useRef(trackKey);
  const staggerRafRef = useRef(0);
  const staggerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anchorRef = useRef(-1); // บรรทัดที่ยึดตำแหน่งอยู่
  const scrollRafRef = useRef(0);
  const viewRun = useRef(0);

  useEffect(() => { playingRef.current = playing; }, [playing]);
  useEffect(() => { offsetRef.current = offset; }, [offset]);
  useEffect(() => () => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    cancelAnimationFrame(scrollRafRef.current);
    cancelAnimationFrame(staggerRafRef.current);
    if (staggerTimerRef.current) clearTimeout(staggerTimerRef.current);
  }, []);

  const setOffset = useCallback((updater: number | ((prev: number) => number)) => {
    const nextVal = typeof updater === 'function' ? updater(offsetRef.current) : updater;
    offsetRef.current = nextVal;
    try { localStorage.setItem(offsetKey, String(nextVal)); } catch {}
    setOffsetOverrides((prev) => ({ ...prev, [offsetKey]: nextVal }));
    if (track.videoId) onSaveOffset?.(track.videoId, nextVal);
  }, [offsetKey, track.videoId, onSaveOffset]);

  // สลับ ปก / เนื้อเพลง / คิว บนจอคอมแบบต่อเนื่อง (ปกเลื่อนไปหาตำแหน่งใหม่ เนื้อเพลงเลื่อนเข้าออก)
  const switchView = (to: View) => {
    if (to !== 'lyrics') setTools(false);
    const root = document.documentElement;
    const smooth = typeof document.startViewTransition === 'function'
      && window.matchMedia('(min-width: 900px) and (prefers-reduced-motion: no-preference)').matches;
    if (!smooth) { setView(to); return; }
    root.classList.add('np-vt');
    const run = ++viewRun.current;
    const done = () => { if (run === viewRun.current) root.classList.remove('np-vt'); };
    document.startViewTransition(() => flushSync(() => setView(to))).finished.then(done, done);
  };

  const leave = (then: () => void, target?: 'feed' | 'search' | 'playlist') => {
    if (leaveTimer.current) return;
    onLeave?.(target); // ให้หน้าปลายทางพร้อมอยู่ข้างใต้ก่อนเลื่อนออก
    setClosing(true);
    leaveTimer.current = setTimeout(then, 280);
  };

  // Smoothly crossfade title & artist text when track changes.
  useEffect(() => {
    const nextSubtitle = track.channelTitle || track.addedBy || '';
    if (shownMeta.key === trackKey) {
      if (shownMeta.title !== track.title || shownMeta.subtitle !== nextSubtitle) {
        const frame = requestAnimationFrame(() => setShownMeta({ key: trackKey, title: track.title, subtitle: nextSubtitle }));
        return () => cancelAnimationFrame(frame);
      }
      return;
    }
    const startFade = requestAnimationFrame(() => setMetaFading(true));
    const timer = setTimeout(() => {
      setShownMeta({ key: trackKey, title: track.title, subtitle: nextSubtitle });
      setMetaFading(false);
    }, 180);
    return () => {
      cancelAnimationFrame(startFade);
      clearTimeout(timer);
    };
  }, [trackKey, track.title, track.channelTitle, track.addedBy, shownMeta.key, shownMeta.title, shownMeta.subtitle]);

  // Reset clock & scroll references cleanly only when switching tracks.
  useEffect(() => {
    clock.current = emptyLyricClock();
    currentRef.current = -1;
    focusRef.current = -1;
    activeKeyRef.current = '';
    lastScrollFocusRef.current = -2;
    cancelAnimationFrame(scrollRafRef.current);
    cancelAnimationFrame(staggerRafRef.current);
    if (staggerTimerRef.current) clearTimeout(staggerTimerRef.current);
    anchorRef.current = -1;
    if (body.current) {
      if (body.current.querySelector('.np-lyrics')) body.current.scrollTop = 0;
    }
  }, [trackKey]);

  // Fetch lyrics for active track.
  useEffect(() => {
    let alive = true;
    if (view !== 'lyrics') return; // ไม่เปิดเนื้อเพลง ไม่ต้องโหลด
    try {
      const saved = localStorage.getItem('lyric-pick:' + trackKey);
      if (saved) { setLyrState({ key: trackKey, skip, data: JSON.parse(saved) }); return; }
    } catch {}
    const set = (data: LyricsData) => { if (alive) setLyrState({ key: trackKey, skip, data }); };
    getLyrics({ title: track.title, artist: track.channelTitle || '', duration: track.duration || '', skip: String(skip) })
      .catch((): LyricsData => ({ synced: '', plain: '' }))
      .then(async (base: LyricsData) => set(!alive ? base // รอเลือกแหล่งที่ดีที่สุดก่อน แล้วแสดงครั้งเดียว
        : await getBestLyrics({ videoId: track.videoId, title: track.title, artist: track.channelTitle || '', duration: track.duration || '' }, base)
          .catch(() => base)));
    return () => { alive = false; };
  }, [trackKey, track.title, track.channelTitle, track.duration, skip, view, reload]);

  // Fetch free looping video Canvas (Better Lyrics / Apple Music) + high-res 1:1 cover artwork.
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({
      title: track.title,
      artist: track.channelTitle || '',
      duration: track.duration || '',
    });
    getCanvas<CanvasApiResponse>(query)
      .then((data) => {
        if (!controller.signal.aborted) {
          setCanvasState({ key: trackKey, data });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCanvasState({ key: trackKey, data: { artworkUrl: '', aspect: 'landscape', source: 'none' } });
        }
      });
    return () => controller.abort();
  }, [trackKey, track.title, track.channelTitle, track.duration]);

  // Probe explicit canvasUrl aspect ratio ahead of time so portrait media jumps straight to background.
  useEffect(() => {
    const url = track.canvasUrl || '';
    if (!url || track.canvasAspect || aspectMap[url]) return;
    let cancelled = false;
    if (isVideoUrl(url)) {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.onloadedmetadata = () => {
        if (!cancelled && video.videoWidth && video.videoHeight) {
          const detected = classifyCanvasAspect(video.videoWidth, video.videoHeight);
          setAspectMap((prev) => (prev[url] === detected ? prev : { ...prev, [url]: detected }));
        }
      };
      video.src = url;
      return () => {
        cancelled = true;
        video.removeAttribute('src');
        video.load();
      };
    }
    const img = new Image();
    img.onload = () => {
      if (!cancelled && img.naturalWidth && img.naturalHeight) {
        const detected = classifyCanvasAspect(img.naturalWidth, img.naturalHeight);
        setAspectMap((prev) => (prev[url] === detected ? prev : { ...prev, [url]: detected }));
      }
    };
    img.src = url;
    return () => { cancelled = true; };
  }, [track.canvasUrl, track.canvasAspect, aspectMap]);

  const handleAspectDetected = useCallback((url: string, aspect: CanvasAspect) => {
    if (!url) return;
    setAspectMap((prev) => (prev[url] === aspect ? prev : { ...prev, [url]: aspect }));
  }, []);

  const handleMediaError = useCallback((url: string) => {
    if (!url) return;
    setFailedMedia((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  }, []);

  // Listen to playback clock updates from the car/TV display.
  useEffect(() => {
    const socket = getSocket();
    const onProgress = (packet: Progress) => {
      if (!packet || !Number.isFinite(packet.time) || packet.time < 0) return;
      if (packet.videoId && track.videoId && packet.videoId !== track.videoId) return;
      const now = performance.now();
      const c = clock.current;
      const isPlaying = typeof packet.playing === 'boolean' ? packet.playing : playingRef.current;
      clock.current = sampleLyricClock(c, packet.time + (isPlaying ? packetAge(packet.at) : 0), isPlaying, now);
      if (!c.sampled) {
        setSyncState({ key: trackKey, ready: true, current: currentRef.current, focus: focusRef.current, activeIndexes: [] });
      }
    };
    socket.on('progress', onProgress);
    return () => { socket.off('progress', onProgress); };
  }, [trackKey, track.videoId]);

  const songName = useMemo(
    () => extractTrackSongName(track.title, track.channelTitle || '').song,
    [track.title, track.channelTitle]
  );

  const lines = useMemo(() => withGaps(lyr?.lines?.length ? lyr.lines : parseLyrics(lyr?.synced || '')), [lyr]);
  const autoSync = nonMusic.id === track.videoId && fitsSongVersion(nonMusic.list, track.duration || '', lyr?.duration);
  useEffect(() => { segmentsRef.current = autoSync ? nonMusic.list : []; }, [autoSync, nonMusic]);

  useEffect(() => {
    const texts = [...new Set([...lines.map((l) => l.main), ...(lyr?.plain || '').split('\n')].map((t) => t.trim()).filter(Boolean))];
    if (!texts.length) return;
    let alive = true;
    getTranslation(texts)
      .then((data) => { if (alive) setTrState({ key: trackKey, map: data.tr || {} }); })
      .catch(() => {});
    return () => { alive = false; };
  }, [trackKey, lines, lyr]);

  const maxEnds = useMemo(() => {
    const ends: number[] = [];
    for (const line of lines) ends.push(Math.max(ends.at(-1) ?? 0, line.end));
    return ends;
  }, [lines]);

  // High-precision animation loop for word fill, aura (title + held notes), backing cues, staggered dots, and look-ahead focus.
  useEffect(() => {
    if (reading || view !== 'lyrics' || !hasSyncClock || !lines.length) return;
    let frame = 0;
    let words: HTMLElement[] = [];
    let backs: { el: HTMLElement; words: HTMLElement[]; start: number; end: number }[] = [];
    let index = -2;
    let focusIndex = -2;
    let activeKey = '';
    let gaps: { el: HTMLElement; dots: HTMLElement[]; start: number; end: number }[] = [];
    let shown = -Infinity;
    const dust = createLyricDust();
    let holding: HTMLElement[] = [];

    const tick = () => {
      const now = readLyricClock(clock.current, performance.now());
      const raw = now - removedBefore(segmentsRef.current, now) + offsetRef.current;
      // Ignore tiny backward jitter (< 0.4s) so lines don't bounce backward.
      const time = raw < shown && shown - raw < 0.4 ? shown : raw;
      shown = time;
      const nextIndex = lyricIndexAt(lines, time);
      const nextFocus = computeLyricFocusIndex(lines, nextIndex, time);
      const singing: number[] = [];
      for (let i = nextIndex; i >= 0 && maxEnds[i] > time; i--) {
        if (lines[i].end > time) singing.push(i);
      }
      singing.reverse();
      const key = singing.join(',');
      if (nextIndex !== index || nextFocus !== focusIndex || key !== activeKey) {
        index = nextIndex;
        focusIndex = nextFocus;
        activeKey = key;
        const rows = singing.map((i) => ({
          line: lines[i],
          element: body.current?.querySelector<HTMLElement>('[data-lyric-index="' + i + '"]'),
        }));
        words = rows.flatMap(({ element }) => (element ? Array.from(element.querySelectorAll<HTMLElement>('.np-main .np-word')) : []));
        backs = Array.from(body.current?.querySelectorAll<HTMLElement>('.np-back') ?? [], (el) => ({
          el, words: Array.from(el.querySelectorAll<HTMLElement>('.np-word')), start: Number(el.dataset.start), end: Number(el.dataset.end),
        }));
        gaps = rows.flatMap(({ line, element }) =>
          element && !line.main && !line.back
            ? [{ el: element, dots: Array.from(element.querySelectorAll<HTMLElement>('.np-dots i')), start: line.at, end: line.end }]
            : []
        );
        if (currentRef.current !== index || focusRef.current !== focusIndex || activeKeyRef.current !== key) {
          currentRef.current = index;
          focusRef.current = focusIndex;
          activeKeyRef.current = key;
          setSyncState({ key: trackKey, ready: true, current: index, focus: focusIndex, activeIndexes: singing });
        }
      }
      const play = (word: HTMLElement) => {
        const start = Number(word.dataset.start);
        const end = Number(word.dataset.end);
        const fill = wordProgress(time, start, end);
        const value = fill.toFixed(1);
        if (word.style.getPropertyValue('--fill') !== value) word.style.setProperty('--fill', value);
        word.classList.toggle('is-sung', fill > 0);
        // ลากเสียง: ไม่มีออร่า ใช้เงาสะท้อนกับควันเล็ก ๆ ตรงปลายที่กำลังร้อง
        const held = (word.dataset.long === 'true' || word.dataset.title === 'true' || word.dataset.echo === 'true') && fill > 3 && fill < 100;
        word.classList.toggle('is-held', held);
        if (held) holding.push(word);
        const fxHost = word.parentElement?.classList.contains('np-word-fx') ? word.parentElement : null;
        fxHost?.classList.toggle('is-held', held);
        if (held) fxHost?.style.setProperty('--fill', fill.toFixed(1));
      };
      holding = [];
      words.forEach(play);
      // ตัวเล็ก: ขึ้นเมื่อถึงช่วงของตัวเอง เล่นตามทีละคำ แล้วหายเมื่อร้องจบ
      for (const back of backs) {
        const on = time >= back.start - 0.15 && time < back.end + 0.45;
        const was = back.el.classList.contains('is-in');
        back.el.classList.toggle('is-in', on);
        if (on || was) back.words.forEach(play);
      }
      for (const { el, dots, start, end } of gaps) {
        const duration = Math.max(0.1, end - start);
        const progress = Math.max(0, Math.min(1, (time - start) / duration));
        const left = end - time;
        const lit = progress <= 0 ? 0 : Math.min(3, Math.floor(progress * 3) + 1);
        if (el.dataset.lit !== String(lit)) el.dataset.lit = String(lit);
        const scaled = progress * 3;
        for (let i = 0; i < 3; i++) {
          const dp = Math.max(0, Math.min(1, scaled - i));
          if (dots[i] && dots[i].style.getPropertyValue('--dp') !== dp.toFixed(3)) dots[i].style.setProperty('--dp', dp.toFixed(3));
        }
        // Start staggered exit early enough so dots 1 -> 2 -> 3 depart sequentially before vocals resume.
        el.classList.toggle('is-out', left <= 0.62);
      }
      dust.step(holding, body.current?.getBoundingClientRect());
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); dust.destroy(); };
  }, [trackKey, view, hasSyncClock, lines, maxEnds, reading]);

  // Buttery staggered cascade scroll with look-ahead pre-scrolling on short pauses.
  useLayoutEffect(() => {
    const container = body.current;
    // ออกจากหน้าเนื้อเพลงแล้วกลับมาต้องเลื่อนไปบรรทัดปัจจุบันใหม่
    if (view !== 'lyrics') { lastViewRef.current = view; return; }
    if (reading || !hasSyncClock || !container) return;

    const clearStagger = () => {
      cancelAnimationFrame(staggerRafRef.current);
      cancelAnimationFrame(scrollRafRef.current);
      if (staggerTimerRef.current) {
        clearTimeout(staggerTimerRef.current);
        staggerTimerRef.current = null;
      }
      for (const el of container.querySelectorAll<HTMLElement>('.np-line')) {
        el.style.transition = '';
        el.style.transform = '';
        el.style.willChange = '';
      }
    };

    // ร้องซ้อนกันหลายบรรทัด: ยึดบรรทัดแรกที่ยังร้องอยู่ ไม่เลื่อนตามบรรทัดล่าสุด
    const singing = activeKey ? activeKey.split(',').map(Number) : [];
    const overlap = singing.length > 1;
    const targetIndex = overlap ? singing[0] : focus >= 0 ? focus : current;
    const lastIndex = overlap ? singing[singing.length - 1] : targetIndex;
    const scrollKey = targetIndex < 0 ? targetIndex : targetIndex * 10000 + lastIndex;
    const isFreshContext =
      lastViewRef.current !== view ||
      lastTrackKeyRef.current !== trackKey ||
      lastScrollFocusRef.current === -2;
    const targetChanged = lastScrollFocusRef.current !== scrollKey;
    if (tools) return; // ระหว่างปรับซิงค์ให้เลื่อนเองได้ ไม่ดึงตามเพลง
    const prevKey = lastScrollFocusRef.current;
    // สองบรรทัดร้องซ้อน: ถ้าบรรทัดล่างจบก่อนบรรทัดบน ไม่ต้องเลื่อนย้อนกลับ
    if (!isFreshContext && prevKey >= 0 && Math.floor(prevKey / 10000) === targetIndex && lastIndex <= prevKey % 10000) return;
    anchorRef.current = targetIndex;
    lastViewRef.current = view;
    lastTrackKeyRef.current = trackKey;
    lastScrollFocusRef.current = scrollKey;

    const row = container.querySelector<HTMLElement>('[data-lyric-index="' + targetIndex + '"]');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const shift = (el: HTMLElement) => {
      const t = getComputedStyle(el).transform;
      return t === 'none' ? 0 : new DOMMatrixReadOnly(t).m42;
    };
    const computeGoal = () => {
      if (!row) return 0;
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      const offset = container.scrollTop - container.getBoundingClientRect().top;
      const firstTop = offset + row.getBoundingClientRect().top - shift(row);
      let rawGoal = firstTop - container.clientHeight * 0.28;
      const lastRow = overlap ? container.querySelector<HTMLElement>('[data-lyric-index="' + lastIndex + '"]') : null;
      if (lastRow) {
        // ขยับขึ้นเท่าที่จำเป็นให้เห็นบรรทัดล่าง โดยบรรทัดบนต้องไม่หลุดจอ
        const needed = offset + lastRow.getBoundingClientRect().bottom - shift(lastRow) - container.clientHeight * 0.92;
        rawGoal = Math.max(rawGoal, Math.min(needed, firstTop - 12));
      }
      return Math.max(0, Math.min(maxScroll, rawGoal));
    };

    if (isFreshContext || reduce) {
      clearStagger();
      container.scrollTop = computeGoal();
      return;
    }
    if (!targetChanged) return;

    const cRect = container.getBoundingClientRect();
    const allRows = Array.from(container.querySelectorAll<HTMLElement>('.np-line'));
    const beforeTop = new Map<HTMLElement, number>();
    for (const el of allRows) {
      const r = el.getBoundingClientRect();
      if (r.bottom >= cRect.top - 200 && r.top <= cRect.bottom + 280) {
        beforeTop.set(el, r.top);
      }
    }
    const prevScroll = container.scrollTop;

    const finalGoal = computeGoal();
    const deltaScroll = finalGoal - prevScroll;
    if (Math.abs(deltaScroll) < 1.5) return;
    const moving = staggerTimerRef.current !== null;
    clearStagger();

    if (Math.abs(deltaScroll) > container.clientHeight * 0.95) {
      // Large seek: smoothly glide container scroll instead of flinging rows from far away.
      let pos = prevScroll;
      let last = performance.now();
      const until = last + 880;
      const glide = (now: number) => {
        pos = pos + (finalGoal - pos) * (1 - Math.exp(-Math.max(0, now - last) / 135));
        last = now;
        container.scrollTop = pos;
        if (now < until && Math.abs(finalGoal - pos) > 0.6) {
          scrollRafRef.current = requestAnimationFrame(glide);
        } else {
          container.scrollTop = finalGoal;
        }
      };
      scrollRafRef.current = requestAnimationFrame(glide);
      const stopGlide = () => cancelAnimationFrame(scrollRafRef.current);
      container.addEventListener('touchstart', stopGlide, { passive: true });
      container.addEventListener('wheel', stopGlide, { passive: true });
      return () => {
        stopGlide();
        container.removeEventListener('touchstart', stopGlide);
        container.removeEventListener('wheel', stopGlide);
      };
    }

    container.scrollTop = finalGoal;

    const movingRows: HTMLElement[] = [];
    for (const el of allRows) {
      const afterRect = el.getBoundingClientRect();
      const wasVisible = beforeTop.has(el);
      const isVisible = afterRect.bottom >= cRect.top - 200 && afterRect.top <= cRect.bottom + 280;
      if (!wasVisible && !isVisible) continue;
      const oldTop = beforeTop.get(el) ?? afterRect.top + deltaScroll;
      const dy = oldTop - afterRect.top;
      if (Math.abs(dy) < 0.5) continue;
      el.style.willChange = 'transform';
      el.style.transition = 'none';
      el.style.transform = `translate3d(0, ${dy.toFixed(2)}px, 0)`;
      movingRows.push(el);
    }

    if (deltaScroll < 0) movingRows.reverse();

    // Commit initial offset before the browser paints so there is zero 1-frame jump.
    void container.offsetHeight;

    staggerRafRef.current = requestAnimationFrame(() => {
      movingRows.forEach((el, rank) => {
        const delay = Math.min(rank * (moving ? 18 : 36), 260); // กำลังเลื่อนอยู่: ลดการรอ จะได้ไม่สะดุด
        // แถวจุดต้องคง transition ตอนหุบไว้ด้วย ไม่อย่างนั้นจะหายวับ
        el.style.transition = `transform 680ms cubic-bezier(0.2, 0.9, 0.25, 1) ${delay}ms`
          + (el.classList.contains('gap') ? ', grid-template-rows .52s cubic-bezier(.22, 1, .36, 1), padding .52s cubic-bezier(.22, 1, .36, 1)' : '');
        el.style.transform = 'translate3d(0, 0, 0)';
      });
    });

    staggerTimerRef.current = setTimeout(clearStagger, 1020);

    const stopUser = () => clearStagger();
    container.addEventListener('touchstart', stopUser, { passive: true });
    container.addEventListener('wheel', stopUser, { passive: true });
    return () => {
      container.removeEventListener('touchstart', stopUser);
      container.removeEventListener('wheel', stopUser);
    };
  }, [focus, current, activeKey, view, hasSyncClock, lines, reading, trackKey, tools]);

  // ตอนแถวเหนือบรรทัดปัจจุบันหุบหรือขยาย (จุด, เสียงประสาน, คำแปล) ให้เลื่อนชดเชยทีละเฟรม บรรทัดที่กำลังอ่านจะอยู่นิ่ง
  useEffect(() => {
    const box = body.current;
    if (view !== 'lyrics' || reading || !box) return;
    box.style.overflowAnchor = 'none'; // กันเบราว์เซอร์ชดเชยซ้ำอีกรอบ
    const heights = new WeakMap<Element, number>();
    let carry = 0; // เศษพิกเซลที่เบราว์เซอร์ปัดทิ้ง
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const row = entry.target as HTMLElement;
        const height = entry.borderBoxSize?.[0]?.blockSize ?? row.offsetHeight;
        const change = height - (heights.get(row) ?? height);
        heights.set(row, height);
        if (!change || Number(row.dataset.lyricIndex) >= anchorRef.current) continue;
        carry += change;
        const before = box.scrollTop;
        box.scrollTop = before + carry;
        carry = box.scrollTop > 0 ? carry - (box.scrollTop - before) : 0;
      }
    });
    box.querySelectorAll('.np-line').forEach((row) => observer.observe(row, { box: 'border-box' }));
    return () => { observer.disconnect(); box.style.overflowAnchor = ''; };
  }, [view, reading, lines, trackKey, skip, hasSyncClock]);

  const plainText = lyr?.plain || lines.map((l) => [l.main, l.back && `(${l.back})`].filter(Boolean).join(' ')).join('\n');

  const resolvedCanvas = canvasState?.key === trackKey ? canvasState.data : null;
  const artwork = resolvedCanvas?.artworkUrl;
  const coverArtUrl = artwork && !failedMedia[artwork] ? artwork : track.thumbnail;

  const isPlayable = (url?: string) => Boolean(url && !failedMedia[url] && (!isHlsUrl(url) || nativeHls));
  const explicitCanvasUrl = isPlayable(track.canvasUrl) ? (track.canvasUrl || '') : '';
  const explicitKind: 'video' | 'image' = track.canvasType ?? (isVideoUrl(explicitCanvasUrl) ? 'video' : 'image');
  const explicitAspect: CanvasAspect | null = explicitCanvasUrl
    ? (track.canvasAspect || aspectMap[explicitCanvasUrl] || null)
    : null;

  const apiPortraitUrl = isPlayable(resolvedCanvas?.portraitVideoUrl)
    ? (resolvedCanvas?.portraitVideoUrl || '')
    : (resolvedCanvas?.hlsAspect === 'portrait' && isPlayable(resolvedCanvas?.hlsUrl) ? (resolvedCanvas?.hlsUrl || '') : '');
  const apiSquareUrl = isPlayable(resolvedCanvas?.squareVideoUrl)
    ? (resolvedCanvas?.squareVideoUrl || '')
    : (resolvedCanvas?.hlsAspect === 'square' && isPlayable(resolvedCanvas?.hlsUrl) ? (resolvedCanvas?.hlsUrl || '') : '');

  const portraitCanvasSrc = explicitCanvasUrl
    ? (explicitAspect === 'portrait' ? explicitCanvasUrl : '')
    : apiPortraitUrl;
  const portraitCanvasKind: 'video' | 'image' = explicitCanvasUrl && explicitAspect === 'portrait' ? explicitKind : 'video';
  const isPortraitCanvas = Boolean(portraitCanvasSrc);

  const squareOrCoverCanvasSrc = explicitCanvasUrl
    ? (explicitAspect === 'square' || explicitAspect === 'landscape' ? explicitCanvasUrl : '')
    : apiSquareUrl;
  const squareOrCoverCanvasKind: 'video' | 'image' = explicitCanvasUrl && (explicitAspect === 'square' || explicitAspect === 'landscape')
    ? explicitKind
    : 'video';

  const coverMediaSrc = squareOrCoverCanvasSrc || coverArtUrl;
  const coverMediaKind: 'video' | 'image' = squareOrCoverCanvasSrc ? squareOrCoverCanvasKind : 'image';

  return (
    <div
      className={['np', closing ? 'bye' : '', dockShown ? '' : 'dock-off', isPortraitCanvas ? 'has-portrait-canvas' : '', `view-${view}`].filter(Boolean).join(' ')}
      onTouchStart={(e) => {
        const el = e.target as HTMLElement;
        const top = !el.closest('.np-body') || el.closest('.np-body')!.scrollTop <= 0;
        touch.current = el.closest('input, .drag-grip, .np-time') ? null : [e.touches[0].clientX, e.touches[0].clientY, top];
      }}
      onTouchEnd={(e) => {
        if (!touch.current) return;
        const [x, y, top] = touch.current;
        const dx = e.changedTouches[0].clientX - x;
        const dy = e.changedTouches[0].clientY - y;
        if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) leave(() => onMenu(dx > 0 ? 'feed' : 'playlist'), dx > 0 ? 'feed' : 'playlist');
        else if (top && dy > 110 && dy > Math.abs(dx) * 1.5) leave(onClose);
        touch.current = null;
      }}
    >
      {/* Blending Ambient Canvas + Soft Backdrop + Full-Bleed Portrait Canvas */}
      <div className="np-bg-stack" aria-hidden="true">
        <CrossfadeMedia
          src={coverArtUrl}
          kind="image"
          className="np-bg-blur"
          mediaClassName="np-bg-blur-img"
          fadeMs={1150}
          onAspectDetected={handleAspectDetected}
          onMediaError={handleMediaError}
        />
        <AmbientCanvas src={coverArtUrl} trackKey={trackKey} />
        <CrossfadeMedia
          src={isPortraitCanvas ? portraitCanvasSrc : ''}
          kind={portraitCanvasKind}
          className="np-canvas-bg"
          mediaClassName="np-canvas-full"
          fadeMs={1150}
          onAspectDetected={handleAspectDetected}
          onMediaError={handleMediaError}
        />
        <div className="np-canvas-scrim" />
      </div>

      <small className="np-room">{roomLine || `กำลังเล่นในห้อง ${roomName}`}</small>
      <div className="np-top">
        <button type="button" onClick={() => leave(onClose)} aria-label="ปิด"><ChevronDown size={28} /></button>
        <div className="np-tabs">
        <button type="button" onClick={() => leave(() => onMenu('feed'), 'feed')}>หน้าแรก</button>
        <button type="button" onClick={() => leave(() => onMenu('search'), 'search')}>ค้นหา</button>
        <button type="button" onClick={() => leave(() => onMenu('playlist'), 'playlist')}>คลังเพลง</button>
        </div>
      </div>

      {view !== 'art' && (
        <div className="np-side-frame" style={{ backgroundImage: `url("${track.thumbnail}")`, backgroundSize: 'cover', backgroundPosition: 'center' }}>
          <CrossfadeMedia
            src={portraitCanvasSrc || coverMediaSrc}
            kind={portraitCanvasSrc ? portraitCanvasKind : coverMediaKind}
            className="np-cover-crossfade"
            mediaClassName="np-side"
            fadeMs={950}
            onAspectDetected={handleAspectDetected}
            onMediaError={handleMediaError}
          />
        </div>
      )}

      <div className="np-body" ref={body} key={view}>
        {view === 'art' ? (
          <div className={['np-cover-frame', playing ? 'is-playing' : '', isPortraitCanvas ? 'is-hidden' : ''].filter(Boolean).join(' ')}>
            <CrossfadeMedia
              src={coverMediaSrc}
              kind={coverMediaKind}
              className="np-cover-crossfade"
              mediaClassName="np-cover"
              fadeMs={950}
              onAspectDetected={handleAspectDetected}
              onMediaError={handleMediaError}
            />
          </div>
        ) : view === 'queue' ? (
          <>
            <div className="np-queue-actions">
              {!standbyLocked && (
                <button type="button" onClick={onSkip} aria-pressed={!canApproveRequests && hasVotedSkip}>
                  <SkipForward size={17} /> {canSkip ? 'ข้ามเพลงปัจจุบัน' : hasVotedSkip ? (!requestVoting.skipApproval ? 'ยกเลิกโหวตข้าม' : 'ยกเลิกคำขอข้าม') : 'ขอข้ามเพลงปัจจุบัน'}
                  {requestVoting.enabled && skipVoteCount > 0 && <small>{skipVoteCount}/{requestVoting.threshold} ({votePercent}%)</small>}
                  {!canApproveRequests && requestVoting.enabled && voteMode === 'admin' && <small>รอแอดมิน</small>}
                </button>
              )}
              <button type="button" onClick={() => leave(() => onMenu('search'), 'search')}><Plus size={17} /> ค้นหาเพื่อขอเพลง</button>
              {onToggleMemberRemove && (
                <button type="button" onClick={onToggleMemberRemove} aria-pressed={allowMemberRemove}><Trash2 size={17} /> สมาชิกลบเพลงตัวเอง: {allowMemberRemove ? 'เปิด' : 'ปิด'}</button>
              )}
            </div>
            <SongRequests requests={requests} canApprove={canApproveRequests} onDecision={onRequestDecision} voting={requestVoting} />
            {waiting.length ? (
              <div ref={queueRef} className="drag-list">
                {waiting.map((t, i) => {
                  const mine = Boolean(myId) && t.ownerId === myId;
                  return (
                    <div key={t.id || i} className="q-card">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={t.thumbnail} alt="" />
                      <span><b>{t.title}</b><small>{i === 0 ? 'เพลงถัดไป · ' : ''}{mine ? 'เพลงของคุณ' : `ขอโดย ${t.addedBy}`}</small></span>
                      {onReorder && t.id && waiting.length > 1 && <button type="button" className="drag-grip" aria-label={`ย้าย ${t.title} (ลาก หรือกดลูกศรขึ้นลง)`} {...grip(t.id)}><GripVertical size={20} /></button>}
                      {t.id && !standbyLocked && (canApproveRequests || mine) && <div className="np-track-actions">
                        {i > 0 && <button type="button" className="queue-request-button" onClick={() => onRequestTrack(t.id!)}><ListPlus size={16} /> {canApproveRequests ? 'แซงคิว' : 'ขอแซงคิว'}</button>}
                        <button type="button" className="queue-request-button" onClick={() => onRequestJump(t.id!)}><Play size={16} /> {canSkip ? 'ข้ามไป' : 'ขอข้ามไป'}</button>
                        {onRemoveTrack && <button type="button" className="queue-request-button danger" onClick={() => { if (window.confirm(`ลบ “${t.title}” ออกจากคิว?`)) onRemoveTrack(t.id!); }}><Trash2 size={16} /> ลบ</button>}
                      </div>}
                    </div>
                  );
                })}
              </div>
            ) : <p>ยังไม่มีเพลงถัดไป</p>}
          </>
        ) : !lyr ? (
          <LyricsLoading />
        ) : lines.length && !reading ? (
          <div className={'np-lyrics ' + (lines.some((l) => sideOf(l) === 'right') || (tools && assigning) ? 'is-duet ' : '') + (!hasSyncClock ? 'is-unsynced' : tools ? 'picking' : '')} key={trackKey + ':' + skip}>
            {!hasSyncClock && <small className="np-hint">เปิดจอภาพเพื่อให้เนื้อเพลงซิงค์ตามเวลาจริง</small>}
            {lines.map((line, i) => (
              <LyricRow previous={lines[i - 1]?.main}
                key={i}
                line={{ ...line, side: sideOf(line) }}
                index={i}
                current={current}
                focus={focus}
                active={activeIndexes.includes(i)}
                synced={hasSyncClock}
                translation={line.tr || tr[line.main]}
                songTitle={songName}
                onPick={tools && assigning ? () => saveSides({ ...sides, [Math.round(line.at * 1000)]: sideOf(line) === 'right' ? 'left' : 'right' }) : tools && hasSyncClock ? () => { const t = readLyricClock(clock.current, performance.now()); setOffset(line.at - (t - removedBefore(segmentsRef.current, t))); } : undefined}
              />
            ))}
          </div>
        ) : (
          <div className="np-plain-lyrics">
            {plainText
              ? plainText.split('\n').map((row, i) => { const [t, ...own] = row.split('^'); const sub = own.join(' ').trim() || tr[row.trim()] || tr[t.trim()]; return <div key={i}>{t || '\u00a0'}{sub && <span className="np-tr">{sub}</span>}</div>; })
              : 'ไม่พบเนื้อเพลงนี้'}
          </div>
        )}
      </div>

      {picking && <LyricsPicker key={trackKey} track={{ videoId: track.videoId, title: track.title, artist: track.channelTitle || '', duration: track.duration || '' }}
                onClose={() => setPicking(false)}
                onPick={(data) => {
                  try { localStorage.setItem('lyric-pick:' + trackKey, JSON.stringify(data)); } catch {}
                  setOffset(0);
                  setLyrState({ key: trackKey, skip, data });
                }}
                onAuto={() => {
                  try { localStorage.removeItem('lyric-pick:' + trackKey); localStorage.removeItem(versionKey); } catch {}
                  setSkipOverrides((prev) => ({ ...prev, [versionKey]: 0 }));
                  setOffset(0);
                  setLyrState(null);
                  setReload((n) => n + 1);
                }} />}
      {view === 'lyrics' && lyr && (
        <div className="np-sync">
          <div className={'np-tools ' + (tools ? 'open' : '')}>
            <div>
              {!reading && lines.length > 0 && <p>{assigning ? 'แตะบรรทัดเพื่อสลับฝั่งนักร้อง ซ้าย/ขวา' : <>แตะบรรทัดที่กำลังร้อง เพื่อซิงค์ให้ตรง{autoSync ? ' · ข้ามอินโทรให้อัตโนมัติแล้ว' : ''}</>}</p>}
              {!reading && lines.length > 0 && <button type="button" aria-pressed={assigning} onClick={() => setAssigning(!assigning)}>{assigning ? 'เสร็จแล้ว' : 'แยกนักร้อง'}</button>}
              <button type="button" onClick={() => setOffset((v) => v - 0.25)}>ช้าลง</button>
              <button type="button" onClick={() => setOffset(0)} aria-label="รีเซ็ตซิงค์"><span key={offset} className="np-offset">{offset > 0 ? '+' : ''}{offset.toFixed(2)} วิ</span></button>
              <button type="button" onClick={() => setOffset((v) => v + 0.25)}>เร็วขึ้น</button>
              <button type="button" className="lp-open" onClick={() => setPicking(true)}><RefreshCw size={15} /> เปลี่ยนเนื้อเพลง</button>
              {(lines.length > 0 || lyr.plain) && <p>เนื้อจาก {lyr.source && lyr.source !== 'LRCLIB' ? lyr.source : lyr.total === 0 ? 'lyrics.ovh' : 'LRCLIB'}{lines.length ? (lines.some((l) => l.mainParts.length) ? ', คำต่อคำ' : ', ทีละบรรทัด') : ', ข้อความ'}</p>}
              
              <button type="button" onClick={() => setReading(!reading)}><BookOpen size={15} /> {reading ? 'ซิงค์ตามเพลง' : 'อ่านเอง'}</button>
            </div>
          </div>
          <button type="button" className="np-fab" onClick={() => setTools(!tools)} aria-expanded={tools}>
            {tools ? <><X size={16} /> ซ่อน</> : <><SlidersHorizontal size={16} /> ปรับเนื้อเพลง</>}
          </button>
        </div>
      )}

      <MarqueeTitle className={'np-meta-text ' + (metaFading ? 'is-fading' : '')} text={shownMeta.title} />
      <small className={'np-meta-text ' + (metaFading ? 'is-fading' : '')}>{onArtist && track.channelTitle && shownMeta.subtitle === track.channelTitle
        ? track.channelTitle.replace(/ - Topic$/, '').split(/\s*(?:,|&| และ | feat\.? | ft\.? )\s*/).filter(Boolean).map((name) => <button type="button" key={name} className="np-artist" onClick={() => onArtist(name)}>{name}</button>)
        : shownMeta.subtitle}</small>
      {!standbyLocked && track.duration !== 'LIVE' && (
        <Timeline key={track.videoId || track.title} videoId={track.videoId} fallback={track.duration} onSeek={onSeek} />
      )}
      <button type="button" className="np-handle" aria-expanded={dockShown} aria-label={dockShown ? 'ซ่อนแถบปุ่ม' : 'แสดงแถบปุ่ม'} onClick={() => { setDockOff(dockShown); setIdle(false); if (dockShown) setTools(false); }}>
        {dockShown ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
      </button>
      <div className="np-ctl">
        <button type="button" onClick={() => switchView(view === 'lyrics' ? 'art' : 'lyrics')} aria-label="เนื้อเพลง" aria-pressed={view === 'lyrics'}><MessageSquareQuote /><span className="np-lbl">เนื้อเพลง</span></button>
        {onToggle && <button type="button" onClick={onToggle} aria-label={playing ? 'พัก' : 'เล่น'}>{playing ? <Pause size={38} /> : <Play size={38} />}<span className="np-lbl">{playing ? 'พัก' : 'เล่น'}</span></button>}
        <button
          type="button"
          disabled={standbyLocked}
          onClick={onSkip}
          aria-label={standbyLocked ? 'พักหน้าจอ เพิ่มเพลงได้อย่างเดียว' : canSkip ? 'ข้ามเพลง' : 'ขอข้ามเพลง'}
          aria-pressed={!canSkip && hasVotedSkip}
          style={standbyLocked ? { opacity: 0.3, cursor: 'not-allowed' } : undefined}
        >
          <SkipForward size={30} />
          <span className="np-lbl">{canSkip ? 'ข้ามเพลง' : 'ขอข้าม'}</span>
        </button>
        <button type="button" className="request-badge" onClick={() => switchView(view === 'queue' ? 'art' : 'queue')} aria-label={canApproveRequests && requests.length ? `คิว มีคำขอรออนุมัติ ${requests.length} รายการ` : 'คิว'} aria-pressed={view === 'queue'}>
          <ListMusic /><span className="np-lbl">คิว</span>{canApproveRequests && requests.length > 0 && <small>{requests.length}</small>}
        </button>
        {/* จอคอม: ปุ่มปรับเนื้อเพลงอยู่ขวาสุดของแถบ ตอนเข้าออกปุ่มอื่นเลื่อนจัดตำแหน่งตาม */}
        <button
          type="button"
          className={'np-tune' + (view === 'lyrics' && lyr ? '' : ' off')}
          onClick={() => setTools(!tools)}
          aria-expanded={tools}
          title="ปรับเนื้อเพลง"
          aria-label="ปรับเนื้อเพลง"
          aria-hidden={view !== 'lyrics' || !lyr}
          tabIndex={view === 'lyrics' && lyr ? 0 : -1}
        >
          {tools ? <X /> : <SlidersHorizontal />}<span className="np-lbl">{tools ? 'ซ่อน' : 'ปรับเนื้อเพลง'}</span>
        </button>
        <button type="button" className="np-pin" title="ซ่อนอัตโนมัติ" aria-label="ซ่อนอัตโนมัติ" aria-pressed={dockAuto} onClick={() => {
          try { localStorage.setItem('np_dock_auto', dockAuto ? '0' : '1'); } catch {}
          setIdle(false);
          setDockAuto(!dockAuto);
        }}>{dockAuto ? <PinOff /> : <Pin />}<span className="np-lbl">{dockAuto ? 'ซ่อนอัตโนมัติ' : 'ค้างไว้'}</span></button>
      </div>
    </div>
  );
}
