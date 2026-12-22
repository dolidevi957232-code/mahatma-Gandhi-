import React, { useRef, useState } from 'react';
import { Upload, Trash2, ArrowRight, Loader2 } from 'lucide-react';
import type { EpisodeProject } from '../types';
import { formatBytes, formatTimecode } from '../lib/exportPackage';

interface SoundDesignStageProps {
  project: EpisodeProject;
  onUploadMusic: (file: File) => Promise<void>;
  onDeleteMusic: () => Promise<void>;
  onGoToStage: (stage: number) => void;
}

const layerLabel: Record<string, string> = {
  ambience: 'Ambience',
  sfx: 'Sound Effect',
  score: 'Score',
  silence: 'Silence Beat',
};

export const SoundDesignStage: React.FC<SoundDesignStageProps> = ({
  project,
  onUploadMusic,
  onDeleteMusic,
  onGoToStage,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const plan = project.flowPackage?.soundDesign;

  if (!plan) {
    return (
      <div className="rounded-lg border border-white/[0.08] bg-[#15171B] p-10 text-center space-y-4">
        <p className="font-mono text-xs text-[#C89B54]">Stage 05 · Sound Design</p>
        <h2 className="font-display text-2xl text-[#F2EFE9]">No Sound Plan Yet</h2>
        <p className="mx-auto max-w-md text-sm text-[#9A9891]">
          Generate the Google Flow package in Stage 04 to create a synchronized ambience, SFX, score, and silence plan.
        </p>
        <button
          type="button"
          onClick={() => onGoToStage(4)}
          className="rounded-md bg-[#C89B54] px-5 py-2.5 text-sm font-semibold text-[#0E0F12] hover:bg-[#D5AD6C]"
        >
          Go to Flow Package
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-10">
      <div className="flex flex-col gap-3 border-b border-white/[0.08] pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="font-mono text-xs text-[#C89B54]">Stage 05 · Sound Design Plan</p>
          <h1 className="balance-headline mt-1.5 font-display text-3xl font-normal text-[#F2EFE9] md:text-4xl">
            Score, Ambience &amp; Voiceover Balance
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#9A9891]">{plan.overview}</p>
        </div>
        <button
          type="button"
          onClick={() => onGoToStage(6)}
          className="inline-flex items-center gap-2 rounded-md bg-[#C89B54] px-5 py-2.5 text-sm font-semibold text-[#0E0F12] hover:bg-[#D5AD6C] whitespace-nowrap shrink-0"
        >
          Upload &amp; Audit Footage
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* Audio Treatment & Upload */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-3 rounded-lg border border-white/[0.08] bg-[#15171B] p-6 lg:col-span-7">
          <h2 className="text-sm font-semibold text-[#F2EFE9]">Voiceover &amp; Licensing Guidance</h2>
          <p className="text-sm leading-relaxed text-[#C5C2BA]">{plan.voiceoverTreatment}</p>
          <p className="border-t border-white/[0.06] pt-3 text-xs leading-relaxed text-[#9A9891]">
            Licensing: {plan.licensingNote}
          </p>
        </div>

        <div className="space-y-4 rounded-lg border border-white/[0.08] bg-[#15171B] p-6 lg:col-span-5">
          <h2 className="text-sm font-semibold text-[#F2EFE9]">Licensed Underscore / Ambience File</h2>
          <input
            ref={inputRef}
            type="file"
            accept=".mp3,.wav,.m4a,.aac,.ogg,.flac,audio/*"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              setUploading(true);
              try {
                await onUploadMusic(f);
              } finally {
                setUploading(false);
              }
            }}
          />
          {project.musicTrack ? (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#F2EFE9]">{project.musicTrack.originalName}</p>
                  <p className="font-mono text-xs text-[#9A9891] tabular-nums">
                    {formatTimecode(project.musicTrack.durationSec)} · {formatBytes(project.musicTrack.sizeBytes)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteMusic()}
                  className="rounded p-1.5 text-[#9A9891] hover:bg-white/[0.06] hover:text-red-400"
                  aria-label="Remove music track"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <audio
                controls
                src={`/api/projects/${project.id}/media/audio/${project.musicTrack.storedName}`}
                className="w-full h-9"
              />
            </div>
          ) : (
            <button
              type="button"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-white/[0.2] bg-[#0E0F12]/60 px-4 py-5 text-xs font-medium text-[#F2EFE9] hover:border-[#C89B54]/60"
            >
              {uploading ? <Loader2 className="h-4 w-4 animate-spin text-[#C89B54]" /> : <Upload className="h-4 w-4 text-[#C89B54]" />}
              {uploading ? 'Inspecting audio...' : 'Upload royalty-free music or ambience bed'}
            </button>
          )}
        </div>
      </div>

      {/* Cue Sheet */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-xl text-[#F2EFE9]">Synchronized Sound Cue Sheet</h2>
          <span className="font-mono text-xs text-[#9A9891] tabular-nums">{plan.cues.length} cues</span>
        </div>
        <div className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#15171B]">
          <table className="w-full min-w-[700px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.08] text-xs font-medium text-[#9A9891]">
                <th className="px-4 py-3">Timecode</th>
                <th className="px-4 py-3">Layer</th>
                <th className="px-4 py-3">Shots</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3">Level &amp; Fades</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-xs">
              {plan.cues.map((cue) => (
                <tr key={cue.id} className="align-top hover:bg-white/[0.02]">
                  <td className="px-4 py-3.5 font-mono text-[#C89B54] tabular-nums whitespace-nowrap">{cue.timeRange}</td>
                  <td className="px-4 py-3.5 font-medium text-[#F2EFE9] whitespace-nowrap">{layerLabel[cue.layer] || cue.layer}</td>
                  <td className="px-4 py-3.5 font-mono text-[#9A9891] whitespace-nowrap">{cue.shotIds.join(', ')}</td>
                  <td className="px-4 py-3.5 leading-relaxed text-[#C5C2BA]">{cue.description}</td>
                  <td className="px-4 py-3.5 leading-relaxed text-[#9A9891]">
                    {cue.levelGuidance} · {cue.fadeNote}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
