'use client';
import { History, Search, ArrowUpLeft } from 'lucide-react';
import { getRecentSearches } from '@/lib/cookies';

type Props = { query: string; items: string[]; onPick: (s: string) => void; onFill: (s: string) => void };

export default function SuggestList({ query, items, onPick, onFill }: Props) {
  const q = query.trim().toLowerCase();
  const past = (typeof window === 'undefined' ? [] : getRecentSearches())
    .filter((s) => s.toLowerCase().startsWith(q) && s.toLowerCase() !== q).slice(0, q ? 3 : 6);
  const list = [...past, ...(q ? items.filter((s) => !past.includes(s)) : [])];
  if (!list.length) return null;
  return (
    <div className="card sug">
      {list.map((s, i) => (
        <div key={s} style={{ animationDelay: `${i * 30}ms` }}>
          <button type="button" onClick={() => onPick(s)}>
            {past.includes(s) ? <History size={16} /> : <Search size={16} />}
            <span>{q && s.toLowerCase().startsWith(q) ? <>{s.slice(0, q.length)}<b>{s.slice(q.length)}</b></> : s}</span>
          </button>
          <button type="button" aria-label={`เติม ${s}`} onClick={() => onFill(s)}><ArrowUpLeft size={16} /></button>
        </div>
      ))}
    </div>
  );
}
