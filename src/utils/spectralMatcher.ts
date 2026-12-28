/**
 * Precomputed spectral.js paint mix gamut + culori OKLab matcher.
 *
 * - `spectral.js` (rvanwijnen/spectral.js, MIT License, Copyright (c) 2025 Ronald van Wijnen)
 *   predicts all 1-, 2-, and 3-paint Kubelka-Munk mixes strictly from the user's own
 *   mixable paints.
 * - `culori` (evercoder/culori, MIT License) converts colours to OKLab and computes
 *   perceptual Euclidean OKLab distance (`differenceEuclidean('oklab')`).
 *
 * See src/utils/THIRD_PARTY_LICENSES.md for complete license notices.
 */

import { Color, mix } from 'spectral.js';
import type { MatchRating, MixPart, Paint } from '../types';
import {
  diffOklabCulori,
  getMatchRating,
  hexToOklab,
  roundWeightsToPercentages,
} from './colorSpace';

export interface SpectralMatchResult {
  matchedHex: string;
  deltaE: number;
  rating: MatchRating;
  recipe: MixPart[];
}

export interface PrecomputedMixTable {
  /** Signature of sorted mixable paint IDs + hexes used to cache the table */
  signature: string;
  /** Deduplicated mixable owned paints */
  paints: Paint[];
  /** Number of precomputed 1-, 2-, and 3-paint entries */
  count: number;
  /** Flat typed arrays for ultra-fast OKLab scanning in the worker */
  oklabL: Float32Array;
  oklabA: Float32Array;
  oklabB: Float32Array;
  /** 1, 2, or 3 paints in this mix */
  paintCount: Uint8Array;
  /** Paint index references (-1 when unused) */
  idx0: Int16Array;
  idx1: Int16Array;
  idx2: Int16Array;
  /** Exact integer percentages summing to 100% */
  pct0: Uint8Array;
  pct1: Uint8Array;
  pct2: Uint8Array;
}

/**
 * Deterministic signature of all owned mixable paints.
 * Whenever this signature is unchanged, the worker reuses the cached mix table.
 */
export function getInventoryMixSignature(inventory: Paint[]): string {
  return inventory
    .filter((p) => p.mixable)
    .map((p) => `${p.id}:${p.hex.toUpperCase()}`)
    .sort()
    .join('|');
}

/**
 * Maps the user's 0–100 simplicity slider to an OKLab ΔE penalty per added paint.
 */
export function simplicityToPenalty(simplicity: number): number {
  const s = Math.max(0, Math.min(100, simplicity)) / 100;
  return s * 0.042;
}

const TWO_PAINT_RATIOS: ReadonlyArray<[number, number]> = [
  [10, 90],
  [20, 80],
  [30, 70],
  [40, 60],
  [50, 50],
  [60, 40],
  [70, 30],
  [80, 20],
  [90, 10],
];

const THREE_PAINT_RATIOS: ReadonlyArray<[number, number, number]> = [
  [34, 33, 33],
  [60, 20, 20],
  [20, 60, 20],
  [20, 20, 60],
  [50, 25, 25],
  [25, 50, 25],
  [25, 25, 50],
];

/**
 * Precompute a comprehensive Kubelka-Munk gamut table of 1-, 2-, and 3-paint
 * mixes strictly from the user's mixable owned paints using `spectral.js`.
 *
 * For 28 mixable paints, this produces:
 * - 28 single paints
 * - 3,402 two-paint mixes (all pairs × 9 ratios from 10% to 90%)
 * - up to 22,932 three-paint mixes (all triplets × 7 simplex ratios)
 * Each entry stores OKLab coordinates converted via `culori`.
 */
