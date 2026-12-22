import React, { useRef, useState } from 'react';
import { Upload, Trash2, CheckCircle2, AlertTriangle, Loader2, ArrowRight } from 'lucide-react';
import type { EnvironmentAudit, EpisodeProject } from '../types';
import { countWords, estimateSpeakingSeconds, formatBytes, formatTimecode } from '../lib/exportPackage';

interface ScriptStageProps {
  project: EpisodeProject;
  envAudit: EnvironmentAudit | null;
  analyzing: boolean;
  onUpdateProject: (patch: Partial<EpisodeProject>) => void;
  onSaveProject: (patch?: Partial<EpisodeProject>) => Promise<void>;
  onUploadAudio: (slot: 'voiceover' | 'music', file: File) => Promise<void>;
  onDeleteAudio: (slot: 'voiceover' | 'music') => Promise<void>;
  onAnalyze: () => Promise<void>;
  onGoToStage: (stage: number) => void;
}

export const ScriptStage: React.FC<ScriptStageProps> = ({
  project,
  envAudit,
  analyzing,
  onUpdateProject,
  onSaveProject,
  onUploadAudio,
  onDeleteAudio,
  onAnalyze,
  onGoToStage,
}) => {
  const voInputRef = useRef<HTMLInputElement>(null);
  const musicInputRef = useRef<HTMLInputElement>(null);
  const [uploadingVo, setUploadingVo] = useState(false);
  const [uploadingMusic, setUploadingMusic] = useState(false);
  const [showFullAudit, setShowFullAudit] = useState(false);

  const words = countWords(project.scriptText);
  const estSpeakingSec = estimateSpeakingSeconds(project.scriptText);

  const handleFile = async (slot: 'voiceover' | 'music', file?: File) => {
    if (!file) return;
    if (slot === 'voiceover') setUploadingVo(true);
    else setUploadingMusic(true);
    try {
      await onUploadAudio(slot, file);
    } finally {
      if (slot === 'voiceover') setUploadingVo(false);
      else setUploadingMusic(false);
    }
  };

  return (
    <div className="space-y-10">
      {/* Page Header */}
      <div className="flex flex-col gap-3 border-b border-white/[0.08] pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="font-mono text-xs text-[#C89B54] tabular-nums">Stage 01 · Intake &amp; Audit</p>
          <h1 className="balance-headline mt-1.5 font-display text-3xl font-normal tracking-tight text-[#F2EFE9] md:text-4xl">
            Historical Script &amp; Voiceover
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#9A9891]">
            Supply the historical story and voiceover audio (or start with narration text alone). Every technical check below reflects live tools verified on this server.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onSaveProject()}
            className="rounded-md border border-white/[0.12] px-4 py-2.5 text-sm font-medium text-[#F2EFE9] transition-colors hover:bg-white/[0.05] whitespace-nowrap shrink-0"
          >
            Save Draft
          </button>
          <button
            type="button"
            disabled={analyzing || project.scriptText.trim().length < 30}
            onClick={onAnalyze}
            className="inline-flex items-center gap-2 rounded-md bg-[#C89B54] px-5 py-2.5 text-sm font-semibold text-[#0E0F12] transition-colors hover:bg-[#D5AD6C] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            {analyzing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Analyzing Script...
              </>
            ) : (
              <>
                Analyze Script &amp; Build Plan
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* Live Environment Audit Strip */}
      <section className="border border-white/[0.08] bg-[#15171B] rounded-lg p-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="font-semibold text-[#F2EFE9]">Environment Audit</span>
              <span className="text-[#595B63]" aria-hidden="true">·</span>
              {envAudit ? (
                <span className={envAudit.canEditAndExport ? 'inline-flex items-center gap-1.5 text-emerald-400' : 'inline-flex items-center gap-1.5 text-amber-400'}>
                  {envAudit.canEditAndExport ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                  {envAudit.canEditAndExport ? 'Editing & 16:9 MP4 export ready' : 'Limited editing environment'}
                </span>
              ) : (
                <span className="text-[#9A9891]">Checking server tools...</span>
              )}
              {envAudit && (
                <>
                  <span className="text-[#595B63]" aria-hidden="true">·</span>
                  <span className="font-mono text-xs text-[#9A9891] tabular-nums">
                    FFmpeg {envAudit.ffmpegAvailable ? 'available' : 'missing'} / ffprobe {envAudit.ffprobeAvailable ? 'available' : 'missing'}
                  </span>
                </>
              )}
            </div>
            {envAudit && (
              <p className="text-xs text-[#9A9891]">
                Google Flow is not directly linked — generate clips externally in Google Flow using Stage 04 prompts, then upload them in Stage 06 for inspection and MP4 assembly.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowFullAudit((prev) => !prev)}
            className="text-xs font-medium text-[#C89B54] hover:underline whitespace-nowrap shrink-0 self-start md:self-center"
          >
            {showFullAudit ? 'Hide Details' : 'View Full Audit'}
          </button>
        </div>

        {showFullAudit && envAudit && (
          <div className="mt-5 grid grid-cols-1 gap-4 border-t border-white/[0.08] pt-5 md:grid-cols-2">
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold text-[#F2EFE9]">Verified Capabilities</h3>
              <ul className="space-y-2">
                {envAudit.capabilities.map((cap) => (
                  <li key={cap.label} className="flex items-start gap-2.5 text-xs">
                    {cap.available ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    )}
                    <div>
                      <span className="text-[#F2EFE9]">{cap.label}</span>
                      <span className="block text-[#9A9891]">{cap.detail}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold text-[#F2EFE9]">Current Limitations</h3>
              <ul className="space-y-2 text-xs text-[#9A9891]">
                {envAudit.limitations.map((lim) => (
                  <li key={lim} className="leading-relaxed">
                    — {lim}
                  </li>
                ))}
              </ul>
              {envAudit.ffmpegVersion && (
                <p className="pt-2 font-mono text-[11px] text-[#7B7A74] break-all">
                  {envAudit.ffmpegVersion}
                </p>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Main Split: Episode Details + Script | Audio Uploads */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
        {/* Left: Episode Metadata & Script */}
        <div className="space-y-6 lg:col-span-8">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
            <label className="sm:col-span-3 space-y-1.5">
              <span className="text-xs font-medium text-[#C5C2BA]">Episode ID</span>
              <input
                type="text"
                value={project.episodeNumber}
                onChange={(e) => onUpdateProject({ episodeNumber: e.target.value })}
                placeholder="EP01"
                className="w-full rounded-md border border-white/[0.1] bg-[#15171B] px-3 py-2.5 font-mono text-sm text-[#F2EFE9] placeholder-[#6B6A64] focus:border-[#C89B54]"
              />
            </label>
            <label className="sm:col-span-6 space-y-1.5">
              <span className="text-xs font-medium text-[#C5C2BA]">Working Title</span>
              <input
                type="text"
                value={project.title}
                onChange={(e) => onUpdateProject({ title: e.target.value })}
                placeholder="e.g., The Night Before the Assembly Bombing"
                className="w-full rounded-md border border-white/[0.1] bg-[#15171B] px-3 py-2.5 text-sm text-[#F2EFE9] placeholder-[#6B6A64] focus:border-[#C89B54]"
              />
            </label>
            <label className="sm:col-span-3 space-y-1.5">
              <span className="text-xs font-medium text-[#C5C2BA]">Target Length</span>
              <select
                value={project.targetDurationMinutes}
                onChange={(e) => onUpdateProject({ targetDurationMinutes: Number(e.target.value) })}
                className="w-full rounded-md border border-white/[0.1] bg-[#15171B] px-3 py-2.5 font-mono text-sm text-[#F2EFE9] focus:border-[#C89B54]"
              >
                <option value={5}>5 min (default)</option>
                <option value={6}>6 min</option>
                <option value={7}>7 min</option>
                <option value={8}>8 min</option>
                <option value={9}>9 min</option>
                <option value={10}>10 min</option>
              </select>
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <label htmlFor="script-textarea" className="text-xs font-medium text-[#C5C2BA]">
                Historical Script / Narration Text
              </label>
              <span className="font-mono text-xs text-[#9A9891] tabular-nums">
                {words} words · ~{formatTimecode(estSpeakingSec)} est. read at 140 wpm
              </span>
            </div>
            <textarea
              id="script-textarea"
              rows={15}
              value={project.scriptText}
              onChange={(e) => onUpdateProject({ scriptText: e.target.value })}
              placeholder="Paste the complete historical script or narration here. Include dates, names, and locations as you intend to narrate them. Any factual errors or disputed claims will be flagged before prompts are built."
              className="w-full resize-y rounded-lg border border-white/[0.1] bg-[#15171B] px-4 py-3.5 text-sm leading-relaxed text-[#F2EFE9] placeholder-[#6B6A64] focus:border-[#C89B54]"
            />
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#C5C2BA]">
              Previous Episode Continuity Notes (optional, for continuing series)
            </span>
            <textarea
              rows={3}
              value={project.seriesNotes}
              onChange={(e) => onUpdateProject({ seriesNotes: e.target.value })}
              placeholder="If this continues an earlier episode, summarize the previous ending, hook, and character looks to preserve continuity."
              className="w-full rounded-md border border-white/[0.1] bg-[#15171B] px-3.5 py-2.5 text-sm text-[#F2EFE9] placeholder-[#6B6A64] focus:border-[#C89B54]"
            />
          </label>
        </div>

        {/* Right: Real Audio Uploads */}
        <div className="space-y-6 lg:col-span-4">
          {/* Voiceover Slot */}
          <div className="rounded-lg border border-white/[0.08] bg-[#15171B] p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-[#F2EFE9]">Voiceover Track</h2>
              <p className="mt-1 text-xs leading-relaxed text-[#9A9891]">
                Upload MP3, WAV, M4A, AAC, or OGG. Duration is measured via ffprobe to anchor shot timing.
              </p>
            </div>

            <input
              ref={voInputRef}
              type="file"
              accept=".mp3,.wav,.m4a,.aac,.ogg,.flac,audio/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                void handleFile('voiceover', file);
              }}
            />

            {project.voiceover ? (
              <div className="space-y-3 border-t border-white/[0.08] pt-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[#F2EFE9]">{project.voiceover.originalName}</p>
                    <p className="mt-0.5 font-mono text-xs text-[#9A9891] tabular-nums">
                      {formatTimecode(project.voiceover.durationSec)} · {project.voiceover.audioCodec || 'audio'} · {formatBytes(project.voiceover.sizeBytes)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Remove voiceover"
                    onClick={() => onDeleteAudio('voiceover')}
                    className="rounded p-1.5 text-[#9A9891] hover:bg-white/[0.06] hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <audio
                  controls
                  src={`/api/projects/${project.id}/media/audio/${project.voiceover.storedName}`}
                  className="w-full h-9"
                />
                <button
                  type="button"
                  disabled={uploadingVo}
                  onClick={() => voInputRef.current?.click()}
                  className="w-full rounded-md border border-white/[0.12] px-3 py-2 text-xs font-medium text-[#F2EFE9] hover:bg-white/[0.05]"
                >
                  {uploadingVo ? 'Inspecting audio...' : 'Replace Voiceover'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={uploadingVo}
                onClick={() => voInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center gap-2 rounded-md border border-dashed border-white/[0.18] bg-[#0E0F12]/60 px-4 py-7 text-center transition-colors hover:border-[#C89B54]/60 hover:bg-white/[0.02]"
              >
                {uploadingVo ? (
                  <Loader2 className="h-5 w-5 animate-spin text-[#C89B54]" />
                ) : (
                  <Upload className="h-5 w-5 text-[#C89B54]" />
                )}
                <span className="text-xs font-medium text-[#F2EFE9]">
                  {uploadingVo ? 'Reading audio metadata...' : 'Upload voiceover audio'}
                </span>
                <span className="text-[11px] text-[#9A9891]">Optional until final timing</span>
              </button>
            )}
          </div>

          {/* Music / Ambience Bed Slot */}
          <div className="rounded-lg border border-white/[0.08] bg-[#15171B] p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-[#F2EFE9]">Music / Ambience Bed</h2>
              <p className="mt-1 text-xs leading-relaxed text-[#9A9891]">
                Optional licensed or royalty-free underscore track. Mixed softly under the voiceover during MP4 export.
              </p>
            </div>

            <input
              ref={musicInputRef}
              type="file"
              accept=".mp3,.wav,.m4a,.aac,.ogg,.flac,audio/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                void handleFile('music', file);
              }}
            />

            {project.musicTrack ? (
              <div className="space-y-3 border-t border-white/[0.08] pt-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[#F2EFE9]">{project.musicTrack.originalName}</p>
                    <p className="mt-0.5 font-mono text-xs text-[#9A9891] tabular-nums">
                      {formatTimecode(project.musicTrack.durationSec)} · {project.musicTrack.audioCodec || 'audio'} · {formatBytes(project.musicTrack.sizeBytes)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Remove music track"
                    onClick={() => onDeleteAudio('music')}
                    className="rounded p-1.5 text-[#9A9891] hover:bg-white/[0.06] hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <audio
                  controls
                  src={`/api/projects/${project.id}/media/audio/${project.musicTrack.storedName}`}
                  className="w-full h-9"
                />
                <button
                  type="button"
                  disabled={uploadingMusic}
                  onClick={() => musicInputRef.current?.click()}
                  className="w-full rounded-md border border-white/[0.12] px-3 py-2 text-xs font-medium text-[#F2EFE9] hover:bg-white/[0.05]"
                >
                  {uploadingMusic ? 'Inspecting audio...' : 'Replace Track'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={uploadingMusic}
                onClick={() => musicInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center gap-2 rounded-md border border-dashed border-white/[0.18] bg-[#0E0F12]/60 px-4 py-6 text-center transition-colors hover:border-[#C89B54]/60 hover:bg-white/[0.02]"
              >
                {uploadingMusic ? (
                  <Loader2 className="h-5 w-5 animate-spin text-[#C89B54]" />
                ) : (
                  <Upload className="h-5 w-5 text-[#9A9891]" />
                )}
                <span className="text-xs font-medium text-[#F2EFE9]">
                  {uploadingMusic ? 'Reading audio metadata...' : 'Upload optional music bed'}
                </span>
              </button>
            )}
          </div>

          {project.analysis && (
            <button
              type="button"
              onClick={() => onGoToStage(2)}
              className="flex w-full items-center justify-between rounded-md border border-white/[0.1] bg-[#1C1F24] px-4 py-3 text-left text-xs font-medium text-[#F2EFE9] hover:border-[#C89B54]/50"
            >
              <span>Review existing story analysis</span>
              <ArrowRight className="h-4 w-4 text-[#C89B54]" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
