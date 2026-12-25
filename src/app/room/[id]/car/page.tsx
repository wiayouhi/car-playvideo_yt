'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import VoteBurst from '@/components/VoteBurst';
import { clampVotePercent, getVoteThreshold, normalizeVoteMode, type VoteMode } from '@/lib/roomVote';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  Bell,
  Eye,
  EyeOff,
  ListMusic,
  Maximize2,
  Minimize2,
  Monitor,
  Play,
  QrCode,
  RefreshCw,
  Share2,
  SkipForward,
  User,
  Volume2,
  Vote,
  X,
} from 'lucide-react';
import { ensureSocketEndpoint, getSocket } from '@/lib/socket';
import { getRoomSession } from '@/lib/cookies';
import { PortalLoader } from '@/components/PortalLoader';
import { EndInvite } from '@/components/EndInvite';
import { CarQueue } from '@/components/CarQueue';
import { CoverMorph, CoverTheme } from '@/components/CoverFx';
import { ShareSheet } from '@/components/ShareSheet';

declare global {
  interface Window {
    YT: {
      Player: new (
        elementId: string,
        options: {
          host?: string;
          height: string;
          width: string;
          videoId?: string;
          playerVars: Record<string, number | string>;
          events: {
            onReady?: (e: { target: YTPlayer }) => void;
            onStateChange?: (event: { data: number }) => void;
            onError?: (event: { data: number }) => void;
          };
        }
      ) => YTPlayer;
      PlayerState: { ENDED: number; PLAYING: number; PAUSED: number; BUFFERING: number; CUED: number };
    };
  }
}

interface YTPlayer {
  loadVideoById: (videoId: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
}

interface QueueItem {
  id: string;
  videoId: string;
  title: string;
  thumbnail: string;
  duration: string;
  channelTitle: string;
  addedBy: string;
}

interface RoomData {
  roomId: string;
  name: string;
  hostNickname: string;
  queue: QueueItem[];
  skipVotes?: string[];
  members?: { nickname: string }[];
  currentIndex: number;
  isPlaying: boolean;
  standbyMode?: boolean;
  voteEnabled?: boolean;
  voteMode?: VoteMode;
  votePercent?: number;
  standbyMessage?: string;
}

interface ScreenNotif {
  id: number;
  title: string;
  subtitle: string;
  thumbnail?: string;
}

interface FloatingReaction {
  id: string;
  emoji: string;
  sender: string;
  color: string;
  x: number;
}

interface TrackTransition {
  title: string;
  thumbnail?: string;
  addedBy?: string;
}

import { BreakScreen, Island } from '@/components/CarExtras';

export default function MonitorDisplayPage() {
  const params = useParams();
  const router = useRouter();
  const roomId = String(params?.id || '').toUpperCase();

  const [room, setRoom] = useState<RoomData | null>(null);
  const [displayLabel, setDisplayLabel] = useState('จอภาพ');
  const [connected, setConnected] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [trackTransition, setTrackTransition] = useState<TrackTransition | null>(null);
  const [showQueue, setShowQueue] = useState(true);
  const [hiddenVotes, setHiddenVotes] = useState('');
  const [showQR, setShowQR] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [joinUrl, setJoinUrl] = useState('');
  const [joinKey, setJoinKey] = useState('');
  const [pin, setPin] = useState('');
  const [endingId, setEndingId] = useState('');
  const qrUrl = joinKey ? `${joinUrl}#k=${joinKey}` : joinUrl;
  const [playerError, setPlayerError] = useState<string | null>(null);
  const triedRef = useRef({ id: '', used: [] as string[] });
  const [needsTapToPlay, setNeedsTapToPlay] = useState(false);
  const [clockStr, setClockStr] = useState('');

  const [showNextWidget, setShowNextWidget] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [notif, setNotif] = useState<ScreenNotif | null>(null);
  const [notifLeaving, setNotifLeaving] = useState(false);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);

