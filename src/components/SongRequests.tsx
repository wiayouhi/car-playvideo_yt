'use client';

import { Check, Vote, X } from 'lucide-react';

export type SongRequestSummary = {
  id: string;
  title: string;
  thumbnail: string;
  addedBy: string;
  queueItemId?: string;
  position?: 'next' | 'end';
  action?: 'next' | 'jump';
  votes?: string[];
};

export type RequestVoting = {
  skipApproval?: boolean;
  voterId: string;
  memberIds: string[];
  threshold: number;
  enabled: boolean;
  onVote: (id: string) => void;
};

export default function SongRequests({ requests, canApprove, onDecision, voting }: {
  requests: SongRequestSummary[];
  canApprove: boolean;
  onDecision: (id: string, approved: boolean) => void;
  voting: RequestVoting;
}) {
  if (!requests.length) return null;
  return (
    <section className="song-requests" aria-label="คำขอเพลง">
      <h3>คำขอรออนุมัติ{voting.enabled ? 'หรือโหวต' : ''} ({requests.length})</h3>
      {requests.map((request) => {
        const votes = [...new Set(request.votes || [])].filter((id) => voting.memberIds.includes(id));
        const voted = votes.includes(voting.voterId);
        const label = request.action === 'jump' ? 'ข้ามไปเพลงนี้' : request.position === 'end' ? 'เพิ่มท้ายคิว' : 'แซงคิว';
        return (
          <div className="song-request-row" key={request.id}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={request.thumbnail} alt="" loading="lazy" />
            <span><b>{request.title}</b><small>ขอโดย {request.addedBy} · {label}{voting.enabled ? ` · โหวต ${votes.length}/${voting.threshold}` : ''}</small></span>
            {!canApprove && voting.enabled && (
              <button type="button" className="btn-icon" title={voted ? 'โหวตแล้ว' : 'โหวตคำขอนี้'} aria-label={`โหวต ${request.title}`} aria-pressed={voted} disabled={voted || !voting.voterId} onClick={() => voting.onVote(request.id)}><Vote size={18} /></button>
            )}
            {canApprove && <>
              <button type="button" className="btn-icon" title="อนุมัติ" aria-label={`อนุมัติ ${request.title}`} onClick={() => onDecision(request.id, true)}><Check size={18} /></button>
              <button type="button" className="btn-icon" title="ปฏิเสธ" aria-label={`ปฏิเสธ ${request.title}`} onClick={() => onDecision(request.id, false)}><X size={18} /></button>
            </>}
          </div>
        );
      })}
    </section>
  );
}
