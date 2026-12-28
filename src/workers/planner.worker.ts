import type { MatchedColorEntry, Paint } from '../types';
import {
  buildOklabDistanceMatrix,
  extractOutlinesAndAnchors,
  processNarrowPixelStripCleanup,
  quantizeOKLab,
  smoothTinyRegions,
} from '../utils/imageProcessing';
import {
  buildSpectralMixTable,
  getInventoryMixSignature,
  matchTargetsFromTable,
  type PrecomputedMixTable,
  type SpectralMatchResult,
} from '../utils/spectralMatcher';

export type WorkerRequest =
  | {
      type: 'process-full';
      jobId: number;
      width: number;
      height: number;
      rgb: Uint8Array;
      colorCount: number;
      minRegionSize: number;
      paints: Paint[];
      simplicity: number;
      maxMixPaints: 1 | 2 | 3;
    }
  | {
      type: 'match-only';
      jobId: number;
      clusterHexes: string[];
      clusterCounts: number[];
      clusterAnchors: MatchedColorEntry['anchors'][];
      totalPixels: number;
      paints: Paint[];
      simplicity: number;
      maxMixPaints: 1 | 2 | 3;
    };

export type WorkerResponse =
  | {
      type: 'progress';
      jobId: number;
      stage: string;
      percent: number;
    }
  | {
      type: 'full-done';
      jobId: number;
      width: number;
      height: number;
      labels: Uint8Array;
      outlines: Uint8Array;
      clusterHexes: string[];
      clusterCounts: number[];
      clusterAnchors: MatchedColorEntry['anchors'][];
      palette: MatchedColorEntry[];
    }
  | {
      type: 'match-done';
      jobId: number;
      palette: MatchedColorEntry[];
    }
  | {
      type: 'error';
      jobId: number;
      message: string;
    };

/** Cached precomputed spectral.js mix table keyed by mixable paint inventory signature */
let cachedMixTable: PrecomputedMixTable | null = null;

function getOrBuildMixTable(
  paints: Paint[],
  onProgress?: (pct: number) => void
): PrecomputedMixTable {
  const signature = getInventoryMixSignature(paints);
  if (cachedMixTable && cachedMixTable.signature === signature) {
    return cachedMixTable;
  }
  cachedMixTable = buildSpectralMixTable(paints, onProgress);
  return cachedMixTable;
}

