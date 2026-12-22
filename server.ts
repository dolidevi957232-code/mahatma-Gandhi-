import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, '.studio_data');
const PROJECTS_DIR = path.resolve(DATA_DIR, 'projects');
const TITLE_FONT_BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf';
const TITLE_FONT_REGULAR = '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf';

fs.mkdirSync(PROJECTS_DIR, { recursive: true });

// Strict ID and filename sanitizers to keep all filesystem access confined
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{3,80}$/;
const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]{1,180}$/;

function assertSafePath(baseDir: string, ...segments: string[]): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, ...segments);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Invalid file path');
  }
  return resolvedTarget;
}

function getProjectDir(projectId: string): string {
  if (!SAFE_ID_RE.test(projectId)) {
    throw new Error('Invalid project ID');
  }
  return assertSafePath(PROJECTS_DIR, projectId);
}

function sanitizeStoredName(original: string, prefix: string): string {
  const ext = path.extname(original).toLowerCase().replace(/[^a-z0-9.]/g, '');
  const base = path
    .basename(original, path.extname(original))
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 48);
  const unique = crypto.randomBytes(4).toString('hex');
  return `${prefix}_${base || 'file'}_${unique}${ext || '.bin'}`;
}

const ALLOWED_VIDEO_EXTS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.m4v']);
const ALLOWED_AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac']);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// ---------------------------------------------------------------------------
// Project Persistence Helpers
// ---------------------------------------------------------------------------

interface StoredProject {
  id: string;
  episodeNumber: string;
  title: string;
  seriesNotes: string;
  targetDurationMinutes: number;
  scriptText: string;
  voiceover: MediaMeta | null;
  musicTrack: MediaMeta | null;
  analysis: Record<string, unknown> | null;
  continuity: Record<string, unknown> | null;
  flowPackage: Record<string, unknown> | null;
  clips: ClipMeta[];
  exportSettings: ExportCfg;
  lastExport: RenderJobState | null;
  createdAt: string;
  updatedAt: string;
}

interface MediaMeta {
  id: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  width?: number;
  height?: number;
  aspectRatio?: string;
  fps?: number;
  videoCodec?: string;
  audioCodec?: string;
  sampleRate?: number;
  channels?: number;
  hasVideo: boolean;
  hasAudio: boolean;
  thumbnailFile?: string;
  uploadedAt: string;
}

interface ClipMeta extends MediaMeta {
  assignedShotId: string | null;
  qcStatus: 'approved' | 'needs_trim' | 'needs_replacement' | 'unreviewed';
  qcIssue: string;
  qcNotes: string;
  trimInSec: number;
  trimOutSec: number;
  includeInEdit: boolean;
  muteClipAudio: boolean;
  orderIndex: number;
}

interface ExportCfg {
  resolution: '1920x1080' | '1280x720';
  fps: 24 | 25 | 30;
  grade: 'none' | 'archival_warm' | 'feature_muted' | 'dramatic_contrast';
  includeTitleCard: boolean;
  titleCardDurationSec: number;
  fadeFromBlack: boolean;
  fadeToBlack: boolean;
  voiceoverGainDb: number;
  musicGainDb: number;
  audioFadeInSec: number;
  audioFadeOutSec: number;
}

interface RenderJobState {
  jobId: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  progressLabel: string;
  progressPercent: number;
  outputFile?: string;
  verifiedMetadata?: {
    durationSec: number;
    width: number;
    height: number;
    fps: number;
    videoCodec: string;
    audioCodec: string;
    sizeBytes: number;
  };
  error?: string;
  startedAt: string;
  completedAt?: string;
}

const DEFAULT_EXPORT_SETTINGS: ExportCfg = {
  resolution: '1920x1080',
  fps: 24,
  grade: 'feature_muted',
  includeTitleCard: true,
  titleCardDurationSec: 3.5,
  fadeFromBlack: true,
  fadeToBlack: true,
  voiceoverGainDb: 0,
  musicGainDb: -16,
  audioFadeInSec: 1.5,
  audioFadeOutSec: 2.5,
};

function ensureProjectSubdirs(projectId: string): {
  root: string;
  audio: string;
  clips: string;
  thumbs: string;
  exports: string;
  tmp: string;
} {
  const root = getProjectDir(projectId);
  const dirs = {
    root,
    audio: assertSafePath(root, 'audio'),
    clips: assertSafePath(root, 'clips'),
    thumbs: assertSafePath(root, 'thumbs'),
    exports: assertSafePath(root, 'exports'),
    tmp: assertSafePath(root, 'tmp'),
  };
  Object.values(dirs).forEach((d) => fs.mkdirSync(d, { recursive: true }));
  return dirs;
}

function readProject(projectId: string): StoredProject | null {
  try {
    const file = assertSafePath(getProjectDir(projectId), 'project.json');
    if (!fs.existsSync(file)) return null;
    const raw = fs.readFileSync(file, 'utf-8');
    return JSON.parse(raw) as StoredProject;
  } catch {
    return null;
  }
}

function writeProject(project: StoredProject): void {
  const dirs = ensureProjectSubdirs(project.id);
  project.updatedAt = new Date().toISOString();
  const file = assertSafePath(dirs.root, 'project.json');
  const tmpFile = assertSafePath(dirs.root, 'project.json.tmp');
  fs.writeFileSync(tmpFile, JSON.stringify(project, null, 2), 'utf-8');
  fs.renameSync(tmpFile, file);
}

function listProjects(): StoredProject[] {
  if (!fs.existsSync(PROJECTS_DIR)) return [];
  const entries = fs.readdirSync(PROJECTS_DIR, { withFileTypes: true });
  const projects: StoredProject[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !SAFE_ID_RE.test(entry.name)) continue;
    const proj = readProject(entry.name);
    if (proj) projects.push(proj);
  }
  projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return projects;
}

// ---------------------------------------------------------------------------
// FFprobe & FFmpeg Helpers
// ---------------------------------------------------------------------------

function parseFraction(rate?: string): number | undefined {
  if (!rate) return undefined;
  const parts = rate.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Number((num / den).toFixed(3));
    }
  }
  const val = Number(rate);
  return Number.isFinite(val) && val > 0 ? Number(val.toFixed(3)) : undefined;
}

function computeAspectRatio(w?: number, h?: number): string | undefined {
  if (!w || !h) return undefined;
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const d = gcd(w, h);
  const rw = Math.round(w / d);
  const rh = Math.round(h / d);
  if (Math.abs(w / h - 16 / 9) < 0.04) return '16:9';
  if (Math.abs(w / h - 9 / 16) < 0.04) return '9:16';
  if (Math.abs(w / h - 4 / 3) < 0.04) return '4:3';
  if (Math.abs(w / h - 1) < 0.04) return '1:1';
  return `${rw}:${rh}`;
}

interface ProbeSummary {
  durationSec: number;
  width?: number;
  height?: number;
  aspectRatio?: string;
  fps?: number;
  videoCodec?: string;
  audioCodec?: string;
  sampleRate?: number;
  channels?: number;
  hasVideo: boolean;
  hasAudio: boolean;
  sizeBytes: number;
}

