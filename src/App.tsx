import { useEffect, useState, useCallback, useRef } from 'react';
import { Check, Plus, Trash2, X, Menu } from 'lucide-react';
import type {
  EnvironmentAudit,
  EpisodeProject,
  ExportSettings,
  RenderExport,
  ShotPrompt,
  UploadedClip,
} from './types';
import { ScriptStage } from './components/ScriptStage';
import { StoryRetentionStage } from './components/StoryRetentionStage';
import { ContinuityStage } from './components/ContinuityStage';
import { FlowPackageStage } from './components/FlowPackageStage';
import { SoundDesignStage } from './components/SoundDesignStage';
import { FootageAuditStage } from './components/FootageAuditStage';
import { EditExportStage } from './components/EditExportStage';

const STAGES = [
  { id: 1, num: '01', label: 'Script & Audio' },
  { id: 2, num: '02', label: 'Story & Retention' },
  { id: 3, num: '03', label: 'Continuity Bible' },
  { id: 4, num: '04', label: 'Flow Package' },
  { id: 5, num: '05', label: 'Sound Design' },
  { id: 6, num: '06', label: 'Footage Audit' },
  { id: 7, num: '07', label: 'Edit & Export' },
];

export default function App() {
  const [envAudit, setEnvAudit] = useState<EnvironmentAudit | null>(null);
  const [projects, setProjects] = useState<EpisodeProject[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [stage, setStage] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [generatingFlow, setGeneratingFlow] = useState<boolean>(false);
  const [renderJob, setRenderJob] = useState<RenderExport | null>(null);
  const [toast, setToast] = useState<{ kind: 'error' | 'info'; message: string } | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const showToast = useCallback((kind: 'error' | 'info', message: string) => {
    setToast({ kind, message });
    if (kind === 'info') {
      setTimeout(() => {
        setToast((prev) => (prev?.message === message ? null : prev));
      }, 3600);
    }
  }, []);

  const activeProject = projects.find((p) => p.id === activeId) || null;

  const replaceProject = useCallback((updated: EpisodeProject) => {
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === updated.id);
      if (!exists) return [updated, ...prev];
      return prev.map((p) => (p.id === updated.id ? updated : p));
    });
  }, []);

  const createEpisode = useCallback(async (numberHint?: string) => {
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        episodeNumber: numberHint || 'EP01',
        title: 'Untitled Historical Episode',
        targetDurationMinutes: 5,
      }),
    });
    const data = (await res.json()) as { project?: EpisodeProject; error?: string };
    if (!res.ok || !data.project) {
      throw new Error(data.error || 'Could not create episode.');
    }
    replaceProject(data.project);
    setActiveId(data.project.id);
    setStage(1);
    setRenderJob(null);
    return data.project;
  }, [replaceProject]);

  // Initial load: live server environment audit + saved episodes
  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const [auditRes, projRes] = await Promise.all([
          fetch('/api/environment'),
          fetch('/api/projects'),
        ]);
        if (!cancelled && auditRes.ok) {
          setEnvAudit((await auditRes.json()) as EnvironmentAudit);
        }
        if (!cancelled && projRes.ok) {
          const data = (await projRes.json()) as { projects: EpisodeProject[] };
          if (data.projects.length > 0) {
            setProjects(data.projects);
            setActiveId(data.projects[0].id);
            if (data.projects[0].lastExport?.status === 'completed') {
              setStage(7);
            }
          } else {
            await createEpisode('EP01');
          }
        }
      } catch (err) {
        if (!cancelled) {
          showToast('error', err instanceof Error ? err.message : 'Unable to reach studio server.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [createEpisode, showToast]);

  // Poll render status while FFmpeg job runs
  useEffect(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (!activeId || !renderJob || (renderJob.status !== 'processing' && renderJob.status !== 'queued')) {
      return;
    }
    pollRef.current = setInterval(async () => {
      try {
        const res = await fetch(`/api/projects/${activeId}/render/${renderJob.jobId}`);
        if (!res.ok) return;
        const data = (await res.json()) as { job: RenderExport };
        setRenderJob(data.job);
        if (data.job.status === 'completed' || data.job.status === 'failed') {
          if (pollRef.current) clearInterval(pollRef.current);
          const projRes = await fetch(`/api/projects/${activeId}`);
          if (projRes.ok) {
            const pData = (await projRes.json()) as { project: EpisodeProject };
            replaceProject(pData.project);
          }
          if (data.job.status === 'completed') {
            showToast('info', 'MP4 export completed and verified via ffprobe.');
          } else {
            showToast('error', data.job.error || 'FFmpeg export failed.');
          }
        }
      } catch {
        // retry on next tick
      }
    }, 1500);

    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [activeId, renderJob?.jobId, renderJob?.status, replaceProject, showToast]);

  const updateActiveLocal = useCallback((patch: Partial<EpisodeProject>) => {
    if (!activeId) return;
    setProjects((prev) => prev.map((p) => (p.id === activeId ? { ...p, ...patch } : p)));
  }, [activeId]);

  const saveActiveProject = useCallback(async (patch?: Partial<EpisodeProject>) => {
    if (!activeProject) return;
    const payload = {
      episodeNumber: patch?.episodeNumber ?? activeProject.episodeNumber,
      title: patch?.title ?? activeProject.title,
      seriesNotes: patch?.seriesNotes ?? activeProject.seriesNotes,
      targetDurationMinutes: patch?.targetDurationMinutes ?? activeProject.targetDurationMinutes,
      scriptText: patch?.scriptText ?? activeProject.scriptText,
      analysis: patch?.analysis ?? activeProject.analysis,
      continuity: patch?.continuity ?? activeProject.continuity,
      flowPackage: patch?.flowPackage ?? activeProject.flowPackage,
      clips: patch?.clips ?? activeProject.clips,
      exportSettings: patch?.exportSettings ?? activeProject.exportSettings,
    };
    const res = await fetch(`/api/projects/${activeProject.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { project?: EpisodeProject; error?: string };
    if (!res.ok || !data.project) {
      showToast('error', data.error || 'Failed to save episode.');
      return;
    }
    replaceProject(data.project);
    if (!patch) showToast('info', 'Episode draft saved.');
  }, [activeProject, replaceProject, showToast]);

  const handleAnalyze = async () => {
    if (!activeProject) return;
    setAnalyzing(true);
    setToast(null);
    try {
      const res = await fetch(`/api/projects/${activeProject.id}/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          episodeNumber: activeProject.episodeNumber,
          title: activeProject.title,
          seriesNotes: activeProject.seriesNotes,
          targetDurationMinutes: activeProject.targetDurationMinutes,
          scriptText: activeProject.scriptText,
        }),
      });
      const data = (await res.json()) as { project?: EpisodeProject; error?: string };
      if (!res.ok || !data.project) {
        throw new Error(data.error || 'Analysis failed.');
      }
      replaceProject(data.project);
      setStage(2);
      showToast('info', 'Story analysis, accuracy ledger, and continuity bible ready.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Script analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleGenerateFlow = async (shotCount = 14) => {
    if (!activeProject) return;
    setGeneratingFlow(true);
    setToast(null);
    try {
      const res = await fetch(`/api/projects/${activeProject.id}/generate-flow`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shotCount }),
      });
      const data = (await res.json()) as { project?: EpisodeProject; error?: string };
      if (!res.ok || !data.project) {
        throw new Error(data.error || 'Flow package generation failed.');
      }
      replaceProject(data.project);
      setStage(4);
      showToast('info', 'Google Flow package and sound design plan ready.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Flow package generation failed.');
    } finally {
      setGeneratingFlow(false);
    }
  };

  const handleUploadAudio = async (slot: 'voiceover' | 'music', file: File) => {
    if (!activeProject) return;
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`/api/projects/${activeProject.id}/upload/${slot}`, {
      method: 'POST',
      body: formData,
    });
    const data = (await res.json()) as { project?: EpisodeProject; error?: string };
    if (!res.ok || !data.project) {
      showToast('error', data.error || 'Audio upload failed.');
      return;
    }
    replaceProject(data.project);
    showToast('info', `${slot === 'voiceover' ? 'Voiceover' : 'Music bed'} uploaded and measured via ffprobe.`);
  };

  const handleDeleteAudio = async (slot: 'voiceover' | 'music') => {
    if (!activeProject) return;
    const res = await fetch(`/api/projects/${activeProject.id}/audio/${slot}`, { method: 'DELETE' });
    const data = (await res.json()) as { project?: EpisodeProject };
    if (res.ok && data.project) replaceProject(data.project);
  };

  const handleUploadClips = async (files: File[]) => {
    if (!activeProject) return;
    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file);
    }
    const res = await fetch(`/api/projects/${activeProject.id}/upload/clips`, {
      method: 'POST',
      body: formData,
    });
    const data = (await res.json()) as { project?: EpisodeProject; addedCount?: number; error?: string };
    if (!res.ok || !data.project) {
      showToast('error', data.error || 'Clip upload failed.');
      return;
    }
    replaceProject(data.project);
    showToast('info', `Probed and added ${data.addedCount ?? files.length} video clip(s).`);
  };

  const handleDeleteClip = async (clipId: string) => {
    if (!activeProject) return;
    const res = await fetch(`/api/projects/${activeProject.id}/clips/${clipId}`, { method: 'DELETE' });
    const data = (await res.json()) as { project?: EpisodeProject };
    if (res.ok && data.project) replaceProject(data.project);
  };

  const handleUpdateClip = (clipId: string, patch: Partial<UploadedClip>) => {
    if (!activeProject) return;
    const clips = activeProject.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c));
    updateActiveLocal({ clips });
  };

  const handleReorderClip = (clipId: string, direction: 'up' | 'down') => {
    if (!activeProject) return;
    const sorted = [...activeProject.clips].sort((a, b) => a.orderIndex - b.orderIndex);
    const idx = sorted.findIndex((c) => c.id === clipId);
    if (idx === -1) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= sorted.length) return;
    const temp = sorted[idx];
    sorted[idx] = sorted[targetIdx];
    sorted[targetIdx] = temp;
    const reindexed = sorted.map((c, i) => ({ ...c, orderIndex: i }));
    updateActiveLocal({ clips: reindexed });
  };

  const handleUpdateShot = (shotId: string, updated: ShotPrompt) => {
    if (!activeProject?.flowPackage) return;
    const shots = activeProject.flowPackage.shots.map((s) => (s.shotId === shotId ? updated : s));
    updateActiveLocal({ flowPackage: { ...activeProject.flowPackage, shots } });
  };

  const handleUpdateExportSettings = (patch: Partial<ExportSettings>) => {
    if (!activeProject) return;
    updateActiveLocal({ exportSettings: { ...activeProject.exportSettings, ...patch } });
  };

  const handleStartExport = async () => {
    if (!activeProject) return;
    try {
      await saveActiveProject();
      const res = await fetch(`/api/projects/${activeProject.id}/render`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exportSettings: activeProject.exportSettings }),
      });
      const data = (await res.json()) as { job?: RenderExport; error?: string };
      if (!res.ok || !data.job) {
        throw new Error(data.error || 'Could not start export.');
      }
      setRenderJob(data.job);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Export failed to start.');
    }
  };

  const handleNewEpisode = async () => {
    const nextNum = `EP${String(projects.length + 1).padStart(2, '0')}`;
    try {
      await createEpisode(nextNum);
      setSidebarOpen(false);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to create episode.');
    }
  };

  const handleDeleteProject = async (id: string) => {
    const res = await fetch(`/api/projects/${id}`, { method: 'DELETE' });
    if (!res.ok) return;
    const remaining = projects.filter((p) => p.id !== id);
    setProjects(remaining);
    if (activeId === id) {
      if (remaining.length > 0) {
        setActiveId(remaining[0].id);
        setRenderJob(null);
      } else {
        await createEpisode('EP01');
      }
    }
  };

  const isStageComplete = (stageId: number): boolean => {
    if (!activeProject) return false;
    switch (stageId) {
      case 1:
        return activeProject.scriptText.trim().length >= 30;
      case 2:
        return Boolean(activeProject.analysis);
      case 3:
        return Boolean(activeProject.continuity);
      case 4:
        return Boolean(activeProject.flowPackage);
      case 5:
        return Boolean(activeProject.flowPackage?.soundDesign);
      case 6:
        return activeProject.clips.length > 0;
      case 7:
        return activeProject.lastExport?.status === 'completed';
      default:
        return false;
    }
  };

  return (
    <div className="min-h-screen bg-[#0E0F12] text-[#F2EFE9] flex flex-col">
      {/* Top Bar — Strict 3-Zone Contract */}
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-8 border-b border-white/[0.08] bg-[#0E0F12]/95 px-6 backdrop-blur-sm">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className="rounded-md p-1.5 text-[#C5C2BA] hover:bg-white/[0.06] lg:hidden"
            aria-label="Toggle studio menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-display text-lg font-normal tracking-tight text-[#F2EFE9] whitespace-nowrap shrink-0">
            Chronicle Cutting Room
          </span>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-xs text-[#9A9891] min-w-0">
          {activeProject && (
            <span className="truncate font-mono text-xs text-[#C5C2BA] tabular-nums">
              {activeProject.episodeNumber} / {activeProject.title || 'Untitled Historical Episode'}
            </span>
          )}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleNewEpisode}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#C89B54] px-3.5 py-2 text-xs font-semibold text-[#0E0F12] transition-colors hover:bg-[#D5AD6C] whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            New Episode
          </button>
        </div>
      </header>

      {/* Main Layout */}
      <div className="flex flex-1 min-h-0">
        {/* Left Production Sidebar */}
        <aside
          className={`${
            sidebarOpen ? 'fixed inset-y-16 left-0 z-40 block' : 'hidden'
          } w-64 shrink-0 border-r border-white/[0.08] bg-[#121418] lg:block lg:static`}
        >
          <div className="flex h-full flex-col justify-between p-5 gap-8">
            <div className="space-y-6">
              <div>
                <p className="px-2.5 text-[11px] font-medium text-[#7B7A74]">Production Workflow</p>
                <nav className="mt-2.5 space-y-1" aria-label="Production stages">
                  {STAGES.map((item) => {
                    const active = stage === item.id;
                    const done = isStageComplete(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setStage(item.id);
                          setSidebarOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-md px-2.5 py-2.5 text-left text-sm transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-[#1F2229] font-semibold text-[#F2EFE9]'
                            : 'text-[#9A9891] hover:bg-white/[0.04] hover:text-[#F2EFE9]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className={`font-mono text-xs tabular-nums ${active ? 'text-[#C89B54]' : 'text-[#6B6A64]'}`}>
                            {item.num}
                          </span>
                          <span className="truncate">{item.label}</span>
                        </span>
                        {done && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
                      </button>
                    );
                  })}
                </nav>
              </div>
            </div>

            {/* Saved Episodes Switcher */}
            <div className="border-t border-white/[0.08] pt-5 space-y-2.5">
              <p className="px-2 text-[11px] font-medium text-[#7B7A74]">Episodes</p>
              <div className="max-h-48 space-y-1 overflow-y-auto">
                {projects.map((p) => (
                  <div
                    key={p.id}
                    className={`group flex items-center justify-between gap-2 rounded-md px-2 py-2 text-xs ${
                      p.id === activeId ? 'bg-white/[0.06] text-[#F2EFE9]' : 'text-[#9A9891] hover:bg-white/[0.03]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveId(p.id);
                        setRenderJob(null);
                        setSidebarOpen(false);
                      }}
                      className="flex-1 truncate text-left"
                    >
                      <span className="font-mono text-[#C89B54] mr-1.5">{p.episodeNumber}</span>
                      <span>{p.title || 'Untitled'}</span>
                    </button>
                    {projects.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteProject(p.id)}
                        aria-label={`Delete ${p.episodeNumber}`}
                        className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-[#7B7A74] hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </aside>

        {/* Main Viewport */}
        <main className="flex-1 min-w-0 px-6 py-8 lg:px-10 lg:py-10">
          <div className="mx-auto max-w-6xl space-y-6">
            {toast && (
              <div
                role="status"
                className={`flex items-center justify-between gap-4 rounded-md border px-4 py-3 text-xs ${
                  toast.kind === 'error'
                    ? 'border-red-500/30 bg-red-500/10 text-red-200'
                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                }`}
              >
                <span>{toast.message}</span>
                <button
                  type="button"
                  onClick={() => setToast(null)}
                  className="text-current opacity-70 hover:opacity-100"
                  aria-label="Dismiss notification"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {activeProject?.lastExport?.status === 'completed' && stage !== 7 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs">
                <span className="text-emerald-100">
                  Final video ready for <span className="font-mono">{activeProject.episodeNumber}</span> — watch or download in Stage 07.
                </span>
                <button
                  type="button"
                  onClick={() => setStage(7)}
                  className="rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-[#0E0F12] hover:bg-emerald-400 whitespace-nowrap shrink-0"
                >
                  Open Final Video (Stage 07)
                </button>
              </div>
            )}

            {loading || !activeProject ? (
              <div className="py-24 text-center text-sm text-[#9A9891]">Loading Chronicle Cutting Room...</div>
            ) : stage === 1 ? (
              <ScriptStage
                project={activeProject}
                envAudit={envAudit}
                analyzing={analyzing}
                onUpdateProject={updateActiveLocal}
                onSaveProject={saveActiveProject}
                onUploadAudio={handleUploadAudio}
                onDeleteAudio={handleDeleteAudio}
                onAnalyze={handleAnalyze}
                onGoToStage={setStage}
              />
            ) : stage === 2 ? (
              <StoryRetentionStage
                project={activeProject}
                generatingFlow={generatingFlow}
                onGenerateFlow={handleGenerateFlow}
                onGoToStage={setStage}
              />
            ) : stage === 3 ? (
              <ContinuityStage
                project={activeProject}
                generatingFlow={generatingFlow}
                onGenerateFlow={handleGenerateFlow}
                onGoToStage={setStage}
              />
            ) : stage === 4 ? (
              <FlowPackageStage
                project={activeProject}
                generatingFlow={generatingFlow}
                onGenerateFlow={handleGenerateFlow}
                onUpdateShot={handleUpdateShot}
                onSaveProject={saveActiveProject}
                onGoToStage={setStage}
              />
            ) : stage === 5 ? (
              <SoundDesignStage
                project={activeProject}
                onUploadMusic={(file) => handleUploadAudio('music', file)}
                onDeleteMusic={() => handleDeleteAudio('music')}
                onGoToStage={setStage}
              />
            ) : stage === 6 ? (
              <FootageAuditStage
                project={activeProject}
                onUploadClips={handleUploadClips}
                onUpdateClip={handleUpdateClip}
                onDeleteClip={handleDeleteClip}
                onSaveProject={saveActiveProject}
                onGoToStage={setStage}
              />
            ) : (
              <EditExportStage
                project={activeProject}
                renderJob={renderJob}
                onUpdateClip={handleUpdateClip}
                onReorderClip={handleReorderClip}
                onUpdateExportSettings={handleUpdateExportSettings}
                onStartExport={handleStartExport}
                onGoToStage={setStage}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
