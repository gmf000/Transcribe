import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  FileAudio,
  Loader2,
  Play,
  Terminal,
  Upload,
  X,
} from 'lucide-react';
import type {
  GranularityMode,
  ProviderId,
  TranscriptDocument,
  TranscriptionJobState,
} from '../types';
import { getProviderById } from '../data/providers';
import {
  formatBytes,
  formatDurationHuman,
  parseSrtOrVtt,
} from '../utils/formatters';
import { ServiceCombobox } from './ServiceCombobox';

interface TranscribeWorkspaceProps {
  audioFile: File | null;
  audioUrl: string | null;
  audioDurationSec: number;
  onAudioFileSelected: (file: File | null, durationSec: number) => void;
  onJobCompleted: (doc: TranscriptDocument) => void;
  onImportSubtitleDoc: (doc: TranscriptDocument) => void;
  apiKeys: Partial<Record<ProviderId, string>>;
  onApiKeyChange: (providerId: ProviderId, value: string) => void;
}

const LANGUAGES = [
  { value: 'auto', label: 'Auto-detect language' },
  { value: 'English', label: 'English' },
  { value: 'Spanish', label: 'Spanish' },
  { value: 'French', label: 'French' },
  { value: 'German', label: 'German' },
  { value: 'Portuguese', label: 'Portuguese' },
  { value: 'Italian', label: 'Italian' },
  { value: 'Japanese', label: 'Japanese' },
  { value: 'Mandarin', label: 'Mandarin Chinese' },
  { value: 'Hindi', label: 'Hindi' },
];

const YT_DLP_COMMAND =
  'yt-dlp -x --audio-format mp3 --audio-quality 5 --postprocessor-args "-ac 1" "YOUTUBE_URL"';