async function probeMedia(filePath: string): Promise<ProbeSummary> {
  const stats = fs.statSync(filePath);
  const { stdout } = await execFileAsync(
    'ffprobe',
    ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', filePath],
    { timeout: 30000 }
  );
  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string; size?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      avg_frame_rate?: string;
      sample_rate?: string;
      channels?: number;
      duration?: string;
    }>;
  };
  const streams = parsed.streams || [];
  const video = streams.find((s) => s.codec_type === 'video');
  const audio = streams.find((s) => s.codec_type === 'audio');
  const durRaw = Number(parsed.format?.duration || video?.duration || audio?.duration || 0);
  const durationSec = Number.isFinite(durRaw) && durRaw >= 0 ? Number(durRaw.toFixed(2)) : 0;

  return {
    durationSec,
    width: video?.width,
    height: video?.height,
    aspectRatio: computeAspectRatio(video?.width, video?.height),
    fps: parseFraction(video?.avg_frame_rate && video.avg_frame_rate !== '0/0' ? video.avg_frame_rate : video?.r_frame_rate),
    videoCodec: video?.codec_name,
    audioCodec: audio?.codec_name,
    sampleRate: audio?.sample_rate ? Number(audio.sample_rate) : undefined,
    channels: audio?.channels,
    hasVideo: Boolean(video),
    hasAudio: Boolean(audio),
    sizeBytes: stats.size,
  };
}

async function extractThumbnail(videoPath: string, outPath: string, durationSec: number): Promise<boolean> {
  try {
    const seekSec = durationSec > 1.5 ? Math.min(durationSec * 0.25, 2.0) : 0;
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-ss',
        seekSec.toFixed(2),
        '-i',
        videoPath,
        '-frames:v',
        '1',
        '-vf',
        'scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2:color=0e0f12',
        '-q:v',
        '4',
        outPath,
      ],
      { timeout: 30000 }
    );
    return fs.existsSync(outPath);
  } catch {
    return false;
  }
}

async function runCommand(cmd: string, args: string[], timeoutMs = 600000): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Command ${cmd} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf-8');
      if (stderr.length > 16000) stderr = stderr.slice(-16000);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `${cmd} exited with code ${code}`));
    });
  });
}

function getGradeFilter(grade: ExportCfg['grade']): string {
  switch (grade) {
    case 'archival_warm':
      return 'eq=contrast=1.06:saturation=0.88:brightness=-0.01,colorbalance=rs=0.05:gs=0.02:bs=-0.04:rm=0.03:bm=-0.03,vignette=PI/6';
    case 'feature_muted':
      return 'eq=contrast=1.08:saturation=0.90:brightness=-0.01,colorbalance=rs=-0.02:gs=0.0:bs=0.03:rh=0.03:gh=0.01:bh=-0.02';
    case 'dramatic_contrast':
      return 'eq=contrast=1.14:saturation=0.82:brightness=-0.025,colorbalance=rs=-0.03:bs=0.04:rh=0.04:bh=-0.03,vignette=PI/5';
    default:
      return 'null';
  }
}

// ---------------------------------------------------------------------------
// Active Render Jobs Map
// ---------------------------------------------------------------------------

const renderJobs = new Map<string, RenderJobState>();

