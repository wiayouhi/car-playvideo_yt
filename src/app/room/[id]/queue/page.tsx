'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { getSocket } from '@/lib/socket';
import { QRCodeSVG } from 'qrcode.react';
import { 
  Crown, PlaySquare, ListVideo, Search, Users, Headphones, 
  Trash2, SkipForward, X, Plus, Copy, MonitorOff, MonitorPlay, 
  Check, Loader2, Music, User, Lightbulb, QrCode, Shield, Play, AlertTriangle, Wand2, Database
} from 'lucide-react';
import styles from './queue.module.css';

interface QueueItem {
  id: string;
  videoId: string;
  title: string;
  thumbnail: string;
  duration: string;
  channelTitle: string;
  addedBy: string;
}

interface Member {
  socketId: string;
  nickname: string;
  isHost: boolean;
  isMod?: boolean;
}

interface RoomData {
  roomId: string;
  name: string;
  hostNickname: string;
  queue: QueueItem[];
  currentIndex: number;
  isPlaying: boolean;
  autoPlay: boolean;
  members: Member[];
}

interface SearchResult {
  videoId: string;
  title: string;
  thumbnail: string;
  channelTitle: string;
  duration: string;
}

interface SystemQuota {
  db: { usedMB: number; maxMB: number; percentage: number };
  youtube: { used: number; max: number; percentage: number };
}

type Tab = 'nowplaying' | 'queue' | 'search' | 'members';

