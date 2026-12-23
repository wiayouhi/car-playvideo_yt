'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ListMusic, MessageSquareQuote, Pause, Play, SkipForward } from 'lucide-react';
import { getSocket } from '@/lib/socket';

type Track = { title: string; thumbnail: string; addedBy?: string; channelTitle?: string };
type Props = {
  track: Track;
  next: Track[];
  playing: boolean;
  onClose: () => void;
  onToggle?: () => void;
  onSkip: () => void;
  roomName: string;
  onMenu: (m: 'feed' | 'search' | 'playlist') => void;
};

type WordSeg = { text: string; start: number; end: number; hold: boolean };
type LyricLine = {
  at: number;
  end: number;
  text: string;
  main: string;
  back: string;
  side: '' | 'right';
  words: WordSeg[]; // ว่าง = บรรทัดปกติ (ไม่รองรับรายคำ)
};

function parseTime(mm: string, ss: string) {
  return Number(mm) * 60 + Number(ss);
}

function parseWords(rawMain: string, lineStart: number, lineEnd: number): WordSeg[] {
  const tokens = [...rawMain.matchAll(/<(\d+):([\d.]+)>([^<]*)/g)];
  if (tokens.length < 2) return [];

  const words: WordSeg[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const start = parseTime(t[1], t[2]);
    const nextStart = i + 1 < tokens.length ? parseTime(tokens[i + 1][1], tokens[i + 1][2]) : lineEnd;
    const end = Math.max(start + 0.08, nextStart);
    const text = t[3];
    if (!text) continue;
    const dur = end - start;
    const hold = dur >= 0.85 || (i === tokens.length - 1 && dur >= 0.65);
    words.push({ text, start, end, hold });
  }
  return words.length && words[0].start >= lineStart - 1 ? words : [];
}

