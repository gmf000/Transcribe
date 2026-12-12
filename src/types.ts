export type ProviderId =
  | 'gemini-transcribe'
  | 'gemini-flash'
  | 'groq-whisper'
  | 'openai-whisper'
  | 'deepgram-nova3'
  | 'assemblyai-universal';

export type GranularityMode = 'subtitle' | 'utterance';

export type ExportFormat = 'srt' | 'vtt' | 'txt' | 'json' | 'csv';

export interface ProviderMeta {
  id: ProviderId;
  name: string;
  vendor: string;
  modelLabel: string;
  requiresApiKey: boolean;
  apiKeyLabel?: string;
  apiKeyPlaceholder?: string;
  apiKeyHelpUrl?: string;
  costPerHourUsd: number | null;
  costSummary: string;
  maxDirectMb: number;
  autoChunksLargeFiles: boolean;
  supportsDiarization: boolean;
  supportsContextPrompt: boolean;
  summary: string;
  bestFor: string;
}

export interface TranscriptCue {
  id: number;
  startSec: number;
  endSec: number;
  speaker?: string;
  text: string;
}

export interface TranscriptDocument {
  id: string;
  title: string;
  fileName: string;
  fileSizeBytes: number;
  durationSec: number;
  providerId: ProviderId;
  providerName: string;
  language: string;
  contextNotes: string;
  keyTerms: string[];
  createdAt: string;
  cues: TranscriptCue[];
  speakers: string[];
  wordCount: number;
  extraction?: TranscriptExtractionResult;
}

export type JobStatus = 'queued' | 'processing' | 'completed' | 'failed';

export interface TranscriptionJobState {
  jobId: string;
  status: JobStatus;
  stage: string;
  progress: number; // 0-100
  detail?: string;
  error?: string;
  document?: TranscriptDocument;
}

export interface ExtractedItem {
  label: string;
  category: string;
  details: string;
  timestampSec: number;
  quote: string;
}

export interface CategoryBreakdownItem {
  category: string;
  count: number;
}

export interface TranscriptSection {
  title: string;
  speaker: string;
  startSec: number;
  summary: string;
}

export interface ExtractedEntity {
  name: string;
  role: string;
  timestampSec: number;
}

export interface TranscriptExtractionResult {
  summary: string;
  itemLabel: string;
  categoryLabel: string;
  detailsLabel: string;
  items: ExtractedItem[];
  categoryBreakdown: CategoryBreakdownItem[];
  sections: TranscriptSection[];
  entities: ExtractedEntity[];
  extractedAt: string;
}

export interface QaCitation {
  timestampSec: number;
  quote: string;
}

export interface QaAnswer {
  question: string;
  answer: string;
  citations: QaCitation[];
  answeredAt: string;
}
