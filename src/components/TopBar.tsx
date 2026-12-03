import { Monitor } from "lucide-react";

export type WorkspaceTab = "screen" | "live" | "history";

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  onTriggerScreenShare: () => void;
  isScreenSharing: boolean;
}

export function TopBar({
  activeTab,
  onSelectTab,
  onTriggerScreenShare,
  isScreenSharing,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1320px] items-center justify-between gap-4 md:gap-8 px-4 py-3.5 sm:px-6">
        <a
          href="#screen"
          onClick={(e) => {
            e.preventDefault();
            onSelectTab("screen");
          }}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600"
        >
          LayarTranslate
        </a>

        <nav
          aria-label="Navigasi utama"
          className="hidden md:flex items-center gap-6 text-sm font-medium"
        >
          <button
            type="button"
            onClick={() => onSelectTab("screen")}
            className={`relative py-1 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600 ${
              activeTab === "screen"
                ? "text-slate-900 font-semibold"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Terjemahan Layar
            {activeTab === "screen" && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 -bottom-[15px] h-0.5 bg-blue-600"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => onSelectTab("live")}
            className={`relative py-1 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600 ${
              activeTab === "live"
                ? "text-slate-900 font-semibold"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Terjemahan Suara
            {activeTab === "live" && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 -bottom-[15px] h-0.5 bg-blue-600"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => onSelectTab("history")}
            className={`relative py-1 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600 ${
              activeTab === "history"
                ? "text-slate-900 font-semibold"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Riwayat
            {activeTab === "history" && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 -bottom-[15px] h-0.5 bg-blue-600"
              />
            )}
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onTriggerScreenShare}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
              isScreenSharing
                ? "bg-red-600 text-white hover:bg-red-700"
                : "bg-blue-600 text-white hover:bg-blue-700"
            }`}
          >
            <Monitor className="h-4 w-4" aria-hidden="true" />
            <span>{isScreenSharing ? "Hentikan Layar" : "Bagikan Layar"}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
