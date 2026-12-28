import { useEffect, useRef, useState } from 'react';
import { Camera, RotateCcw, Upload, X } from 'lucide-react';
import {
  applyWhitePaperCorrection,
  rgbToHex,
  type RGB,
} from '../utils/colorSpace';
import { loadHtmlImage } from '../utils/imageHelpers';

interface SwatchSamplerModalProps {
  paintName: string;
  currentHex: string;
  initialPhoto?: string;
  onApply: (hex: string, swatchPhoto?: string) => void;
  onClose: () => void;
}

type SampleTarget = 'swatch' | 'white';

interface Point {
  x: number; // pixel coords in natural working canvas
  y: number;
}

/**
 * Compute a glare-resistant trimmed mean RGB inside a circular patch
 * around (cx, cy) with radius `r`.
 */
function sampleCircularAverage(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number
): RGB {
  const x0 = Math.max(0, Math.floor(cx - radius));
  const y0 = Math.max(0, Math.floor(cy - radius));
  const x1 = Math.min(width - 1, Math.ceil(cx + radius));
  const y1 = Math.min(height - 1, Math.ceil(cy + radius));
  const w = Math.max(1, x1 - x0 + 1);
  const h = Math.max(1, y1 - y0 + 1);

  const data = ctx.getImageData(x0, y0, w, h).data;
  const samples: Array<{ r: number; g: number; b: number; lum: number }> = [];
  const rSq = radius * radius;

  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      if (dx * dx + dy * dy > rSq) continue;
      const p = ((y - y0) * w + (x - x0)) * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      samples.push({ r, g, b, lum });
    }
  }

  if (samples.length === 0) return [128, 128, 128];

  // Drop extreme dark/specular glare outliers (10% from each end) when sample is large enough
  samples.sort((a, b) => a.lum - b.lum);
  const trim = samples.length >= 25 ? Math.floor(samples.length * 0.1) : 0;
  const kept = samples.slice(trim, samples.length - trim);

  let sr = 0;
  let sg = 0;
  let sb = 0;
  for (const s of kept) {
    sr += s.r;
    sg += s.g;
    sb += s.b;
  }
  const n = kept.length || 1;
  return [Math.round(sr / n), Math.round(sg / n), Math.round(sb / n)];
}

