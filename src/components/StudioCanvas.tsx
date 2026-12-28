import { useEffect, useMemo, useRef } from 'react';
import type {
  CanvasViewMode,
  ComputedMapData,
  MatchedColorEntry,
  ThemeMode,
} from '../types';
import { getContrastTextHex, hexToRgb } from '../utils/colorSpace';

interface StudioCanvasProps {
  mapData: ComputedMapData;
  palette: MatchedColorEntry[];
  viewMode: CanvasViewMode;
  showNumbers: boolean;
  selectedCluster: number | null;
  theme: ThemeMode;
  onSelectCluster: (clusterIndex: number | null) => void;
}

function renderBitmapToCanvas(
  canvas: HTMLCanvasElement,
  kind: 'original' | 'map' | 'outlines',
  mapData: ComputedMapData,
  paletteByCluster: Map<number, MatchedColorEntry>,
  showNumbers: boolean,
  selectedCluster: number | null,
  theme: ThemeMode
) {
  const { width, height, labels, outlines, originalRgb } = mapData;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const imgData = ctx.createImageData(width, height);
  const out = imgData.data;
  const total = width * height;

  // Dim backdrop colour blended when a single colour is highlighted
  const dimBg = theme === 'dark' ? [26, 26, 30] : [236, 236, 232];
  const outlinePaper = theme === 'dark' ? [28, 28, 31] : [255, 255, 255];
  const outlineInk = theme === 'dark' ? [218, 218, 224] : [36, 36, 40];
  const outlineDimInk = theme === 'dark' ? [68, 68, 76] : [206, 206, 202];

  if (kind === 'original') {
    for (let i = 0; i < total; i++) {
      const s = i * 3;
      const d = i * 4;
      if (selectedCluster !== null && labels[i] !== selectedCluster) {
        out[d] = Math.round(originalRgb[s] * 0.22 + dimBg[0] * 0.78);
        out[d + 1] = Math.round(originalRgb[s + 1] * 0.22 + dimBg[1] * 0.78);
        out[d + 2] = Math.round(originalRgb[s + 2] * 0.22 + dimBg[2] * 0.78);
      } else {
        out[d] = originalRgb[s];
        out[d + 1] = originalRgb[s + 1];
        out[d + 2] = originalRgb[s + 2];
      }
      out[d + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
    return;
  }

  // Precompute RGB lookup table for cluster colours
  const clusterRgb = new Map<number, [number, number, number]>();
  for (const [cIdx, entry] of paletteByCluster.entries()) {
    clusterRgb.set(cIdx, hexToRgb(entry.matchedHex));
  }

  if (kind === 'map') {
    for (let i = 0; i < total; i++) {
      const c = labels[i];
      const rgb = clusterRgb.get(c) ?? [128, 128, 128];
      const d = i * 4;
      const isSelected = selectedCluster === null || c === selectedCluster;
      const isEdge = outlines[i] === 1;

      if (selectedCluster !== null && !isSelected) {
        // Dim non-selected regions subtly so selected regions pop cleanly
        out[d] = Math.round(rgb[0] * 0.2 + dimBg[0] * 0.8);
        out[d + 1] = Math.round(rgb[1] * 0.2 + dimBg[1] * 0.8);
        out[d + 2] = Math.round(rgb[2] * 0.2 + dimBg[2] * 0.8);
      } else if (isEdge) {
        // Highlight selected boundary crisply, otherwise quiet hairline edge
        if (selectedCluster !== null) {
          // Check if adjacent pixel differs to frame selected region
          const x = i % width;
          const touchesOther =
            (x + 1 < width && labels[i + 1] !== c) ||
            (x > 0 && labels[i - 1] !== c) ||
            (i + width < total && labels[i + width] !== c) ||
            (i >= width && labels[i - width] !== c);
          if (touchesOther) {
            out[d] = theme === 'dark' ? 255 : 18;
            out[d + 1] = theme === 'dark' ? 255 : 18;
            out[d + 2] = theme === 'dark' ? 255 : 22;
          } else {
            out[d] = rgb[0];
            out[d + 1] = rgb[1];
            out[d + 2] = rgb[2];
          }
        } else {
          out[d] = Math.round(rgb[0] * 0.72 + outlineInk[0] * 0.28);
          out[d + 1] = Math.round(rgb[1] * 0.72 + outlineInk[1] * 0.28);
          out[d + 2] = Math.round(rgb[2] * 0.72 + outlineInk[2] * 0.28);
        }
      } else {
        out[d] = rgb[0];
        out[d + 1] = rgb[1];
        out[d + 2] = rgb[2];
      }
      out[d + 3] = 255;
    }

    // Crisp 1px outer border around selected region (checking left/top neighbors too)
    if (selectedCluster !== null) {
      for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
          const i = row + x;
          if (labels[i] !== selectedCluster) continue;
          const onEdge =
            (x > 0 && labels[i - 1] !== selectedCluster) ||
            (x + 1 < width && labels[i + 1] !== selectedCluster) ||
            (y > 0 && labels[i - width] !== selectedCluster) ||
            (y + 1 < height && labels[i + width] !== selectedCluster);
          if (onEdge) {
            const d = i * 4;
            const contrastInk = getContrastTextHex(
              paletteByCluster.get(selectedCluster)?.matchedHex ?? '#808080'
            );
            const ink = contrastInk === '#FFFFFF' ? [255, 255, 255] : [20, 20, 22];
            out[d] = ink[0];
            out[d + 1] = ink[1];
            out[d + 2] = ink[2];
          }
        }
      }
    }
  } else {
    // Outlines view
    for (let i = 0; i < total; i++) {
      const c = labels[i];
      const d = i * 4;
      const isEdge = outlines[i] === 1;

      if (selectedCluster !== null && c === selectedCluster) {
        const rgb = clusterRgb.get(c) ?? [128, 128, 128];
        if (isEdge) {
          out[d] = outlineInk[0];
          out[d + 1] = outlineInk[1];
          out[d + 2] = outlineInk[2];
        } else {
          // Gently tint highlighted area inside outlines
          out[d] = Math.round(rgb[0] * 0.7 + outlinePaper[0] * 0.3);
          out[d + 1] = Math.round(rgb[1] * 0.7 + outlinePaper[1] * 0.3);
          out[d + 2] = Math.round(rgb[2] * 0.7 + outlinePaper[2] * 0.3);
        }
      } else if (isEdge) {
        const edgeCol = selectedCluster !== null ? outlineDimInk : outlineInk;
        out[d] = edgeCol[0];
        out[d + 1] = edgeCol[1];
        out[d + 2] = edgeCol[2];
      } else {
        out[d] = outlinePaper[0];
        out[d + 1] = outlinePaper[1];
        out[d + 2] = outlinePaper[2];
      }
      out[d + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // Render clean numbered labels inside sufficiently large regions
  if (showNumbers) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const entry of paletteByCluster.values()) {
      const isHighlighted =
        selectedCluster === null || entry.clusterIndex === selectedCluster;
      if (!isHighlighted) continue;

      for (const anchor of entry.anchors) {
        const fontSize = Math.max(
          9,
          Math.min(16, Math.round(anchor.radius * 0.72))
        );
        ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
        const text = String(entry.number);

        if (kind === 'outlines' && selectedCluster === null) {
          ctx.fillStyle = theme === 'dark' ? '#F2F2F4' : '#171719';
          ctx.fillText(text, anchor.x, anchor.y + 0.5);
        } else {
          // Subtle high-contrast backing halo for effortless reading at the easel
          const contrast = getContrastTextHex(entry.matchedHex);
          ctx.lineWidth = 3;
          ctx.strokeStyle =
            contrast === '#FFFFFF'
              ? 'rgba(18, 18, 22, 0.58)'
              : 'rgba(255, 255, 255, 0.65)';
          ctx.strokeText(text, anchor.x, anchor.y + 0.5);
          ctx.fillStyle = contrast;
          ctx.fillText(text, anchor.x, anchor.y + 0.5);
        }
      }
    }
    ctx.restore();
  }
}

export function StudioCanvas({
  mapData,
  palette,
  viewMode,
  showNumbers,
  selectedCluster,
  theme,
  onSelectCluster,
}: StudioCanvasProps) {
  const mainCanvasRef = useRef<HTMLCanvasElement>(null);
  const origCanvasRef = useRef<HTMLCanvasElement>(null);

  const paletteByCluster = useMemo(() => {
    const map = new Map<number, MatchedColorEntry>();
    for (const entry of palette) map.set(entry.clusterIndex, entry);
    return map;
  }, [palette]);

  useEffect(() => {
    if (viewMode === 'side-by-side') {
      if (origCanvasRef.current) {
        renderBitmapToCanvas(
          origCanvasRef.current,
          'original',
          mapData,
          paletteByCluster,
          false,
          selectedCluster,
          theme
        );
      }
      if (mainCanvasRef.current) {
        renderBitmapToCanvas(
          mainCanvasRef.current,
          'map',
          mapData,
          paletteByCluster,
          showNumbers,
          selectedCluster,
          theme
        );
      }
    } else if (mainCanvasRef.current) {
      renderBitmapToCanvas(
        mainCanvasRef.current,
        viewMode,
        mapData,
        paletteByCluster,
        showNumbers,
        selectedCluster,
        theme
      );
    }
  }, [mapData, paletteByCluster, viewMode, showNumbers, selectedCluster, theme]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const x = Math.floor(
      ((e.clientX - rect.left) / rect.width) * mapData.width
    );
    const y = Math.floor(
      ((e.clientY - rect.top) / rect.height) * mapData.height
    );
    if (x < 0 || x >= mapData.width || y < 0 || y >= mapData.height) return;

    const cluster = mapData.labels[y * mapData.width + x];
    onSelectCluster(selectedCluster === cluster ? null : cluster);
  };

  if (viewMode === 'side-by-side') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 w-full">
        <figure className="space-y-1.5 min-w-0">
          <div className="rounded-xl border border-[var(--border)] overflow-hidden studio-backdrop-grid flex items-center justify-center">
            <canvas
              ref={origCanvasRef}
              onClick={handleCanvasClick}
              className="w-full h-auto max-h-[64vh] object-contain block cursor-pointer"
              title="Tap an area to highlight that colour"
            />
          </div>
          <figcaption className="text-xs text-[var(--ink-muted)] text-center">
            Original
          </figcaption>
        </figure>

        <figure className="space-y-1.5 min-w-0">
          <div className="rounded-xl border border-[var(--border)] overflow-hidden studio-backdrop-grid flex items-center justify-center">
            <canvas
              ref={mainCanvasRef}
              onClick={handleCanvasClick}
              className="w-full h-auto max-h-[64vh] object-contain block cursor-pointer"
              title="Tap an area to highlight that colour"
            />
          </div>
          <figcaption className="text-xs text-[var(--ink-muted)] text-center">
            Matched colour map
          </figcaption>
        </figure>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[var(--border)] overflow-hidden studio-backdrop-grid flex items-center justify-center w-full">
      <canvas
        ref={mainCanvasRef}
        onClick={handleCanvasClick}
        className="w-full h-auto max-h-[68vh] object-contain block cursor-pointer"
        title="Tap an area to highlight that colour"
      />
    </div>
  );
}