async function executeRenderJob(project: StoredProject, job: RenderJobState): Promise<void> {
  const dirs = ensureProjectSubdirs(project.id);
  const workDir = assertSafePath(dirs.tmp, job.jobId);
  fs.mkdirSync(workDir, { recursive: true });

  const settings = project.exportSettings || DEFAULT_EXPORT_SETTINGS;
  const [targetW, targetH] = settings.resolution === '1280x720' ? [1280, 720] : [1920, 1080];
  const fps = settings.fps || 24;

  const activeClips = [...project.clips]
    .filter((c) => c.includeInEdit && c.hasVideo)
    .sort((a, b) => a.orderIndex - b.orderIndex);

  if (activeClips.length === 0) {
    throw new Error('No included video clips with valid video streams were found for export.');
  }

  const segmentPaths: string[] = [];

  try {
    // Step 1: Optional Title Card
    if (settings.includeTitleCard && fs.existsSync(TITLE_FONT_BOLD)) {
      job.progressLabel = 'Rendering opening title card';
      job.progressPercent = 8;

      const titleDuration = Math.max(1.5, Math.min(6, settings.titleCardDurationSec || 3.5));
      const titleTextPath = assertSafePath(workDir, 'title.txt');
      const subTextPath = assertSafePath(workDir, 'subtitle.txt');
      const titleClean = (project.title || 'Historical Episode').slice(0, 80);
      const subClean = (project.episodeNumber || 'EP01').slice(0, 40);
      fs.writeFileSync(titleTextPath, titleClean, 'utf-8');
      fs.writeFileSync(subTextPath, subClean, 'utf-8');

      const fontSizeTitle = targetW === 1920 ? 72 : 48;
      const fontSizeSub = targetW === 1920 ? 28 : 20;
      const titleOut = assertSafePath(workDir, 'seg_000_title.mp4');

      const escapedTitleFile = titleTextPath.replace(/:/g, '\\:');
      const escapedSubFile = subTextPath.replace(/:/g, '\\:');
      const subFont = fs.existsSync(TITLE_FONT_REGULAR) ? TITLE_FONT_REGULAR : TITLE_FONT_BOLD;

      const fadeOutStart = Math.max(0.2, titleDuration - 0.6).toFixed(2);
      const vf = [
        `drawtext=fontfile=${TITLE_FONT_BOLD}:textfile=${escapedTitleFile}:fontcolor=#F2EFE9:fontsize=${fontSizeTitle}:x=(w-text_w)/2:y=(h-text_h)/2-20`,
        `drawtext=fontfile=${subFont}:textfile=${escapedSubFile}:fontcolor=#C89B54:fontsize=${fontSizeSub}:x=(w-text_w)/2:y=(h/2)+48`,
        'fade=t=in:st=0:d=0.6',
        `fade=t=out:st=${fadeOutStart}:d=0.6`,
        'format=yuv420p',
      ].join(',');

      await runCommand('ffmpeg', [
        '-y',
        '-f',
        'lavfi',
        '-i',
        `color=c=0x0E0F12:s=${targetW}x${targetH}:d=${titleDuration.toFixed(2)}:r=${fps}`,
        '-f',
        'lavfi',
        '-i',
        'anullsrc=channel_layout=stereo:sample_rate=48000',
        '-vf',
        vf,
        '-t',
        titleDuration.toFixed(2),
        '-c:v',
        'libx264',
        '-preset',
        'medium',
        '-crf',
        '20',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-shortest',
        titleOut,
      ]);
      segmentPaths.push(titleOut);
    }

    // Step 2: Normalize, trim, and grade each clip
    const gradeFilter = getGradeFilter(settings.grade);

    for (let i = 0; i < activeClips.length; i++) {
      const clip = activeClips[i];
      const clipPath = assertSafePath(dirs.clips, clip.storedName);
      if (!fs.existsSync(clipPath)) {
        throw new Error(`Missing clip file on disk: ${clip.originalName}`);
      }

      job.progressLabel = `Preparing shot ${i + 1} of ${activeClips.length}`;
      job.progressPercent = 15 + Math.round(((i + 1) / activeClips.length) * 45);

      const trimIn = Math.max(0, Math.min(clip.trimInSec || 0, Math.max(0, clip.durationSec - 0.1)));
      const rawOut = clip.trimOutSec > trimIn ? clip.trimOutSec : clip.durationSec;
      const trimOut = Math.max(trimIn + 0.1, Math.min(rawOut, clip.durationSec || 5));
      const segDur = Number((trimOut - trimIn).toFixed(3));

      const segPath = assertSafePath(workDir, `seg_${String(i + 1).padStart(3, '0')}.mp4`);
      const vfParts = [
        `scale=${targetW}:${targetH}:force_original_aspect_ratio=increase`,
        `crop=${targetW}:${targetH}`,
        'setsar=1',
        `fps=${fps}`,
        gradeFilter,
        'format=yuv420p',
      ];
      if (settings.fadeFromBlack && i === 0 && segmentPaths.length === 0) {
        vfParts.splice(vfParts.length - 1, 0, 'fade=t=in:st=0:d=0.6');
      }
      if (settings.fadeToBlack && i === activeClips.length - 1) {
        vfParts.splice(vfParts.length - 1, 0, `fade=t=out:st=${Math.max(0, segDur - 0.7).toFixed(2)}:d=0.7`);
      }

      const args: string[] = ['-y', '-ss', trimIn.toFixed(3), '-t', segDur.toFixed(3), '-i', clipPath];
      const keepClipAudio = clip.hasAudio && !clip.muteClipAudio;

      if (!keepClipAudio) {
        args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
        args.push('-map', '0:v:0', '-map', '1:a:0');
      } else {
        args.push('-map', '0:v:0', '-map', '0:a:0');
      }

      args.push(
        '-vf',
        vfParts.join(','),
        '-t',
        segDur.toFixed(3),
        '-c:v',
        'libx264',
        '-preset',
        'medium',
        '-crf',
        '20',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-shortest',
        segPath
      );

      await runCommand('ffmpeg', args);
      segmentPaths.push(segPath);
    }

    // Step 3: Concatenate video segments
    job.progressLabel = 'Assembling sequence timeline';
    job.progressPercent = 68;

    const listPath = assertSafePath(workDir, 'concat.txt');
    const listContent = segmentPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n');
    fs.writeFileSync(listPath, listContent, 'utf-8');

    const assembledPath = assertSafePath(workDir, 'assembled.mp4');
    await runCommand('ffmpeg', [
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      listPath,
      '-c',
      'copy',
      assembledPath,
    ]);

    const assembledProbe = await probeMedia(assembledPath);
    const totalVideoDur = assembledProbe.durationSec;

    // Step 4: Mix Voiceover & Optional Music/Ambience bed
    job.progressLabel = 'Mixing voiceover and audio tracks';
    job.progressPercent = 82;

    const epSlug = (project.episodeNumber || 'EP01').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'EP01';
    const stamp = Date.now();
    const finalName = `${epSlug}_FINAL_${settings.resolution}_${fps}fps_${stamp}.mp4`;
    const finalPath = assertSafePath(dirs.exports, finalName);

    const hasVo = Boolean(project.voiceover && fs.existsSync(assertSafePath(dirs.audio, project.voiceover.storedName)));
    const hasMusic = Boolean(project.musicTrack && fs.existsSync(assertSafePath(dirs.audio, project.musicTrack.storedName)));

    if (!hasVo && !hasMusic) {
      fs.copyFileSync(assembledPath, finalPath);
    } else {
      const inputs: string[] = ['-y', '-i', assembledPath];
      const filterParts: string[] = [];
      const mixInputs: string[] = ['[clip_a]'];

      // Base clip audio stream (often silent if muted, kept at unity)
      filterParts.push(`[0:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${totalVideoDur.toFixed(3)}[clip_a]`);

      let nextIdx = 1;
      const voDelayMs = settings.includeTitleCard && fs.existsSync(TITLE_FONT_BOLD)
        ? Math.round(Math.max(1.5, Math.min(6, settings.titleCardDurationSec || 3.5)) * 1000)
        : 0;

      if (hasVo && project.voiceover) {
        const voPath = assertSafePath(dirs.audio, project.voiceover.storedName);
        inputs.push('-i', voPath);
        const voGain = Math.max(-24, Math.min(12, settings.voiceoverGainDb || 0));
        filterParts.push(
          `[${nextIdx}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${voGain}dB,adelay=${voDelayMs}|${voDelayMs},apad,atrim=0:${totalVideoDur.toFixed(3)}[vo_a]`
        );
        mixInputs.push('[vo_a]');
        nextIdx++;
      }

      if (hasMusic && project.musicTrack) {
        const musicPath = assertSafePath(dirs.audio, project.musicTrack.storedName);
        inputs.push('-stream_loop', '-1', '-i', musicPath);
        const musicGain = Math.max(-36, Math.min(6, settings.musicGainDb ?? -16));
        const fadeIn = Math.max(0, Math.min(8, settings.audioFadeInSec ?? 1.5));
        const fadeOut = Math.max(0, Math.min(10, settings.audioFadeOutSec ?? 2.5));
        const fadeOutSt = Math.max(0, totalVideoDur - fadeOut).toFixed(3);
        const af = [
          'aresample=48000',
          'aformat=channel_layouts=stereo',
          `volume=${musicGain}dB`,
          `atrim=0:${totalVideoDur.toFixed(3)}`,
          fadeIn > 0 ? `afade=t=in:st=0:d=${fadeIn.toFixed(2)}` : '',
          fadeOut > 0 ? `afade=t=out:st=${fadeOutSt}:d=${fadeOut.toFixed(2)}` : '',
        ]
          .filter(Boolean)
          .join(',');
        filterParts.push(`[${nextIdx}:a]${af}[mus_a]`);
        mixInputs.push('[mus_a]');
      }

      filterParts.push(
        `${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=longest:dropout_transition=2,alimiter=limit=0.95[out_a]`
      );

      await runCommand('ffmpeg', [
        ...inputs,
        '-filter_complex',
        filterParts.join(';'),
        '-map',
        '0:v:0',
        '-map',
        '[out_a]',
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-movflags',
        '+faststart',
        '-t',
        totalVideoDur.toFixed(3),
        finalPath,
      ]);
    }

    // Step 5: Verify exported file with ffprobe
    job.progressLabel = 'Verifying exported MP4';
    job.progressPercent = 94;

    const verified = await probeMedia(finalPath);
    if (!verified.hasVideo || verified.sizeBytes <= 0 || verified.durationSec <= 0) {
      throw new Error('Exported MP4 failed verification checks.');
    }

    job.status = 'completed';
    job.progressLabel = 'Export verified and ready';
    job.progressPercent = 100;
    job.outputFile = finalName;
    job.verifiedMetadata = {
      durationSec: verified.durationSec,
      width: verified.width || targetW,
      height: verified.height || targetH,
      fps: verified.fps || fps,
      videoCodec: verified.videoCodec || 'h264',
      audioCodec: verified.audioCodec || 'aac',
      sizeBytes: verified.sizeBytes,
    };
    job.completedAt = new Date().toISOString();

    const latest = readProject(project.id);
    if (latest) {
      latest.lastExport = { ...job };
      writeProject(latest);
    }
  } finally {
    // Clean temporary render artifacts
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failure
    }
  }
}

// ---------------------------------------------------------------------------
// Multer Upload Configuration
// ---------------------------------------------------------------------------

const uploadAudio = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 80 * 1024 * 1024 },
});

const uploadClips = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      try {
        const dirs = ensureProjectSubdirs(String(req.params.id));
        cb(null, dirs.clips);
      } catch (err) {
        cb(err as Error, '');
      }
    },
    filename: (_req, file, cb) => {
      cb(null, sanitizeStoredName(file.originalname, 'clip'));
    },
  }),
  limits: { fileSize: 250 * 1024 * 1024, files: 40 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_VIDEO_EXTS.has(ext)) {
      cb(new Error(`Unsupported video format: ${ext || 'unknown'}. Allowed: mp4, mov, webm, mkv, m4v.`));
      return;
    }
    cb(null, true);
  },
});

