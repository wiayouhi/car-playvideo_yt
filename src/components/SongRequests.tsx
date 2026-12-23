'use client';

import { Check, X } from 'lucide-react';

export type SongRequestSummary = {
  id: string;
  title: string;
  thumbnail: string;
  addedBy: string;
  queueItemId?: string;
  position?: 'next' | 'end';
};

export default function SongRequests({ requests, canApprove, onDecision }: {
  requests: SongRequestSummary[];
  canApprove: boolean;
  onDecision: (id: string, approved: boolean) => void;
}) {
  if (!requests.length) return null;
  return (
    <section className="song-requests" aria-label="คำขอเพลง">
      <h3>คำขอเพลงรออนุมัติ ({requests.length})</h3>
      {requests.map((request) => (
        <div className="song-request-row" key={request.id}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={request.thumbnail} alt="" loading="lazy" />
          <span><b>{request.title}</b><small>ขอโดย {request.addedBy} · {request.position === 'end' ? 'เพิ่มท้ายคิว' : 'เล่นถัดไป'}</small></span>
          {canApprove && <>
            <button type="button" className="btn-icon" title="อนุมัติ" aria-label={`อนุมัติ ${request.title}`} onClick={() => onDecision(request.id, true)}><Check size={18} /></button>
            <button type="button" className="btn-icon" title="ปฏิเสธ" aria-label={`ปฏิเสธ ${request.title}`} onClick={() => onDecision(request.id, false)}><X size={18} /></button>
          </>}
        </div>
      ))}
    </section>
  );
}
