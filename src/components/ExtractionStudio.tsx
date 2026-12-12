import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Download,
  Loader2,
  Play,
  Search,
  Send,
  Table2,
} from 'lucide-react';
import type { QaAnswer, TranscriptDocument, TranscriptExtractionResult } from '../types';
import {
  downloadTextFile,
  extractionToCsv,
  formatDisplayTime,
  sanitizeFilenameBase,
} from '../utils/formatters';

interface ExtractionStudioProps {
  document: TranscriptDocument | null;
  onSaveExtraction: (extraction: TranscriptExtractionResult) => void;
  onJumpToTimestamp: (seconds: number) => void;
  onGoToTranscribe: () => void;
}

export function ExtractionStudio({
  document: doc,
  onSaveExtraction,
  onJumpToTimestamp,
  onGoToTranscribe,
}: ExtractionStudioProps) {
  const [focusInstructions, setFocusInstructions] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);

  const [itemSearch, setItemSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [qaHistory, setQaHistory] = useState<QaAnswer[]>([]);

  const rawExtraction = doc?.extraction;
  const extraction =
    rawExtraction && Array.isArray(rawExtraction.items) ? rawExtraction : undefined;

  const distinctCategories = useMemo(() => {
    if (!extraction) return [];
    const set = new Set<string>();
    for (const item of extraction.items) {
      if (item.category && item.category.trim()) {
        set.add(item.category.trim());
      }
    }
    return Array.from(set);
  }, [extraction]);

  const filteredItems = useMemo(() => {
    if (!extraction) return [];
    const q = itemSearch.trim().toLowerCase();
    return extraction.items.filter((item) => {
      if (categoryFilter !== 'all') {
        if ((item.category || '').trim().toLowerCase() !== categoryFilter.toLowerCase()) {
          return false;
        }
      }
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.details.toLowerCase().includes(q) ||
        item.quote.toLowerCase().includes(q)
      );
    });
  }, [extraction, itemSearch, categoryFilter]);

  if (!doc) {
    return (
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="max-w-xl mx-auto text-center bg-white border border-[#E5E7EB] rounded-xl p-10">
          <h2 className="text-xl font-semibold text-[#111827]">No transcript loaded</h2>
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

  const handleRunExtraction = async () => {
    setExtractError(null);
    setExtracting(true);
    try {
      const res = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: doc.title,
          cues: doc.cues,
          focusInstructions,
        }),
      });
      const data = (await res.json()) as TranscriptExtractionResult & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Extraction failed (HTTP ${res.status}).`);
      }
      onSaveExtraction(data);
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : 'Structured extraction failed.');
    } finally {
      setExtracting(false);
    }
  };

  const handleAskQuestion = async () => {
    const q = question.trim();
    if (!q) return;
    setAskError(null);
    setAsking(true);
    try {
      const res = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cues: doc.cues,
          question: q,
        }),
      });
      const data = (await res.json()) as QaAnswer & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Query failed (HTTP ${res.status}).`);
      }
      setQaHistory((prev) => [data, ...prev]);
      setQuestion('');
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'Question query failed.');
    } finally {
      setAsking(false);
    }
  };

  const handleExportCsv = () => {
    if (!extraction) return;
    downloadTextFile(
      `${sanitizeFilenameBase(doc.title)}_extracted.csv`,
      extractionToCsv(extraction),
      'text/csv;charset=utf-8'
    );
  };

  const handleExportJson = () => {
    if (!extraction) return;
    downloadTextFile(
      `${sanitizeFilenameBase(doc.title)}_extracted.json`,
      JSON.stringify(extraction, null, 2),
      'application/json;charset=utf-8'
    );
  };

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Header & Export Actions */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-[#E5E7EB]">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">Extract Data</h1>
          <p className="text-sm text-[#4B5563] mt-1 truncate">{doc.title}</p>
        </div>

        {extraction && (
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#111827] bg-white border border-[#D1D5DB] rounded-lg hover:bg-[#F3F4F6] transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export .CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#374151] bg-white border border-[#D1D5DB] rounded-lg hover:bg-[#F3F4F6] transition-colors whitespace-nowrap"
            >
              <span>Export .JSON</span>
            </button>
          </div>
        )}
      </div>

      {/* Extraction Instructions Bar */}
      <section className="bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <label htmlFor="extraction-focus" className="text-sm font-semibold text-[#111827]">
            Extraction instructions
          </label>
          <span className="text-xs text-[#6B7280] font-mono tabular-nums">
            {doc.cues.length} cues · {doc.wordCount.toLocaleString()} words
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            id="extraction-focus"
            type="text"
            value={focusInstructions}
            disabled={extracting}
            onChange={(e) => setFocusInstructions(e.target.value)}
            placeholder="Optional: specify what to extract (leave blank for general extraction)"
            className="flex-1 px-3.5 py-2.5 text-sm bg-white border border-[#D1D5DB] rounded-lg text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
          />
          <button
            type="button"
            disabled={extracting}
            onClick={handleRunExtraction}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] transition-colors disabled:bg-[#9CA3AF] whitespace-nowrap shrink-0"
          >
            {extracting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Extracting...</span>
              </>
            ) : (
              <>
                <Table2 className="w-4 h-4" />
                <span>{extraction ? 'Re-run' : 'Extract'}</span>
              </>
            )}
          </button>
        </div>

        {extractError && (
          <div
            role="alert"
            className="flex items-start gap-2 p-3 text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-[#DC2626]" />
            <span>{extractError}</span>
          </div>
        )}
      </section>

      {/* Extracted Results Dashboard */}
      {extraction && (
        <div className="space-y-8">
          {extraction.summary && (
            <div className="bg-white border border-[#E5E7EB] rounded-xl p-5">
              <p className="text-sm text-[#1F2937] leading-relaxed">{extraction.summary}</p>
            </div>
          )}

          {/* 4-Column Unboxed KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-[#E5E7EB] rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-[#E5E7EB]">
            <div className="p-5">
              <div className="text-xs font-medium text-[#6B7280]">
                {extraction.itemLabel || 'Items'}
              </div>
              <div className="text-3xl font-mono tabular-nums font-semibold text-[#111827] mt-1.5">
                {extraction.items.length}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs font-medium text-[#6B7280]">Categories</div>
              <div className="text-3xl font-mono tabular-nums font-semibold text-[#111827] mt-1.5">
                {extraction.categoryBreakdown.length}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs font-medium text-[#6B7280]">Sections</div>
              <div className="text-3xl font-mono tabular-nums font-semibold text-[#111827] mt-1.5">
                {extraction.sections.length}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs font-medium text-[#6B7280]">Entities</div>
              <div className="text-3xl font-mono tabular-nums font-semibold text-[#111827] mt-1.5">
                {extraction.entities.length}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Extracted Items Table */}
            <div className="lg:col-span-8 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-[#111827]">
                  {extraction.itemLabel || 'Extracted items'} ({filteredItems.length})
                </h2>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={itemSearch}
                      onChange={(e) => setItemSearch(e.target.value)}
                      placeholder="Filter..."
                      className="pl-8 pr-3 py-1.5 text-xs bg-white border border-[#D1D5DB] rounded-lg text-[#111827] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    aria-label="Filter by category"
                    className="px-2.5 py-1.5 text-xs bg-white border border-[#D1D5DB] rounded-lg text-[#111827] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  >
                    <option value="all">All</option>
                    {distinctCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E5E7EB] bg-[#F9FAFB] text-xs font-semibold text-[#4B5563]">
                        <th className="py-3 px-4">Item</th>
                        <th className="py-3 px-4">{extraction.categoryLabel || 'Category'}</th>
                        <th className="py-3 px-4">{extraction.detailsLabel || 'Details'}</th>
                        <th className="py-3 px-4 text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F3F4F6] text-sm">
                      {filteredItems.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-8 text-center text-xs text-[#6B7280]">
                            No records match your filter.
                          </td>
                        </tr>
                      ) : (
                        filteredItems.map((item, idx) => (
                          <tr key={`${item.label}-${idx}`} className="hover:bg-[#F9FAFB]">
                            <td className="py-3 px-4 font-semibold text-[#111827] whitespace-nowrap">
                              {item.label}
                            </td>
                            <td className="py-3 px-4 text-xs text-[#374151]">
                              {item.category || '—'}
                            </td>
                            <td className="py-3 px-4 text-xs text-[#4B5563]">
                              {item.details || '—'}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => onJumpToTimestamp(item.timestampSec)}
                                className="inline-flex items-center gap-1 font-mono tabular-nums text-xs font-medium text-[#1D4ED8] hover:underline"
                              >
                                <Play className="w-3 h-3 fill-current" />
                                <span>{formatDisplayTime(item.timestampSec)}</span>
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Right Column: Category Breakdown + Sections + Entities */}
            <aside className="lg:col-span-4 space-y-6">
              <div className="bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#111827]">
                  {extraction.categoryLabel || 'Category'} breakdown
                </h3>
                {extraction.categoryBreakdown.length === 0 ? (
                  <p className="text-xs text-[#6B7280]">No categories detected.</p>
                ) : (
                  <dl className="divide-y divide-[#F3F4F6] text-xs">
                    {extraction.categoryBreakdown.map((entry, idx) => (
                      <div
                        key={`${entry.category}-${idx}`}
                        className="py-2.5 flex items-baseline justify-between gap-3"
                      >
                        <dt className="text-[#374151] font-medium">{entry.category}</dt>
                        <dd className="font-mono tabular-nums font-semibold text-[#111827] shrink-0">
                          {entry.count}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>

              <div className="bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#111827]">Sections</h3>
                <div className="divide-y divide-[#F3F4F6]">
                  {extraction.sections.map((sec, idx) => (
                    <div key={`${sec.title}-${idx}`} className="py-2.5 first:pt-0 last:pb-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-[#111827]">{sec.title}</span>
                        <button
                          type="button"
                          onClick={() => onJumpToTimestamp(sec.startSec)}
                          className="font-mono tabular-nums text-xs text-[#1D4ED8] hover:underline shrink-0"
                        >
                          {formatDisplayTime(sec.startSec)}
                        </button>
                      </div>
                      <p className="text-xs text-[#6B7280] mt-0.5">{sec.speaker}</p>
                      <p className="text-xs text-[#4B5563] mt-1 leading-relaxed">{sec.summary}</p>
                    </div>
                  ))}
                </div>
              </div>

              {extraction.entities.length > 0 && (
                <div className="bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-[#111827]">Entities</h3>
                  <div className="divide-y divide-[#F3F4F6] text-xs">
                    {extraction.entities.map((entity, idx) => (
                      <div
                        key={`${entity.name}-${idx}`}
                        className="py-2 flex items-baseline justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#111827] truncate">{entity.name}</div>
                          <div className="text-[#6B7280] truncate">{entity.role}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onJumpToTimestamp(entity.timestampSec)}
                          className="font-mono tabular-nums text-[#1D4ED8] hover:underline shrink-0"
                        >
                          {formatDisplayTime(entity.timestampSec)}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </aside>
          </div>
        </div>
      )}

      {/* Ask Transcript */}
      <section className="pt-6 border-t border-[#E5E7EB] space-y-4">
        <h2 className="text-base font-semibold text-[#111827]">Ask transcript</h2>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAskQuestion();
          }}
          className="flex gap-2.5"
        >
          <input
            type="text"
            value={question}
            disabled={asking}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question about this transcript..."
            className="flex-1 px-3.5 py-2.5 text-sm bg-white border border-[#D1D5DB] rounded-lg text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
          />
          <button
            type="submit"
            disabled={asking || !question.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-[#111827] rounded-lg hover:bg-[#1F2937] transition-colors disabled:bg-[#9CA3AF] whitespace-nowrap shrink-0"
          >
            {asking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span>Ask</span>
          </button>
        </form>

        {askError && (
          <div className="flex items-start gap-2 p-3 text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg">
            <AlertCircle className="w-4 h-4 shrink-0 text-[#DC2626]" />
            <span>{askError}</span>
          </div>
        )}

        {qaHistory.length > 0 && (
          <div className="space-y-3">
            {qaHistory.map((item, idx) => (
              <div
                key={`${item.answeredAt}-${idx}`}
                className="bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-2.5"
              >
                <div className="text-xs font-semibold text-[#6B7280]">{item.question}</div>
                <p className="text-sm text-[#111827] leading-relaxed whitespace-pre-line">
                  {item.answer}
                </p>
                {item.citations.length > 0 && (
                  <div className="pt-2 border-t border-[#F3F4F6] space-y-1.5">
                    {item.citations.map((cit, cIdx) => (
                      <div key={cIdx} className="flex items-baseline gap-2.5 text-xs">
                        <button
                          type="button"
                          onClick={() => onJumpToTimestamp(cit.timestampSec)}
                          className="font-mono tabular-nums font-medium text-[#1D4ED8] hover:underline shrink-0"
                        >
                          [{formatDisplayTime(cit.timestampSec)}]
                        </button>
                        <span className="text-[#4B5563] line-clamp-2">{cit.quote}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
