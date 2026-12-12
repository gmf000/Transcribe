import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import type {
  GranularityMode,
  ProviderId,
  QaAnswer,
  TranscriptCue,
  TranscriptDocument,
  TranscriptExtractionResult,
  TranscriptionJobState,
} from './src/types';
import { getProviderById } from './src/data/providers';

const PORT = 3000;
const MAX_UPLOAD_BYTES = 250 * 1024 * 1024; // 250 MB (supports 90-min+ MP3/M4A/WAV)
const INLINE_GEMINI_LIMIT_BYTES = 15 * 1024 * 1024; // 15 MB inline limit; larger uses Files API
const WHISPER_CHUNK_LIMIT_BYTES = 23 * 1024 * 1024; // Safe margin below 25 MB Whisper limit
const UPLOAD_ROOT = path.resolve(os.tmpdir(), 'transcribe-audio-uploads');

fs.mkdirSync(UPLOAD_ROOT, { recursive: true });

// Clean up any stale temp files on server start
try {
  for (const entry of fs.readdirSync(UPLOAD_ROOT)) {
    const fullPath = path.resolve(UPLOAD_ROOT, entry);
    if (fullPath.startsWith(UPLOAD_ROOT + path.sep)) {
      fs.rmSync(fullPath, { force: true });
    }
  }
} catch {
  // Ignore startup cleanup errors
}

const ALLOWED_EXTENSIONS = new Set([
  '.mp3',
  '.wav',
  '.m4a',
  '.mp4',
  '.ogg',
  '.oga',
  '.flac',
  '.webm',
  '.aac',
  '.opus',
  '.mpeg',
  '.mpga',
]);

const EXTENSION_TO_MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.mpeg': 'audio/mpeg',
  '.mpga': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.flac': 'audio/flac',
  '.webm': 'audio/webm',
  '.aac': 'audio/aac',
  '.opus': 'audio/opus',
};