function buildOrderedPalette(
  clusterHexes: string[],
  clusterCounts: number[],
  clusterAnchors: MatchedColorEntry['anchors'][],
  totalPixels: number,
  matches: SpectralMatchResult[]
): MatchedColorEntry[] {
  const entries: MatchedColorEntry[] = [];

  for (let i = 0; i < clusterHexes.length; i++) {
    if (clusterCounts[i] <= 0) continue;
    entries.push({
      number: 0, // assigned after sorting
      clusterIndex: i,
      targetHex: clusterHexes[i],
      matchedHex: matches[i].matchedHex,
      deltaE: matches[i].deltaE,
      rating: matches[i].rating,
      coveragePercent:
        totalPixels > 0 ? (clusterCounts[i] / totalPixels) * 100 : 0,
      pixelCount: clusterCounts[i],
      recipe: matches[i].recipe,
      anchors: clusterAnchors[i] ?? [],
    });
  }

  // Sort deterministically by coverage descending, then target hex
  entries.sort((a, b) =>
    b.pixelCount !== a.pixelCount
      ? b.pixelCount - a.pixelCount
      : a.targetHex.localeCompare(b.targetHex)
  );

  for (let i = 0; i < entries.length; i++) {
    entries[i].number = i + 1;
  }

  return entries;
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;

  try {
    if (msg.type === 'process-full') {
      const total = msg.width * msg.height;

      self.postMessage({
        type: 'progress',
        jobId: msg.jobId,
        stage: 'Grouping colours in OKLab space…',
        percent: 5,
      } satisfies WorkerResponse);

      const q = quantizeOKLab(msg.rgb, total, msg.colorCount, (pct) => {
        self.postMessage({
          type: 'progress',
          jobId: msg.jobId,
          stage: 'Grouping colours in OKLab space…',
          percent: pct,
        } satisfies WorkerResponse);
      });

      self.postMessage({
        type: 'progress',
        jobId: msg.jobId,
        stage: 'Cleaning narrow slivers & tiny regions…',
        percent: 56,
      } satisfies WorkerResponse);

      // Pairwise OKLab distance matrix via culori
      const colorDistances = buildOklabDistanceMatrix(q.centroids);

      // Narrow 1px strip cleanup (from drake7707/paintbynumbersgenerator, MIT)
      const strippedLabels = processNarrowPixelStripCleanup(
        q.labels,
        msg.width,
        msg.height,
        colorDistances
      );

      // Scale slider (0–160) proportionally to working image area
      const scaledMinPixels =
        msg.minRegionSize <= 0
          ? 0
          : Math.round((msg.minRegionSize / 200) * Math.max(240, total * 0.0045));

      // Large-to-small facet reduction (from drake7707/paintbynumbersgenerator, MIT)
      const smoothedLabels = smoothTinyRegions(
        strippedLabels,
        msg.width,
        msg.height,
        scaledMinPixels,
        colorDistances
      );

      // One light final strip cleanup pass if facets were merged
      const cleanedLabels =
        scaledMinPixels > 1
          ? processNarrowPixelStripCleanup(
              smoothedLabels,
              msg.width,
              msg.height,
              colorDistances
            )
          : smoothedLabels;

      const { outlines, counts, anchorsByCluster } = extractOutlinesAndAnchors(
        cleanedLabels,
        msg.width,
        msg.height,
        q.centroidHexes.length
      );

      const needsPrecompute =
        !cachedMixTable ||
        cachedMixTable.signature !== getInventoryMixSignature(msg.paints);

      self.postMessage({
        type: 'progress',
        jobId: msg.jobId,
        stage: needsPrecompute
          ? 'Precomputing spectral.js mixes…'
          : 'Matching colours with culori OKLab…',
        percent: 64,
      } satisfies WorkerResponse);

      const mixTable = getOrBuildMixTable(msg.paints, (pct) => {
        self.postMessage({
          type: 'progress',
          jobId: msg.jobId,
          stage: 'Precomputing spectral.js mixes…',
          percent: pct,
        } satisfies WorkerResponse);
      });

      self.postMessage({
        type: 'progress',
        jobId: msg.jobId,
        stage: 'Matching colours with culori OKLab…',
        percent: 90,
      } satisfies WorkerResponse);

      const matches = matchTargetsFromTable(
        q.centroidHexes,
        mixTable,
        msg.simplicity,
        msg.maxMixPaints,
        (pct) => {
          self.postMessage({
            type: 'progress',
            jobId: msg.jobId,
            stage: 'Matching colours with culori OKLab…',
            percent: pct,
          } satisfies WorkerResponse);
        }
      );

      const palette = buildOrderedPalette(
        q.centroidHexes,
        counts,
        anchorsByCluster,
        total,
        matches
      );

      self.postMessage({
        type: 'full-done',
        jobId: msg.jobId,
        width: msg.width,
        height: msg.height,
        labels: cleanedLabels,
        outlines,
        clusterHexes: q.centroidHexes,
        clusterCounts: counts,
        clusterAnchors: anchorsByCluster,
        palette,
      } satisfies WorkerResponse);
    } else if (msg.type === 'match-only') {
      const needsPrecompute =
        !cachedMixTable ||
        cachedMixTable.signature !== getInventoryMixSignature(msg.paints);

      self.postMessage({
        type: 'progress',
        jobId: msg.jobId,
        stage: needsPrecompute
          ? 'Precomputing spectral.js mixes…'
          : 'Matching colours with culori OKLab…',
        percent: 40,
      } satisfies WorkerResponse);

      const mixTable = getOrBuildMixTable(msg.paints, (pct) => {
        self.postMessage({
          type: 'progress',
          jobId: msg.jobId,
          stage: 'Precomputing spectral.js mixes…',
          percent: pct,
        } satisfies WorkerResponse);
      });

      const matches = matchTargetsFromTable(
        msg.clusterHexes,
        mixTable,
        msg.simplicity,
        msg.maxMixPaints,
        (pct) => {
          self.postMessage({
            type: 'progress',
            jobId: msg.jobId,
            stage: 'Matching colours with culori OKLab…',
            percent: pct,
          } satisfies WorkerResponse);
        }
      );

      const palette = buildOrderedPalette(
        msg.clusterHexes,
        msg.clusterCounts,
        msg.clusterAnchors,
        msg.totalPixels,
        matches
      );

      self.postMessage({
        type: 'match-done',
        jobId: msg.jobId,
        palette,
      } satisfies WorkerResponse);
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      jobId: msg.jobId,
      message:
        err instanceof Error ? err.message : 'Unexpected processing error.',
    } satisfies WorkerResponse);
  }
};