export default function QueueViewPage() {
  const params = useParams();
  const router = useRouter();
  const roomId = (params?.id ?? '') as string;

  const [room, setRoom] = useState<RoomData | null>(null);
  const [nickname, setNickname] = useState('');
  const [isHost, setIsHost] = useState(false);
  const [isMod, setIsMod] = useState(false);
  const [connected, setConnected] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>('nowplaying');
  
  const [systemQuota, setSystemQuota] = useState<SystemQuota | null>(null);

  // Host control state
  const [carQueueVisible, setCarQueueVisible] = useState(true);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');

  // Animation state
  const [removingId, setRemovingId] = useState<string | null>(null);

  // Toast
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);

  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  }, []);

  useEffect(() => {
    if (isHost && activeTab === 'members') {
      const fetchQuota = async () => {
        try {
          const res = await fetch('/api/system/quota');
          if (res.ok) {
            const data = await res.json();
            setSystemQuota(data);
          }
        } catch (err) {
          console.error('Failed to fetch quota', err);
        }
      };
      fetchQuota();
    }
  }, [isHost, activeTab]);

  useEffect(() => {
    const session = localStorage.getItem(`room_${roomId}`);
    if (!session) {
      router.push(`/join?id=${roomId}`);
      return;
    }
    const { nickname: nick, isHost: host, hostSecret } = JSON.parse(session);
    setNickname(nick);
    setIsHost(host);
    initSocket(nick, host, hostSecret || '');
  }, [roomId]);

  const initSocket = useCallback((nick: string, host: boolean, hostSecret: string) => {
    const socket = getSocket();

    // Remove duplicate listeners from previous mounts
    socket.off('connect');
    socket.off('room-joined');
    socket.off('room-update');
    socket.off('host-transferred');
    socket.off('toggle-car-queue');
    socket.off('room-deleted');
    socket.off('disconnect');
    socket.off('error');

    const doJoin = () => {
      socket.emit('join-room', { roomId, nickname: nick, isHost: host, isCarView: false, hostSecret });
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
      const member = room.members.find((m) => m.nickname === nick);
      if (member) {
        setIsHost(member.isHost || room.hostNickname === nick);
        setIsMod(member.isMod || false);
      }
    });

    socket.on('room-update', ({ room }: { room: RoomData }) => {
      setRoom(room);
      const member = room.members.find((m) => m.nickname === nick);
      if (member) {
        setIsHost(member.isHost || room.hostNickname === nick);
        setIsMod(member.isMod || false);
      }
    });

    socket.on('room-deleted', () => {
      router.push('/');
    });

    socket.on('host-transferred', ({ newHost }: { newHost: string }) => {
      if (newHost === nick) {
        setIsHost(true);
        showToast('คุณได้รับสิทธิ์หัวห้องแล้ว!', 'success');
      } else {
        showToast(`ส่งสิทธิ์หัวห้องให้ ${newHost} แล้ว`, 'info');
      }
    });

    // Sync toggle state from server
    socket.on('toggle-car-queue', ({ show }: { show: boolean }) => {
      setCarQueueVisible(show);
    });

    socket.on('disconnect', () => setConnected(false));
    socket.on('error', (e: { message: string }) => showToast(e.message, 'error'));
  }, [roomId, showToast]);

  // Search
  const handleSearch = useCallback(async (q: string) => {
    if (!q.trim()) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    setSearchError('');
    try {
      const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (data.error && !data.results?.length) {
        setSearchError(data.error);
      }
      setSearchResults(data.results || []);
    } catch {
      setSearchError('ค้นหาไม่สำเร็จ');
    } finally {
      setSearching(false);
    }
  }, []);

  const handleSearchInput = (val: string) => {
    setSearchQuery(val);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    searchTimeoutRef.current = setTimeout(() => handleSearch(val), 600);
  };

  const addToQueue = useCallback((item: SearchResult) => {
    const socket = getSocket();
    socket.emit('add-to-queue', {
      roomId,
      item: { ...item, addedBy: nickname },
    });
    showToast(`เพิ่ม "${item.title.slice(0, 30)}..." เข้าคิวแล้ว`, 'success');
  }, [roomId, nickname, showToast]);

  const removeFromQueue = useCallback((itemId: string) => {
    const socket = getSocket();
    socket.emit('remove-from-queue', { roomId, itemId, requester: nickname });
  }, [roomId, nickname]);



  const toggleAutoplay = useCallback(() => {
    if (!room) return;
    const socket = getSocket();
    socket.emit('toggle-autoplay', {
      roomId,
      requester: nickname,
      autoPlay: !room.autoPlay,
    });
  }, [roomId, nickname, room]);

  const skipTrack = useCallback(() => {
    const socket = getSocket();
    socket.emit('skip-track', { roomId, requester: nickname });
    showToast('ข้ามเพลงแล้ว', 'info');
  }, [roomId, nickname, showToast]);

  const transferHost = useCallback((newHostNickname: string) => {
    const socket = getSocket();
    socket.emit('transfer-host', { roomId, newHostNickname, requester: nickname });
  }, [roomId, nickname]);

  const toggleCarQueue = useCallback(() => {
    const socket = getSocket();
    const newState = !carQueueVisible;
    socket.emit('toggle-car-queue', { roomId, requester: nickname, show: newState });
    setCarQueueVisible(newState);
    showToast(`หน้าจอรถ: ${newState ? 'แสดงคิว' : 'ซ่อนคิว'}`, 'success');
  }, [roomId, nickname, carQueueVisible, showToast]);

  const currentTrack = room?.queue[room.currentIndex ?? -1];
  const nextTracks = room?.queue.slice((room.currentIndex ?? -1) + 1) || [];

  return (
    <div className={styles.queueView}>
      {/* Header */}
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          <div className={styles.headerTitle}>
            <span className={styles.headerRoomName}>{room?.name || 'Loading...'}</span>
            {isHost && <span className="badge badge-purple" style={{ display: 'flex', gap: '4px', alignItems: 'center' }}><Crown size={12} /> Host</span>}
          </div>
          <div className={`${styles.connectionDot} ${connected ? styles.connectedDot : styles.disconnectedDot}`} />
        </div>
        <div className={styles.headerRight}>
          <span className={styles.nicknameTag}>@{nickname}</span>
        </div>
      </div>

      {/* Now Playing Mini Bar (always visible) */}
      {currentTrack && (
        <div className={`${styles.nowPlayingBar} ${activeTab !== 'nowplaying' ? styles.miniBar : ''}`}>
          <img src={currentTrack.thumbnail} alt={currentTrack.title} className={styles.npBarThumb} />
          <div className={styles.npBarInfo}>
            <div className={styles.npBarTitle}>{currentTrack.title}</div>
            <div className={styles.npBarChannel}>{currentTrack.channelTitle}</div>
          </div>
          <div className="visualizer" style={{ flexShrink: 0 }}>
            {[1, 2, 3, 4, 5].map((n) => <div key={n} className="visualizer-bar" />)}
          </div>
          {isHost && (
            <button
              id="skip-btn"
              className={`btn btn-ghost btn-sm ${styles.skipBtn}`}
              onClick={skipTrack}
              title="ข้ามเพลง"
            >
              <SkipForward size={18} />
            </button>
          )}
        </div>
      )}

      {/* Tab Navigation */}
      <div className={styles.tabs}>
        <button
          className={`${styles.tab} ${activeTab === 'nowplaying' ? styles.tabActive : ''}`}
          onClick={() => setActiveTab('nowplaying')}
          style={{ display: 'flex', gap: '6px', alignItems: 'center' }}
        >
          <PlaySquare size={16} /> กำลังเล่น
        </button>
        <button
          className={`${styles.tab} ${activeTab === 'queue' ? styles.tabActive : ''}`}
          onClick={() => setActiveTab('queue')}
          style={{ display: 'flex', gap: '6px', alignItems: 'center' }}
        >
          <ListVideo size={16} /> คิว ({room?.queue.length || 0})
        </button>
        <button
          className={`${styles.tab} ${activeTab === 'search' ? styles.tabActive : ''}`}
          onClick={() => setActiveTab('search')}
          style={{ display: 'flex', gap: '6px', alignItems: 'center' }}
        >
          <Search size={16} /> ค้นหา
        </button>
        <button
          className={`${styles.tab} ${activeTab === 'members' ? styles.tabActive : ''}`}
          onClick={() => setActiveTab('members')}
          style={{ display: 'flex', gap: '6px', alignItems: 'center' }}
        >
          <Users size={16} /> ({room?.members.length || 0})
        </button>
      </div>

      {/* Tab Content */}
      <div className={styles.tabContent}>
        {/* NOW PLAYING TAB */}
        {activeTab === 'nowplaying' && (
          <div className={`${styles.tabPane} animate-fade-in`}>
            {currentTrack ? (
              <div className={styles.nowPlayingFull}>
                <div className={styles.npThumbWrap}>
                  <img src={currentTrack.thumbnail} alt={currentTrack.title} className={styles.npFullThumb} />
                  <div className={styles.npThumbGlow} />
                </div>
                <h2 className={styles.npFullTitle}>{currentTrack.title}</h2>
                <p className={styles.npFullChannel}>{currentTrack.channelTitle}</p>
                <div className={styles.npAddedBy} style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                  <User size={14} /> เพิ่มโดย <strong>{currentTrack.addedBy}</strong>
                </div>
                
                {/* Host Screen Controls */}
                {isHost && (
                  <div className={styles.hostControls} style={{ marginTop: '16px' }}>
                    <button id="host-skip-btn" className="btn btn-ghost" onClick={skipTrack} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      <SkipForward size={16} /> ข้ามเพลงนี้
                    </button>
                    <button
                      className="btn btn-ghost"
                      onClick={toggleCarQueue}
                      style={{ display: 'flex', gap: '6px', alignItems: 'center' }}
                    >
                      {carQueueVisible ? <MonitorOff size={16} /> : <MonitorPlay size={16} />}
                      {carQueueVisible ? 'ซ่อนคิวจอรถ' : 'แสดงคิวจอรถ'}
                    </button>
                    <button
                      id="host-remove-btn"
                      className="btn btn-danger"
                      onClick={() => removeFromQueue(currentTrack.id)}
                      style={{ display: 'flex', gap: '6px', alignItems: 'center', width: '100%', justifyContent: 'center', marginTop: '8px' }}
                    >
                      <Trash2 size={16} /> ลบออกจากคิว
                    </button>
                  </div>
                )}

                {nextTracks[0] && (
                  <div className={styles.upNext}>
                    <div className={styles.upNextLabel}>ถัดไป</div>
                    <div className={styles.upNextItem}>
                      <img src={nextTracks[0].thumbnail} alt={nextTracks[0].title} className={styles.upNextThumb} />
                      <div className={styles.upNextInfo}>
                        <div className={styles.upNextTitle}>{nextTracks[0].title}</div>
                        <div className={styles.upNextChannel}>{nextTracks[0].channelTitle}</div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className={styles.emptyState}>
                <div className={styles.emptyIconSvg}><Headphones size={48} strokeWidth={1.5} /></div>
                <h3>ยังไม่มีเพลงที่กำลังเล่น</h3>
                <p>ไปที่แท็บค้นหาเพื่อเพิ่มเพลงได้เลย!</p>
                <button className="btn btn-primary" onClick={() => setActiveTab('search')} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <Search size={18} /> ค้นหาเพลง
                </button>
              </div>
            )}
          </div>
        )}

        {/* QUEUE TAB */}
        {activeTab === 'queue' && (
          <div className={`${styles.tabPane} animate-fade-in`}>
            {(() => {
              const allTracks = room?.queue ?? [];
              const currentIdx = room?.currentIndex ?? -1;

              return (
                <>
                  {allTracks.length === 0 ? (
                    <div className={styles.emptyState}>
                      <div className={styles.emptyIconSvg}><Music size={48} strokeWidth={1.5} /></div>
                      <h3>ไม่มีเพลงในคิว</h3>
                      <p>เพิ่มเพลงจากแท็บค้นหา</p>
                      <button className="btn btn-primary" onClick={() => setActiveTab('search')} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <Search size={18} /> ค้นหาเพลง
                      </button>
                    </div>
                  ) : (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', padding: '0 4px' }}>
                        <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                          คิวทั้งหมด ({allTracks.length} เพลง)
                        </span>
                        {currentIdx >= 0 && (
                          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                            เล่นไปแล้ว {currentIdx} เพลง
                          </span>
                        )}
                      </div>
                      <div className={`${styles.queueList} stagger`}>
                        {allTracks.map((item, idx) => {
                          const isPlayed = idx < currentIdx;
                          const isCurrent = idx === currentIdx;
                          return (
                            <div
                              key={item.id}
                              className={`glass-card ${styles.queueCard} animate-slide-down-in ${removingId === item.id ? 'animate-swipe-out' : ''} ${isPlayed ? styles.queueCardPlayed : ''} ${isCurrent ? styles.queueCardActive : ''}`}
                            >
                              <div className={styles.queueCardLeft}>
                                <span className={styles.queueCardNum}>#{idx + 1}</span>
                                <img src={item.thumbnail} alt={item.title} className={styles.queueCardThumb} />
                                <div className={styles.queueCardInfo}>
                                  <div className={styles.queueCardTitle}>{item.title}</div>
                                  <div className={styles.queueCardMeta} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                    <span style={{ display: 'flex', alignItems: 'center', gap: '2px' }}><User size={10} /> {item.addedBy}</span>
                                    {item.duration && <span>· {item.duration}</span>}
                                    {isCurrent && <span style={{ color: 'var(--accent-primary)' }}>· กำลังเล่น</span>}
                                    {isPlayed && <span>· เล่นแล้ว</span>}
                                  </div>
                                </div>
                              </div>
                              <div style={{ display: 'flex', gap: '8px' }}>
                                {(isHost || isMod) && !isCurrent && (
                                  <button
                                    className="btn btn-primary btn-sm btn-icon"
                                    onClick={() => {
                                      const socket = getSocket();
                                      socket.emit('jump-to-track', { roomId, requester: nickname, index: idx });
                                    }}
                                    title="เล่นทันที"
                                  >
                                    <Play size={14} />
                                  </button>
                                )}
                                {(isHost || isMod) && (
                                  <button
                                    id={`remove-${item.id}`}
                                    className="btn btn-danger btn-sm btn-icon"
                                    onClick={() => {
                                      setRemovingId(item.id);
                                      setTimeout(() => {
                                        removeFromQueue(item.id);
                                        setRemovingId(null);
                                      }, 400);
                                    }}
                                    title="ลบ"
                                    disabled={removingId === item.id}
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </>
              );
            })()}
          </div>
        )}

        {/* SEARCH TAB */}
        {activeTab === 'search' && (
          <div className={`${styles.tabPane} animate-fade-in`}>
            <div className={styles.searchBox}>
              <div className={styles.searchInputWrap}>
                <span className={styles.searchIconSvg}><Search size={16} /></span>
                <input
                  id="search-input"
                  className={`input ${styles.searchInput}`}
                  type="text"
                  placeholder="ชื่อเพลง หรือวาง YouTube URL"
                  value={searchQuery}
                  onChange={(e) => handleSearchInput(e.target.value)}
                  autoFocus
                />
                {searching && <Loader2 size={16} className="animate-spin text-muted" />}
                {searchQuery && !searching && (
                  <button
                    className={styles.clearBtn}
                    onClick={() => { setSearchQuery(''); setSearchResults([]); }}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            </div>

            {searchError && (
              <div className={styles.searchError}>{searchError}</div>
            )}

            {searchResults.length === 0 && !searching && !searchError && (
              <div className={styles.searchHint}>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginBottom: '8px' }}>
                  <Lightbulb size={16} color="var(--accent-primary)" /> <strong>เคล็ดลับ:</strong>
                </div>
                <div>พิมพ์ชื่อเพลงเพื่อค้นหา หรือวาง URL YouTube เพื่อเพิ่มโดยตรง</div>
                <div className={styles.exampleUrl}>เช่น: https://youtube.com/watch?v=...</div>
              </div>
            )}

            <div className={`${styles.searchResults} stagger`}>
              {searchResults.map((result) => (
                <div key={result.videoId} className={`glass-card ${styles.searchCard}`}>
                  <img src={result.thumbnail} alt={result.title} className={styles.searchThumb} />
                  <div className={styles.searchCardInfo}>
                    <div className={styles.searchCardTitle}>{result.title}</div>
                    <div className={styles.searchCardMeta}>
                      {result.channelTitle && <span>{result.channelTitle}</span>}
                      {result.duration && <span> · {result.duration}</span>}
                    </div>
                  </div>
                  <button
                    id={`add-${result.videoId}`}
                    className={`btn btn-primary btn-sm ${styles.addBtn}`}
                    onClick={() => addToQueue(result)}
                  >
                    <Plus size={18} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* MEMBERS TAB */}
        {activeTab === 'members' && (
          <div className={`${styles.tabPane} animate-fade-in`}>
            
            {/* Host Screen Control in Members Tab */}
            {isHost && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginBottom: '24px' }}>
                <div className={`glass-card ${styles.roomInfoCard}`}>
                  <h3 style={{ display: 'flex', gap: '8px', alignItems: 'center' }}><MonitorPlay size={18} /> ควบคุมหน้าจอรถ</h3>
                  <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '12px' }}>
                    สั่งเปิดปิดแถบคิวเพลงที่แสดงอยู่บนหน้าจอในรถ
                  </p>
                  <button
                    className={`btn ${carQueueVisible ? 'btn-ghost' : 'btn-primary'}`}
                    onClick={toggleCarQueue}
                    style={{ display: 'flex', gap: '8px', alignItems: 'center', width: '100%', justifyContent: 'center' }}
                  >
                    {carQueueVisible ? <MonitorOff size={16} /> : <MonitorPlay size={16} />}
                    {carQueueVisible ? 'ซ่อนคิวบนจอรถ' : 'แสดงคิวบนจอรถ'}
                  </button>
                </div>

                <div className={`glass-card ${styles.roomInfoCard}`}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <h3 style={{ display: 'flex', gap: '8px', alignItems: 'center', margin: 0 }}><Wand2 size={18} /> เล่นอัตโนมัติ</h3>
                    <div className="badge badge-purple">Host Only</div>
                  </div>
                  <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '12px' }}>
                    ระบบจะสุ่มเลือกเพลงที่คล้ายกันมาเล่นให้โดยอัตโนมัติเมื่อคิวเพลงว่าง
                  </p>
                  <button
                    className={`btn ${room?.autoPlay ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={toggleAutoplay}
                    style={{ display: 'flex', gap: '8px', alignItems: 'center', width: '100%', justifyContent: 'center' }}
                  >
                    <Wand2 size={16} />
                    {room?.autoPlay ? 'เปิดโหมดอัตโนมัติอยู่' : 'ปิดโหมดอัตโนมัติอยู่'}
                  </button>
                </div>

                <div className={`glass-card ${styles.roomInfoCard}`}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <h3 style={{ display: 'flex', gap: '8px', alignItems: 'center', margin: 0 }}><Database size={18} /> สถานะระบบ (System Status)</h3>
                    <div className="badge badge-purple">Host Only</div>
                  </div>
                  
                  {systemQuota ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '4px' }}>
                          <span style={{ display: 'flex', gap: '4px', alignItems: 'center' }}><PlaySquare size={14} color="#ef4444" /> YouTube API Quota</span>
                          <span>{systemQuota.youtube.used.toLocaleString()} / {systemQuota.youtube.max.toLocaleString()}</span>
                        </div>
                        <div style={{ width: '100%', height: '6px', background: 'rgba(255,255,255,0.1)', borderRadius: '4px', overflow: 'hidden' }}>
                          <div style={{ width: `${systemQuota.youtube.percentage}%`, height: '100%', background: systemQuota.youtube.percentage > 80 ? '#ef4444' : '#3b82f6' }} />
                        </div>
                      </div>

                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '4px' }}>
                          <span style={{ display: 'flex', gap: '4px', alignItems: 'center' }}><Database size={14} color="#22c55e" /> Database Storage (MongoDB)</span>
                          <span>{systemQuota.db.usedMB} MB / {systemQuota.db.maxMB} MB</span>
                        </div>
                        <div style={{ width: '100%', height: '6px', background: 'rgba(255,255,255,0.1)', borderRadius: '4px', overflow: 'hidden' }}>
                          <div style={{ width: `${systemQuota.db.percentage}%`, height: '100%', background: systemQuota.db.percentage > 80 ? '#ef4444' : '#22c55e' }} />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', justifyContent: 'center', padding: '12px' }}>
                      <Loader2 size={16} className="animate-spin text-muted" />
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className={styles.membersList}>
              {room?.members.map((member) => (
                <div key={member.socketId} className={`glass-card ${styles.memberCard}`}>
                  <div className={styles.memberAvatar}>
                    {member.nickname.charAt(0).toUpperCase()}
                  </div>
                  <div className={styles.memberInfo}>
                    <div className={styles.memberName}>{member.nickname}</div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      {member.nickname === room.hostNickname && (
                        <span className="badge badge-purple" style={{ display: 'inline-flex', gap: '4px', alignItems: 'center', width: 'fit-content' }}>
                          <Crown size={10} /> Host
                        </span>
                      )}
                      {member.isMod && member.nickname !== room.hostNickname && (
                        <span className="badge badge-green" style={{ display: 'inline-flex', gap: '4px', alignItems: 'center', width: 'fit-content' }}>
                          <Shield size={10} /> Mod
                        </span>
                      )}
                    </div>
                  </div>
                  
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {isHost && member.nickname !== nickname && (
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          const socket = getSocket();
                          socket.emit('toggle-mod', { roomId, requester: nickname, targetNickname: member.nickname });
                        }}
                        style={{ display: 'flex', gap: '4px', alignItems: 'center' }}
                      >
                        <Shield size={14} /> {member.isMod ? 'ปลด Mod' : 'ตั้ง Mod'}
                      </button>
                    )}
                    {isHost && member.nickname !== nickname && (
                      <button
                        id={`transfer-host-${member.nickname}`}
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          if (confirm(`ส่งสิทธิ์หัวห้องให้ ${member.nickname}?`)) {
                            transferHost(member.nickname);
                          }
                        }}
                        style={{ display: 'flex', gap: '4px', alignItems: 'center' }}
                      >
                        <Crown size={14} /> ส่งสิทธิ์
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Room Info */}
            <div className={`glass-card ${styles.roomInfoCard}`}>
              <h3>ข้อมูลห้อง</h3>
              <div className={styles.roomInfoRow}>
                <span>Room ID</span>
                <span className={styles.roomInfoVal}>{roomId}</span>
              </div>
              <div className={styles.roomInfoRow}>
                <span>หัวห้อง</span>
                <span className={styles.roomInfoVal} style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                  <Crown size={14} /> {room?.hostNickname}
                </span>
              </div>
              <div className={styles.roomInfoRow}>
                <span>เพลงในคิว</span>
                <span className={styles.roomInfoVal}>{room?.queue.length || 0}</span>
              </div>
              
              {/* QR Code */}
              <div className={styles.qrSection}>
                <div className={styles.qrLabel} style={{ display: 'flex', gap: '6px', alignItems: 'center', marginBottom: '12px' }}>
                  <QrCode size={16} /> สแกนเพื่อเข้าห้อง
                </div>
                <div className={styles.qrWrapper}>
                  <QRCodeSVG
                    value={typeof window !== 'undefined' ? `${window.location.origin}/join?id=${roomId}` : `http://localhost:3000/join?id=${roomId}`}
                    size={160}
                    bgColor="transparent"
                    fgColor="#e2e8f0"
                    level="M"
                    style={{ borderRadius: '8px' }}
                  />
                </div>
              </div>

              <button
                className="btn btn-ghost btn-sm"
                style={{ marginTop: '12px', width: '100%', display: 'flex', gap: '8px', justifyContent: 'center' }}
                onClick={() => navigator.clipboard.writeText(`${window.location.origin}/join?id=${roomId}`)}
              >
                <Copy size={16} /> คัดลอกลิ้งเชิญ
              </button>

              {isHost && (
                <button
                  className="btn btn-danger btn-sm"
                  style={{ marginTop: '12px', width: '100%', display: 'flex', gap: '8px', justifyContent: 'center' }}
                  onClick={() => {
                    if (confirm('คุณแน่ใจหรือไม่ว่าต้องการปิดห้องนี้? ทุกคนจะถูกเตะออกและข้อมูลจะหายไป')) {
                      const socket = getSocket();
                      socket.emit('delete-room', { roomId, requester: nickname });
                    }
                  }}
                >
                  <AlertTriangle size={16} /> ลบห้องทิ้ง
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Toast */}
      {toast && (
        <div className={`toast toast-${toast.type}`} style={{ position: 'fixed', bottom: '80px', left: '50%', transform: 'translateX(-50%)', zIndex: 9999 }}>
          {toast.msg}
        </div>
      )}
    </div>
  );
}
