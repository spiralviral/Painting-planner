import { useEffect, useMemo, useRef } from 'react';
import {
  AlertCircle,
  Check,
  Columns2,
  Eye,
  Hash,
  Image as ImageIcon,
  Layers,
  PenTool,
  Save,
  TriangleAlert,
  Upload,
  X,
} from 'lucide-react';
import type {
  CanvasViewMode,
  ComputedMapData,
  MatchedColorEntry,
  MatchRating,
  Paint,
  ProjectSettings,
  ThemeMode,
} from '../types';
import { getMatchRatingLabel } from '../utils/colorSpace';
import { StudioCanvas } from './StudioCanvas';

interface StudioViewProps {
  projectName: string;
  onChangeProjectName: (name: string) => void;
  hasImage: boolean;
  isDirty: boolean;
  onUploadImage: (file: File) => void;
  onSaveProject: () => void;
  mapData: ComputedMapData | null;
  palette: MatchedColorEntry[];
  settings: ProjectSettings;
  onChangeSettings: (next: ProjectSettings) => void;
  viewMode: CanvasViewMode;
  onChangeViewMode: (mode: CanvasViewMode) => void;
  showNumbers: boolean;
  onToggleNumbers: () => void;
  selectedCluster: number | null;
  onSelectCluster: (clusterIndex: number | null) => void;
  processing: { stage: string; percent: number } | null;
  error: string | null;
  paints: Paint[];
  onGoToPaints: () => void;
  theme: ThemeMode;
  uploadInputRef: React.RefObject<HTMLInputElement | null>;
}

function MatchRatingTag({ rating }: { rating: MatchRating }) {
  const colorVar =
    rating === 'close'
      ? 'var(--match-close)'
      : rating === 'rough'
      ? 'var(--match-rough)'
      : 'var(--match-none)';

  const Icon =
    rating === 'close'
      ? Check
      : rating === 'rough'
      ? TriangleAlert
      : AlertCircle;

  return (
    <span
      className="inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap"
      style={{ color: colorVar }}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      {getMatchRatingLabel(rating)}
    </span>
  );
}