function WordLyric({
  line,
  now,
  active,
}: {
  line: LyricLine;
  now: number;
  active: boolean;
}) {
  if (!line.words.length) {
    return <span className={`np-plain ${active ? 'is-active' : ''}`}>{line.main}</span>;
  }

  return (
    <span className="np-words">
      {line.words.map((w, idx) => {
        const dur = Math.max(0.08, w.end - w.start);
        const ratio =
          now <= w.start ? 0 : now >= w.end ? 1 : (now - w.start) / dur;
        const pct = Math.round(ratio * 1000) / 10;
        const isCurrent = active && now >= w.start && now < w.end;
        const isDone = now >= w.end;
        const isHold = w.hold && (isCurrent || (active && ratio > 0.35));

        return (
          <span
            key={`${idx}-${w.start}`}
            className={[
              'np-word',
              isDone ? 'is-done' : '',
              isCurrent ? 'is-current' : '',
              isHold ? 'is-hold' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            style={{ '--fill': `${pct}%` } as React.CSSProperties}
          >
            {w.text}
          </span>
        );
      })}
    </span>
  );
}

export default function NowPlaying({ track, next, playing, onClose, onToggle, onSkip, onMenu, roomName }: Props) {
  const [view, setView] = useState<'art' | 'lyrics' | 'queue'>('art');
  const [lyr, setLyr] = useState<{ synced: string; plain: string } | null>(null);
  const [hasSyncClock, setHasSyncClock] = useState(false);
  const [now, setNow] = useState(0);

  const body = useRef<HTMLDivElement>(null);
  const active = useRef<HTMLButtonElement>(null);
  const [closing, setClosing] = useState(false);
  const leave = (then: () => void) => {
    setClosing(true);
    setTimeout(then, 280);
  };

  // เก็บ anchor เวลาแบบ monotonic เพื่อไม่ให้กระตุกตอน packet มาช้า/เร็ว
  const clockRef = useRef<{
    baseTime: number;
    basePerf: number;
    playing: boolean;
    offset: number;
    lastServerTime: number;
  }>({
    baseTime: 0,
    basePerf: performance.now(),
    playing,
    offset: 0,
    lastServerTime: 0,
  });

  useEffect(() => {
    clockRef.current.playing = playing;
    clockRef.current.baseTime = now;
    clockRef.current.basePerf = performance.now();
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = old;
    };
  }, []);

  const touch = useRef<[number, number, boolean] | null>(null);

  useEffect(() => {
    let live = true;
    setLyr(null);
    setHasSyncClock(false);
    setNow(0);
    clockRef.current = {
      baseTime: 0,
      basePerf: performance.now(),
      playing,
      offset: 0,
      lastServerTime: 0,
    };

    fetch(`/api/lyrics?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.channelTitle || '')}`)
      .then((r) => r.json())
      .then((d) => live && setLyr(d))
      .catch(() => live && setLyr({ synced: '', plain: '' }));

    return () => {
      live = false;
    };
  }, [track.title, track.channelTitle]); // eslint-disable-line react-hooks/exhaustive-deps

  // รับเวลาจากจอหลักและปรับ drift แบบนุ่ม ๆ (ไม่กระชาก)
  useEffect(() => {
    const socket = getSocket();
    const onProgress = ({ time: serverTime }: { time: number }) => {
      if (typeof serverTime !== 'number' || Number.isNaN(serverTime)) return;
      const c = clockRef.current;
      const perfNow = performance.now();
      const predicted = c.playing ? c.baseTime + (perfNow - c.basePerf) / 1000 : c.baseTime;
      const target = serverTime + c.offset;
      const drift = target - predicted;

      setHasSyncClock(true);
      c.lastServerTime = serverTime;

      // ถ้าเพี้ยนเกิน 1.2 วิ (เช่น กด seek/ข้ามเพลง) ให้ snap ทันที
      if (Math.abs(drift) > 1.2) {
        c.baseTime = target;
        c.basePerf = perfNow;
      } else {
        // ปรับทีละนิดลดอาการกระตุก
        c.baseTime = predicted + drift * 0.35;
        c.basePerf = perfNow;
      }
    };

    socket.on('progress', onProgress);
    return () => {
      socket.off('progress', onProgress);
    };
  }, [track.title]);

  // ลูปเวลา 60fps เฉพาะตอนเปิดหน้าเนื้อเพลง
  useEffect(() => {
    if (view !== 'lyrics' || !hasSyncClock) return;
    let raf = 0;
    const tick = () => {
      const c = clockRef.current;
      const t = c.playing ? c.baseTime + (performance.now() - c.basePerf) / 1000 : c.baseTime;
      setNow(Math.max(0, t));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [view, hasSyncClock]);

  const lines = useMemo<LyricLine[]>(() => {
    const rawLines = (lyr?.synced || '')
      .split('\n')
      .map((l) => l.match(/^\[(\d+):(\d+(?:\.\d+)?)\](.*)/))
      .filter((m): m is RegExpMatchArray => Boolean(m));

    if (!rawLines.length) return [];

    let side: '' | 'right' = '';
    const parsed: LyricLine[] = rawLines.map((m, idx) => {
      const at = parseTime(m[1], m[2]);
      const nextAt = idx + 1 < rawLines.length ? parseTime(rawLines[idx + 1][1], rawLines[idx + 1][2]) : at + 6;
      const rawBody = m[3];

      const cleanAll = rawBody.replace(/<[\d:.]+>/g, '').trim();
      const speakerMatch = cleanAll.match(/^(ชาย|หญิง|M|F|v1|v2)\s*[:：]\s*/i);
      if (speakerMatch) {
        side = /หญิง|f|v2/i.test(speakerMatch[1]) ? 'right' : '';
      }
      const noSpeaker = speakerMatch ? cleanAll.slice(speakerMatch[0].length).trim() : cleanAll;
      const back = ((noSpeaker.match(/[(（][^)）]*[)）]/g) || []) as string[]).join(' ').trim();
      const main = noSpeaker.replace(/[(（][^)）]*[)）]/g, '').trim() || noSpeaker;

      // ถอดคำเฉพาะส่วนเนื้อหลัก (ตัดแท็กเวลาของวงเล็บออกไม่ให้ปน)
      const rawNoSpeaker = speakerMatch ? rawBody.replace(/^(ชาย|หญิง|M|F|v1|v2)\s*[:：]\s*/i, '') : rawBody;
      const rawMain = rawNoSpeaker.replace(/[(（][^()（）]*[)）]/g, '').trim();
      const words = back ? [] : parseWords(rawMain, at, nextAt);

      return {
        at,
        end: nextAt,
        text: noSpeaker,
        main,
        back,
        side,
        words,
      };
    });

    if (parsed[0].at > 5) {
      parsed.unshift({
        at: 0,
        end: parsed[0].at,
        text: '',
        main: '',
        back: '',
        side: '',
        words: [],
      });
    }
    return parsed;
  }, [lyr?.synced]);

  const cur = useMemo(() => {
    if (!hasSyncClock || !lines.length) return -1;
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].at <= now) idx = i;
      else break;
    }
    return idx;
  }, [hasSyncClock, lines, now]);

  useEffect(() => {
    const b = body.current;
    const el = active.current;
    if (b && el) {
      b.scrollTo({ top: Math.max(0, el.offsetTop - b.clientHeight * 0.34), behavior: 'smooth' });
    }
  }, [cur, view]);

  const hook = useMemo(() => {
    if (cur < 0 || !lines[cur]?.main || lines[cur].main.length <= 5) return false;
    return lines.filter((l) => l.main === lines[cur].main).length > 1;
  }, [cur, lines]);

  return (
    <div
      className={`np ${closing ? 'bye' : ''}`}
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
      }}
    >
      <div className="np-bg" style={{ backgroundImage: `url(${track.thumbnail})` }} />
      <div className={`np-aura ${hook ? 'is-hook' : ''}`} aria-hidden="true" />

      <small className="np-room">กำลังเล่นในห้อง {roomName}</small>
      <div className="np-top">
        <button type="button" onClick={() => leave(onClose)} aria-label="ปิด">
          <ChevronDown size={28} />
        </button>
        <button type="button" onClick={() => leave(() => onMenu('feed'))}>หน้าแรก</button>
        <button type="button" onClick={() => leave(() => onMenu('search'))}>ค้นหา</button>
        <button type="button" onClick={() => leave(() => onMenu('playlist'))}>คลังเพลง</button>
      </div>

      <div className="np-body" ref={body} key={view}>
        {view === 'art' ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={track.thumbnail} alt="" className={`np-cover ${playing ? 'is-playing' : ''}`} />
        ) : view === 'queue' ? (
          next.length ? (
            next.map((t, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <div key={i} className="q-card" style={{ animationDelay: `${Math.min(i, 8) * 50}ms` }}>
                <img src={t.thumbnail} alt="" />
                <span>
                  <b>{t.title}</b>
                  <small>ขอโดย {t.addedBy}</small>
                </span>
              </div>
            ))
          ) : (
            <p>ยังไม่มีเพลงถัดไป</p>
          )
        ) : !lyr ? (
          <p>กำลังหาเนื้อเพลง...</p>
        ) : lines.length ? (
          <>
            {!hasSyncClock && <small className="np-hint">เปิดจอภาพเพื่อให้เนื้อเพลงซิงค์ตามเวลาจริง</small>}
            {lines.map((l, i) => {
              const isCur = i === cur;
              const showBack = Boolean(l.back) && (isCur || i === cur + 1 || !hasSyncClock);

              return (
                <button
                  type="button"
                  key={`${i}-${l.at}`}
                  ref={isCur ? active : undefined}
                  className={[
                    'np-line',
                    l.side,
                    isCur ? 'is-active' : '',
                    i < cur ? 'is-past' : '',
                    l.text ? '' : 'gap',
                    l.words.length ? 'has-words' : 'is-plain-line',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => {
                    if (!hasSyncClock) return;
                    const c = clockRef.current;
                    c.offset += l.at - c.lastServerTime;
                    c.baseTime = l.at;
                    c.basePerf = performance.now();
                    setNow(l.at);
                  }}
                >
                  {l.text ? (
                    <span className="np-line-stack">
                      <WordLyric line={l} now={now} active={isCur} />
                      <em className={`np-back ${showBack ? 'is-in' : ''}`}>{l.back}</em>
                    </span>
                  ) : (
                    <span className="np-dots">
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                </button>
              );
            })}
          </>
        ) : (
          <p style={{ whiteSpace: 'pre-line' }}>{lyr.plain || 'ไม่พบเนื้อเพลงนี้'}</p>
        )}
      </div>

      <h2>{track.title}</h2>
      <small>{track.channelTitle || track.addedBy}</small>

      <div className="np-ctl">
        <button type="button" onClick={() => setView(view === 'lyrics' ? 'art' : 'lyrics')} aria-label="เนื้อเพลง" aria-pressed={view === 'lyrics'}>
          <MessageSquareQuote />
        </button>
        {onToggle && (
          <button type="button" onClick={onToggle} aria-label={playing ? 'พัก' : 'เล่น'}>
            {playing ? <Pause size={38} /> : <Play size={38} />}
          </button>
        )}
        <button type="button" onClick={onSkip} aria-label="ข้าม">
          <SkipForward size={30} />
        </button>
        <button type="button" onClick={() => setView(view === 'queue' ? 'art' : 'queue')} aria-label="คิว" aria-pressed={view === 'queue'}>
          <ListMusic />
        </button>
      </div>
    </div>
  );
}
