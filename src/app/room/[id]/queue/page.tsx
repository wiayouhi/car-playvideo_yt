'use client';

import { CoverTheme, DockOnScroll } from '@/components/CoverFx';
import { QuickPicks } from '@/components/QuickPicks';
import { StandbyHero } from '@/components/StandbyHero';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { MY_CATEGORIES, isFrequent, myFeed, recordPlayed, tasteSeeds } from '@/lib/played';
import GoogleShelves from '@/components/GoogleShelves';
import { LoadMore, PullRefresh } from '@/components/Scroll';
import AdminBreak from '@/components/AdminBreak';
import BreakComposer from '@/components/BreakComposer';
import NowPlaying from '@/components/NowPlaying';
import SearchOverlay from '@/components/SearchOverlay';
import VoteBurst from '@/components/VoteBurst';
import VoteSettingsCard from '@/components/VoteSettingsCard';
import QueueTools from '@/components/QueueTools';
import SongRequests, { type RequestVoting, type SongRequestSummary } from '@/components/SongRequests';
import { clampVotePercent, getVoteThreshold, normalizeVoteMode, type VoteMode } from '@/lib/roomVote';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { signIn, useSession } from 'next-auth/react';
import {
  ArrowLeft,
  Cast,
  Check,
  Crown,
  Flame,
  ListMusic,
  ListPlus,
  Monitor,
  MonitorOff,
  MonitorPlay,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Shield,
  SkipForward,
  Trash2,
  Users,
  Vote,
  Wand2,
  X,
} from 'lucide-react';
import { ensureSocketEndpoint, getSocket } from '@/lib/socket';
import {
  addRecentSearch,
  getLastFeedCategory,
  getRecentSearches,
  getRoomSession,
  getUserSession,
  saveLastFeedCategory,
  saveRoomSession,
} from '@/lib/cookies';
import { MdSwitch, MdTextField } from '@/components/MaterialWrappers';
import { PortalLoader } from '@/components/PortalLoader';
import { ShareSheet } from '@/components/ShareSheet';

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

interface DisplayInfo {
  socketId: string;
  displayNumber: number;
  label: string;
}

interface RoomData {
  roomId: string;
  name: string;
  hostNickname: string;
  queue: QueueItem[];
  pendingRequests?: SongRequestSummary[];
  skipVotes?: string[];
  currentIndex: number;
  isPlaying: boolean;
  voteEnabled?: boolean;
  voteMode?: VoteMode;
  votePercent?: number;
  breakAllowMemberPosts?: boolean;
  autoPlay: boolean;
  lockQueue?: boolean;
  standbyMode?: boolean;
  standbyMessage?: string;
  members: Member[];
  displays?: DisplayInfo[];
}

function parseDurationSec(dur?: string): number {
  if (!dur) return 210; // default ~3:30 estimate
  const parts = dur.split(':').map((n) => parseInt(n, 10)).filter((n) => !Number.isNaN(n));
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 210;
}

function formatWaitTime(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return `${hrs} ชม. ${rem} นาที`;
  }
  return `~${mins} นาที`;
}

interface VideoItem {
  videoId: string;
  title: string;
  thumbnail: string;
  channelTitle: string;
  duration: string;
}

type Tab = 'feed' | 'now' | 'queue' | 'playlist' | 'admin';
const REACTION_EMOJIS = ['❤️', '🔥', '😂', '👏', '🎉', '🥰', '🎵', '😎'];

const goTab = (update: () => void) => {
  const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (d.startViewTransition) d.startViewTransition(() => flushSync(update));
  else update();
};

