import { useMemo, useRef, useState } from 'react';
import {
  Download,
  Pipette,
  Plus,
  Search,
  Upload,
} from 'lucide-react';
import { PAINT_CATEGORIES, type Paint, type PaintCategory } from '../types';
import {
  buildBackupBundle,
  parseAndValidateBackup,
  triggerJsonDownload,
} from '../utils/storage';
import { PaintModal } from './PaintModal';

interface InventoryViewProps {
  paints: Paint[];
  onSavePaint: (paint: Paint) => void;
  onDeletePaint: (id: string) => void;
  onImportPaints: (paints: Paint[], mode: 'merge' | 'replace') => void;
  onNotify: (msg: string) => void;
}

export function InventoryView({
  paints,
  onSavePaint,
  onDeletePaint,
  onImportPaints,
  onNotify,
}: InventoryViewProps) {
  const importInputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<PaintCategory | 'All'>('All');
  const [editing, setEditing] = useState<{
    paint: Paint | null;
    openSampler: boolean;
  } | null>(null);
  const [pendingImport, setPendingImport] = useState<Paint[] | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const mixableCount = useMemo(
    () => paints.filter((p) => p.mixable).length,
    [paints]
  );
  const sampledCount = useMemo(
    () => paints.filter((p) => p.calibration === 'sampled').length,
    [paints]
  );

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = paints.filter((p) => {
      if (selectedCategory !== 'All' && p.category !== selectedCategory)
        return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.notes.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });

    const groups: Array<{ category: PaintCategory; items: Paint[] }> = [];
    for (const cat of PAINT_CATEGORIES) {
      const items = filtered.filter((p) => p.category === cat);
      if (items.length > 0) groups.push({ category: cat, items });
    }
    return groups;
  }, [paints, query, selectedCategory]);

  const handleExportInventory = () => {
    const bundle = buildBackupBundle({ paints });
    triggerJsonDownload(
      bundle,
      `paint-planner-inventory-${new Date().toISOString().slice(0, 10)}.json`
    );
    onNotify(`Exported ${paints.length} inventory items.`);
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      const parsed = parseAndValidateBackup(text);
      if (!parsed.hasPaints || parsed.paints.length === 0) {
        setImportError('No valid paints were found in that file.');
        return;
      }
      setPendingImport(parsed.paints);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Could not import this file.'
      );
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-12 space-y-6">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
            My Paints
          </h1>
          <p className="text-sm text-[var(--ink-muted)] flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
            <span>{paints.length} items</span>
            <span aria-hidden="true">·</span>
            <span>{mixableCount} used in mixes</span>
            <span aria-hidden="true">·</span>
            <span>{sampledCount} sampled from swatch photos</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportInventory}
            className="min-h-[44px] sm:min-h-[40px] px-3.5 text-sm font-medium rounded-lg border border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface-subtle)] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Export
          </button>
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="min-h-[44px] sm:min-h-[40px] px-3.5 text-sm font-medium rounded-lg border border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface-subtle)] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            Import
          </button>
          <button
            type="button"
            onClick={() => setEditing({ paint: null, openSampler: false })}
            className="min-h-[44px] sm:min-h-[40px] px-4 text-sm font-medium rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add paint
          </button>
        </div>
      </div>

      {importError && (
        <p className="text-sm text-[var(--match-none)]">{importError}</p>
      )}

      {/* Search + Category filter strip */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative w-full lg:w-72 shrink-0">
          <Search className="w-4 h-4 text-[var(--ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search paints or containers…"
            className="w-full min-h-[44px] sm:min-h-[40px] pl-9 pr-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--ink)] focus:border-[var(--ink)] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
          {(['All', ...PAINT_CATEGORIES] as const).map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[38px] px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'bg-[var(--surface-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {cat === 'Whites, Greys, Blacks & Metallics'
                  ? 'Whites & Blacks'
                  : cat === 'Blues, Purples & Magentas'
                  ? 'Blues & Purples'
                  : cat === 'Browns & Earth Tones'
                  ? 'Browns & Earth'
                  : cat === 'Reds, Pinks & Maroons'
                  ? 'Reds & Pinks'
                  : cat === 'Mediums & Varnishes'
                  ? 'Mediums'
                  : cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Swatch calibration hint */}
      {sampledCount < mixableCount && (
        <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
          Your 33 paints start with studio colour estimates. Tap the pipette button on any paint to sample a photo of your real dried swatch (with optional white-paper lighting correction).
        </p>
      )}

      {/* Grouped inventory list */}
      {grouped.length === 0 ? (
        <div className="border border-[var(--border)] rounded-xl bg-[var(--surface)] p-10 text-center space-y-3">
          <p className="text-sm font-medium">No paints match your filter.</p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSelectedCategory('All');
            }}
            className="text-sm text-[var(--ink-muted)] hover:text-[var(--ink)] underline underline-offset-4"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="space-y-8">
          {grouped.map((group) => (
            <section key={group.category} className="space-y-2.5">
              <div className="flex items-baseline justify-between gap-4 border-b border-[var(--border)] pb-2">
                <h2 className="font-display text-base font-semibold">
                  {group.category}
                </h2>
                <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                  {group.items.length}
                </span>
              </div>

              <div className="divide-y divide-[var(--border)] bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
                {group.items.map((paint) => (
                  <div
                    key={paint.id}
                    className="flex items-center gap-3.5 px-4 py-3 hover:bg-[var(--surface-subtle)]/60 transition-colors"
                  >
                    {/* Clickable colour swatch chip */}
                    <button
                      type="button"
                      onClick={() =>
                        setEditing({ paint, openSampler: true })
                      }
                      className="w-11 h-11 rounded-lg border border-[var(--border-strong)] shrink-0 cursor-pointer hover:scale-[1.03] transition-transform"
                      style={{ backgroundColor: paint.hex }}
                      aria-label={`Sample swatch photo for ${paint.name}`}
                      title="Sample from swatch photo"
                    />

                    {/* Details */}
                    <button
                      type="button"
                      onClick={() =>
                        setEditing({ paint, openSampler: false })
                      }
                      className="flex-1 min-w-0 text-left space-y-0.5 cursor-pointer"
                    >
                      <div className="text-sm font-medium text-[var(--ink)] truncate">
                        {paint.name}
                      </div>
                      <div className="text-xs text-[var(--ink-muted)] truncate">
                        {paint.notes ? `${paint.notes} · ` : ''}
                        {paint.opacity}
                      </div>
                      <div className="text-xs text-[var(--ink-muted)] flex items-center gap-2 tabular-nums">
                        <span className="font-mono">{paint.hex}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {paint.calibration === 'sampled'
                            ? 'Sampled'
                            : 'Estimated'}
                        </span>
                        {!paint.mixable && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Excluded from mixes</span>
                          </>
                        )}
                      </div>
                    </button>

                    {/* Right actions: Quick swatch sample + mix toggle */}
                    <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setEditing({ paint, openSampler: true })
                        }
                        className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors"
                        aria-label={`Sample swatch for ${paint.name}`}
                        title="Sample swatch photo"
                      >
                        <Pipette className="w-4 h-4" />
                      </button>

                      <label
                        className="hidden sm:flex items-center gap-2 pl-2 text-xs text-[var(--ink-muted)] cursor-pointer select-none"
                        title="Include in automatic mixes"
                      >
                        <input
                          type="checkbox"
                          checked={paint.mixable}
                          onChange={(e) =>
                            onSavePaint({
                              ...paint,
                              mixable: e.target.checked,
                              updatedAt: Date.now(),
                            })
                          }
                          className="w-4 h-4 accent-[var(--ink)] cursor-pointer"
                        />
                        <span>Mix</span>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <input
        ref={importInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          handleImportFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {editing && (
        <PaintModal
          paint={editing.paint}
          openSamplerInitially={editing.openSampler}
          onSave={(saved) => {
            onSavePaint(saved);
            setEditing(null);
          }}
          onDelete={(id) => {
            onDeletePaint(id);
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}

      {/* Import confirmation modal */}
      {pendingImport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
            <h2 className="font-display text-lg font-semibold">
              Import paint inventory
            </h2>
            <p className="text-sm text-[var(--ink-muted)]">
              Found <span className="font-mono text-[var(--ink)]">{pendingImport.length}</span> valid paints. Would you like to merge them into your current inventory or replace it?
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingImport(null)}
                className="min-h-[40px] px-4 text-sm font-medium rounded-lg border border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onImportPaints(pendingImport, 'merge');
                  setPendingImport(null);
                }}
                className="min-h-[40px] px-4 text-sm font-medium rounded-lg border border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]"
              >
                Merge
              </button>
              <button
                type="button"
                onClick={() => {
                  onImportPaints(pendingImport, 'replace');
                  setPendingImport(null);
                }}
                className="min-h-[40px] px-4 text-sm font-medium rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
              >
                Replace all
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