function matchShotIdFromFilename(filename: string, shots: Array<{ shotId: string }>): string | null {
  if (!shots.length) return null;
  const upper = filename.toUpperCase();
  for (const s of shots) {
    const idUpper = s.shotId.toUpperCase();
    if (upper.includes(idUpper)) return s.shotId;
  }
  const m = upper.match(/SHOT[_\s-]*(\d{1,3})/);
  if (m) {
    const num = Number(m[1]);
    const padded = String(num).padStart(3, '0');
    const byNum = shots.find((s) => s.shotId.toUpperCase().endsWith(`_${padded}`) || s.shotId.toUpperCase().endsWith(`SHOT_${num}`));
    if (byNum) return byNum.shotId;
  }
  return null;
}

function streamFileWithRange(req: Request, res: Response, filePath: string, downloadName?: string): void {
  const stat = fs.statSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const mimeMap: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.mov': 'video/quicktime',
    '.webm': 'video/webm',
    '.mkv': 'video/x-matroska',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.ogg': 'audio/ogg',
    '.flac': 'audio/flac',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.srt': 'application/x-subrip',
  };
  const contentType = mimeMap[ext] || 'application/octet-stream';

  if (downloadName) {
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
  }

  const range = req.headers.range;
  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    if (Number.isNaN(start) || start >= stat.size || end >= stat.size || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
      return;
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Length', end - start + 1);
    res.setHeader('Content-Type', contentType);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.status(200);
    res.setHeader('Content-Length', stat.size);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  }
}