export function SwatchSamplerModal({
  paintName,
  currentHex,
  initialPhoto,
  onApply,
  onClose,
}: SwatchSamplerModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(
    initialPhoto ?? null
  );
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [mode, setMode] = useState<SampleTarget>('swatch');
  const [radius, setRadius] = useState<number>(18);
  const [swatchPoint, setSwatchPoint] = useState<Point | null>(null);
  const [whitePoint, setWhitePoint] = useState<Point | null>(null);
  const [rawRgb, setRawRgb] = useState<RGB | null>(null);
  const [whiteRgb, setWhiteRgb] = useState<RGB | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Decode and draw photo onto offscreen source canvas whenever photo changes
  useEffect(() => {
    if (!photoDataUrl) {
      sourceCanvasRef.current = null;
      setImgSize(null);
      return;
    }

    let cancelled = false;
    loadHtmlImage(photoDataUrl)
      .then((img) => {
        if (cancelled) return;
        const maxEdge = 900;
        const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));

        const off = document.createElement('canvas');
        off.width = w;
        off.height = h;
        const ctx = off.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);

        sourceCanvasRef.current = off;
        setImgSize({ w, h });
        setError(null);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load that swatch photo.');
      });

    return () => {
      cancelled = true;
    };
  }, [photoDataUrl]);

  // Recompute sample colours when radius or points change
  useEffect(() => {
    const off = sourceCanvasRef.current;
    if (!off || !imgSize) return;
    const ctx = off.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    if (swatchPoint) {
      setRawRgb(
        sampleCircularAverage(
          ctx,
          imgSize.w,
          imgSize.h,
          swatchPoint.x,
          swatchPoint.y,
          radius
        )
      );
    } else {
      setRawRgb(null);
    }

    if (whitePoint) {
      setWhiteRgb(
        sampleCircularAverage(
          ctx,
          imgSize.w,
          imgSize.h,
          whitePoint.x,
          whitePoint.y,
          radius
        )
      );
    } else {
      setWhiteRgb(null);
    }
  }, [swatchPoint, whitePoint, radius, imgSize]);

  // Paint visible canvas with image + sampling reticles
  useEffect(() => {
    const canvas = canvasRef.current;
    const off = sourceCanvasRef.current;
    if (!canvas || !off || !imgSize) return;

    canvas.width = imgSize.w;
    canvas.height = imgSize.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(off, 0, 0);

    const drawReticle = (
      pt: Point,
      label: string,
      strokeColor: string,
      fillTint: string
    ) => {
      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = fillTint;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.lineWidth = 1.75;
      ctx.strokeStyle = strokeColor;
      ctx.stroke();

      // Center dot
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = strokeColor;
      ctx.fill();

      // Crisp small label above reticle
      const labelY = Math.max(18, pt.y - radius - 8);
      ctx.font = '600 12px "DM Sans", sans-serif';
      const tw = ctx.measureText(label).width;
      const lx = Math.max(4, Math.min(imgSize.w - tw - 12, pt.x - tw / 2 - 4));
      ctx.fillStyle = 'rgba(20, 20, 22, 0.85)';
      ctx.fillRect(lx, labelY - 13, tw + 8, 17);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(label, lx + 4, labelY);
      ctx.restore();
    };

    if (whitePoint) {
      drawReticle(whitePoint, 'White paper', '#F8FAFC', 'rgba(255,255,255,0.18)');
    }
    if (swatchPoint) {
      drawReticle(swatchPoint, 'Swatch', '#FFFFFF', 'rgba(255,255,255,0.12)');
    }
  }, [imgSize, swatchPoint, whitePoint, radius]);

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please pick a JPG, PNG, or WebP photo.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      // Compress stored swatch photo cleanly to keep IndexedDB nimble
      loadHtmlImage(result)
        .then((img) => {
          const maxEdge = 900;
          const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * scale));
          c.height = Math.max(1, Math.round(img.height * scale));
          const ctx = c.getContext('2d');
          if (ctx) ctx.drawImage(img, 0, 0, c.width, c.height);
          setPhotoDataUrl(c.toDataURL('image/jpeg', 0.84));
          setSwatchPoint(null);
          setWhitePoint(null);
          setMode('swatch');
          setError(null);
        })
        .catch(() => setError('Could not read this photo.'));
    };
    reader.onerror = () => setError('Could not read this photo.');
    reader.readAsDataURL(file);
  };

  const getPointFromPointer = (e: React.PointerEvent<HTMLCanvasElement>): Point | null => {
    const canvas = canvasRef.current;
    if (!canvas || !imgSize) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = ((e.clientX - rect.left) / rect.width) * imgSize.w;
    const y = ((e.clientY - rect.top) / rect.height) * imgSize.h;
    return {
      x: Math.max(0, Math.min(imgSize.w - 1, x)),
      y: Math.max(0, Math.min(imgSize.h - 1, y)),
    };
  };

  const applySamplePoint = (pt: Point | null) => {
    if (!pt) return;
    if (mode === 'swatch') {
      setSwatchPoint(pt);
    } else {
      setWhitePoint(pt);
    }
  };

  const correctedRgb =
    rawRgb && whiteRgb ? applyWhitePaperCorrection(rawRgb, whiteRgb) : rawRgb;
  const rawHex = rawRgb ? rgbToHex(rawRgb[0], rawRgb[1], rawRgb[2]) : null;
  const correctedHex = correctedRgb
    ? rgbToHex(correctedRgb[0], correctedRgb[1], correctedRgb[2])
    : null;
  const whiteHex = whiteRgb
    ? rgbToHex(whiteRgb[0], whiteRgb[1], whiteRgb[2])
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Sample swatch for ${paintName}`}
    >
      <div className="w-full sm:max-w-2xl max-h-[94vh] flex flex-col bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-[var(--border)] shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold truncate">
              Sample swatch photo
            </h2>
            <p className="text-xs text-[var(--ink-muted)] truncate">
              {paintName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors"
            aria-label="Close sampler"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!photoDataUrl ? (
            <div className="border border-dashed border-[var(--border-strong)] rounded-xl p-8 text-center space-y-4 bg-[var(--canvas)]">
              <div className="space-y-1">
                <p className="text-sm font-medium text-[var(--ink)]">
                  Upload or take a photo of your dried swatch
                </p>
                <p className="text-xs text-[var(--ink-muted)] max-w-md mx-auto">
                  Include a strip of blank white paper beside the swatch if you want to correct room lighting. Photos stay strictly in your browser.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Upload className="w-4 h-4" />
                  Choose photo
                </button>
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium rounded-lg border border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface-subtle)] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Camera className="w-4 h-4" />
                  Use camera
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Step selector + radius control */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div
                  className="inline-flex p-1 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)] self-start"
                  role="tablist"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'swatch'}
                    onClick={() => setMode('swatch')}
                    className={`min-h-[38px] px-3.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      mode === 'swatch'
                        ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    1. Tap swatch
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'white'}
                    onClick={() => setMode('white')}
                    className={`min-h-[38px] px-3.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      mode === 'white'
                        ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    2. White paper (optional)
                  </button>
                </div>

                <div className="flex items-center gap-3 min-w-[180px]">
                  <label
                    htmlFor="sampler-radius"
                    className="text-xs text-[var(--ink-muted)] whitespace-nowrap"
                  >
                    Area
                  </label>
                  <input
                    id="sampler-radius"
                    type="range"
                    min={6}
                    max={44}
                    value={radius}
                    onChange={(e) => setRadius(Number(e.target.value))}
                    className="studio-slider"
                  />
                  <span className="font-mono text-xs text-[var(--ink-muted)] w-9 text-right">
                    {radius}px
                  </span>
                </div>
              </div>

              <p className="text-xs text-[var(--ink-muted)]">
                {mode === 'swatch'
                  ? 'Tap or drag across an even area of dried paint. Glare outliers are trimmed before averaging.'
                  : 'Tap blank white paper in the same photo to remove warm or cool lighting cast.'}
              </p>

              {/* Interactive photo canvas */}
              <div className="relative rounded-lg overflow-hidden border border-[var(--border)] studio-backdrop-grid flex items-center justify-center">
                <canvas
                  ref={canvasRef}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setIsDragging(true);
                    applySamplePoint(getPointFromPointer(e));
                  }}
                  onPointerMove={(e) => {
                    if (!isDragging) return;
                    applySamplePoint(getPointFromPointer(e));
                  }}
                  onPointerUp={() => setIsDragging(false)}
                  onPointerCancel={() => setIsDragging(false)}
                  className="max-h-[42vh] w-auto max-w-full block touch-none cursor-crosshair select-none"
                />
              </div>

              {/* Photo utility links */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-[var(--ink-muted)] hover:text-[var(--ink)] underline underline-offset-4 py-1"
                  >
                    Replace photo
                  </button>
                  {whitePoint && (
                    <button
                      type="button"
                      onClick={() => {
                        setWhitePoint(null);
                        setWhiteRgb(null);
                      }}
                      className="text-[var(--ink-muted)] hover:text-[var(--ink)] underline underline-offset-4 py-1 inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Clear white paper
                    </button>
                  )}
                </div>
                {whiteHex && (
                  <span className="text-[var(--ink-muted)] inline-flex items-center gap-1.5">
                    Paper ref
                    <span
                      className="inline-block w-3 h-3 rounded-xs border border-[var(--border-strong)]"
                      style={{ backgroundColor: whiteHex }}
                    />
                    <span className="font-mono">{whiteHex}</span>
                  </span>
                )}
              </div>

              {/* Before / Raw / Corrected readout strip */}
              <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[var(--border)]">
                <div className="space-y-1.5">
                  <div
                    className="h-10 rounded-md border border-[var(--border-strong)]"
                    style={{ backgroundColor: currentHex }}
                  />
                  <div className="text-xs text-[var(--ink-muted)]">Previous</div>
                  <div className="font-mono text-xs">{currentHex}</div>
                </div>

                <div className="space-y-1.5">
                  <div
                    className="h-10 rounded-md border border-[var(--border-strong)]"
                    style={{ backgroundColor: rawHex ?? 'transparent' }}
                  />
                  <div className="text-xs text-[var(--ink-muted)]">Raw average</div>
                  <div className="font-mono text-xs">
                    {rawHex ?? 'Tap swatch'}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div
                    className="h-10 rounded-md border border-[var(--border-strong)]"
                    style={{ backgroundColor: correctedHex ?? 'transparent' }}
                  />
                  <div className="text-xs text-[var(--ink-muted)]">
                    {whiteRgb ? 'Corrected' : 'Result'}
                  </div>
                  <div className="font-mono text-xs font-medium">
                    {correctedHex ?? '—'}
                  </div>
                </div>
              </div>
            </>
          )}

          {error && (
            <p className="text-xs text-[var(--match-none)]">{error}</p>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              handleFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              handleFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-5 py-3.5 border-t border-[var(--border)] bg-[var(--surface)] shrink-0 pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] sm:min-h-[40px] px-4 text-sm font-medium rounded-lg border border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!correctedHex}
            onClick={() => {
              if (!correctedHex) return;
              onApply(correctedHex, photoDataUrl ?? undefined);
            }}
            className="min-h-[44px] sm:min-h-[40px] px-5 text-sm font-medium rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            Apply colour
          </button>
        </div>
      </div>
    </div>
  );
}
