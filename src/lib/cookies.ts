export interface UserCookieSession {
  id: string;
  name: string;
  avatarColor: string;
  provider: 'guest' | 'google';
  image?: string;
  loggedInAt: string;
}

export interface RoomCookieSession {
  roomId: string;
  name?: string;
  nickname: string;
  isHost: boolean;
  hostSecret?: string;
  role: 'queue' | 'car';
  lastVisited: string;
  access?: string;
}

export interface RecentRoomItem {
  roomId: string;
  name: string;
  role: 'queue' | 'car';
  visitedAt: string;
}

export interface CookiePreferences {
  accepted: boolean;
  saveHistory: boolean;
  autoResume: boolean;
  updatedAt: string;
}

const COOKIE_KEYS = {
  USER: 'ct_user',
  PREFS: 'ct_prefs',
  RECENT_ROOMS: 'ct_recent_rooms',
  RECENT_SEARCHES: 'ct_recent_searches',
  LAST_FEED_CAT: 'ct_feed_cat',
  ROOM_PREFIX: 'ct_room_',
};

const MAX_AGE_30D = 60 * 60 * 24 * 30;
const MAX_AGE_7D = 60 * 60 * 24 * 7;

export function setCookie(name: string, value: string, maxAgeSeconds = MAX_AGE_30D) {
  if (typeof document === 'undefined') return;
  const encoded = encodeURIComponent(value);
  const secure = typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=${encoded}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax${secure}`;
}

export function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const cookies = document.cookie ? document.cookie.split('; ') : [];
  const prefix = `${name}=`;
  for (const row of cookies) {
    if (row.startsWith(prefix)) {
      return decodeURIComponent(row.slice(prefix.length));
    }
  }
  return null;
}

export function removeCookie(name: string) {
  if (typeof document === 'undefined') return;
  document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax`;
}

function setJSON(key: string, value: unknown, maxAgeSeconds = MAX_AGE_30D) {
  try {
    setCookie(key, JSON.stringify(value), maxAgeSeconds);
  } catch {
    // ignore quota/serialization errors
  }
}

function getJSON<T>(key: string): T | null {
  const raw = getCookie(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

// ===== User Session =====
export const AVATAR_COLORS = [
  '#7c3aed',
  '#2563eb',
  '#0891b2',
  '#059669',
  '#d97706',
  '#dc2626',
  '#db2777',
  '#4f46e5',
];

export function saveUserSession(user: UserCookieSession) {
  setJSON(COOKIE_KEYS.USER, user, MAX_AGE_30D);
}

export function getUserSession(): UserCookieSession | null {
  return getJSON<UserCookieSession>(COOKIE_KEYS.USER);
}

export function clearUserSession() {
  removeCookie(COOKIE_KEYS.USER);
}

// ===== Cookie Consent / Preferences =====
export function getCookiePreferences(): CookiePreferences | null {
  return getJSON<CookiePreferences>(COOKIE_KEYS.PREFS);
}

export function saveCookiePreferences(prefs: Partial<CookiePreferences>) {
  const current = getCookiePreferences() || {
    accepted: true,
    saveHistory: true,
    autoResume: true,
    updatedAt: new Date().toISOString(),
  };
  setJSON(
    COOKIE_KEYS.PREFS,
    { ...current, ...prefs, updatedAt: new Date().toISOString() },
    MAX_AGE_30D * 6
  );
}

// ===== Room Session (persists across leaving & returning to site) =====
export function saveRoomSession(session: RoomCookieSession) {
  session.access ??= getRoomSession(session.roomId)?.access;
  const key = `${COOKIE_KEYS.ROOM_PREFIX}${session.roomId.toUpperCase()}`;
  const payload: RoomCookieSession = {
    ...session,
    roomId: session.roomId.toUpperCase(),
    lastVisited: new Date().toISOString(),
  };
  setJSON(key, payload, MAX_AGE_7D);
  // Mirror to localStorage for backward compatibility & larger data
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(`room_${payload.roomId}`, JSON.stringify(payload));
    } catch {
      // ignore
    }
  }
  addRecentRoom({
    roomId: payload.roomId,
    name: payload.name || `ห้อง ${payload.roomId}`,
    role: payload.role,
    visitedAt: payload.lastVisited,
  });
}

export function getRoomSession(roomId: string): RoomCookieSession | null {
  const upper = roomId.toUpperCase();
  const fromCookie = getJSON<RoomCookieSession>(`${COOKIE_KEYS.ROOM_PREFIX}${upper}`);
  if (fromCookie) return fromCookie;
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(`room_${upper}`);
      if (raw) return JSON.parse(raw) as RoomCookieSession;
    } catch {
      // ignore
    }
  }
  return null;
}

export function clearRoomSession(roomId: string) {
  const upper = roomId.toUpperCase();
  removeCookie(`${COOKIE_KEYS.ROOM_PREFIX}${upper}`);
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(`room_${upper}`);
    } catch {
      // ignore
    }
  }
}

// ===== Recent Rooms =====
export function getRecentRooms(): RecentRoomItem[] {
  return getJSON<RecentRoomItem[]>(COOKIE_KEYS.RECENT_ROOMS) || [];
}

export function addRecentRoom(item: RecentRoomItem) {
  const current = getRecentRooms().filter((r) => r.roomId !== item.roomId);
  const next = [item, ...current].slice(0, 6);
  setJSON(COOKIE_KEYS.RECENT_ROOMS, next, MAX_AGE_30D);
}

export function removeRecentRoom(roomId: string) {
  setJSON(COOKIE_KEYS.RECENT_ROOMS, getRecentRooms().filter((r) => r.roomId !== roomId), MAX_AGE_30D);
}

// ===== Recent Searches =====
export function getRecentSearches(): string[] {
  return getJSON<string[]>(COOKIE_KEYS.RECENT_SEARCHES) || [];
}

export function addRecentSearch(query: string) {
  const clean = query.trim();
  if (!clean || clean.length < 2) return;
  const current = getRecentSearches().filter((q) => q.toLowerCase() !== clean.toLowerCase());
  const next = [clean, ...current].slice(0, 8);
  setJSON(COOKIE_KEYS.RECENT_SEARCHES, next, MAX_AGE_30D);
}

export function clearRecentSearches() {
  removeCookie(COOKIE_KEYS.RECENT_SEARCHES);
}

// ===== Feed Category Memory =====
export function getLastFeedCategory(): string {
  return getCookie(COOKIE_KEYS.LAST_FEED_CAT) || 'trending';
}

export function saveLastFeedCategory(category: string) {
  setCookie(COOKIE_KEYS.LAST_FEED_CAT, category, MAX_AGE_30D);
}
