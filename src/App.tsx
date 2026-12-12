import { useEffect, useState } from 'react';
import type { ProviderId, TranscriptDocument, TranscriptExtractionResult } from './types';
import { TranscribeWorkspace } from './components/TranscribeWorkspace';
import { TranscriptStudio } from './components/TranscriptStudio';
import { ExtractionStudio } from './components/ExtractionStudio';
import { HistoryView } from './components/HistoryView';
import {
    cuesToSrt,
    downloadTextFile,
    sanitizeFilenameBase,
} from './utils/formatters';

type ActiveTab = 'transcribe' | 'transcript' | 'extract' | 'history';

const STORAGE_KEY = 'transcribe_history_v1';

function loadSavedHistory(): TranscriptDocument[] {
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return (parsed as TranscriptDocument[]).map((doc) => {
            if (doc.extraction && !Array.isArray(doc.extraction.items)) {
                const { extraction: _legacy, ...rest } = doc;
                return rest;
            }
            return doc;
        });
    } catch {
        return [];
    }
}

export default function App() {
    const [activeTab, setActiveTab] = useState<ActiveTab>('transcribe');
    const [history, setHistory] = useState<TranscriptDocument[]>(() => loadSavedHistory());
    const [activeDoc, setActiveDoc] = useState<TranscriptDocument | null>(null);

    // Local audio file for synchronized playback (session-only, never sent to localStorage)
    const [audioFile, setAudioFile] = useState<File | null>(null);
    const [audioUrl, setAudioUrl] = useState<string | null>(null);
    const [audioDurationSec, setAudioDurationSec] = useState(0);

    // Third-party provider API keys held strictly in React memory for this session
    const [apiKeys, setApiKeys] = useState<Partial<Record<ProviderId, string>>>({});

    // Cross-tab timestamp seek signal (e.g. clicking a timestamp in Extract Data)
    const [seekRequest, setSeekRequest] = useState<{ seconds: number; nonce: number } | null>(null);

    useEffect(() => {
        try {
            const toStore = history.slice(0, 25);
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(toStore));
        } catch {
            // Ignore storage quota errors on very large transcript archives
        }
    }, [history]);

    useEffect(() => {
        return () => {
            if (audioUrl) URL.revokeObjectURL(audioUrl);
        };
    }, [audioUrl]);

    const handleAudioFileSelected = (file: File | null, durationSec: number) => {
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        if (file) {
            setAudioFile(file);
            setAudioUrl(URL.createObjectURL(file));
            setAudioDurationSec(durationSec);
        } else {
            setAudioFile(null);
            setAudioUrl(null);
            setAudioDurationSec(0);
        }
    };

    const upsertHistory = (doc: TranscriptDocument) => {
        setHistory((prev) => [doc, ...prev.filter((d) => d.id !== doc.id)]);
    };

    const handleJobCompleted = (doc: TranscriptDocument) => {
        setActiveDoc(doc);
        upsertHistory(doc);
        setActiveTab('transcript');
    };

    const handleImportSubtitleDoc = (doc: TranscriptDocument) => {
        setActiveDoc(doc);
        upsertHistory(doc);
        setActiveTab('transcript');
    };

    const handleUpdateDocument = (updated: TranscriptDocument) => {
        setActiveDoc(updated);
        upsertHistory(updated);
    };

    const handleSaveExtraction = (extraction: TranscriptExtractionResult) => {
        if (!activeDoc) return;
        const updated: TranscriptDocument = { ...activeDoc, extraction };
        setActiveDoc(updated);
        upsertHistory(updated);
    };

    const handleJumpToTimestamp = (seconds: number) => {
        setSeekRequest({ seconds, nonce: Date.now() });
        setActiveTab('transcript');
    };

    const handleOpenFromHistory = (doc: TranscriptDocument) => {
        setActiveDoc(doc);
        setActiveTab('transcript');
    };

    const handleDeleteFromHistory = (id: string) => {
        setHistory((prev) => prev.filter((d) => d.id !== id));
        if (activeDoc?.id === id) {
            setActiveDoc(null);
        }
    };

    const handleApiKeyChange = (providerId: ProviderId, value: string) => {
        setApiKeys((prev) => ({ ...prev, [providerId]: value }));
    };

    const navItems: { id: ActiveTab; label: string }[] = [
        { id: 'transcribe', label: 'Transcribe' },
        { id: 'transcript', label: 'Transcript' },
        { id: 'extract', label: 'Extract Data' },
        { id: 'history', label: 'History' },
    ];

    const handlePrimaryHeaderAction = () => {
        if (activeDoc && (activeTab === 'transcript' || activeTab === 'extract')) {
            downloadTextFile(
                `${sanitizeFilenameBase(activeDoc.title)}.srt`,
                cuesToSrt(activeDoc.cues),
                'application/x-subrip;charset=utf-8'
            );
            return;
        }
        setActiveTab('transcribe');
    };

    return (
        <div className="min-h-screen flex flex-col bg-[#F8F9FA] text-[#111827]">
            <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-xs border-b border-[#E5E7EB]">
                <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
                    <nav
                        aria-label="Primary navigation"
                        className="flex items-center gap-6 overflow-x-auto no-scrollbar"
                    >
                        {navItems.map((item) => {
                            const isCurrent = activeTab === item.id;
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => setActiveTab(item.id)}
                                    aria-current={isCurrent ? 'page' : undefined}
                                    className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${isCurrent
                                        ? 'text-[#111827] border-[#1D4ED8]'
                                        : 'text-[#4B5563] border-transparent hover:text-[#111827] hover:border-[#D1D5DB]'
                                        }`}
                                >
                                    {item.label}
                                </button>
                            );
                        })}
                    </nav>

                    <div className="shrink-0">
                        <button
                            type="button"
                            onClick={handlePrimaryHeaderAction}
                            className="px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#1D4ED8]"
                        >
                            {activeDoc && (activeTab === 'transcript' || activeTab === 'extract')
                                ? 'Export .SRT'
                                : 'New Audio'}
                        </button>
                    </div>
                </div>
            </header>

            {/* Main Content Viewport */}
            <main className="flex-1">
                {activeTab === 'transcribe' && (
                    <TranscribeWorkspace
                        audioFile={audioFile}
                        audioUrl={audioUrl}
                        audioDurationSec={audioDurationSec}
                        onAudioFileSelected={handleAudioFileSelected}
                        onJobCompleted={handleJobCompleted}
                        onImportSubtitleDoc={handleImportSubtitleDoc}
                        apiKeys={apiKeys}
                        onApiKeyChange={handleApiKeyChange}
                    />
                )}

                {activeTab === 'transcript' && (
                    <TranscriptStudio
                        document={activeDoc}
                        audioUrl={audioUrl}
                        seekRequest={seekRequest}
                        onUpdateDocument={handleUpdateDocument}
                        onGoToExtract={() => setActiveTab('extract')}
                        onGoToTranscribe={() => setActiveTab('transcribe')}
                    />
                )}

                {activeTab === 'extract' && (
                    <ExtractionStudio
                        document={activeDoc}
                        onSaveExtraction={handleSaveExtraction}
                        onJumpToTimestamp={handleJumpToTimestamp}
                        onGoToTranscribe={() => setActiveTab('transcribe')}
                    />
                )}

                {activeTab === 'history' && (
                    <HistoryView
                        documents={history}
                        activeDocId={activeDoc?.id ?? null}
                        onOpenDocument={handleOpenFromHistory}
                        onDeleteDocument={handleDeleteFromHistory}
                        onGoToTranscribe={() => setActiveTab('transcribe')}
                    />
                )}
            </main>
        </div>
    );
}
