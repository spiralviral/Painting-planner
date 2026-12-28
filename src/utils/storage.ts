import { SEED_PAINTS } from '../data/seedPaints';
import type {
  BackupBundle,
  Paint,
  PaintCategory,
  PaintOpacity,
  SavedProject,
  ThemeMode,
} from '../types';
import {
  PAINT_CATEGORIES,
  PAINT_OPACITIES,
} from '../types';

const DB_NAME = 'paint-planner-db';
const DB_VERSION = 1;
const STORE_PAINTS = 'paints';
const STORE_PROJECTS = 'projects';

const THEME_KEY = 'paint-planner-theme';
const SIMPLICITY_KEY = 'paint-planner-default-simplicity';
const SEEDED_KEY = 'paint-planner-seeded-v1';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PAINTS)) {
        db.createObjectStore(STORE_PAINTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txPromise<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = fn(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        tx.oncomplete = () => db.close();
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      })
  );
}

export async function loadPaints(): Promise<Paint[]> {
  try {
    const existing = await txPromise<Paint[]>(STORE_PAINTS, 'readonly', (s) =>
      s.getAll()
    );
    const hasSeeded = localStorage.getItem(SEEDED_KEY) === 'true';
    if (existing.length === 0 && !hasSeeded) {
      await replaceAllPaints(SEED_PAINTS);
      localStorage.setItem(SEEDED_KEY, 'true');
      return SEED_PAINTS;
    }
    return existing;
  } catch {
    return SEED_PAINTS;
  }
}

export async function savePaint(paint: Paint): Promise<void> {
  await txPromise(STORE_PAINTS, 'readwrite', (s) => s.put(paint));
  localStorage.setItem(SEEDED_KEY, 'true');
}

export async function deletePaint(id: string): Promise<void> {
  await txPromise(STORE_PAINTS, 'readwrite', (s) => s.delete(id));
  localStorage.setItem(SEEDED_KEY, 'true');
}

