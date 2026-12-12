import { Download, FileText, Trash2 } from 'lucide-react';
import type { TranscriptDocument } from '../types';
import {
  cuesToSrt,
  downloadTextFile,
  formatDurationHuman,
  sanitizeFilenameBase,
} from '../utils/formatters';

interface HistoryViewProps {
  documents: TranscriptDocument[];
  activeDocId: string | null;
  onOpenDocument: (doc: TranscriptDocument) => void;
  onDeleteDocument: (id: string) => void;
  onGoToTranscribe: () => void;
}

export function HistoryView({
  documents,
  activeDocId,
  onOpenDocument,
  onDeleteDocument,
  onGoToTranscribe,
}: HistoryViewProps) {
  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E5E7EB]">
        <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">History</h1>
        <button
          type="button"
          onClick={onGoToTranscribe}
          className="px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          New Transcription
        </button>
      </div>

      {documents.length === 0 ? (
        <div className="bg-white border border-[#E5E7EB] rounded-xl p-12 text-center max-w-lg mx-auto">
          <FileText className="w-8 h-8 text-[#9CA3AF] mx-auto mb-3" />
          <h2 className="text-base font-semibold text-[#111827]">No saved transcripts</h2>
          <button
            type="button"
            onClick={onGoToTranscribe}
            className="mt-5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] transition-colors"
          >
            New Transcription
          </button>
        </div>
      ) : (
        <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F9FAFB] text-xs font-semibold text-[#4B5563]">
                  <th className="py-3 px-4">Title</th>
                  <th className="py-3 px-4">Service</th>
                  <th className="py-3 px-4 text-right">Duration</th>
                  <th className="py-3 px-4 text-right">Cues</th>
                  <th className="py-3 px-4 text-right">Saved</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6] text-sm">
                {documents.map((doc) => {
                  const isCurrent = doc.id === activeDocId;
                  return (
                    <tr
                      key={doc.id}
                      className={`hover:bg-[#F9FAFB] ${isCurrent ? 'bg-[#EFF6FF]/40' : ''}`}
                    >
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => onOpenDocument(doc)}
                          className="font-semibold text-[#111827] hover:text-[#1D4ED8] text-left"
                        >
                          {doc.title}
                        </button>
                        <div className="text-xs text-[#6B7280] mt-0.5">
                          {doc.fileName}
                          {doc.extraction?.items
                            ? ` · ${doc.extraction.items.length} extracted`
                            : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#4B5563] whitespace-nowrap">
                        {doc.providerName}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-[#374151] whitespace-nowrap">
                        {formatDurationHuman(doc.durationSec)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-[#374151] whitespace-nowrap">
                        {doc.cues.length}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-[#6B7280] whitespace-nowrap">
                        {new Date(doc.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenDocument(doc)}
                            className="px-2.5 py-1 text-xs font-medium text-[#1D4ED8] hover:bg-[#EFF6FF] rounded-md transition-colors"
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              downloadTextFile(
                                `${sanitizeFilenameBase(doc.title)}.srt`,
                                cuesToSrt(doc.cues),
                                'application/x-subrip;charset=utf-8'
                              )
                            }
                            aria-label={`Download ${doc.title} as SRT`}
                            className="p-1.5 text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-md transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteDocument(doc.id)}
                            aria-label={`Delete ${doc.title}`}
                            className="p-1.5 text-[#6B7280] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-md transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
