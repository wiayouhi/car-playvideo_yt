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
  const coverRef = useRef<{ now: HTMLImageElement | null; old: HTMLImageElement | null; at: number }>({ now: null, old: null, at: 0 });

  // โหลดปกแยกแบบไม่ขอ CORS เพื่อให้วาดได้แม้เซิร์ฟเวอร์รูปไม่อนุญาตอ่านสี
  useEffect(() => {
    if (!src) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      coverRef.current = { now: img, old: coverRef.current.now, at: performance.now() };
    };
    img.src = src;
    return () => { cancelled = true; };
  }, [src]);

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

    const width = 96;
    const height = 96;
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

      ctx.globalAlpha = 1;
      ctx.fillStyle = '#090a10';
      ctx.fillRect(0, 0, width, height);

      const { now: cover, old, at } = coverRef.current;
      if (cover) {
        const mix = reduce || !old ? 1 : Math.min(1, (now - at) / 1200);
        if (old && mix < 1) drawLiquid(old, elapsedSec, 1);
        drawLiquid(cover, elapsedSec, mix);
        return;
      }

      // ยังไม่มีปก: ใช้แสงจากสีของเพลงไปก่อน
      for (let i = 0; i < 4; i++) {
        const x = (0.5 + Math.sin(elapsedSec * 0.3 + i * 1.7) * 0.32) * width;
        const y = (0.5 + Math.cos(elapsedSec * 0.26 + i * 2.1) * 0.32) * height;
        const grad = ctx.createRadialGradient(x, y, 0, x, y, width * 0.7);
        grad.addColorStop(0, rgbToCss(cur[i], 0.85));
        grad.addColorStop(1, rgbToCss(cur[i], 0));
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      }
    };

    // ปกหลายชั้น หมุน ลอย และยืดหดคนละจังหวะ
    const drawLiquid = (img: HTMLImageElement, t: number, alpha: number) => {
      const layers = [
        // ตำแหน่ง x, y, ขนาด, ความเร็วหมุน, เฟส, ความทึบ
        [0.5, 0.5, 1.75, 0.11, 0, 1],
        [0.2, 0.25, 1.05, -0.26, 1.9, 0.82],
        [0.82, 0.7, 1.1, 0.21, 3.7, 0.78],
        [0.45, 0.85, 0.8, -0.34, 5.2, 0.7],
      ];
      for (const [x, y, size, spin, phase, opacity] of layers) {
        const d = size * width;
        ctx.save();
        ctx.globalAlpha = opacity * alpha;
        ctx.translate(
          (x + Math.sin(t * 0.37 + phase) * 0.2) * width,
          (y + Math.cos(t * 0.29 + phase) * 0.2) * height,
        );
        ctx.rotate(t * spin + phase);
        ctx.scale(1 + Math.sin(t * 0.53 + phase) * 0.28, 1 + Math.cos(t * 0.41 + phase) * 0.28);
        if (size < 1.5) { ctx.beginPath(); ctx.arc(0, 0, d / 2, 0, Math.PI * 2); ctx.clip(); }
        ctx.drawImage(img, -d / 2, -d / 2, d, d);
        ctx.restore();
      }
    };

    // มือถือวาด 15 ภาพ/วินาที (พื้นหลังขยับช้า ตาไม่ต่าง) และหยุดเมื่อมีหน้าค้นหาบังอยู่
    const gap = window.matchMedia('(pointer: coarse)').matches ? 66 : 33;
    const start = performance.now();
    const tick = (now: number) => {
      if (now - lastDrawRef.current >= gap && !document.querySelector('.so.sv')) {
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
  const revealedIdRef = useRef(effectiveSrc && resolvedKind === 'image' ? 0 : -1);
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
      // อย่าค้างรูปของเพลงก่อนหน้าไว้ เมื่อรูปของเพลงนี้โหลดไม่ได้
      setLayers([]);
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