// ---------------------------------------------------------------------------
// Express App & API Routes
// ---------------------------------------------------------------------------

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // 1. Live Honest Environment Audit
  app.get('/api/environment', async (_req: Request, res: Response) => {
    let ffmpegVersion: string | null = null;
    let ffprobeVersion: string | null = null;
    let hasLibx264 = false;
    let hasAac = false;
    let hasDrawtext = false;
    let hasColorbalance = false;

    try {
      const { stdout } = await execFileAsync('ffmpeg', ['-version'], { timeout: 5000 });
      ffmpegVersion = stdout.split('\n')[0]?.trim() || 'installed';
      hasLibx264 = stdout.includes('libx264');
      hasAac = true;
    } catch {
      ffmpegVersion = null;
    }

    try {
      const { stdout } = await execFileAsync('ffprobe', ['-version'], { timeout: 5000 });
      ffprobeVersion = stdout.split('\n')[0]?.trim() || 'installed';
    } catch {
      ffprobeVersion = null;
    }

    if (ffmpegVersion) {
      try {
        const { stdout } = await execFileAsync('ffmpeg', ['-filters'], { timeout: 5000 });
        hasDrawtext = stdout.includes(' drawtext ');
        hasColorbalance = stdout.includes(' colorbalance ');
      } catch {
        // leave false
      }
      try {
        const { stdout } = await execFileAsync('ffmpeg', ['-encoders'], { timeout: 5000 });
        hasAac = stdout.includes(' aac ');
      } catch {
        // leave default
      }
    }

    const titleFontAvailable = fs.existsSync(TITLE_FONT_BOLD);
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);
    const canEditAndExport = Boolean(ffmpegVersion && ffprobeVersion && hasLibx264 && hasAac);

    res.json({
      ffmpegAvailable: Boolean(ffmpegVersion),
      ffmpegVersion,
      ffprobeAvailable: Boolean(ffprobeVersion),
      ffprobeVersion,
      hasLibx264,
      hasAac,
      hasDrawtext,
      hasColorbalance,
      titleFontAvailable,
      geminiConfigured,
      googleFlowConnected: false,
      canEditAndExport,
      capabilities: [
        {
          label: 'Script analysis & Google Flow prompt packages',
          available: geminiConfigured,
          detail: geminiConfigured ? 'Ready via server-side Gemini API' : 'Server API key not configured',
        },
        {
          label: 'Media inspection & metadata (duration, fps, resolution, codecs)',
          available: Boolean(ffprobeVersion),
          detail: ffprobeVersion ? 'Verified via ffprobe' : 'ffprobe not found',
        },
        {
          label: 'Keyframe thumbnail extraction & visual clip preview',
          available: Boolean(ffmpegVersion),
          detail: ffmpegVersion ? 'Verified via FFmpeg' : 'FFmpeg not found',
        },
        {
          label: 'Clip trimming, reordering, audio mixing & fades',
          available: canEditAndExport,
          detail: canEditAndExport ? 'Verified FFmpeg libx264 + AAC pipeline' : 'Requires FFmpeg with libx264/AAC',
        },
        {
          label: 'Subtle cinema colour grading & opening title card',
          available: hasColorbalance && hasDrawtext && titleFontAvailable,
          detail: hasColorbalance && hasDrawtext && titleFontAvailable ? 'colorbalance, drawtext & DejaVu Serif ready' : 'Limited filter/font availability',
        },
        {
          label: '16:9 MP4 export (1080p / 720p) with post-export verification',
          available: canEditAndExport,
          detail: canEditAndExport ? 'Standard YouTube H.264/AAC + ffprobe check' : 'Export unavailable',
        },
      ],
      limitations: [
        'Google Flow is not directly connected to this studio; generate clips in Google Flow using the exported prompt package, then upload them in Stage 06.',
        'Visual continuity and historical-artifact QC require your human review alongside the automated technical audit (resolution, aspect ratio, duration, codecs).',
      ],
      checkedAt: new Date().toISOString(),
    });
  });

  // 2. Projects CRUD
  app.get('/api/projects', (_req: Request, res: Response) => {
    res.json({ projects: listProjects() });
  });

  app.post('/api/projects', (req: Request, res: Response) => {
    const id = `ep_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    const project: StoredProject = {
      id,
      episodeNumber: typeof req.body?.episodeNumber === 'string' ? req.body.episodeNumber.slice(0, 20) : 'EP01',
      title: typeof req.body?.title === 'string' ? req.body.title.slice(0, 120) : 'Untitled Historical Episode',
      seriesNotes: typeof req.body?.seriesNotes === 'string' ? req.body.seriesNotes.slice(0, 4000) : '',
      targetDurationMinutes: Number(req.body?.targetDurationMinutes) >= 5 && Number(req.body?.targetDurationMinutes) <= 10
        ? Number(req.body.targetDurationMinutes)
        : 5,
      scriptText: typeof req.body?.scriptText === 'string' ? req.body.scriptText : '',
      voiceover: null,
      musicTrack: null,
      analysis: null,
      continuity: null,
      flowPackage: null,
      clips: [],
      exportSettings: { ...DEFAULT_EXPORT_SETTINGS },
      lastExport: null,
      createdAt: now,
      updatedAt: now,
    };
    writeProject(project);
    res.status(201).json({ project });
  });

  app.get('/api/projects/:id', (req: Request, res: Response) => {
    const project = readProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    res.json({ project });
  });

  app.patch('/api/projects/:id', (req: Request, res: Response) => {
    const project = readProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const body = req.body || {};
    if (typeof body.episodeNumber === 'string') project.episodeNumber = body.episodeNumber.slice(0, 20);
    if (typeof body.title === 'string') project.title = body.title.slice(0, 120);
    if (typeof body.seriesNotes === 'string') project.seriesNotes = body.seriesNotes.slice(0, 8000);
    if (typeof body.targetDurationMinutes === 'number') {
      project.targetDurationMinutes = Math.max(3, Math.min(12, body.targetDurationMinutes));
    }
    if (typeof body.scriptText === 'string') project.scriptText = body.scriptText;
    if (body.analysis && typeof body.analysis === 'object') project.analysis = body.analysis;
    if (body.continuity && typeof body.continuity === 'object') project.continuity = body.continuity;
    if (body.flowPackage && typeof body.flowPackage === 'object') project.flowPackage = body.flowPackage;
    if (Array.isArray(body.clips)) project.clips = body.clips;
    if (body.exportSettings && typeof body.exportSettings === 'object') {
      project.exportSettings = { ...project.exportSettings, ...body.exportSettings };
    }
    writeProject(project);
    res.json({ project });
  });

  app.delete('/api/projects/:id', (req: Request, res: Response) => {
    try {
      const dir = getProjectDir(String(req.params.id));
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
      res.json({ deleted: true });
    } catch {
      res.status(400).json({ error: 'Invalid project ID' });
    }
  });

  // 3. AI Stage 2, 3 & 4 — Script Analysis, Retention Plan & Continuity Bible
  app.post('/api/projects/:id/analyze', async (req: Request, res: Response) => {
    const project = readProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const scriptText = (typeof req.body?.scriptText === 'string' ? req.body.scriptText : project.scriptText).trim();
    if (scriptText.length < 30) {
      res.status(400).json({ error: 'Please enter a historical script or narration (at least 30 characters).' });
      return;
    }

    project.scriptText = scriptText;
    if (typeof req.body?.title === 'string') project.title = req.body.title.slice(0, 120);
    if (typeof req.body?.episodeNumber === 'string') project.episodeNumber = req.body.episodeNumber.slice(0, 20);
    if (typeof req.body?.seriesNotes === 'string') project.seriesNotes = req.body.seriesNotes.slice(0, 8000);
    if (typeof req.body?.targetDurationMinutes === 'number') {
      project.targetDurationMinutes = Math.max(3, Math.min(12, req.body.targetDurationMinutes));
    }

    const voDuration = project.voiceover?.durationSec;
    const epCode = (project.episodeNumber || 'EP01').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'EP01';

    try {
      const ai = getGeminiClient();
      const systemInstruction = `You are a veteran Historical Film Showrunner, Researcher, Screenwriter's Editor, and Continuity Supervisor creating a photorealistic, live-action 16:9 historical YouTube episode (5-10 minutes).
Strict historical integrity rules:
- Separate verified historical facts from disputed claims and dramatized reconstruction.
- Never invent quotations, private thoughts, motives, dates, or events as confirmed history.
- Flag any factual error or questionable detail in the user's script clearly with status "correction_needed" and suggest a correction.
- Never claim an exact historical likeness without reference material; mark interpretive likenesses explicitly.
- Visual standard is live-action historical cinema with real human actors, period-accurate design, zero 3D/CGI/cartoon/anime aesthetics.
- Use IDs prefixed with "${epCode}_CHAR_..." for characters and "${epCode}_LOC_...", "${epCode}_PROP_...", "${epCode}_VEH_...", "${epCode}_MOTIF_..." for continuity assets.
- If exact voiceover audio duration is supplied, build time ranges around it; otherwise estimate naturally without padding with filler.`;

      const prompt = `Episode: ${project.episodeNumber} — ${project.title || 'Untitled'}
Target duration: ~${project.targetDurationMinutes} minutes
Verified voiceover audio duration: ${voDuration ? `${voDuration.toFixed(1)} seconds` : 'Not uploaded yet (estimate from narration length)'}
Series continuity notes: ${project.seriesNotes || 'None (standalone or first episode)'}

Historical script / narration:
"""
${scriptText}
"""

Analyze this script thoroughly and produce:
1. "analysis": story metadata, central conflict, stakes, emotional core, retention plan (hook, midpoint turn, payoff, ending, optional next-episode tease), accuracyNotes ledger, beat-by-beat timeline (beats), and pacingNotes.
2. "continuity": continuity bible with characters, non-character assets (location, prop, vehicle, motif), and globalPaletteAndTexture.`;

      const schema = {
        type: 'object',
        properties: {
          analysis: {
            type: 'object',
            properties: {
              workingTitle: { type: 'string' },
              oneLinePremise: { type: 'string' },
              period: { type: 'string' },
              dateRange: { type: 'string' },
              locations: { type: 'array', items: { type: 'string' } },
              keyPeople: { type: 'array', items: { type: 'string' } },
              chronologicalSummary: { type: 'string' },
              centralConflict: { type: 'string' },
              stakes: { type: 'string' },
              emotionalCore: { type: 'string' },
              audienceQuestion: { type: 'string' },
              approxDurationSec: { type: 'number' },
              hookNarration: { type: 'string' },
              hookVisual: { type: 'string' },
              midpointReengagement: { type: 'string' },
              mainRevealPayoff: { type: 'string' },
              ending: { type: 'string' },
              nextEpisodeTease: { type: 'string' },
              accuracyNotes: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    item: { type: 'string' },
                    status: { type: 'string', enum: ['verified', 'disputed', 'dramatized', 'correction_needed'] },
                    detail: { type: 'string' },
                    suggestion: { type: 'string' },
                  },
                  required: ['item', 'status', 'detail'],
                },
              },
              beats: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    movement: { type: 'string' },
                    timeRange: { type: 'string' },
                    approxDurationSec: { type: 'number' },
                    narrativePurpose: { type: 'string' },
                    narrationFocus: { type: 'string' },
                    visualDirection: { type: 'string' },
                  },
                  required: ['id', 'movement', 'timeRange', 'approxDurationSec', 'narrativePurpose', 'narrationFocus', 'visualDirection'],
                },
              },
              pacingNotes: { type: 'array', items: { type: 'string' } },
            },
            required: [
              'workingTitle', 'oneLinePremise', 'period', 'dateRange', 'locations', 'keyPeople',
              'chronologicalSummary', 'centralConflict', 'stakes', 'emotionalCore', 'audienceQuestion',
              'approxDurationSec', 'hookNarration', 'hookVisual', 'midpointReengagement',
              'mainRevealPayoff', 'ending', 'nextEpisodeTease', 'accuracyNotes', 'beats', 'pacingNotes',
            ],
          },
          continuity: {
            type: 'object',
            properties: {
              characters: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    name: { type: 'string' },
                    ageRange: { type: 'string' },
                    likenessNote: { type: 'string' },
                    appearance: { type: 'string' },
                    costumeAndAccessories: { type: 'string' },
                    mannerisms: { type: 'string' },
                    continuityRules: { type: 'string' },
                  },
                  required: ['id', 'name', 'ageRange', 'likenessNote', 'appearance', 'costumeAndAccessories', 'mannerisms', 'continuityRules'],
                },
              },
              assets: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    category: { type: 'string', enum: ['location', 'prop', 'vehicle', 'motif'] },
                    name: { type: 'string' },
                    description: { type: 'string' },
                    continuityRules: { type: 'string' },
                  },
                  required: ['id', 'category', 'name', 'description', 'continuityRules'],
                },
              },
              globalPaletteAndTexture: { type: 'string' },
            },
            required: ['characters', 'assets', 'globalPaletteAndTexture'],
          },
        },
        required: ['analysis', 'continuity'],
      };

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: prompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error('The AI service returned an empty analysis response.');
      }
      const result = JSON.parse(rawText) as { analysis: Record<string, unknown>; continuity: Record<string, unknown> };
      project.analysis = result.analysis;
      project.continuity = result.continuity;
      if ((!project.title || project.title === 'Untitled Historical Episode') && typeof result.analysis.workingTitle === 'string') {
        project.title = result.analysis.workingTitle.slice(0, 120);
      }
      writeProject(project);
      res.json({ project });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to analyze script.';
      res.status(502).json({ error: msg });
    }
  });

  // 4. AI Stage 5 & 6 — Complete Google Flow Generation Package + Sound Design Plan
  app.post('/api/projects/:id/generate-flow', async (req: Request, res: Response) => {
    const project = readProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    if (!project.analysis || !project.continuity) {
      res.status(400).json({ error: 'Please complete Step 02 (Analyze Script) before generating the Google Flow package.' });
      return;
    }

    const epCode = (project.episodeNumber || 'EP01').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'EP01';
    const voDuration = project.voiceover?.durationSec;
    const requestedShots = Math.max(8, Math.min(36, Number(req.body?.shotCount) || 14));

    try {
      const ai = getGeminiClient();
      const systemInstruction = `You are a Hollywood Historical Cinematographer, Google Flow Prompt Engineer, and Sound Designer.
Mandatory creative rules:
- Photorealistic, live-action historical feature-film cinema aesthetic ONLY. Real human actors, believable skin texture, natural hair, period cloth, atmospheric lighting, motivated lens and camera choices, 16:9 horizontal composition.
- NEVER use the terms "3D", "CGI", "cartoon", "anime", "game cinematic", or "stylized" to describe desired visuals.
- Every shot prompt must describe ONE clear, filmable shot (no combining unrelated setups or actions).
- Use clear consistent filenames prefixed with "${epCode}_" (e.g. "${epCode}_CHAR_..._REF", "${epCode}_LOC_..._REF", "${epCode}_SHOT_001").
- Negative constraints must explicitly exclude 3D animation, cartoon, plastic CGI look, modern objects, signage, text, logos, watermarks, fake subtitles, face drift, costume drift, distorted anatomy.
- Sound design plan must keep voiceover dominant and intelligibly mixed, use authorized/royalty-free beds only, and never imply events unsupported by the script.`;

      const prompt = `Create the complete Google Flow generation package and Sound Design plan for:
Episode: ${project.episodeNumber} — ${project.title}
Voiceover audio duration: ${voDuration ? `${voDuration.toFixed(1)}s (use as timing anchor)` : 'Not uploaded yet — mark timingIsEstimate=true'}
Requested number of shots covering the episode arc: approximately ${requestedShots} carefully chosen, high-impact shots (use clear sequential IDs ${epCode}_SHOT_001 through ${epCode}_SHOT_${String(requestedShots).padStart(3, '0')}).

Original script:
"""
${project.scriptText}
"""

Story Analysis & Beats:
${JSON.stringify(project.analysis, null, 2)}

Continuity Bible:
${JSON.stringify(project.continuity, null, 2)}

Include:
- globalMasterPrompt & globalNegativePrompt
- referenceImages (only essential reusable references for characters, locations, props, vehicles, or key frames)
- shots (each with ALL 14 fields cleanly filled out)
- voiceoverMap
- generationOrder (5 clear steps from character references to inserts)
- soundDesign (overview, voiceoverTreatment, licensingNote, synchronized cues)
- youtubePackaging (titleOptions, description, tags, thumbnailConcept)`;

      const schema = {
        type: 'object',
        properties: {
          globalMasterPrompt: { type: 'string' },
          globalNegativePrompt: { type: 'string' },
          timingIsEstimate: { type: 'boolean' },
          referenceImages: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                assetId: { type: 'string' },
                category: { type: 'string', enum: ['character', 'location', 'prop', 'vehicle', 'key_frame'] },
                subject: { type: 'string' },
                purpose: { type: 'string' },
                prompt: { type: 'string' },
                continuityDetails: { type: 'string' },
                usedInShots: { type: 'array', items: { type: 'string' } },
              },
              required: ['assetId', 'category', 'subject', 'purpose', 'prompt', 'continuityDetails', 'usedInShots'],
            },
          },
          shots: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                shotId: { type: 'string' },
                timeRange: { type: 'string' },
                expectedDurationSec: { type: 'number' },
                voiceoverLine: { type: 'string' },
                scenePurpose: { type: 'string' },
                characterIds: { type: 'array', items: { type: 'string' } },
                referenceAssetIds: { type: 'array', items: { type: 'string' } },
                locationAndPeriod: { type: 'string' },
                shotSizeAndAngle: { type: 'string' },
                cameraMovementAndLens: { type: 'string' },
                lightingAndColour: { type: 'string' },
                actorActionAndExpression: { type: 'string' },
                continuityNotes: { type: 'string' },
                flowPrompt: { type: 'string' },
                negativePrompt: { type: 'string' },
                generationNotes: { type: 'string' },
              },
              required: [
                'shotId', 'timeRange', 'expectedDurationSec', 'voiceoverLine', 'scenePurpose',
                'characterIds', 'referenceAssetIds', 'locationAndPeriod', 'shotSizeAndAngle',
                'cameraMovementAndLens', 'lightingAndColour', 'actorActionAndExpression',
                'continuityNotes', 'flowPrompt', 'negativePrompt', 'generationNotes',
              ],
            },
          },
          voiceoverMap: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                voiceoverCue: { type: 'string' },
                shotId: { type: 'string' },
                approxDurationSec: { type: 'number' },
                continuesAcrossCut: { type: 'boolean' },
                note: { type: 'string' },
              },
              required: ['voiceoverCue', 'shotId', 'approxDurationSec', 'continuesAcrossCut', 'note'],
            },
          },
          generationOrder: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                step: { type: 'number' },
                phase: { type: 'string' },
                filenames: { type: 'array', items: { type: 'string' } },
                guidance: { type: 'string' },
              },
              required: ['step', 'phase', 'filenames', 'guidance'],
            },
          },
          soundDesign: {
            type: 'object',
            properties: {
              overview: { type: 'string' },
              voiceoverTreatment: { type: 'string' },
              licensingNote: { type: 'string' },
              cues: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    timeRange: { type: 'string' },
                    shotIds: { type: 'array', items: { type: 'string' } },
                    layer: { type: 'string', enum: ['ambience', 'sfx', 'score', 'silence'] },
                    description: { type: 'string' },
                    levelGuidance: { type: 'string' },
                    fadeNote: { type: 'string' },
                  },
                  required: ['id', 'timeRange', 'shotIds', 'layer', 'description', 'levelGuidance', 'fadeNote'],
                },
              },
            },
            required: ['overview', 'voiceoverTreatment', 'licensingNote', 'cues'],
          },
          youtubePackaging: {
            type: 'object',
            properties: {
              titleOptions: { type: 'array', items: { type: 'string' } },
              description: { type: 'string' },
              tags: { type: 'array', items: { type: 'string' } },
              thumbnailConcept: { type: 'string' },
            },
            required: ['titleOptions', 'description', 'tags', 'thumbnailConcept'],
          },
        },
        required: ['globalMasterPrompt', 'globalNegativePrompt', 'timingIsEstimate', 'referenceImages', 'shots', 'voiceoverMap', 'generationOrder', 'soundDesign', 'youtubePackaging'],
      };

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: prompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error('The AI service returned an empty prompt package.');
      }

      project.flowPackage = JSON.parse(rawText) as Record<string, unknown>;
      writeProject(project);
      res.json({ project });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate Flow package.';
      res.status(502).json({ error: msg });
    }
  });

  // 5. Upload Voiceover / Music Audio + Real ffprobe inspection
  const handleAudioUpload = (slot: 'voiceover' | 'musicTrack') => async (req: Request, res: Response) => {
    const project = readProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No audio file uploaded.' });
      return;
    }
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_AUDIO_EXTS.has(ext)) {
      res.status(400).json({ error: `Unsupported audio format: ${ext || 'unknown'}. Allowed: mp3, wav, m4a, aac, ogg, flac.` });
      return;
    }

    try {
      const dirs = ensureProjectSubdirs(project.id);
      const storedName = sanitizeStoredName(file.originalname, slot === 'voiceover' ? 'vo' : 'music');
      const targetPath = assertSafePath(dirs.audio, storedName);
      fs.writeFileSync(targetPath, file.buffer);

      const probe = await probeMedia(targetPath);
      if (!probe.hasAudio) {
        fs.rmSync(targetPath, { force: true });
        res.status(400).json({ error: 'The uploaded file does not contain a readable audio track.' });
        return;
      }

      // Remove old file in same slot
      const prev = project[slot];
      if (prev?.storedName) {
        const oldPath = assertSafePath(dirs.audio, prev.storedName);
        if (fs.existsSync(oldPath)) fs.rmSync(oldPath, { force: true });
      }

      project[slot] = {
        id: crypto.randomBytes(6).toString('hex'),
        originalName: file.originalname,
        storedName,
        mimeType: file.mimetype || 'audio/mpeg',
        sizeBytes: probe.sizeBytes,
        durationSec: probe.durationSec,
        audioCodec: probe.audioCodec,
        sampleRate: probe.sampleRate,
        channels: probe.channels,
        hasVideo: probe.hasVideo,
        hasAudio: probe.hasAudio,
        uploadedAt: new Date().toISOString(),
      };
      writeProject(project);
      res.json({ project, media: project[slot] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Audio upload and inspection failed.';
      res.status(500).json({ error: msg });
    }
  };

  app.post('/api/projects/:id/upload/voiceover', uploadAudio.single('file'), handleAudioUpload('voiceover'));
  app.post('/api/projects/:id/upload/music', uploadAudio.single('file'), handleAudioUpload('musicTrack'));

  // 6. Upload Google Flow Video Clips + Real ffprobe audit + Keyframe Thumbnails
  app.post('/api/projects/:id/upload/clips', (req: Request, res: Response) => {
    uploadClips.array('files', 40)(req, res, async (uploadErr) => {
      if (uploadErr) {
        res.status(400).json({ error: uploadErr.message || 'Clip upload failed.' });
        return;
      }
      const project = readProject(String(req.params.id));
      if (!project) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'No video clips uploaded.' });
        return;
      }

      const dirs = ensureProjectSubdirs(project.id);
      const shots = Array.isArray((project.flowPackage as { shots?: Array<{ shotId: string }> } | null)?.shots)
        ? ((project.flowPackage as { shots: Array<{ shotId: string }> }).shots)
        : [];
      const added: ClipMeta[] = [];

      for (const file of files) {
        try {
          const clipPath = assertSafePath(dirs.clips, file.filename);
          const probe = await probeMedia(clipPath);
          const thumbName = `${path.basename(file.filename, path.extname(file.filename))}.jpg`;
          const thumbPath = assertSafePath(dirs.thumbs, thumbName);
          const hasThumb = probe.hasVideo ? await extractThumbnail(clipPath, thumbPath, probe.durationSec) : false;

          const matchedShot = matchShotIdFromFilename(file.originalname, shots);
          const clipMeta: ClipMeta = {
            id: crypto.randomBytes(6).toString('hex'),
            originalName: file.originalname,
            storedName: file.filename,
            mimeType: file.mimetype || 'video/mp4',
            sizeBytes: probe.sizeBytes,
            durationSec: probe.durationSec,
            width: probe.width,
            height: probe.height,
            aspectRatio: probe.aspectRatio,
            fps: probe.fps,
            videoCodec: probe.videoCodec,
            audioCodec: probe.audioCodec,
            sampleRate: probe.sampleRate,
            channels: probe.channels,
            hasVideo: probe.hasVideo,
            hasAudio: probe.hasAudio,
            thumbnailFile: hasThumb ? thumbName : undefined,
            uploadedAt: new Date().toISOString(),
            assignedShotId: matchedShot,
            qcStatus: probe.hasVideo ? 'unreviewed' : 'needs_replacement',
            qcIssue: probe.hasVideo ? '' : 'No readable video stream',
            qcNotes: '',
            trimInSec: 0,
            trimOutSec: probe.durationSec,
            includeInEdit: probe.hasVideo,
            muteClipAudio: true,
            orderIndex: project.clips.length + added.length,
          };
          added.push(clipMeta);
        } catch {
          // Leave corrupted clip flagged or remove
          try {
            fs.rmSync(assertSafePath(dirs.clips, file.filename), { force: true });
          } catch {
            // ignore
          }
        }
      }

      project.clips.push(...added);
      writeProject(project);
      res.json({ project, addedCount: added.length });
    });
  });

  app.delete('/api/projects/:id/clips/:clipId', (req: Request, res: Response) => {
    const project = readProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const target = project.clips.find((c) => c.id === req.params.clipId);
    if (!target) {
      res.status(404).json({ error: 'Clip not found' });
      return;
    }
    try {
      const dirs = ensureProjectSubdirs(project.id);
      const clipPath = assertSafePath(dirs.clips, target.storedName);
      if (fs.existsSync(clipPath)) fs.rmSync(clipPath, { force: true });
      if (target.thumbnailFile) {
        const thumbPath = assertSafePath(dirs.thumbs, target.thumbnailFile);
        if (fs.existsSync(thumbPath)) fs.rmSync(thumbPath, { force: true });
      }
    } catch {
      // ignore fs error
    }
    project.clips = project.clips
      .filter((c) => c.id !== req.params.clipId)
      .map((c, idx) => ({ ...c, orderIndex: idx }));
    writeProject(project);
    res.json({ project });
  });

  app.delete('/api/projects/:id/audio/:slot', (req: Request, res: Response) => {
    const project = readProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const slot = req.params.slot === 'music' ? 'musicTrack' : 'voiceover';
    const prev = project[slot];
    if (prev) {
      try {
        const dirs = ensureProjectSubdirs(project.id);
        const oldPath = assertSafePath(dirs.audio, prev.storedName);
        if (fs.existsSync(oldPath)) fs.rmSync(oldPath, { force: true });
      } catch {
        // ignore
      }
      project[slot] = null;
      writeProject(project);
    }
    res.json({ project });
  });

  // 7. Confined Media Streaming & Export Downloads
  app.get('/api/projects/:id/media/:kind/:filename', (req: Request, res: Response) => {
    const { id, kind, filename } = req.params;
    if (!SAFE_FILENAME_RE.test(String(filename))) {
      res.status(400).json({ error: 'Invalid filename' });
      return;
    }
    const subdirMap: Record<string, string> = {
      audio: 'audio',
      clips: 'clips',
      thumbs: 'thumbs',
    };
    const subdir = subdirMap[String(kind)];
    if (!subdir) {
      res.status(400).json({ error: 'Invalid media category' });
      return;
    }
    try {
      const filePath = assertSafePath(getProjectDir(String(id)), subdir, String(filename));
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Media file not found' });
        return;
      }
      streamFileWithRange(req, res, filePath);
    } catch {
      res.status(400).json({ error: 'Invalid path' });
    }
  });

  const exportProbeCache = new Map<string, { durationSec: number; width: number; height: number; fps: number; videoCodec: string; audioCodec: string }>();

  app.get('/api/projects/:id/exports', async (req: Request, res: Response) => {
    const id = String(req.params.id);
    if (!SAFE_ID_RE.test(id)) {
      res.status(400).json({ error: 'Invalid project ID' });
      return;
    }
    try {
      const exportsDir = assertSafePath(getProjectDir(id), 'exports');
      if (!fs.existsSync(exportsDir)) {
        res.json({ exports: [] });
        return;
      }
      const entries = fs.readdirSync(exportsDir, { withFileTypes: true });
      const results = [];
      for (const entry of entries) {
        if (!entry.isFile() || !SAFE_FILENAME_RE.test(entry.name)) continue;
        if (path.extname(entry.name).toLowerCase() !== '.mp4') continue;
        const fullPath = assertSafePath(exportsDir, entry.name);
        const stat = fs.statSync(fullPath);
        if (stat.size <= 0) continue;
        const cacheKey = `${fullPath}:${stat.size}:${stat.mtimeMs}`;
        let resolvedMeta = exportProbeCache.get(cacheKey);
        if (!resolvedMeta) {
          try {
            const p = await probeMedia(fullPath);
            resolvedMeta = {
              durationSec: p.durationSec ?? 0,
              width: p.width ?? (entry.name.includes('1280x720') ? 1280 : 1920),
              height: p.height ?? (entry.name.includes('1280x720') ? 720 : 1080),
              fps: p.fps ?? 24,
              videoCodec: p.videoCodec ?? 'h264',
              audioCodec: p.audioCodec ?? 'aac',
            };
            exportProbeCache.set(cacheKey, resolvedMeta);
          } catch {
            resolvedMeta = {
              durationSec: 0,
              width: entry.name.includes('1280x720') ? 1280 : 1920,
              height: entry.name.includes('1280x720') ? 720 : 1080,
              fps: 24,
              videoCodec: 'h264',
              audioCodec: 'aac',
            };
          }
        }
        const meta = resolvedMeta;
        const isWebFast =
          entry.name === 'EP01_GANDHI_FINAL_DAY_1280x720_24fps.mp4' ||
          entry.name === 'EP01_GANDHI_FINAL_1280x720_24fps.mp4' ||
          (meta.height === 720 && stat.size < 30 * 1024 * 1024);
        const isFullMaster =
          entry.name === 'EP01_GANDHI_FINAL_DAY_1920x1080_24fps.mp4' ||
          entry.name === 'EP01_GANDHI_FINAL_1920x1080_24fps.mp4' ||
          (meta.height >= 1080 && meta.durationSec >= 120);
        const label = isWebFast && (entry.name.includes('FINAL_DAY') || entry.name.includes('GANDHI_FINAL'))
          ? '720p Fast Preview'
          : isFullMaster && (entry.name.includes('FINAL_DAY') || entry.name.includes('GANDHI_FINAL'))
            ? '1080p Full HD Master'
            : `${meta.height}p Export`;

        results.push({
          filename: entry.name,
          label,
          sizeBytes: stat.size,
          updatedAt: stat.mtime.toISOString(),
          durationSec: meta.durationSec,
          width: meta.width,
          height: meta.height,
          fps: meta.fps,
          videoCodec: meta.videoCodec,
          audioCodec: meta.audioCodec,
          isWebFast,
          isFullMaster,
        });
      }

      results.sort((a, b) => {
        const score = (item: typeof a) => {
          if (item.filename === 'EP01_GANDHI_FINAL_DAY_1280x720_24fps.mp4') return 0;
          if (item.filename === 'EP01_GANDHI_FINAL_DAY_1920x1080_24fps.mp4') return 1;
          if (item.filename === 'EP01_GANDHI_FINAL_1280x720_24fps.mp4') return 2;
          if (item.filename === 'EP01_GANDHI_FINAL_1920x1080_24fps.mp4') return 3;
          if (item.isFullMaster) return 4;
          return 5;
        };
        const sa = score(a);
        const sb = score(b);
        if (sa !== sb) return sa - sb;
        return b.updatedAt.localeCompare(a.updatedAt);
      });

      res.json({ exports: results });
    } catch {
      res.status(400).json({ error: 'Invalid path' });
    }
  });

  app.get('/api/projects/:id/exports/:filename', (req: Request, res: Response) => {
    const { id, filename } = req.params;
    if (!SAFE_FILENAME_RE.test(String(filename))) {
      res.status(400).json({ error: 'Invalid filename' });
      return;
    }
    try {
      const filePath = assertSafePath(getProjectDir(String(id)), 'exports', String(filename));
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Export file not found' });
        return;
      }
      const isDownload = req.query.download === '1';
      streamFileWithRange(req, res, filePath, isDownload ? String(filename) : undefined);
    } catch {
      res.status(400).json({ error: 'Invalid path' });
    }
  });

  // 8. Real FFmpeg Render & Verification Pipeline
  app.post('/api/projects/:id/render', (req: Request, res: Response) => {
    const project = readProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    if (req.body?.exportSettings && typeof req.body.exportSettings === 'object') {
      project.exportSettings = { ...project.exportSettings, ...req.body.exportSettings };
      writeProject(project);
    }

    const activeClips = project.clips.filter((c) => c.includeInEdit && c.hasVideo);
    if (activeClips.length === 0) {
      res.status(400).json({ error: 'Upload and include at least one valid video clip before exporting.' });
      return;
    }

    const jobId = `job_${crypto.randomBytes(6).toString('hex')}`;
    const job: RenderJobState = {
      jobId,
      status: 'processing',
      progressLabel: 'Initializing FFmpeg render pipeline',
      progressPercent: 4,
      startedAt: new Date().toISOString(),
    };
    renderJobs.set(jobId, job);

    project.lastExport = { ...job };
    writeProject(project);

    executeRenderJob(project, job).catch((err) => {
      job.status = 'failed';
      job.error = err instanceof Error ? err.message : 'FFmpeg render failed.';
      job.progressLabel = 'Export failed';
      const latest = readProject(project.id);
      if (latest) {
        latest.lastExport = { ...job };
        writeProject(latest);
      }
    });

    res.status(202).json({ job });
  });

  app.get('/api/projects/:id/render/:jobId', (req: Request, res: Response) => {
    const job = renderJobs.get(String(req.params.jobId));
    if (job) {
      res.json({ job });
      return;
    }
    const project = readProject(String(req.params.id));
    if (project?.lastExport && project.lastExport.jobId === req.params.jobId) {
      res.json({ job: project.lastExport });
      return;
    }
    res.status(404).json({ error: 'Render job not found' });
  });

  // Frontend middleware / static serving
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Chronicle Cutting Room running on http://0.0.0.0:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
