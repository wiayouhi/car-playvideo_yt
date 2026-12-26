'use client';

import { ShieldCheck, Vote, Zap } from 'lucide-react';
import { getSocket } from '@/lib/socket';
import {
  VOTE_PERCENT_PRESETS,
  clampVotePercent,
  getVoteThreshold,
  normalizeVoteMode,
  type VoteMode,
} from '@/lib/roomVote';

export default function VoteSettingsCard({
  roomId,
  hostSecret,
  canControl,
  voteEnabled,
  voteMode,
  votePercent,
  memberCount,
  skipVoteCount,
  target,
}: {
  roomId: string;
  hostSecret: string;
  canControl: boolean;
  voteEnabled: boolean;
  voteMode: VoteMode;
  votePercent: number;
  memberCount: number;
  skipVoteCount: number;
  target?: 'request';
}) {
  const jump = target === 'request';
  const verb = jump ? 'แซงคิว' : 'ข้ามเพลง';
  const mode = normalizeVoteMode(voteMode);
  const percent = clampVotePercent(votePercent, 50);
  const threshold = getVoteThreshold(memberCount, percent);
  const progress = Math.min(100, Math.round((skipVoteCount / Math.max(1, threshold)) * 100));

  const update = (patch: { voteEnabled?: boolean; voteMode?: VoteMode; votePercent?: number }) => {
    if (!canControl) return;
    getSocket().emit('update-vote-settings', {
      roomId,
      hostSecret,
      ...patch,
      target,
    });
  };

  return (
    <section className="card vote-cfg" aria-label={`ตั้งค่าระบบโหวต${verb}`}>
      <div className="vote-cfg-head">
        <h3><Vote size={18} /> ระบบโหวต{verb}</h3>
        {canControl ? (
          <button
            type="button"
            className={`vote-switch ${voteEnabled ? 'on' : ''}`}
            aria-pressed={voteEnabled}
            onClick={() => update({ voteEnabled: !voteEnabled })}
          >
            <i />
            {voteEnabled ? 'เปิด' : 'ปิด'}
          </button>
        ) : (
          <span className={`pill-badge ${voteEnabled ? 'pill-green' : ''}`}>{voteEnabled ? 'เปิดอยู่' : 'ปิดอยู่'}</span>
        )}
      </div>

      {/* Mode Switch */}
      <div className={`vote-mode-switch ${mode}`} role="radiogroup" aria-label="รูปแบบการตัดสินผลโหวต">
        <span className="vote-mode-thumb" aria-hidden="true" />
        <button
          type="button"
          role="radio"
          aria-checked={mode === 'auto'}
          disabled={!canControl}
          onClick={() => update({ voteMode: 'auto' })}
        >
          <Zap size={15} /> {jump ? 'แซงอัตโนมัติ' : 'ข้ามอัตโนมัติ'}
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={mode === 'admin'}
          disabled={!canControl}
          onClick={() => update({ voteMode: 'admin' })}
        >
          <ShieldCheck size={15} /> แอดมินอนุมัติ
        </button>
      </div>

      {/* Percentage Threshold */}
      <div className="vote-pct-box">
        <div className="vote-pct-head">
          <span>เกณฑ์โหวตที่ต้องถึง</span>
          <strong>{percent}% · {threshold}/{Math.max(1, memberCount)} คน</strong>
        </div>

        {canControl && (
          <>
            <input
              type="range"
              min={10}
              max={100}
              step={5}
              value={percent}
              aria-label="เปอร์เซ็นต์การโหวต"
              onChange={(e) => update({ votePercent: Number(e.target.value) })}
              className="vote-slider"
            />
            <div className="vote-presets">
              {VOTE_PERCENT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={percent === preset ? 'is-on' : ''}
                  onClick={() => update({ votePercent: preset })}
                >
                  {preset}%
                </button>
              ))}
            </div>
          </>
        )}

        {/* Animated live vote progress bar */}
        <div className="vote-live-meter">
          <div className="vote-live-track">
            <span
              className={skipVoteCount >= threshold && skipVoteCount > 0 ? 'is-full' : ''}
              style={{ width: `${progress}%` }}
            />
          </div>
          <small>
            {mode === 'admin'
              ? 'ส่งเป็นคำขอให้แอดมินอนุมัติ เห็นเฉพาะคนขอกับแอดมิน'
              : `เมื่อครบ ${threshold} คน ระบบจะ{verb}ให้อัตโนมัติ`}
          </small>
        </div>
      </div>
    </section>
  );
}
