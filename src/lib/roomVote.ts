export type VoteMode = 'auto' | 'admin';
export type BreakMode = 'auto' | 'message' | 'queue' | 'photo';
export type BreakStyle = 'aurora' | 'neon' | 'glass' | 'sunset';

export type BreakPost = {
  id: string;
  text: string;
  photo?: string;
  style: BreakStyle;
  author: string;
  isAdmin?: boolean;
  createdAt: number;
};

export type BreakContent = {
  photos?: string[];
  mode: BreakMode;
  photo: string;
  messages: string[];
  allowMemberPosts: boolean;
  posts: BreakPost[];
  updatedAt?: number;
};

export const BREAK_STYLES: { id: BreakStyle; label: string; preview: string }[] = [
  { id: 'aurora', label: 'ออโรร่า', preview: 'linear-gradient(135deg, #38bdf8, #a855f7, #ec4899)' },
  { id: 'neon', label: 'นีออน', preview: 'linear-gradient(135deg, #22d3ee, #4ade80)' },
  { id: 'glass', label: 'กระจก', preview: 'linear-gradient(135deg, rgba(255,255,255,0.38), rgba(148,163,184,0.22))' },
  { id: 'sunset', label: 'ซันเซ็ต', preview: 'linear-gradient(135deg, #fb923c, #f43f5e, #8b5cf6)' },
];

export const VOTE_TIMEOUT_MS = 120_000;
export const VOTE_PERCENT_PRESETS = [25, 50, 75, 100] as const;

export function clampVotePercent(value: unknown, fallback = 50): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(10, Math.min(100, Math.round(num)));
}

export function normalizeVoteMode(value: unknown): VoteMode {
  return value === 'admin' ? 'admin' : 'auto';
}

export function getVoteThreshold(memberCount: number, votePercent = 50): number {
  const count = Number.isFinite(memberCount) ? Math.max(0, Math.floor(memberCount)) : 0;
  if (count <= 1) return 1;
  const pct = clampVotePercent(votePercent, 50);
  return Math.max(1, Math.min(count, Math.ceil((count * pct) / 100)));
}

export function sanitizeBreakMode(value: unknown): BreakMode {
  if (value === 'message' || value === 'queue' || value === 'photo') return value;
  return 'auto';
}

export function sanitizeBreakStyle(value: unknown): BreakStyle {
  if (value === 'neon' || value === 'glass' || value === 'sunset') return value;
  return 'aurora';
}

export function isValidImageDataUrl(value: unknown, maxLength = 700_000): value is string {
  if (typeof value !== 'string') return false;
  if (value.length === 0 || value.length > maxLength) return false;
  return /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
}

export function defaultBreakContent(allowMemberPosts = true): BreakContent {
  return {
    mode: 'auto',
    photo: '',
    messages: [],
    allowMemberPosts,
    posts: [],
    updatedAt: 0,
  };
}

export function shouldAutoSkipByVote(params: {
  voteEnabled?: boolean;
  voteMode?: VoteMode;
  votes: number;
  memberCount: number;
  votePercent?: number;
}): boolean {
  if (params.voteEnabled === false) return false;
  if (normalizeVoteMode(params.voteMode) === 'admin') return false;
  return params.votes >= getVoteThreshold(params.memberCount, params.votePercent ?? 50);
}
