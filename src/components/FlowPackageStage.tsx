import React, { useState } from 'react';
import { Copy, Check, Download, Loader2, ArrowRight, Pencil, X } from 'lucide-react';
import type { EpisodeProject, ShotPrompt } from '../types';
import { buildFlowPackageMarkdown, downloadTextFile } from '../lib/exportPackage';

interface FlowPackageStageProps {
  project: EpisodeProject;
  generatingFlow: boolean;
  onGenerateFlow: (shotCount: number) => Promise<void>;
  onUpdateShot: (shotId: string, updated: ShotPrompt) => void;
  onSaveProject: () => Promise<void>;
  onGoToStage: (stage: number) => void;
}

type FlowTab = 'master' | 'references' | 'shots' | 'vomap' | 'order';

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-[#F2EFE9] transition-colors hover:bg-white/[0.06] whitespace-nowrap shrink-0"
    >
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-[#C89B54]" />}
      {copied ? 'Copied' : label}
    </button>
  );
}

export const FlowPackageStage: React.FC<FlowPackageStageProps> = ({
  project,
  generatingFlow,
  onGenerateFlow,
  onUpdateShot,
  onSaveProject,
  onGoToStage,
}) => {
  const [tab, setTab] = useState<FlowTab>('master');
  const [shotCount, setShotCount] = useState(14);
  const [editingShotId, setEditingShotId] = useState<string | null>(null);
  const [draftShot, setDraftShot] = useState<ShotPrompt | null>(null);

  const pkg = project.flowPackage;

  const handleDownloadMd = () => {
    const md = buildFlowPackageMarkdown(project);
    const ep = (project.episodeNumber || 'EP01').replace(/[^a-zA-Z0-9_-]/g, '');
    downloadTextFile(`${ep}_GOOGLE_FLOW_PACKAGE.md`, md, 'text/markdown;charset=utf-8');
  };

  const handleDownloadJson = () => {
    const ep = (project.episodeNumber || 'EP01').replace(/[^a-zA-Z0-9_-]/g, '');
    downloadTextFile(
      `${ep}_GOOGLE_FLOW_PACKAGE.json`,
      JSON.stringify({ project: { episodeNumber: project.episodeNumber, title: project.title }, analysis: project.analysis, continuity: project.continuity, flowPackage: project.flowPackage }, null, 2),
      'application/json;charset=utf-8'
    );
  };

  if (!pkg) {
    return (
      <div className="rounded-lg border border-white/[0.08] bg-[#15171B] p-10 text-center space-y-5">
        <p className="font-mono text-xs text-[#C89B54]">Stage 04 · Google Flow Package</p>
        <h2 className="font-display text-2xl text-[#F2EFE9]">Ready to Build Generation Prompts</h2>
        <p className="mx-auto max-w-lg text-sm text-[#9A9891]">
          {project.analysis
            ? 'Your story analysis and continuity bible are ready. Choose how many shots to generate for the copy-ready Google Flow package.'
            : 'Complete Stage 01 (Script Analysis) first so character IDs, locations, and historical accuracy notes anchor every prompt.'}
        </p>
        {project.analysis ? (
          <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
            <label className="inline-flex items-center gap-2 text-xs text-[#C5C2BA]">
              Planned shots
              <select
                value={shotCount}
                onChange={(e) => setShotCount(Number(e.target.value))}
                className="rounded-md border border-white/[0.12] bg-[#0E0F12] px-3 py-2 font-mono text-xs text-[#F2EFE9]"
              >
                <option value={10}>10 shots</option>
                <option value={14}>14 shots</option>
                <option value={18}>18 shots</option>
                <option value={24}>24 shots</option>
                <option value={30}>30 shots</option>
              </select>
            </label>
            <button
              type="button"
              disabled={generatingFlow}
              onClick={() => onGenerateFlow(shotCount)}
              className="inline-flex items-center gap-2 rounded-md bg-[#C89B54] px-5 py-2.5 text-sm font-semibold text-[#0E0F12] hover:bg-[#D5AD6C] disabled:opacity-45"
            >
              {generatingFlow ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {generatingFlow ? 'Building Package...' : 'Generate Google Flow Package'}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onGoToStage(1)}
            className="rounded-md bg-[#C89B54] px-5 py-2.5 text-sm font-semibold text-[#0E0F12] hover:bg-[#D5AD6C]"
          >
            Go to Script &amp; Audio
          </button>
        )}
      </div>
    );
  }

  const tabs: Array<{ id: FlowTab; label: string }> = [
    { id: 'master', label: 'Master Prompt' },
    { id: 'references', label: `References (${pkg.referenceImages.length})` },
    { id: 'shots', label: `Shots (${pkg.shots.length})` },
    { id: 'vomap', label: 'VO-to-Shot Map' },
    { id: 'order', label: 'Generation Order' },
  ];

  const startEditShot = (shot: ShotPrompt) => {
    setEditingShotId(shot.shotId);
    setDraftShot({ ...shot });
  };

  const saveEditShot = async () => {
    if (!draftShot) return;
    onUpdateShot(draftShot.shotId, draftShot);
    setEditingShotId(null);
    setDraftShot(null);
    await onSaveProject();
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="font-mono text-xs text-[#C89B54] tabular-nums">
            Stage 04 · Google Flow Package · {pkg.shots.length} shots · {pkg.timingIsEstimate ? 'Estimated timings' : 'Voiceover-anchored timings'}
          </p>
          <h1 className="balance-headline mt-1.5 font-display text-3xl font-normal text-[#F2EFE9] md:text-4xl">
            Copy-Ready Flow Prompts
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#9A9891]">
            Generate reference images first in Google Flow, then generate each shot clip using the listed filenames so Stage 06 auto-matches them on upload.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleDownloadMd}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.12] px-3.5 py-2 text-xs font-medium text-[#F2EFE9] hover:bg-white/[0.05] whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Export .md
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.12] px-3.5 py-2 text-xs font-medium text-[#F2EFE9] hover:bg-white/[0.05] whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Export .json
          </button>
          <button
            type="button"
            onClick={() => onGoToStage(6)}
            className="inline-flex items-center gap-2 rounded-md bg-[#C89B54] px-4 py-2 text-xs font-semibold text-[#0E0F12] hover:bg-[#D5AD6C] whitespace-nowrap shrink-0"
          >
            Upload Clips
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Interactive Segmented Tab Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#15171B] p-1 border border-white/[0.08]">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === t.id
                  ? 'bg-[#252830] text-[#F2EFE9]'
                  : 'text-[#9A9891] hover:text-[#F2EFE9]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2.5">
          <select
            value={shotCount}
            onChange={(e) => setShotCount(Number(e.target.value))}
            aria-label="Shot count for regeneration"
            className="rounded-md border border-white/[0.1] bg-[#15171B] px-2.5 py-1.5 font-mono text-xs text-[#F2EFE9]"
          >
            <option value={10}>10 shots</option>
            <option value={14}>14 shots</option>
            <option value={18}>18 shots</option>
            <option value={24}>24 shots</option>
            <option value={30}>30 shots</option>
          </select>
          <button
            type="button"
            disabled={generatingFlow}
            onClick={() => onGenerateFlow(shotCount)}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-[#C5C2BA] hover:bg-white/[0.05] disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            {generatingFlow ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Regenerate
          </button>
        </div>
      </div>

      {/* Tab Content */}
      {tab === 'master' && (
        <div className="space-y-6">
          <div className="rounded-lg border border-white/[0.08] bg-[#15171B] p-6 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-xl text-[#F2EFE9]">Global Master Style Prompt</h2>
              <CopyButton text={pkg.globalMasterPrompt} label="Copy Master Prompt" />
            </div>
            <pre className="whitespace-pre-wrap rounded-md bg-[#0E0F12] p-4 font-mono text-xs leading-relaxed text-[#E7E4DC]">
              {pkg.globalMasterPrompt}
            </pre>
          </div>
          <div className="rounded-lg border border-white/[0.08] bg-[#15171B] p-6 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-xl text-[#F2EFE9]">Global Negative Constraints</h2>
              <CopyButton text={pkg.globalNegativePrompt} label="Copy Negative List" />
            </div>
            <p className="rounded-md bg-[#0E0F12] p-4 font-mono text-xs leading-relaxed text-[#C5C2BA]">
              {pkg.globalNegativePrompt}
            </p>
          </div>
        </div>
      )}

      {tab === 'references' && (
        <div className="space-y-5">
          {pkg.referenceImages.map((ref) => (
            <article key={ref.assetId} className="rounded-lg border border-white/[0.08] bg-[#15171B] p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="font-mono text-xs text-[#C89B54]">
                    {ref.assetId} · {ref.category.replace('_', ' ')}
                  </p>
                  <h3 className="mt-1 font-display text-xl text-[#F2EFE9]">{ref.subject}</h3>
                  <p className="mt-1 text-xs text-[#9A9891]">{ref.purpose}</p>
                </div>
                <CopyButton text={ref.prompt} label="Copy Prompt" />
              </div>
              <pre className="whitespace-pre-wrap rounded-md bg-[#0E0F12] p-4 font-mono text-xs leading-relaxed text-[#E7E4DC]">
                {ref.prompt}
              </pre>
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-[#9A9891]">
                <span><strong className="text-[#C5C2BA]">Continuity:</strong> {ref.continuityDetails}</span>
                <span className="font-mono"><strong className="font-sans text-[#C5C2BA]">Used in:</strong> {ref.usedInShots.join(', ')}</span>
              </div>
            </article>
          ))}
        </div>
      )}

      {tab === 'shots' && (
        <div className="space-y-5">
          {pkg.shots.map((shot) => {
            const isEditing = editingShotId === shot.shotId && draftShot;
            return (
              <article key={shot.shotId} className="rounded-lg border border-white/[0.08] bg-[#15171B] p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.06] pb-3">
                  <div>
                    <p className="font-mono text-xs text-[#C89B54] tabular-nums">
                      {shot.shotId} · {shot.timeRange} · {shot.expectedDurationSec}s
                    </p>
                    <h3 className="mt-1 text-base font-semibold text-[#F2EFE9]">{shot.scenePurpose}</h3>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {isEditing ? (
                      <>
                        <button
                          type="button"
                          onClick={saveEditShot}
                          className="rounded-md bg-[#C89B54] px-3 py-1.5 text-xs font-semibold text-[#0E0F12] hover:bg-[#D5AD6C]"
                        >
                          Save Shot
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingShotId(null);
                            setDraftShot(null);
                          }}
                          className="rounded-md border border-white/[0.12] p-1.5 text-[#9A9891] hover:text-[#F2EFE9]"
                          aria-label="Cancel edit"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => startEditShot(shot)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-[#C5C2BA] hover:bg-white/[0.06]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <CopyButton text={shot.flowPrompt} label="Copy Flow Prompt" />
                      </>
                    )}
                  </div>
                </div>

                <div className="rounded-md bg-[#0E0F12]/70 px-4 py-3 text-xs leading-relaxed text-[#C5C2BA]">
                  <span className="font-semibold text-[#F2EFE9]">Voiceover: </span>
                  “{shot.voiceoverLine}”
                </div>

                {isEditing && draftShot ? (
                  <div className="space-y-3">
                    <label className="block space-y-1">
                      <span className="text-xs text-[#C5C2BA]">Google Flow Prompt</span>
                      <textarea
                        rows={4}
                        value={draftShot.flowPrompt}
                        onChange={(e) => setDraftShot({ ...draftShot, flowPrompt: e.target.value })}
                        className="w-full rounded-md border border-white/[0.14] bg-[#0E0F12] p-3 font-mono text-xs text-[#F2EFE9]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs text-[#C5C2BA]">Negative / Avoid List</span>
                      <input
                        type="text"
                        value={draftShot.negativePrompt}
                        onChange={(e) => setDraftShot({ ...draftShot, negativePrompt: e.target.value })}
                        className="w-full rounded-md border border-white/[0.14] bg-[#0E0F12] px-3 py-2 font-mono text-xs text-[#F2EFE9]"
                      />
                    </label>
                  </div>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-medium text-[#9A9891]">Still Image Prompt (16:9)</p>
                      <pre className="whitespace-pre-wrap rounded-md bg-[#0E0F12] p-4 font-mono text-xs leading-relaxed text-[#E7E4DC]">
                        {shot.flowPrompt}
                      </pre>
                    </div>
                    {shot.motionPrompt && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] font-medium text-[#C89B54]">Image-to-Video Motion Prompt</p>
                          <CopyButton text={shot.motionPrompt} label="Copy Motion Prompt" />
                        </div>
                        <pre className="whitespace-pre-wrap rounded-md border border-[#C89B54]/20 bg-[#0E0F12] p-4 font-mono text-xs leading-relaxed text-[#D8D3C8]">
                          {shot.motionPrompt}
                        </pre>
                      </div>
                    )}
                    <div className="grid grid-cols-1 gap-x-6 gap-y-2.5 text-xs md:grid-cols-2 lg:grid-cols-3">
                      <div>
                        <span className="text-[#7B7A74]">Shot &amp; Angle: </span>
                        <span className="text-[#C5C2BA]">{shot.shotSizeAndAngle}</span>
                      </div>
                      <div>
                        <span className="text-[#7B7A74]">Camera &amp; Lens: </span>
                        <span className="text-[#C5C2BA]">{shot.cameraMovementAndLens}</span>
                      </div>
                      <div>
                        <span className="text-[#7B7A74]">Lighting &amp; Colour: </span>
                        <span className="text-[#C5C2BA]">{shot.lightingAndColour}</span>
                      </div>
                      <div>
                        <span className="text-[#7B7A74]">Location &amp; Period: </span>
                        <span className="text-[#C5C2BA]">{shot.locationAndPeriod}</span>
                      </div>
                      <div>
                        <span className="text-[#7B7A74]">Performance: </span>
                        <span className="text-[#C5C2BA]">{shot.actorActionAndExpression}</span>
                      </div>
                      <div>
                        <span className="text-[#7B7A74]">Refs: </span>
                        <span className="font-mono text-[#C89B54]">
                          {[...shot.characterIds, ...shot.referenceAssetIds].join(', ') || 'None'}
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-[#9A9891]">
                      <strong className="text-[#C5C2BA]">Continuity:</strong> {shot.continuityNotes} · <strong className="text-[#C5C2BA]">Avoid:</strong> {shot.negativePrompt}
                    </p>
                    <p className="text-[11px] text-[#7B7A74]">Generation note: {shot.generationNotes}</p>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}

      {tab === 'vomap' && (
        <div className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#15171B]">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.08] font-medium text-[#9A9891]">
                <th className="px-4 py-3">Shot ID</th>
                <th className="px-4 py-3">Voiceover Cue</th>
                <th className="px-4 py-3 text-right">Est. Sec</th>
                <th className="px-4 py-3">Across Cut</th>
                <th className="px-4 py-3">Editorial Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {pkg.voiceoverMap.map((row, idx) => (
                <tr key={`${row.shotId}-${idx}`} className="align-top hover:bg-white/[0.02]">
                  <td className="px-4 py-3.5 font-mono text-[#C89B54] whitespace-nowrap">{row.shotId}</td>
                  <td className="px-4 py-3.5 text-[#F2EFE9] leading-relaxed">{row.voiceoverCue}</td>
                  <td className="px-4 py-3.5 text-right font-mono text-[#9A9891] tabular-nums whitespace-nowrap">{row.approxDurationSec}s</td>
                  <td className="px-4 py-3.5 text-[#C5C2BA] whitespace-nowrap">{row.continuesAcrossCut ? 'Yes' : 'No'}</td>
                  <td className="px-4 py-3.5 text-[#9A9891] leading-relaxed">{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'order' && (
        <div className="divide-y divide-white/[0.08] rounded-lg border border-white/[0.08] bg-[#15171B]">
          {pkg.generationOrder.map((step) => (
            <div key={step.step} className="p-6 space-y-2.5">
              <p className="font-mono text-xs text-[#C89B54] tabular-nums">Step 0{step.step}</p>
              <h3 className="font-display text-xl text-[#F2EFE9]">{step.phase}</h3>
              <p className="text-sm text-[#C5C2BA]">{step.guidance}</p>
              <p className="pt-1 font-mono text-xs text-[#9A9891] leading-relaxed">
                {step.filenames.join(' · ')}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
