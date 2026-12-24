'use client';

import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_CANVAS_PALETTE,
  classifyCanvasAspect,
  extractPaletteFromPixels,
  fallbackPaletteFromKey,
  isHlsUrl,
  isVideoUrl,
  lerpColor,
  rgbToCss,
  type CanvasAspect,
  type RgbColor,
} from '@/lib/canvas';

export function canPlayNativeHls(): boolean {
  if (typeof document === 'undefined') return false;
  const video = document.createElement('video');
  return Boolean(video.canPlayType('application/vnd.apple.mpegurl') || video.canPlayType('application/x-mpegURL'));
}

export function AmbientCanvas({ src, trackKey }: { src: string; trackKey: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const currentPaletteRef = useRef<RgbColor[]>(DEFAULT_CANVAS_PALETTE.map((c) => [...c] as RgbColor));
  const targetPaletteRef = useRef<RgbColor[]>(DEFAULT_CANVAS_PALETTE.map((c) => [...c] as RgbColor));
  const lastDrawRef = useRef(0);

  useEffect(() => {
    if (!src) return;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      try {
        const probe = document.createElement('canvas');
        const size = 24;
        probe.width = size;
        probe.height = size;
        const pctx = probe.getContext('2d', { willReadFrequently: true });
        if (!pctx) throw new Error('no-ctx');
        pctx.drawImage(img, 0, 0, size, size);
        const pixels = pctx.getImageData(0, 0, size, size).data;
        targetPaletteRef.current = extractPaletteFromPixels(pixels);
      } catch {
        targetPaletteRef.current = fallbackPaletteFromKey(trackKey || src);
      }
    };
    img.onerror = () => {
      if (!cancelled) targetPaletteRef.current = fallbackPaletteFromKey(trackKey || src);
    };
    img.src = src;
    return () => { cancelled = true; };
  }, [src, trackKey]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = 160;
    const height = 160;
    canvas.width = width;
    canvas.height = height;

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    let lastTime = performance.now();

    const draw = (now: number, elapsedSec: number) => {
      const dt = Math.max(0, Math.min(100, now - lastTime));
      lastTime = now;
      const blend = reduce ? 1 : 1 - Math.exp(-dt / 520);
      const cur = currentPaletteRef.current;
      const tgt = targetPaletteRef.current;
      for (let i = 0; i < 4; i++) {
        cur[i] = lerpColor(cur[i], tgt[i], blend);
      }

      ctx.fillStyle = '#090a10';
      ctx.fillRect(0, 0, width, height);

      const orbs: [number, number, number, number][] = [
        [0.24 + Math.sin(elapsedSec * 0.23) * 0.16, 0.26 + Math.cos(elapsedSec * 0.19) * 0.14, 0.72, 0.92],
        [0.76 + Math.cos(elapsedSec * 0.21) * 0.15, 0.28 + Math.sin(elapsedSec * 0.17) * 0.16, 0.7, 0.88],
        [0.32 + Math.cos(elapsedSec * 0.15) * 0.18, 0.78 + Math.sin(elapsedSec * 0.22) * 0.12, 0.74, 0.85],
        [0.72 + Math.sin(elapsedSec * 0.18) * 0.14, 0.74 + Math.cos(elapsedSec * 0.24) * 0.14, 0.68, 0.82],
      ];
      for (let i = 0; i < 4; i++) {
        const [ox, oy, rad, alpha] = orbs[i];
        const cx = ox * width;
        const cy = oy * height;
        const r = rad * width;
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        grad.addColorStop(0, rgbToCss(cur[i], alpha));
        grad.addColorStop(0.55, rgbToCss(cur[i], alpha * 0.36));
        grad.addColorStop(1, rgbToCss(cur[i], 0));
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      }
    };

    const start = performance.now();
    const tick = (now: number) => {
      if (now - lastDrawRef.current >= 32) {
        lastDrawRef.current = now;
        draw(now, (now - start) / 1000);
      }
      if (!reduce) frame = requestAnimationFrame(tick);
    };

    draw(start, 0);
    if (!reduce) frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return <canvas ref={canvasRef} className="np-ambient-canvas" aria-hidden="true" />;
}

export type CrossfadeLayer = {
  id: number;
  src: string;
  kind: 'image' | 'video';
  shown: boolean;
};

export function CrossfadeMedia({
  src,
  kind,
  className = '',
  mediaClassName = '',
  fadeMs = 950,
  onAspectDetected,
  onMediaError,
}: {
  src: string;
  kind?: 'image' | 'video';
  className?: string;
  mediaClassName?: string;
  fadeMs?: number;
  onAspectDetected?: (src: string, aspect: CanvasAspect) => void;
  onMediaError?: (src: string) => void;
}) {
  const isUnplayableHls = Boolean(src) && isHlsUrl(src) && !canPlayNativeHls();
  const effectiveSrc = isUnplayableHls ? '' : src;
  const resolvedKind: 'image' | 'video' = kind ?? (isVideoUrl(effectiveSrc) ? 'video' : 'image');
  const nextIdRef = useRef(1);
  const currentSrcRef = useRef(effectiveSrc);
  const revealedIdRef = useRef(effectiveSrc ? 0 : -1);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const rafRef = useRef(0);
  const onAspectRef = useRef(onAspectDetected);
  const onErrorRef = useRef(onMediaError);
  const [layers, setLayers] = useState<CrossfadeLayer[]>(() =>
    effectiveSrc ? [{ id: 0, src: effectiveSrc, kind: resolvedKind, shown: resolvedKind === 'image' }] : []
  );

  useEffect(() => { onAspectRef.current = onAspectDetected; }, [onAspectDetected]);
  useEffect(() => { onErrorRef.current = onMediaError; }, [onMediaError]);

  useEffect(() => () => {
    cancelAnimationFrame(rafRef.current);
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  }, []);

  const revealLayer = (id: number, targetSrc: string) => {
    if (revealedIdRef.current === id || currentSrcRef.current !== targetSrc) return;
    revealedIdRef.current = id;
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = requestAnimationFrame(() => {
        setLayers((prev) =>
          prev.map((layer) => (layer.id === id ? { ...layer, shown: true } : { ...layer, shown: false }))
        );
      });
    });
    const prune = setTimeout(() => {
      if (revealedIdRef.current !== id) return;
      setLayers((prev) => prev.filter((layer) => layer.id === id));
    }, fadeMs + 120);
    timersRef.current.push(prune);
  };

  useEffect(() => {
    if (!effectiveSrc) {
      if (!currentSrcRef.current) return;
      currentSrcRef.current = '';
      revealedIdRef.current = -1;
      const frame = requestAnimationFrame(() => {
        setLayers((prev) => prev.map((l) => ({ ...l, shown: false })));
      });
      const timer = setTimeout(() => {
        if (!currentSrcRef.current) setLayers([]);
      }, fadeMs + 100);
      timersRef.current.push(timer);
      return () => cancelAnimationFrame(frame);
    }
    if (effectiveSrc === currentSrcRef.current) return;
    currentSrcRef.current = effectiveSrc;

    let cancelled = false;

    if (resolvedKind === 'video') {
      const id = nextIdRef.current++;
      const frame = requestAnimationFrame(() => {
        if (cancelled) return;
        setLayers((prev) => [...prev.slice(-1), { id, src: effectiveSrc, kind: 'video', shown: false }]);
      });
      return () => {
        cancelled = true;
        cancelAnimationFrame(frame);
      };
    }

    const probe = new Image();
    probe.onload = () => {
      if (cancelled || currentSrcRef.current !== effectiveSrc) return;
      if (probe.naturalWidth && probe.naturalHeight) {
        onAspectRef.current?.(effectiveSrc, classifyCanvasAspect(probe.naturalWidth, probe.naturalHeight));
      }
      const id = nextIdRef.current++;
      setLayers((prev) => [...prev.slice(-1), { id, src: effectiveSrc, kind: 'image', shown: false }]);
      revealLayer(id, effectiveSrc);
    };
    probe.onerror = () => {
      if (cancelled || currentSrcRef.current !== effectiveSrc) return;
      onErrorRef.current?.(effectiveSrc);
      const id = nextIdRef.current++;
      setLayers((prev) => (prev.length ? prev : [{ id, src: effectiveSrc, kind: 'image', shown: true }]));
    };
    probe.src = effectiveSrc;

    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveSrc, resolvedKind, fadeMs]);

  return (
    <div className={className} style={{ ['--np-fade-ms' as string]: `${fadeMs}ms` }}>
      {layers.map((layer) =>
        layer.kind === 'video' ? (
          <video
            key={layer.id}
            src={layer.src}
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (v.videoWidth && v.videoHeight) {
                onAspectRef.current?.(layer.src, classifyCanvasAspect(v.videoWidth, v.videoHeight));
              }
            }}
            onLoadedData={(e) => {
              e.currentTarget.play().catch(() => {});
              revealLayer(layer.id, layer.src);
            }}
            onCanPlay={(e) => {
              e.currentTarget.play().catch(() => {});
              revealLayer(layer.id, layer.src);
            }}
            onError={() => {
              onErrorRef.current?.(layer.src);
              setLayers((prev) => prev.filter((item) => item.id !== layer.id));
            }}
            className={['np-canvas-media', mediaClassName, layer.shown ? 'is-shown' : ''].filter(Boolean).join(' ')}
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={layer.id}
            src={layer.src}
            alt=""
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth && img.naturalHeight) {
                onAspectRef.current?.(layer.src, classifyCanvasAspect(img.naturalWidth, img.naturalHeight));
              }
            }}
            className={['np-canvas-media', mediaClassName, layer.shown ? 'is-shown' : ''].filter(Boolean).join(' ')}
          />
        )
      )}
    </div>
  );
}
