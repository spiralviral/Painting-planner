import { useRef, useState } from 'react';
import {
  Copy,
  Download,
  FolderOpen,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Paint, SavedProject } from '../types';
import {
  buildBackupBundle,
  parseAndValidateBackup,
  triggerJsonDownload,
  type ParsedBackup,
} from '../utils/storage';

interface ProjectsViewProps {
  projects: SavedProject[];
  paints: Paint[];
  activeProjectId: string | null;
  onOpenProject: (project: SavedProject) => void;
  onDuplicateProject: (project: SavedProject) => void;
  onDeleteProject: (id: string) => void;
  onNewPainting: () => void;
  onImportBundle: (bundle: ParsedBackup, mode: 'merge' | 'replace') => void;
  onNotify: (msg: string) => void;
}

export function ProjectsView({
  projects,
  paints,
  activeProjectId,
  onOpenProject,
  onDuplicateProject,
  onDeleteProject,
  onNewPainting,
  onImportBundle,
  onNotify,
}: ProjectsViewProps) {
  const importInputRef = useRef<HTMLInputElement>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pendingBackup, setPendingBackup] = useState<ParsedBackup | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const handleExportAll = () => {
    const bundle = buildBackupBundle({ paints, projects });
    triggerJsonDownload(
      bundle,
      `paint-planner-backup-${new Date().toISOString().slice(0, 10)}.json`
    );
    onNotify(
      `Exported ${paints.length} paints and ${projects.length} projects.`
    );
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      const parsed = parseAndValidateBackup(text);
      setPendingBackup(parsed);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Could not read that backup file.'
      );
    }
  };

  const formatDate = (ts: number) =>
    new Date(ts).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-12 space-y-6">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
            Projects
          </h1>
          <p className="text-sm text-[var(--ink-muted)] tabular-nums">
            {projects.length} saved {projects.length === 1 ? 'project' : 'projects'} · stored locally in your browser
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportAll}
            className="min-h-[44px] sm:min-h-[40px] px-3.5 text-sm font-medium rounded-lg border border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface-subtle)] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Export backup
          </button>
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="min-h-[44px] sm:min-h-[40px] px-3.5 text-sm font-medium rounded-lg border border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface-subtle)] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            Import backup
          </button>
          <button
            type="button"
            onClick={onNewPainting}
            className="min-h-[44px] sm:min-h-[40px] px-4 text-sm font-medium rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            New painting
          </button>
        </div>
      </div>

      {importError && (
        <p className="text-sm text-[var(--match-none)]">{importError}</p>
      )}

      {/* Projects grid or empty state */}
      {projects.length === 0 ? (
        <div className="border border-dashed border-[var(--border-strong)] rounded-2xl bg-[var(--surface)] p-12 text-center space-y-4">
          <p className="text-base font-medium">No saved projects yet</p>
          <p className="text-sm text-[var(--ink-muted)] max-w-md mx-auto">
            Upload a reference photo in Studio and save it to come back to your colour map and paint recipes anytime.
          </p>
          <button
            type="button"
            onClick={onNewPainting}
            className="min-h-[44px] px-5 text-sm font-medium rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Start first painting
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {projects.map((project) => {
            const isActive = project.id === activeProjectId;
            return (
              <article
                key={project.id}
                className={`flex flex-col bg-[var(--surface)] border rounded-xl overflow-hidden transition-colors ${
                  isActive
                    ? 'border-[var(--ink)]'
                    : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onOpenProject(project)}
                  className="aspect-[4/3] w-full studio-backdrop-grid overflow-hidden block cursor-pointer"
                >
                  <img
                    src={project.thumbnailDataUrl || project.imageDataUrl}
                    alt={project.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </button>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1">
                    <h2 className="font-display text-base font-semibold truncate">
                      {project.name}
                    </h2>
                    <div className="text-xs text-[var(--ink-muted)] flex items-center gap-1.5 tabular-nums">
                      <span>{project.settings.colorCount} colours</span>
                      <span aria-hidden="true">·</span>
                      <span>Up to {project.settings.maxMixPaints} paints</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDate(project.updatedAt)}</span>
                    </div>

                    {/* Mini palette strip showing matched spectral.js colours */}
                    {project.palette.length > 0 && (
                      <div className="flex h-3 rounded-sm overflow-hidden border border-[var(--border)] mt-2">
                        {project.palette.slice(0, 14).map((entry) => (
                          <span
                            key={entry.clusterIndex}
                            className="flex-1"
                            style={{ backgroundColor: entry.matchedHex }}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
                    <button
                      type="button"
                      onClick={() => onOpenProject(project)}
                      className="min-h-[38px] px-3 text-xs font-medium rounded-md bg-[var(--surface-subtle)] text-[var(--ink)] hover:bg-[var(--surface-hover)] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      Open
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onDuplicateProject(project)}
                        className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-md text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors"
                        aria-label={`Duplicate ${project.name}`}
                        title="Duplicate"
                      >
                        <Copy className="w-4 h-4" />
                      </button>

                      {confirmDeleteId === project.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteProject(project.id);
                              setConfirmDeleteId(null);
                            }}
                            className="min-h-[34px] px-2.5 text-xs font-medium rounded-md bg-[var(--match-none)] text-white"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[34px] px-2 text-xs text-[var(--ink-muted)]"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(project.id)}
                          className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-md text-[var(--ink-muted)] hover:text-[var(--match-none)] hover:bg-[var(--surface-subtle)] transition-colors"
                          aria-label={`Delete ${project.name}`}
                          title="Delete"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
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

      {/* Validated import confirmation */}
      {pendingBackup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
            <h2 className="font-display text-lg font-semibold">
              Import backup
            </h2>
            <p className="text-sm text-[var(--ink-muted)] leading-relaxed">
              This file contains{' '}
              <span className="font-mono text-[var(--ink)]">
                {pendingBackup.paints.length}
              </span>{' '}
              paints and{' '}
              <span className="font-mono text-[var(--ink)]">
                {pendingBackup.projects.length}
              </span>{' '}
              saved projects. Choose whether to merge them with your current browser data or replace what's here.
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingBackup(null)}
                className="min-h-[40px] px-4 text-sm font-medium rounded-lg border border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onImportBundle(pendingBackup, 'merge');
                  setPendingBackup(null);
                }}
                className="min-h-[40px] px-4 text-sm font-medium rounded-lg border border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]"
              >
                Merge
              </button>
              <button
                type="button"
                onClick={() => {
                  onImportBundle(pendingBackup, 'replace');
                  setPendingBackup(null);
                }}
                className="min-h-[40px] px-4 text-sm font-medium rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
              >
                Replace
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