export default function QueueRoomPage() {
  const params = useParams();
  const router = useRouter();
  const roomId = String(params?.id || '').toUpperCase();

  const [room, setRoom] = useState<RoomData | null>(null);
  const [nickname, setNickname] = useState('');
  const [hostSecret, setHostSecret] = useState('');
  useEffect(() => {
    const count: Record<string, number> = {};
    (room?.queue || []).forEach((t: { channelTitle?: string }) => { if (t.channelTitle) count[t.channelTitle] = (count[t.channelTitle] || 0) + 1; });
    const top = Object.keys(count).sort((a, b) => count[b] - count[a]).slice(0, 4);
    if (top.length) localStorage.setItem('taste', top.join('|'));
  }, [room?.queue]);
  const [avatarColor, setAvatarColor] = useState('#ff0033');
  const [isHost, setIsHost] = useState(false);
  const [isMod, setIsMod] = useState(false);
  const [connected, setConnected] = useState(false);
  const [mySocketId, setMySocketId] = useState('');
  const [initialLoading, setInitialLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<Tab>('feed');
  const [searchOpen, setSearchOpen] = useState(false);
  const swipeX = useRef<[number, number] | null>(null);
  const [carQueueVisible, setCarQueueVisible] = useState(true);
  const [shareOpen, setShareOpen] = useState(false);
  const [joinUrl, setJoinUrl] = useState('');

  // Feed + Integrated Search
  const [feedCategory, setFeedCategory] = useState('energize');
  const [feedCategories, setFeedCategories] = useState<{ id: string; label: string }[]>([
    { id: 'energize', label: 'กระปรี้กระเปร่า' },
    { id: 'relax', label: 'ผ่อนคลาย' },
    { id: 'feelgood', label: 'รู้สึกดี' },
    { id: 'workout', label: 'ออกกำลังกาย' },
    { id: 'drive', label: 'ขับรถ' },
    { id: 'focus', label: 'โฟกัส' },
  ]);
  const [feedItems, setFeedItems] = useState<VideoItem[]>([]);
  const [feedLoading, setFeedLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<VideoItem[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [addedIds, setAddedIds] = useState<Record<string, boolean>>({});
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suggestTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [standbyDraft, setStandbyDraft] = useState('แวะพักสักครู่ เดี๋ยวกลับมาฟังกันต่อ');

  // YouTube Playlist Sync (Per-User Google OAuth + optional URL)
  const { data: nextAuthSession } = useSession();
  const [myPlaylists, setMyPlaylists] = useState<{ id: string; title: string; itemCount: number; thumbnail: string }[]>([]);
  const [myPlaylistsLoading, setMyPlaylistsLoading] = useState(false);
  const [myPlaylistsError, setMyPlaylistsError] = useState('');
  const [requiresGoogle, setRequiresGoogle] = useState(false);
  const [playlistUrl, setPlaylistUrl] = useState('');
  const [playlistLoading, setPlaylistLoading] = useState(false);
  const [playlistPreview, setPlaylistPreview] = useState<{ title: string; count: number; items: VideoItem[]; single?: boolean } | null>(null);
  const [playlistError, setPlaylistError] = useState('');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [filter, setFilter] = useState('');
  useEffect(() => {
    setFilter('');
    setPicked(new Set((playlistPreview?.items || []).flatMap((t, i) => (isFrequent(t.videoId) ? [i] : []))));
  }, [playlistPreview]);

  // Toast
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ msg, type });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  const fetchFeed = useCallback(async (cat: string, refresh = false) => {
    setFeedLoading(true);
    if (cat.startsWith('my-')) {
      setFeedItems(myFeed<VideoItem>(cat));
      setFeedLoading(false);
      return;
    }
    try {
      const recent = getRecentSearches();
      const seed = recent[0] || '';
      const params = new URLSearchParams({
        category: cat,
        limit: '24',
      });
      if (refresh) params.set('refresh', '1');
      if (seed) params.set('seed', seed);
      const taste = localStorage.getItem('taste');
      if (taste) params.set('seed', taste);
      params.set('limit', '60');
      const seeds = tasteSeeds(recent);
      if (seeds.length) params.set('seed', seeds.join('|'));
      const res = await fetch(`/api/youtube/feed?${params.toString()}`);
      const data = await res.json();
      if (data.categories?.length) setFeedCategories(data.categories);
      setFeedItems(data.items || []);
    } catch {
      // ignore
    } finally {
      setFeedLoading(false);
    }
  }, []);

  const feedPage = useRef(1);
  const moreFeed = useCallback(async () => {
    if (feedCategory.startsWith('my-')) return;
    const seeds = tasteSeeds(getRecentSearches());
    const page = ++feedPage.current;
    const label = feedCategories.find((c) => c.id === feedCategory)?.label || '';
    const term = feedCategory === 'foryou' && seeds.length ? seeds[page % seeds.length] : label;
    const d = await (await fetch(`/api/youtube/search?q=${encodeURIComponent(`เพลง ${term}`)}&limit=40&page=${Math.min(page, 8)}`)).json();
    setFeedItems((old) => [...new Map([...old, ...((d.results || []) as VideoItem[])].map((t) => [t.videoId, t])).values()]);
  }, [feedCategory, feedCategories]);
  const refreshFeed = useCallback(() => { feedPage.current = 1; if (activeTab === 'feed') fetchFeed(feedCategory, true); }, [activeTab, feedCategory, fetchFeed]);

  const runSearch = useCallback(async (q: string) => {
    const clean = q.trim();
    if (!clean) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    try {
      const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(clean)}&limit=15`);
      const data = await res.json();
      if (!res.ok) {
        setSearchResults([]);
        showToast(data.error || 'ค้นหาไม่สำเร็จ', 'error');
        return;
      }
      setSearchResults(data.results || []);
      if (data.results?.length) addRecentSearch(clean);
    } catch {
      showToast('ค้นหาไม่สำเร็จ', 'error');
    } finally {
      setSearching(false);
    }
  }, [showToast]);

  const handleSearchInput = (val: string) => {
    setSearchQuery(val);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current);
    if (!val.trim()) {
      setSuggestions([]);
      setSearchResults([]);
      return;
    }
    suggestTimerRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/youtube/suggest?q=${encodeURIComponent(val.trim())}`);
        const data = await res.json();
        setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
      } catch {
        setSuggestions([]);
      }
    }, 220);
    searchTimerRef.current = setTimeout(() => runSearch(val), 480);
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setJoinUrl(`${window.location.origin}/join?id=${roomId}`);
    }
    const cookieUser = getUserSession();
    if (cookieUser?.avatarColor) setAvatarColor(cookieUser.avatarColor);

    const lastCat = tasteSeeds(getRecentSearches()).length ? 'foryou' : getLastFeedCategory() || 'energize';
    setFeedCategory(lastCat);
    fetchFeed(lastCat);

    const session = getRoomSession(roomId);
    if (!session) {
      // invite link: open rooms let guests straight in, no login
      fetch(`/api/rooms/${roomId}`).then((r) => r.json()).then((d) => {
        if (!d.room || d.hasPassword) return router.push(`/join?id=${roomId}`);
        saveRoomSession({ roomId, name: d.room.name, nickname: `เพื่อน-${Math.floor(1000 + Math.random() * 9000)}`, isHost: false, role: 'queue', lastVisited: new Date().toISOString() });
        window.location.reload();
      }).catch(() => router.push(`/join?id=${roomId}`));
      return;
    }

    setNickname(session.nickname);
    setHostSecret(session.hostSecret || '');
    setIsHost(Boolean(session.hostSecret));

    // Immediate REST snapshot
    fetch(`/api/rooms/${roomId}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.room) setRoom(data.room);
      })
      .catch(() => {});

    let mounted = true;
    const setup = async () => {
      await ensureSocketEndpoint();
      if (!mounted) return;
      const socket = getSocket();

      socket.off('connect');
      socket.off('room-joined');
      socket.off('room-update');
      socket.off('nickname-adjusted');
      socket.off('host-secret-granted');
      socket.off('host-transferred');
      socket.off('toggle-car-queue');
      socket.off('room-deleted');
      socket.off('toast-notify');
      socket.off('disconnect');
      socket.off('error');

      const doJoin = () => {
        setConnected(true);
        setMySocketId(socket.id || '');
        socket.emit('join-room', {
          roomId,
          nickname: session.nickname,
          isCarView: false,
          hostSecret: session.hostSecret || '',
          access: session.access,
        });
      };

      socket.on('connect', doJoin);
      if (socket.connected) doJoin();

      const syncRole = (r: RoomData, myNick?: string, verifiedHost?: boolean) => {
        setRoom(r);
        const nickToMatch = myNick || session.nickname;
        const member = r.members.find((m) => m.socketId === socket.id || m.nickname === nickToMatch);
        const hostOk = typeof verifiedHost === 'boolean' ? verifiedHost : Boolean(member?.isHost && session.hostSecret);
        if (typeof verifiedHost === 'boolean') setIsHost(verifiedHost);
        else if (member?.isHost && session.hostSecret) setIsHost(true);
        setIsMod(Boolean(member?.isMod) || hostOk);
        setInitialLoading(false);
      };

      socket.on('room-joined', ({ room: r, effectiveNickname, isVerifiedHost }: { room: RoomData; effectiveNickname?: string; isVerifiedHost?: boolean }) => {
        if (effectiveNickname) setNickname(effectiveNickname);
        syncRole(r, effectiveNickname, isVerifiedHost);
      });

      socket.on('room-update', ({ room: r }: { room: RoomData }) => syncRole(r));

      socket.on('nickname-adjusted', ({ nickname: adj, reason }: { nickname: string; reason: string }) => {
        setNickname(adj);
        showToast(reason, 'info');
      });

      socket.on('host-secret-granted', ({ hostSecret: newSecret, nickname: myNick }: { hostSecret: string; nickname: string }) => {
        setHostSecret(newSecret);
        setIsHost(true);
        setIsMod(true);
        saveRoomSession({
          roomId,
          name: room?.name,
          nickname: myNick,
          isHost: true,
          hostSecret: newSecret,
          role: 'queue',
          lastVisited: new Date().toISOString(),
        });
        showToast('คุณได้รับสิทธิ์แอดมินของห้องนี้แล้ว!', 'success');
      });

      socket.on('host-transferred', ({ newHost }: { newHost: string }) => {
        showToast(`โอนสิทธิ์แอดมินให้ ${newHost} แล้ว`, 'info');
      });

      socket.on('toggle-car-queue', ({ show }: { show: boolean }) => setCarQueueVisible(show));
      socket.on('room-deleted', () => router.push('/'));
      socket.on('kicked', (d: { message?: string }) => {
        alert(d?.message || 'คุณถูกเชิญออกจากห้อง');
        router.push('/');
      });
      socket.on('toast-notify', (d: { title: string; subtitle?: string }) => {
        showToast(d.subtitle ? `${d.title}: ${d.subtitle}` : d.title, 'info');
      });
      socket.on('disconnect', () => { setConnected(false); setMySocketId(''); });
      socket.on('error', (e: { message: string }) => {
        showToast(e.message, 'error');
        if ((e as { code?: string }).code === 'locked') router.push(`/join?id=${roomId}`);
        setInitialLoading(false);
      });
    };

    setup();
    const fallbackTimer = setTimeout(() => setInitialLoading(false), 2400);

    return () => {
      mounted = false;
      clearTimeout(fallbackTimer);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, [roomId, router, fetchFeed, showToast]);

  const addToQueue = useCallback(
    (item: VideoItem, position: 'end' | 'next' = 'end') => {
      recordPlayed(item);
      getSocket().emit('add-to-queue', { roomId, hostSecret, position, item: { ...item, addedBy: nickname } });
      setAddedIds((prev) => ({ ...prev, [item.videoId]: true }));
      showToast(position === 'next' ? 'กำลังส่งคำขอแซงคิว' : 'กำลังเพิ่มเพลงท้ายคิว', 'info');
      setTimeout(() => {
        setAddedIds((prev) => {
          const next = { ...prev };
          delete next[item.videoId];
          return next;
        });
      }, 1500);
    },
    [roomId, hostSecret, nickname, showToast]
  );

  const sendReaction = useCallback(
    (emoji: string) => {
      getSocket().emit('reaction', { roomId, emoji, sender: nickname, color: avatarColor });
      showToast(`ส่ง ${emoji} ไปยังหน้าจอแล้ว`, 'info');
    },
    [roomId, nickname, avatarColor, showToast]
  );

  const fetchMyGooglePlaylists = useCallback(async () => {
    setMyPlaylistsLoading(true);
    setMyPlaylistsError('');
    setRequiresGoogle(false);
    try {
      const res = await fetch('/api/youtube/my-playlists', { cache: 'no-store' });
      const data = await res.json();
      if (res.status === 401 || data.requiresGoogleAuth) {
        setRequiresGoogle(true);
        setMyPlaylists([]);
      } else if (!res.ok) {
        setMyPlaylistsError(data.error || 'ดึงรายการเพลย์ลิสต์ไม่สำเร็จ');
      } else {
        setMyPlaylists(data.playlists || []);
      }
    } catch {
      setMyPlaylistsError('เชื่อมต่อไม่สำเร็จ');
    } finally {
      setMyPlaylistsLoading(false);
    }
  }, []);

  const handleSelectMyPlaylist = async (pl: { id: string; title: string }) => {
    setPlaylistLoading(true);
    setPlaylistError('');
    setPlaylistPreview(null);
    try {
      const res = await fetch(`/api/youtube/my-playlists?playlistId=${encodeURIComponent(pl.id)}`);
      const data = await res.json();
      if (!res.ok) {
        setPlaylistError(data.error || 'ดึงเพลงในเพลย์ลิสต์ไม่สำเร็จ');
      } else {
        setPlaylistPreview({ title: pl.title, count: data.count, items: data.items });
      }
    } catch {
      setPlaylistError('เชื่อมต่อไม่สำเร็จ');
    } finally {
      setPlaylistLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'playlist') {
      fetchMyGooglePlaylists();
    }
  }, [activeTab, fetchMyGooglePlaylists]);

  const handleLoadPlaylist = async () => {
    setPlaylistError('');
    setPlaylistPreview(null);
    if (!playlistUrl.trim()) {
      setPlaylistError('กรุณาวางลิงก์เพลงหรือไลฟ์ YouTube');
      return;
    }
    setPlaylistLoading(true);
    try {
      const res = await fetch(`/api/youtube/playlist?url=${encodeURIComponent(playlistUrl.trim())}`);
      const data = await res.json();
      if (!res.ok) {
        setPlaylistError(data.error || 'ดึงเพลงไม่สำเร็จ');
      } else {
        setPlaylistPreview({ title: data.title, count: data.count, items: data.items, single: data.kind === 'video' });
      }
    } catch {
      setPlaylistError('เชื่อมต่อไม่สำเร็จ');
    } finally {
      setPlaylistLoading(false);
    }
  };

  const handleImportPlaylist = () => {
    if (!playlistPreview?.items?.length) return;
    if (playlistPreview.single) {
      addToQueue(playlistPreview.items[0]);
      setPlaylistPreview(null);
      setPlaylistUrl('');
      setActiveTab('queue');
      return;
    }
    if (!picked.size) return;
    getSocket().emit('add-playlist-to-queue', {
      roomId,
      hostSecret,
      items: playlistPreview.items.filter((_, i) => picked.has(i)),
      addedBy: nickname,
      playlistTitle: playlistPreview.title,
    });
    showToast(`กำลังส่งเพลงจากเพลย์ลิสต์ ${picked.size} เพลง`, 'info');
    setPlaylistPreview(null);
    setPlaylistUrl('');
    setActiveTab('queue');
  };

  const canControl = isHost || isMod;
  const isStandby = Boolean(room?.standbyMode);
  const memberLockedByBreak = isStandby && !canControl;
  const currentTrack = room && room.currentIndex >= 0 ? room.queue[room.currentIndex] : undefined;
  const requestTrackNext = (itemId: string) => {
    if (memberLockedByBreak) { showToast('ตอนพักหน้าจอ สามารถเพิ่มเพลงรอไว้ได้อย่างเดียว', 'info'); return; }
    getSocket().emit('request-queue-next', { roomId, hostSecret, itemId });
  };
  const requestTrackJump = (itemId: string) => {
    if (memberLockedByBreak) { showToast('ตอนพักหน้าจอ สามารถเพิ่มเพลงรอไว้ได้อย่างเดียว', 'info'); return; }
    getSocket().emit('request-track-jump', { roomId, hostSecret, itemId });
  };
  const decideRequest = (requestId: string, approved: boolean) => getSocket().emit('decide-song-request', { roomId, hostSecret, requestId, approved });
  const skipCurrent = () => {
    if (memberLockedByBreak) { showToast('ตอนพักหน้าจอ สามารถเพิ่มเพลงรอไว้ได้อย่างเดียว', 'info'); return; }
    if (canControl) getSocket().emit('skip-track', { roomId, hostSecret, itemId: currentTrack?.id });
    else getSocket().emit('vote-skip', { roomId, voter: nickname, itemId: currentTrack?.id });
  };
  const voteMode = normalizeVoteMode(room?.voteMode);
  const votePercent = clampVotePercent(room?.votePercent, 50);
  const skipVotes = room?.skipVotes || [];
  const skipThreshold = getVoteThreshold(room?.members?.length || 1, votePercent);
  const hasVoted = skipVotes.includes(nickname);
  const skipVoteCount = skipVotes.filter((name) => room?.members.some((member) => member.nickname === name)).length;
  const requestVoting: RequestVoting = {
    voterId: mySocketId,
    memberIds: (room?.members || []).map((member) => member.socketId),
    threshold: skipThreshold,
    enabled: room?.voteEnabled !== false && !memberLockedByBreak,
    onVote: (requestId) => { getSocket().emit('vote-song-request', { roomId, requestId }); },
  };
  const displayedGrid = searchQuery.trim() ? searchResults : feedItems;

  return (
    <div className="ytm-shell">
      <PortalLoader
        loading={initialLoading || searching || playlistLoading}
        corner="bottom-right"
        label={playlistLoading ? 'กำลังซิงก์เพลย์ลิสต์...' : searching ? 'กำลังค้นหา...' : 'กำลังเชื่อมต่อห้อง...'}
        sublabel={`ห้อง ${roomId}`}
      />

      {/* Top Bar */}
      <header className="ytm-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <button type="button" className="btn-icon" aria-label="ออกจากห้อง" onClick={() => setExitConfirmOpen(true)}>
            <ArrowLeft size={20} />
          </button>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '15.5px', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {room?.name || `ห้อง ${roomId}`}
              </span>
              {isHost && <span className="pill-badge pill-red"><Crown size={10} /> แอดมิน</span>}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: connected ? '#2ba640' : '#ff4e45' }} />
              <span>{connected ? 'สด' : 'กำลังต่อ...'}</span>
              <span>· {roomId}</span>
              <span>· {room?.displays?.length || 0} จอ</span>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          {canControl && Boolean(room?.pendingRequests?.length) && (
            <button type="button" className="btn-icon request-badge" title="ดูคำขอเพลงรออนุมัติ" aria-label={`คำขอเพลงรออนุมัติ ${room?.pendingRequests?.length} รายการ`} onClick={() => setActiveTab('queue')}>
              <ListMusic size={19} /><small>{room?.pendingRequests?.length}</small>
            </button>
          )}
          <button type="button" className="btn-icon" title="แชร์ห้อง (IG/TikTok/LINE)" onClick={() => setShareOpen(true)}>
            <Share2 size={19} />
          </button>
          {canControl && (
            <Link href={`/room/${roomId}/car`} className="btn-icon" title="เปิดจอภาพ">
              <Cast size={20} />
            </Link>
          )}
        </div>
      </header>

      {/* Desktop Sidebar */}
      <aside className="ytm-sidebar">
        <button type="button" className={`ytm-nav-item ${activeTab === 'feed' ? 'active' : ''}`} onClick={() => goTab(() => setActiveTab('feed'))}>
          <Flame size={19} /> ฟีดเพลง &amp; ค้นหา
        </button>
        <button type="button" className={`ytm-nav-item ${activeTab === 'now' ? 'active' : ''}`} onClick={() => goTab(() => setActiveTab('now'))}>
          <Play size={19} /> กำลังเล่น
        </button>
        <button type="button" className={`ytm-nav-item ${activeTab === 'queue' ? 'active' : ''}`} onClick={() => goTab(() => setActiveTab('queue'))}>
          <ListMusic size={19} /> คิวเพลง ({room?.queue.length || 0})
        </button>
        <button type="button" className={`ytm-nav-item ${activeTab === 'playlist' ? 'active' : ''}`} onClick={() => goTab(() => setActiveTab('playlist'))}>
          <ListPlus size={19} /> ซิงก์เพลย์ลิสต์ YT
        </button>
        <button type="button" className={`ytm-nav-item ${activeTab === 'admin' ? 'active' : ''}`} onClick={() => goTab(() => setActiveTab('admin'))}>
          <Shield size={19} /> {isHost ? 'แผงแอดมิน & จอภาพ' : 'สมาชิกในห้อง'}
        </button>
        {canControl && (
          <>
            <div style={{ height: '1px', background: 'rgba(255,255,255,0.08)', margin: '10px 8px' }} />
            <Link href={`/room/${roomId}/car`} className="ytm-nav-item">
              <Monitor size={19} /> เปิดจอภาพ (Auto)
            </Link>
          </>
        )}
      </aside>

      {/* Main Content */}
      <main className="ytm-main"
        onTouchStart={(e) => { swipeX.current = (e.target as HTMLElement).closest('.chip-row, [style*="overflow-x"], input') ? null : [e.touches[0].clientX, e.touches[0].clientY]; }}
        onTouchEnd={(e) => {
          if (!swipeX.current) return;
          const dx = e.changedTouches[0].clientX - swipeX.current[0];
          const dy = e.changedTouches[0].clientY - swipeX.current[1];
          if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 2) setActiveTab(dx < 0 ? 'playlist' : 'feed');
        }}
        style={{ paddingBottom: '120px' }}>
        {/* Spacer for clean top breathing room (navigation is now a fixed floating capsule!) */}

        <PullRefresh onRefresh={refreshFeed} />
        {isStandby && (
          <div className="standby-banner-wrap">
            <StandbyHero roomId={roomId} message={room?.standbyMessage} canControl={canControl} now={currentTrack} next={room && room.currentIndex >= 0 ? room.queue.slice(room.currentIndex + 1) : []} onSearch={() => setSearchOpen(true)} />
            <BreakComposer
              roomId={roomId}
              hostSecret={hostSecret}
              nickname={nickname}
              allowed={room?.breakAllowMemberPosts !== false}
              isAdmin={canControl}
              standbyMode={isStandby}
            />
          </div>
        )}
        {/* TAB 1: FEED + BUILT-IN SEARCH (exact YT Music style!) */}
        {(activeTab === 'feed' || activeTab === 'now') && (
          <div className="animate-spring-up">
            <QuickPicks items={feedItems} added={addedIds} onAdd={addToQueue} />
            <GoogleShelves onAdd={addToQueue} />

            {/* Category Mood Chips */}
            <div className="chip-row" style={{ marginBottom: '14px' }}>
              {[...MY_CATEGORIES, ...feedCategories].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className={`chip ${feedCategory === cat.id && !searchQuery ? 'active' : ''}`}
                  onClick={() => {
                    feedPage.current = 1;
                    setFeedCategory(cat.id);
                    saveLastFeedCategory(cat.id);
                    setSearchQuery('');
                    setSearchResults([]);
                    fetchFeed(cat.id);
                  }}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', gap: '10px', flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: '20px', fontWeight: 800 }}>
                {searchQuery.trim() ? `ผลการค้นหา "${searchQuery}"` : 'ฟีดเพลงแนะนำสำหรับคุณ'}
              </h2>
            </div>

            {feedLoading && !searchQuery.trim() ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(165px, 1fr))', gap: '12px' }}>
                {Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="skeleton" style={{ height: '190px', borderRadius: '16px' }} />
                ))}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                {!displayedGrid.length && <p style={{ opacity: 0.7 }}>ยังไม่มีเพลงในหมวดนี้ เพลงที่คุณเพิ่มเข้าคิวจะถูกจำไว้ในเครื่องนี้</p>}
                {/* Spotlight Featured Card (top track) */}
                {displayedGrid[0] && (
                  <div
                    className="glass glass-hover"
                    onClick={(e) => { if (!(e.target as HTMLElement).closest('button')) addToQueue(displayedGrid[0]); }}
                    style={{
                      cursor: 'pointer',
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                      overflow: 'hidden',
                      borderRadius: '22px',
                    }}
                  >
                    <div style={{ position: 'relative', minHeight: '170px', background: '#111' }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img loading="lazy" decoding="async" src={displayedGrid[0].thumbnail} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                      {displayedGrid[0].duration && (
                        <span style={{ position: 'absolute', bottom: '10px', right: '10px', padding: '3px 8px', borderRadius: '6px', background: 'rgba(0,0,0,0.75)', fontSize: '11.5px', fontWeight: 600 }}>
                          {displayedGrid[0].duration}
                        </span>
                      )}
                    </div>
                    <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: '8px' }}>
                      <span className="pill-badge pill-red" style={{ alignSelf: 'flex-start' }}>แนะนำเด่น</span>
                      <div style={{ fontSize: '18px', fontWeight: 700, lineHeight: 1.3 }}>{displayedGrid[0].title}</div>
                      <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>{displayedGrid[0].channelTitle}</div>
                      <div style={{ marginTop: '6px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <button type="button" className="btn btn-white btn-sm" onClick={() => addToQueue(displayedGrid[0])}>
                          {addedIds[displayedGrid[0].videoId] ? <Check size={15} /> : <Plus size={15} />}
                          {addedIds[displayedGrid[0].videoId] ? 'เพิ่มเข้าคิวแล้ว' : 'เพิ่มเข้าคิวทันที'}
                        </button>
                        {!memberLockedByBreak && (
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => addToQueue(displayedGrid[0], 'next')}>
                            <SkipForward size={15} /> ขอเล่นถัดไป
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Horizontal Quick Picks Carousel */}
                {displayedGrid.length > 1 && (
                  <div>
                    <div style={{ fontSize: '14.5px', fontWeight: 700, marginBottom: '10px', color: 'rgba(255,255,255,0.88)' }}>หยิบฟังเร็วๆ</div>
                    <div style={{ display: 'flex', gap: '12px', overflowX: 'auto', paddingBottom: '8px' }}>
                      {displayedGrid.slice(1, 9).map((item) => {
                        const added = Boolean(addedIds[item.videoId]);
                        return (
                          <button
                            key={item.videoId}
                            type="button"
                            className="glass glass-hover"
                            style={{ width: '160px', flexShrink: 0, overflow: 'hidden', padding: 0, textAlign: 'left', color: '#fff', cursor: 'pointer', display: 'flex', flexDirection: 'column', borderRadius: '14px' }}
                            onClick={() => addToQueue(item)}
                          >
                            <div style={{ position: 'relative', aspectRatio: '16/10', width: '100%', background: '#111' }}>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img loading="lazy" decoding="async" src={item.thumbnail} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              <div style={{ position: 'absolute', bottom: '6px', right: '6px', width: '28px', height: '28px', borderRadius: '50%', background: added ? '#30d158' : 'rgba(0,0,0,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                {added ? <Check size={14} /> : <Plus size={15} />}
                              </div>
                            </div>
                            <div style={{ padding: '9px 10px' }}>
                              <div style={{ fontSize: '12.5px', fontWeight: 600, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{item.title}</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Full Varied Feed Grid (longer!) */}
                {displayedGrid.length > 9 && (
                  <div>
                    <div style={{ fontSize: '14.5px', fontWeight: 700, marginBottom: '10px', color: 'rgba(255,255,255,0.88)' }}>เลือกเพิ่มอีกเพียบ</div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '12px' }}>
                      {displayedGrid.slice(9).map((item) => {
                        const added = Boolean(addedIds[item.videoId]);
                        return (
                          <div key={item.videoId} className="glass glass-hover" onClick={(e) => { if (!(e.target as HTMLElement).closest('button')) addToQueue(item); }} style={{ cursor: 'pointer', overflow: 'hidden', borderRadius: '16px', display: 'flex', flexDirection: 'column' }}>
                            <div style={{ position: 'relative', aspectRatio: '16/9', background: '#111' }}>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img loading="lazy" decoding="async" src={item.thumbnail} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              {item.duration && (
                                <span style={{ position: 'absolute', bottom: '6px', right: '6px', padding: '2px 6px', borderRadius: '5px', background: 'rgba(0,0,0,0.78)', fontSize: '10.5px', fontWeight: 600 }}>
                                  {item.duration}
                                </span>
                              )}
                            </div>
                            <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
                              <div style={{ fontSize: '13px', fontWeight: 600, lineHeight: 1.35, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{item.title}</div>
                              <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: 'auto' }}>{item.channelTitle}</div>
                              <button type="button" className={`btn btn-sm ${added ? 'btn-white' : 'btn-secondary'}`} style={{ width: '100%', marginTop: '4px' }} onClick={() => addToQueue(item)}>
                                {added ? <Check size={14} /> : <Plus size={14} />}
                                {added ? 'เพิ่มแล้ว' : 'เพิ่มเข้าคิว'}
                              </button>
                              {!memberLockedByBreak && (
                                <button type="button" className="btn btn-secondary btn-sm" onClick={() => addToQueue(item, 'next')}>
                                  <SkipForward size={14} /> ขอเล่นถัดไป
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                <LoadMore onMore={moreFeed} />
              </div>
            )}
          </div>
        )}

        {/* TAB 3: QUEUE */}
        {activeTab === 'queue' && (
          <div className="animate-spring-up" style={{ maxWidth: '820px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
              <h2 style={{ fontSize: '20px', fontWeight: 800 }}>คิวเพลง ({room?.queue.length || 0})</h2>
              {isHost && (room?.queue.length || 0) > 0 && (
                <button type="button" className="btn btn-danger btn-sm" onClick={() => getSocket().emit('clear-queue', { roomId, hostSecret })}>
                  <Trash2 size={14} /> ล้างคิวทั้งหมด
                </button>
              )}
            </div>
            <button type="button" className="btn btn-secondary" onClick={() => setSearchOpen(true)}>
              <Search size={16} /> ค้นหาเพื่อขอเพลง
            </button>
            <SongRequests requests={room?.pendingRequests || []} canApprove={canControl} onDecision={decideRequest} voting={requestVoting} />

            {!room?.queue.length ? (
              <div className="card" style={{ padding: '40px 20px', textAlign: 'center' }}>
                <p style={{ color: 'var(--text-secondary)', marginBottom: '12px' }}>ยังไม่มีเพลงในคิว</p>
                <button type="button" className="btn btn-white btn-sm" onClick={() => goTab(() => setActiveTab('feed'))}>เพิ่มเพลงเลย</button>
              </div>
            ) : (
              room.queue.map((item, idx) => {
                const isCurrent = idx === room.currentIndex;
                const upcoming = room.currentIndex >= 0 && idx > room.currentIndex;
                return (
                  <div
                    key={item.id}
                    className="card"
                    style={{
                      padding: '10px 12px',
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: '12px',
                      background: isCurrent ? '#222' : '#121212',
                      borderColor: isCurrent ? 'rgba(255,0,51,0.6)' : undefined,
                    }}
                  >
                    <span style={{ width: '24px', textAlign: 'center', fontSize: '13px', fontWeight: 700, color: isCurrent ? '#ff0033' : 'var(--text-muted)' }}>
                      {isCurrent ? '▶' : idx + 1}
                    </span>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img loading="lazy" decoding="async" src={item.thumbnail} alt="" style={{ width: '68px', height: '42px', borderRadius: '6px', objectFit: 'cover', flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '13.5px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title}</div>
                      <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>ขอโดย {item.addedBy} {item.duration ? `· ${item.duration}` : ''}</div>
                    </div>
                    <div className="queue-track-actions">
                      {isCurrent && !memberLockedByBreak && <button type="button" className="btn btn-secondary btn-sm" aria-pressed={!canControl && hasVoted} onClick={skipCurrent}>
                        <SkipForward size={15} /> {canControl ? 'ข้ามเพลง' : hasVoted ? (room.voteEnabled === false ? 'ยกเลิกคำขอข้าม' : 'ยกเลิกโหวตข้าม') : 'ขอข้ามเพลง'}
                        {room.voteEnabled !== false && skipVoteCount > 0 && <small>{skipVoteCount}/{skipThreshold}</small>}
                      </button>}
                      {upcoming && !memberLockedByBreak && <>
                        {idx > room.currentIndex + 1 && <button type="button" className="btn btn-secondary btn-sm" onClick={() => requestTrackNext(item.id)}>
                          <ListPlus size={15} /> {canControl ? 'แซงคิว' : 'ขอแซงคิว'}
                        </button>}
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => requestTrackJump(item.id)}>
                          <Play size={15} /> {canControl ? 'ข้ามไปเพลงนี้' : 'ขอข้ามไปเพลงนี้'}
                        </button>
                      </>}
                      {canControl && <>
                        {!isCurrent && !upcoming && (
                          <button type="button" className="btn-icon" title="เล่นเพลงนี้ทันทีและเก็บคิวเดิม" onClick={() => getSocket().emit('jump-to-track', { roomId, hostSecret, itemId: item.id, index: idx })}>
                            <Play size={16} />
                          </button>
                        )}
                        <button type="button" className="btn-icon" title="ลบออกจากคิว" onClick={() => getSocket().emit('remove-from-queue', { roomId, itemId: item.id, hostSecret })}>
                          <Trash2 size={16} color="#ff8a84" />
                        </button>
                      </>}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* TAB 4: PER-USER GOOGLE YOUTUBE PLAYLIST SYNC */}
        {activeTab === 'playlist' && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
            {canControl && <button type="button" className={`vote-switch ${room?.voteEnabled === false ? '' : 'on'}`} aria-pressed={room?.voteEnabled !== false} onClick={() => getSocket().emit('toggle-vote', { roomId, hostSecret, enabled: room?.voteEnabled === false })}><i />โหวตข้าม: {room?.voteEnabled === false ? 'ปิด' : 'เปิด'}</button>}
            <button type="button" className="btn btn-secondary" onClick={() => setActiveTab('admin')}><Shield size={16} /> {isHost ? 'แอดมิน' : 'สมาชิก'}</button>
          </div>
        )}
        {activeTab === 'playlist' && (
          <div className="animate-spring-up" style={{ maxWidth: '800px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="glass" style={{ padding: '22px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '10px' }}>
                <h2 style={{ fontSize: '19px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <ListPlus size={20} /> เพลย์ลิสต์ YouTube ส่วนตัวของคุณ
                </h2>
                {nextAuthSession?.user?.name && (
                  <span className="pill-badge pill-green">บัญชี: {nextAuthSession.user.name}</span>
                )}
              </div>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '16px' }}>
                แต่ละคนจะเห็นเฉพาะเพลย์ลิสต์จากบัญชี Google ของตัวเองเท่านั้น แยกกันเป็นอิสระ
              </p>

              {requiresGoogle ? (
                <div style={{ padding: '28px 20px', borderRadius: '16px', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.12)', textAlign: 'center' }}>
                  <p style={{ fontSize: '14.5px', fontWeight: 600, marginBottom: '6px' }}>กรุณาเข้าสู่ระบบด้วย Google เพื่อซิงก์เพลงของคุณ</p>
                  <p style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '16px' }}>
                    ระบบจะขอสิทธิ์อ่านรายการเพลย์ลิสต์ YouTube แบบอ่านอย่างเดียวเท่านั้น
                  </p>
                  <button type="button" className="btn btn-white" onClick={() => signIn('google', { callbackUrl: `/room/${roomId}/queue` })}>
                    เข้าสู่ระบบด้วย Google
                  </button>
                </div>
              ) : myPlaylistsLoading ? (
                <div style={{ padding: '20px', textAlign: 'center', fontSize: '13.5px', color: 'var(--text-secondary)' }}>
                  กำลังดึงเพลย์ลิสต์จากบัญชี Google ของคุณ...
                </div>
              ) : myPlaylistsError ? (
                <div style={{ fontSize: '13px', color: '#ff9f9a' }}>{myPlaylistsError}</div>
              ) : myPlaylists.length === 0 ? (
                <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                  ไม่พบเพลย์ลิสต์ในบัญชี Google นี้ คุณสามารถวางลิงก์เพลงหรือไลฟ์ด้านล่างได้
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: '12px' }}>
                  {myPlaylists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      className="glass glass-hover"
                      style={{ padding: '10px', textAlign: 'left', color: '#fff', cursor: 'pointer', display: 'flex', gap: '10px', alignItems: 'center' }}
                      onClick={() => handleSelectMyPlaylist(pl)}
                    >
                      {pl.thumbnail ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img loading="lazy" decoding="async" src={pl.thumbnail} alt="" style={{ width: '52px', height: '52px', borderRadius: '8px', objectFit: 'cover', flexShrink: 0 }} />
                      ) : (
                        <div style={{ width: '52px', height: '52px', borderRadius: '8px', background: 'rgba(255,255,255,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <ListMusic size={20} />
                        </div>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '13px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pl.title}</div>
                        <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>{pl.itemCount} เพลง</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Resolve the selected video from a YouTube link */}
            <div className="glass" style={{ padding: '18px 22px' }}>
              <div style={{ fontSize: '14px', fontWeight: 600, marginBottom: '8px' }}>วางลิงก์เพลงหรือไลฟ์ YouTube</div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <MdTextField
                  label=""
                  placeholder="https://www.youtube.com/watch?v=..."
                  value={playlistUrl}
                  onValueChange={setPlaylistUrl}
                />
                <button type="button" className="btn btn-secondary" style={{ height: '46px' }} onClick={handleLoadPlaylist} disabled={playlistLoading}>
                  ดึงข้อมูล
                </button>
              </div>
              {playlistError && <div style={{ color: '#ff9f9a', fontSize: '13px', marginTop: '10px' }}>{playlistError}</div>}
            </div>

            {playlistPreview && (
              <div className="glass" style={{ padding: '18px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
                  <div>
                    <div style={{ fontSize: '16px', fontWeight: 700 }}>{playlistPreview.title}</div>
                    <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{playlistPreview.single ? 'เพลงจากลิงก์' : `พบ ${playlistPreview.count} เพลง`}</div>
                  </div>
                  <button type="button" className="btn btn-white" onClick={handleImportPlaylist}>
                    <Plus size={16} /> {playlistPreview.single ? 'เพิ่มเพลงนี้' : `เพิ่มที่เลือก ${picked.size} เพลง`}
                  </button>
                </div>
                {!playlistPreview.single && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                  <input className="pick-filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="กรองชื่อเพลงหรือศิลปิน" />
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPicked(new Set(playlistPreview.items.flatMap((t, i) => (`${t.title} ${t.channelTitle}`.toLowerCase().includes(filter.toLowerCase()) ? [i] : []))))}>{filter ? 'เลือกที่กรอง' : 'เลือกทั้งหมด'}</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPicked(new Set())}>ล้าง</button>
                </div>}
                <div style={{ maxHeight: '340px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {playlistPreview.items.map((item, idx) => (
                    <div key={`${item.videoId}_${idx}`} role={playlistPreview.single ? undefined : 'checkbox'} aria-checked={playlistPreview.single ? undefined : picked.has(idx)} tabIndex={playlistPreview.single ? undefined : 0}
                      onClick={playlistPreview.single ? undefined : () => setPicked((p) => { const n = new Set(p); if (!n.delete(idx)) n.add(idx); return n; })}
                      hidden={!`${item.title} ${item.channelTitle}`.toLowerCase().includes(filter.toLowerCase())}
                      className={`pick ${picked.has(idx) ? 'on' : ''}`} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '6px 8px', borderRadius: '10px', background: 'rgba(255,255,255,0.05)' }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img loading="lazy" decoding="async" src={item.thumbnail} alt="" style={{ width: '56px', height: '34px', borderRadius: '6px', objectFit: 'cover', flexShrink: 0 }} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: '13px', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title}</div>
                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{item.channelTitle}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 5: ADMIN PANEL, DISPLAYS & MEMBERS */}
        {activeTab === 'queue' && (
          <QueueTools roomId={roomId} hostSecret={hostSecret} canManage={isHost} hidden={(room as { isPublic?: boolean } | null)?.isPublic === false} locked={(room as { locked?: boolean } | null)?.locked}
            queue={room?.queue || []} currentIndex={room?.currentIndex ?? -1} onAdd={addToQueue} onRequestNext={memberLockedByBreak ? undefined : (item) => addToQueue(item, 'next')} />
        )}
        {activeTab === 'admin' && canControl && (
          <div className="adm-hero">
            <h2>จัดการห้อง {room?.name || roomId}</h2>
            <dl>
              <div><dt>สมาชิก</dt><dd>{room?.members?.length || 0}</dd></div>
              <div><dt>เพลงรอ</dt><dd>{Math.max(0, (room?.queue.length || 0) - (room?.currentIndex ?? -1) - 1)}</dd></div>
              <div><dt>โหวตข้าม</dt><dd>{skipVoteCount}</dd></div>
            </dl>
          </div>
        )}
        {activeTab === 'admin' && canControl && (
          <AdminBreak roomId={roomId} hostSecret={hostSecret} allowMemberPosts={room?.breakAllowMemberPosts !== false} />
        )}
        {activeTab === 'admin' && (
          <VoteSettingsCard
            roomId={roomId}
            hostSecret={hostSecret}
            canControl={canControl}
            voteEnabled={room?.voteEnabled !== false}
            voteMode={voteMode}
            votePercent={votePercent}
            memberCount={room?.members?.length || 1}
            skipVoteCount={skipVoteCount}
          />
        )}
        {activeTab === 'admin' && (
          <div className="animate-spring-up adm-grid" style={{ maxWidth: '860px', margin: '0 auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '14px' }}>
            <div className="card" style={{ padding: '20px', display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
              {([['shuffle', 'สุ่มคิวที่เหลือ'], ['dedupe', 'ลบเพลงซ้ำ'], ['clear', 'ล้างคิวที่เหลือ']] as const).map(([action, label]) => (
                <button key={action} type="button" className="btn btn-secondary btn-sm" onClick={() => { if (action !== 'clear' || window.confirm('ล้างคิวที่เหลือทั้งหมด?')) getSocket().emit('admin-queue', { roomId, hostSecret, action }); }}>{label}</button>
              ))}
              <a href="/status" target="_blank" className="btn btn-secondary btn-sm">สถานะเซิร์ฟเวอร์</a>
            </div>

            {/* Admin Controls */}
            <div className="card" style={{ padding: '20px' }}>
              <h3 style={{ fontSize: '16px', fontWeight: 700, marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '7px' }}>
                <Crown size={18} color="#fbc02d" /> แผงควบคุมแอดมิน
              </h3>
              {canControl ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: '13.5px', display: 'flex', alignItems: 'center', gap: '7px' }}><Wand2 size={15} /> เล่นอัตโนมัติ (Auto-Play)</span>
                    <MdSwitch checked={Boolean(room?.autoPlay)} onChange={(c) => getSocket().emit('toggle-autoplay', { roomId, hostSecret, autoPlay: c })} />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: '13.5px' }}>ล็อกคิว (ห้ามคนอื่นเพิ่มเพลง)</span>
                    <MdSwitch checked={Boolean(room?.lockQueue)} onChange={(c) => getSocket().emit('toggle-lock-queue', { roomId, hostSecret, lockQueue: c })} />
                  </div>
                  <div style={{ padding: '12px', borderRadius: '12px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '13.5px', fontWeight: 600 }}>โหมดแวะพัก / พักหน้าจอ</span>
                      <MdSwitch checked={Boolean(room?.standbyMode)} onChange={(c) => getSocket().emit('toggle-standby', { roomId, hostSecret, standbyMode: c, standbyMessage: standbyDraft })} />
                    </div>
                    <input
                      className="field-input"
                      style={{ height: '36px', fontSize: '12.5px' }}
                      value={standbyDraft}
                      onChange={(e) => setStandbyDraft(e.target.value)}
                      placeholder="ข้อความบนหน้าจอพัก..."
                    />
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>หยุดเพลงชั่วคราวพร้อมหน้าจอพักสวยงาม โดยข้อมูลคิวทั้งหมดไม่ถูกลบ</span>
                  </div>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => { const next = !carQueueVisible; setCarQueueVisible(next); getSocket().emit('toggle-car-queue', { roomId, hostSecret, show: next }); }}>
                    {carQueueVisible ? <MonitorOff size={15} /> : <MonitorPlay size={15} />}
                    {carQueueVisible ? 'ซ่อนแถบคิวบนจอภาพ' : 'แสดงแถบคิวบนจอภาพ'}
                  </button>
                  {isHost && (
                    <>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => getSocket().emit('clear-queue', { roomId, hostSecret })}>
                        <Trash2 size={15} /> ล้างคิวเพลงทั้งหมด
                      </button>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => { if (confirm('ยืนยันปิดห้องนี้?')) getSocket().emit('delete-room', { roomId, hostSecret }); }}>
                        ปิดห้องถาวร
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  คุณเข้าห้องในฐานะผู้ฟัง สิทธิ์แอดมินผูกกับคีย์ลับของคนสร้างห้องเท่านั้น (ต่อให้ตั้งชื่อเหมือนกันก็ไม่สามารถใช้สิทธิ์แอดมินได้)
                </div>
              )}
            </div>

            {/* Displays */}
            <div className="card" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                <h3 style={{ fontSize: '16px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '7px' }}>
                  <Monitor size={18} /> จอภาพ ({room?.displays?.length || 0})
                </h3>
                <button type="button" className="btn-icon" onClick={() => getSocket().emit('request-sync', { roomId })}><RefreshCw size={14} /></button>
              </div>
              {(room?.displays || []).length === 0 ? (
                <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '12px' }}>ยังไม่มีจอภาพเชื่อมต่อ</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '12px' }}>
                  {room?.displays?.map((d) => (
                    <div key={d.socketId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', borderRadius: '10px', background: '#111', border: '1px solid var(--border)' }}>
                      <span style={{ fontSize: '13.5px', fontWeight: 600 }}>{d.label}</span>
                      <span className="pill-badge pill-green">ออนไลน์</span>
                    </div>
                  ))}
                </div>
              )}
              {canControl && (
                <Link href={`/room/${roomId}/car`} className="btn btn-white btn-sm" style={{ width: '100%' }}>
                  <MonitorPlay size={15} /> เปิดจอภาพนี้
                </Link>
              )}
            </div>

            {/* Members */}
            <div className="card" style={{ padding: '20px', gridColumn: '1 / -1' }}>
              <h3 style={{ fontSize: '16px', fontWeight: 700, marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '7px' }}>
                <Users size={18} /> สมาชิกในห้อง ({room?.members.length || 0})
              </h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '8px' }}>
                {room?.members.map((m) => (
                  <div key={m.socketId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderRadius: '10px', background: '#111', border: '1px solid var(--border)' }}>
                    <span style={{ fontSize: '13.5px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {m.nickname}
                      {m.isHost && <Crown size={13} color="#fbc02d" />}
                      {!m.isHost && m.isMod && <Shield size={13} color="#7dd3fc" />}
                    </span>
                    {isHost && !m.isHost && (
                      <div style={{ display: 'flex', gap: '4px' }}>
                        <button type="button" className="btn btn-secondary btn-sm" style={{ height: '28px', padding: '0 8px', fontSize: '11px' }} onClick={() => getSocket().emit('toggle-mod', { roomId, hostSecret, targetSocketId: m.socketId })}>
                          {m.isMod ? 'ปลด Mod' : 'ตั้ง Mod'}
                        </button>
                        <button type="button" className="btn btn-outline btn-sm" style={{ height: '28px', padding: '0 8px', fontSize: '11px' }} onClick={() => getSocket().emit('transfer-host', { roomId, hostSecret, targetSocketId: m.socketId })}>
                          โอน
                        </button>
                        <button type="button" className="btn btn-danger btn-sm" style={{ height: '28px', padding: '0 8px', fontSize: '11px' }} onClick={() => getSocket().emit('kick-member', { roomId, hostSecret, targetSocketId: m.socketId })}>
                          เชิญออก
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Mini Player Bar (sits cleanly above the fixed capsule nav) */}
      {currentTrack && (searchOpen || activeTab !== 'now') && (
        <div
          className="mp"
          key={currentTrack.videoId}
          style={{
            position: 'fixed',
            bottom: searchOpen ? 'calc(12px + env(safe-area-inset-bottom, 0px))' : 'calc(96px + env(safe-area-inset-bottom))',
            left: '50%',
            transform: 'translateX(-50%)',
            width: 'min(94vw, 560px)',
            zIndex: searchOpen ? 101 : 68,
            borderRadius: '18px',
            background: 'rgba(16, 17, 26, 0.88)',
            border: '1px solid rgba(255,255,255,0.16)',
            backdropFilter: 'blur(14px)',
            padding: '8px 12px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            cursor: 'pointer',
            boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
          }}
          onClick={() => { setSearchOpen(false); goTab(() => setActiveTab('now')); }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img loading="lazy" decoding="async" src={currentTrack.thumbnail} alt="" style={{ width: '40px', height: '40px', borderRadius: '8px', objectFit: 'cover', flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '13px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{currentTrack.title}</div>
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>ขอโดย {currentTrack.addedBy}</div>
          </div>
          <button type="button" className="btn-icon" aria-label="คิวเพลง" style={{ width: '34px', height: '34px' }} onClick={(e) => { e.stopPropagation(); setSearchOpen(false); setActiveTab('queue'); }}><ListMusic size={17} /></button>
          <button type="button" className="btn-icon" style={{ width: '34px', height: '34px', fontSize: '16px' }} onClick={(e) => { e.stopPropagation(); sendReaction('❤️'); }}>❤️</button>
          {!memberLockedByBreak && (
            <button type="button" className="btn-icon" style={{ width: '34px', height: '34px' }} onClick={(e) => { e.stopPropagation(); skipCurrent(); }}>
              <SkipForward size={17} />
            </button>
          )}
        </div>
      )}

      {/* Fixed Floating Capsule Navigation Bar (never scrolls away!) */}
      <nav
        className="sam-nav"
        aria-label="เมนูนำทางห้อง"
        style={{
          position: 'fixed',
          bottom: '14px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 75,
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          padding: '6px',
          borderRadius: '999px',
          background: 'rgba(14, 15, 22, 0.86)',
          border: '1px solid rgba(255, 255, 255, 0.18)',
          backdropFilter: 'blur(16px)',
          WebkitBackdropFilter: 'blur(16px)',
          boxShadow: '0 14px 36px rgba(0, 0, 0, 0.55)',
          width: 'min(94vw, 560px)',
        }}
      >
        {[
          { label: 'หน้าแรก', icon: <Flame />, on: activeTab === 'feed', go: () => goTab(() => setActiveTab('feed')) },
          { label: 'ค้นหา', icon: <Search />, on: searchOpen, go: () => setSearchOpen(true) },
          { label: 'คลังเพลง', icon: <ListPlus />, on: activeTab === 'playlist', go: () => goTab(() => setActiveTab('playlist')) },
        ].map((m) => (
          <button key={m.label} type="button" className={`ytm-nav-item ${m.on ? 'active' : ''}`} onClick={m.go}>
            {m.icon}
            <span>{m.label}</span>
          </button>
        ))}
      </nav>
      {activeTab === 'now' && currentTrack && (
        <NowPlaying
          track={currentTrack}
          next={room?.queue.slice(room.currentIndex + 1) || []}
          playing={Boolean(room?.isPlaying)}
          onClose={() => setActiveTab('feed')}
          onToggle={canControl ? () => getSocket().emit('play-pause', { roomId, hostSecret, isPlaying: !room?.isPlaying }) : undefined}
          onMenu={(m) => { if (m === 'search') { setActiveTab('feed'); setSearchOpen(true); } else setActiveTab(m); }}
          roomName={`${room?.name || ''} (${roomId})`}
          onSkip={skipCurrent}
          requests={room?.pendingRequests || []}
          canApproveRequests={canControl}
          onRequestTrack={requestTrackNext}
          onRequestJump={requestTrackJump}
          onRequestDecision={decideRequest}
          requestVoting={requestVoting}
          hasVotedSkip={hasVoted}
          skipVoteCount={skipVoteCount}
          standbyLocked={memberLockedByBreak}
          voteMode={voteMode}
          votePercent={votePercent}
        />
      )}
      {canControl && skipVotes.length > 0 && (
        <div className={`ask ${skipVoteCount >= skipThreshold ? 'is-ready' : ''}`} role="alertdialog">
          <span>
            <b>ขอข้ามเพลง · {skipVoteCount}/{skipThreshold} ({votePercent}%)</b>
            <small>{skipVotes.join(', ')}{voteMode === 'admin' ? ' · รอแอดมินยืนยัน' : ''}</small>
          </span>
          <button type="button" onClick={() => getSocket().emit('skip-track', { roomId, hostSecret, itemId: currentTrack?.id })}>อนุมัติ</button>
          <button type="button" onClick={() => getSocket().emit('clear-votes', { roomId, hostSecret })}>ปฏิเสธ</button>
        </div>
      )}
      <CoverTheme src={currentTrack?.thumbnail} />
      <DockOnScroll />
      {searchOpen && <SearchOverlay<VideoItem> onClose={() => setSearchOpen(false)} onAdd={addToQueue} onRequestNext={memberLockedByBreak ? undefined : (item) => addToQueue(item, 'next')} added={addedIds} />}

      <VoteBurst count={room?.voteEnabled !== false ? skipVoteCount : 0} need={skipThreshold} mode={voteMode} percent={votePercent} />
      <ShareSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title={`เข้าห้องเพลง ${room?.name || roomId}`}
        text={`มาเปิดเพลงด้วยกันที่ห้อง "${room?.name || roomId}" (ID: ${roomId})`}
        url={typeof window === 'undefined' ? '' : `${window.location.origin}/room/${roomId}/queue`}
        roomId={roomId}
      />

      {/* Exit Confirmation Modal */}
      {exitConfirmOpen && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 9600, background: 'rgba(0,0,0,0.68)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}
          onClick={() => setExitConfirmOpen(false)}
        >
          <div className="glass animate-scale-in" style={{ maxWidth: '360px', width: '100%', padding: '24px', borderRadius: '22px', textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontSize: '18px', fontWeight: 700, marginBottom: '6px' }}>ต้องการออกจากห้องใช่ไหม?</h3>
            <p style={{ fontSize: '13.5px', color: 'var(--text-secondary)', marginBottom: '20px' }}>
              ข้อมูลคิวเพลงจะไม่ถูกลบ คุณสามารถกดกลับเข้าห้องเดิมได้จากหน้าแรกทันที
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setExitConfirmOpen(false)}>อยู่ในห้องต่อ</button>
              <button type="button" className="btn btn-red" onClick={() => router.push('/')}>ออกจากห้อง</button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="toast-q"
          style={{
            position: 'fixed',
            bottom: '74px',
            left: '16px',
            zIndex: 9999,
            padding: '10px 14px',
            borderRadius: '10px',
            background: '#222',
            border: `1px solid ${toast.type === 'error' ? '#ff4e45' : toast.type === 'success' ? '#2ba640' : 'rgba(255,255,255,0.2)'}`,
            color: '#fff',
            fontSize: '13px',
            fontWeight: 500,
            boxShadow: '0 10px 28px rgba(0,0,0,0.6)',
          }}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
