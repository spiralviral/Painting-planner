/**
 * Colour reduction, narrow pixel strip cleanup, facet reduction, border outlines,
 * and hole-aware interior label placement.
 *
 * Narrow pixel strip cleanup (`processNarrowPixelStripCleanup`), large-to-small
 * facet reduction ordering (`smoothTinyRegions`), and the hole-aware pole of
 * inaccessibility label placement approach are adapted from:
 *
 *   paintbynumbersgenerator (drake7707 / drakarah)
 *   MIT License — Copyright (c) 2018
 *   See src/utils/THIRD_PARTY_LICENSES.md for the full license text.
 *
 * Distance comparisons are upgraded from RGB Euclidean distance to OKLab
 * Euclidean distance powered by `culori` (evercoder/culori, MIT License).
 */

import type { LabelAnchor } from '../types';
import {
  deltaEOK,
  oklabToRgb,
  rgbToHex,
  rgbToOklab,
  type OKLab,
} from './colorSpace';

/**
 * Deterministic mulberry32 PRNG so the exact same image + settings
 * ALWAYS produce the exact same clusters and colour map.
 */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashImageSignature(rgb: Uint8Array, k: number): number {
  let h = (2166136261 ^ k) >>> 0;
  const step = Math.max(3, Math.floor(rgb.length / 600) * 3);
  for (let i = 0; i < rgb.length; i += step) {
    h ^= rgb[i];
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Build symmetric pairwise OKLab colour distance matrix using `culori`.
 * Adapted from `ColorReducer.buildColorDistanceMatrix` (MIT, paintbynumbersgenerator).
 */
export function buildOklabDistanceMatrix(centroids: OKLab[]): number[][] {
  const n = centroids.length;
  const matrix: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let j = 0; j < n; j++) {
    for (let i = j + 1; i < n; i++) {
      const dist = deltaEOK(centroids[j], centroids[i]);
      matrix[j][i] = dist;
      matrix[i][j] = dist;
    }
  }
  return matrix;
}

export interface QuantizeResult {
  labels: Uint8Array;
  centroids: OKLab[];
  centroidHexes: string[];
}

/**
 * Deterministic k-means++ in perceptually uniform OKLab colour space (`culori`).
 */
export function quantizeOKLab(
  rgb: Uint8Array,
  pixelCount: number,
  k: number,
  onProgress?: (pct: number) => void
): QuantizeResult {
  const actualK = Math.max(1, Math.min(k, pixelCount));

  // Precompute OKLab buffer once via culori
  const labL = new Float32Array(pixelCount);
  const labA = new Float32Array(pixelCount);
  const labB = new Float32Array(pixelCount);

  for (let i = 0; i < pixelCount; i++) {
    const o = i * 3;
    const lab = rgbToOklab(rgb[o], rgb[o + 1], rgb[o + 2]);
    labL[i] = lab[0];
    labA[i] = lab[1];
    labB[i] = lab[2];
  }

  // Subsample evenly for fast deterministic k-means++ seeding
  const maxSample = 14000;
  const sampleStep = Math.max(1, Math.floor(pixelCount / maxSample));
  const sampleIndices: number[] = [];
  for (let i = 0; i < pixelCount; i += sampleStep) {
    sampleIndices.push(i);
  }
  const sampleCount = sampleIndices.length;

  const rng = createSeededRandom(hashImageSignature(rgb, actualK));

  // Seeded k-means++ initialization
  const centL = new Float64Array(actualK);
  const centA = new Float64Array(actualK);
  const centB = new Float64Array(actualK);

  const firstSample = sampleIndices[Math.floor(rng() * sampleCount)];
  centL[0] = labL[firstSample];
  centA[0] = labA[firstSample];
  centB[0] = labB[firstSample];

  const minDistSq = new Float64Array(sampleCount);
  minDistSq.fill(Infinity);

  for (let c = 1; c < actualK; c++) {
    const prevL = centL[c - 1];
    const prevA = centA[c - 1];
    const prevB = centB[c - 1];
    let totalWeight = 0;

    for (let s = 0; s < sampleCount; s++) {
      const idx = sampleIndices[s];
      const dL = labL[idx] - prevL;
      const dA = labA[idx] - prevA;
      const dB = labB[idx] - prevB;
      const dSq = dL * dL + dA * dA + dB * dB;
      if (dSq < minDistSq[s]) minDistSq[s] = dSq;
      totalWeight += minDistSq[s];
    }

    let chosenIdx = sampleIndices[Math.floor(rng() * sampleCount)];
    if (totalWeight > 0) {
      let r = rng() * totalWeight;
      for (let s = 0; s < sampleCount; s++) {
        r -= minDistSq[s];
        if (r <= 0) {
          chosenIdx = sampleIndices[s];
          break;
        }
      }
    }
    centL[c] = labL[chosenIdx];
    centA[c] = labA[chosenIdx];
    centB[c] = labB[chosenIdx];
  }

  // Iterative Lloyd refinement on the sample set
  const maxIters = 18;
  const sampleLabels = new Uint8Array(sampleCount);
  const sumL = new Float64Array(actualK);
  const sumA = new Float64Array(actualK);
  const sumB = new Float64Array(actualK);
  const counts = new Uint32Array(actualK);

  for (let iter = 0; iter < maxIters; iter++) {
    sumL.fill(0);
    sumA.fill(0);
    sumB.fill(0);
    counts.fill(0);
    let moved = 0;

    for (let s = 0; s < sampleCount; s++) {
      const idx = sampleIndices[s];
      const pL = labL[idx];
      const pA = labA[idx];
      const pB = labB[idx];

      let bestC = 0;
      let bestDist = Infinity;
      for (let c = 0; c < actualK; c++) {
        const dL = pL - centL[c];
        const dA = pA - centA[c];
        const dB = pB - centB[c];
        const d = dL * dL + dA * dA + dB * dB;
        if (d < bestDist) {
          bestDist = d;
          bestC = c;
        }
      }

      if (iter === 0 || sampleLabels[s] !== bestC) {
        sampleLabels[s] = bestC;
        moved++;
      }
      sumL[bestC] += pL;
      sumA[bestC] += pA;
      sumB[bestC] += pB;
      counts[bestC]++;
    }

    for (let c = 0; c < actualK; c++) {
      if (counts[c] > 0) {
        centL[c] = sumL[c] / counts[c];
        centA[c] = sumA[c] / counts[c];
        centB[c] = sumB[c] / counts[c];
      }
    }

    onProgress?.(10 + Math.round(((iter + 1) / maxIters) * 40));
    if (iter > 0 && moved <= Math.max(1, Math.floor(sampleCount * 0.002))) {
      break;
    }
  }

  // Final pass: assign ALL pixels deterministically & recompute exact centroids
  const labels = new Uint8Array(pixelCount);
  sumL.fill(0);
  sumA.fill(0);
  sumB.fill(0);
  counts.fill(0);

  for (let i = 0; i < pixelCount; i++) {
    const pL = labL[i];
    const pA = labA[i];
    const pB = labB[i];
    let bestC = 0;
    let bestDist = Infinity;
    for (let c = 0; c < actualK; c++) {
      const dL = pL - centL[c];
      const dA = pA - centA[c];
      const dB = pB - centB[c];
      const d = dL * dL + dA * dA + dB * dB;
      if (d < bestDist) {
        bestDist = d;
        bestC = c;
      }
    }
    labels[i] = bestC;
    sumL[bestC] += pL;
    sumA[bestC] += pA;
    sumB[bestC] += pB;
    counts[bestC]++;
  }

  const centroids: OKLab[] = [];
  const centroidHexes: string[] = [];

  for (let c = 0; c < actualK; c++) {
    const L = counts[c] > 0 ? sumL[c] / counts[c] : centL[c];
    const a = counts[c] > 0 ? sumA[c] / counts[c] : centA[c];
    const b = counts[c] > 0 ? sumB[c] / counts[c] : centB[c];
    centroids.push([L, a, b]);
    const [r, g, bl] = oklabToRgb(L, a, b);
    centroidHexes.push(rgbToHex(r, g, bl));
  }

  onProgress?.(54);
  return { labels, centroids, centroidHexes };
}

/**
 * Eliminates thin 1-pixel-wide horizontal and vertical slivers ("narrow strips").
 * Directly adapted from `ColorReducer.processNarrowPixelStripCleanup` in
 * `drake7707/paintbynumbersgenerator` (MIT License, Copyright (c) 2018),
 * upgraded to compare candidate replacement colours in OKLab space (`culori`).
 */
export function processNarrowPixelStripCleanup(
  inputLabels: Uint8Array,
  width: number,
  height: number,
  colorDistances: number[][]
): Uint8Array {
  const labels = new Uint8Array(inputLabels);

  for (let j = 1; j < height - 1; j++) {
    const row = j * width;
    for (let i = 1; i < width - 1; i++) {
      const idx = row + i;
      const top = labels[idx - width];
      const bottom = labels[idx + width];
      const left = labels[idx - 1];
      const right = labels[idx + 1];
      const cur = labels[idx];

      if (cur !== top && cur !== bottom && cur !== left && cur !== right) {
        // Isolated single pixel — leave for facet reduction pass
        continue;
      } else if (cur !== top && cur !== bottom) {
        const topDist = colorDistances[cur][top];
        const bottomDist = colorDistances[cur][bottom];
        labels[idx] = topDist < bottomDist ? top : bottom;
      } else if (cur !== left && cur !== right) {
        const leftDist = colorDistances[cur][left];
        const rightDist = colorDistances[cur][right];
        labels[idx] = leftDist < rightDist ? left : right;
      }
    }
  }

  return labels;
}

interface ComponentRecord {
  pixels: number[];
  color: number;
  size: number;
  borderNeighbors: Map<number, number>;
}

/**
 * Removes tiny facets smaller than `minRegionPixels`.
 * Uses the large-to-small processing order recommended in
 * `FacetReducer.reduceFacets` (`drake7707/paintbynumbersgenerator`, MIT License,
 * Copyright (c) 2018) so smaller facets temporarily anchor boundaries while
 * larger small-facets settle first. Ties break by `culori` OKLab distance.
 */
export function smoothTinyRegions(
  inputLabels: Uint8Array,
  width: number,
  height: number,
  minRegionPixels: number,
  colorDistances: number[][]
): Uint8Array {
  const labels = new Uint8Array(inputLabels);
  if (minRegionPixels <= 1) return labels;

  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);

  // Clean passes: first pass processes large-to-small below threshold;
  // second pass absorbs any newly isolated remnants.
  for (let pass = 0; pass < 2; pass++) {
    visited.fill(0);
    const smallComponents: ComponentRecord[] = [];

    for (let start = 0; start < total; start++) {
      if (visited[start]) continue;
      const cluster = labels[start];

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;
      const pixels: number[] = [];
      const borderNeighbors = new Map<number, number>();

      while (head < tail) {
        const idx = queue[head++];
        pixels.push(idx);

        const x = idx % width;
        const y = (idx - x) / width;

        if (x > 0) {
          const n = idx - 1;
          const nc = labels[n];
          if (nc === cluster) {
            if (!visited[n]) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          } else {
            borderNeighbors.set(nc, (borderNeighbors.get(nc) ?? 0) + 1);
          }
        }
        if (x + 1 < width) {
          const n = idx + 1;
          const nc = labels[n];
          if (nc === cluster) {
            if (!visited[n]) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          } else {
            borderNeighbors.set(nc, (borderNeighbors.get(nc) ?? 0) + 1);
          }
        }
        if (y > 0) {
          const n = idx - width;
          const nc = labels[n];
          if (nc === cluster) {
            if (!visited[n]) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          } else {
            borderNeighbors.set(nc, (borderNeighbors.get(nc) ?? 0) + 1);
          }
        }
        if (y + 1 < height) {
          const n = idx + width;
          const nc = labels[n];
          if (nc === cluster) {
            if (!visited[n]) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          } else {
            borderNeighbors.set(nc, (borderNeighbors.get(nc) ?? 0) + 1);
          }
        }
      }

      if (pixels.length < minRegionPixels && borderNeighbors.size > 0) {
        smallComponents.push({
          pixels,
          color: cluster,
          size: pixels.length,
          borderNeighbors,
        });
      }
    }

    if (smallComponents.length === 0) break;

    // Large-to-small order per paintbynumbersgenerator's FacetReducer
    smallComponents.sort((a, b) =>
      b.size !== a.size ? b.size - a.size : a.pixels[0] - b.pixels[0]
    );

    let mergedAny = false;
    for (const comp of smallComponents) {
      let bestColor = comp.color;
      let bestBorder = -1;
      let bestDist = Infinity;

      // Re-scan immediate neighbor colours after earlier merges updated `labels`
      const liveNeighbors = new Map<number, number>();
      for (const idx of comp.pixels) {
        const x = idx % width;
        const y = (idx - x) / width;
        if (x > 0 && labels[idx - 1] !== comp.color) {
          const nc = labels[idx - 1];
          liveNeighbors.set(nc, (liveNeighbors.get(nc) ?? 0) + 1);
        }
        if (x + 1 < width && labels[idx + 1] !== comp.color) {
          const nc = labels[idx + 1];
          liveNeighbors.set(nc, (liveNeighbors.get(nc) ?? 0) + 1);
        }
        if (y > 0 && labels[idx - width] !== comp.color) {
          const nc = labels[idx - width];
          liveNeighbors.set(nc, (liveNeighbors.get(nc) ?? 0) + 1);
        }
        if (y + 1 < height && labels[idx + width] !== comp.color) {
          const nc = labels[idx + width];
          liveNeighbors.set(nc, (liveNeighbors.get(nc) ?? 0) + 1);
        }
      }

      for (const [nc, borderLen] of liveNeighbors.entries()) {
        const dist = colorDistances[comp.color]?.[nc] ?? 1;
        if (
          borderLen > bestBorder ||
          (borderLen === bestBorder && dist < bestDist)
        ) {
          bestBorder = borderLen;
          bestDist = dist;
          bestColor = nc;
        }
      }

      if (bestColor !== comp.color) {
        for (const idx of comp.pixels) {
          labels[idx] = bestColor;
        }
        mergedAny = true;
      }
    }

    if (!mergedAny) break;
  }

  return labels;
}