export function StudioView({
  projectName,
  onChangeProjectName,
  hasImage,
  isDirty,
  onUploadImage,
  onSaveProject,
  mapData,
  palette,
  settings,
  onChangeSettings,
  viewMode,
  onChangeViewMode,
  showNumbers,
  onToggleNumbers,
  selectedCluster,
  onSelectCluster,
  processing,
  error,
  paints,
  onGoToPaints,
  theme,
  uploadInputRef,
}: StudioViewProps) {
  const legendRowRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const mixableCount = useMemo(
    () => paints.filter((p) => p.mixable).length,
    [paints]
  );
  const selectedEntry = useMemo(
    () => palette.find((e) => e.clusterIndex === selectedCluster) ?? null,
    [palette, selectedCluster]
  );

  // Scroll selected colour into view when tapped on the canvas
  useEffect(() => {
    if (selectedCluster === null) return;
    const el = legendRowRefs.current.get(selectedCluster);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [selectedCluster]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      onUploadImage(file);
    }
  };

  // Summary counts for match ratings
  const summary = useMemo(() => {
    let close = 0;
    let rough = 0;
    let none = 0;
    for (const p of palette) {
      if (p.rating === 'close') close++;
      else if (p.rating === 'rough') rough++;
      else none++;
    }
    return { close, rough, none };
  }, [palette]);

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-5 pb-24 md:pb-12">
      {/* Empty state before any image is uploaded */}
      {!hasImage ? (
        <div className="max-w-3xl mx-auto py-8 sm:py-16 space-y-8">
          <div className="space-y-2.5 text-center">
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">
              Turn any photo into your own colour map
            </h1>
            <p className="text-sm sm:text-base text-[var(--ink-muted)] max-w-xl mx-auto">
              All processing runs locally in your browser with repeatable OKLab grouping and <span className="font-mono text-[var(--ink)]">spectral.js</span> pigment mixing — matched strictly to the {mixableCount} mixable paints in your inventory.
            </p>
          </div>

          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            className="border border-dashed border-[var(--border-strong)] rounded-2xl bg-[var(--surface)] px-6 py-14 sm:py-20 text-center space-y-5"
          >
            <div className="w-12 h-12 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] flex items-center justify-center mx-auto text-[var(--ink)]">
              <Upload className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-base font-medium">
                Drop a reference photo here
              </p>
              <p className="text-xs text-[var(--ink-muted)]">
                JPG, PNG, or WebP · Never leaves your device
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => uploadInputRef.current?.click()}
                className="min-h-[44px] px-5 py-2.5 text-sm font-medium rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <ImageIcon className="w-4 h-4" />
                Choose image
              </button>
              <button
                type="button"
                onClick={onGoToPaints}
                className="min-h-[44px] px-4 py-2.5 text-sm font-medium rounded-lg border border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors whitespace-nowrap"
              >
                Review my paints ({paints.length})
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-2 text-sm">
            <div className="space-y-1">
              <div className="font-medium">01. Same map every time</div>
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                Deterministic OKLab k-means++ clustering and tiny-region smoothing produce identical results on every run.
              </p>
            </div>
            <div className="space-y-1">
              <div className="font-medium">02. Your paints only</div>
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                Mixes of up to 3 owned paints are predicted with Kubelka-Munk physics via spectral.js, never RGB averaging.
              </p>
            </div>
            <div className="space-y-1">
              <div className="font-medium">03. Tap to highlight</div>
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                Tap any region or legend row to light up everywhere that colour appears and see exact canvas coverage.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Project title + save + replace row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <input
                type="text"
                value={projectName}
                onChange={(e) => onChangeProjectName(e.target.value)}
                aria-label="Project name"
                className="font-display text-xl sm:text-2xl font-semibold tracking-tight bg-transparent border-b border-transparent hover:border-[var(--border-strong)] focus:border-[var(--ink)] focus:outline-none min-w-0 w-full max-w-md py-0.5 truncate"
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => uploadInputRef.current?.click()}
                className="min-h-[44px] sm:min-h-[38px] px-3.5 text-sm font-medium rounded-lg border border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface-subtle)] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                Change photo
              </button>
              <button
                type="button"
                onClick={onSaveProject}
                className="min-h-[44px] sm:min-h-[38px] px-4 text-sm font-medium rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                {isDirty ? 'Save project' : 'Saved'}
              </button>
            </div>
          </div>

          {mixableCount === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg border border-[var(--match-none)]/40 bg-[var(--surface)] text-sm">
              <span className="text-[var(--match-none)] font-medium">
                No paints are enabled for mixing. Enable at least one paint in My Paints to generate recipes.
              </span>
              <button
                type="button"
                onClick={onGoToPaints}
                className="text-xs font-medium underline underline-offset-4 whitespace-nowrap"
              >
                Open My Paints
              </button>
            </div>
          )}

          {error && (
            <p className="text-sm text-[var(--match-none)]">{error}</p>
          )}

          {/* Main responsive workbench: Canvas viewport + Right Controls/Legend column */}
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
            {/* LEFT: View toolbar + Canvas */}
            <div className="space-y-3 min-w-0">
              {/* Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className="inline-flex p-1 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)] overflow-x-auto max-w-full"
                  role="tablist"
                  aria-label="Canvas view mode"
                >
                  {(
                    [
                      { id: 'original', label: 'Original', icon: Eye },
                      { id: 'map', label: 'Colour Map', icon: Layers },
                      { id: 'outlines', label: 'Outlines', icon: PenTool },
                      { id: 'side-by-side', label: 'Side by Side', icon: Columns2 },
                    ] as Array<{
                      id: CanvasViewMode;
                      label: string;
                      icon: typeof Eye;
                    }>
                  ).map((tab) => {
                    const Icon = tab.icon;
                    const active = viewMode === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => onChangeViewMode(tab.id)}
                        className={`min-h-[38px] px-3 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onToggleNumbers}
                    aria-pressed={showNumbers}
                    className={`min-h-[40px] sm:min-h-[38px] px-3 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                      showNumbers
                        ? 'border-[var(--ink)] bg-[var(--surface)] text-[var(--ink)]'
                        : 'border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <Hash className="w-3.5 h-3.5" />
                    Numbers
                  </button>

                  {selectedEntry && (
                    <button
                      type="button"
                      onClick={() => onSelectCluster(null)}
                      className="min-h-[40px] sm:min-h-[38px] px-3 text-xs font-medium rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      Show all
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Active highlight banner (inline, quiet) */}
              {selectedEntry && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono font-semibold tabular-nums">
                      #{selectedEntry.number}
                    </span>
                    <span
                      className="w-4 h-4 rounded-xs border border-[var(--border-strong)] shrink-0"
                      style={{ backgroundColor: selectedEntry.matchedHex }}
                    />
                    <span className="font-mono tabular-nums">
                      {selectedEntry.coveragePercent.toFixed(1)}% of canvas
                    </span>
                    <span aria-hidden="true">·</span>
                    <MatchRatingTag rating={selectedEntry.rating} />
                  </div>
                  <span className="text-[var(--ink-muted)] truncate">
                    {selectedEntry.recipe.length > 0
                      ? selectedEntry.recipe
                          .map((r) => `${r.percent}% ${r.paintName}`)
                          .join(' · ')
                      : 'No mixable paints enabled'}
                  </span>
                </div>
              )}

              {/* Deterministic progress indicator */}
              {processing && (
                <div className="space-y-1.5 px-4 py-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)]">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--ink)] font-medium">
                      {processing.stage}
                    </span>
                    <span className="font-mono text-[var(--ink-muted)] tabular-nums">
                      {processing.percent}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent)] transition-[width] duration-150"
                      style={{ width: `${Math.max(4, processing.percent)}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Interactive Canvas */}
              {mapData ? (
                <StudioCanvas
                  mapData={mapData}
                  palette={palette}
                  viewMode={viewMode}
                  showNumbers={showNumbers}
                  selectedCluster={selectedCluster}
                  theme={theme}
                  onSelectCluster={onSelectCluster}
                />
              ) : (
                <div className="h-72 rounded-xl border border-[var(--border)] bg-[var(--surface)] flex items-center justify-center text-sm text-[var(--ink-muted)]">
                  Preparing your colour map…
                </div>
              )}

              <p className="text-xs text-[var(--ink-muted)]">
                Tap any area on the canvas (or a row in the legend) to highlight everywhere that colour is used and dim the rest.
              </p>
            </div>

            {/* RIGHT: Controls + Numbered Recipe Legend */}
            <aside className="space-y-5 min-w-0">
              {/* Controls block */}
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="ctrl-colors" className="font-medium">
                      Colours
                    </label>
                    <span className="font-mono text-[var(--ink-muted)] tabular-nums">
                      {settings.colorCount}
                    </span>
                  </div>
                  <input
                    id="ctrl-colors"
                    type="range"
                    min={5}
                    max={30}
                    value={settings.colorCount}
                    onChange={(e) =>
                      onChangeSettings({
                        ...settings,
                        colorCount: Number(e.target.value),
                      })
                    }
                    className="studio-slider"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="ctrl-smooth" className="font-medium">
                      Smooth tiny regions
                    </label>
                    <span className="font-mono text-[var(--ink-muted)] tabular-nums">
                      {settings.minRegionSize === 0
                        ? 'Off'
                        : settings.minRegionSize}
                    </span>
                  </div>
                  <input
                    id="ctrl-smooth"
                    type="range"
                    min={0}
                    max={160}
                    step={4}
                    value={settings.minRegionSize}
                    onChange={(e) =>
                      onChangeSettings({
                        ...settings,
                        minRegionSize: Number(e.target.value),
                      })
                    }
                    className="studio-slider"
                  />
                </div>

                <div className="pt-3 border-t border-[var(--border)] space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium">Max paints per mix</span>
                    <div className="inline-flex p-0.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--border)]">
                      {([1, 2, 3] as const).map((cap) => (
                        <button
                          key={cap}
                          type="button"
                          onClick={() =>
                            onChangeSettings({ ...settings, maxMixPaints: cap })
                          }
                          className={`min-w-[32px] min-h-[28px] px-2 text-xs font-mono font-medium rounded-sm transition-colors ${
                            settings.maxMixPaints === cap
                              ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                              : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                          }`}
                        >
                          {cap}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="ctrl-simplicity" className="font-medium">
                        Mix simplicity
                      </label>
                      <span className="text-[var(--ink-muted)]">
                        {settings.simplicity <= 15
                          ? 'Closest match'
                          : settings.simplicity >= 75
                          ? 'Simpler mixes'
                          : 'Balanced'}
                      </span>
                    </div>
                    <input
                      id="ctrl-simplicity"
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={settings.simplicity}
                      onChange={(e) =>
                        onChangeSettings({
                          ...settings,
                          simplicity: Number(e.target.value),
                        })
                      }
                      className="studio-slider"
                    />
                  </div>
                </div>
              </div>

              {/* Numbered Colour Legend & Recipes */}
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden flex flex-col lg:max-h-[58vh]">
                <div className="px-4 py-3 border-b border-[var(--border)] flex items-baseline justify-between gap-2 shrink-0">
                  <h2 className="font-display text-sm font-semibold">
                    Legend & recipes
                  </h2>
                  <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                    {summary.close} close · {summary.rough} rough
                    {summary.none > 0 ? ` · ${summary.none} unmatch` : ''}
                  </span>
                </div>

                <div className="divide-y divide-[var(--border)] overflow-y-auto">
                  {palette.map((entry) => {
                    const isSelected = selectedCluster === entry.clusterIndex;
                    return (
                      <button
                        key={entry.clusterIndex}
                        ref={(el) => {
                          if (el)
                            legendRowRefs.current.set(entry.clusterIndex, el);
                          else
                            legendRowRefs.current.delete(entry.clusterIndex);
                        }}
                        type="button"
                        onClick={() =>
                          onSelectCluster(
                            isSelected ? null : entry.clusterIndex
                          )
                        }
                        className={`w-full text-left px-4 py-3 transition-colors flex items-start gap-3 cursor-pointer ${
                          isSelected
                            ? 'bg-[var(--surface-subtle)]'
                            : 'hover:bg-[var(--surface-subtle)]/60'
                        }`}
                      >
                        {/* Map number */}
                        <span className="font-mono text-xs font-semibold w-6 text-right pt-0.5 text-[var(--ink-muted)] tabular-nums shrink-0">
                          {entry.number}
                        </span>

                        {/* Split swatch: target (left) vs predicted mix (right) */}
                        <div
                          className="w-10 h-10 rounded-md border border-[var(--border-strong)] overflow-hidden grid grid-cols-2 shrink-0"
                          title={`Target ${entry.targetHex} vs. Mix ${entry.matchedHex}`}
                        >
                          <span style={{ backgroundColor: entry.targetHex }} />
                          <span style={{ backgroundColor: entry.matchedHex }} />
                        </div>

                        {/* Metrics & percentages-only recipe */}
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <MatchRatingTag rating={entry.rating} />
                            <span className="font-mono text-xs font-medium text-[var(--ink)] tabular-nums">
                              {entry.coveragePercent.toFixed(1)}%
                            </span>
                          </div>

                          <div className="text-xs text-[var(--ink)] leading-snug">
                            {entry.recipe.length > 0 ? (
                              entry.recipe.map((part, idx) => (
                                <span key={`${part.paintId}-${idx}`}>
                                  {idx > 0 && (
                                    <span className="text-[var(--ink-muted)] mx-1">
                                      /
                                    </span>
                                  )}
                                  <span className="font-mono font-medium tabular-nums">
                                    {part.percent}%
                                  </span>{' '}
                                  <span>{part.paintName}</span>
                                </span>
                              ))
                            ) : (
                              <span className="text-[var(--ink-muted)]">
                                No mixable paints available
                              </span>
                            )}
                          </div>

                          <div className="text-[11px] font-mono text-[var(--ink-muted)] tabular-nums">
                            {entry.targetHex} → {entry.matchedHex}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}
