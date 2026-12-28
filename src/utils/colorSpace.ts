import {
  converter,
  differenceEuclidean,
  formatHex,
  parse,
} from 'culori';
import type { MatchRating } from '../types';

export type RGB = [number, number, number]; // 0–255
export type OKLab = [number, number, number]; // L: 0–1, a/b: roughly -0.4 to 0.4

const toOklabCulori = converter('oklab');
const toRgbCulori = converter('rgb');
export const diffOklabCulori = differenceEuclidean('oklab');

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function hexToRgb(hex: string): RGB {
  const parsed = toRgbCulori(hex.trim());
  if (!parsed) return [128, 128, 128];
  return [
    clamp(Math.round(parsed.r * 255), 0, 255),
    clamp(Math.round(parsed.g * 255), 0, 255),
    clamp(Math.round(parsed.b * 255), 0, 255),
  ];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const hex = formatHex({
    mode: 'rgb',
    r: clamp(r / 255, 0, 1),
    g: clamp(g / 255, 0, 1),
    b: clamp(b / 255, 0, 1),
  });
  return (hex ?? '#808080').toUpperCase();
}

export function isValidHex(hex: string): boolean {
  if (!/^#([0-9A-Fa-f]{6})$/.test(hex.trim())) return false;
  return Boolean(parse(hex.trim()));
}

/** sRGB [0..1] to linear RGB [0..1] (used for white-paper chromatic adaptation & contrast) */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** linear RGB [0..1] to sRGB [0..1] */
export function linearToSrgb(c: number): number {
  const v = clamp(c, 0, 1);
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

/**
 * Convert sRGB [0..255] to OKLab via `culori`.
 */
export function rgbToOklab(r: number, g: number, b: number): OKLab {
  const res = toOklabCulori({
    mode: 'rgb',
    r: clamp(r / 255, 0, 1),
    g: clamp(g / 255, 0, 1),
    b: clamp(b / 255, 0, 1),
  });
  if (!res) return [0.5, 0, 0];
  return [res.l, res.a, res.b];
}

/**
 * Convert hex colour string to OKLab via `culori`.
 */
export function hexToOklab(hex: string): OKLab {
  const res = toOklabCulori(hex.trim());
  if (!res) return [0.5, 0, 0];
  return [res.l, res.a, res.b];
}

/**
 * Convert OKLab coordinates back to sRGB [0..255] via `culori`.
 */
export function oklabToRgb(l: number, a: number, b: number): RGB {
  const res = toRgbCulori({ mode: 'oklab', l, a, b });
  if (!res) return [128, 128, 128];
  return [
    clamp(Math.round(res.r * 255), 0, 255),
    clamp(Math.round(res.g * 255), 0, 255),
    clamp(Math.round(res.b * 255), 0, 255),
  ];
}

/**
 * Perceptual OKLab Euclidean colour difference powered by `culori`.
 */
export function deltaEOK(a: OKLab, b: OKLab): number {
  return diffOklabCulori(
    { mode: 'oklab', l: a[0], a: a[1], b: a[2] },
    { mode: 'oklab', l: b[0], a: b[1], b: b[2] }
  );
}

/**
 * Perceptual OKLab Euclidean distance between two hex strings via `culori`.
 */
export function deltaEOKHex(hexA: string, hexB: string): number {
  return diffOklabCulori(hexA, hexB);
}

/**
 * Perceptual match rating from culori OKLab ΔE:
 * - <= 0.045: Close match
 * - <= 0.095: Rough match
 * - > 0.095:  Can't match with owned mixable paints
 */
export function getMatchRating(deltaE: number): MatchRating {
  if (deltaE <= 0.045) return 'close';
  if (deltaE <= 0.095) return 'rough';
  return 'none';
}

export function getMatchRatingLabel(rating: MatchRating): string {
  switch (rating) {
    case 'close':
      return 'Close';
    case 'rough':
      return 'Rough';
    case 'none':
      return "Can't match";
  }
}

/**
 * Returns black or white text colour for high contrast on top of a hex swatch.
 */
export function getContrastTextHex(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  const L =
    0.2126 * srgbToLinear(r / 255) +
    0.7152 * srgbToLinear(g / 255) +
    0.0722 * srgbToLinear(b / 255);
  return L > 0.36 ? '#171719' : '#FFFFFF';
}

/**
 * White-paper lighting correction via diagonal chromatic adaptation in linear RGB.
 * Maps the sampled white paper reference towards neutral D65 white (#F8F8F8),
 * clamping gain ratios to prevent extreme noise amplification.
 */
export function applyWhitePaperCorrection(sampleRgb: RGB, whiteRgb: RGB): RGB {
  const targetWhiteLinear = srgbToLinear(248 / 255);
  const wr = Math.max(0.08, srgbToLinear(clamp(whiteRgb[0] / 255, 0, 1)));
  const wg = Math.max(0.08, srgbToLinear(clamp(whiteRgb[1] / 255, 0, 1)));
  const wb = Math.max(0.08, srgbToLinear(clamp(whiteRgb[2] / 255, 0, 1)));

  const gainR = clamp(targetWhiteLinear / wr, 0.4, 2.5);
  const gainG = clamp(targetWhiteLinear / wg, 0.4, 2.5);
  const gainB = clamp(targetWhiteLinear / wb, 0.4, 2.5);

  const sr = srgbToLinear(clamp(sampleRgb[0] / 255, 0, 1));
  const sg = srgbToLinear(clamp(sampleRgb[1] / 255, 0, 1));
  const sb = srgbToLinear(clamp(sampleRgb[2] / 255, 0, 1));

  return [
    Math.round(linearToSrgb(sr * gainR) * 255),
    Math.round(linearToSrgb(sg * gainG) * 255),
    Math.round(linearToSrgb(sb * gainB) * 255),
  ];
}

/**
 * Largest-remainder rounding so recipe percentages ALWAYS sum to 100%.
 */
export function roundWeightsToPercentages(weights: number[]): number[] {
  const total = weights.reduce((acc, w) => acc + Math.max(0, w), 0);
  if (total <= 0) {
    return weights.map((_, i) => (i === 0 ? 100 : 0));
  }
  const exact = weights.map((w) => (Math.max(0, w) / total) * 100);
  const floored = exact.map((e) => Math.floor(e));
  let remainder = 100 - floored.reduce((acc, v) => acc + v, 0);

  const order = exact
    .map((e, i) => ({ i, frac: e - Math.floor(e) }))
    .sort((a, b) => (b.frac !== a.frac ? b.frac - a.frac : a.i - b.i));

  for (let k = 0; k < order.length && remainder > 0; k++) {
    floored[order[k].i] += 1;
    remainder -= 1;
  }
  return floored;
}