const VALID_PROVIDERS = new Set<ProviderId>([
  'gemini-transcribe',
  'gemini-flash',
  'groq-whisper',
  'openai-whisper',
  'deepgram-nova3',
  'assemblyai-universal',
]);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Gemini API key is not configured on the server. Please check Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOAD_ROOT);
  },
  filename: (_req, file, cb) => {
    const rawExt = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(rawExt) ? rawExt : '.bin';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const isAudioMime =
      file.mimetype.startsWith('audio/') ||
      file.mimetype === 'video/mp4' ||
      file.mimetype === 'video/webm' ||
      file.mimetype === 'application/octet-stream';
    if (ALLOWED_EXTENSIONS.has(ext) || isAudioMime) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported audio file format (${ext || file.mimetype}).`));
    }
  },
});

interface JobRecord {
  state: TranscriptionJobState;
  createdAtMs: number;
}

const jobs = new Map<string, JobRecord>();

function updateJob(jobId: string, patch: Partial<TranscriptionJobState>) {
  const rec = jobs.get(jobId);
  if (!rec) return;
  rec.state = { ...rec.state, ...patch };
}

// Periodically expire completed jobs older than 2 hours
setInterval(() => {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [id, rec] of jobs.entries()) {
    if (rec.createdAtMs < cutoff) {
      jobs.delete(id);
    }
  }
}, 15 * 60 * 1000).unref();

function safeUnlink(filePath: string) {
  const resolved = path.resolve(filePath);
  if (resolved.startsWith(UPLOAD_ROOT + path.sep)) {
    fs.rm(resolved, { force: true }, () => {});
  }
}

function resolveMimeType(filePath: string, providedMime?: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (EXTENSION_TO_MIME[ext]) return EXTENSION_TO_MIME[ext];
  if (providedMime && providedMime.startsWith('audio/')) return providedMime;
  if (providedMime === 'video/mp4') return 'audio/mp4';
  if (providedMime === 'video/webm') return 'audio/webm';
  return 'audio/mpeg';
}

function formatHms(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hh = String(Math.floor(s / 3600)).padStart(2, '0');
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function parseTimestamp(raw: string): number {
  const clean = raw.trim().replace(',', '.');
  const parts = clean.split(':').map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function normalizeCues(rawCues: Omit<TranscriptCue, 'id'>[], durationHintSec: number): TranscriptCue[] {
  const filtered = rawCues
    .map((c) => ({
      startSec: Math.max(0, Number.isFinite(c.startSec) ? c.startSec : 0),
      endSec: Math.max(0, Number.isFinite(c.endSec) ? c.endSec : 0),
      speaker: c.speaker?.trim() || undefined,
      text: (c.text || '').replace(/\s+/g, ' ').trim(),
    }))
    .filter((c) => c.text.length > 0)
    .sort((a, b) => a.startSec - b.startSec);

  const result: TranscriptCue[] = [];
  for (let i = 0; i < filtered.length; i++) {
    const cur = filtered[i];
    const nextStart = filtered[i + 1]?.startSec;
    let endSec = cur.endSec;
    if (endSec <= cur.startSec) {
      const estDuration = Math.max(1.8, Math.min(12, cur.text.split(' ').length * 0.42));
      endSec = nextStart && nextStart > cur.startSec ? Math.min(nextStart, cur.startSec + estDuration) : cur.startSec + estDuration;
    }
    if (durationHintSec > 0 && endSec > durationHintSec + 2) {
      endSec = Math.max(cur.startSec + 0.5, durationHintSec);
    }
    result.push({
      id: i + 1,
      startSec: Number(cur.startSec.toFixed(2)),
      endSec: Number(endSec.toFixed(2)),
      speaker: cur.speaker,
      text: cur.text,
    });
  }
  return result;
}

function parseTimestampedTextToCues(
  text: string,
  windowStartSec: number,
  windowEndSec: number
): Omit<TranscriptCue, 'id'>[] {
  const lines = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const cues: Omit<TranscriptCue, 'id'>[] = [];
  const rangeRegex =
    /^\[?(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?)\s*(?:-|-->|to|–)\s*(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?)\]?\s*(.+)$/i;
  const singleTsRegex = /^\[?(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?)\]?\s+(.+)$/;

  for (const line of lines) {
    let startSec: number | null = null;
    let endSec: number | null = null;
    let remainder = '';

    const rangeMatch = line.match(rangeRegex);
    if (rangeMatch) {
      startSec = parseTimestamp(rangeMatch[1]);
      endSec = parseTimestamp(rangeMatch[2]);
      remainder = rangeMatch[3].trim();
    } else {
      const singleMatch = line.match(singleTsRegex);
      if (singleMatch) {
        startSec = parseTimestamp(singleMatch[1]);
        endSec = 0;
        remainder = singleMatch[2].trim();
      }
    }

    if (startSec !== null && remainder) {
      // If model output relative timestamps inside a shifted window, offset them cleanly
      if (windowStartSec > 0 && startSec < windowStartSec - 30) {
        startSec += windowStartSec;
        if (endSec && endSec > 0) endSec += windowStartSec;
      }

      let speaker: string | undefined;
      let content = remainder;
      const speakerMatch = remainder.match(/^([A-Z][A-Za-z0-9 .'-]{1,28}):\s+(.+)$/);
      if (speakerMatch) {
        speaker = speakerMatch[1].trim();
        content = speakerMatch[2].trim();
      }

      cues.push({
        startSec,
        endSec: endSec ?? 0,
        speaker,
        text: content,
      });
    }
  }

  // Fallback if dedicated transcription model returned clean prose without timestamps
  if (cues.length === 0 && text.trim().length > 0) {
    const sentences = text
      .replace(/\s+/g, ' ')
      .trim()
      .split(/(?<=[.!?])\s+/)
      .filter(Boolean);
    const totalWords = sentences.reduce((sum, s) => sum + s.split(' ').length, 0) || 1;
    const span = Math.max(sentences.length * 4, windowEndSec - windowStartSec);
    let cursor = windowStartSec;

    for (const sentence of sentences) {
      const words = sentence.split(' ').length;
      const dur = Math.max(1.5, (words / totalWords) * span);
      cues.push({
        startSec: cursor,
        endSec: cursor + dur,
        text: sentence.trim(),
      });
      cursor += dur;
    }
  }

  return cues;
}

// Split large WAV or MP3 files into <= 23MB chunks for Groq / OpenAI Whisper APIs
interface AudioChunk {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  offsetSec: number;
}

function splitAudioBufferForWhisper(
  fileBuffer: Buffer,
  originalName: string,
  mimeType: string,
  totalDurationSec: number
): AudioChunk[] {
  if (fileBuffer.length <= WHISPER_CHUNK_LIMIT_BYTES) {
    return [{ buffer: fileBuffer, filename: originalName, mimeType, offsetSec: 0 }];
  }

  const ext = path.extname(originalName).toLowerCase();

  // Exact PCM chunking for standard RIFF WAV files
  if (ext === '.wav' && fileBuffer.toString('ascii', 0, 4) === 'RIFF') {
    const byteRate = fileBuffer.readUInt32LE(28);
    const blockAlign = fileBuffer.readUInt16LE(32) || 2;
    let dataOffset = 12;
    let dataSize = 0;
    while (dataOffset + 8 <= fileBuffer.length) {
      const chunkId = fileBuffer.toString('ascii', dataOffset, dataOffset + 4);
      const chunkSize = fileBuffer.readUInt32LE(dataOffset + 4);
      if (chunkId === 'data') {
        dataOffset += 8;
        dataSize = Math.min(chunkSize, fileBuffer.length - dataOffset);
        break;
      }
      dataOffset += 8 + chunkSize;
    }

    if (dataSize > 0 && byteRate > 0) {
      const headerTemplate = Buffer.from(fileBuffer.subarray(0, dataOffset));
      const maxDataPerChunk =
        Math.floor((WHISPER_CHUNK_LIMIT_BYTES - headerTemplate.length) / blockAlign) * blockAlign;
      const chunks: AudioChunk[] = [];
      let pos = 0;
      let idx = 0;

      while (pos < dataSize) {
        const len = Math.min(maxDataPerChunk, dataSize - pos);
        const header = Buffer.from(headerTemplate);
        header.writeUInt32LE(header.length - 8 + len, 4);
        header.writeUInt32LE(len, header.length - 4);
        const chunkBuf = Buffer.concat([header, fileBuffer.subarray(dataOffset + pos, dataOffset + pos + len)]);
        chunks.push({
          buffer: chunkBuf,
          filename: `chunk_${idx + 1}.wav`,
          mimeType: 'audio/wav',
          offsetSec: pos / byteRate,
        });
        pos += len;
        idx++;
      }
      return chunks;
    }
  }

  // Frame-aligned chunking for MP3 files
  if (ext === '.mp3' || mimeType === 'audio/mpeg') {
    const chunks: AudioChunk[] = [];
    let pos = 0;
    let idx = 0;
    const totalLen = fileBuffer.length;

    while (pos < totalLen) {
      let end = Math.min(totalLen, pos + WHISPER_CHUNK_LIMIT_BYTES);
      if (end < totalLen) {
        // Walk backwards slightly to find an MP3 frame sync header (0xFF followed by 0xE0 mask)
        for (let scan = end - 1; scan > Math.max(pos + 1024, end - 65536); scan--) {
          if (fileBuffer[scan] === 0xff && (fileBuffer[scan + 1] & 0xe0) === 0xe0) {
            end = scan;
            break;
          }
        }
      }
      const offsetSec = totalDurationSec > 0 ? (pos / totalLen) * totalDurationSec : 0;
      chunks.push({
        buffer: fileBuffer.subarray(pos, end),
        filename: `chunk_${idx + 1}.mp3`,
        mimeType: 'audio/mpeg',
        offsetSec,
      });
      pos = end;
      idx++;
    }
    return chunks;
  }

  throw new Error(
    `This file is ${(fileBuffer.length / (1024 * 1024)).toFixed(
      1
    )} MB, which exceeds the 25 MB upload limit for Whisper APIs on ${ext || 'this format'}. Convert to MP3/WAV for automatic chunking, or choose Gemini, Deepgram, or AssemblyAI (up to 250 MB).`
  );
}

interface TranscriptionParams {
  jobId: string;
  filePath: string;
  originalName: string;
  fileSizeBytes: number;
  mimeType: string;
  durationSec: number;
  providerId: ProviderId;
  providerApiKey?: string;
  language: string;
  contextNotes: string;
  keyTerms: string[];
  diarize: boolean;
  granularity: GranularityMode;
}

async function transcribeWithGemini(params: TranscriptionParams): Promise<{
  cues: TranscriptCue[];
  detectedLanguage: string;
}> {
  const ai = getGeminiClient();
  const isDedicatedTranscribe = params.providerId === 'gemini-transcribe';
  const model = isDedicatedTranscribe ? 'gemini-3.5-transcribe' : 'gemini-4-hydrogen';

  let uploadedFileName: string | undefined;
  let audioPart: { inlineData: { mimeType: string; data: string } } | { fileData: { fileUri: string; mimeType: string } };

  try {
    if (params.fileSizeBytes <= INLINE_GEMINI_LIMIT_BYTES) {
      updateJob(params.jobId, {
        stage: 'Preparing audio for Gemini',
        progress: 18,
      });
      const base64 = fs.readFileSync(params.filePath).toString('base64');
      audioPart = {
        inlineData: {
          mimeType: params.mimeType,
          data: base64,
        },
      };
    } else {
      updateJob(params.jobId, {
        stage: 'Uploading long audio to Gemini Files API',
        progress: 14,
        detail: `${(params.fileSizeBytes / (1024 * 1024)).toFixed(1)} MB file`,
      });
      const uploaded = await ai.files.upload({
        file: params.filePath,
        config: {
          mimeType: params.mimeType,
          displayName: params.originalName.slice(0, 120),
        },
      });
      uploadedFileName = uploaded.name;

      let fileState = uploaded.state;
      let fileUri = uploaded.uri;
      let polls = 0;
      while (fileState === 'PROCESSING' && polls < 60 && uploadedFileName) {
        updateJob(params.jobId, {
          stage: 'Processing uploaded audio file',
          progress: Math.min(28, 16 + polls),
        });
        await new Promise((r) => setTimeout(r, 2000));
        const info = await ai.files.get({ name: uploadedFileName });
        fileState = info.state;
        fileUri = info.uri;
        polls++;
      }

      if (fileState === 'FAILED' || !fileUri) {
        throw new Error('Gemini Files API could not process this audio format.');
      }

      audioPart = {
        fileData: {
          fileUri,
          mimeType: params.mimeType,
        },
      };
    }

    const windowSec = 900; // 15-minute windows keep long 90-min transcripts super accurate
    const effectiveDuration = params.durationSec > 0 ? params.durationSec : 0;
    const windows: { start: number; end: number }[] = [];

    if (effectiveDuration > windowSec + 120) {
      for (let start = 0; start < effectiveDuration; start += windowSec) {
        windows.push({ start, end: Math.min(effectiveDuration, start + windowSec) });
      }
    } else {
      windows.push({ start: 0, end: effectiveDuration });
    }

    const allRawCues: Omit<TranscriptCue, 'id'>[] = [];
    let detectedLanguage = params.language && params.language !== 'auto' ? params.language : 'English';

    const contextBlock = [
      params.contextNotes ? `Context: ${params.contextNotes}` : '',
      params.keyTerms.length > 0
        ? `Key terms / spellings: ${params.keyTerms.join(', ')}`
        : '',
      params.language && params.language !== 'auto'
        ? `Primary spoken language: ${params.language}.`
        : 'Detect the spoken language automatically.',
    ]
      .filter(Boolean)
      .join('\n');

    const granularityRule =
      params.granularity === 'subtitle'
        ? 'Split into crisp subtitle-sized cues (typically 4 to 8 seconds or 1–2 short sentences per cue, suitable for .SRT subtitles).'
        : 'Split by natural speaker turns or complete sentences/utterances.';

    const speakerRule = params.diarize
      ? 'Identify distinct speakers consistently (e.g., "Speaker 1", "Speaker 2", or by name if known from context).'
      : 'Leave speaker blank unless a clear role change occurs.';

    for (let wIdx = 0; wIdx < windows.length; wIdx++) {
      const win = windows[wIdx];
      const pctStart = 30 + Math.round((wIdx / windows.length) * 60);
      updateJob(params.jobId, {
        stage:
          windows.length > 1
            ? `Transcribing segment ${wIdx + 1} of ${windows.length}`
            : `Transcribing audio with ${isDedicatedTranscribe ? 'Gemini 3.5 Transcribe' : 'Gemini 4 Flash'}`,
        progress: pctStart,
        detail:
          windows.length > 1 ? `${formatHms(win.start)} – ${formatHms(win.end)}` : undefined,
      });

      const windowInstruction =
        windows.length > 1
          ? `Transcribe ONLY the audio between ${formatHms(win.start)} and ${formatHms(
              win.end
            )} using absolute timestamps from the start of the entire recording (00:00:00). Do not skip any spoken content in this window.`
          : 'Transcribe the entire audio recording from start to finish without omitting any spoken content.';

      if (isDedicatedTranscribe) {
        const prompt = [
          'Provide an accurate, context-aware, timestamped transcription of this audio.',
          windowInstruction,
          granularityRule,
          speakerRule,
          contextBlock,
          'Format EVERY line strictly as: [HH:MM:SS - HH:MM:SS] Speaker: spoken text',
          'Do not add markdown headers, commentary, or introductory text.',
        ]
          .filter(Boolean)
          .join('\n\n');

        const response = await ai.models.generateContent({
          model,
          contents: { parts: [audioPart, { text: prompt }] },
        });

        const textOut = response.text ?? '';
        const parsed = parseTimestampedTextToCues(
          textOut,
          win.start,
          win.end > 0 ? win.end : Math.max(60, params.durationSec)
        );
        allRawCues.push(...parsed);
      } else {
        const prompt = [
          'Transcribe this audio accurately with attention to context, proper nouns, and exact timestamps.',
          windowInstruction,
          granularityRule,
          speakerRule,
          contextBlock,
          'Return valid JSON matching the schema. Every cue must have accurate startSec and endSec in seconds from 0.',
        ]
          .filter(Boolean)
          .join('\n\n');

        const response = await ai.models.generateContent({
          model,
          contents: { parts: [audioPart, { text: prompt }] },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                detectedLanguage: {
                  type: Type.STRING,
                  description: 'Primary spoken language detected in the audio.',
                },
                cues: {
                  type: Type.ARRAY,
                  description: 'Chronological timestamped transcript cues.',
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      startSec: {
                        type: Type.NUMBER,
                        description: 'Cue start timestamp in seconds from beginning of audio.',
                      },
                      endSec: {
                        type: Type.NUMBER,
                        description: 'Cue end timestamp in seconds from beginning of audio.',
                      },
                      speaker: {
                        type: Type.STRING,
                        description: 'Speaker name or consistent speaker label.',
                      },
                      text: {
                        type: Type.STRING,
                        description: 'Verbatim context-corrected transcript text for this cue.',
                      },
                    },
                    required: ['startSec', 'endSec', 'text'],
                  },
                },
              },
              required: ['cues'],
            },
          },
        });

        const rawJson = (response.text ?? '{}').trim();
        try {
          const parsed = JSON.parse(rawJson) as {
            detectedLanguage?: string;
            cues?: { startSec: number; endSec: number; speaker?: string; text: string }[];
          };
          if (parsed.detectedLanguage) {
            detectedLanguage = parsed.detectedLanguage;
          }
          if (Array.isArray(parsed.cues)) {
            for (const c of parsed.cues) {
              let s = Number(c.startSec) || 0;
              let e = Number(c.endSec) || 0;
              if (win.start > 0 && s < win.start - 30) {
                s += win.start;
                if (e > 0) e += win.start;
              }
              allRawCues.push({
                startSec: s,
                endSec: e,
                speaker: c.speaker,
                text: c.text,
              });
            }
          }
        } catch {
          const fallback = parseTimestampedTextToCues(
            rawJson,
            win.start,
            win.end > 0 ? win.end : Math.max(60, params.durationSec)
          );
          allRawCues.push(...fallback);
        }
      }
    }

    const cues = normalizeCues(allRawCues, params.durationSec);
    if (cues.length === 0) {
      throw new Error('No speech could be transcribed from this audio file.');
    }

    return { cues, detectedLanguage };
  } finally {
    if (uploadedFileName) {
      ai.files.delete({ name: uploadedFileName }).catch(() => {});
    }
  }
}

async function transcribeWithOpenAICompatibleWhisper(
  params: TranscriptionParams,
  endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions' | 'https://api.openai.com/openai/v1/audio/transcriptions',
  modelName: string
): Promise<{ cues: TranscriptCue[]; detectedLanguage: string }> {
  const apiKey = params.providerApiKey?.trim();
  if (!apiKey) {
    throw new Error('An API key is required for the selected transcription service.');
  }

  updateJob(params.jobId, { stage: 'Preparing audio for Whisper API', progress: 15 });
  const fileBuffer = fs.readFileSync(params.filePath);
  const chunks = splitAudioBufferForWhisper(
    fileBuffer,
    params.originalName,
    params.mimeType,
    params.durationSec
  );

  // Whisper prompt parameter accepts up to ~224 tokens; combine key terms + concise context
  const promptParts = [params.contextNotes.slice(0, 320), params.keyTerms.join(', ')].filter(Boolean);
  const whisperPrompt = promptParts.join(' — ').slice(0, 800);

  const allRawCues: Omit<TranscriptCue, 'id'>[] = [];
  let detectedLanguage = params.language !== 'auto' ? params.language : 'English';

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    updateJob(params.jobId, {
      stage:
        chunks.length > 1
          ? `Transcribing chunk ${i + 1} of ${chunks.length} (${modelName})`
          : `Transcribing audio with ${modelName}`,
      progress: 20 + Math.round((i / chunks.length) * 70),
    });

    const formData = new FormData();
    const blob = new Blob([new Uint8Array(chunk.buffer)], { type: chunk.mimeType });
    formData.append('file', blob, chunk.filename);
    formData.append('model', modelName);
    formData.append('response_format', 'verbose_json');
    formData.append('timestamp_granularities[]', 'segment');
    if (whisperPrompt) {
      formData.append('prompt', whisperPrompt);
    }
    if (params.language && params.language !== 'auto') {
      formData.append('language', params.language.slice(0, 2).toLowerCase());
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: formData,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `Provider returned HTTP ${res.status}: ${errText.slice(0, 260) || res.statusText}`
      );
    }

    const json = (await res.json()) as {
      language?: string;
      text?: string;
      segments?: { start: number; end: number; text: string }[];
    };

    if (json.language) detectedLanguage = json.language;

    if (Array.isArray(json.segments) && json.segments.length > 0) {
      for (const seg of json.segments) {
        allRawCues.push({
          startSec: (Number(seg.start) || 0) + chunk.offsetSec,
          endSec: (Number(seg.end) || 0) + chunk.offsetSec,
          text: seg.text || '',
        });
      }
    } else if (json.text) {
      allRawCues.push({
        startSec: chunk.offsetSec,
        endSec: chunk.offsetSec + 10,
        text: json.text,
      });
    }
  }

  return {
    cues: normalizeCues(allRawCues, params.durationSec),
    detectedLanguage,
  };
}

async function transcribeWithDeepgram(params: TranscriptionParams): Promise<{
  cues: TranscriptCue[];
  detectedLanguage: string;
}> {
  const apiKey = params.providerApiKey?.trim();
  if (!apiKey) {
    throw new Error('A Deepgram API key is required.');
  }

  updateJob(params.jobId, {
    stage: 'Streaming audio to Deepgram Nova-3',
    progress: 25,
  });

  const url = new URL('https://api.deepgram.com/v1/listen');
  url.searchParams.set('model', 'nova-3');
  url.searchParams.set('smart_format', 'true');
  url.searchParams.set('punctuate', 'true');
  url.searchParams.set('utterances', 'true');
  if (params.diarize) url.searchParams.set('diarize', 'true');
  if (params.language && params.language !== 'auto') {
    url.searchParams.set('language', params.language.slice(0, 2).toLowerCase());
  } else {
    url.searchParams.set('detect_language', 'true');
  }

  for (const term of params.keyTerms.slice(0, 25)) {
    url.searchParams.append('keyterm', term);
  }

  const audioBuffer = fs.readFileSync(params.filePath);
  const res = await fetch(url.toString(), {
    method: 'POST',
    headers: {
      Authorization: `Token ${apiKey}`,
      'Content-Type': params.mimeType,
    },
    body: new Uint8Array(audioBuffer),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `Deepgram returned HTTP ${res.status}: ${errText.slice(0, 260) || res.statusText}`
    );
  }

  updateJob(params.jobId, { stage: 'Parsing Deepgram timestamps', progress: 85 });

  const json = (await res.json()) as {
    results?: {
      utterances?: { start: number; end: number; speaker?: number; transcript: string }[];
      channels?: {
        detected_language?: string;
        alternatives?: {
          transcript?: string;
          words?: { start: number; end: number; punctuated_word?: string; word: string; speaker?: number }[];
        }[];
      }[];
    };
  };

  const detectedLanguage =
    json.results?.channels?.[0]?.detected_language ||
    (params.language !== 'auto' ? params.language : 'English');

  const rawCues: Omit<TranscriptCue, 'id'>[] = [];
  const utterances = json.results?.utterances;
  if (Array.isArray(utterances) && utterances.length > 0) {
    for (const u of utterances) {
      rawCues.push({
        startSec: u.start,
        endSec: u.end,
        speaker: u.speaker !== undefined ? `Speaker ${u.speaker + 1}` : undefined,
        text: u.transcript,
      });
    }
  } else {
    const alt = json.results?.channels?.[0]?.alternatives?.[0];
    if (alt?.transcript) {
      rawCues.push({
        startSec: 0,
        endSec: params.durationSec || 10,
        text: alt.transcript,
      });
    }
  }

  return {
    cues: normalizeCues(rawCues, params.durationSec),
    detectedLanguage,
  };
}

async function transcribeWithAssemblyAI(params: TranscriptionParams): Promise<{
  cues: TranscriptCue[];
  detectedLanguage: string;
}> {
  const apiKey = params.providerApiKey?.trim();
  if (!apiKey) {
    throw new Error('An AssemblyAI API key is required.');
  }

  updateJob(params.jobId, {
    stage: 'Uploading audio to AssemblyAI',
    progress: 18,
  });

  const audioBuffer = fs.readFileSync(params.filePath);
  const uploadRes = await fetch('https://api.assemblyai.com/v2/upload', {
    method: 'POST',
    headers: {
      Authorization: apiKey,
      'Content-Type': 'application/octet-stream',
    },
    body: new Uint8Array(audioBuffer),
  });

  if (!uploadRes.ok) {
    const errText = await uploadRes.text().catch(() => '');
    throw new Error(
      `AssemblyAI upload failed (HTTP ${uploadRes.status}): ${errText.slice(0, 240)}`
    );
  }

  const { upload_url } = (await uploadRes.json()) as { upload_url: string };

  updateJob(params.jobId, {
    stage: 'Starting AssemblyAI transcription job',
    progress: 30,
  });

  const payload: Record<string, unknown> = {
    audio_url: upload_url,
    speaker_labels: params.diarize,
    punctuate: true,
    format_text: true,
  };

  if (params.keyTerms.length > 0) {
    payload.word_boost = params.keyTerms.slice(0, 100);
    payload.boost_param = 'high';
  }
  if (params.language && params.language !== 'auto') {
    payload.language_code = params.language.slice(0, 2).toLowerCase();
  } else {
    payload.language_detection = true;
  }

  const createRes = await fetch('https://api.assemblyai.com/v2/transcript', {
    method: 'POST',
    headers: {
      Authorization: apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '');
    throw new Error(
      `AssemblyAI job creation failed (HTTP ${createRes.status}): ${errText.slice(0, 240)}`
    );
  }

  const created = (await createRes.json()) as { id: string };
  const transcriptId = created.id;

  let status = 'queued';
  let transcriptData: {
    status: string;
    error?: string;
    language_code?: string;
    text?: string;
    utterances?: { start: number; end: number; speaker: string; text: string }[];
  } = { status: 'queued' };

  for (let attempt = 0; attempt < 240; attempt++) {
    await new Promise((r) => setTimeout(r, 3000));
    const pollRes = await fetch(`https://api.assemblyai.com/v2/transcript/${transcriptId}`, {
      headers: { Authorization: apiKey },
    });
    if (!pollRes.ok) {
      throw new Error(`AssemblyAI polling error (HTTP ${pollRes.status}).`);
    }
    transcriptData = (await pollRes.json()) as typeof transcriptData;
    status = transcriptData.status;
    updateJob(params.jobId, {
      stage:
        status === 'queued'
          ? 'Waiting in AssemblyAI queue'
          : 'Transcribing with AssemblyAI Universal-2',
      progress: Math.min(88, 35 + Math.round(attempt * 1.5)),
    });
    if (status === 'completed' || status === 'error') break;
  }

  if (status !== 'completed') {
    throw new Error(transcriptData.error || 'AssemblyAI transcription did not complete in time.');
  }

  const rawCues: Omit<TranscriptCue, 'id'>[] = [];
  if (Array.isArray(transcriptData.utterances) && transcriptData.utterances.length > 0) {
    for (const u of transcriptData.utterances) {
      rawCues.push({
        startSec: u.start / 1000,
        endSec: u.end / 1000,
        speaker: `Speaker ${u.speaker}`,
        text: u.text,
      });
    }
  } else {
    const sentencesRes = await fetch(
      `https://api.assemblyai.com/v2/transcript/${transcriptId}/sentences`,
      { headers: { Authorization: apiKey } }
    );
    if (sentencesRes.ok) {
      const sJson = (await sentencesRes.json()) as {
        sentences?: { start: number; end: number; speaker?: string; text: string }[];
      };
      for (const s of sJson.sentences || []) {
        rawCues.push({
          startSec: s.start / 1000,
          endSec: s.end / 1000,
          speaker: s.speaker ? `Speaker ${s.speaker}` : undefined,
          text: s.text,
        });
      }
    } else if (transcriptData.text) {
      rawCues.push({
        startSec: 0,
        endSec: params.durationSec || 10,
        text: transcriptData.text,
      });
    }
  }

  return {
    cues: normalizeCues(rawCues, params.durationSec),
    detectedLanguage: transcriptData.language_code || 'English',
  };
}

