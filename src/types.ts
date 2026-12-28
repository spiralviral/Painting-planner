export type ThemeMode = 'light' | 'dark';

export type AppView = 'studio' | 'paints' | 'projects';

export type PaintCategory =
  | 'Yellows & Greens'
  | 'Blues, Purples & Magentas'
  | 'Browns & Earth Tones'
  | 'Reds, Pinks & Maroons'
  | 'Whites, Greys, Blacks & Metallics'
  | 'Mediums & Varnishes';

export const PAINT_CATEGORIES: PaintCategory[] = [
  'Yellows & Greens',
  'Blues, Purples & Magentas',
  'Browns & Earth Tones',
  'Reds, Pinks & Maroons',
  'Whites, Greys, Blacks & Metallics',
  'Mediums & Varnishes',
];

export type PaintOpacity =
  | 'Opaque'
  | 'Semi-Opaque'
  | 'Semi-Transparent'
  | 'Transparent';

export const PAINT_OPACITIES: PaintOpacity[] = [
  'Opaque',
  'Semi-Opaque',
  'Semi-Transparent',
  'Transparent',
];

export type SwatchCalibration = 'estimated' | 'sampled';

export interface Paint {
  id: string;
  name: string;
  notes: string;
  category: PaintCategory;
  opacity: PaintOpacity;
  hex: string;
  calibration: SwatchCalibration;
  mixable: boolean;
  swatchPhoto?: string;
  updatedAt: number;
}

export type MatchRating = 'close' | 'rough' | 'none';

export interface MixPart {
  paintId: string;
  paintName: string;
  paintHex: string;
  percent: number;
}

export interface LabelAnchor {
  x: number;
  y: number;
  radius: number;
}

export interface MatchedColorEntry {
  /** 1-based number shown on the colour map and legend */
  number: number;
  /** Internal cluster index inside the pixel label map */
  clusterIndex: number;
  /** Quantized target colour from the original image */
  targetHex: string;
  /** Predicted colour from spectral.js mix of owned paints */
  matchedHex: string;
  /** Perceptual OKLab Euclidean distance between target and matched mix */
  deltaE: number;
  rating: MatchRating;
  /** Percentage of canvas covered by this colour (0–100) */
  coveragePercent: number;
  /** Pixel count inside working map */
  pixelCount: number;
  /** Paint recipe parts summing to 100% (1 to 3 owned paints) */
  recipe: MixPart[];
  /** Interior label anchor points for sufficiently large regions */
  anchors: LabelAnchor[];
}

export type CanvasViewMode = 'original' | 'map' | 'outlines' | 'side-by-side';

export interface ProjectSettings {
  colorCount: number; // 5–30
  minRegionSize: number; // 1–200 (scaled to working image area)
  simplicity: number; // 0 (accuracy first) to 100 (prefer fewer paints strongly)
  maxMixPaints: 1 | 2 | 3;
}

export interface SavedProject {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  /** Compressed data URL of uploaded reference image */
  imageDataUrl: string;
  /** Thumbnail data URL for the projects library */
  thumbnailDataUrl: string;
  imageWidth: number;
  imageHeight: number;
  settings: ProjectSettings;
  palette: MatchedColorEntry[];
  /** Cached working dimensions so reload stats match immediately */
  mapWidth: number;
  mapHeight: number;
}

export interface BackupBundle {
  app: 'Paint Planner';
  schemaVersion: 1;
  exportedAt: string;
  paints?: Paint[];
  projects?: SavedProject[];
}

export interface ComputedMapData {
  width: number;
  height: number;
  /** Uint8Array length = width * height, values are 0-based cluster index */
  labels: Uint8Array;
  /** Uint8Array length = width * height, 1 if boundary pixel, 0 otherwise */
  outlines: Uint8Array;
  /** RGB Uint8Array of resized working image (width * height * 3) */
  originalRgb: Uint8Array;
  /** Cluster centroid hexes indexed by clusterIndex */
  clusterHexes: string[];
  /** Pixel counts per clusterIndex */
  clusterCounts: number[];
  /** Label anchors per clusterIndex */
  clusterAnchors: LabelAnchor[][];
}
