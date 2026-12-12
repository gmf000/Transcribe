import type { ExportFormat, ProviderMeta } from '../types';

export const TRANSCRIPTION_PROVIDERS: ProviderMeta[] = [
  {
    id: 'gemini-flash',
    name: 'Gemini 4 Flash',
    vendor: 'Google',
    modelLabel: 'gemini-4-hydrogen',
    requiresApiKey: false,
    costPerHourUsd: 0,
    costSummary: 'Included · No key needed',
    maxDirectMb: 250,
    autoChunksLargeFiles: true,
    supportsDiarization: true,
    supportsContextPrompt: true,
    summary:
      'Context-aware multimodal transcription with speaker labels and structured timestamps.',
    bestFor: 'Context-heavy audio, custom vocabulary, and files up to 250 MB.',
  },
  {
    id: 'gemini-transcribe',
    name: 'Gemini 3.5 Transcribe',
    vendor: 'Google',
    modelLabel: 'gemini-3.5-transcribe',
    requiresApiKey: false,
    costPerHourUsd: 0,
    costSummary: 'Included · No key needed',
    maxDirectMb: 250,
    autoChunksLargeFiles: true,
    supportsDiarization: true,
    supportsContextPrompt: true,
    summary: 'Dedicated Google speech-to-text model for verbatim transcription.',
    bestFor: 'Verbatim transcription and files up to 250 MB.',
  },
  {
    id: 'groq-whisper',
    name: 'Groq Whisper Large v3 Turbo',
    vendor: 'Groq',
    modelLabel: 'whisper-large-v3-turbo',
    requiresApiKey: true,
    apiKeyLabel: 'Groq API Key',
    apiKeyPlaceholder: 'gsk_...',
    apiKeyHelpUrl: 'https://console.groq.com/keys',
    costPerHourUsd: 0.04,
    costSummary: '~$0.04 / hr · API key required',
    maxDirectMb: 24,
    autoChunksLargeFiles: true,
    supportsDiarization: false,
    supportsContextPrompt: true,
    summary: 'Hosted Whisper v3 Turbo. Files over 24 MB are split automatically.',
    bestFor: 'Low-cost fast transcription without speaker diarization.',
  },
  {
    id: 'assemblyai-universal',
    name: 'AssemblyAI Universal-2',
    vendor: 'AssemblyAI',
    modelLabel: 'universal-2',
    requiresApiKey: true,
    apiKeyLabel: 'AssemblyAI API Key',
    apiKeyPlaceholder: 'Enter AssemblyAI key',
    apiKeyHelpUrl: 'https://www.assemblyai.com/app/account',
    costPerHourUsd: 0.15,
    costSummary: '~$0.15 / hr · API key required',
    maxDirectMb: 250,
    autoChunksLargeFiles: false,
    supportsDiarization: true,
    supportsContextPrompt: true,
    summary: 'Asynchronous transcription with speaker diarization and vocabulary boosting.',
    bestFor: 'Long files with multiple speakers and custom key terms.',
  },
  {
    id: 'deepgram-nova3',
    name: 'Deepgram Nova-3',
    vendor: 'Deepgram',
    modelLabel: 'nova-3',
    requiresApiKey: true,
    apiKeyLabel: 'Deepgram API Key',
    apiKeyPlaceholder: 'Enter Deepgram key',
    apiKeyHelpUrl: 'https://console.deepgram.com/',
    costPerHourUsd: 0.26,
    costSummary: '~$0.26 / hr · API key required',
    maxDirectMb: 250,
    autoChunksLargeFiles: false,
    supportsDiarization: true,
    supportsContextPrompt: true,
    summary: 'Speech recognition with smart formatting, keyterm prompting, and diarization.',
    bestFor: 'Fast turnaround on large files with utterance timestamps.',
  },
  {
    id: 'openai-whisper',
    name: 'OpenAI Whisper',
    vendor: 'OpenAI',
    modelLabel: 'whisper-1',
    requiresApiKey: true,
    apiKeyLabel: 'OpenAI API Key',
    apiKeyPlaceholder: 'sk-...',
    apiKeyHelpUrl: 'https://platform.openai.com/api-keys',
    costPerHourUsd: 0.36,
    costSummary: '~$0.36 / hr · API key required',
    maxDirectMb: 24,
    autoChunksLargeFiles: true,
    supportsDiarization: false,
    supportsContextPrompt: true,
    summary: 'Whisper model with prompt-conditioned spelling hints. Auto-chunks over 24 MB.',
    bestFor: 'Multilingual audio with prompt hints.',
  },
];

export interface ExportFormatInfo {
  id: ExportFormat;
  extension: string;
  label: string;
  bestFor: string;
  mimeType: string;
}

export const EXPORT_FORMATS: ExportFormatInfo[] = [
  {
    id: 'srt',
    extension: '.srt',
    label: 'SubRip Subtitles',
    bestFor: 'Video captions',
    mimeType: 'application/x-subrip;charset=utf-8',
  },
  {
    id: 'vtt',
    extension: '.vtt',
    label: 'WebVTT Captions',
    bestFor: 'Web captions with speakers',
    mimeType: 'text/vtt;charset=utf-8',
  },
  {
    id: 'txt',
    extension: '.txt',
    label: 'Timestamped Text',
    bestFor: 'Timestamped text',
    mimeType: 'text/plain;charset=utf-8',
  },
  {
    id: 'csv',
    extension: '.csv',
    label: 'Spreadsheet CSV',
    bestFor: 'Tabular cue data',
    mimeType: 'text/csv;charset=utf-8',
  },
  {
    id: 'json',
    extension: '.json',
    label: 'Structured JSON',
    bestFor: 'Full structured data',
    mimeType: 'application/json;charset=utf-8',
  },
];

export function getProviderById(id: string): ProviderMeta | undefined {
  return TRANSCRIPTION_PROVIDERS.find((p) => p.id === id);
}
