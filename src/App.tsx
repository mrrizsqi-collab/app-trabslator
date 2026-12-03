import { useCallback, useEffect, useState } from "react";
import { TopBar, type WorkspaceTab } from "./components/TopBar";
import {
  ScreenTranslator,
  type ScreenResultState,
} from "./components/ScreenTranslator";
import { LiveTranslator } from "./components/LiveTranslator";
import { HistoryPanel } from "./components/HistoryPanel";
import type { HistoryEntry } from "./utils/screenOverlay";

const HISTORY_STORAGE_KEY = "layartranslate_history_v1";
const MAX_HISTORY_ITEMS = 25;

function loadStoredHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("screen");
  const [targetLanguageCode, setTargetLanguageCode] = useState<string>("id");
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadStoredHistory());
  const [restoredResult, setRestoredResult] = useState<ScreenResultState | null>(null);
  const [shareRequestCounter, setShareRequestCounter] = useState(0);
  const [isScreenSharing, setIsScreenSharing] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
    } catch {
      // If thumbnail quota exceeds localStorage, store entries without large thumbnails
      try {
        const compact = history.map((item) => ({
          ...item,
          thumbnailDataUrl: undefined,
        }));
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(compact));
      } catch {
        // Ignore storage error
      }
    }
  }, [history]);

  const handleSaveHistory = useCallback((entry: HistoryEntry) => {
    setHistory((prev) => [entry, ...prev].slice(0, MAX_HISTORY_ITEMS));
  }, []);

  const handleClearRestored = useCallback(() => {
    setRestoredResult(null);
  }, []);

  function handleRestoreScreenEntry(entry: HistoryEntry) {
    if (!entry.thumbnailDataUrl || !entry.blocks) return;
    setRestoredResult({
      imageDataUrl: entry.thumbnailDataUrl,
      sourceLanguage: entry.sourceLanguage,
      summary: entry.summary,
      blocks: entry.blocks,
      targetLanguageCode: entry.targetLanguageCode,
    });
    setActiveTab("screen");
  }

  function handleTriggerScreenShare() {
    setActiveTab("screen");
    setShareRequestCounter((c) => c + 1);
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onTriggerScreenShare={handleTriggerScreenShare}
        isScreenSharing={isScreenSharing}
      />

      <main className="mx-auto max-w-[1320px] px-4 py-6 sm:py-8 sm:px-6">
        <nav
          aria-label="Navigasi seluler"
          className="mb-5 flex md:hidden items-center gap-1 rounded-lg bg-slate-200/70 p-1"
        >
          {(
            [
              { id: "screen", label: "Layar" },
              { id: "live", label: "Suara Langsung" },
              { id: "history", label: "Riwayat" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex-1 rounded-md px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                activeTab === item.id
                  ? "bg-white text-slate-900 shadow-xs font-semibold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {activeTab === "screen" && (
          <ScreenTranslator
            targetLanguageCode={targetLanguageCode}
            onChangeTargetLanguage={setTargetLanguageCode}
            restoredResult={restoredResult}
            onClearRestored={handleClearRestored}
            onSaveHistory={handleSaveHistory}
            shareRequestCounter={shareRequestCounter}
            onSharingStateChange={setIsScreenSharing}
          />
        )}

        {activeTab === "live" && (
          <LiveTranslator
            targetLanguageCode={targetLanguageCode}
            onChangeTargetLanguage={setTargetLanguageCode}
            onSaveHistory={handleSaveHistory}
          />
        )}

        {activeTab === "history" && (
          <HistoryPanel
            entries={history}
            onRestoreScreenEntry={handleRestoreScreenEntry}
            onDeleteEntry={(id) =>
              setHistory((prev) => prev.filter((item) => item.id !== id))
            }
            onClearAll={() => setHistory([])}
            onGoToScreen={() => setActiveTab("screen")}
          />
        )}
      </main>
    </div>
  );
}
