import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, ArrowDown, Download, Loader2, CheckCircle2, AlertTriangle, Copy, Check, Play, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react';
import type { ColorGradePreset, EpisodeProject, ExportFileItem, ExportSettings, RenderExport, UploadedClip } from '../types';
import { formatBytes, formatTimecode } from '../lib/exportPackage';

interface EditExportStageProps {
  project: EpisodeProject;
  renderJob: RenderExport | null;
  onUpdateClip: (clipId: string, patch: Partial<UploadedClip>) => void;
  onReorderClip: (clipId: string, direction: 'up' | 'down') => void;
  onUpdateExportSettings: (patch: Partial<ExportSettings>) => void;
  onStartExport: () => Promise<void>;
  onGoToStage: (stage: number) => void;
}

const GRADE_OPTIONS: Array<{ value: ColorGradePreset; label: string; desc: string }> = [
  { value: 'none', label: 'Original (No Grade)', desc: 'Preserve source Flow colours untouched.' },
  { value: 'feature_muted', label: 'Feature Film Muted', desc: 'Subtle cinematic contrast with gentle warm highlights and cool shadows.' },
  { value: 'archival_warm', label: 'Archival Warm', desc: 'Restrained warm sepia undertone and soft vignette for early eras.' },
  { value: 'dramatic_contrast', label: 'Dramatic Contrast', desc: 'Deeper shadows and reduced saturation for tense historical sequences.' },
];

const CHUNK_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB chunks stay safely under proxy 32 MiB response limit

async function fetchChunksToBlob(
  url: string,
  knownSizeBytes: number,
  onProgress: (pct: number) => void
): Promise<Blob> {
  let total = knownSizeBytes > 0 ? knownSizeBytes : 0;

  if (total === 0) {
    const probeRes = await fetch(url, {
      credentials: 'same-origin',
      headers: { Range: 'bytes=0-0' },
    });
    if (!probeRes.ok && probeRes.status !== 206) {
      throw new Error(`Server returned HTTP ${probeRes.status}`);
    }
    const contentRange = probeRes.headers.get('content-range');
    const match = contentRange?.match(/\/(\d+)$/);
    if (match) {
      total = Number(match[1]);
    } else {
      const fullBlob = await fetch(url, { credentials: 'same-origin' }).then((r) => {
        if (!r.ok) throw new Error(`Server returned HTTP ${r.status}`);
        return r.blob();
      });
      onProgress(100);
      return fullBlob.type ? fullBlob : new Blob([fullBlob], { type: 'video/mp4' });
    }
  }

  const chunks: BlobPart[] = [];
  let offset = 0;

  while (offset < total) {
    const end = Math.min(offset + CHUNK_SIZE_BYTES - 1, total - 1);
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: { Range: `bytes=${offset}-${end}` },
    });

    if (res.status === 200) {
      // Server ignored Range header and returned whole file
      const buf = await res.arrayBuffer();
      onProgress(100);
      return new Blob([buf], { type: 'video/mp4' });
    }

    if (res.status !== 206) {
      throw new Error(`Chunk request failed (HTTP ${res.status} at ${Math.round((offset / total) * 100)}%)`);
    }

    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0) {
      throw new Error('Server returned an empty video chunk.');
    }
    chunks.push(buf);
    offset += buf.byteLength;
    onProgress(Math.min(100, Math.round((offset / total) * 100)));
  }

  return new Blob(chunks, { type: 'video/mp4' });
}

