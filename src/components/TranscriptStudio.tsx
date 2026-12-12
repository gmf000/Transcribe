import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  Edit3,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Search,
} from 'lucide-react';
import type { ExportFormat, TranscriptCue, TranscriptDocument } from '../types';
import { EXPORT_FORMATS } from '../data/providers';
import {
  cuesToSrt,
  downloadTextFile,
  formatDisplayTime,
  formatDocumentExport,
  formatDurationHuman,
  formatSrtTime,
  sanitizeFilenameBase,
} from '../utils/formatters';

interface TranscriptStudioProps {
  document: TranscriptDocument | null;
  audioUrl: string | null;
  seekRequest: { seconds: number; nonce: number } | null;
  onUpdateDocument: (updated: TranscriptDocument) => void;
  onGoToExtract: () => void;
  onGoToTranscribe: () => void;
}

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];

export function TranscriptStudio({
  document: doc,
  audioUrl,
  seekRequest,
  onUpdateDocument,
  onGoToExtract,
  onGoToTranscribe,
}: TranscriptStudioProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [speakerFilter, setSpeakerFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'cues' | 'srt'>('cues');
  const [editingCueId, setEditingCueId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [editSpeakerDraft, setEditSpeakerDraft] = useState('');
  const [copiedFormat, setCopiedFormat] = useState<ExportFormat | null>(null);

  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioTotalDuration, setAudioTotalDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);

  useEffect(() => {
    if (!seekRequest) return;
    setCurrentTime(seekRequest.seconds);
    if (audioRef.current) {
      audioRef.current.currentTime = seekRequest.seconds;
      audioRef.current.play().catch(() => {});
    }
  }, [seekRequest]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const filteredCues = useMemo(() => {
    if (!doc) return [];
    const q = searchQuery.trim().toLowerCase();
    return doc.cues.filter((cue) => {
      if (speakerFilter !== 'all' && (cue.speaker || '') !== speakerFilter) return false;
      if (!q) return true;
      return (
        cue.text.toLowerCase().includes(q) ||
        (cue.speaker && cue.speaker.toLowerCase().includes(q)) ||
        formatDisplayTime(cue.startSec).includes(q)
      );
    });
  }, [doc, searchQuery, speakerFilter]);

  const rawSrtPreview = useMemo(() => (doc ? cuesToSrt(doc.cues) : ''), [doc]);

  if (!doc) {
    return (
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="max-w-xl mx-auto text-center bg-white border border-[#E5E7EB] rounded-xl p-10">
          <h2 className="text-xl font-semibold text-[#111827]">No transcript loaded</h2>
          <p className="text-sm text-[#4B5563] mt-2 leading-relaxed">
            Upload audio or import an <span className="font-mono">.srt</span> /{' '}
            <span className="font-mono">.vtt</span> file.
          </p>
          <div className="flex justify-center mt-6">
            <button
              type="button"
              onClick={onGoToTranscribe}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] transition-colors whitespace-nowrap"
            >
              Upload Audio
            </button>
          </div>
        </div>
      </div>
    );
  }

  const totalDur = audioTotalDuration > 0 ? audioTotalDuration : doc.durationSec;

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const seekTo = (sec: number) => {
    const clamped = Math.max(0, totalDur > 0 ? Math.min(totalDur, sec) : sec);
    setCurrentTime(clamped);
    if (audioRef.current) {
      audioRef.current.currentTime = clamped;
    }
  };

  const beginEditCue = (cue: TranscriptCue) => {
    setEditingCueId(cue.id);
    setEditDraft(cue.text);
    setEditSpeakerDraft(cue.speaker || '');
  };

  const saveEditCue = () => {
    if (editingCueId === null) return;
    const updatedCues = doc.cues.map((c) =>
      c.id === editingCueId
        ? {
            ...c,
            text: editDraft.trim() || c.text,
            speaker: editSpeakerDraft.trim() || undefined,
          }
        : c
    );
    const speakers = Array.from(
      new Set(updatedCues.map((c) => c.speaker).filter((s): s is string => Boolean(s)))
    );
    const wordCount = updatedCues.reduce(
      (sum, c) => sum + c.text.split(/\s+/).filter(Boolean).length,
      0
    );
    onUpdateDocument({ ...doc, cues: updatedCues, speakers, wordCount });
    setEditingCueId(null);
  };

  const handleDownload = (format: ExportFormat) => {
    const info = EXPORT_FORMATS.find((f) => f.id === format);
    if (!info) return;
    const content = formatDocumentExport(doc, format);
    const filename = `${sanitizeFilenameBase(doc.title)}${info.extension}`;
    downloadTextFile(filename, content, info.mimeType);
  };

  const handleCopy = (format: ExportFormat) => {
    const content = formatDocumentExport(doc, format);
    navigator.clipboard.writeText(content).then(() => {
      setCopiedFormat(format);
      setTimeout(() => setCopiedFormat(null), 1800);
    });
  };

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header Row */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[#E5E7EB]">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-[#111827] truncate">
            {doc.title}
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6B7280] mt-1">
            <span>{doc.providerName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{formatDurationHuman(doc.durationSec)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{doc.cues.length} cues</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{doc.wordCount.toLocaleString()} words</span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => handleDownload('srt')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#111827] bg-white border border-[#D1D5DB] rounded-lg hover:bg-[#F3F4F6] transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download .SRT</span>
          </button>
          <button
            type="button"
            onClick={onGoToExtract}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0"
          >
            <span>Extract Data</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Synchronized Audio Bar (only when local audio file is loaded for this session) */}
      {audioUrl && (
        <div className="bg-white border border-[#E5E7EB] rounded-xl px-4 py-3 flex flex-col sm:flex-row items-center gap-4">
          <audio
            ref={audioRef}
            src={audioUrl}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => setAudioTotalDuration(e.currentTarget.duration)}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={() => setIsPlaying(false)}
            className="hidden"
          />

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => seekTo(currentTime - 10)}
              aria-label="Back 10 seconds"
              className="p-2 text-[#4B5563] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-md transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
              className="w-9 h-9 flex items-center justify-center rounded-lg bg-[#1D4ED8] text-white hover:bg-[#1E40AF] transition-colors"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => seekTo(currentTime + 10)}
              aria-label="Forward 10 seconds"
              className="p-2 text-[#4B5563] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-md transition-colors"
            >
              <RotateCw className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 w-full flex items-center gap-3">
            <span className="text-xs font-mono tabular-nums text-[#111827] w-16 text-right shrink-0">
              {formatDisplayTime(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(1, totalDur)}
              step={0.1}
              value={Math.min(currentTime, Math.max(1, totalDur))}
              onChange={(e) => seekTo(Number(e.target.value))}
              aria-label="Audio playback position"
              className="flex-1 accent-[#1D4ED8] h-1.5 cursor-pointer"
            />
            <span className="text-xs font-mono tabular-nums text-[#6B7280] w-16 shrink-0">
              {formatDisplayTime(totalDur)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              const nextIdx = (PLAYBACK_RATES.indexOf(playbackRate) + 1) % PLAYBACK_RATES.length;
              setPlaybackRate(PLAYBACK_RATES[nextIdx]);
            }}
            className="px-2.5 py-1 text-xs font-mono tabular-nums font-medium text-[#374151] bg-[#F3F4F6] hover:bg-[#E5E7EB] rounded-md transition-colors shrink-0"
          >
            {playbackRate}x
          </button>
        </div>
      )}

      {/* Main 2-Column Studio Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Transcript Ledger */}
        <div className="lg:col-span-8 space-y-4">
          {/* Filter & Mode Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search transcript..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#D1D5DB] rounded-lg text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>

            <div className="inline-flex items-center gap-1 p-1 bg-[#F3F4F6] rounded-lg self-start">
              <button
                type="button"
                onClick={() => setViewMode('cues')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'cues'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                Interactive Cues
              </button>
              <button
                type="button"
                onClick={() => setViewMode('srt')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'srt'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                Raw .SRT View
              </button>
            </div>
          </div>

          {doc.speakers.length > 1 && viewMode === 'cues' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSpeakerFilter('all')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  speakerFilter === 'all'
                    ? 'bg-[#111827] text-white'
                    : 'bg-white border border-[#E5E7EB] text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                All speakers ({doc.cues.length})
              </button>
              {doc.speakers.map((speaker) => (
                <button
                  key={speaker}
                  type="button"
                  onClick={() => setSpeakerFilter(speaker)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    speakerFilter === speaker
                      ? 'bg-[#111827] text-white'
                      : 'bg-white border border-[#E5E7EB] text-[#4B5563] hover:text-[#111827]'
                  }`}
                >
                  {speaker}
                </button>
              ))}
            </div>
          )}

          {viewMode === 'cues' ? (
            <div className="bg-white border border-[#E5E7EB] rounded-xl divide-y divide-[#F3F4F6] overflow-hidden">
              {filteredCues.length === 0 ? (
                <div className="p-10 text-center text-sm text-[#6B7280]">
                  No cues match your current search or speaker filter.
                </div>
              ) : (
                filteredCues.map((cue) => {
                  const isActive =
                    audioUrl !== null &&
                    currentTime >= cue.startSec &&
                    currentTime <= cue.endSec + 0.15;
                  const isEditing = editingCueId === cue.id;

                  return (
                    <div
                      key={cue.id}
                      className={`px-5 py-4 transition-colors ${
                        isActive ? 'bg-[#EFF6FF]/70' : 'hover:bg-[#F9FAFB]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-2.5 text-xs">
                          <span className="font-mono tabular-nums text-[#9CA3AF] w-7">
                            {String(cue.id).padStart(2, '0')}
                          </span>
                          <button
                            type="button"
                            onClick={() => seekTo(cue.startSec)}
                            title={audioUrl ? 'Jump audio to this cue' : 'Cue timestamp'}
                            className={`font-mono tabular-nums font-medium transition-colors ${
                              isActive
                                ? 'text-[#1D4ED8]'
                                : 'text-[#374151] hover:text-[#1D4ED8]'
                            }`}
                          >
                            {formatSrtTime(cue.startSec)} → {formatSrtTime(cue.endSec)}
                          </button>
                          {cue.speaker && !isEditing && (
                            <>
                              <span aria-hidden="true" className="text-[#D1D5DB]">
                                ·
                              </span>
                              <span className="font-semibold text-[#111827]">{cue.speaker}</span>
                            </>
                          )}
                        </div>

                        {!isEditing && (
                          <button
                            type="button"
                            onClick={() => beginEditCue(cue)}
                            aria-label={`Edit cue ${cue.id}`}
                            className="p-1 text-[#9CA3AF] hover:text-[#111827] rounded transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {isEditing ? (
                        <div className="pl-9 space-y-2.5 mt-2">
                          <input
                            type="text"
                            value={editSpeakerDraft}
                            onChange={(e) => setEditSpeakerDraft(e.target.value)}
                            placeholder="Speaker label (optional)"
                            className="w-full sm:w-64 px-2.5 py-1.5 text-xs bg-white border border-[#D1D5DB] rounded-md text-[#111827] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                          />
                          <textarea
                            rows={2}
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            className="w-full px-3 py-2 text-sm bg-white border border-[#D1D5DB] rounded-md text-[#111827] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={saveEditCue}
                              className="px-3 py-1.5 text-xs font-semibold text-white bg-[#1D4ED8] rounded-md hover:bg-[#1E40AF]"
                            >
                              Save edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCueId(null)}
                              className="px-3 py-1.5 text-xs font-medium text-[#4B5563] hover:text-[#111827]"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="pl-9 text-sm text-[#1F2937] leading-relaxed">{cue.text}</p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#E5E7EB] bg-[#F9FAFB] flex items-center justify-between">
                <span className="text-xs font-mono text-[#4B5563]">
                  {sanitizeFilenameBase(doc.title)}.srt
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy('srt')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#374151] bg-white border border-[#D1D5DB] rounded-md hover:bg-[#F3F4F6]"
                  >
                    {copiedFormat === 'srt' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#15803D]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownload('srt')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-[#1D4ED8] rounded-md hover:bg-[#1E40AF]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download .SRT</span>
                  </button>
                </div>
              </div>
              <pre className="p-5 text-xs font-mono leading-relaxed text-[#1F2937] overflow-x-auto max-h-[680px] overflow-y-auto whitespace-pre-wrap">
                {rawSrtPreview}
              </pre>
            </div>
          )}
        </div>

        {/* Right Rail: Export & Details */}
        <aside className="lg:col-span-4 space-y-6">
          <div className="bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[#111827]">Export</h2>

            <div className="divide-y divide-[#F3F4F6]">
              {EXPORT_FORMATS.map((fmt) => (
                <div key={fmt.id} className="py-3 first:pt-1 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-sm font-semibold text-[#111827]">{fmt.label}</span>
                        <span className="text-xs font-mono text-[#1D4ED8]">{fmt.extension}</span>
                      </div>
                      <p className="text-xs text-[#6B7280] mt-0.5 leading-snug">{fmt.bestFor}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopy(fmt.id)}
                        title={`Copy ${fmt.extension}`}
                        className="p-1.5 text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-md transition-colors"
                      >
                        {copiedFormat === fmt.id ? (
                          <Check className="w-3.5 h-3.5 text-[#15803D]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownload(fmt.id)}
                        title={`Download ${fmt.extension}`}
                        className="px-2.5 py-1.5 text-xs font-medium text-[#111827] bg-[#F3F4F6] hover:bg-[#E5E7EB] rounded-md transition-colors whitespace-nowrap"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#111827]">Transcript details</h3>
            <dl className="text-xs divide-y divide-[#F3F4F6]">
              <div className="py-2 flex justify-between gap-3">
                <dt className="text-[#6B7280]">Service</dt>
                <dd className="font-medium text-[#111827] text-right">{doc.providerName}</dd>
              </div>
              <div className="py-2 flex justify-between gap-3">
                <dt className="text-[#6B7280]">Language</dt>
                <dd className="font-medium text-[#111827]">{doc.language}</dd>
              </div>
              <div className="py-2 flex justify-between gap-3">
                <dt className="text-[#6B7280]">Speakers detected</dt>
                <dd className="font-mono tabular-nums font-medium text-[#111827]">
                  {doc.speakers.length || 'Not diarized'}
                </dd>
              </div>
              <div className="py-2 flex justify-between gap-3">
                <dt className="text-[#6B7280]">Cue count</dt>
                <dd className="font-mono tabular-nums font-medium text-[#111827]">
                  {doc.cues.length}
                </dd>
              </div>
            </dl>
          </div>
        </aside>
      </div>
    </div>
  );
}