export function buildSpectralMixTable(
  inventory: Paint[],
  onProgress?: (pct: number) => void
): PrecomputedMixTable {
  const signature = getInventoryMixSignature(inventory);

  // Strictly owned & mixable paints only, sorted deterministically
  const usable = inventory
    .filter((p) => p.mixable)
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id));

  // Deduplicate identical hex values so search stays compact & deterministic
  const paints: Paint[] = [];
  const colors: Color[] = [];
  const seenHex = new Set<string>();
  for (const paint of usable) {
    const key = paint.hex.toUpperCase();
    if (seenHex.has(key)) continue;
    seenHex.add(key);
    paints.push(paint);
    colors.push(new Color(key));
  }

  const n = paints.length;
  const singlesCount = n;
  const pairsCount = n >= 2 ? ((n * (n - 1)) / 2) * TWO_PAINT_RATIOS.length : 0;

  // Guard triplet explosion only if a user adds a huge library (>34 distinct hexes)
  const useThreePaintRatios =
    n >= 3 && n <= 22
      ? THREE_PAINT_RATIOS
      : n >= 3 && n <= 32
      ? THREE_PAINT_RATIOS
      : THREE_PAINT_RATIOS.slice(0, 4);

  const tripletsCount =
    n >= 3
      ? ((n * (n - 1) * (n - 2)) / 6) * useThreePaintRatios.length
      : 0;

  const total = singlesCount + pairsCount + tripletsCount;

  const oklabL = new Float32Array(total);
  const oklabA = new Float32Array(total);
  const oklabB = new Float32Array(total);
  const paintCount = new Uint8Array(total);
  const idx0 = new Int16Array(total);
  const idx1 = new Int16Array(total);
  const idx2 = new Int16Array(total);
  const pct0 = new Uint8Array(total);
  const pct1 = new Uint8Array(total);
  const pct2 = new Uint8Array(total);

  let cursor = 0;

  // 1-paint entries
  for (let i = 0; i < n; i++) {
    const lab = hexToOklab(paints[i].hex);
    oklabL[cursor] = lab[0];
    oklabA[cursor] = lab[1];
    oklabB[cursor] = lab[2];
    paintCount[cursor] = 1;
    idx0[cursor] = i;
    idx1[cursor] = -1;
    idx2[cursor] = -1;
    pct0[cursor] = 100;
    pct1[cursor] = 0;
    pct2[cursor] = 0;
    cursor++;
  }

  onProgress?.(68);

  // 2-paint entries predicted via spectral.js
  for (let i = 0; i < n; i++) {
    const ci = colors[i];
    for (let j = i + 1; j < n; j++) {
      const cj = colors[j];
      for (let r = 0; r < TWO_PAINT_RATIOS.length; r++) {
        const [p0, p1] = TWO_PAINT_RATIOS[r];
        const m = mix([ci, p0 / 100], [cj, p1 / 100]);
        const lab = m.OKLab;
        oklabL[cursor] = lab[0];
        oklabA[cursor] = lab[1];
        oklabB[cursor] = lab[2];
        paintCount[cursor] = 2;
        idx0[cursor] = i;
        idx1[cursor] = j;
        idx2[cursor] = -1;
        pct0[cursor] = p0;
        pct1[cursor] = p1;
        pct2[cursor] = 0;
        cursor++;
      }
    }
  }

  onProgress?.(76);

  // 3-paint entries predicted via spectral.js
  const reportEvery = Math.max(2000, Math.floor(tripletsCount / 4));
  let doneTriplets = 0;

  for (let i = 0; i < n; i++) {
    const ci = colors[i];
    for (let j = i + 1; j < n; j++) {
      const cj = colors[j];
      for (let k = j + 1; k < n; k++) {
        const ck = colors[k];
        for (let r = 0; r < useThreePaintRatios.length; r++) {
          const [p0, p1, p2] = useThreePaintRatios[r];
          const m = mix([ci, p0 / 100], [cj, p1 / 100], [ck, p2 / 100]);
          const lab = m.OKLab;
          oklabL[cursor] = lab[0];
          oklabA[cursor] = lab[1];
          oklabB[cursor] = lab[2];
          paintCount[cursor] = 3;
          idx0[cursor] = i;
          idx1[cursor] = j;
          idx2[cursor] = k;
          pct0[cursor] = p0;
          pct1[cursor] = p1;
          pct2[cursor] = p2;
          cursor++;
          doneTriplets++;
        }
        if (onProgress && doneTriplets % reportEvery === 0 && tripletsCount > 0) {
          onProgress(76 + Math.round((doneTriplets / tripletsCount) * 14));
        }
      }
    }
  }

  return {
    signature,
    paints,
    count: cursor,
    oklabL,
    oklabA,
    oklabB,
    paintCount,
    idx0,
    idx1,
    idx2,
    pct0,
    pct1,
    pct2,
  };
}

/**
 * Match target hex colours against a precomputed `spectral.js` mix table
 * using `culori` OKLab coordinates & Euclidean difference formula.
 *
 * Also performs a quick deterministic local ratio polish on the winning
 * mix (still via `spectral.js` + `culori`) so recipes feel ultra-accurate
 * while remaining instantaneous to recompute when sliding simplicity or N.
 */