export const EditExportStage: React.FC<EditExportStageProps> = ({
  project,
  renderJob,
  onUpdateClip,
  onReorderClip,
  onUpdateExportSettings,
  onStartExport,
  onGoToStage,
}) => {
  const [exportsList, setExportsList] = useState<ExportFileItem[]>([]);
  const [loadingExports, setLoadingExports] = useState<boolean>(true);
  const [selectedFilename, setSelectedFilename] = useState<string | null>(null);
  const [showOtherExports, setShowOtherExports] = useState<boolean>(false);

  const [blobVideoUrls, setBlobVideoUrls] = useState<Record<string, string>>({});
  const blobUrlsRef = useRef<Record<string, string>>({});
  const autoBlobAttemptedRef = useRef<Set<string>>(new Set());
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [loadingVideoFile, setLoadingVideoFile] = useState<string | null>(null);
  const [loadVideoPct, setLoadVideoPct] = useState<number>(0);
  const [videoError, setVideoError] = useState<string | null>(null);

  const [downloadingFile, setDownloadingFile] = useState<string | null>(null);
  const [downloadPct, setDownloadPct] = useState<number>(0);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<boolean>(false);
  const [copiedYt, setCopiedYt] = useState<boolean>(false);

  const settings = project.exportSettings;
  const sortedClips = [...project.clips].sort((a, b) => a.orderIndex - b.orderIndex);
  const includedClips = sortedClips.filter((c) => c.includeInEdit && c.hasVideo);

  const clipsDuration = includedClips.reduce((sum, clip) => {
    const start = Math.max(0, clip.trimInSec || 0);
    const end = clip.trimOutSec > start ? Math.min(clip.trimOutSec, clip.durationSec) : clip.durationSec;
    return sum + Math.max(0, end - start);
  }, 0);
  const titleDur = settings.includeTitleCard ? settings.titleCardDurationSec : 0;
  const totalEstSec = clipsDuration + titleDur;

  const activeJob = renderJob || project.lastExport;
  const isRendering = activeJob?.status === 'processing' || activeJob?.status === 'queued';
  const yt = project.flowPackage?.youtubePackaging;

  const posterUrl = useMemo(() => {
    const thumb = sortedClips.find((c) => Boolean(c.thumbnailFile))?.thumbnailFile;
    if (!thumb) return undefined;
    return `/api/projects/${project.id}/media/thumbs/${encodeURIComponent(thumb)}`;
  }, [project.id, sortedClips]);

  const chapterMarkers = useMemo(() => {
    const voMap = project.flowPackage?.voiceoverMap || [];
    const shotStartSec = new Map<string, number>();
    const shotCueLabel = new Map<string, string>();
    let acc = 0;
    for (const item of voMap) {
      if (!shotStartSec.has(item.shotId)) {
        shotStartSec.set(item.shotId, acc);
        if (item.voiceoverCue && item.voiceoverCue.length <= 42) {
          shotCueLabel.set(item.shotId, item.voiceoverCue);
        }
      }
      acc += item.approxDurationSec || 0;
    }
    const labels: Record<string, string> = {
      GFD_SHOT_01: 'Scene 1 · Delhi 1948',
      GFD_SHOT_05: "Scene 2 · Gandhi's Life",
      GFD_SHOT_07: 'Scene 3 · Partition 1947',
      GFD_SHOT_10: 'Scene 4 · The Final Walk',
      GFD_SHOT_12: 'Scene 5 · The Encounter',
      GFD_SHOT_14: 'Scene 6 · Aftermath',
      GFD_SHOT_15: 'Scene 7 · Final Tribute',
      GANDHI_EP01_SHOT_001: 'Porbandar Intro',
      GANDHI_EP01_SHOT_004: '1869 Birth & Family',
      GANDHI_EP01_SHOT_008: 'School Test',
      GANDHI_EP01_SHOT_016: '1883 Marriage',
      GANDHI_EP01_SHOT_019: '1885 Father Loss',
      GANDHI_EP01_SHOT_026: '1888 Bombay Voyage',
    };
    return sortedClips
      .filter((c) => Boolean(c.thumbnailFile))
      .map((clip, idx) => {
        const key = clip.assignedShotId || '';
        const startSec = shotStartSec.get(key) ?? idx * 20;
        return {
          key: clip.id,
          label: labels[key] || shotCueLabel.get(key) || clip.assignedShotId || `Chapter ${idx + 1}`,
          startSec,
          thumbUrl: `/api/projects/${project.id}/media/thumbs/${encodeURIComponent(clip.thumbnailFile!)}`,
        };
      });
  }, [project.flowPackage?.voiceoverMap, project.id, sortedClips]);

  const handleSeekChapter = (sec: number) => {
    const el = videoRef.current;
    if (!el) return;
    try {
      el.currentTime = Math.max(0, sec);
      void el.play().catch(() => {});
    } catch {
      // ignore if metadata not yet loaded
    }
  };

  // Revoke generated blob URLs on unmount
  useEffect(() => {
    return () => {
      for (const u of Object.values(blobUrlsRef.current)) {
        URL.revokeObjectURL(u);
      }
      blobUrlsRef.current = {};
    };
  }, []);

  // Load real exports list from server
  useEffect(() => {
    let cancelled = false;
    async function loadExports() {
      setLoadingExports(true);
      try {
        const res = await fetch(`/api/projects/${project.id}/exports`, { credentials: 'same-origin' });
        if (!res.ok) return;
        const data = (await res.json()) as { exports: ExportFileItem[] };
        if (cancelled) return;
        setExportsList(data.exports);
        if (data.exports.length > 0) {
          setSelectedFilename((prev) => {
            if (prev && data.exports.some((e) => e.filename === prev)) return prev;
            const fast = data.exports.find((e) => e.isWebFast);
            return fast ? fast.filename : data.exports[0].filename;
          });
        }
      } catch {
        // leave empty, fall back to activeJob.outputFile
      } finally {
        if (!cancelled) setLoadingExports(false);
      }
    }
    void loadExports();
    return () => {
      cancelled = true;
    };
  }, [project.id, project.lastExport?.outputFile, renderJob?.status]);

  // Fallback synthetic list from lastExport if /exports hasn't returned anything yet
  const effectiveExports: ExportFileItem[] = useMemo(() => {
    if (exportsList.length > 0) return exportsList;
    if (activeJob?.status === 'completed' && activeJob.outputFile && activeJob.verifiedMetadata) {
      const m = activeJob.verifiedMetadata;
      return [
        {
          filename: activeJob.outputFile,
          label: m.height === 720 ? '720p Fast Preview' : `${m.height}p Full HD Master`,
          sizeBytes: m.sizeBytes,
          updatedAt: activeJob.completedAt || activeJob.startedAt,
          durationSec: m.durationSec,
          width: m.width,
          height: m.height,
          fps: m.fps,
          videoCodec: m.videoCodec,
          audioCodec: m.audioCodec,
          isWebFast: m.height === 720,
          isFullMaster: m.height >= 1080,
        },
      ];
    }
    return [];
  }, [exportsList, activeJob]);

  const primaryExports = useMemo(() => {
    const masters = effectiveExports.filter((e) => e.isWebFast || e.isFullMaster);
    return masters.length > 0 ? masters : effectiveExports.slice(0, 2);
  }, [effectiveExports]);

  const secondaryExports = useMemo(() => {
    const primarySet = new Set(primaryExports.map((p) => p.filename));
    return effectiveExports.filter((e) => !primarySet.has(e.filename));
  }, [effectiveExports, primaryExports]);

  const webFastItem = effectiveExports.find((e) => e.isWebFast) || null;
  const fullMasterItem = effectiveExports.find((e) => e.isFullMaster) || null;

  const selectedExport = useMemo(() => {
    if (selectedFilename) {
      const match = effectiveExports.find((e) => e.filename === selectedFilename);
      if (match) return match;
    }
    return webFastItem || fullMasterItem || effectiveExports[0] || null;
  }, [effectiveExports, fullMasterItem, selectedFilename, webFastItem]);

  useEffect(() => {
    setVideoError(null);
  }, [selectedExport?.filename]);

  const activeVideoSrc = useMemo(() => {
    if (!selectedExport) return null;
    if (blobVideoUrls[selectedExport.filename]) return blobVideoUrls[selectedExport.filename];
    return `/api/projects/${project.id}/exports/${encodeURIComponent(selectedExport.filename)}`;
  }, [blobVideoUrls, project.id, selectedExport]);

  const handleLoadVideoAsBlob = async (item: ExportFileItem) => {
    setLoadingVideoFile(item.filename);
    setLoadVideoPct(0);
    setVideoError(null);
    const url = `/api/projects/${project.id}/exports/${encodeURIComponent(item.filename)}`;
    try {
      const blob = await fetchChunksToBlob(url, item.sizeBytes, setLoadVideoPct);
      const blobUrl = URL.createObjectURL(blob);
      if (blobUrlsRef.current[item.filename]) {
        URL.revokeObjectURL(blobUrlsRef.current[item.filename]);
      }
      blobUrlsRef.current[item.filename] = blobUrl;
      setBlobVideoUrls((prev) => ({ ...prev, [item.filename]: blobUrl }));
      setSelectedFilename(item.filename);
    } catch (err) {
      setVideoError(err instanceof Error ? err.message : 'Unable to load video chunks.');
    } finally {
      setLoadingVideoFile(null);
    }
  };

  const handleChunkedDownload = async (item: ExportFileItem) => {
    setDownloadingFile(item.filename);
    setDownloadPct(0);
    setDownloadError(null);
    const url = `/api/projects/${project.id}/exports/${encodeURIComponent(item.filename)}?download=1`;
    try {
      let blob: Blob;
      if (blobUrlsRef.current[item.filename]) {
        // Reuse already-loaded blob immediately
        const a = document.createElement('a');
        a.href = blobUrlsRef.current[item.filename];
        a.download = item.filename;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => a.remove(), 1200);
        setDownloadPct(100);
        return;
      }

      blob = await fetchChunksToBlob(url, item.sizeBytes, setDownloadPct);
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = item.filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      setTimeout(() => {
        link.remove();
        URL.revokeObjectURL(blobUrl);
      }, 2500);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Download failed. Click "Load Video Here" and then use ⋮ → Download.');
    } finally {
      setDownloadingFile(null);
    }
  };

  const handleCopyDownloadUrl = async (outputFile: string) => {
    const fullUrl = `${window.location.origin}/api/projects/${project.id}/exports/${encodeURIComponent(outputFile)}?download=1`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      setCopiedUrl(false);
    }
  };

  const copyYouTubePackage = async () => {
    if (!yt) return;
    const text = `Titles:\n${yt.titleOptions.map((t) => `- ${t}`).join('\n')}\n\nDescription:\n${yt.description}\n\nTags:\n${yt.tags.join(', ')}\n\nThumbnail Concept:\n${yt.thumbnailConcept}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedYt(true);
      setTimeout(() => setCopiedYt(false), 1800);
    } catch {
      setCopiedYt(false);
    }
  };

  const hasReadyExports = effectiveExports.length > 0;

  if (project.clips.length === 0 && !hasReadyExports && !loadingExports) {
    return (
      <div className="rounded-lg border border-white/[0.08] bg-[#15171B] p-10 text-center space-y-4">
        <p className="font-mono text-xs text-[#C89B54]">Stage 07 · Edit &amp; Export</p>
        <h2 className="font-display text-2xl text-[#F2EFE9]">No Video Clips to Assemble</h2>
        <p className="mx-auto max-w-md text-sm text-[#9A9891]">
          Upload your generated Google Flow clips in Stage 06 before sequencing, grading, and exporting the final 16:9 MP4.
        </p>
        <button
          type="button"
          onClick={() => onGoToStage(6)}
          className="rounded-md bg-[#C89B54] px-5 py-2.5 text-sm font-semibold text-[#0E0F12] hover:bg-[#D5AD6C]"
        >
          Go to Footage Audit
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 border-b border-white/[0.08] pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="font-mono text-xs text-[#C89B54] tabular-nums">
            Stage 07 · Final Video &amp; Export · {includedClips.length} clips · Source runtime {formatTimecode(totalEstSec)}
          </p>
          <h1 className="balance-headline mt-1.5 font-display text-3xl font-normal text-[#F2EFE9] md:text-4xl">
            Watch &amp; Download Final 16:9 MP4
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#9A9891]">
            Play the rendered episode directly below or download via chunked transfer for reliable saves on both 720p and 1080p MP4 masters.
          </p>
        </div>
        <button
          type="button"
          disabled={isRendering || includedClips.length === 0}
          onClick={onStartExport}
          className="inline-flex items-center gap-2 rounded-md border border-[#C89B54]/50 px-4 py-2 text-xs font-semibold text-[#C89B54] hover:bg-[#C89B54]/10 disabled:opacity-45 whitespace-nowrap shrink-0"
        >
          {isRendering ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Rendering MP4...
            </>
          ) : (
            'Re-Export from Clips'
          )}
        </button>
      </div>

      {/* Render progress bar when actively rendering */}
      {isRendering && activeJob && (
        <section className="rounded-lg border border-white/[0.08] bg-[#15171B] p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Loader2 className="h-4 w-4 animate-spin text-[#C89B54]" />
            <span className="text-[#F2EFE9]">{activeJob.progressLabel}</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#0E0F12]">
            <div
              className="h-full bg-[#C89B54] transition-all duration-300"
              style={{ width: `${Math.max(4, activeJob.progressPercent)}%` }}
            />
          </div>
        </section>
      )}

      {/* Prominent Final Video Player */}
      {selectedExport && activeVideoSrc && (
        <section className="rounded-lg border border-white/[0.1] bg-[#15171B] p-6 space-y-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#F2EFE9]">
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>{selectedExport.label}</span>
                {blobVideoUrls[selectedExport.filename] && (
                  <span className="font-mono text-[11px] font-normal text-emerald-400">Loaded in memory</span>
                )}
              </div>
              <p className="font-mono text-xs text-[#9A9891] tabular-nums">
                {formatTimecode(selectedExport.durationSec)} · {selectedExport.width}×{selectedExport.height} · {selectedExport.fps} fps · {selectedExport.videoCodec.toUpperCase()}/{selectedExport.audioCodec.toUpperCase()} · {formatBytes(selectedExport.sizeBytes)}
              </p>
            </div>

            {primaryExports.length > 1 && (
              <div className="inline-flex rounded-md border border-white/[0.1] bg-[#0E0F12] p-1 shrink-0">
                {primaryExports.map((item) => {
                  const active = selectedExport.filename === item.filename;
                  return (
                    <button
                      key={item.filename}
                      type="button"
                      onClick={() => setSelectedFilename(item.filename)}
                      className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                        active
                          ? 'bg-[#C89B54] text-[#0E0F12] font-semibold'
                          : 'text-[#C5C2BA] hover:text-[#F2EFE9]'
                      }`}
                    >
                      {item.label} ({formatBytes(item.sizeBytes)})
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 16:9 Cinema Video Frame */}
          <div className="relative aspect-video w-full overflow-hidden rounded-md border border-white/[0.08] bg-black">
            <video
              ref={videoRef}
              key={`${selectedExport.filename}:${Boolean(blobVideoUrls[selectedExport.filename])}`}
              controls
              playsInline
              preload="metadata"
              poster={posterUrl}
              src={activeVideoSrc}
              onCanPlay={() => setVideoError(null)}
              onError={() => {
                if (!blobVideoUrls[selectedExport.filename]) {
                  if (!autoBlobAttemptedRef.current.has(selectedExport.filename) && loadingVideoFile === null) {
                    autoBlobAttemptedRef.current.add(selectedExport.filename);
                    void handleLoadVideoAsBlob(selectedExport);
                  } else {
                    setVideoError('Direct video stream was interrupted in the preview window. Click "Load Video Here" below to play it cleanly.');
                  }
                } else {
                  setVideoError('This browser could not decode the video stream. Try downloading the MP4 file directly.');
                }
              }}
              className="h-full w-full object-contain bg-black"
            />
          </div>

          {/* Load-as-blob progress or error */}
          {loadingVideoFile === selectedExport.filename && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-[#C5C2BA] tabular-nums">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#C89B54]" />
                  Loading video in 4 MB chunks...
                </span>
                <span className="font-mono">{loadVideoPct}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0E0F12]">
                <div
                  className="h-full bg-[#C89B54] transition-all duration-150"
                  style={{ width: `${Math.max(4, loadVideoPct)}%` }}
                />
              </div>
            </div>
          )}

          {videoError && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{videoError}</span>
              </div>
              <button
                type="button"
                disabled={loadingVideoFile !== null}
                onClick={() => handleLoadVideoAsBlob(selectedExport)}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#C89B54] px-3 py-1.5 text-xs font-semibold text-[#0E0F12] hover:bg-[#D5AD6C] whitespace-nowrap shrink-0"
              >
                <Play className="h-3.5 w-3.5" />
                Load Video Here
              </button>
            </div>
          )}

          {/* Action Bar: Download 720p, Download 1080p, Load Video Here, Copy Link */}
          <div className="flex flex-wrap items-center gap-2.5">
            {webFastItem && (
              <button
                type="button"
                disabled={downloadingFile !== null}
                onClick={() => handleChunkedDownload(webFastItem)}
                className="inline-flex items-center gap-2 rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-[#0E0F12] hover:bg-emerald-400 disabled:opacity-60 whitespace-nowrap shrink-0 tabular-nums"
              >
                {downloadingFile === webFastItem.filename ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Saving 720p ({downloadPct}%)
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    Download 720p MP4 ({formatBytes(webFastItem.sizeBytes)})
                  </>
                )}
              </button>
            )}

            {fullMasterItem && (
              <button
                type="button"
                disabled={downloadingFile !== null}
                onClick={() => handleChunkedDownload(fullMasterItem)}
                className="inline-flex items-center gap-2 rounded-md bg-[#C89B54] px-4 py-2 text-xs font-semibold text-[#0E0F12] hover:bg-[#D5AD6C] disabled:opacity-60 whitespace-nowrap shrink-0 tabular-nums"
              >
                {downloadingFile === fullMasterItem.filename ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Saving 1080p ({downloadPct}%)
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    Download 1080p MP4 ({formatBytes(fullMasterItem.sizeBytes)})
                  </>
                )}
              </button>
            )}

            {!webFastItem && !fullMasterItem && (
              <button
                type="button"
                disabled={downloadingFile !== null}
                onClick={() => handleChunkedDownload(selectedExport)}
                className="inline-flex items-center gap-2 rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-[#0E0F12] hover:bg-emerald-400 disabled:opacity-60 whitespace-nowrap shrink-0 tabular-nums"
              >
                {downloadingFile === selectedExport.filename ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Saving ({downloadPct}%)
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    Download MP4 ({formatBytes(selectedExport.sizeBytes)})
                  </>
                )}
              </button>
            )}

            {!blobVideoUrls[selectedExport.filename] && (
              <button
                type="button"
                disabled={loadingVideoFile !== null}
                onClick={() => handleLoadVideoAsBlob(selectedExport)}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.14] px-3 py-2 text-xs font-medium text-[#F2EFE9] hover:bg-white/[0.06] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingVideoFile === selectedExport.filename ? 'animate-spin' : ''}`} />
                Load Video Here
              </button>
            )}

            <button
              type="button"
              onClick={() => handleCopyDownloadUrl(selectedExport.filename)}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.14] px-3 py-2 text-xs font-medium text-[#F2EFE9] hover:bg-white/[0.06] whitespace-nowrap shrink-0"
            >
              {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedUrl ? 'Link Copied' : 'Copy Link'}
            </button>
          </div>

          {downloadingFile && (
            <div className="space-y-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0E0F12]">
                <div
                  className="h-full bg-emerald-400 transition-all duration-150"
                  style={{ width: `${Math.max(4, downloadPct)}%` }}
                />
              </div>
              <p className="text-[11px] text-[#9A9891] tabular-nums">
                Downloading {downloadingFile} in 4 MB chunks ({downloadPct}%). This bypasses preview size limits so the full file saves cleanly.
              </p>
            </div>
          )}

          {downloadError && (
            <p className="text-xs text-red-400">{downloadError}</p>
          )}

          <p className="text-[11px] text-[#9A9891]">
            Player not playing? Click <span className="font-semibold text-[#F2EFE9]">Load Video Here</span> above to buffer the full video into the player, or use the <span className="font-semibold text-[#F2EFE9]">⋮ menu → Download</span> inside the player.
          </p>

          {/* Chapter Visual Jump Strip (for full documentary masters) */}
          {selectedExport.durationSec >= 90 && chapterMarkers.length > 0 && (
            <div className="space-y-2.5 border-t border-white/[0.06] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-[#C5C2BA]">Jump to Chapter</p>
                {project.id === 'ep_gandhi_final_day' && (
                  <a
                    href="/api/projects/ep_gandhi_final_day/exports/EP01_GANDHI_FINAL_DAY_CAPTIONS.srt?download=1"
                    download="EP01_GANDHI_FINAL_DAY_CAPTIONS.srt"
                    className="text-[11px] font-medium text-[#C89B54] hover:underline"
                  >
                    Download Captions (.srt)
                  </a>
                )}
              </div>
              <div className={`grid grid-cols-2 gap-2.5 sm:grid-cols-4 ${chapterMarkers.length >= 7 ? 'lg:grid-cols-7' : 'lg:grid-cols-6'}`}>
                {chapterMarkers.map((ch) => (
                  <button
                    key={ch.key}
                    type="button"
                    onClick={() => handleSeekChapter(ch.startSec)}
                    className="group overflow-hidden rounded border border-white/[0.08] bg-[#0E0F12] text-left transition-colors hover:border-[#C89B54]/60"
                  >
                    <div className="aspect-video w-full overflow-hidden bg-black">
                      <img
                        src={ch.thumbUrl}
                        alt={ch.label}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    </div>
                    <div className="px-2 py-1.5">
                      <p className="font-mono text-[10px] text-[#C89B54] tabular-nums">{formatTimecode(ch.startSec)}</p>
                      <p className="truncate text-[11px] text-[#F2EFE9]">{ch.label}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Secondary / Older Exports */}
          {secondaryExports.length > 0 && (
            <div className="border-t border-white/[0.06] pt-3">
              <button
                type="button"
                onClick={() => setShowOtherExports((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs text-[#9A9891] hover:text-[#F2EFE9]"
              >
                {showOtherExports ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                Other saved exports ({secondaryExports.length})
              </button>
              {showOtherExports && (
                <div className="mt-3 divide-y divide-white/[0.06] rounded-md border border-white/[0.08] bg-[#0E0F12]">
                  {secondaryExports.map((item) => (
                    <div key={item.filename} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[#C5C2BA]">{item.filename}</p>
                        <p className="font-mono text-[11px] text-[#7B7A74] tabular-nums">
                          {formatTimecode(item.durationSec)} · {item.width}×{item.height} · {formatBytes(item.sizeBytes)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setSelectedFilename(item.filename)}
                          className="rounded border border-white/[0.12] px-2.5 py-1 text-[11px] text-[#F2EFE9] hover:bg-white/[0.06]"
                        >
                          Preview
                        </button>
                        <button
                          type="button"
                          disabled={downloadingFile !== null}
                          onClick={() => handleChunkedDownload(item)}
                          className="rounded border border-white/[0.12] px-2.5 py-1 text-[11px] text-[#C89B54] hover:bg-white/[0.06] disabled:opacity-50"
                        >
                          Download
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Main Layout: Sequence List + Finishing Sidebar */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
        {/* Sequence Timeline Table */}
        <div className="space-y-4 lg:col-span-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="font-display text-xl text-[#F2EFE9]">Sequence Order &amp; Trim</h2>
              <p className="mt-0.5 text-xs text-[#7B7A74]">
                Re-exporting from these {includedClips.length} chapter clips builds a shorter highlight cut; the full documentary master stays above.
              </p>
            </div>
            <span className="font-mono text-xs text-[#9A9891] tabular-nums">
              {project.voiceover ? `Voiceover: ${formatTimecode(project.voiceover.durationSec)}` : 'No voiceover attached'}
            </span>
          </div>

          <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#15171B]">
            {sortedClips.map((clip, idx) => (
              <div
                key={clip.id}
                className={`flex flex-col gap-4 p-4 sm:flex-row sm:items-center ${!clip.includeInEdit ? 'opacity-50' : ''}`}
              >
                <div className="flex items-center gap-3 shrink-0">
                  <div className="flex flex-col gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onReorderClip(clip.id, 'up')}
                      aria-label="Move shot earlier"
                      className="rounded p-1 text-[#9A9891] hover:bg-white/[0.08] hover:text-[#F2EFE9] disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === sortedClips.length - 1}
                      onClick={() => onReorderClip(clip.id, 'down')}
                      aria-label="Move shot later"
                      className="rounded p-1 text-[#9A9891] hover:bg-white/[0.08] hover:text-[#F2EFE9] disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="aspect-video w-24 overflow-hidden rounded bg-[#0E0F12] shrink-0">
                    {clip.thumbnailFile ? (
                      <img
                        src={`/api/projects/${project.id}/media/thumbs/${clip.thumbnailFile}`}
                        alt={clip.originalName}
                        className="h-full w-full object-cover"
                      />
                    ) : null}
                  </div>
                </div>

                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="font-mono text-xs text-[#C89B54] tabular-nums">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="truncate text-sm font-medium text-[#F2EFE9]">
                      {clip.assignedShotId || clip.originalName}
                    </span>
                    <span className="font-mono text-[11px] text-[#9A9891] tabular-nums">
                      ({clip.durationSec.toFixed(1)}s raw)
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <label className="inline-flex items-center gap-1.5 text-[#C5C2BA]">
                      In
                      <input
                        type="number"
                        step={0.1}
                        min={0}
                        max={Math.max(0, clip.durationSec - 0.1)}
                        value={clip.trimInSec}
                        onChange={(e) => onUpdateClip(clip.id, { trimInSec: Math.max(0, Number(e.target.value) || 0) })}
                        className="w-16 rounded border border-white/[0.12] bg-[#0E0F12] px-2 py-1 font-mono text-xs text-[#F2EFE9] tabular-nums"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[#C5C2BA]">
                      Out
                      <input
                        type="number"
                        step={0.1}
                        min={0.1}
                        max={clip.durationSec}
                        value={clip.trimOutSec}
                        onChange={(e) => onUpdateClip(clip.id, { trimOutSec: Math.min(clip.durationSec, Number(e.target.value) || clip.durationSec) })}
                        className="w-16 rounded border border-white/[0.12] bg-[#0E0F12] px-2 py-1 font-mono text-xs text-[#F2EFE9] tabular-nums"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[#C5C2BA]">
                      <input
                        type="checkbox"
                        checked={clip.includeInEdit}
                        onChange={(e) => onUpdateClip(clip.id, { includeInEdit: e.target.checked })}
                        className="accent-[#C89B54]"
                      />
                      Include
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[#C5C2BA]">
                      <input
                        type="checkbox"
                        checked={clip.muteClipAudio}
                        onChange={(e) => onUpdateClip(clip.id, { muteClipAudio: e.target.checked })}
                        className="accent-[#C89B54]"
                      />
                      Mute clip audio
                    </label>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Finishing & Mix Settings */}
        <div className="space-y-6 lg:col-span-4">
          <section className="rounded-lg border border-white/[0.08] bg-[#15171B] p-5 space-y-5">
            <h2 className="text-sm font-semibold text-[#F2EFE9]">Export &amp; Finishing</h2>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1.5">
                <span className="text-xs text-[#9A9891]">Resolution (16:9)</span>
                <select
                  value={settings.resolution}
                  onChange={(e) => onUpdateExportSettings({ resolution: e.target.value as '1920x1080' | '1280x720' })}
                  className="w-full rounded-md border border-white/[0.1] bg-[#0E0F12] px-2.5 py-2 font-mono text-xs text-[#F2EFE9]"
                >
                  <option value="1920x1080">1920×1080 HD</option>
                  <option value="1280x720">1280×720 Preview</option>
                </select>
              </label>
              <label className="space-y-1.5">
                <span className="text-xs text-[#9A9891]">Frame Rate</span>
                <select
                  value={settings.fps}
                  onChange={(e) => onUpdateExportSettings({ fps: Number(e.target.value) as 24 | 25 | 30 })}
                  className="w-full rounded-md border border-white/[0.1] bg-[#0E0F12] px-2.5 py-2 font-mono text-xs text-[#F2EFE9]"
                >
                  <option value={24}>24 fps (Cinema)</option>
                  <option value={25}>25 fps</option>
                  <option value={30}>30 fps</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs text-[#9A9891]">Colour Grade</span>
              <select
                value={settings.grade}
                onChange={(e) => onUpdateExportSettings({ grade: e.target.value as ColorGradePreset })}
                className="w-full rounded-md border border-white/[0.1] bg-[#0E0F12] px-2.5 py-2 text-xs text-[#F2EFE9]"
              >
                {GRADE_OPTIONS.map((g) => (
                  <option key={g.value} value={g.value}>{g.label}</option>
                ))}
              </select>
              <span className="block text-[11px] text-[#7B7A74]">
                {GRADE_OPTIONS.find((g) => g.value === settings.grade)?.desc}
              </span>
            </label>

            <div className="space-y-2.5 border-t border-white/[0.06] pt-4 text-xs text-[#C5C2BA]">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={settings.includeTitleCard}
                  onChange={(e) => onUpdateExportSettings({ includeTitleCard: e.target.checked })}
                  className="accent-[#C89B54]"
                />
                Include opening serif title card ({settings.titleCardDurationSec}s)
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={settings.fadeFromBlack}
                  onChange={(e) => onUpdateExportSettings({ fadeFromBlack: e.target.checked })}
                  className="accent-[#C89B54]"
                />
                Fade in from black
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={settings.fadeToBlack}
                  onChange={(e) => onUpdateExportSettings({ fadeToBlack: e.target.checked })}
                  className="accent-[#C89B54]"
                />
                Fade out to black
              </label>
            </div>
          </section>

          <section className="rounded-lg border border-white/[0.08] bg-[#15171B] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[#F2EFE9]">Audio Mix Levels</h2>

            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-[#9A9891]">Voiceover Gain</span>
                <span className="font-mono text-[#F2EFE9] tabular-nums">{settings.voiceoverGainDb > 0 ? `+${settings.voiceoverGainDb}` : settings.voiceoverGainDb} dB</span>
              </div>
              <input
                type="range"
                min={-12}
                max={8}
                step={1}
                value={settings.voiceoverGainDb}
                onChange={(e) => onUpdateExportSettings({ voiceoverGainDb: Number(e.target.value) })}
                className="w-full accent-[#C89B54]"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-[#9A9891]">Music / Ambience Gain</span>
                <span className="font-mono text-[#F2EFE9] tabular-nums">{settings.musicGainDb} dB</span>
              </div>
              <input
                type="range"
                min={-30}
                max={0}
                step={1}
                value={settings.musicGainDb}
                onChange={(e) => onUpdateExportSettings({ musicGainDb: Number(e.target.value) })}
                className="w-full accent-[#C89B54]"
              />
            </label>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[#9A9891]">Music Fade In (s)</span>
                <input
                  type="number"
                  min={0}
                  max={6}
                  step={0.5}
                  value={settings.audioFadeInSec}
                  onChange={(e) => onUpdateExportSettings({ audioFadeInSec: Number(e.target.value) })}
                  className="w-full rounded-md border border-white/[0.1] bg-[#0E0F12] px-2.5 py-1.5 font-mono text-xs text-[#F2EFE9] tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#9A9891]">Music Fade Out (s)</span>
                <input
                  type="number"
                  min={0}
                  max={8}
                  step={0.5}
                  value={settings.audioFadeOutSec}
                  onChange={(e) => onUpdateExportSettings({ audioFadeOutSec: Number(e.target.value) })}
                  className="w-full rounded-md border border-white/[0.1] bg-[#0E0F12] px-2.5 py-1.5 font-mono text-xs text-[#F2EFE9] tabular-nums"
                />
              </label>
            </div>
          </section>

          {yt && (
            <section className="rounded-lg border border-white/[0.08] bg-[#15171B] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#F2EFE9]">YouTube Packaging</h2>
                <button
                  type="button"
                  onClick={copyYouTubePackage}
                  className="inline-flex items-center gap-1 text-xs text-[#C89B54] hover:underline"
                >
                  {copiedYt ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedYt ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="text-xs font-medium text-[#C5C2BA]">{yt.titleOptions[0]}</p>
              <p className="text-[11px] leading-relaxed text-[#9A9891]">{yt.thumbnailConcept}</p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
