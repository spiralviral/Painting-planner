import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FolderOpen,
  Layers,
  Moon,
  Palette,
  Sun,
} from 'lucide-react';
import type {
  AppView,
  CanvasViewMode,
  ComputedMapData,
  MatchedColorEntry,
  Paint,
  ProjectSettings,
  SavedProject,
  ThemeMode,
} from './types';
import {
  deletePaint as dbDeletePaint,
  deleteProject as dbDeleteProject,
  getDefaultSimplicity,
  getSavedTheme,
  loadPaints,
  loadProjects,
  replaceAllPaints,
  replaceAllProjects,
  savePaint as dbSavePaint,
  saveProject as dbSaveProject,
  setDefaultSimplicity,
  setSavedTheme,
  type ParsedBackup,
} from './utils/storage';
import {
  extractWorkingPixels,
  fileToCompressedDataUrl,
} from './utils/imageHelpers';
import type {
  WorkerRequest,
  WorkerResponse,
} from './workers/planner.worker';
import { StudioView } from './components/StudioView';
import { InventoryView } from './components/InventoryView';
import { ProjectsView } from './components/ProjectsView';

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => getSavedTheme());
  const [activeView, setActiveView] = useState<AppView>('studio');

  const [paints, setPaints] = useState<Paint[]>([]);
  const [projects, setProjects] = useState<SavedProject[]>([]);
  const [hydrated, setHydrated] = useState(false);

  // Active studio session state
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [projectName, setProjectName] = useState('Untitled painting');
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [thumbnailDataUrl, setThumbnailDataUrl] = useState<string | null>(null);
  const [imageDims, setImageDims] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [settings, setSettings] = useState<ProjectSettings>(() => ({
    colorCount: 12,
    minRegionSize: 28,
    simplicity: getDefaultSimplicity(),
    maxMixPaints: 3,
  }));
  const [isDirty, setIsDirty] = useState(false);

  const [viewMode, setViewMode] = useState<CanvasViewMode>(() =>
    typeof window !== 'undefined' && window.innerWidth >= 1024
      ? 'side-by-side'
      : 'map'
  );
  const [showNumbers, setShowNumbers] = useState(true);
  const [selectedCluster, setSelectedCluster] = useState<number | null>(null);

  const [mapData, setMapData] = useState<ComputedMapData | null>(null);
  const [palette, setPalette] = useState<MatchedColorEntry[]>([]);
  const [processing, setProcessing] = useState<{
    stage: string;
    percent: number;
  } | null>(null);
  const [studioError, setStudioError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const uploadInputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const jobIdRef = useRef(0);
  const workingPixelsRef = useRef<{
    width: number;
    height: number;
    rgb: Uint8Array;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  // Sync light/dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    setSavedTheme(theme);
  }, [theme]);

  // Hydrate paints and projects from IndexedDB
  useEffect(() => {
    let active = true;
    Promise.all([loadPaints(), loadProjects()]).then(([loadedPaints, loadedProjects]) => {
      if (!active) return;
      setPaints(loadedPaints);
      setProjects(loadedProjects);
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Spawn dedicated Web Worker once
  useEffect(() => {
    const worker = new Worker(
      new URL('./workers/planner.worker.ts', import.meta.url),
      { type: 'module' }
    );
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.jobId !== jobIdRef.current) return; // stale job

      if (msg.type === 'progress') {
        setProcessing({ stage: msg.stage, percent: msg.percent });
      } else if (msg.type === 'full-done') {
        const pixels = workingPixelsRef.current;
        if (pixels && pixels.width === msg.width && pixels.height === msg.height) {
          setMapData({
            width: msg.width,
            height: msg.height,
            labels: msg.labels,
            outlines: msg.outlines,
            originalRgb: pixels.rgb,
            clusterHexes: msg.clusterHexes,
            clusterCounts: msg.clusterCounts,
            clusterAnchors: msg.clusterAnchors,
          });
        }
        setPalette(msg.palette);
        setProcessing(null);
        setStudioError(null);
      } else if (msg.type === 'match-done') {
        setPalette(msg.palette);
        setProcessing(null);
        setStudioError(null);
      } else if (msg.type === 'error') {
        setStudioError(msg.message);
        setProcessing(null);
      }
    };

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  const runFullProcess = useCallback(
    (
      pixels: { width: number; height: number; rgb: Uint8Array },
      nextSettings: ProjectSettings,
      inventory: Paint[]
    ) => {
      const worker = workerRef.current;
      if (!worker) return;
      const jobId = ++jobIdRef.current;
      setProcessing({ stage: 'Grouping colours in OKLab space…', percent: 5 });
      const payload: WorkerRequest = {
        type: 'process-full',
        jobId,
        width: pixels.width,
        height: pixels.height,
        rgb: pixels.rgb,
        colorCount: nextSettings.colorCount,
        minRegionSize: nextSettings.minRegionSize,
        paints: inventory,
        simplicity: nextSettings.simplicity,
        maxMixPaints: nextSettings.maxMixPaints,
      };
      worker.postMessage(payload);
    },
    []
  );

  const runMatchOnly = useCallback(
    (
      currentMap: ComputedMapData,
      nextSettings: ProjectSettings,
      inventory: Paint[]
    ) => {
      const worker = workerRef.current;
      if (!worker) return;
      const jobId = ++jobIdRef.current;
      setProcessing({
        stage: 'Updating paint recipes with spectral.js…',
        percent: 40,
      });
      const payload: WorkerRequest = {
        type: 'match-only',
        jobId,
        clusterHexes: currentMap.clusterHexes,
        clusterCounts: currentMap.clusterCounts,
        clusterAnchors: currentMap.clusterAnchors,
        totalPixels: currentMap.width * currentMap.height,
        paints: inventory,
        simplicity: nextSettings.simplicity,
        maxMixPaints: nextSettings.maxMixPaints,
      };
      worker.postMessage(payload);
    },
    []
  );

  // Debounce clustering / smoothing changes
  const prevClusterKeyRef = useRef<string>('');
  const prevMatchKeyRef = useRef<string>('');
  const debounceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!hydrated || !workingPixelsRef.current || !imageDataUrl) return;

    const clusterKey = `${settings.colorCount}|${settings.minRegionSize}`;
    const paintSig = paints
      .filter((p) => p.mixable)
      .map((p) => `${p.id}:${p.hex}`)
      .sort()
      .join(',');
    const matchKey = `${settings.simplicity}|${settings.maxMixPaints}|${paintSig}`;

    const clusterChanged = clusterKey !== prevClusterKeyRef.current;
    const matchChanged = matchKey !== prevMatchKeyRef.current;

    if (!clusterChanged && !matchChanged) return;

    if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = window.setTimeout(() => {
      if (clusterChanged && workingPixelsRef.current) {
        prevClusterKeyRef.current = clusterKey;
        prevMatchKeyRef.current = matchKey;
        runFullProcess(workingPixelsRef.current, settings, paints);
      } else if (matchChanged && mapData) {
        prevMatchKeyRef.current = matchKey;
        runMatchOnly(mapData, settings, paints);
      }
    }, 180);

    return () => {
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
    };
  }, [
    hydrated,
    imageDataUrl,
    settings,
    paints,
    mapData,
    runFullProcess,
    runMatchOnly,
  ]);

  const handleUploadImage = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setStudioError('Please upload a JPG, PNG, or WebP image.');
      return;
    }

    try {
      setStudioError(null);
      setProcessing({ stage: 'Loading image…', percent: 2 });
      const compressed = await fileToCompressedDataUrl(file, 1280, 0.88);
      const pixels = await extractWorkingPixels(compressed.dataUrl, 520);

      const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      workingPixelsRef.current = pixels;

      setActiveProjectId(null);
      setProjectName(baseName || 'Untitled painting');
      setImageDataUrl(compressed.dataUrl);
      setThumbnailDataUrl(compressed.thumbnailDataUrl);
      setImageDims({ width: compressed.width, height: compressed.height });
      setSelectedCluster(null);
      setIsDirty(true);
      setActiveView('studio');

      prevClusterKeyRef.current = `${settings.colorCount}|${settings.minRegionSize}`;
      prevMatchKeyRef.current = `${settings.simplicity}|${settings.maxMixPaints}|${paints
        .filter((p) => p.mixable)
        .map((p) => `${p.id}:${p.hex}`)
        .sort()
        .join(',')}`;

      runFullProcess(pixels, settings, paints);
    } catch (err) {
      setStudioError(
        err instanceof Error ? err.message : 'Could not load that image.'
      );
      setProcessing(null);
    }
  };

  const handleChangeSettings = (next: ProjectSettings) => {
    setSettings(next);
    setDefaultSimplicity(next.simplicity);
    setIsDirty(true);
  };

  const handleSaveProject = async () => {
    if (!imageDataUrl) return;
    const now = Date.now();
    const id = activeProjectId ?? `project-${crypto.randomUUID()}`;
    const existing = projects.find((p) => p.id === id);

    const project: SavedProject = {
      id,
      name: projectName.trim() || 'Untitled painting',
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      imageDataUrl,
      thumbnailDataUrl: thumbnailDataUrl ?? imageDataUrl,
      imageWidth: imageDims.width,
      imageHeight: imageDims.height,
      settings,
      palette,
      mapWidth: mapData?.width ?? 0,
      mapHeight: mapData?.height ?? 0,
    };

    await dbSaveProject(project);
    setProjects((prev) => {
      const rest = prev.filter((p) => p.id !== id);
      return [project, ...rest];
    });
    setActiveProjectId(id);
    setIsDirty(false);
    notify(`Saved "${project.name}".`);
  };

  const handleOpenProject = async (project: SavedProject) => {
    try {
      setActiveView('studio');
      setStudioError(null);
      setSelectedCluster(null);
      setProcessing({ stage: 'Rebuilding colour map…', percent: 3 });

      const pixels = await extractWorkingPixels(project.imageDataUrl, 520);
      workingPixelsRef.current = pixels;

      setActiveProjectId(project.id);
      setProjectName(project.name);
      setImageDataUrl(project.imageDataUrl);
      setThumbnailDataUrl(project.thumbnailDataUrl);
      setImageDims({ width: project.imageWidth, height: project.imageHeight });
      setSettings(project.settings);
      setIsDirty(false);

      prevClusterKeyRef.current = `${project.settings.colorCount}|${project.settings.minRegionSize}`;
      prevMatchKeyRef.current = `${project.settings.simplicity}|${project.settings.maxMixPaints}|${paints
        .filter((p) => p.mixable)
        .map((p) => `${p.id}:${p.hex}`)
        .sort()
        .join(',')}`;

      runFullProcess(pixels, project.settings, paints);
    } catch (err) {
      setStudioError(
        err instanceof Error ? err.message : 'Could not open this project.'
      );
      setProcessing(null);
    }
  };

  const handleDuplicateProject = async (project: SavedProject) => {
    const now = Date.now();
    const copy: SavedProject = {
      ...project,
      id: `project-${crypto.randomUUID()}`,
      name: `${project.name} (copy)`,
      createdAt: now,
      updatedAt: now,
    };
    await dbSaveProject(copy);
    setProjects((prev) => [copy, ...prev]);
    notify(`Duplicated "${project.name}".`);
  };

  const handleDeleteProject = async (id: string) => {
    await dbDeleteProject(id);
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (activeProjectId === id) {
      setActiveProjectId(null);
      setIsDirty(true);
    }
    notify('Project deleted.');
  };

  const handleSavePaint = async (paint: Paint) => {
    await dbSavePaint(paint);
    setPaints((prev) => {
      const idx = prev.findIndex((p) => p.id === paint.id);
      if (idx === -1) return [...prev, paint];
      const next = prev.slice();
      next[idx] = paint;
      return next;
    });
    notify(`Saved "${paint.name}".`);
  };

  const handleDeletePaint = async (id: string) => {
    await dbDeletePaint(id);
    setPaints((prev) => prev.filter((p) => p.id !== id));
    notify('Paint removed from inventory.');
  };

  const handleImportPaints = async (
    incoming: Paint[],
    mode: 'merge' | 'replace'
  ) => {
    let nextPaints: Paint[];
    if (mode === 'replace') {
      nextPaints = incoming;
    } else {
      const byId = new Map(paints.map((p) => [p.id, p]));
      for (const p of incoming) byId.set(p.id, p);
      nextPaints = Array.from(byId.values());
    }
    await replaceAllPaints(nextPaints);
    setPaints(nextPaints);
    notify(
      mode === 'replace'
        ? `Replaced inventory with ${nextPaints.length} paints.`
        : `Merged ${incoming.length} paints into inventory.`
    );
  };

  const handleImportBundle = async (
    bundle: ParsedBackup,
    mode: 'merge' | 'replace'
  ) => {
    if (bundle.hasPaints) {
      await handleImportPaints(bundle.paints, mode);
    }
    if (bundle.hasProjects) {
      let nextProjects: SavedProject[];
      if (mode === 'replace') {
        nextProjects = bundle.projects;
      } else {
        const byId = new Map(projects.map((p) => [p.id, p]));
        for (const p of bundle.projects) byId.set(p.id, p);
        nextProjects = Array.from(byId.values()).sort(
          (a, b) => b.updatedAt - a.updatedAt
        );
      }
      await replaceAllProjects(nextProjects);
      setProjects(nextProjects);
    }
    notify('Backup imported.');
  };

  const triggerNewPainting = () => {
    setActiveView('studio');
    uploadInputRef.current?.click();
  };

  return (
    <div className="min-h-screen bg-[var(--canvas)] text-[var(--ink)] flex flex-col">
      {/* Hidden shared image upload input */}
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleUploadImage(file);
          e.target.value = '';
        }}
      />

      {/* Desktop Top Bar (3-zone contract: wordmark — links — primary action) */}
      <header className="hidden md:flex items-center justify-between gap-8 px-6 lg:px-8 h-14 border-b border-[var(--border)] bg-[var(--surface)] sticky top-0 z-30">
        <button
          type="button"
          onClick={() => setActiveView('studio')}
          className="font-display text-lg font-bold tracking-tight text-[var(--ink)] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Paint Planner
        </button>

        <nav className="flex items-center gap-7 text-sm font-medium">
          {(
            [
              { id: 'studio', label: 'Studio' },
              { id: 'paints', label: 'My Paints' },
              { id: 'projects', label: 'Projects' },
            ] as Array<{ id: AppView; label: string }>
          ).map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--ink)] text-[var(--ink)]'
                    : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} studio theme`}
            title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
            className="w-9 h-9 flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors"
          >
            {theme === 'light' ? (
              <Moon className="w-4 h-4" />
            ) : (
              <Sun className="w-4 h-4" />
            )}
          </button>
          <button
            type="button"
            onClick={triggerNewPainting}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap shrink-0"
          >
            New Painting
          </button>
        </div>
      </header>

      {/* Mobile Compact Top Header (44px) */}
      <header className="md:hidden sticky top-0 z-30 h-11 px-4 flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md">
        <span className="font-display text-base font-bold tracking-tight whitespace-nowrap shrink-0">
          Paint Planner
        </span>
        <button
          type="button"
          onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} studio theme`}
          className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink)]"
        >
          {theme === 'light' ? (
            <Moon className="w-4 h-4" />
          ) : (
            <Sun className="w-4 h-4" />
          )}
        </button>
      </header>

      {/* Main content */}
      <main className="flex-1">
        {activeView === 'studio' && (
          <StudioView
            projectName={projectName}
            onChangeProjectName={(name) => {
              setProjectName(name);
              setIsDirty(true);
            }}
            hasImage={Boolean(imageDataUrl)}
            isDirty={isDirty}
            onUploadImage={handleUploadImage}
            onSaveProject={handleSaveProject}
            mapData={mapData}
            palette={palette}
            settings={settings}
            onChangeSettings={handleChangeSettings}
            viewMode={viewMode}
            onChangeViewMode={setViewMode}
            showNumbers={showNumbers}
            onToggleNumbers={() => setShowNumbers((v) => !v)}
            selectedCluster={selectedCluster}
            onSelectCluster={setSelectedCluster}
            processing={processing}
            error={studioError}
            paints={paints}
            onGoToPaints={() => setActiveView('paints')}
            theme={theme}
            uploadInputRef={uploadInputRef}
          />
        )}

        {activeView === 'paints' && (
          <InventoryView
            paints={paints}
            onSavePaint={handleSavePaint}
            onDeletePaint={handleDeletePaint}
            onImportPaints={handleImportPaints}
            onNotify={notify}
          />
        )}

        {activeView === 'projects' && (
          <ProjectsView
            projects={projects}
            paints={paints}
            activeProjectId={activeProjectId}
            onOpenProject={handleOpenProject}
            onDuplicateProject={handleDuplicateProject}
            onDeleteProject={handleDeleteProject}
            onNewPainting={triggerNewPainting}
            onImportBundle={handleImportBundle}
            onNotify={notify}
          />
        )}
      </main>

      {/* Quiet open-source license notice */}
      <footer className="hidden md:flex items-center justify-center px-6 py-4 text-xs text-[var(--ink-muted)] border-t border-[var(--border)]">
        <span>
          Uses{' '}
          <a
            href="https://github.com/rvanwijnen/spectral.js"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-4 hover:text-[var(--ink)]"
          >
            spectral.js
          </a>
          ,{' '}
          <a
            href="https://github.com/Evercoder/culori"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-4 hover:text-[var(--ink)]"
          >
            culori
          </a>
          , and region cleanup/labeling adapted from{' '}
          <a
            href="https://github.com/drakarah/paintbynumbersgenerator"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-4 hover:text-[var(--ink)]"
          >
            paintbynumbersgenerator
          </a>{' '}
          (all MIT licensed) · All processing runs locally in your browser.
        </span>
      </footer>

      {/* Mobile Fixed Bottom Tab Bar (56px; combined mobile sticky = 100px <= 15%) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md pb-safe"
        aria-label="Primary navigation"
      >
        <div className="grid grid-cols-3 h-14">
          {(
            [
              { id: 'studio', label: 'Studio', icon: Layers },
              { id: 'paints', label: 'My Paints', icon: Palette },
              { id: 'projects', label: 'Projects', icon: FolderOpen },
            ] as Array<{ id: AppView; label: string; icon: typeof Layers }>
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveView(tab.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                  active ? 'text-[var(--ink)]' : 'text-[var(--ink-muted)]'
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={active ? 2.25 : 1.75} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Quiet toast notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-[var(--ink)] text-[var(--accent-ink)] text-xs font-medium shadow-lg whitespace-nowrap"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
