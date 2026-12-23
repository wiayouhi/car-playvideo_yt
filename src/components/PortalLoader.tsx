'use client';

import React, { useEffect, useState } from 'react';

export type LoaderCorner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

interface PortalLoaderProps {
  loading: boolean;
  label?: string;
  sublabel?: string;
  thumbnail?: string;
  corner?: LoaderCorner;
  accent?: string;
  onExited?: () => void;
}

/**
 * Reliable non-blocking edge/corner animated loader.
 * Strictly follows `loading` prop with no stuck state loops.
 */
export function PortalLoader({
  loading,
  label = 'กำลังโหลด...',
  sublabel,
  thumbnail,
  corner = 'bottom-right',
  accent = '#ff2d55',
  onExited,
}: PortalLoaderProps) {
  const [rendered, setRendered] = useState(loading);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (loading) {
      setClosing(false);
      setRendered(true);
      return;
    }
    setClosing(true);
    const timer = setTimeout(() => {
      setRendered(false);
      setClosing(false);
      onExited?.();
    }, 280);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  if (!rendered) return null;

  const posStyle: React.CSSProperties =
    corner === 'bottom-left'
      ? { bottom: '20px', left: '20px' }
      : corner === 'top-right'
      ? { top: '76px', right: '20px' }
      : corner === 'top-left'
      ? { top: '76px', left: '20px' }
      : { bottom: '20px', right: '20px' };

  return (
    <>
      <style>{`
        .ct-edge-bar {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          height: 3px;
          z-index: 99999;
          background: rgba(255, 255, 255, 0.08);
          overflow: hidden;
          pointer-events: none;
          transition: opacity 0.25s ease;
        }
        .ct-edge-bar.closing { opacity: 0; }
        .ct-edge-bar-fill {
          position: absolute;
          top: 0;
          bottom: 0;
          width: 40%;
          background: linear-gradient(90deg, transparent, var(--ct-accent, #ff2d55), #ffffff, transparent);
          animation: ctBarSlide 1.1s cubic-bezier(0.4, 0, 0.2, 1) infinite;
        }
        .ct-corner-pill {
          position: fixed;
          z-index: 99998;
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 10px 16px 10px 12px;
          border-radius: 16px;
          background: rgba(16, 17, 24, 0.92);
          border: 1px solid rgba(255, 255, 255, 0.18);
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
          backdrop-filter: blur(20px);
          max-width: min(88vw, 340px);
          pointer-events: none;
          animation: ctPillIn 0.25s cubic-bezier(0.22, 1, 0.36, 1) both;
          transition: opacity 0.25s ease, transform 0.25s ease;
        }
        .ct-corner-pill.closing {
          opacity: 0;
          transform: translateY(10px) scale(0.95);
        }
        .ct-corner-spinner {
          width: 22px;
          height: 22px;
          border-radius: 50%;
          border: 2.5px solid rgba(255, 255, 255, 0.18);
          border-top-color: var(--ct-accent, #ff2d55);
          animation: ctSpin 0.72s linear infinite;
          flex-shrink: 0;
        }
        .ct-corner-thumb {
          width: 42px;
          height: 42px;
          border-radius: 10px;
          object-fit: cover;
          flex-shrink: 0;
        }
        @keyframes ctBarSlide {
          0% { transform: translateX(-120%); }
          100% { transform: translateX(340%); }
        }
        @keyframes ctPillIn {
          from { opacity: 0; transform: translateY(12px) scale(0.95); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes ctSpin {
          to { transform: rotate(360deg); }
        }
      `}</style>

      <div
        className={`ct-edge-bar ${closing ? 'closing' : ''}`}
        style={{ '--ct-accent': accent } as React.CSSProperties}
      >
        <div className="ct-edge-bar-fill" />
      </div>

      <div
        className={`ct-corner-pill ${closing ? 'closing' : ''}`}
        style={{ ...posStyle, '--ct-accent': accent } as React.CSSProperties}
        aria-live="polite"
      >
        {thumbnail ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumbnail} alt="" className="ct-corner-thumb" />
        ) : (
          <div className="ct-corner-spinner" />
        )}
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: '13px', fontWeight: 700, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {label}
          </div>
          {sublabel && (
            <div style={{ fontSize: '11.5px', color: 'rgba(255,255,255,0.68)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {sublabel}
            </div>
          )}
        </div>
        {thumbnail && <div className="ct-corner-spinner" style={{ width: '18px', height: '18px' }} />}
      </div>
    </>
  );
}