export async function replaceAllPaints(paints: Paint[]): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PAINTS, 'readwrite');
    const store = tx.objectStore(STORE_PAINTS);
    store.clear();
    for (const paint of paints) {
      store.put(paint);
    }
    tx.oncomplete = () => {
      db.close();
      localStorage.setItem(SEEDED_KEY, 'true');
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function loadProjects(): Promise<SavedProject[]> {
  try {
    const projects = await txPromise<SavedProject[]>(
      STORE_PROJECTS,
      'readonly',
      (s) => s.getAll()
    );
    return projects.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function saveProject(project: SavedProject): Promise<void> {
  await txPromise(STORE_PROJECTS, 'readwrite', (s) => s.put(project));
}

export async function deleteProject(id: string): Promise<void> {
  await txPromise(STORE_PROJECTS, 'readwrite', (s) => s.delete(id));
}

export async function replaceAllProjects(
  projects: SavedProject[]
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    const store = tx.objectStore(STORE_PROJECTS);
    store.clear();
    for (const project of projects) {
      store.put(project);
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export function getSavedTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage errors
  }
  return 'light';
}

export function setSavedTheme(theme: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore storage errors
  }
}

export function getDefaultSimplicity(): number {
  try {
    const saved = Number(localStorage.getItem(SIMPLICITY_KEY));
    if (Number.isFinite(saved) && saved >= 0 && saved <= 100) return saved;
  } catch {
    // ignore storage errors
  }
  return 40;
}

export function setDefaultSimplicity(value: number): void {
  try {
    localStorage.setItem(SIMPLICITY_KEY, String(Math.round(value)));
  } catch {
    // ignore storage errors
  }
}

export function buildBackupBundle(options: {
  paints?: Paint[];
  projects?: SavedProject[];
}): BackupBundle {
  return {
    app: 'Paint Planner',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    ...(options.paints ? { paints: options.paints } : {}),
    ...(options.projects ? { projects: options.projects } : {}),
  };
}

export function triggerJsonDownload(data: BackupBundle, filename: string): void {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function sanitizePaint(raw: unknown): Paint | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.name !== 'string' || !obj.name.trim()) return null;
  if (typeof obj.hex !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(obj.hex.trim()))
    return null;

  const category: PaintCategory = PAINT_CATEGORIES.includes(
    obj.category as PaintCategory
  )
    ? (obj.category as PaintCategory)
    : 'Yellows & Greens';

  const opacity: PaintOpacity = PAINT_OPACITIES.includes(
    obj.opacity as PaintOpacity
  )
    ? (obj.opacity as PaintOpacity)
    : 'Opaque';

  return {
    id:
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id
        : `paint-${crypto.randomUUID()}`,
    name: obj.name.trim(),
    notes: typeof obj.notes === 'string' ? obj.notes.trim() : '',
    category,
    opacity,
    hex: obj.hex.trim().toUpperCase(),
    calibration: obj.calibration === 'sampled' ? 'sampled' : 'estimated',
    mixable: typeof obj.mixable === 'boolean' ? obj.mixable : true,
    swatchPhoto:
      typeof obj.swatchPhoto === 'string' ? obj.swatchPhoto : undefined,
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
        ? obj.updatedAt
        : Date.now(),
  };
}

function sanitizeProject(raw: unknown): SavedProject | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.name !== 'string' || typeof obj.imageDataUrl !== 'string')
    return null;
  if (!obj.imageDataUrl.startsWith('data:image/')) return null;

  const s = (obj.settings ?? {}) as Record<string, unknown>;
  const colorCount =
    typeof s.colorCount === 'number'
      ? Math.max(5, Math.min(30, Math.round(s.colorCount)))
      : 12;
  const minRegionSize =
    typeof s.minRegionSize === 'number'
      ? Math.max(0, Math.min(200, Math.round(s.minRegionSize)))
      : 24;
  const simplicity =
    typeof s.simplicity === 'number'
      ? Math.max(0, Math.min(100, Math.round(s.simplicity)))
      : 40;
  const maxMixPaints: 1 | 2 | 3 =
    s.maxMixPaints === 1 || s.maxMixPaints === 2 || s.maxMixPaints === 3
      ? s.maxMixPaints
      : 3;

  return {
    id:
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id
        : `project-${crypto.randomUUID()}`,
    name: obj.name.trim() || 'Untitled Painting',
    createdAt:
      typeof obj.createdAt === 'number' ? obj.createdAt : Date.now(),
    updatedAt:
      typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
    imageDataUrl: obj.imageDataUrl,
    thumbnailDataUrl:
      typeof obj.thumbnailDataUrl === 'string'
        ? obj.thumbnailDataUrl
        : obj.imageDataUrl,
    imageWidth: typeof obj.imageWidth === 'number' ? obj.imageWidth : 0,
    imageHeight: typeof obj.imageHeight === 'number' ? obj.imageHeight : 0,
    settings: { colorCount, minRegionSize, simplicity, maxMixPaints },
    palette: Array.isArray(obj.palette) ? (obj.palette as SavedProject['palette']) : [],
    mapWidth: typeof obj.mapWidth === 'number' ? obj.mapWidth : 0,
    mapHeight: typeof obj.mapHeight === 'number' ? obj.mapHeight : 0,
  };
}

export interface ParsedBackup {
  paints: Paint[];
  projects: SavedProject[];
  hasPaints: boolean;
  hasProjects: boolean;
}

export function parseAndValidateBackup(jsonText: string): ParsedBackup {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  if (!raw || typeof raw !== 'object') {
    throw new Error('Backup file must be a JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  const hasPaints = Array.isArray(obj.paints);
  const hasProjects = Array.isArray(obj.projects);

  if (!hasPaints && !hasProjects) {
    throw new Error(
      'No paints or projects array was found in this JSON file.'
    );
  }

  const paints = hasPaints
    ? (obj.paints as unknown[])
        .map(sanitizePaint)
        .filter((p): p is Paint => p !== null)
    : [];

  const projects = hasProjects
    ? (obj.projects as unknown[])
        .map(sanitizeProject)
        .filter((p): p is SavedProject => p !== null)
    : [];

  if (hasPaints && paints.length === 0 && (obj.paints as unknown[]).length > 0) {
    throw new Error('None of the paints in this file matched the required format.');
  }

  return { paints, projects, hasPaints, hasProjects };
}
