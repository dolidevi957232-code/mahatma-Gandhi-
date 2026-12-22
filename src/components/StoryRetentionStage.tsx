import React from 'react';
import { ArrowRight, CheckCircle2, AlertTriangle, HelpCircle, Sparkles, Loader2 } from 'lucide-react';
import type { AccuracyNote, EpisodeProject } from '../types';
import { formatTimecode } from '../lib/exportPackage';

interface StoryRetentionStageProps {
  project: EpisodeProject;
  generatingFlow: boolean;
  onGenerateFlow: (shotCount?: number) => Promise<void>;
  onGoToStage: (stage: number) => void;
}

const statusMeta: Record<AccuracyNote['status'], { label: string; colorClass: string; Icon: React.FC<{ className?: string }> }> = {
  verified: { label: 'Verified Fact', colorClass: 'text-emerald-400', Icon: CheckCircle2 },
  disputed: { label: 'Disputed', colorClass: 'text-amber-400', Icon: HelpCircle },
  dramatized: { label: 'Dramatized', colorClass: 'text-[#C89B54]', Icon: Sparkles },
  correction_needed: { label: 'Correction Needed', colorClass: 'text-red-400', Icon: AlertTriangle },
};

export const StoryRetentionStage: React.FC<StoryRetentionStageProps> = ({
  project,
  generatingFlow,
  onGenerateFlow,
  onGoToStage,
}) => {
  const analysis = project.analysis;

  if (!analysis) {
    return (
      <div className="rounded-lg border border-white/[0.08] bg-[#15171B] p-10 text-center space-y-4">
        <p className="font-mono text-xs text-[#C89B54]">Stage 02 · Story &amp; Retention</p>
        <h2 className="font-display text-2xl text-[#F2EFE9]">No Story Analysis Yet</h2>
        <p className="mx-auto max-w-md text-sm text-[#9A9891]">
          Add your historical script in Stage 01 and run analysis to generate the retention plan, beat-by-beat timeline, and historical accuracy ledger.
        </p>
        <button
          type="button"
          onClick={() => onGoToStage(1)}
          className="inline-flex items-center gap-2 rounded-md bg-[#C89B54] px-5 py-2.5 text-sm font-semibold text-[#0E0F12] hover:bg-[#D5AD6C]"
        >
          Go to Script &amp; Audio
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-10">
      <div className="flex flex-col gap-3 border-b border-white/[0.08] pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="font-mono text-xs text-[#C89B54] tabular-nums">
            Stage 02 · Story &amp; Retention · {analysis.period} ({analysis.dateRange})
          </p>
          <h1 className="balance-headline mt-1.5 font-display text-3xl font-normal text-[#F2EFE9] md:text-4xl">
            {analysis.workingTitle}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#C5C2BA]">{analysis.oneLinePremise}</p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onGoToStage(3)}
            className="rounded-md border border-white/[0.12] px-4 py-2.5 text-sm font-medium text-[#F2EFE9] hover:bg-white/[0.05] whitespace-nowrap shrink-0"
          >
            Continuity Bible
          </button>
          <button
            type="button"
            disabled={generatingFlow}
            onClick={() => onGenerateFlow()}
            className="inline-flex items-center gap-2 rounded-md bg-[#C89B54] px-5 py-2.5 text-sm font-semibold text-[#0E0F12] hover:bg-[#D5AD6C] disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            {generatingFlow ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Building Flow Package...
              </>
            ) : (
              <>
                Build Google Flow Package
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* Key Story Metadata Row */}
      <div className="grid grid-cols-1 gap-6 border-b border-white/[0.08] pb-8 md:grid-cols-4">
        <div>
          <p className="text-xs text-[#9A9891]">Target Runtime</p>
          <p className="mt-1 font-mono text-lg text-[#F2EFE9] tabular-nums">
            {formatTimecode(project.voiceover?.durationSec || analysis.approxDurationSec)}
          </p>
          <p className="text-[11px] text-[#7B7A74]">
            {project.voiceover ? 'Anchored to voiceover' : 'Estimated from script'}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#9A9891]">Key Locations</p>
          <p className="mt-1 text-sm text-[#F2EFE9]">{analysis.locations.join(' · ')}</p>
        </div>
        <div>
          <p className="text-xs text-[#9A9891]">Historical Figures</p>
          <p className="mt-1 text-sm text-[#F2EFE9]">{analysis.keyPeople.join(' · ')}</p>
        </div>
        <div>
          <p className="text-xs text-[#9A9891]">Audience Question</p>
          <p className="mt-1 text-sm text-[#F2EFE9]">{analysis.audienceQuestion}</p>
        </div>
      </div>

      {/* Retention Architecture */}
      <section className="space-y-4">
        <h2 className="font-display text-xl text-[#F2EFE9]">Retention Arc</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-white/[0.08] bg-[#15171B] p-5 space-y-2">
            <p className="font-mono text-xs text-[#C89B54]">Opening Hook</p>
            <p className="text-sm leading-relaxed text-[#F2EFE9]">“{analysis.hookNarration}”</p>
            <p className="pt-1 text-xs leading-relaxed text-[#9A9891]">Visual: {analysis.hookVisual}</p>
          </div>
          <div className="rounded-lg border border-white/[0.08] bg-[#15171B] p-5 space-y-2">
            <p className="font-mono text-xs text-[#C89B54]">Midpoint Re-engagement</p>
            <p className="text-sm leading-relaxed text-[#F2EFE9]">{analysis.midpointReengagement}</p>
            <p className="pt-1 text-xs leading-relaxed text-[#9A9891]">Conflict: {analysis.centralConflict}</p>
          </div>
          <div className="rounded-lg border border-white/[0.08] bg-[#15171B] p-5 space-y-2">
            <p className="font-mono text-xs text-[#C89B54]">Climax &amp; Reveal Payoff</p>
            <p className="text-sm leading-relaxed text-[#F2EFE9]">{analysis.mainRevealPayoff}</p>
            <p className="pt-1 text-xs leading-relaxed text-[#9A9891]">Emotional Core: {analysis.emotionalCore}</p>
          </div>
          <div className="rounded-lg border border-white/[0.08] bg-[#15171B] p-5 space-y-2">
            <p className="font-mono text-xs text-[#C89B54]">Ending &amp; Next-Episode Tease</p>
            <p className="text-sm leading-relaxed text-[#F2EFE9]">{analysis.ending}</p>
            {analysis.nextEpisodeTease && (
              <p className="pt-1 text-xs leading-relaxed text-[#9A9891]">Tease: {analysis.nextEpisodeTease}</p>
            )}
          </div>
        </div>
      </section>

      {/* Beat-by-Beat Timeline Table */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-xl text-[#F2EFE9]">Beat-by-Beat Timeline</h2>
          <span className="font-mono text-xs text-[#9A9891] tabular-nums">{analysis.beats.length} story movements</span>
        </div>
        <div className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#15171B]">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.08] text-xs font-medium text-[#9A9891]">
                <th className="px-4 py-3">Timecode</th>
                <th className="px-4 py-3">Movement</th>
                <th className="px-4 py-3">Narration Focus</th>
                <th className="px-4 py-3">Visual Direction</th>
                <th className="px-4 py-3 text-right">Est. Sec</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {analysis.beats.map((beat) => (
                <tr key={beat.id} className="align-top hover:bg-white/[0.02]">
                  <td className="px-4 py-3.5 font-mono text-xs text-[#C89B54] tabular-nums whitespace-nowrap">{beat.timeRange}</td>
                  <td className="px-4 py-3.5 font-medium text-[#F2EFE9]">{beat.movement}</td>
                  <td className="px-4 py-3.5 text-xs leading-relaxed text-[#C5C2BA]">{beat.narrationFocus}</td>
                  <td className="px-4 py-3.5 text-xs leading-relaxed text-[#9A9891]">{beat.visualDirection}</td>
                  <td className="px-4 py-3.5 text-right font-mono text-xs text-[#9A9891] tabular-nums whitespace-nowrap">{beat.approxDurationSec}s</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Historical Accuracy Ledger */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-xl text-[#F2EFE9]">Historical Integrity Ledger</h2>
          <p className="text-xs text-[#9A9891]">Facts separated from disputed claims and dramatized reconstruction</p>
        </div>
        <div className="divide-y divide-white/[0.08] rounded-lg border border-white/[0.08] bg-[#15171B]">
          {analysis.accuracyNotes.map((note, idx) => {
            const meta = statusMeta[note.status] || statusMeta.disputed;
            const Icon = meta.Icon;
            return (
              <div key={`${note.item}-${idx}`} className="flex flex-col gap-2 p-4 md:flex-row md:items-start md:justify-between md:gap-6">
                <div className="space-y-1 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${meta.colorClass}`}>
                      <Icon className="h-3.5 w-3.5" />
                      {meta.label}
                    </span>
                    <span className="text-[#595B63]" aria-hidden="true">·</span>
                    <span className="text-sm font-medium text-[#F2EFE9]">{note.item}</span>
                  </div>
                  <p className="text-xs leading-relaxed text-[#C5C2BA]">{note.detail}</p>
                  {note.suggestion && (
                    <p className="text-xs leading-relaxed text-[#C89B54]">Suggested correction: {note.suggestion}</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
