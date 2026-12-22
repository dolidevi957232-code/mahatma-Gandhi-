import React, { useRef, useState } from 'react';
import { Upload, Trash2, CheckCircle2, AlertTriangle, Loader2, ArrowRight, Film, Play, X } from 'lucide-react';
import type { EpisodeProject, QcStatus, UploadedClip } from '../types';
import { formatBytes, formatTimecode } from '../lib/exportPackage';

interface FootageAuditStageProps {
  project: EpisodeProject;
  onUploadClips: (files: File[]) => Promise<void>;
  onUpdateClip: (clipId: string, patch: Partial<UploadedClip>) => void;
  onDeleteClip: (clipId: string) => Promise<void>;
  onSaveProject: () => Promise<void>;
  onGoToStage: (stage: number) => void;
}

const QC_OPTIONS: Array<{ value: QcStatus; label: string; colorClass: string }> = [
  { value: 'unreviewed', label: 'Unreviewed', colorClass: 'text-[#9A9891]' },
  { value: 'approved', label: 'Approved', colorClass: 'text-emerald-400' },
  { value: 'needs_trim', label: 'Needs Trim', colorClass: 'text-amber-400' },
  { value: 'needs_replacement', label: 'Needs Replacement', colorClass: 'text-red-400' },
];

const ISSUE_PRESETS = [
  '',
  'Face drift',
  'Costume drift',
  'Modern artifact / signage',
  'Unwanted text / watermark',
  'Malformed hands / face',
  'Flicker / visual glitch',
  'Wrong aspect ratio',
  'Action mismatch',
];

