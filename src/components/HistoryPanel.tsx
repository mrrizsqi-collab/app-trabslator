import { useMemo, useState } from "react";
import { ArrowUpRight, Copy, Check, Search, Trash2 } from "lucide-react";
import {
  filterHistoryEntries,
  formatBlocksAsText,
  getLanguageByCode,
  type HistoryEntry,
} from "../utils/screenOverlay";

interface HistoryPanelProps {
  entries: HistoryEntry[];
  onRestoreScreenEntry: (entry: HistoryEntry) => void;
  onDeleteEntry: (id: string) => void;
  onClearAll: () => void;
  onGoToScreen: () => void;
}

export function HistoryPanel({
  entries,
  onRestoreScreenEntry,
  onDeleteEntry,
  onClearAll,
  onGoToScreen,
}: HistoryPanelProps) {
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | "screen" | "live">("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = useMemo(
    () => filterHistoryEntries(entries, query, kindFilter),
    [entries, query, kindFilter]
  );

  async function handleCopyEntry(entry: HistoryEntry) {
    let text = entry.summary;
    if (entry.blocks && entry.blocks.length > 0) {
      text = formatBlocksAsText(entry.blocks, true);
    } else if (entry.transcripts && entry.transcripts.length > 0) {
      text = entry.transcripts
        .map((t) => `${t.input} → ${t.output}`)
        .join("\n");
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(entry.id);
      setTimeout(() => setCopiedId((prev) => (prev === entry.id ? null : prev)), 1600);
    } catch {
      // Ignore clipboard failure
    }
  }

  return (
    <section aria-labelledby="history-heading" className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1
            id="history-heading"
            className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl text-balance"
          >
            Riwayat Terjemahan
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Catatan terjemahan layar dan sesi suara langsung tersimpan secara lokal di browser Anda.
          </p>
        </div>

        {entries.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap self-start sm:self-auto"
          >
            <Trash2 className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span>Hapus Semua Riwayat</span>
          </button>
        )}
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Filter jenis riwayat"
          className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start"
        >
          {(
            [
              { id: "all", label: "Semua" },
              { id: "screen", label: "Layar" },
              { id: "live", label: "Suara" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={kindFilter === tab.id}
              onClick={() => setKindFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                kindFilter === tab.id
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari teks atau bahasa..."
            aria-label="Cari riwayat terjemahan"
            className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
        </div>
      </div>

      {/* Entries List */}
      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
        {filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-800">
              {entries.length === 0
                ? "Belum ada riwayat terjemahan"
                : "Tidak ada hasil yang cocok dengan pencarian"}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {entries.length === 0
                ? "Mulai menerjemahkan tangkapan layar atau percakapan suara untuk menyimpan riwayat."
                : "Coba ubah kata kunci atau pilih filter Semua."}
            </p>
            {entries.length === 0 && (
              <button
                type="button"
                onClick={onGoToScreen}
                className="mt-5 inline-flex h-10 items-center rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Mulai Terjemahan Layar
              </button>
            )}
          </div>
        ) : (
          filtered.map((entry) => {
            const targetLang = getLanguageByCode(entry.targetLanguageCode);
            const dateStr = new Date(entry.createdAt).toLocaleString("id-ID", {
              day: "2-digit",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            });
            return (
              <div
                key={entry.id}
                className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between hover:bg-slate-50/70 transition-colors"
              >
                <div className="flex items-start gap-4 min-w-0">
                  {entry.thumbnailDataUrl && (
                    <img
                      src={entry.thumbnailDataUrl}
                      alt={entry.summary}
                      className="h-14 w-20 shrink-0 rounded-md border border-slate-200 object-cover bg-slate-100"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-medium text-slate-700">
                        {entry.kind === "screen" ? "Terjemahan Layar" : "Terjemahan Suara"}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {entry.sourceLanguage} → {targetLang.name}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {entry.itemCount} {entry.kind === "screen" ? "blok" : "giliran"}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{dateStr}</span>
                    </div>
                    <p className="mt-1 text-sm font-medium text-slate-900 truncate">
                      {entry.summary}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {entry.kind === "screen" && entry.thumbnailDataUrl && (
                    <button
                      type="button"
                      onClick={() => onRestoreScreenEntry(entry)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <span>Buka</span>
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyEntry(entry)}
                    aria-label={`Salin riwayat ${entry.summary}`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  >
                    {copiedId === entry.id ? (
                      <Check className="h-3.5 w-3.5 text-green-600" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteEntry(entry.id)}
                    aria-label={`Hapus riwayat ${entry.summary}`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
