import type {
  ExportFormat,
  TranscriptCue,
  TranscriptDocument,
  TranscriptExtractionResult,
} from '../types';

export function formatSrtTime(totalSeconds: number): string {
  const safe = Math.max(0, Number.isFinite(totalSeconds) ? totalSeconds : 0);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const clampedMs = ms >= 1000 ? 999 : ms;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(
    seconds
  ).padStart(2, '0')},${String(clampedMs).padStart(3, '0')}`;
}

export function formatVttTime(totalSeconds: number): string {
  return formatSrtTime(totalSeconds).replace(',', '.');
}

export function formatDisplayTime(totalSeconds: number): string {
  const safe = Math.max(0, Number.isFinite(totalSeconds) ? totalSeconds : 0);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = Math.floor(safe % 60);
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(
      seconds
    ).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function formatDurationHuman(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  return `${value >= 100 || i === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}

export function estimateProviderCost(durationSec: number, costPerHourUsd: number | null): string {
  if (costPerHourUsd === null) return 'Custom';
  if (costPerHourUsd === 0) return '$0.00 (Included)';
  if (!durationSec || durationSec <= 0) return `~$${costPerHourUsd.toFixed(2)} / hr`;
  const est = (durationSec / 3600) * costPerHourUsd;
  if (est < 0.01) return '< $0.01';
  return `~$${est.toFixed(2)}`;
}

export function cuesToSrt(cues: TranscriptCue[]): string {
  return cues
    .map((cue, idx) => {
      const prefix = cue.speaker ? `${cue.speaker}: ` : '';
      return `${idx + 1}\n${formatSrtTime(cue.startSec)} --> ${formatSrtTime(
        cue.endSec
      )}\n${prefix}${cue.text.trim()}`;
    })
    .join('\n\n')
    .concat('\n');
}

export function cuesToVtt(cues: TranscriptCue[]): string {
  const body = cues
    .map((cue) => {
      const text = cue.speaker ? `<v ${cue.speaker}>${cue.text.trim()}</v>` : cue.text.trim();
      return `${formatVttTime(cue.startSec)} --> ${formatVttTime(cue.endSec)}\n${text}`;
    })
    .join('\n\n');
  return `WEBVTT\n\n${body}\n`;
}

export function cuesToPlainText(doc: TranscriptDocument): string {
  const header = [
    doc.title,
    `Service: ${doc.providerName} | Duration: ${formatDurationHuman(doc.durationSec)} | Cues: ${
      doc.cues.length
    }`,
    '',
  ].join('\n');

  const lines = doc.cues.map((cue) => {
    const time = `[${formatDisplayTime(cue.startSec)}]`;
    const spk = cue.speaker ? ` ${cue.speaker}:` : '';
    return `${time}${spk} ${cue.text.trim()}`;
  });

  return `${header}\n${lines.join('\n')}\n`;
}

function escapeCsvCell(value: string | number | undefined | null): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function cuesToCsv(cues: TranscriptCue[]): string {
  const rows = [
    ['Cue', 'Start', 'End', 'StartSeconds', 'EndSeconds', 'Speaker', 'Text'].join(','),
    ...cues.map((cue, idx) =>
      [
        idx + 1,
        formatSrtTime(cue.startSec),
        formatSrtTime(cue.endSec),
        cue.startSec.toFixed(2),
        cue.endSec.toFixed(2),
        cue.speaker ?? '',
        cue.text.trim(),
      ]
        .map(escapeCsvCell)
        .join(',')
    ),
  ];
  return rows.join('\n') + '\n';
}

export function extractionToCsv(extraction: TranscriptExtractionResult): string {
  const rows = [
    [
      extraction.itemLabel || 'Item',
      extraction.categoryLabel || 'Category',
      extraction.detailsLabel || 'Details',
      'Timestamp',
      'Seconds',
      'Quote',
    ].join(','),
    ...extraction.items.map((item) =>
      [
        item.label,
        item.category || '',
        item.details || '',
        formatDisplayTime(item.timestampSec),
        item.timestampSec.toFixed(1),
        item.quote,
      ]
        .map(escapeCsvCell)
        .join(',')
    ),
  ];
  return rows.join('\n') + '\n';
}

export function formatDocumentExport(doc: TranscriptDocument, format: ExportFormat): string {
  switch (format) {
    case 'srt':
      return cuesToSrt(doc.cues);
    case 'vtt':
      return cuesToVtt(doc.cues);
    case 'txt':
      return cuesToPlainText(doc);
    case 'csv':
      return cuesToCsv(doc.cues);
    case 'json':
      return JSON.stringify(doc, null, 2);
  }
}

export function parseTimestampToSeconds(ts: string): number {
  const cleaned = ts.trim().replace(',', '.');
  const parts = cleaned.split(':').map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return parts[0] || 0;
}

export function parseSrtOrVtt(raw: string): TranscriptCue[] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/^WEBVTT\s*\n+/i, '').trim();
  if (!normalized) return [];
  const blocks = normalized.split(/\n{2,}/);
  const cues: TranscriptCue[] = [];
  let idCounter = 1;

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) continue;

    const timeLineIndex = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIndex === -1) continue;

    const [startRaw, endRaw] = lines[timeLineIndex].split('-->').map((s) => s.trim().split(' ')[0]);
    const startSec = parseTimestampToSeconds(startRaw);
    const endSec = Math.max(startSec + 0.5, parseTimestampToSeconds(endRaw));

    let text = lines.slice(timeLineIndex + 1).join(' ');
    let speaker: string | undefined;

    const vttSpeakerMatch = text.match(/^<v\s+([^>]+)>([\s\S]*?)(?:<\/v>)?$/i);
    if (vttSpeakerMatch) {
      speaker = vttSpeakerMatch[1].trim();
      text = vttSpeakerMatch[2].trim();
    } else {
      const colonSpeakerMatch = text.match(/^([A-Z][A-Za-z0-9 .'-]{1,28}):\s+(.+)$/);
      if (colonSpeakerMatch) {
        speaker = colonSpeakerMatch[1].trim();
        text = colonSpeakerMatch[2].trim();
      }
    }

    if (text) {
      cues.push({
        id: idCounter++,
        startSec,
        endSec,
        speaker,
        text,
      });
    }
  }

  return cues;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function sanitizeFilenameBase(name: string): string {
  const stripped = name.replace(/\.[^/.]+$/, '');
  const clean = stripped.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  return clean || 'transcript';
}