  const playerRef = useRef<YTPlayer | null>(null);
  const playerReadyRef = useRef(false);
  const roomRef = useRef<RoomData | null>(null);
  const pendingVideoIdRef = useRef<string>('');
  const lastLoadedVideoIdRef = useRef<string>('');
  const notifTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    if (typeof window !== 'undefined') setJoinUrl(`${window.location.origin}/join?id=${roomId}`);
  }, [roomId]);

  const showTransitionLoader = useCallback((info: TrackTransition) => {
    setTrackTransition(info);
    if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
    transitionTimerRef.current = setTimeout(() => setTrackTransition(null), 2600);
  }, []);

  const pushNotification = useCallback((item: Omit<ScreenNotif, 'id'>) => {
    setNotifLeaving(false);
    setNotif({ ...item, id: Date.now() });
    if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
    notifTimerRef.current = setTimeout(() => {
      setNotifLeaving(true);
      setTimeout(() => {
        setNotif(null);
        setNotifLeaving(false);
      }, 320);
    }, 5500);
  }, []);

  const loadVideo = useCallback((videoId: string, force = false) => {
    if (!videoId) return;
    if (!force && lastLoadedVideoIdRef.current === videoId) return;

    pendingVideoIdRef.current = videoId;
    setPlayerError(null);
    setShowNextWidget(false);
    setSecondsLeft(null);

    if (playerRef.current && playerReadyRef.current) {
      lastLoadedVideoIdRef.current = videoId;
      try {
        playerRef.current.loadVideoById(videoId);
        playerRef.current.playVideo();
      } catch {
        // player transitioning
      }
    }
  }, []);

  const handleTrackEnded = useCallback(() => {
    if (!lastLoadedVideoIdRef.current) return;
    getSocket().emit('track-ended', { roomId, videoId: lastLoadedVideoIdRef.current });
    setShowNextWidget(false);
    setSecondsLeft(null);
  }, [roomId]);

  useEffect(() => {
    if (room && room.currentIndex < 0 && playerReadyRef.current) {
      lastLoadedVideoIdRef.current = pendingVideoIdRef.current = '';
      try { playerRef.current?.pauseVideo(); } catch { /* ignore */ }
    }
  }, [room]);

  // Live clock for Standby / Pause Screen
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClockStr(now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }));
    };
    updateClock();
    const t = setInterval(updateClock, 1000);
    return () => clearInterval(t);
  }, []);

  // Pause/resume player automatically when Admin toggles Standby mode
  useEffect(() => {
    if (!playerRef.current || !playerReadyRef.current) return;
    try {
      if (room?.standbyMode) playerRef.current.pauseVideo();
      else if (room?.isPlaying) playerRef.current.playVideo();
    } catch {
      // ignore
    }
  }, [room?.standbyMode, room?.isPlaying]);

  // Publish the actual player clock, including pauses and buffering.
  useEffect(() => {
    const t = setInterval(() => {
      const player = playerRef.current;
      const videoId = lastLoadedVideoIdRef.current;
      if (!player || !playerReadyRef.current || !videoId) return;
      try {
        const time = player.getCurrentTime();
        const playing = player.getPlayerState() === 1;
        if (Number.isFinite(time)) getSocket().emit('progress', { roomId, videoId, time, playing });
      } catch {
        // The player can briefly be unavailable while a video loads.
      }
    }, 250);
    return () => clearInterval(t);
  }, [roomId]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (!playerRef.current || !playerReadyRef.current) return;
      try {
        if (playerRef.current.getPlayerState() !== 1) return;
        const r = roomRef.current;
        if (r?.queue[r.currentIndex]?.duration === 'LIVE') {
          setShowNextWidget(false);
          setSecondsLeft(null);
          return;
        }
        const cur = playerRef.current.getCurrentTime();
        const total = playerRef.current.getDuration();
        const vid = r?.queue[r.currentIndex]?.videoId || '';
        setEndingId(total > 60 && total - cur <= 35 ? vid : '');
        if (total > 20) {
          const left = Math.max(0, Math.ceil(total - cur));
          if (left <= 18 && r && r.currentIndex < r.queue.length - 1) {
            setSecondsLeft(left);
            setShowNextWidget(true);
          } else {
            setShowNextWidget(false);
            setSecondsLeft(null);
          }
        }
      } catch {
        // ignore
      }
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Initialize YouTube IFrame API cleanly inside `.yt-player-host`
  useEffect(() => {
    const initPlayer = () => {
      if (playerRef.current || !document.getElementById('yt-monitor-player')) return;
      playerRef.current = new window.YT.Player('yt-monitor-player', {
        height: '100%',
        width: '100%',
        playerVars: {
          autoplay: 1,
          controls: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          iv_load_policy: 3,
          enablejsapi: 1,
          origin: window.location.origin,
          widget_referrer: window.location.href,
        },
        events: {
          onReady: (e) => {
            playerReadyRef.current = true;
            const vidToPlay =
              pendingVideoIdRef.current ||
              (roomRef.current && roomRef.current.currentIndex >= 0
                ? roomRef.current.queue[roomRef.current.currentIndex]?.videoId || ''
                : '');
            if (vidToPlay) {
              lastLoadedVideoIdRef.current = vidToPlay;
              e.target.loadVideoById(vidToPlay);
              (e.target as unknown as { setVolume: (v: number) => void }).setVolume(Number(localStorage.getItem('volume') ?? 100));
              e.target.playVideo();
            }
          },
          onStateChange: (e) => {
            const state = e.data;
            if (state === 1 /* PLAYING */) {
              setTrackTransition(null);
              setPlayerError(null);
              setNeedsTapToPlay(false);
            } else if (state === 5 /* CUED */) {
              setNeedsTapToPlay(true);
            } else if (state === 0 /* ENDED */) {
              if (lastLoadedVideoIdRef.current) handleTrackEnded();
            }
          },
          onError: (e) => {
            const code = e?.data;
            if (code === 101 || code === 150) {
              const r = roomRef.current;
              const track = r?.queue[r.currentIndex];
              if (track) {
                if (triedRef.current.id !== track.videoId) triedRef.current = { id: track.videoId, used: [track.videoId] };
                const tried = triedRef.current;
                if (tried.used.length <= 3) {
                  const artist = (track.channelTitle || '').replace(/ - Topic$/, '');
                  const secs = (v?: string) => String(v || '').split(':').reduce((a, p) => a * 60 + Number(p), 0);
                  fetch(`/api/youtube/search?limit=8&q=${encodeURIComponent(`${track.title} ${artist} lyrics`)}`)
                    .then((res) => res.json())
                    .then((data: { results?: { videoId: string; duration?: string }[] }) => {
                      const now = roomRef.current;
                      if (now?.queue[now.currentIndex]?.videoId !== tried.id) return;
                      const want = secs(track.duration);
                      const alt = (data.results || [])
                        .filter((v) => !tried.used.includes(v.videoId) && (!want || Math.abs(secs(v.duration) - want) <= 25))[0];
                      if (!alt) return setPlayerError('เพลงนี้ถูกปิดการเล่นบนเว็บอื่น และไม่พบเวอร์ชันแทน');
                      tried.used.push(alt.videoId);
                      setPlayerError(null);
                      playerRef.current?.loadVideoById(alt.videoId);
                    })
                    .catch(() => setPlayerError('ค้นหาเวอร์ชันที่เล่นได้ไม่สำเร็จ'));
                  return;
                }
              }
              setPlayerError('YouTube บล็อกการเล่นวิดีโอต้นฉบับนี้ในหน้าเว็บบุคคลที่สาม (เจ้าของช่องปิดการฝัง iframe)');
            } else if (code === 100) {
              setPlayerError('ไม่พบวิดีโอต้นฉบับนี้บน YouTube (อาจถูกลบหรือตั้งเป็นส่วนตัว)');
            } else {
              setPlayerError('โหลดวิดีโอต้นฉบับไม่สำเร็จ กรุณากดลองใหม่หรือเปิดบน YouTube');
            }
            setTrackTransition(null);
          },
        },
      });
    };

    if (window.YT && window.YT.Player) {
      initPlayer();
      return;
    }
    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
    const interval = setInterval(() => {
      if (window.YT && window.YT.Player) {
        clearInterval(interval);
        initPlayer();
      }
    }, 250);
    return () => clearInterval(interval);
  }, [handleTrackEnded]);

  // Connect Socket.io reliably and ALWAYS clear initialLoading quickly
  useEffect(() => {
    const session = getRoomSession(roomId);
    let mounted = true;

    fetch(`/api/rooms/${roomId}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!mounted) return;
        if (data?.room) {
          setRoom(data.room);
          if (data.room.currentIndex >= 0 && data.room.queue[data.room.currentIndex]) {
            loadVideo(data.room.queue[data.room.currentIndex].videoId);
          }
        }
        setInitialLoading(false);
      })
      .catch(() => {
        if (mounted) setInitialLoading(false);
      });

    const connect = async () => {
      await ensureSocketEndpoint();
      if (!mounted) return;
      const socket = getSocket();

      socket.off('connect');
      socket.off('display-assigned');
      socket.off('room-joined');
      socket.off('room-update');
      socket.off('track-changing');
      socket.off('force-play');
      socket.off('sync-playback');
      socket.off('set-volume');
      socket.off('toggle-car-queue');
      socket.off('song-added');
      socket.off('toast-notify');
      socket.off('reaction');
      socket.off('room-deleted');
      socket.off('disconnect');

      const doJoin = () => {
        setConnected(true);
        setInitialLoading(false);
        socket.off('join-key').on('join-key', (d: { key: string }) => {
          setJoinKey(d.key);
          try { setPin(localStorage.getItem(`pin:${String(roomId).toUpperCase()}`) || ''); } catch {}
        });
        socket.off('error').on('error', (e: { code?: string }) => { if (e.code === 'locked') window.location.assign(`/join?id=${roomId}`); });
      socket.emit('join-room', {
        access: session?.access,
          roomId,
          nickname: '',
          isCarView: true,
          hostSecret: session?.hostSecret || '',
        });
      };

      socket.on('connect', doJoin);
      if (socket.connected) doJoin();

      socket.on('display-assigned', (d: { label: string }) => {
        if (d?.label) setDisplayLabel(d.label);
      });

      socket.on('room-joined', ({ room: r, assignedDisplay }: { room: RoomData; assignedDisplay?: { label: string } }) => {
        setRoom(r);
        if (assignedDisplay?.label) setDisplayLabel(assignedDisplay.label);
        setInitialLoading(false);
        if (r.currentIndex >= 0 && r.queue[r.currentIndex]) {
          loadVideo(r.queue[r.currentIndex].videoId);
        }
      });

      socket.on('room-update', ({ room: newRoom }: { room: RoomData }) => {
        setRoom(newRoom);
        setInitialLoading(false);
        if (newRoom.currentIndex >= 0 && newRoom.queue[newRoom.currentIndex]) {
          loadVideo(newRoom.queue[newRoom.currentIndex].videoId);
        }
      });

      socket.on('track-changing', (info: TrackTransition) => showTransitionLoader(info));

      socket.on('force-play', ({ index, videoId }: { index: number; videoId?: string }) => {
        const targetVid = videoId || roomRef.current?.queue[index]?.videoId || '';
        if (targetVid) loadVideo(targetVid, true);
      });

      socket.on('sync-playback', ({ isPlaying }: { isPlaying: boolean }) => {
        if (!playerRef.current || !playerReadyRef.current) return;
        try {
          if (isPlaying) playerRef.current.playVideo();
          else playerRef.current.pauseVideo();
        } catch {
          // ignore
        }
      });

      socket.on('set-volume', ({ volume }: { volume: number }) => {
        localStorage.setItem('volume', String(volume));
        (playerRef.current as unknown as { setVolume?: (v: number) => void })?.setVolume?.(volume);
        pushNotification({ title: `ระดับเสียง ${volume}%`, subtitle: 'ปรับโดยแอดมิน' });
      });
      socket.on('toggle-car-queue', ({ show }: { show: boolean }) => setShowQueue(show));

      socket.on('song-added', (d: { title: string; thumbnail: string; addedBy: string }) => {
        pushNotification({
          title: 'มีเพลงใหม่เข้าคิว!',
          subtitle: `${d.title} · ขอโดย ${d.addedBy}`,
          thumbnail: d.thumbnail,
        });
      });

      socket.on('toast-notify', (d: { title: string; subtitle?: string }) => {
        pushNotification({ title: d.title, subtitle: d.subtitle || '' });
      });

      socket.on('reaction', (r: FloatingReaction) => {
        setReactions((prev) => [...prev.slice(-18), r]);
        setTimeout(() => setReactions((prev) => prev.filter((item) => item.id !== r.id)), 3600);
      });

      socket.on('room-deleted', () => router.push('/'));
      socket.on('disconnect', () => setConnected(false));
    };

    connect();
    const safetyTimer = setTimeout(() => setInitialLoading(false), 1800);

    return () => {
      mounted = false;
      clearTimeout(safetyTimer);
      if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
    };
  }, [roomId, router, loadVideo, pushNotification, showTransitionLoader]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const handleManualPlay = () => {
    setNeedsTapToPlay(false);
    if (playerRef.current && playerReadyRef.current) {
      try {
        playerRef.current.playVideo();
      } catch {
        // ignore
      }
    }
  };

  const currentTrack = room && room.currentIndex >= 0 ? room.queue[room.currentIndex] : undefined;
  const nextTrack = room && room.currentIndex >= 0 && room.currentIndex < room.queue.length - 1 ? room.queue[room.currentIndex + 1] : undefined;
  const upcomingTracks = room && room.currentIndex >= 0 ? room.queue.slice(room.currentIndex + 1) : [];
  const voteMode = normalizeVoteMode(room?.voteMode);
  const votePercent = clampVotePercent(room?.votePercent, 50);
  const skipVotes = room?.skipVotes || [];
  const skipThreshold = getVoteThreshold(room?.members?.length || 1, votePercent);
  const skipVoteProgress = Math.min(100, Math.round((skipVotes.length / Math.max(1, skipThreshold)) * 100));

  return (
    <div style={{ position: 'relative', width: '100vw', height: '100vh', overflow: 'hidden', background: '#000', display: 'flex', flexDirection: 'column' }}>
      <PortalLoader loading={initialLoading} corner="bottom-left" label={displayLabel} sublabel="กำลังเชื่อมต่อห้อง..." />
      <PortalLoader loading={Boolean(trackTransition)} corner="bottom-left" label="กำลังเปลี่ยนเพลง..." sublabel={trackTransition?.title || ''} thumbnail={trackTransition?.thumbnail} />

      {/* Top Floating Bar */}
      <header
        style={{
          position: 'absolute',
          top: '14px',
          left: '16px',
          right: '16px',
          zIndex: 40,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          pointerEvents: 'none',
        }}
      >
        <div style={{ pointerEvents: 'auto', display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 14px 4px 6px', borderRadius: '999px', background: 'rgba(12,13,20,0.78)', border: '1px solid rgba(255,255,255,0.18)', backdropFilter: 'blur(20px)' }}>
          <Link href={`/room/${roomId}/queue`} className="btn-icon" style={{ width: '32px', height: '32px' }}><ArrowLeft size={16} /></Link>
          <span className="pill-badge pill-red"><Monitor size={11} /> {displayLabel}</span>
          <span style={{ fontSize: '13.5px', fontWeight: 700, maxWidth: '170px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{room?.name || roomId}</span>
          <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: connected ? '#30d158' : '#ff453a' }} />
        </div>

        <div style={{ pointerEvents: 'auto', display: 'flex', alignItems: 'center', gap: '3px', padding: '4px', borderRadius: '999px', background: 'rgba(12,13,20,0.78)', border: '1px solid rgba(255,255,255,0.18)', backdropFilter: 'blur(20px)' }}>
          <button type="button" className="btn-icon" style={{ width: '34px', height: '34px' }} onClick={() => setShareOpen(true)} title="แชร์ห้อง"><Share2 size={16} /></button>
          <button type="button" className={`vote-switch ${room?.voteEnabled === false ? '' : 'on'}`} aria-pressed={room?.voteEnabled !== false} onClick={() => getSocket().emit('toggle-vote', { roomId, fromDisplay: true, enabled: room?.voteEnabled === false })}><i />โหวต{room?.voteEnabled === false ? 'ปิด' : 'เปิด'}</button>
          <button type="button" className="btn-icon" style={{ width: '34px', height: '34px' }} onClick={() => getSocket().emit('vote-skip', { roomId, voter: displayLabel })} title="ข้ามเพลง"><SkipForward size={16} /></button>
          <button type="button" className="btn-icon" style={{ width: '34px', height: '34px' }} onClick={() => setShowQR((v) => !v)} title="QR Code"><QrCode size={16} /></button>
          <button type="button" className="btn-icon" style={{ width: '34px', height: '34px' }} onClick={() => setShowQueue((v) => !v)} title="ซ่อน/แสดงคิว">{showQueue ? <EyeOff size={16} /> : <Eye size={16} />}</button>
          <button type="button" className="btn-icon" style={{ width: '34px', height: '34px' }} onClick={toggleFullscreen} title="เต็มจอ">{isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
        </div>
      </header>

      {/* Main Stage (minHeight: 0 ensures video iframe NEVER collapses!) */}
      <div style={{ flex: 1, minHeight: 0, minWidth: 0, display: 'flex', width: '100%', height: '100%', position: 'relative' }}>
        <div style={{ flex: 1, minWidth: 0, minHeight: 0, position: 'relative', background: '#000', overflow: 'hidden' }}>
          {/* Explicit full-size wrapper for YouTube IFrame */}
          <div className="yt-player-host" style={{ visibility: currentTrack ? 'visible' : 'hidden' }}>
            <div id="yt-monitor-player" />
          </div>

          {currentTrack && needsTapToPlay && (
            <button
              type="button"
              onClick={handleManualPlay}
              style={{ position: 'absolute', bottom: '84px', left: '50%', transform: 'translateX(-50%)', zIndex: 55 }}
              className="btn btn-white btn-lg"
            >
              <Play size={18} fill="#08090d" /> แตะเพื่อเริ่มเล่นวิดีโอ
            </button>
          )}

          <BreakScreen roomId={roomId} on={Boolean(room?.standbyMode)} clock={clockStr || '--:--'} message={room?.standbyMessage || 'แวะพักสักครู่ เดี๋ยวกลับมาฟังกันต่อ'} queue={upcomingTracks} />

          {/* Friendly Embed Error + Open Original YouTube Link */}
          {playerError && (
            <div style={{ position: 'absolute', inset: 0, zIndex: 52, background: 'rgba(8,9,13,0.9)', backdropFilter: 'blur(16px)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '24px', textAlign: 'center', gap: '16px' }}>
              <div style={{ fontSize: '18px', fontWeight: 700, maxWidth: '480px' }}>{playerError}</div>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' }}>
                {currentTrack && (
                  <a
                    href={`https://www.youtube.com/watch?v=${currentTrack.videoId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-white"
                  >
                    <Play size={16} /> เปิดต้นฉบับบน YouTube
                  </a>
                )}
                <button type="button" className="btn btn-red" onClick={() => getSocket().emit('vote-skip', { roomId, voter: displayLabel })}>
                  <SkipForward size={15} /> ข้ามเพลง
                </button>
              </div>
            </div>
          )}

          {currentTrack && joinUrl && (
            <EndInvite on={endingId === currentTrack.videoId && !room?.standbyMode} url={qrUrl} roomId={String(roomId).toUpperCase()} pin={pin} quick={Boolean(joinKey)} />
          )}

          <CoverTheme src={currentTrack?.thumbnail} />
          {currentTrack && <CoverMorph id={currentTrack.videoId} src={currentTrack.thumbnail} title={currentTrack.title} />}

          {/* Idle Screen */}
          {!currentTrack && (
            <div style={{ position: 'absolute', inset: 0, zIndex: 10, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '24px', textAlign: 'center', background: '#08090d' }}>
              <span className="pill-badge pill-red" style={{ marginBottom: '12px' }}><Monitor size={12} /> {displayLabel} พร้อมแสดงผล</span>
              <h1 style={{ fontSize: 'clamp(24px, 4vw, 38px)', fontWeight: 800 }}>สแกน QR เพื่อเพิ่มเพลง</h1>
              <p style={{ fontSize: '15px', color: 'var(--text-secondary)', marginTop: '6px', marginBottom: '20px' }}>Room ID: <strong>{roomId}</strong></p>
              {joinUrl && (
                <div className="qr-card">
                  <QRCodeSVG value={qrUrl} size={340} level="H" fgColor="#0b1026" style={{ width: 'min(42vh, 70vw, 340px)', height: 'auto' }} />
                </div>
              )}
            </div>
          )}

          {/* Requester Badge */}
          {currentTrack && (
            <div style={{ position: 'absolute', bottom: '22px', left: '18px', zIndex: 45, display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 16px 8px 9px', borderRadius: '999px', background: 'rgba(12,13,20,0.86)', border: '1px solid rgba(255,255,255,0.2)', backdropFilter: 'blur(20px)', maxWidth: 'min(70vw, 420px)' }}>
              <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: '#ff2d55', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <User size={15} color="#fff" />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '10.5px', color: 'rgba(255,255,255,0.68)', lineHeight: 1.1 }}>ขอเพลงโดย</div>
                <div style={{ fontSize: '14.5px', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{currentTrack.addedBy}</div>
              </div>
            </div>
          )}

          {/* Vote-Skip Badge */}
          {skipVotes.length > 0 && currentTrack && hiddenVotes !== skipVotes.join() && (
            <div className={`car-vote-badge ${skipVotes.length >= skipThreshold ? 'is-ready' : ''}`}>
              <button type="button" aria-label="ปิด" onClick={() => setHiddenVotes(skipVotes.join())}>×</button>
              <div className="car-vote-info">
                <div className="car-vote-title">
                  <Vote size={17} />
                  <span>
                    โหวตข้าม {skipVotes.length}/{skipThreshold} ({votePercent}%)
                    {voteMode === 'admin' ? ' · รอแอดมิน' : ' · ข้ามอัตโนมัติ'}
                  </span>
                </div>
                <div className="car-vote-bar">
                  <span style={{ width: `${skipVoteProgress}%` }} />
                </div>
              </div>
            </div>
          )}

          {/* Floating Emoji Reactions */}
          <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden', zIndex: 60 }}>
            {reactions.map((r) => (
              <div key={r.id} style={{ position: 'absolute', bottom: '56px', left: `${r.x}%`, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px', animation: 'reactionFloat 3.4s cubic-bezier(0.22, 1, 0.36, 1) forwards' }}>
                <span style={{ fontSize: '46px' }}>{r.emoji}</span>
                <span style={{ padding: '2px 9px', borderRadius: '999px', background: 'rgba(0,0,0,0.82)', border: `1px solid ${r.color}`, fontSize: '12px', fontWeight: 700, whiteSpace: 'nowrap' }}>{r.sender}</span>
              </div>
            ))}
          </div>

          
          <VoteBurst count={room?.voteEnabled !== false ? (room?.skipVotes?.length || 0) : 0} need={skipThreshold} mode={voteMode} percent={votePercent} />
          <Island note={notif} leaving={notifLeaving} />

          {/* Up Next Widget */}
          {showNextWidget && nextTrack && (
            <div key={nextTrack.videoId} data-anim="next" style={{ position: 'absolute', bottom: '22px', right: '18px', zIndex: 55, width: 'min(88vw, 370px)', borderRadius: '18px', overflow: 'hidden', background: 'rgba(12,13,20,0.94)', border: '1px solid rgba(255,255,255,0.24)', backdropFilter: 'blur(24px)', boxShadow: '0 20px 52px rgba(0,0,0,0.6)', animation: 'slideInRight 0.35s ease both' }}>
              <div style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={nextTrack.thumbnail} alt="" style={{ width: '74px', height: '48px', borderRadius: '8px', objectFit: 'cover', flexShrink: 0 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#ff8099' }}>เล่นถัดไป {secondsLeft !== null ? `· ใน ${secondsLeft} วิ` : ''}</div>
                  <div style={{ fontSize: '15px', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nextTrack.title}</div>
                  <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>ขอโดย {nextTrack.addedBy}</div>
                </div>
              </div>
            </div>
          )}
        </div>

        <CarQueue open={Boolean(showQueue && currentTrack)} current={currentTrack} items={upcomingTracks} />
      </div>

      {showQR && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'rgba(0,0,0,0.72)', backdropFilter: 'blur(10px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }} onClick={() => setShowQR(false)}>
          <div className="glass" style={{ padding: '24px', textAlign: 'center', maxWidth: '360px', width: '100%' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <span style={{ fontSize: '15px', fontWeight: 700 }}>สแกนเพื่อเพิ่มเพลง</span>
              <button type="button" className="btn-icon" onClick={() => setShowQR(false)}><X size={16} /></button>
            </div>
            {joinUrl && <div className="qr-card" style={{ marginBottom: 10 }}><QRCodeSVG value={qrUrl} size={280} level="H" fgColor="#0b1026" /></div>}
            <div style={{ fontSize: '14px', fontWeight: 700 }}>ROOM ID: {roomId}</div>
          </div>
        </div>
      )}

      <ShareSheet open={shareOpen} onClose={() => setShareOpen(false)} title={`เข้าห้องเพลง ${room?.name || roomId}`} text={`มาเปิดเพลงด้วยกันที่ห้อง "${room?.name || roomId}" (ID: ${roomId})`} url={joinUrl} roomId={roomId} />
    </div>
  );
}