/**
 * Extract 1px boundary mask (1 = outline pixel between differing clusters)
 * and compute interior label anchor points via multi-source BFS distance
 * transform from EVERY component boundary pixel — including inner neighbor
 * islands/holes — achieving pixel-exact pole-of-inaccessibility placement
 * (same hole-aware principle as `FacetLabelPlacer` + `polylabel` in
 * `drake7707/paintbynumbersgenerator`, MIT License, Copyright (c) 2018).
 */
export function extractOutlinesAndAnchors(
  labels: Uint8Array,
  width: number,
  height: number,
  clusterCount: number
): {
  outlines: Uint8Array;
  counts: number[];
  anchorsByCluster: LabelAnchor[][];
} {
  const total = width * height;
  const outlines = new Uint8Array(total);
  const counts = new Array<number>(clusterCount).fill(0);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      const c = labels[idx];
      counts[c]++;

      let isEdge = false;
      if (x + 1 < width && labels[idx + 1] !== c) isEdge = true;
      else if (y + 1 < height && labels[idx + width] !== c) isEdge = true;
      if (isEdge) outlines[idx] = 1;
    }
  }

  const anchorsByCluster: LabelAnchor[][] = Array.from(
    { length: clusterCount },
    () => []
  );

  const minAreaForLabel = Math.max(140, Math.floor(total * 0.0022));
  const minRadiusForLabel = 7;

  const visited = new Uint8Array(total);
  const dist = new Int16Array(total);
  dist.fill(-1);
  const queue = new Int32Array(total);
  const compPixels = new Int32Array(total);

  for (let start = 0; start < total; start++) {
    if (visited[start]) continue;
    const c = labels[start];

    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    let compSize = 0;

    while (head < tail) {
      const idx = queue[head++];
      compPixels[compSize++] = idx;
      const x = idx % width;
      const y = (idx - x) / width;

      if (x > 0 && labels[idx - 1] === c && !visited[idx - 1]) {
        visited[idx - 1] = 1;
        queue[tail++] = idx - 1;
      }
      if (x + 1 < width && labels[idx + 1] === c && !visited[idx + 1]) {
        visited[idx + 1] = 1;
        queue[tail++] = idx + 1;
      }
      if (y > 0 && labels[idx - width] === c && !visited[idx - width]) {
        visited[idx - width] = 1;
        queue[tail++] = idx - width;
      }
      if (y + 1 < height && labels[idx + width] === c && !visited[idx + width]) {
        visited[idx + width] = 1;
        queue[tail++] = idx + width;
      }
    }

    if (compSize < minAreaForLabel) continue;

    // Multi-source BFS from BOTH outer borders AND inner island boundaries
    let bHead = 0;
    let bTail = 0;
    for (let i = 0; i < compSize; i++) {
      const idx = compPixels[i];
      const x = idx % width;
      const y = (idx - x) / width;
      const onBoundary =
        x === 0 ||
        x === width - 1 ||
        y === 0 ||
        y === height - 1 ||
        labels[idx - 1] !== c ||
        labels[idx + 1] !== c ||
        labels[idx - width] !== c ||
        labels[idx + width] !== c;
      if (onBoundary) {
        dist[idx] = 0;
        queue[bTail++] = idx;
      } else {
        dist[idx] = -1;
      }
    }

    let bestIdx = compPixels[0];
    let bestDist = 0;

    while (bHead < bTail) {
      const idx = queue[bHead++];
      const d = dist[idx];
      if (d > bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
      const nextD = d + 1;
      const x = idx % width;
      const y = (idx - x) / width;

      if (x > 0 && labels[idx - 1] === c && dist[idx - 1] === -1) {
        dist[idx - 1] = nextD;
        queue[bTail++] = idx - 1;
      }
      if (x + 1 < width && labels[idx + 1] === c && dist[idx + 1] === -1) {
        dist[idx + 1] = nextD;
        queue[bTail++] = idx + 1;
      }
      if (y > 0 && labels[idx - width] === c && dist[idx - width] === -1) {
        dist[idx - width] = nextD;
        queue[bTail++] = idx - width;
      }
      if (y + 1 < height && labels[idx + width] === c && dist[idx + width] === -1) {
        dist[idx + width] = nextD;
        queue[bTail++] = idx + width;
      }
    }

    for (let i = 0; i < compSize; i++) {
      dist[compPixels[i]] = -1;
    }

    if (bestDist >= minRadiusForLabel) {
      const bx = bestIdx % width;
      const by = (bestIdx - bx) / width;
      anchorsByCluster[c].push({ x: bx, y: by, radius: bestDist });
    }
  }

  for (let c = 0; c < clusterCount; c++) {
    anchorsByCluster[c].sort((a, b) => b.radius - a.radius);
    if (anchorsByCluster[c].length > 12) {
      anchorsByCluster[c] = anchorsByCluster[c].slice(0, 12);
    }
  }

  return { outlines, counts, anchorsByCluster };
}