export function TranscribeWorkspace({
  audioFile,
  audioUrl,
  audioDurationSec,
  onAudioFileSelected,
  onJobCompleted,
  onImportSubtitleDoc,
  apiKeys,
  onApiKeyChange,
}: TranscribeWorkspaceProps) {
  const [providerId, setProviderId] = useState<ProviderId>('gemini-flash');
  const [contextNotes, setContextNotes] = useState('');
  const [keyTerms, setKeyTerms] = useState('');
  const [language, setLanguage] = useState('English');
  const [granularity, setGranularity] = useState<GranularityMode>('subtitle');
  const [diarize, setDiarize] = useState(true);

  const [isDragging, setIsDragging] = useState(false);
  const [showYoutubeGuide, setShowYoutubeGuide] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const [job, setJob] = useState<TranscriptionJobState | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);

  const audioInputRef = useRef<HTMLInputElement>(null);
  const subtitleInputRef = useRef<HTMLInputElement>(null);
  const pollTimerRef = useRef<number | null>(null);
  const elapsedTimerRef = useRef<number | null>(null);

  const selectedProvider = getProviderById(providerId);
  const isRunning = job?.status === 'queued' || job?.status === 'processing';

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
      if (elapsedTimerRef.current) window.clearInterval(elapsedTimerRef.current);
    };
  }, []);

  const inspectAndSetFile = (file: File) => {
    setFormError(null);
    if (file.size > 250 * 1024 * 1024) {
      setFormError('File exceeds the 250 MB upload limit. Try exporting as mono MP3 (64–96 kbps).');
      return;
    }

    const tempUrl = URL.createObjectURL(file);
    const probe = document.createElement('audio');
    probe.preload = 'metadata';
    probe.src = tempUrl;

    const finish = (dur: number) => {
      URL.revokeObjectURL(tempUrl);
      onAudioFileSelected(file, Number.isFinite(dur) && dur > 0 ? dur : 0);
    };

    probe.onloadedmetadata = () => finish(probe.duration);
    probe.onerror = () => finish(0);
  };

  const handleSubtitleImport = async (file: File) => {
    setFormError(null);
    const raw = await file.text();
    const cues = parseSrtOrVtt(raw);
    if (cues.length === 0) {
      setFormError('Could not find valid SRT or VTT timestamped cues in that file.');
      return;
    }
    const speakers = Array.from(
      new Set(cues.map((c) => c.speaker).filter((s): s is string => Boolean(s)))
    );
    const wordCount = cues.reduce((s, c) => s + c.text.split(/\s+/).filter(Boolean).length, 0);
    const duration = cues[cues.length - 1]?.endSec ?? 0;

    onImportSubtitleDoc({
      id: `imported-${Date.now()}`,
      title: file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '),
      fileName: file.name,
      fileSizeBytes: file.size,
      durationSec: duration,
      providerId: 'gemini-flash',
      providerName: 'Imported Subtitle File',
      language: 'English',
      contextNotes,
      keyTerms: keyTerms
        .split(/[,\n]+/)
        .map((t) => t.trim())
        .filter(Boolean),
      createdAt: new Date().toISOString(),
      cues,
      speakers,
      wordCount,
    });
  };

  const stopPolling = () => {
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (elapsedTimerRef.current) {
      window.clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
  };

  const handleStartTranscription = async () => {
    setFormError(null);

    if (!audioFile) {
      setFormError('Upload an audio file (MP3, WAV, M4A, OGG, FLAC, or WebM) first.');
      return;
    }

    const providerKey = apiKeys[providerId]?.trim() || '';
    if (selectedProvider?.requiresApiKey && !providerKey) {
      setFormError(
        `Enter your ${selectedProvider.apiKeyLabel || 'API key'} for ${selectedProvider.name}, or switch to an included Gemini model.`
      );
      return;
    }

    const formData = new FormData();
    formData.append('audio', audioFile);
    formData.append('providerId', providerId);
    formData.append('durationSec', String(audioDurationSec || 0));
    formData.append('language', language);
    formData.append('contextNotes', contextNotes);
    formData.append('keyTerms', keyTerms);
    formData.append('diarize', String(diarize));
    formData.append('granularity', granularity);

    setElapsedSec(0);
    setJob({
      jobId: 'uploading',
      status: 'processing',
      stage: 'Uploading audio file to server',
      progress: 4,
      detail: formatBytes(audioFile.size),
    });

    const startedAt = Date.now();
    elapsedTimerRef.current = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);

    try {
      const headers: Record<string, string> = {};
      if (selectedProvider?.requiresApiKey && providerKey) {
        headers['X-Provider-Api-Key'] = providerKey;
      }

      const res = await fetch('/api/transcribe', {
        method: 'POST',
        headers,
        body: formData,
      });

      const payload = (await res.json()) as TranscriptionJobState & { error?: string };
      if (!res.ok) {
        throw new Error(payload.error || `Upload failed (HTTP ${res.status}).`);
      }

      setJob(payload);

      pollTimerRef.current = window.setInterval(async () => {
        try {
          const pollRes = await fetch(`/api/jobs/${payload.jobId}`);
          if (!pollRes.ok) {
            throw new Error(`Status check failed (HTTP ${pollRes.status}).`);
          }
          const state = (await pollRes.json()) as TranscriptionJobState;
          setJob(state);

          if (state.status === 'completed' && state.document) {
            stopPolling();
            onJobCompleted(state.document);
          } else if (state.status === 'failed') {
            stopPolling();
            setFormError(state.error || 'Transcription failed.');
          }
        } catch (pollErr) {
          stopPolling();
          const msg = pollErr instanceof Error ? pollErr.message : 'Lost connection to server.';
          setFormError(msg);
          setJob(null);
        }
      }, 1500);
    } catch (err) {
      stopPolling();
      setJob(null);
      setFormError(err instanceof Error ? err.message : 'Failed to start transcription.');
    }
  };

  const handleCopyCommand = () => {
    navigator.clipboard.writeText(YT_DLP_COMMAND).then(() => {
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    });
  };

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#E5E7EB]">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#111827]">
          Transcribe
        </h1>

        <div className="flex items-center gap-3 shrink-0">
          <input
            ref={subtitleInputRef}
            type="file"
            accept=".srt,.vtt,text/plain"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleSubtitleImport(file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => subtitleInputRef.current?.click()}
            disabled={isRunning}
            className="px-3.5 py-2 text-xs font-medium text-[#374151] bg-white border border-[#D1D5DB] rounded-lg hover:bg-[#F3F4F6] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            Import .SRT / .VTT
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 mt-8 items-start">
        {/* Left Main Column: Audio + Context */}
        <div className="lg:col-span-7 space-y-8">
          {/* Audio File Upload */}
          <section>
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="text-base font-semibold text-[#111827]">Audio</h2>
              <span className="text-xs text-[#6B7280] font-mono tabular-nums">
                MP3, WAV, M4A, OGG, FLAC, WebM · Max 250 MB
              </span>
            </div>

            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.webm,.aac,.opus,.mp4"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) inspectAndSetFile(file);
                e.target.value = '';
              }}
            />

            {!audioFile ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) inspectAndSetFile(file);
                }}
                onClick={() => audioInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    audioInputRef.current?.click();
                  }
                }}
                className={`cursor-pointer rounded-xl border border-dashed p-10 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                  isDragging
                    ? 'border-[#1D4ED8] bg-[#EFF6FF]/60'
                    : 'border-[#CBD5E1] bg-white hover:border-[#94A3B8] hover:bg-[#F9FAFB]'
                }`}
              >
                <div className="w-11 h-11 mx-auto rounded-lg bg-[#F3F4F6] flex items-center justify-center text-[#374151] mb-4">
                  <Upload className="w-5 h-5" />
                </div>
                <p className="text-sm font-semibold text-[#111827]">
                  Drop audio file or click to browse
                </p>
              </div>
            ) : (
              <div className="bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
                      <FileAudio className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#111827] truncate">
                        {audioFile.name}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#6B7280] font-mono tabular-nums mt-0.5">
                        <span>{formatBytes(audioFile.size)}</span>
                        {audioDurationSec > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{formatDurationHuman(audioDurationSec)}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{audioFile.type || 'audio'}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => onAudioFileSelected(null, 0)}
                    aria-label="Remove audio file"
                    className="p-1.5 text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-md transition-colors disabled:opacity-40"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {audioUrl && (
                  <audio controls src={audioUrl} className="w-full h-10" preload="metadata" />
                )}

                <div className="flex items-center justify-end pt-2 border-t border-[#F3F4F6] text-xs">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => audioInputRef.current?.click()}
                    className="font-medium text-[#1D4ED8] hover:underline whitespace-nowrap shrink-0 disabled:opacity-40"
                  >
                    Replace file
                  </button>
                </div>
              </div>
            )}

            {/* Collapsible yt-dlp command */}
            <div className="mt-3">
              <button
                type="button"
                onClick={() => setShowYoutubeGuide((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4B5563] hover:text-[#111827] transition-colors"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>yt-dlp command</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-150 ${
                    showYoutubeGuide ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {showYoutubeGuide && (
                <div className="mt-2.5 p-3 bg-white border border-[#E5E7EB] rounded-lg">
                  <div className="flex items-center justify-between gap-2 bg-[#F8F9FA] border border-[#E5E7EB] rounded-md px-3 py-2">
                    <code className="font-mono text-[11px] text-[#111827] overflow-x-auto whitespace-nowrap">
                      {YT_DLP_COMMAND}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyCommand}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#374151] hover:text-[#111827] bg-white border border-[#D1D5DB] rounded shrink-0"
                    >
                      {copiedCmd ? (
                        <>
                          <Check className="w-3 h-3 text-[#15803D]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Provide context */}
          <section className="pt-6 border-t border-[#E5E7EB] space-y-4">
            <div>
              <label
                htmlFor="context-notes"
                className="block text-sm font-semibold text-[#111827] mb-1.5"
              >
                Provide context
              </label>
              <textarea
                id="context-notes"
                rows={3}
                disabled={isRunning}
                value={contextNotes}
                onChange={(e) => setContextNotes(e.target.value)}
                placeholder="Optional background notes, speaker names, or hints"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D1D5DB] rounded-lg text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-[#1D4ED8] leading-relaxed"
              />
            </div>

            <div>
              <label
                htmlFor="key-terms"
                className="block text-sm font-semibold text-[#111827] mb-1.5"
              >
                Key terms
              </label>
              <textarea
                id="key-terms"
                rows={2}
                disabled={isRunning}
                value={keyTerms}
                onChange={(e) => setKeyTerms(e.target.value)}
                placeholder="Comma-separated names, acronyms, or spellings (optional)"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D1D5DB] rounded-lg text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-[#1D4ED8] leading-relaxed"
              />
            </div>
          </section>
        </div>

        {/* Right Rail: Service Picker, API Key, Timing Options, Run Action */}
        <aside className="lg:col-span-5 bg-white border border-[#E5E7EB] rounded-xl p-6 space-y-6">
          <ServiceCombobox
            selectedId={providerId}
            onSelect={setProviderId}
            apiKeys={apiKeys}
            onApiKeyChange={onApiKeyChange}
            durationSec={audioDurationSec}
            fileSizeBytes={audioFile?.size ?? 0}
            disabled={isRunning}
          />

          <div className="pt-5 border-t border-[#E5E7EB] space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="language-select"
                  className="block text-xs font-medium text-[#4B5563] mb-1"
                >
                  Language
                </label>
                <select
                  id="language-select"
                  value={language}
                  disabled={isRunning}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-medium bg-white border border-[#D1D5DB] rounded-lg text-[#111827] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                >
                  {LANGUAGES.map((lang) => (
                    <option key={lang.value} value={lang.value}>
                      {lang.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block text-xs font-medium text-[#4B5563] mb-1">
                  Segmentation
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#F3F4F6] rounded-lg">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => setGranularity('subtitle')}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      granularity === 'subtitle'
                        ? 'bg-white text-[#111827] shadow-xs'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    SRT Cues
                  </button>
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => setGranularity('utterance')}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      granularity === 'utterance'
                        ? 'bg-white text-[#111827] shadow-xs'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    Utterances
                  </button>
                </div>
              </div>
            </div>

            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={diarize && Boolean(selectedProvider?.supportsDiarization)}
                disabled={isRunning || !selectedProvider?.supportsDiarization}
                onChange={(e) => setDiarize(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-[#D1D5DB] text-[#1D4ED8] focus:ring-[#1D4ED8]"
              />
              <span className="text-xs text-[#374151] leading-relaxed">
                Identify speakers
                {!selectedProvider?.supportsDiarization && (
                  <span className="text-[#6B7280]"> (not supported by this service)</span>
                )}
              </span>
            </label>
          </div>

          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
              <span className="leading-relaxed">{formError}</span>
            </div>
          )}

          {isRunning && job ? (
            <div className="p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-semibold text-[#111827]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#1D4ED8]" />
                  <span>{job.stage}</span>
                </div>
                <span className="font-mono tabular-nums text-[#4B5563]">
                  {job.progress}% · {formatDurationHuman(elapsedSec)}
                </span>
              </div>
              <div className="w-full h-1.5 bg-[#E2E8F0] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#1D4ED8] transition-all duration-300"
                  style={{ width: `${Math.max(6, Math.min(100, job.progress))}%` }}
                />
              </div>
              {job.detail && (
                <p className="text-xs text-[#6B7280] font-mono tabular-nums">{job.detail}</p>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={handleStartTranscription}
              disabled={!audioFile}
              className="w-full flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#1D4ED8] transition-colors disabled:bg-[#9CA3AF] disabled:cursor-not-allowed whitespace-nowrap"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Start Transcription</span>
            </button>
          )}
        </aside>
      </div>
    </div>
  );
}