async function runTranscriptionJob(params: TranscriptionParams) {
  try {
    updateJob(params.jobId, {
      status: 'processing',
      stage: 'Starting transcription pipeline',
      progress: 8,
    });

    let result: { cues: TranscriptCue[]; detectedLanguage: string };

    switch (params.providerId) {
      case 'gemini-transcribe':
      case 'gemini-flash':
        result = await transcribeWithGemini(params);
        break;
      case 'groq-whisper':
        result = await transcribeWithOpenAICompatibleWhisper(
          params,
          'https://api.groq.com/openai/v1/audio/transcriptions',
          'whisper-large-v3-turbo'
        );
        break;
      case 'openai-whisper':
        result = await transcribeWithOpenAICompatibleWhisper(
          params,
          'https://api.openai.com/openai/v1/audio/transcriptions',
          'whisper-1'
        );
        break;
      case 'deepgram-nova3':
        result = await transcribeWithDeepgram(params);
        break;
      case 'assemblyai-universal':
        result = await transcribeWithAssemblyAI(params);
        break;
      default:
        throw new Error('Unsupported transcription service selected.');
    }

    const providerMeta = getProviderById(params.providerId);
    const speakers = Array.from(
      new Set(result.cues.map((c) => c.speaker).filter((s): s is string => Boolean(s)))
    );
    const wordCount = result.cues.reduce(
      (sum, c) => sum + c.text.split(/\s+/).filter(Boolean).length,
      0
    );
    const inferredDuration =
      params.durationSec > 0
        ? params.durationSec
        : result.cues[result.cues.length - 1]?.endSec ?? 0;

    const cleanTitle = params.originalName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();

    const doc: TranscriptDocument = {
      id: params.jobId,
      title: cleanTitle || 'Untitled Transcription',
      fileName: params.originalName,
      fileSizeBytes: params.fileSizeBytes,
      durationSec: inferredDuration,
      providerId: params.providerId,
      providerName: providerMeta?.name ?? params.providerId,
      language: result.detectedLanguage,
      contextNotes: params.contextNotes,
      keyTerms: params.keyTerms,
      createdAt: new Date().toISOString(),
      cues: result.cues,
      speakers,
      wordCount,
    };

    updateJob(params.jobId, {
      status: 'completed',
      stage: 'Transcription complete',
      progress: 100,
      detail: `${doc.cues.length} timestamped cues · ${doc.wordCount.toLocaleString()} words`,
      document: doc,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Transcription failed unexpectedly.';
    updateJob(params.jobId, {
      status: 'failed',
      stage: 'Transcription failed',
      error: message,
    });
  } finally {
    safeUnlink(params.filePath);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, geminiConfigured: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post('/api/transcribe', (req, res) => {
    upload.single('audio')(req, res, (uploadErr) => {
      if (uploadErr) {
        const message =
          uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE'
            ? 'File exceeds the 250 MB upload limit.'
            : uploadErr instanceof Error
              ? uploadErr.message
              : 'Audio upload failed.';
        res.status(400).json({ error: message });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please upload an audio file first.' });
        return;
      }

      const providerId = String(req.body?.providerId || '') as ProviderId;
      if (!VALID_PROVIDERS.has(providerId)) {
        safeUnlink(file.path);
        res.status(400).json({ error: 'Invalid transcription service selected.' });
        return;
      }

      const providerMeta = getProviderById(providerId);
      const headerApiKey = req.header('x-provider-api-key') || '';
      const providerApiKey = headerApiKey.trim();

      if (providerMeta?.requiresApiKey && !providerApiKey) {
        safeUnlink(file.path);
        res
          .status(400)
          .json({ error: `${providerMeta.apiKeyLabel || 'API key'} is required for ${providerMeta.name}.` });
        return;
      }

      const durationRaw = Number(req.body?.durationSec);
      const durationSec = Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : 0;
      const language = String(req.body?.language || 'auto').slice(0, 32);
      const contextNotes = String(req.body?.contextNotes || '').slice(0, 4000);
      const keyTermsRaw = String(req.body?.keyTerms || '').slice(0, 3000);
      const keyTerms = keyTermsRaw
        .split(/[,\n]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 100);
      const diarize = String(req.body?.diarize ?? 'true') === 'true';
      const granularity: GranularityMode =
        req.body?.granularity === 'utterance' ? 'utterance' : 'subtitle';

      const jobId = crypto.randomUUID();
      const initialState: TranscriptionJobState = {
        jobId,
        status: 'queued',
        stage: 'Audio received',
        progress: 5,
      };
      jobs.set(jobId, { state: initialState, createdAtMs: Date.now() });

      // Launch asynchronous transcription so large 90-min files never hit request timeouts
      void runTranscriptionJob({
        jobId,
        filePath: file.path,
        originalName: file.originalname || 'audio.mp3',
        fileSizeBytes: file.size,
        mimeType: resolveMimeType(file.path, file.mimetype),
        durationSec,
        providerId,
        providerApiKey: providerMeta?.requiresApiKey ? providerApiKey : undefined,
        language,
        contextNotes,
        keyTerms,
        diarize,
        granularity,
      });

      res.status(202).json(initialState);
    });
  });

  app.get('/api/jobs/:jobId', (req, res) => {
    const { jobId } = req.params;
    if (!UUID_REGEX.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const rec = jobs.get(jobId);
    if (!rec) {
      res.status(404).json({ error: 'Transcription job not found or expired.' });
      return;
    }
    res.json(rec.state);
  });

  app.post('/api/extract', async (req, res) => {
    try {
      const cues = req.body?.cues as TranscriptCue[] | undefined;
      const focusInstructions = String(req.body?.focusInstructions || '').slice(0, 2000);
      const title = String(req.body?.title || 'Transcript').slice(0, 200);

      if (!Array.isArray(cues) || cues.length === 0) {
        res.status(400).json({ error: 'A non-empty transcript is required for extraction.' });
        return;
      }

      const transcriptText = cues
        .slice(0, 6000)
        .map(
          (c) =>
            `[${formatHms(c.startSec)} | ${Math.round(c.startSec)}s]${
              c.speaker ? ` ${c.speaker}:` : ''
            } ${String(c.text || '').slice(0, 1200)}`
        )
        .join('\n');

      const ai = getGeminiClient();
      const prompt = [
        `Analyze the following timestamped transcript ("${title}") and extract structured data.`,
        focusInstructions
          ? `Extraction instructions: ${focusInstructions}`
          : 'Extract a concise summary, key items or records mentioned, category counts, chronological sections, and named entities with timestamps.',
        'Rules:',
        '- Choose concise, descriptive column labels (itemLabel, categoryLabel, detailsLabel) matching the extracted items.',
        '- Only include items, entities, and facts explicitly supported by the transcript. Never invent information.',
        '- Include the exact timestampSec (in seconds) where each item, section, or entity appears.',
        '- Compute categoryBreakdown counts accurately from the extracted items.',
        '',
        'TRANSCRIPT:',
        transcriptText,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              itemLabel: { type: Type.STRING },
              categoryLabel: { type: Type.STRING },
              detailsLabel: { type: Type.STRING },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    category: { type: Type.STRING },
                    details: { type: Type.STRING },
                    timestampSec: { type: Type.NUMBER },
                    quote: { type: Type.STRING },
                  },
                  required: ['label', 'category', 'details', 'timestampSec', 'quote'],
                },
              },
              categoryBreakdown: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    category: { type: Type.STRING },
                    count: { type: Type.INTEGER },
                  },
                  required: ['category', 'count'],
                },
              },
              sections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    speaker: { type: Type.STRING },
                    startSec: { type: Type.NUMBER },
                    summary: { type: Type.STRING },
                  },
                  required: ['title', 'speaker', 'startSec', 'summary'],
                },
              },
              entities: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    role: { type: Type.STRING },
                    timestampSec: { type: Type.NUMBER },
                  },
                  required: ['name', 'role', 'timestampSec'],
                },
              },
            },
            required: [
              'summary',
              'itemLabel',
              'categoryLabel',
              'detailsLabel',
              'items',
              'categoryBreakdown',
              'sections',
              'entities',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Omit<
        TranscriptExtractionResult,
        'extractedAt'
      >;
      const result: TranscriptExtractionResult = {
        ...parsed,
        extractedAt: new Date().toISOString(),
      };
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Structured extraction failed.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/ask', async (req, res) => {
    try {
      const cues = req.body?.cues as TranscriptCue[] | undefined;
      const question = String(req.body?.question || '').trim().slice(0, 1000);
      if (!Array.isArray(cues) || cues.length === 0) {
        res.status(400).json({ error: 'Transcript cues are required.' });
        return;
      }
      if (!question) {
        res.status(400).json({ error: 'Please enter a question.' });
        return;
      }

      const transcriptText = cues
        .slice(0, 6000)
        .map(
          (c) =>
            `[${formatHms(c.startSec)} | ${Math.round(c.startSec)}s]${
              c.speaker ? ` ${c.speaker}:` : ''
            } ${String(c.text || '').slice(0, 1200)}`
        )
        .join('\n');

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          'Answer the user question strictly from the provided timestamped transcript. Be precise with counts, spellings, and details. Provide relevant timestamp citations in seconds.',
          `Question: ${question}`,
          '',
          'TRANSCRIPT:',
          transcriptText,
        ].join('\n'),
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              answer: { type: Type.STRING },
              citations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    timestampSec: { type: Type.NUMBER },
                    quote: { type: Type.STRING },
                  },
                  required: ['timestampSec', 'quote'],
                },
              },
            },
            required: ['answer', 'citations'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        answer: string;
        citations: { timestampSec: number; quote: string }[];
      };

      const qa: QaAnswer = {
        question,
        answer: parsed.answer || 'No matching information found in the transcript.',
        citations: Array.isArray(parsed.citations) ? parsed.citations : [],
        answeredAt: new Date().toISOString(),
      };
      res.json(qa);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Question answering failed.';
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
