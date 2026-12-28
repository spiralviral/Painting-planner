import { useState } from 'react';
import { Pipette, Trash2, X } from 'lucide-react';
import {
  PAINT_CATEGORIES,
  PAINT_OPACITIES,
  type Paint,
  type PaintCategory,
  type PaintOpacity,
  type SwatchCalibration,
} from '../types';
import { isValidHex } from '../utils/colorSpace';
import { SwatchSamplerModal } from './SwatchSamplerModal';

interface PaintModalProps {
  /** Existing paint when editing, or null when adding a new paint */
  paint: Paint | null;
  onSave: (paint: Paint) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
  /** Open the swatch photo sampler immediately on mount */
  openSamplerInitially?: boolean;
}

export function PaintModal({
  paint,
  onSave,
  onDelete,
  onClose,
  openSamplerInitially = false,
}: PaintModalProps) {
  const [name, setName] = useState(paint?.name ?? '');
  const [notes, setNotes] = useState(paint?.notes ?? '');
  const [category, setCategory] = useState<PaintCategory>(
    paint?.category ?? 'Yellows & Greens'
  );
  const [opacity, setOpacity] = useState<PaintOpacity>(
    paint?.opacity ?? 'Opaque'
  );
  const [hex, setHex] = useState(paint?.hex ?? '#C8923A');
  const [hexInput, setHexInput] = useState(paint?.hex ?? '#C8923A');
  const [calibration, setCalibration] = useState<SwatchCalibration>(
    paint?.calibration ?? 'estimated'
  );
  const [mixable, setMixable] = useState<boolean>(paint?.mixable ?? true);
  const [swatchPhoto, setSwatchPhoto] = useState<string | undefined>(
    paint?.swatchPhoto
  );
  const [showSampler, setShowSampler] = useState(openSamplerInitially);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleHexTextChange = (val: string) => {
    setHexInput(val);
    const normalized = val.startsWith('#') ? val : `#${val}`;
    if (isValidHex(normalized)) {
      setHex(normalized.toUpperCase());
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter a paint name.');
      return;
    }
    const finalHex = hex.startsWith('#') ? hex : `#${hex}`;
    if (!isValidHex(finalHex)) {
      setError('Please enter a valid 6-digit hex colour (for example #C8923A).');
      return;
    }

    onSave({
      id: paint?.id ?? `paint-${crypto.randomUUID()}`,
      name: name.trim(),
      notes: notes.trim(),
      category,
      opacity,
      hex: finalHex.toUpperCase(),
      calibration,
      mixable,
      swatchPhoto,
      updatedAt: Date.now(),
    });
  };

  return (
    <>
      <div
        className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-label={paint ? 'Edit paint' : 'Add paint'}
      >
        <form
          onSubmit={handleSubmit}
          className="w-full sm:max-w-lg max-h-[92vh] flex flex-col bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl overflow-hidden"
        >
          <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-[var(--border)] shrink-0">
            <h2 className="font-display text-lg font-semibold">
              {paint ? 'Edit paint' : 'Add paint'}
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors"
              aria-label="Close dialog"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {/* Colour preview + swatch sampler action */}
            <div className="flex items-center gap-4">
              <div
                className="w-20 h-20 rounded-lg border border-[var(--border-strong)] shrink-0"
                style={{ backgroundColor: hex }}
              />
              <div className="flex-1 space-y-2 min-w-0">
                <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                  <span className="font-mono text-[var(--ink)] font-medium">
                    {hex}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {calibration === 'sampled'
                      ? 'Sampled swatch'
                      : 'Estimated colour'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSampler(true)}
                  className="min-h-[44px] sm:min-h-[38px] px-3.5 text-sm font-medium rounded-lg border border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface-subtle)] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Pipette className="w-4 h-4" />
                  Sample from swatch photo
                </button>
              </div>
            </div>

            {/* Name */}
            <div className="space-y-1.5">
              <label
                htmlFor="paint-name"
                className="text-xs font-medium text-[var(--ink-muted)] block"
              >
                Paint name
              </label>
              <input
                id="paint-name"
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
                placeholder="e.g. 492 Yellow Ochre"
                className="w-full min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] text-[var(--ink)] text-sm focus:border-[var(--ink)] focus:outline-none"
                required
              />
            </div>

            {/* Container / size notes */}
            <div className="space-y-1.5">
              <label
                htmlFor="paint-notes"
                className="text-xs font-medium text-[var(--ink-muted)] block"
              >
                Brand, container & size (optional)
              </label>
              <input
                id="paint-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Camel Fabrica Acrylic jar (500 ml)"
                className="w-full min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] text-[var(--ink)] text-sm focus:border-[var(--ink)] focus:outline-none"
              />
            </div>

            {/* Category + Opacity */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="paint-category"
                  className="text-xs font-medium text-[var(--ink-muted)] block"
                >
                  Colour group
                </label>
                <select
                  id="paint-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as PaintCategory)}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] text-[var(--ink)] text-sm focus:border-[var(--ink)] focus:outline-none"
                >
                  {PAINT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="paint-opacity"
                  className="text-xs font-medium text-[var(--ink-muted)] block"
                >
                  Opacity
                </label>
                <select
                  id="paint-opacity"
                  value={opacity}
                  onChange={(e) => setOpacity(e.target.value as PaintOpacity)}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] text-[var(--ink)] text-sm focus:border-[var(--ink)] focus:outline-none"
                >
                  {PAINT_OPACITIES.map((op) => (
                    <option key={op} value={op}>
                      {op}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Manual colour picker + hex */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="paint-hex"
                  className="text-xs font-medium text-[var(--ink-muted)] block"
                >
                  Hex colour
                </label>
                <input
                  id="paint-hex"
                  type="text"
                  value={hexInput}
                  onChange={(e) => handleHexTextChange(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] text-[var(--ink)] text-sm font-mono focus:border-[var(--ink)] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="paint-picker"
                  className="text-xs font-medium text-[var(--ink-muted)] block"
                >
                  Quick adjust
                </label>
                <input
                  id="paint-picker"
                  type="color"
                  value={hex}
                  onChange={(e) => {
                    const next = e.target.value.toUpperCase();
                    setHex(next);
                    setHexInput(next);
                    setCalibration('estimated');
                  }}
                  className="w-full h-[44px] sm:h-[40px] rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] p-1 cursor-pointer"
                />
              </div>
            </div>

            {/* Mixable toggle */}
            <label className="flex items-start gap-3 pt-2 cursor-pointer">
              <input
                type="checkbox"
                checked={mixable}
                onChange={(e) => setMixable(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-[var(--ink)] cursor-pointer"
              />
              <span className="text-sm leading-snug">
                <span className="font-medium block">
                  Include in automatic colour mixes
                </span>
                <span className="text-xs text-[var(--ink-muted)]">
                  Keep off for primers (Gesso), pouring medium, varnishes, and metallics so recipes stay realistic.
                </span>
              </span>
            </label>

            {error && (
              <p className="text-xs text-[var(--match-none)]">{error}</p>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-[var(--border)] bg-[var(--surface)] shrink-0 pb-safe">
            {paint && onDelete ? (
              confirmDelete ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[var(--match-none)]">
                    Delete?
                  </span>
                  <button
                    type="button"
                    onClick={() => onDelete(paint.id)}
                    className="min-h-[38px] px-3 text-xs font-medium rounded-lg bg-[var(--match-none)] text-white whitespace-nowrap"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[38px] px-2 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] whitespace-nowrap"
                  >
                    Keep
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="min-h-[44px] sm:min-h-[40px] px-3 text-sm text-[var(--match-none)] hover:bg-[var(--surface-subtle)] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete
                </button>
              )
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] sm:min-h-[40px] px-4 text-sm font-medium rounded-lg border border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] sm:min-h-[40px] px-5 text-sm font-medium rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap"
              >
                Save paint
              </button>
            </div>
          </div>
        </form>
      </div>

      {showSampler && (
        <SwatchSamplerModal
          paintName={name.trim() || 'New paint'}
          currentHex={hex}
          initialPhoto={swatchPhoto}
          onApply={(sampledHex, photo) => {
            setHex(sampledHex);
            setHexInput(sampledHex);
            setCalibration('sampled');
            if (photo) setSwatchPhoto(photo);
            setShowSampler(false);
          }}
          onClose={() => setShowSampler(false)}
        />
      )}
    </>
  );
}
