'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { getSocket } from '@/lib/socket';
import { QRCodeSVG } from 'qrcode.react';
import { Music, AlertCircle, ListVideo, EyeOff, Eye, Copy, Headphones, Users, PlaySquare, Bell, QrCode } from 'lucide-react';
import styles from './car.module.css';

declare global {
  interface Window {
    YT: {
      Player: new (
        elementId: string,
        options: {
          height: string;
          width: string;
          videoId: string;
          playerVars: Record<string, number | string>;
          events: {
            onReady?: (event: { target: { playVideo: () => void } }) => void;
            onStateChange?: (event: { data: number }) => void;
            onError?: (event: { data: number }) => void;
          };
        }
      ) => YTPlayer;
      PlayerState: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady: () => void;
  }
}

interface YTPlayer {
  loadVideoById: (videoId: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  destroy: () => void;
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
  currentIndex: number;
  isPlaying: boolean;
  members: { socketId: string; nickname: string; isHost: boolean }[];
}

interface SongAddedNotif {
  title: string;
  thumbnail: string;
  addedBy: string;
}

export default function CarViewPage() {
  const params = useParams();
  const router = useRouter();
  const roomId = (params?.id ?? '') as string;

  const [room, setRoom] = useState<RoomData | null>(null);
  const [showQueue, setShowQueue] = useState(true);
  const [showNextWidget, setShowNextWidget] = useState(false);
  const [nextTrack, setNextTrack] = useState<QueueItem | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const [songAddedNotif, setSongAddedNotif] = useState<SongAddedNotif | null>(null);
  const [notifLeaving, setNotifLeaving] = useState(false);
  const [showQR, setShowQR] = useState(false);
  const [joinUrl, setJoinUrl] = useState('');

  const playerRef = useRef<YTPlayer | null>(null);
  const playerReadyRef = useRef<boolean>(false);
  const widgetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const roomRef = useRef<RoomData | null>(null);

  // Keep roomRef in sync
  useEffect(() => { roomRef.current = room; }, [room]);

  // Set join URL on client
  useEffect(() => {
    setJoinUrl(`${window.location.origin}/join?id=${roomId}`);
  }, [roomId]);

  useEffect(() => {
    const session = localStorage.getItem(`room_${roomId}`);
    if (!session) {
      router.push(`/join?id=${roomId}`);
      return;
    }
    const { nickname, hostSecret } = JSON.parse(session) as { nickname: string; hostSecret?: string };
    initSocket(nickname, hostSecret || '');
    loadYouTubeAPI();

    return () => {
      if (widgetTimerRef.current) clearTimeout(widgetTimerRef.current);
      if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  const loadYouTubeAPI = () => {
    if (window.YT && window.YT.Player) return;
    const existing = document.querySelector('script[src*="youtube.com/iframe_api"]');
    if (existing) return;
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
  };

  const loadVideo = useCallback((videoId: string) => {
    if (playerRef.current && playerReadyRef.current) {
      playerRef.current.loadVideoById(videoId);
      if (widgetTimerRef.current) clearTimeout(widgetTimerRef.current);
      setShowNextWidget(false);
    }
  }, []);

  const scheduleNextTrackWarning = useCallback(() => {
    if (widgetTimerRef.current) clearTimeout(widgetTimerRef.current);

    const checkTime = () => {
      if (!playerRef.current) return;
      try {
        const current = playerRef.current.getCurrentTime();
        const total = playerRef.current.getDuration();
        const r = roomRef.current;
        if (total > 0 && total - current <= 15) {
          if (r && r.currentIndex < r.queue.length - 1) {
            setNextTrack(r.queue[r.currentIndex + 1]);
            setShowNextWidget(true);
          }
        } else {
          widgetTimerRef.current = setTimeout(checkTime, 1000);
        }
      } catch { /* ignore */ }
    };

    widgetTimerRef.current = setTimeout(checkTime, 1000);
  }, []);

  const handleTrackEnded = useCallback(() => {
    const socket = getSocket();
    socket.emit('track-ended', { roomId });
    setShowNextWidget(false);
  }, [roomId]);

  const dismissNotif = useCallback(() => {
    setNotifLeaving(true);
    setTimeout(() => {
      setSongAddedNotif(null);
      setNotifLeaving(false);
    }, 400);
  }, []);

  const showSongNotif = useCallback((notif: SongAddedNotif) => {
    setNotifLeaving(false);
    setSongAddedNotif(notif);
    if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
    notifTimerRef.current = setTimeout(() => {
      setNotifLeaving(true);
      setTimeout(() => {
        setSongAddedNotif(null);
        setNotifLeaving(false);
      }, 400);
    }, 5000);
  }, []);

  const initSocket = useCallback((nick: string, hostSecret: string) => {
    const socket = getSocket();

    // Clear duplicate listeners from previous mounts
    socket.off('connect');
    socket.off('room-joined');
    socket.off('room-update');
    socket.off('force-play');
    socket.off('toggle-car-queue');
    socket.off('song-added');
    socket.off('disconnect');
    socket.off('error');

    const doJoin = () => {
      socket.emit('join-room', { 
        roomId, 
        nickname: nick, 
        isHost: true, 
        isCarView: true, 
        hostSecret 
      });
    };

    socket.on('connect', () => {
      setConnected(true);
      doJoin();
    });

    // If already connected, join immediately
    if (socket.connected) {
      setConnected(true);
      doJoin();
    }

    socket.on('room-joined', ({ room }: { room: RoomData }) => {
      setRoom(room);
      if (room.currentIndex >= 0 && room.queue[room.currentIndex]) {
        setTimeout(() => loadVideo(room.queue[room.currentIndex].videoId), 1200);
      }
    });

    socket.on('room-update', ({ room: newRoom }: { room: RoomData }) => {
      setRoom((prev) => {
        const prevIdx = prev?.currentIndex ?? -1;
        const state = playerRef.current?.getPlayerState();
        const isIdle = state === -1 || state === 0 || state === 5; // Unstarted, Ended, or Cued

        if ((newRoom.currentIndex !== prevIdx && newRoom.currentIndex >= 0) || (isIdle && newRoom.currentIndex >= 0)) {
          setTimeout(() => {
            if (newRoom.queue[newRoom.currentIndex]) {
              loadVideo(newRoom.queue[newRoom.currentIndex].videoId);
            }
          }, 200);
        }
        return newRoom;
      });
    });

    socket.on('force-play', ({ index }: { index: number }) => {
      const r = roomRef.current;
      if (r && r.queue[index]) {
        setTimeout(() => loadVideo(r.queue[index].videoId), 100);
      }
    });

    socket.on('toggle-car-queue', ({ show }: { show: boolean }) => {
      setShowQueue(show);
    });

    socket.on('song-added', (notif: SongAddedNotif) => {
      showSongNotif(notif);
    });

    socket.on('disconnect', () => setConnected(false));
    socket.on('error', (e: { message: string }) => setError(e.message));
    socket.on('room-deleted', () => router.push('/'));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, loadVideo, showSongNotif]);

  // Initialize YouTube player
  useEffect(() => {
    const initPlayer = () => {
      if (!window.YT || !window.YT.Player) return;
      if (playerRef.current) return; // already initialized

      playerRef.current = new window.YT.Player('yt-player', {
        height: '100%',
        width: '100%',
        videoId: '',
        playerVars: {
          autoplay: 1,
          controls: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          iv_load_policy: 3,
        },
        events: {
          onReady: () => {
            playerReadyRef.current = true;
            const r = roomRef.current;
            if (r && r.currentIndex >= 0 && r.queue[r.currentIndex]) {
              loadVideo(r.queue[r.currentIndex].videoId);
            }
          },
          onStateChange: (event) => {
            if (event.data === window.YT.PlayerState.ENDED) {
              handleTrackEnded();
            }
            if (event.data === window.YT.PlayerState.PLAYING) {
              scheduleNextTrackWarning();
            }
          },
          onError: () => {
            // Auto skip to next track if video fails to play (e.g., copyright, age restriction)
            handleTrackEnded();
          },
        },
      });
    };

    if (window.YT && window.YT.Player) {
      initPlayer();
    } else {
      window.onYouTubeIframeAPIReady = initPlayer;
    }

    return () => {
      if (playerRef.current) {
        try { playerRef.current.destroy(); } catch { /* ignore */ }
        playerRef.current = null;
        playerReadyRef.current = false;
      }
    };
  }, [loadVideo, handleTrackEnded, scheduleNextTrackWarning]);

  const currentTrack = room?.queue[room.currentIndex ?? -1];

  if (error) {
    return (
      <div className={styles.errorState}>
        <div className={styles.errorIconSvg}><AlertCircle size={48} strokeWidth={1.5} /></div>
        <h2>{error}</h2>
        <button onClick={() => router.push('/')} className="btn btn-primary">
          กลับหน้าแรก
        </button>
      </div>
    );
  }

  return (
    <div className={styles.carView}>
      {/* YouTube Player */}
      <div className={styles.playerContainer}>
        <div id="yt-player" className={styles.ytPlayer} />

        {!currentTrack && (
          <div className={styles.emptyPlayer}>
            <div className={styles.emptyPlayerIconSvg}><Music size={56} strokeWidth={1.5} /></div>
            <h2>ยังไม่มีเพลงในคิว</h2>
            <p>สแกน QR หรือแชร์ลิ้งให้เพื่อนเพิ่มเพลงได้เลย</p>
            {joinUrl && (
              <div className={styles.emptyQrBlock}>
                <div className={styles.emptyQrInner}>
                  <QRCodeSVG
                    value={joinUrl}
                    size={180}
                    bgColor="transparent"
                    fgColor="#e2e8f0"
                    level="M"
                  />
                </div>
                <div className={styles.roomIdDisplay}>
                  <span className={styles.roomIdLabel}>Room ID</span>
                  <span className={styles.roomIdValue}>{roomId}</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Next Track Widget */}
      {showNextWidget && nextTrack && (
        <div className={`${styles.nextWidget} animate-slide-right`}>
          <div className={styles.nextWidgetInner}>
            <span className={styles.nextWidgetLabel} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              ถัดไป <PlaySquare size={14} />
            </span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={nextTrack.thumbnail} alt={nextTrack.title} className={styles.nextWidgetThumb} />
            <div className={styles.nextWidgetInfo}>
              <div className={styles.nextWidgetTitle}>{nextTrack.title}</div>
              <div className={styles.nextWidgetChannel}>{nextTrack.channelTitle}</div>
            </div>
          </div>
        </div>
      )}

      {/* Song Added Notification */}
      {songAddedNotif && (
        <div className={`${styles.songAddedNotif} ${notifLeaving ? styles.songAddedNotifLeaving : ''}`}>
          <div className={styles.songAddedInner}>
            <div className={styles.songAddedIcon}><Bell size={18} /></div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={songAddedNotif.thumbnail} alt={songAddedNotif.title} className={styles.songAddedThumb} />
            <div className={styles.songAddedInfo}>
              <div className={styles.songAddedBy}>{songAddedNotif.addedBy} เพิ่มเพลง</div>
              <div className={styles.songAddedTitle}>{songAddedNotif.title}</div>
            </div>
            <button className={styles.songAddedClose} onClick={dismissNotif}>
              ✕
            </button>
            {/* Progress bar countdown */}
            <div className={styles.songAddedProgress}>
              <div className={styles.songAddedProgressBar} />
            </div>
          </div>
        </div>
      )}

      {/* Top Bar */}
      <div className={styles.topBar}>
        <div className={styles.roomInfo}>
          <span className={styles.roomName}>{room?.name ?? 'กำลังโหลด...'}</span>
          <span className={`badge badge-green ${styles.liveBadge}`}>
            <span className={styles.liveDot} />
            LIVE
          </span>
        </div>
        <div className={styles.topBarActions}>
          <div className={`${styles.connectionStatus} ${connected ? styles.connected : styles.disconnected}`}>
            {connected ? '● เชื่อมต่อแล้ว' : '○ กำลังเชื่อมต่อ...'}
          </div>
          {/* QR Toggle Button */}
          <button
            className={`btn btn-ghost btn-sm ${styles.queueToggle}`}
            onClick={() => setShowQR((v) => !v)}
            style={{ display: 'flex', gap: '6px', alignItems: 'center' }}
            title="แสดง QR Code"
          >
            <QrCode size={16} />
          </button>
          <button
            id="toggle-queue-btn"
            className={`btn btn-ghost btn-sm ${styles.queueToggle}`}
            onClick={() => setShowQueue((v) => !v)}
            style={{ display: 'flex', gap: '6px', alignItems: 'center' }}
          >
            {showQueue ? <EyeOff size={16} /> : <Eye size={16} />}
            {showQueue ? 'ซ่อนคิว' : 'แสดงคิว'}
          </button>
        </div>
      </div>

      {/* QR Code Overlay */}
      {showQR && joinUrl && (
        <div className={styles.qrOverlay} onClick={() => setShowQR(false)}>
          <div className={styles.qrOverlayBox} onClick={(e) => e.stopPropagation()}>
            <div className={styles.qrOverlayTitle} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <QrCode size={20} /> เข้าร่วมห้อง
            </div>
            <div className={styles.qrOverlayCode}>
              <QRCodeSVG
                value={joinUrl}
                size={220}
                bgColor="transparent"
                fgColor="#e2e8f0"
                level="M"
              />
            </div>
            <div className={styles.qrOverlayId}>{roomId}</div>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => navigator.clipboard.writeText(joinUrl)}
              style={{ display: 'flex', gap: '6px', alignItems: 'center' }}
            >
              <Copy size={14} /> คัดลอกลิ้ง
            </button>
            <button className={styles.qrOverlayClose} onClick={() => setShowQR(false)}>ปิด</button>
          </div>
        </div>
      )}

      {/* Queue Sidebar */}
      <div className={`${styles.queueSidebar} ${showQueue ? styles.queueVisible : ''}`}>
        <div className={styles.queueHeader}>
          <h3 style={{ display: 'flex', gap: '8px', alignItems: 'center' }}><ListVideo size={18} /> คิวเพลง</h3>
          <span className={styles.queueCount}>{room?.queue.length ?? 0} เพลง</span>
        </div>

        <div className={styles.queueList}>
          {(room?.queue.length ?? 0) === 0 ? (
            <div className={styles.emptyQueue}>
              <Headphones size={32} strokeWidth={1.5} className="text-muted" />
              <p>ยังไม่มีเพลง</p>
              {/* QR in sidebar empty state */}
              {joinUrl && (
                <div className={styles.sidebarQr}>
                  <QRCodeSVG
                    value={joinUrl}
                    size={120}
                    bgColor="transparent"
                    fgColor="rgba(255,255,255,0.7)"
                    level="M"
                  />
                  <p style={{ fontSize: '11px', marginTop: '8px', color: 'rgba(255,255,255,0.4)' }}>สแกนเพื่อเพิ่มเพลง</p>
                </div>
              )}
            </div>
          ) : (
            room?.queue.map((item, idx) => (
              <div
                key={item.id}
                className={`${styles.queueItem} ${idx === room.currentIndex ? styles.queueItemActive : ''} ${idx < room.currentIndex ? styles.queueItemPlayed : ''}`}
              >
                {idx === room.currentIndex ? (
                  <div className="visualizer">
                    {[1, 2, 3, 4, 5].map((n) => <div key={n} className="visualizer-bar" />)}
                  </div>
                ) : (
                  <span className={styles.queueNum}>{idx + 1}</span>
                )}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.thumbnail} alt={item.title} className={styles.queueThumb} />
                <div className={styles.queueItemInfo}>
                  <div className={styles.queueItemTitle}>{item.title}</div>
                  <div className={styles.queueItemMeta}>
                    <span>{item.addedBy}</span>
                    {item.duration && <span>· {item.duration}</span>}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Room ID Share */}
        <div className={styles.shareBox}>
          <div className={styles.shareLabel}>แชร์ Room ID</div>
          <div className={styles.shareId}>{roomId}</div>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              if (joinUrl) navigator.clipboard.writeText(joinUrl);
            }}
            style={{ display: 'flex', gap: '6px', alignItems: 'center' }}
          >
            <Copy size={14} /> คัดลอกลิ้ง
          </button>
        </div>
      </div>

      {/* Members Count */}
      <div className={styles.membersCount} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
        <Users size={16} /> {room?.members.length ?? 0} คนในห้อง
      </div>
    </div>
  );
}
