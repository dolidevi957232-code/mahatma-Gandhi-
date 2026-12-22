import React from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';
import type { EpisodeProject } from '../types';

interface ContinuityStageProps {
  project: EpisodeProject;
  generatingFlow: boolean;
  onGenerateFlow: () => Promise<void>;
  onGoToStage: (stage: number) => void;
}

export const ContinuityStage: React.FC<ContinuityStageProps> = ({
  project,
  generatingFlow,
  onGenerateFlow,
  onGoToStage,
}) => {
  const bible = project.continuity;

  if (!bible) {
    return (
      <div className="rounded-lg border border-white/[0.08] bg-[#15171B] p-10 text-center space-y-4">
        <p className="font-mono text-xs text-[#C89B54]">Stage 03 · Continuity Bible</p>
        <h2 className="font-display text-2xl text-[#F2EFE9]">No Continuity Bible Yet</h2>
        <p className="mx-auto max-w-md text-sm text-[#9A9891]">
          Run the script analysis in Stage 01 to generate reusable character, location, prop, and costume continuity sheets.
        </p>
        <button
          type="button"
          onClick={() => onGoToStage(1)}
          className="rounded-md bg-[#C89B54] px-5 py-2.5 text-sm font-semibold text-[#0E0F12] hover:bg-[#D5AD6C]"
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
          <p className="font-mono text-xs text-[#C89B54]">Stage 03 · Continuity Bible</p>
          <h1 className="balance-headline mt-1.5 font-display text-3xl font-normal text-[#F2EFE9] md:text-4xl">
            Visual Consistency References
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#9A9891]">
            {bible.globalPaletteAndTexture}
          </p>
        </div>
        <button
          type="button"
          disabled={generatingFlow}
          onClick={onGenerateFlow}
          className="inline-flex items-center gap-2 rounded-md bg-[#C89B54] px-5 py-2.5 text-sm font-semibold text-[#0E0F12] hover:bg-[#D5AD6C] disabled:opacity-45 whitespace-nowrap shrink-0"
        >
          {generatingFlow ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Building Flow Package...
            </>
          ) : (
            <>
              {project.flowPackage ? 'Regenerate Flow Package' : 'Build Google Flow Package'}
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </div>

      {/* Characters */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-xl text-[#F2EFE9]">Characters</h2>
          <span className="font-mono text-xs text-[#9A9891] tabular-nums">{bible.characters.length} profiles</span>
        </div>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {bible.characters.map((ch) => (
            <article key={ch.id} className="rounded-lg border border-white/[0.08] bg-[#15171B] p-6 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/[0.06] pb-3">
                <div>
                  <p className="font-mono text-xs text-[#C89B54]">{ch.id}</p>
                  <h3 className="mt-0.5 font-display text-xl text-[#F2EFE9]">{ch.name}</h3>
                </div>
                <span className="text-xs text-[#9A9891]">{ch.ageRange}</span>
              </div>
              <dl className="space-y-3 text-xs leading-relaxed">
                <div>
                  <dt className="font-semibold text-[#C5C2BA]">Face, Hair &amp; Build</dt>
                  <dd className="mt-0.5 text-[#9A9891]">{ch.appearance}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-[#C5C2BA]">Costume, Footwear &amp; Accessories</dt>
                  <dd className="mt-0.5 text-[#9A9891]">{ch.costumeAndAccessories}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-[#C5C2BA]">Performance &amp; Mannerisms</dt>
                  <dd className="mt-0.5 text-[#9A9891]">{ch.mannerisms}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-[#C5C2BA]">Continuity Rules</dt>
                  <dd className="mt-0.5 text-[#F2EFE9]">{ch.continuityRules}</dd>
                </div>
                <div className="pt-1 text-[11px] text-[#7B7A74]">
                  Likeness note: {ch.likenessNote}
                </div>
              </dl>
            </article>
          ))}
        </div>
      </section>

      {/* Locations, Props, Vehicles, Motifs */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-xl text-[#F2EFE9]">Locations, Props, Vehicles &amp; Motifs</h2>
          <span className="font-mono text-xs text-[#9A9891] tabular-nums">{bible.assets.length} references</span>
        </div>
        <div className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#15171B]">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.08] text-xs font-medium text-[#9A9891]">
                <th className="px-4 py-3">Asset ID</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3">Continuity Rules</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-xs">
              {bible.assets.map((asset) => (
                <tr key={asset.id} className="align-top hover:bg-white/[0.02]">
                  <td className="px-4 py-3.5 font-mono text-[#C89B54] whitespace-nowrap">{asset.id}</td>
                  <td className="px-4 py-3.5 capitalize text-[#9A9891] whitespace-nowrap">{asset.category}</td>
                  <td className="px-4 py-3.5 font-medium text-[#F2EFE9]">{asset.name}</td>
                  <td className="px-4 py-3.5 leading-relaxed text-[#C5C2BA]">{asset.description}</td>
                  <td className="px-4 py-3.5 leading-relaxed text-[#9A9891]">{asset.continuityRules}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
