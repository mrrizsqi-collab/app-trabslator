import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import {
  Camera,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
  Monitor,
  RefreshCw,
  Square,
  AlertCircle,
  Columns2,
} from "lucide-react";
import {
  SUPPORTED_LANGUAGES,
  box2dToPercentRect,
  formatBlocksAsText,
  getLanguageByCode,
  normalizeBlocks,
  type HistoryEntry,
  type ScreenSample,
  type TranslatedBlock,
} from "../utils/screenOverlay";

const SAMPLE_SCREENS: ScreenSample[] = [
  {
    id: "japanese-menu",
    title: "Menu Kafe Jepang",
    subtitle: "Jepang → Indonesia",
    sourceLabel: "Jepang",
    imageUrl: "/src/assets/images/sample_japanese_menu_1796272072404.jpg",
    defaultTargetCode: "id",
  },
  {
    id: "product-manual",
    title: "Panduan Teknis Produk",
    subtitle: "Inggris → Indonesia",
    sourceLabel: "Inggris",
    imageUrl: "/src/assets/images/sample_product_spec_1796272072436.jpg",
    defaultTargetCode: "id",
  },
];

type ViewMode = "overlay" | "split" | "original";

export interface ScreenResultState {
  imageDataUrl: string;
  sourceLanguage: string;
  summary: string;
  blocks: TranslatedBlock[];
  targetLanguageCode: string;
}

interface ScreenTranslatorProps {
  targetLanguageCode: string;
  onChangeTargetLanguage: (code: string) => void;
  restoredResult: ScreenResultState | null;
  onClearRestored: () => void;
  onSaveHistory: (entry: HistoryEntry) => void;
  shareRequestCounter: number;
  onSharingStateChange: (sharing: boolean) => void;
}