export const FootageAuditStage: React.FC<FootageAuditStageProps> = ({
  project,
  onUploadClips,
  onUpdateClip,
  onDeleteClip,
  onSaveProject,
  onGoToStage,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [previewClip, setPreviewClip] = useState<UploadedClip | null>(null);

  const plannedShots = project.flowPackage?.shots || [];
  const matchedShotIds = new Set(project.clips.map((c) => c.assignedShotId).filter(Boolean));
  const missingShots = plannedShots.filter((s) => !matchedShotIds.has(s.shotId));

  const approvedCount = project.clips.filter((c) => c.qcStatus === 'approved').length;
  const trimCount = project.clips.filter((c) => c.qcStatus === 'needs_trim').length;
  const replaceCount = project.clips.filter((c) => c.qcStatus === 'needs_replacement').length;

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    try {
      await onUploadClips(Array.from(fileList));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 border-b border-white/[0.08] pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="font-mono text-xs text-[#C89B54]">Stage 06 · Footage Intake &amp; Audit</p>
          <h1 className="balance-headline mt-1.5 font-display text-3xl font-normal text-[#F2EFE9] md:text-4xl">
            Inspect Generated Flow Clips
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#9A9891]">
            Upload clips generated in Google Flow. Each file is probed via ffprobe for exact duration, resolution, aspect ratio, frame rate, and codecs, with keyframe thumbnails extracted via FFmpeg.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onSaveProject()}
            className="rounded-md border border-white/[0.12] px-4 py-2.5 text-sm font-medium text-[#F2EFE9] hover:bg-white/[0.05] whitespace-nowrap shrink-0"
          >
            Save QC Notes
          </button>
          <button
            type="button"
            disabled={project.clips.length === 0}
            onClick={() => onGoToStage(7)}
            className="inline-flex items-center gap-2 rounded-md bg-[#C89B54] px-5 py-2.5 text-sm font-semibold text-[#0E0F12] hover:bg-[#D5AD6C] disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            Edit &amp; Export MP4
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Coverage Report Row */}
      <div className="grid grid-cols-2 gap-6 border-b border-white/[0.08] pb-6 md:grid-cols-4">
        <div>
          <p className="text-xs text-[#9A9891]">Uploaded Clips</p>
          <p className="mt-1 font-mono text-2xl text-[#F2EFE9] tabular-nums">{project.clips.length}</p>
        </div>
        <div>
          <p className="text-xs text-[#9A9891]">Approved</p>
          <p className="mt-1 font-mono text-2xl text-emerald-400 tabular-nums">{approvedCount}</p>
        </div>
        <div>
          <p className="text-xs text-[#9A9891]">Needs Trim / Replace</p>
          <p className="mt-1 font-mono text-2xl text-amber-400 tabular-nums">{trimCount + replaceCount}</p>
        </div>
        <div>
          <p className="text-xs text-[#9A9891]">Missing Planned Shots</p>
          <p className="mt-1 font-mono text-2xl text-[#F2EFE9] tabular-nums">{plannedShots.length ? missingShots.length : '—'}</p>
        </div>
      </div>

      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          void handleFiles(e.dataTransfer.files);
        }}
        className={`rounded-lg border border-dashed p-8 text-center transition-colors ${
          dragOver ? 'border-[#C89B54] bg-[#C89B54]/5' : 'border-white/[0.18] bg-[#15171B]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".mp4,.mov,.webm,.mkv,.m4v,video/*"
          className="hidden"
          onChange={(e) => {
            const list = e.target.files;
            void handleFiles(list).then(() => {
              e.target.value = '';
            });
          }}
        />
        <div className="mx-auto flex max-w-md flex-col items-center gap-3">
          {uploading ? (
            <Loader2 className="h-7 w-7 animate-spin text-[#C89B54]" />
          ) : (
            <Upload className="h-7 w-7 text-[#C89B54]" />
          )}
          <div className="space-y-1">
            <p className="text-sm font-medium text-[#F2EFE9]">
              {uploading ? 'Probing clips and extracting thumbnails...' : 'Drop Google Flow video clips here'}
            </p>
            <p className="text-xs text-[#9A9891]">
              MP4, MOV, WebM, MKV supported (up to 250 MB per clip). Name clips like EP01_SHOT_001.mp4 for automatic matching.
            </p>
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="mt-1 rounded-md border border-white/[0.14] bg-[#1C1F24] px-4 py-2 text-xs font-medium text-[#F2EFE9] hover:bg-white/[0.08]"
          >
            Select Video Files
          </button>
        </div>
      </div>

      {/* Missing Shots Warning */}
      {plannedShots.length > 0 && missingShots.length > 0 && (
        <div className="rounded-lg border border-white/[0.08] bg-[#15171B] p-5 space-y-2">
          <p className="text-xs font-semibold text-amber-400">
            Missing coverage ({missingShots.length} of {plannedShots.length} planned shots not yet uploaded)
          </p>
          <p className="font-mono text-xs leading-relaxed text-[#9A9891]">
            {missingShots.map((s) => s.shotId).join(' · ')}
          </p>
        </div>
      )}

      {/* Uploaded Clip Cards */}
      {project.clips.length > 0 ? (
        <div className="space-y-4">
          {project.clips.map((clip) => {
            const not16by9 = clip.aspectRatio && clip.aspectRatio !== '16:9';
            const below1080 = clip.height && clip.height < 1080;
            const assignedShot = plannedShots.find((s) => s.shotId === clip.assignedShotId);
            const qcMeta = QC_OPTIONS.find((o) => o.value === clip.qcStatus) || QC_OPTIONS[0];

            return (
              <article
                key={clip.id}
                className="flex flex-col gap-5 rounded-lg border border-white/[0.08] bg-[#15171B] p-5 lg:flex-row lg:items-stretch"
              >
                {/* Real FFmpeg Thumbnail + Preview Trigger */}
                <button
                  type="button"
                  onClick={() => setPreviewClip(clip)}
                  className="group relative aspect-video w-full shrink-0 overflow-hidden rounded-md bg-[#0E0F12] lg:w-64"
                >
                  {clip.thumbnailFile ? (
                    <img
                      src={`/api/projects/${project.id}/media/thumbs/${clip.thumbnailFile}`}
                      alt={clip.originalName}
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[#595B63]">
                      <Film className="h-8 w-8" />
                    </div>
                  )}
                  <div className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition-opacity group-hover:opacity-100">
                    <span className="inline-flex items-center gap-1.5 rounded-md bg-black/75 px-3 py-1.5 text-xs font-medium text-[#F2EFE9]">
                      <Play className="h-3.5 w-3.5" />
                      Preview
                    </span>
                  </div>
                </button>

                {/* Metadata + QC Controls */}
                <div className="flex flex-1 flex-col justify-between gap-4 min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="truncate text-sm font-semibold text-[#F2EFE9]">{clip.originalName}</p>
                      <p className="font-mono text-xs text-[#9A9891] tabular-nums">
                        {formatTimecode(clip.durationSec)} · {clip.width}×{clip.height} ({clip.aspectRatio || '?'}) · {clip.fps || '?'} fps · {clip.videoCodec || '?'} · {formatBytes(clip.sizeBytes)}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs">
                        {not16by9 ? (
                          <span className="inline-flex items-center gap-1 text-amber-400">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            Not 16:9 — export will center-crop
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            16:9 aspect verified
                          </span>
                        )}
                        {below1080 && (
                          <span className="text-amber-400">Source below 1080p ({clip.height}p)</span>
                        )}
                        {assignedShot && (
                          <span className="text-[#9A9891] tabular-nums">
                            Planned: {assignedShot.expectedDurationSec}s
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteClip(clip.id)}
                      className="rounded p-1.5 text-[#9A9891] hover:bg-white/[0.06] hover:text-red-400 shrink-0"
                      aria-label={`Delete ${clip.originalName}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Shot Matching & QC Row */}
                  <div className="grid grid-cols-1 gap-3 border-t border-white/[0.06] pt-3 sm:grid-cols-3">
                    <label className="space-y-1">
                      <span className="text-[11px] text-[#9A9891]">Assigned Shot ID</span>
                      <select
                        value={clip.assignedShotId || ''}
                        onChange={(e) => onUpdateClip(clip.id, { assignedShotId: e.target.value || null })}
                        className="w-full rounded-md border border-white/[0.1] bg-[#0E0F12] px-2.5 py-1.5 font-mono text-xs text-[#F2EFE9]"
                      >
                        <option value="">Unassigned / B-roll</option>
                        {plannedShots.map((s) => (
                          <option key={s.shotId} value={s.shotId}>
                            {s.shotId} ({s.timeRange})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className={`text-[11px] ${qcMeta.colorClass}`}>QC Status</span>
                      <select
                        value={clip.qcStatus}
                        onChange={(e) => onUpdateClip(clip.id, { qcStatus: e.target.value as QcStatus })}
                        className="w-full rounded-md border border-white/[0.1] bg-[#0E0F12] px-2.5 py-1.5 text-xs text-[#F2EFE9]"
                      >
                        {QC_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] text-[#9A9891]">Flagged Issue (optional)</span>
                      <select
                        value={clip.qcIssue}
                        onChange={(e) => onUpdateClip(clip.id, { qcIssue: e.target.value })}
                        className="w-full rounded-md border border-white/[0.1] bg-[#0E0F12] px-2.5 py-1.5 text-xs text-[#F2EFE9]"
                      >
                        {ISSUE_PRESETS.map((issue) => (
                          <option key={issue || 'none'} value={issue}>{issue || 'No visual issue'}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="rounded-lg border border-white/[0.08] bg-[#15171B] p-8 text-center text-sm text-[#9A9891]">
          No footage clips uploaded yet. Once you generate scenes in Google Flow, upload them above for technical inspection and timeline assembly.
        </div>
      )}

      {/* Video Preview Modal */}
      {previewClip && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setPreviewClip(null)}
        >
          <div
            className="w-full max-w-4xl rounded-lg border border-white/[0.12] bg-[#15171B] p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[#F2EFE9]">{previewClip.originalName}</p>
                <p className="font-mono text-xs text-[#9A9891] tabular-nums">
                  {previewClip.width}×{previewClip.height} · {formatTimecode(previewClip.durationSec)} · {previewClip.fps || '?'} fps
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewClip(null)}
                className="rounded-md p-1.5 text-[#9A9891] hover:bg-white/[0.08] hover:text-[#F2EFE9]"
                aria-label="Close preview"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <video
              controls
              autoPlay
              src={`/api/projects/${project.id}/media/clips/${previewClip.storedName}`}
              className="aspect-video w-full rounded-md bg-black"
            />
          </div>
        </div>
      )}
    </div>
  );
};