export function matchTargetsFromTable(
  targetHexes: string[],
  table: PrecomputedMixTable,
  simplicity: number,
  maxMixPaints: 1 | 2 | 3,
  onProgress?: (pct: number) => void
): SpectralMatchResult[] {
  if (table.count === 0 || table.paints.length === 0) {
    return targetHexes.map(() => ({
      matchedHex: '#808080',
      deltaE: 1,
      rating: 'none',
      recipe: [],
    }));
  }

  const penalty = simplicityToPenalty(simplicity);
  const paintColors = table.paints.map((p) => new Color(p.hex));
  const {
    count,
    oklabL,
    oklabA,
    oklabB,
    paintCount,
    idx0,
    idx1,
    idx2,
    pct0,
    pct1,
    pct2,
  } = table;

  const results: SpectralMatchResult[] = [];

  for (let t = 0; t < targetHexes.length; t++) {
    const targetHex = targetHexes[t];
    const [tL, tA, tB] = hexToOklab(targetHex);

    let bestRow = 0;
    let bestScore = Infinity;

    for (let i = 0; i < count; i++) {
      const pc = paintCount[i];
      if (pc > maxMixPaints) continue;

      const dL = oklabL[i] - tL;
      const dA = oklabA[i] - tA;
      const dB = oklabB[i] - tB;
      const dE = Math.sqrt(dL * dL + dA * dA + dB * dB);
      const score = dE + (pc - 1) * penalty;

      if (score < bestScore) {
        bestScore = score;
        bestRow = i;
      }
    }

    // Build initial winning indices & weights
    const pc = paintCount[bestRow];
    const winIndices: number[] =
      pc === 1
        ? [idx0[bestRow]]
        : pc === 2
        ? [idx0[bestRow], idx1[bestRow]]
        : [idx0[bestRow], idx1[bestRow], idx2[bestRow]];
    let winWeights: number[] =
      pc === 1
        ? [1]
        : pc === 2
        ? [pct0[bestRow] / 100, pct1[bestRow] / 100]
        : [pct0[bestRow] / 100, pct1[bestRow] / 100, pct2[bestRow] / 100];

    // Quick fine ratio polish on the winning 2- or 3-paint combo via spectral.js
    if (pc === 2) {
      const c0 = paintColors[winIndices[0]];
      const c1 = paintColors[winIndices[1]];
      let bestW = winWeights[0];
      let bestD = Infinity;
      const baseW = winWeights[0];
      for (let delta = -0.08; delta <= 0.0801; delta += 0.02) {
        const w = Math.max(0.05, Math.min(0.95, baseW + delta));
        const m = mix([c0, w], [c1, 1 - w]);
        const hex = m.toString({ format: 'hex', method: 'map' });
        const d = diffOklabCulori(targetHex, hex);
        if (d < bestD) {
          bestD = d;
          bestW = w;
        }
      }
      winWeights = [bestW, 1 - bestW];
    } else if (pc === 3) {
      const c0 = paintColors[winIndices[0]];
      const c1 = paintColors[winIndices[1]];
      const c2 = paintColors[winIndices[2]];
      let [w0, w1, w2] = winWeights;
      let bestD = diffOklabCulori(
        targetHex,
        mix([c0, w0], [c1, w1], [c2, w2]).toString({
          format: 'hex',
          method: 'map',
        })
      );
      const dirs: ReadonlyArray<[number, number, number]> = [
        [1, -1, 0],
        [-1, 1, 0],
        [1, 0, -1],
        [-1, 0, 1],
        [0, 1, -1],
        [0, -1, 1],
      ];
      for (const step of [0.06, 0.03]) {
        let improved = true;
        let guard = 0;
        while (improved && guard < 4) {
          improved = false;
          guard++;
          for (const [d0, d1, d2] of dirs) {
            const nw0 = w0 + d0 * step;
            const nw1 = w1 + d1 * step;
            const nw2 = w2 + d2 * step;
            if (nw0 < 0.05 || nw1 < 0.05 || nw2 < 0.05) continue;
            const hex = mix([c0, nw0], [c1, nw1], [c2, nw2]).toString({
              format: 'hex',
              method: 'map',
            });
            const d = diffOklabCulori(targetHex, hex);
            if (d < bestD - 1e-6) {
              bestD = d;
              w0 = nw0;
              w1 = nw1;
              w2 = nw2;
              improved = true;
            }
          }
        }
      }
      winWeights = [w0, w1, w2];
    }

    // Round to exact integer percentages summing to 100%, then re-verify with spectral.js + culori
    const rounded = roundWeightsToPercentages(winWeights);
    const kept: Array<{ idx: number; percent: number }> = [];
    for (let i = 0; i < winIndices.length; i++) {
      if (rounded[i] > 0) kept.push({ idx: winIndices[i], percent: rounded[i] });
    }
    if (kept.length === 0) {
      kept.push({ idx: winIndices[0], percent: 100 });
    }
    kept.sort((a, b) =>
      b.percent !== a.percent
        ? b.percent - a.percent
        : table.paints[a.idx].name.localeCompare(table.paints[b.idx].name)
    );

    const verifiedColor =
      kept.length === 1
        ? paintColors[kept[0].idx]
        : mix(
            ...kept.map(
              (k): [Color, number] => [paintColors[k.idx], k.percent / 100]
            )
          );
    const matchedHex = verifiedColor
      .toString({ format: 'hex', method: 'map' })
      .toUpperCase();

    // Final reported ΔE computed directly with culori's differenceEuclidean('oklab')
    const deltaE = diffOklabCulori(targetHex, matchedHex);

    results.push({
      matchedHex,
      deltaE,
      rating: getMatchRating(deltaE),
      recipe: kept.map((k) => ({
        paintId: table.paints[k.idx].id,
        paintName: table.paints[k.idx].name,
        paintHex: table.paints[k.idx].hex,
        percent: k.percent,
      })),
    });

    onProgress?.(90 + Math.round(((t + 1) / targetHexes.length) * 10));
  }

  return results;
}
