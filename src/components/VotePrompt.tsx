'use client';
import { useEffect, useState } from 'react';
import { Hand } from 'lucide-react';
import { VOTE_TIMEOUT_MS } from '@/lib/roomVote';

// การ์ดโหวตที่ค้างบนจอจนกว่าจะผ่านหรือหมดเวลา
export default function VotePrompt({ names, count, need, startedAt, title, voted, onVote, onApprove, onReject, approval, heading = 'กำลังโหวตข้ามเพลง' }: {
  heading?: string;
  approval?: boolean;
  names: string[]; count: number; need: number; startedAt?: string | Date; title?: string; voted?: boolean;
  onVote?: () => void; onApprove?: () => void; onReject?: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const active = names.length > 0;
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [active]);
  if (!active) return null;
  const total = VOTE_TIMEOUT_MS / 1000;
  const left = startedAt ? Math.max(0, Math.min(total, Math.ceil((new Date(startedAt).getTime() + VOTE_TIMEOUT_MS - now) / 1000))) : total;
  return (
    <div className="vp" role="alertdialog" aria-label={heading}>
      <div className="vp-head">
        <span className="vp-icon"><Hand size={22} /></span>
        <div>
          <b>{heading}{approval ? '' : ` ${count}/${need}`}</b>
          <small>{title}</small>
          <small>ขอโดย {names.join(', ')}{approval && !onApprove ? ' · รอแอดมินอนุมัติ' : ''}</small>
        </div>
        <time>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</time>
      </div>
      <div className="vp-bar"><i style={{ width: `${(left / total) * 100}%` }} /></div>
      {(onVote || onApprove) && (
        <div className="vp-btns">
          {onVote && <button type="button" className={voted ? '' : 'go'} onClick={onVote}>{approval ? 'ยกเลิกคำขอ' : voted ? 'ยกเลิกโหวตของฉัน' : 'โหวตข้าม'}</button>}
          {onApprove && <button type="button" className="go" onClick={onApprove}>{approval ? 'อนุมัติ' : 'ข้ามเลย'}</button>}
          {onReject && <button type="button" onClick={onReject}>{approval ? 'ไม่อนุมัติ' : 'ปัดตก'}</button>}
        </div>
      )}
    </div>
  );
}
