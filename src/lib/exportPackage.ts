import type { EpisodeProject } from '../types';

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function estimateSpeakingSeconds(text: string, wpm = 140): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) return 0;
  return Math.round((words / wpm) * 60);
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function buildFlowPackageMarkdown(project: EpisodeProject): string {
  const lines: string[] = [];
  const ep = project.episodeNumber || 'EP01';
  lines.push(`# ${ep}: ${project.title || 'Historical Episode'} — Google Flow Production Package`);
  lines.push('');

  if (project.analysis) {
    lines.push('## Story & Retention Overview');
    lines.push(`- **Working Title:** ${project.analysis.workingTitle}`);
    lines.push(`- **Premise:** ${project.analysis.oneLinePremise}`);
    lines.push(`- **Period:** ${project.analysis.period} (${project.analysis.dateRange})`);
    lines.push(`- **Locations:** ${project.analysis.locations.join(', ')}`);
    lines.push(`- **Hook Narration:** ${project.analysis.hookNarration}`);
    lines.push(`- **Hook Visual:** ${project.analysis.hookVisual}`);
    lines.push(`- **Midpoint Turn:** ${project.analysis.midpointReengagement}`);
    lines.push(`- **Ending:** ${project.analysis.ending}`);
    lines.push('');
    lines.push('### Historical Accuracy Ledger');
    for (const note of project.analysis.accuracyNotes) {
      lines.push(`- **[${note.status.toUpperCase()}]** ${note.item}: ${note.detail}${note.suggestion ? ` (Suggested: ${note.suggestion})` : ''}`);
    }
    lines.push('');
  }

  if (project.continuity) {
    lines.push('## Continuity Bible');
    for (const c of project.continuity.characters) {
      lines.push(`### ${c.id} — ${c.name}`);
      lines.push(`- Age range: ${c.ageRange}`);
      lines.push(`- Likeness note: ${c.likenessNote}`);
      lines.push(`- Appearance: ${c.appearance}`);
      lines.push(`- Costume & accessories: ${c.costumeAndAccessories}`);
      lines.push(`- Mannerisms: ${c.mannerisms}`);
      lines.push(`- Continuity rules: ${c.continuityRules}`);
      lines.push('');
    }
    for (const a of project.continuity.assets) {
      lines.push(`- **${a.id} (${a.category}) — ${a.name}:** ${a.description} | Rules: ${a.continuityRules}`);
    }
    lines.push('');
  }

  if (project.flowPackage) {
    const fp = project.flowPackage;
    lines.push('## A. Global Master Prompt');
    lines.push('```text');
    lines.push(fp.globalMasterPrompt);
    lines.push('```');
    lines.push('');
    lines.push(`**Negative Constraints:** ${fp.globalNegativePrompt}`);
    lines.push('');

    lines.push('## B. Reference Image Prompts');
    for (const ref of fp.referenceImages) {
      lines.push(`### ${ref.assetId} — ${ref.subject} (${ref.category})`);
      lines.push(`- Purpose: ${ref.purpose}`);
      lines.push(`- Continuity details: ${ref.continuityDetails}`);
      lines.push(`- Used in shots: ${ref.usedInShots.join(', ')}`);
      lines.push('```text');
      lines.push(ref.prompt);
      lines.push('```');
      lines.push('');
    }

    lines.push('## C. Shot-by-Shot Video Prompts');
    for (const shot of fp.shots) {
      lines.push(`### ${shot.shotId} (${shot.timeRange} · ${shot.expectedDurationSec}s)`);
      lines.push(`- **Voiceover line(s):** ${shot.voiceoverLine}`);
      lines.push(`- **Scene purpose & action:** ${shot.scenePurpose}`);
      lines.push(`- **Characters / Refs:** ${[...shot.characterIds, ...shot.referenceAssetIds].join(', ') || 'None'}`);
      lines.push(`- **Location / Period:** ${shot.locationAndPeriod}`);
      lines.push(`- **Shot size & angle:** ${shot.shotSizeAndAngle}`);
      lines.push(`- **Camera & lens:** ${shot.cameraMovementAndLens}`);
      lines.push(`- **Lighting & colour:** ${shot.lightingAndColour}`);
      lines.push(`- **Performance:** ${shot.actorActionAndExpression}`);
      lines.push(`- **Continuity notes:** ${shot.continuityNotes}`);
      lines.push(`- **Generation notes:** ${shot.generationNotes}`);
      lines.push('**Google AI Studio / Flow Image Prompt:**');
      lines.push('```text');
      lines.push(shot.flowPrompt);
      lines.push('```');
      if (shot.motionPrompt) {
        lines.push('**Image-to-Video Motion Prompt:**');
        lines.push('```text');
        lines.push(shot.motionPrompt);
        lines.push('```');
      }
      lines.push(`**Avoid / Negative:** ${shot.negativePrompt}`);
      lines.push('');
    }

    lines.push('## D. Voiceover-to-Shot Map');
    lines.push('| Voiceover Cue | Shot ID | Duration | Across Cut | Note |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const row of fp.voiceoverMap) {
      lines.push(`| ${row.voiceoverCue.replace(/\|/g, '/')} | ${row.shotId} | ${row.approxDurationSec}s | ${row.continuesAcrossCut ? 'Yes' : 'No'} | ${row.note.replace(/\|/g, '/')} |`);
    }
    lines.push('');

    lines.push('## E. Generation Order & File Naming');
    for (const step of fp.generationOrder) {
      lines.push(`${step.step}. **${step.phase}:** ${step.guidance}`);
      lines.push(`   Files: ${step.filenames.join(', ')}`);
    }
    lines.push('');

    if (fp.soundDesign) {
      lines.push('## Sound Design Plan');
      lines.push(fp.soundDesign.overview);
      lines.push('');
      for (const cue of fp.soundDesign.cues) {
        lines.push(`- **${cue.timeRange} [${cue.layer.toUpperCase()}]** (${cue.shotIds.join(', ')}): ${cue.description} — ${cue.levelGuidance} (${cue.fadeNote})`);
      }
    }
  }

  return lines.join('\n');
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
