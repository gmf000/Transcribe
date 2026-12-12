import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Eye, EyeOff, KeyRound, Search } from 'lucide-react';
import type { ProviderId, ProviderMeta } from '../types';
import { TRANSCRIPTION_PROVIDERS } from '../data/providers';
import { estimateProviderCost } from '../utils/formatters';

interface ServiceComboboxProps {
  selectedId: ProviderId;
  onSelect: (id: ProviderId) => void;
  apiKeys: Partial<Record<ProviderId, string>>;
  onApiKeyChange: (providerId: ProviderId, value: string) => void;
  durationSec: number;
  fileSizeBytes: number;
  disabled?: boolean;
}

export function ServiceCombobox({
  selectedId,
  onSelect,
  apiKeys,
  onApiKeyChange,
  durationSec,
  fileSizeBytes,
  disabled = false,
}: ServiceComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectedProvider = useMemo(
    () =>
      TRANSCRIPTION_PROVIDERS.find((p) => p.id === selectedId) ?? TRANSCRIPTION_PROVIDERS[0],
    [selectedId]
  );

  const filteredProviders = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return TRANSCRIPTION_PROVIDERS;
    return TRANSCRIPTION_PROVIDERS.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.vendor.toLowerCase().includes(q) ||
        p.modelLabel.toLowerCase().includes(q) ||
        p.costSummary.toLowerCase().includes(q) ||
        p.bestFor.toLowerCase().includes(q)
    );
  }, [query]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => searchInputRef.current?.focus(), 20);
      return () => clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleChoose = (provider: ProviderMeta) => {
    onSelect(provider.id);
    setOpen(false);
    setQuery('');
    setShowKey(false);
  };

  const fileMb = fileSizeBytes / (1024 * 1024);
  const willAutoChunk =
    fileMb > selectedProvider.maxDirectMb && selectedProvider.autoChunksLargeFiles;
  const currentApiKey = apiKeys[selectedProvider.id] ?? '';

  return (
    <div className="space-y-4">
      <div ref={containerRef} className="relative">
        <div className="flex items-baseline justify-between mb-1.5">
          <label
            htmlFor="transcription-service-trigger"
            className="text-sm font-semibold text-[#111827]"
          >
            Transcription service
          </label>
          {durationSec > 0 && (
            <span className="text-xs font-mono tabular-nums text-[#4B5563]">
              Est. {estimateProviderCost(durationSec, selectedProvider.costPerHourUsd)}
            </span>
          )}
        </div>

        <button
          id="transcription-service-trigger"
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left bg-white border border-[#D1D5DB] rounded-lg hover:border-[#9CA3AF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] transition-colors disabled:opacity-50"
        >
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[#111827] truncate">
              {selectedProvider.name}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[#6B7280] mt-0.5 truncate">
              <span>{selectedProvider.vendor}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{selectedProvider.costSummary}</span>
            </div>
          </div>
          <ChevronDown
            className={`w-4 h-4 text-[#6B7280] shrink-0 transition-transform duration-150 ${
              open ? 'rotate-180' : ''
            }`}
          />
        </button>

        {open && (
          <div
            role="listbox"
            aria-label="Choose transcription service"
            className="absolute z-30 mt-1.5 w-full bg-white border border-[#D1D5DB] rounded-lg shadow-lg overflow-hidden"
          >
            <div className="p-2 border-b border-[#E5E7EB] bg-[#F9FAFB]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setHighlightedIndex((i) =>
                        Math.min(filteredProviders.length - 1, i + 1)
                      );
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setHighlightedIndex((i) => Math.max(0, i - 1));
                    } else if (e.key === 'Enter' && filteredProviders[highlightedIndex]) {
                      e.preventDefault();
                      handleChoose(filteredProviders[highlightedIndex]);
                    } else if (e.key === 'Escape') {
                      setOpen(false);
                    }
                  }}
                  placeholder="Filter services..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#E5E7EB] rounded-md text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
            </div>

            <div className="max-h-80 overflow-y-auto divide-y divide-[#F3F4F6]">
              {filteredProviders.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-[#6B7280]">
                  No transcription services match &ldquo;{query}&rdquo;.
                </div>
              ) : (
                filteredProviders.map((provider, idx) => {
                  const isSelected = provider.id === selectedProvider.id;
                  const isHighlighted = idx === highlightedIndex;
                  return (
                    <button
                      key={provider.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => handleChoose(provider)}
                      className={`w-full text-left px-3.5 py-2.5 transition-colors ${
                        isHighlighted ? 'bg-[#F3F4F6]' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-[#111827] truncate">
                              {provider.name}
                            </span>
                            {isSelected && (
                              <Check className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" />
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#6B7280] mt-0.5">
                            <span>{provider.vendor}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{provider.costSummary}</span>
                            {durationSec > 0 && provider.costPerHourUsd !== null && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums text-[#111827]">
                                  Est. {estimateProviderCost(durationSec, provider.costPerHourUsd)}
                                </span>
                              </>
                            )}
                          </div>
                          <p className="text-xs text-[#4B5563] mt-1 leading-relaxed">
                            {provider.bestFor}
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        <p className="text-xs text-[#4B5563] mt-2 leading-relaxed">
          {selectedProvider.summary}
        </p>

        {willAutoChunk && (
          <p className="text-xs text-[#92400E] mt-2 bg-[#FEF3C7]/60 border border-[#FDE68A] rounded-md px-3 py-2">
            Files over 25 MB are auto-split for MP3/WAV.
          </p>
        )}
      </div>

      {/* Third-party BYOK API Key Input (shown strictly for external services, never for built-in Gemini) */}
      {selectedProvider.requiresApiKey && (
        <div className="pt-3 border-t border-[#E5E7EB]">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label
              htmlFor="provider-api-key-input"
              className="flex items-center gap-1.5 text-sm font-semibold text-[#111827]"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#4B5563]" />
              <span>{selectedProvider.apiKeyLabel || 'Provider API Key'}</span>
            </label>
            {selectedProvider.apiKeyHelpUrl && (
              <a
                href={selectedProvider.apiKeyHelpUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap shrink-0"
              >
                Get {selectedProvider.vendor} key
              </a>
            )}
          </div>

          <div className="relative">
            <input
              id="provider-api-key-input"
              type={showKey ? 'text' : 'password'}
              value={currentApiKey}
              disabled={disabled}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => onApiKeyChange(selectedProvider.id, e.target.value)}
              placeholder={selectedProvider.apiKeyPlaceholder || 'Paste your API key'}
              className="w-full pr-10 pl-3 py-2 text-sm font-mono bg-white border border-[#D1D5DB] rounded-lg text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-[#1D4ED8]"
            />
            <button
              type="button"
              onClick={() => setShowKey((s) => !s)}
              aria-label={showKey ? 'Hide API key' : 'Show API key'}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[#6B7280] hover:text-[#111827] rounded"
            >
              {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <p className="text-xs text-[#6B7280] mt-1.5 leading-relaxed">
            Session-only (not saved to disk).
          </p>
        </div>
      )}
    </div>
  );
}
