export interface EnvironmentAudit {
  ffmpegAvailable: boolean;
  ffmpegVersion: string | null;
  ffprobeAvailable: boolean;
  ffprobeVersion: string | null;
  hasLibx264: boolean;
  hasAac: boolean;
  hasDrawtext: boolean;
  hasColorbalance: boolean;
  titleFontAvailable: boolean;
  geminiConfigured: boolean;
  googleFlowConnected: boolean;
  canEditAndExport: boolean;
  capabilities: {
    label: string;
    available: boolean;
    detail: string;
  }[];
  limitations: string[];
  checkedAt: string;
}

export interface MediaInfo {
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

export interface AccuracyNote {
  item: string;
  status: 'verified' | 'disputed' | 'dramatized' | 'correction_needed';
  detail: string;
  suggestion?: string;
}

export interface BeatItem {
  id: string;
  movement: string;
  timeRange: string;
  approxDurationSec: number;
  narrativePurpose: string;
  narrationFocus: string;
  visualDirection: string;
}

export interface StoryAnalysis {
  workingTitle: string;
  oneLinePremise: string;
  period: string;
  dateRange: string;
  locations: string[];
  keyPeople: string[];
  chronologicalSummary: string;
  centralConflict: string;
  stakes: string;
  emotionalCore: string;
  audienceQuestion: string;
  approxDurationSec: number;
  hookNarration: string;
  hookVisual: string;
  midpointReengagement: string;
  mainRevealPayoff: string;
  ending: string;
  nextEpisodeTease: string;
  accuracyNotes: AccuracyNote[];
  beats: BeatItem[];
  pacingNotes: string[];
}

export interface CharacterContinuity {
  id: string;
  name: string;
  ageRange: string;
  likenessNote: string;
  appearance: string;
  costumeAndAccessories: string;
  mannerisms: string;
  continuityRules: string;
}

export interface AssetContinuity {
  id: string;
  category: 'location' | 'prop' | 'vehicle' | 'motif';
  name: string;
  description: string;
  continuityRules: string;
}

export interface ContinuityBible {
  characters: CharacterContinuity[];
  assets: AssetContinuity[];
  globalPaletteAndTexture: string;
}

export interface ReferenceImagePrompt {
  assetId: string;
  category: 'character' | 'location' | 'prop' | 'vehicle' | 'key_frame';
  subject: string;
  purpose: string;
  prompt: string;
  continuityDetails: string;
  usedInShots: string[];
}

export interface ShotPrompt {
  shotId: string;
  timeRange: string;
  expectedDurationSec: number;
  voiceoverLine: string;
  scenePurpose: string;
  characterIds: string[];
  referenceAssetIds: string[];
  locationAndPeriod: string;
  shotSizeAndAngle: string;
  cameraMovementAndLens: string;
  lightingAndColour: string;
  actorActionAndExpression: string;
  continuityNotes: string;
  flowPrompt: string;
  motionPrompt?: string;
  negativePrompt: string;
  generationNotes: string;
}

export interface VoiceoverMapItem {
  voiceoverCue: string;
  shotId: string;
  approxDurationSec: number;
  continuesAcrossCut: boolean;
  note: string;
}

export interface SoundCue {
  id: string;
  timeRange: string;
  shotIds: string[];
  layer: 'ambience' | 'sfx' | 'score' | 'silence';
  description: string;
  levelGuidance: string;
  fadeNote: string;
}

export interface SoundDesignPlan {
  overview: string;
  voiceoverTreatment: string;
  licensingNote: string;
  cues: SoundCue[];
}

export interface YouTubePackaging {
  titleOptions: string[];
  description: string;
  tags: string[];
  thumbnailConcept: string;
}

export interface FlowPackage {
  globalMasterPrompt: string;
  globalNegativePrompt: string;
  timingIsEstimate: boolean;
  referenceImages: ReferenceImagePrompt[];
  shots: ShotPrompt[];
  voiceoverMap: VoiceoverMapItem[];
  generationOrder: {
    step: number;
    phase: string;
    filenames: string[];
    guidance: string;
  }[];
  soundDesign: SoundDesignPlan;
  youtubePackaging?: YouTubePackaging;
}

export type QcStatus = 'approved' | 'needs_trim' | 'needs_replacement' | 'unreviewed';

export interface UploadedClip extends MediaInfo {
  assignedShotId: string | null;
  qcStatus: QcStatus;
  qcIssue: string;
  qcNotes: string;
  trimInSec: number;
  trimOutSec: number;
  includeInEdit: boolean;
  muteClipAudio: boolean;
  orderIndex: number;
}

export type ColorGradePreset = 'none' | 'archival_warm' | 'feature_muted' | 'dramatic_contrast';

export interface ExportSettings {
  resolution: '1920x1080' | '1280x720';
  fps: 24 | 25 | 30;
  grade: ColorGradePreset;
  includeTitleCard: boolean;
  titleCardDurationSec: number;
  fadeFromBlack: boolean;
  fadeToBlack: boolean;
  voiceoverGainDb: number;
  musicGainDb: number;
  audioFadeInSec: number;
  audioFadeOutSec: number;
}

export interface RenderExport {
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

export interface ExportFileItem {
  filename: string;
  label: string;
  sizeBytes: number;
  updatedAt: string;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  audioCodec: string;
  isWebFast: boolean;
  isFullMaster: boolean;
}

export interface EpisodeProject {
  id: string;
  episodeNumber: string;
  title: string;
  seriesNotes: string;
  targetDurationMinutes: number;
  scriptText: string;
  voiceover: MediaInfo | null;
  musicTrack: MediaInfo | null;
  analysis: StoryAnalysis | null;
  continuity: ContinuityBible | null;
  flowPackage: FlowPackage | null;
  clips: UploadedClip[];
  exportSettings: ExportSettings;
  lastExport: RenderExport | null;
  createdAt: string;
  updatedAt: string;
}