export function ScreenTranslator({
  targetLanguageCode,
  onChangeTargetLanguage,
  restoredResult,
  onClearRestored,
  onSaveHistory,
  shareRequestCounter,
  onSharingStateChange,
}: ScreenTranslatorProps) {
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [blocks, setBlocks] = useState<TranslatedBlock[]>([]);
  const [sourceLanguage, setSourceLanguage] = useState<string>("");
  const [summary, setSummary] = useState<string>("");
  const [isTranslating, setIsTranslating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("overlay");
  const [overlayOpacity, setOverlayOpacity] = useState<number>(92);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [brokenSampleIds, setBrokenSampleIds] = useState<Record<string, boolean>>({});

  // Live Screen Share state
  const [isSharingScreen, setIsSharingScreen] = useState(false);
  const [autoCapture, setAutoCapture] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastShareTriggerRef = useRef<number>(shareRequestCounter);
  const targetLangRef = useRef(targetLanguageCode);
  targetLangRef.current = targetLanguageCode;

  // Restore history item when user opens it from HistoryPanel
  useEffect(() => {
    if (!restoredResult) return;
    stopScreenShare();
    setImageDataUrl(restoredResult.imageDataUrl);
    setSourceLanguage(restoredResult.sourceLanguage);
    setSummary(restoredResult.summary);
    setBlocks(restoredResult.blocks);
    setErrorMessage(null);
    setSelectedBlockId(null);
    onChangeTargetLanguage(restoredResult.targetLanguageCode);
    onClearRestored();
  }, [restoredResult, onChangeTargetLanguage, onClearRestored]);

  // Trigger screen share toggle when header primary CTA is clicked
  useEffect(() => {
    if (shareRequestCounter === lastShareTriggerRef.current) return;
    lastShareTriggerRef.current = shareRequestCounter;
    if (isSharingScreen) {
      stopScreenShare();
    } else {
      void startScreenShare();
    }
  }, [shareRequestCounter, isSharingScreen]);

  // Cleanup stream on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  // Clipboard paste support (Ctrl+V screenshot)
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            void readFileAndTranslate(file);
            break;
          }
        }
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, []);

  // Auto-capture interval when sharing screen
  useEffect(() => {
    if (!isSharingScreen || !autoCapture) return;
    const timer = window.setInterval(() => {
      if (!isTranslating) {
        void captureLiveVideoFrame();
      }
    }, 4500);
    return () => window.clearInterval(timer);
  }, [isSharingScreen, autoCapture, isTranslating]);

  function stopScreenShare() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsSharingScreen(false);
    setAutoCapture(false);
    onSharingStateChange(false);
  }

  async function startScreenShare() {
    setErrorMessage(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setErrorMessage(
        "Browser ini tidak mendukung tangkapan layar langsung. Gunakan Unggah Gambar atau tempel tangkapan layar (Ctrl+V)."
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 15, max: 30 } },
        audio: false,
      });
      streamRef.current = stream;
      setIsSharingScreen(true);
      onSharingStateChange(true);

      const [videoTrack] = stream.getVideoTracks();
      if (videoTrack) {
        videoTrack.addEventListener("ended", () => {
          stopScreenShare();
        });
      }

      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.toLowerCase().includes("denied") || msg.toLowerCase().includes("cancel")) {
        setErrorMessage("Berbagi layar dibatalkan. Pilih jendela/tab untuk mulai menerjemahkan layar.");
      } else {
        setErrorMessage(msg || "Gagal memulai berbagi layar.");
      }
    }
  }

  async function captureLiveVideoFrame() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setErrorMessage("Video layar belum siap. Tunggu sebentar lalu coba tangkap frame lagi.");
      return;
    }
    const maxWidth = 1440;
    const scale = video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
    setImageDataUrl(dataUrl);
    await translateImageDataUrl(dataUrl, "image/jpeg", targetLangRef.current);
  }

  async function translateImageDataUrl(
    dataUrl: string,
    mimeType: string,
    langCode: string
  ) {
    setIsTranslating(true);
    setErrorMessage(null);
    const lang = getLanguageByCode(langCode);

    try {
      const res = await fetch("/api/translate-screen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageData: dataUrl,
          mimeType,
          targetLanguageCode: lang.code,
          targetLanguageName: lang.name,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.error || `Gagal menerjemahkan layar (${res.status}).`);
      }

      const normalized = normalizeBlocks(payload.blocks ?? []);
      setSourceLanguage(payload.sourceLanguage || "Terdeteksi Otomatis");
      setSummary(payload.summary || "");
      setBlocks(normalized);
      setSelectedBlockId(normalized[0]?.id ?? null);

      onSaveHistory({
        id: `scr-${Date.now()}`,
        kind: "screen",
        createdAt: Date.now(),
        targetLanguageCode: lang.code,
        sourceLanguage: payload.sourceLanguage || "Terdeteksi Otomatis",
        summary: payload.summary || `${normalized.length} blok teks diterjemahkan`,
        itemCount: normalized.length,
        thumbnailDataUrl: dataUrl,
        blocks: normalized,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Gagal memproses terjemahan layar.");
    } finally {
      setIsTranslating(false);
    }
  }

  async function readFileAndTranslate(file: File) {
    if (!file.type.startsWith("image/")) {
      setErrorMessage("Format file harus berupa gambar (PNG, JPG, WEBP).");
      return;
    }
    stopScreenShare();
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      if (!dataUrl) return;
      setImageDataUrl(dataUrl);
      await translateImageDataUrl(dataUrl, file.type, targetLangRef.current);
    };
    reader.readAsDataURL(file);
  }

  async function handleSelectSample(sample: ScreenSample) {
    stopScreenShare();
    setErrorMessage(null);
    setIsTranslating(true);
    try {
      const resp = await fetch(sample.imageUrl);
      if (!resp.ok) {
        throw new Error("Gagal memuat gambar contoh.");
      }
      const blob = await resp.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Gagal membaca gambar contoh."));
        reader.readAsDataURL(blob);
      });
      setImageDataUrl(dataUrl);
      await translateImageDataUrl(dataUrl, blob.type || "image/jpeg", targetLangRef.current);
    } catch (err) {
      setIsTranslating(false);
      setErrorMessage(err instanceof Error ? err.message : "Gagal memuat contoh layar.");
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) {
      void readFileAndTranslate(file);
    }
    event.target.value = "";
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void readFileAndTranslate(file);
    }
  }

  async function handleCopyBlock(block: TranslatedBlock) {
    try {
      await navigator.clipboard.writeText(block.translatedText);
      setCopiedId(block.id);
      setTimeout(() => setCopiedId((prev) => (prev === block.id ? null : prev)), 1600);
    } catch {
      setErrorMessage("Gagal menyalin ke clipboard.");
    }
  }

  async function handleCopyAll() {
    if (blocks.length === 0) return;
    try {
      await navigator.clipboard.writeText(formatBlocksAsText(blocks, true));
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1800);
    } catch {
      setErrorMessage("Gagal menyalin seluruh terjemahan.");
    }
  }

  function handleDownloadTxt() {
    if (blocks.length === 0) return;
    const text = formatBlocksAsText(blocks, true);
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `terjemahan-layar-${targetLanguageCode}.txt`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const targetLang = getLanguageByCode(targetLanguageCode);

  return (
    <section aria-labelledby="screen-heading" className="space-y-6">
      {/* Page Intro & Workspace Toolbar */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1
            id="screen-heading"
            className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl text-balance"
          >
            Terjemahan Layar Instan
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Bagikan jendela layar, tempel tangkapan layar (Ctrl+V), atau unggah gambar untuk
            menerjemahkan seluruh teks langsung di posisi aslinya.
          </p>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 lg:shrink-0">
          <div className="flex items-center gap-2">
            <label
              htmlFor="screen-target-lang"
              className="text-xs font-medium text-slate-600 whitespace-nowrap"
            >
              Tujuan
            </label>
            <select
              id="screen-target-lang"
              value={targetLanguageCode}
              onChange={(e) => {
                const next = e.target.value;
                onChangeTargetLanguage(next);
                if (imageDataUrl && !isTranslating) {
                  void translateImageDataUrl(imageDataUrl, "image/jpeg", next);
                }
              }}
              className="h-10 max-w-[240px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name} ({lang.nativeName})
                </option>
              ))}
            </select>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
            aria-label="Pilih file gambar tangkapan layar"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0 transition-colors"
          >
            <ImagePlus className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <span>Unggah Gambar</span>
          </button>

          {imageDataUrl && (
            <button
              type="button"
              disabled={isTranslating}
              onClick={() => void translateImageDataUrl(imageDataUrl, "image/jpeg", targetLanguageCode)}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw
                className={`h-4 w-4 ${isTranslating ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>Terjemahkan Ulang</span>
            </button>
          )}
        </div>
      </div>

      {/* Segmented View Controls & Screen Share Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Mode tampilan terjemahan layar"
          className="inline-flex max-w-full overflow-x-auto items-center gap-1 rounded-lg bg-slate-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "overlay"}
            onClick={() => setViewMode("overlay")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              viewMode === "overlay"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Overlay Visual</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "split"}
            onClick={() => setViewMode("split")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              viewMode === "split"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Berdampingan</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "original"}
            onClick={() => setViewMode("original")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              viewMode === "original"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Gambar Asli</span>
          </button>
        </div>

        {viewMode === "overlay" && blocks.length > 0 && (
          <div className="flex items-center gap-3">
            <label htmlFor="overlay-opacity" className="text-xs font-medium text-slate-600">
              Opasitas overlay
            </label>
            <input
              id="overlay-opacity"
              type="range"
              min={55}
              max={100}
              value={overlayOpacity}
              onChange={(e) => setOverlayOpacity(Number(e.target.value))}
              className="w-28 accent-blue-600"
            />
            <span className="font-mono text-xs tabular-nums text-slate-600 w-9 text-right">
              {overlayOpacity}%
            </span>
          </div>
        )}
      </div>

      {/* Error Banner */}
      {errorMessage && (
        <div
          role="alert"
          className="flex items-start justify-between gap-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-xs font-semibold text-red-700 hover:text-red-900 whitespace-nowrap"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Stage Column */}
        <div className="lg:col-span-7 space-y-4">
          {isSharingScreen && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
                  <span
                    className="h-2 w-2 rounded-full bg-green-600"
                    aria-hidden="true"
                  />
                  <span>Layar aktif dibagikan</span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoCapture}
                      onChange={(e) => setAutoCapture(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <span>Terjemahkan otomatis tiap 4.5 detik</span>
                  </label>
                  <button
                    type="button"
                    disabled={isTranslating}
                    onClick={() => void captureLiveVideoFrame()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tangkap & Terjemahkan Frame</span>
                  </button>
                  <button
                    type="button"
                    onClick={stopScreenShare}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Square className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
                    <span>Hentikan</span>
                  </button>
                </div>
              </div>
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-950">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="max-h-[340px] w-full object-contain"
                />
              </div>
            </div>
          )}

          {/* Primary Screen Canvas / Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`relative overflow-hidden rounded-xl border bg-white transition-colors ${
              isDragging
                ? "border-blue-600 bg-blue-50/40"
                : "border-slate-200"
            }`}
          >
            {!imageDataUrl ? (
              <div className="p-6 sm:p-8 space-y-8">
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50/80 px-6 py-12 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-blue-600">
                    <Monitor className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <h2 className="mt-4 text-base font-semibold text-slate-900">
                    Muat Layar atau Tangkapan Layar
                  </h2>
                  <p className="mt-1.5 max-w-md text-sm text-slate-600">
                    Klik Bagikan Layar untuk menangkap aplikasi lain, seret gambar ke sini, atau
                    tekan Ctrl+V untuk menempel tangkapan layar.
                  </p>
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => void startScreenShare()}
                      className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 whitespace-nowrap transition-colors"
                    >
                      <Monitor className="h-4 w-4" aria-hidden="true" />
                      <span>Bagikan Layar Sekarang</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap transition-colors"
                    >
                      <ImagePlus className="h-4 w-4" aria-hidden="true" />
                      <span>Pilih Gambar</span>
                    </button>
                  </div>
                </div>

                {/* Quick Sample Screens */}
                <div>
                  <div className="flex items-baseline justify-between mb-3">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Contoh Layar Siap Uji
                    </h3>
                    <span className="text-xs text-slate-500">
                      Klik untuk langsung menerjemahkan
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {SAMPLE_SCREENS.map((sample) => (
                      <button
                        key={sample.id}
                        type="button"
                        onClick={() => void handleSelectSample(sample)}
                        className="group flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white text-left hover:border-blue-600 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                      >
                        <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
                          {brokenSampleIds[sample.id] ? (
                            <div className="flex h-full w-full flex-col items-center justify-center bg-slate-100 p-4 text-center text-slate-500">
                              <ImagePlus className="h-6 w-6 mb-2" aria-hidden="true" />
                              <span className="text-xs font-medium">{sample.title}</span>
                            </div>
                          ) : (
                            <img
                              src={sample.imageUrl}
                              alt={sample.title}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setBrokenSampleIds((prev) => ({ ...prev, [sample.id]: true }))
                              }
                              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                            />
                          )}
                        </div>
                        <div className="p-3.5">
                          <div className="text-sm font-semibold text-slate-900 group-hover:text-blue-700">
                            {sample.title}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500">
                            {sample.sourceLabel} · Terjemahkan ke {targetLang.name}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>
                    {sourceLanguage
                      ? `Terdeteksi: ${sourceLanguage} · Target: ${targetLang.name}`
                      : `Target: ${targetLang.name}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setImageDataUrl(null);
                      setBlocks([]);
                      setSourceLanguage("");
                      setSummary("");
                      setSelectedBlockId(null);
                    }}
                    className="font-medium text-slate-600 hover:text-slate-900"
                  >
                    Ganti Gambar
                  </button>
                </div>

                {/* Screen Frame with Normalized Translation Overlay */}
                <div
                  data-testid="screen-stage"
                  className="relative w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
                >
                  <img
                    src={imageDataUrl}
                    alt="Layar yang diterjemahkan"
                    className="block w-full h-auto select-none"
                  />

                  {viewMode === "overlay" &&
                    !isTranslating &&
                    blocks.map((block) => {
                      const rect = box2dToPercentRect(block.box_2d);
                      const isSelected = selectedBlockId === block.id;
                      return (
                        <button
                          key={block.id}
                          type="button"
                          onClick={() => setSelectedBlockId(block.id)}
                          onMouseEnter={() => setSelectedBlockId(block.id)}
                          title={`${block.translatedText} (${block.originalText})`}
                          style={{
                            top: `${rect.top}%`,
                            left: `${rect.left}%`,
                            minWidth: `${Math.max(rect.width, 6)}%`,
                            minHeight: `${Math.max(rect.height, 3.2)}%`,
                            maxWidth: `${Math.min(100 - rect.left, Math.max(rect.width + 6, 36))}%`,
                            opacity: overlayOpacity / 100,
                          }}
                          className={`absolute flex items-center rounded px-1.5 py-0.5 text-left leading-tight shadow-xs transition-all overflow-hidden ${
                            isSelected
                              ? "z-20 border-2 border-blue-600 bg-white text-slate-900 ring-2 ring-blue-200"
                              : "z-10 border border-slate-300/90 bg-white/95 text-slate-900 hover:z-20 hover:border-blue-500"
                          }`}
                        >
                          <span className="text-[11px] sm:text-xs font-medium line-clamp-3">
                            {block.translatedText}
                          </span>
                        </button>
                      );
                    })}

                  {viewMode === "split" &&
                    !isTranslating &&
                    blocks.map((block, index) => {
                      const rect = box2dToPercentRect(block.box_2d);
                      const isSelected = selectedBlockId === block.id;
                      return (
                        <button
                          key={block.id}
                          type="button"
                          onClick={() => setSelectedBlockId(block.id)}
                          onMouseEnter={() => setSelectedBlockId(block.id)}
                          aria-label={`Sorot blok ${index + 1}: ${block.translatedText}`}
                          style={{
                            top: `${rect.top}%`,
                            left: `${rect.left}%`,
                            width: `${rect.width}%`,
                            height: `${rect.height}%`,
                          }}
                          className={`absolute rounded transition-colors ${
                            isSelected
                              ? "z-20 border-2 border-blue-600 bg-blue-600/15"
                              : "z-10 border border-blue-500/50 bg-blue-500/5 hover:border-blue-600"
                          }`}
                        >
                          <span className="absolute -top-2.5 -left-2 flex h-5 min-w-5 items-center justify-center rounded bg-blue-600 px-1 font-mono text-[10px] font-semibold text-white tabular-nums">
                            {index + 1}
                          </span>
                        </button>
                      );
                    })}

                  {isTranslating && (
                    <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-950/55 text-white">
                      <Loader2 className="h-7 w-7 animate-spin" aria-hidden="true" />
                      <p className="mt-3 text-sm font-medium">
                        Membaca dan menerjemahkan teks layar ke {targetLang.name}...
                      </p>
                    </div>
                  )}
                </div>

                {summary && (
                  <p className="text-xs leading-relaxed text-slate-600 border-t border-slate-100 pt-2.5">
                    {summary}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Translation Inspector Column */}
        <aside
          aria-label="Hasil terjemahan blok teks"
          className="lg:col-span-5 rounded-xl border border-slate-200 bg-white"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Teks Terjemahan
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                {blocks.length > 0
                  ? `${blocks.length} blok · ${sourceLanguage || "Otomatis"} → ${targetLang.name}`
                  : `Menunggu gambar layar`}
              </p>
            </div>

            {blocks.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyAll()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  {copiedAll ? (
                    <Check className="h-3.5 w-3.5 text-green-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  )}
                  <span>{copiedAll ? "Tersalin" : "Salin Semua"}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadTxt}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  <span>Unduh .txt</span>
                </button>
              </div>
            )}
          </div>

          <div className="max-h-[640px] overflow-y-auto divide-y divide-slate-100">
            {isTranslating ? (
              <div className="p-5 space-y-4" aria-busy="true">
                {[1, 2, 3, 4].map((row) => (
                  <div key={row} className="space-y-2 animate-pulse">
                    <div className="h-4 w-3/4 rounded bg-slate-200" />
                    <div className="h-3 w-1/2 rounded bg-slate-100" />
                  </div>
                ))}
              </div>
            ) : blocks.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <p className="text-sm font-medium text-slate-700">
                  Belum ada blok teks yang diterjemahkan
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Pilih salah satu contoh layar di sebelah kiri atau bagikan layar Anda untuk
                  melihat hasil terjemahan blok per blok.
                </p>
              </div>
            ) : (
              blocks.map((block, index) => {
                const isSelected = selectedBlockId === block.id;
                return (
                  <div
                    key={block.id}
                    onMouseEnter={() => setSelectedBlockId(block.id)}
                    className={`group px-5 py-3.5 transition-colors ${
                      isSelected ? "bg-blue-50/70" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setSelectedBlockId(block.id)}
                        className="text-left flex-1 focus-visible:outline-2 focus-visible:outline-blue-600 rounded"
                      >
                        <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-400">
                          <span>{String(index + 1).padStart(2, "0")}</span>
                          <span aria-hidden="true">·</span>
                          <span>{block.category}</span>
                        </div>
                        <p className="mt-1 text-sm font-medium text-slate-900 leading-snug">
                          {block.translatedText}
                        </p>
                        <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                          {block.originalText}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCopyBlock(block)}
                        aria-label={`Salin terjemahan ${block.translatedText}`}
                        className="mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-transparent text-slate-400 hover:border-slate-200 hover:bg-white hover:text-slate-700 transition-colors"
                      >
                        {copiedId === block.id ? (
                          <Check className="h-3.5 w-3.5 text-green-600" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}
