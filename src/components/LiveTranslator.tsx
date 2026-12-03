import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Download,
  Mic,
  MicOff,
  Trash2,
  Volume2,
} from "lucide-react";
import {
  base64ToFloat32Pcm,
  calculateRmsLevel,
  float32ToBase64Pcm16,
} from "../utils/audioPcm";
import {
  SUPPORTED_LANGUAGES,
  getLanguageByCode,
  type HistoryEntry,
} from "../utils/screenOverlay";

interface TranscriptTurn {
  id: string;
  input: string;
  output: string;
  timestamp: number;
}

type ConnectionState = "idle" | "connecting" | "live" | "error";

interface LiveTranslatorProps {
  targetLanguageCode: string;
  onChangeTargetLanguage: (code: string) => void;
  onSaveHistory: (entry: HistoryEntry) => void;
}

export function LiveTranslator({
  targetLanguageCode,
  onChangeTargetLanguage,
  onSaveHistory,
}: LiveTranslatorProps) {
  const [connectionState, setConnectionState] = useState<ConnectionState>("idle");
  const [echoTargetLanguage, setEchoTargetLanguage] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [turns, setTurns] = useState<TranscriptTurn[]>([]);
  const [activeInput, setActiveInput] = useState("");
  const [activeOutput, setActiveOutput] = useState("");

  // Mutable refs for real-time audio callbacks (avoids stale closures & 60Hz setState)
  const wsRef = useRef<WebSocket | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const isStreamingRef = useRef<boolean>(false);
  const inputLevelRef = useRef<number>(0);
  const outputLevelRef = useRef<number>(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const pendingInputRef = useRef<string>("");
  const pendingOutputRef = useRef<string>("");
  const turnsRef = useRef<TranscriptTurn[]>([]);
  turnsRef.current = turns;

  // Waveform animation loop on canvas (reading refs directly)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let rafId = 0;
    const barCount = 36;
    const smoothedBars = new Float32Array(barCount);

    const draw = () => {
      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);

      const active = isStreamingRef.current;
      const inLevel = inputLevelRef.current;
      const outLevel = outputLevelRef.current;
      // Decay output level gently
      outputLevelRef.current = outLevel * 0.92;

      const barWidth = Math.max(4, Math.floor((width - (barCount - 1) * 4) / barCount));
      const totalWidth = barCount * barWidth + (barCount - 1) * 4;
      const startX = Math.floor((width - totalWidth) / 2);
      const midY = height / 2;

      for (let i = 0; i < barCount; i++) {
        const half = barCount / 2;
        const isInputSide = i < half;
        const energy = active ? (isInputSide ? inLevel : outLevel) : 0.04;
        const waveFactor = prefersReducedMotion
          ? 0.6
          : 0.45 + 0.55 * Math.abs(Math.sin(Date.now() * 0.0045 + i * 0.5));
        const target = Math.max(0.06, Math.min(1, energy * waveFactor + 0.05));
        smoothedBars[i] = smoothedBars[i] * 0.78 + target * 0.22;

        const barH = Math.max(4, smoothedBars[i] * (height - 16));
        const x = startX + i * (barWidth + 4);
        const y = midY - barH / 2;

        ctx.fillStyle = active
          ? isInputSide
            ? "#2563EB"
            : "#16A34A"
          : "#CBD5E1";
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barH, 3);
        ctx.fill();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  useEffect(() => {
    return () => {
      stopLiveTranslation(false);
    };
  }, []);

  function clearAudioPlaybackQueue() {
    for (const node of activeSourcesRef.current) {
      try {
        node.stop();
      } catch {
        // Ignore already stopped source
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  }

  function playPcm24kChunk(base64Audio: string) {
    const ctx = outputCtxRef.current;
    if (!ctx) return;

    const float32 = base64ToFloat32Pcm(base64Audio);
    if (float32.length === 0) return;

    outputLevelRef.current = Math.max(outputLevelRef.current, calculateRmsLevel(float32));

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    if (nextStartTimeRef.current < now) {
      nextStartTimeRef.current = now + 0.02;
    }

    const startTime = nextStartTimeRef.current;
    nextStartTimeRef.current = startTime + buffer.duration;

    activeSourcesRef.current.add(source);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
    };
    source.start(startTime);
  }

  function commitPendingTurn() {
    const inp = pendingInputRef.current.trim();
    const out = pendingOutputRef.current.trim();
    if (!inp && !out) return;

    const nextTurn: TranscriptTurn = {
      id: `turn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      input: inp || "—",
      output: out || "—",
      timestamp: Date.now(),
    };

    setTurns((prev) => [...prev, nextTurn]);
    pendingInputRef.current = "";
    pendingOutputRef.current = "";
    setActiveInput("");
    setActiveOutput("");
  }

  function stopLiveTranslation(saveSession = true) {
    isStreamingRef.current = false;
    inputLevelRef.current = 0;
    outputLevelRef.current = 0;

    commitPendingTurn();

    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (sourceNodeRef.current) {
      sourceNodeRef.current.disconnect();
      sourceNodeRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    clearAudioPlaybackQueue();

    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => undefined);
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => undefined);
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      if (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING) {
        wsRef.current.close();
      }
      wsRef.current = null;
    }

    if (saveSession && turnsRef.current.length > 0) {
      const lang = getLanguageByCode(targetLanguageCode);
      onSaveHistory({
        id: `live-${Date.now()}`,
        kind: "live",
        createdAt: Date.now(),
        targetLanguageCode,
        sourceLanguage: "Terdeteksi Otomatis",
        summary: `Sesi terjemahan suara ke ${lang.name}`,
        itemCount: turnsRef.current.length,
        transcripts: turnsRef.current,
      });
    }

    setConnectionState("idle");
  }

  async function startLiveTranslation() {
    if (connectionState === "connecting" || connectionState === "live") return;
    setErrorMessage(null);
    setConnectionState("connecting");

    if (!navigator.mediaDevices?.getUserMedia) {
      setConnectionState("error");
      setErrorMessage("Browser tidak mendukung akses mikrofon (getUserMedia).");
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      setConnectionState("error");
      const msg = err instanceof Error ? err.message : "";
      setErrorMessage(
        msg.toLowerCase().includes("denied") || msg.toLowerCase().includes("permission")
          ? "Izin mikrofon ditolak. Aktifkan izin mikrofon di browser untuk memulai terjemahan suara."
          : msg || "Tidak dapat mengakses mikrofon."
      );
      return;
    }

    mediaStreamRef.current = stream;

    try {
      const inputAudioCtx = new AudioContext({ sampleRate: 16000 });
      const outputAudioCtx = new AudioContext({ sampleRate: 24000 });
      await inputAudioCtx.resume();
      await outputAudioCtx.resume();
      inputCtxRef.current = inputAudioCtx;
      outputCtxRef.current = outputAudioCtx;
      nextStartTimeRef.current = outputAudioCtx.currentTime;

      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${protocol}//${window.location.host}/live?targetLanguageCode=${encodeURIComponent(
        targetLanguageCode
      )}&echoTargetLanguage=${echoTargetLanguage ? "true" : "false"}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        // Wait for server "ready" message from Gemini Live session
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg.type === "ready") {
            isStreamingRef.current = true;
            setConnectionState("live");
            return;
          }
          if (msg.type === "inputTranscript" && typeof msg.text === "string") {
            pendingInputRef.current += msg.text;
            setActiveInput(pendingInputRef.current);
            return;
          }
          if (msg.type === "outputTranscript" && typeof msg.text === "string") {
            pendingOutputRef.current += msg.text;
            setActiveOutput(pendingOutputRef.current);
            return;
          }
          if (msg.type === "audio" && typeof msg.data === "string") {
            playPcm24kChunk(msg.data);
            return;
          }
          if (msg.type === "interrupted") {
            clearAudioPlaybackQueue();
            commitPendingTurn();
            return;
          }
          if (msg.type === "turnComplete") {
            commitPendingTurn();
            return;
          }
          if (msg.type === "error") {
            setErrorMessage(msg.message || "Terjadi kesalahan pada sesi terjemahan langsung.");
            stopLiveTranslation(false);
            setConnectionState("error");
            return;
          }
          if (msg.type === "closed") {
            if (isStreamingRef.current) {
              stopLiveTranslation(true);
            }
          }
        } catch {
          // Ignore invalid JSON message
        }
      };

      ws.onerror = () => {
        setErrorMessage("Koneksi WebSocket ke server terjemahan terputus.");
        stopLiveTranslation(false);
        setConnectionState("error");
      };

      ws.onclose = () => {
        if (isStreamingRef.current) {
          stopLiveTranslation(true);
        }
      };

      const source = inputAudioCtx.createMediaStreamSource(stream);
      const processor = inputAudioCtx.createScriptProcessor(4096, 1, 1);
      sourceNodeRef.current = source;
      processorRef.current = processor;

      processor.onaudioprocess = (audioEvent) => {
        const channelData = audioEvent.inputBuffer.getChannelData(0);
        inputLevelRef.current = calculateRmsLevel(channelData);
        if (
          isStreamingRef.current &&
          wsRef.current &&
          wsRef.current.readyState === WebSocket.OPEN
        ) {
          const base64 = float32ToBase64Pcm16(channelData);
          wsRef.current.send(JSON.stringify({ audio: base64 }));
        }
      };

      source.connect(processor);
      processor.connect(inputAudioCtx.destination);
    } catch (err) {
      stopLiveTranslation(false);
      setConnectionState("error");
      setErrorMessage(
        err instanceof Error ? err.message : "Gagal menginisialisasi audio stream."
      );
    }
  }

  function handleExportTranscripts() {
    if (turns.length === 0) return;
    const text = turns
      .map(
        (t) =>
          `[${new Date(t.timestamp).toLocaleTimeString("id-ID")}]\nAsli: ${t.input}\nTerjemahan: ${t.output}`
      )
      .join("\n\n");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `transkrip-suara-${targetLanguageCode}.txt`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const targetLang = getLanguageByCode(targetLanguageCode);
  const isLive = connectionState === "live";
  const isConnecting = connectionState === "connecting";

  return (
    <section aria-labelledby="live-heading" className="space-y-6">
      {/* Header & Language Config */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1
            id="live-heading"
            className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl text-balance"
          >
            Terjemahan Suara Langsung
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Penerjemah ucapan ke ucapan dua arah secara real-time dengan transkripsi langsung dan
            pemutaran audio berlatensi rendah.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <label
              htmlFor="live-target-lang"
              className="text-xs font-medium text-slate-600 whitespace-nowrap"
            >
              Terjemahkan ke
            </label>
            <select
              id="live-target-lang"
              disabled={isLive || isConnecting}
              value={targetLanguageCode}
              onChange={(e) => onChangeTargetLanguage(e.target.value)}
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 focus:border-blue-600 focus:outline-none"
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name} ({lang.nativeName})
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              disabled={isLive || isConnecting}
              checked={echoTargetLanguage}
              onChange={(e) => setEchoTargetLanguage(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span>Ulangi input bahasa tujuan</span>
          </label>
        </div>
      </div>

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

      {/* Main Live Stage + Transcript Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Acoustic Stage */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
              {isLive ? (
                <>
                  <span className="h-2 w-2 rounded-full bg-green-600" aria-hidden="true" />
                  <span className="text-green-700 font-semibold">
                    Aktif · Mikrofon ke {targetLang.name}
                  </span>
                </>
              ) : isConnecting ? (
                <span>Menghubungkan sesi suara...</span>
              ) : (
                <span>Siap menerjemahkan ke {targetLang.name}</span>
              )}
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-400">
              16kHz / 24kHz
            </span>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-5">
            <canvas
              ref={canvasRef}
              width={420}
              height={110}
              data-testid="live-waveform-canvas"
              className="h-[110px] w-full"
            />
            <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <Mic className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                <span>Masukan Mikrofon</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Volume2 className="h-3.5 w-3.5 text-green-600" aria-hidden="true" />
                <span>Keluaran Suara ({targetLang.code.toUpperCase()})</span>
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            {isLive || isConnecting ? (
              <button
                type="button"
                onClick={() => stopLiveTranslation(true)}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-5 text-sm font-semibold text-white hover:bg-red-700 transition-colors"
              >
                <MicOff className="h-4 w-4" aria-hidden="true" />
                <span>Hentikan Terjemahan Suara</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startLiveTranslation()}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 transition-colors"
              >
                <Mic className="h-4 w-4" aria-hidden="true" />
                <span>Mulai Terjemahan Suara</span>
              </button>
            )}
            <p className="text-xs text-slate-500 text-center">
              Berbicara secara alami dalam bahasa apa pun—audio terjemahan akan diputar otomatis
              dalam {targetLang.name}.
            </p>
          </div>
        </div>

        {/* Live Transcript Feed */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Transkrip Percakapan Langsung
              </h2>
              <p className="mt-0.5 text-xs font-mono tabular-nums text-slate-500">
                {turns.length} giliran tercatat
              </p>
            </div>
            <div className="flex items-center gap-2">
              {turns.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleExportTranscripts}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                    <span>Unduh .txt</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTurns([])}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                    <span>Bersihkan</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="max-h-[520px] min-h-[300px] overflow-y-auto divide-y divide-slate-100">
            {(activeInput || activeOutput) && (
              <div className="bg-blue-50/50 px-5 py-4 space-y-2">
                <div className="text-xs font-medium text-blue-700">Sedang berlangsung...</div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <div className="text-xs text-slate-500">Ucapan Masukan</div>
                    <p className="mt-0.5 text-sm text-slate-800">{activeInput || "..."}</p>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Terjemahan ({targetLang.name})</div>
                    <p className="mt-0.5 text-sm font-medium text-slate-900">
                      {activeOutput || "..."}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {turns.length === 0 && !activeInput && !activeOutput ? (
              <div className="px-5 py-16 text-center">
                <p className="text-sm font-medium text-slate-700">
                  Belum ada transkrip percakapan
                </p>
                <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto">
                  Tekan tombol Mulai Terjemahan Suara di sebelah kiri lalu mulailah berbicara.
                  Transkrip asli dan terjemahannya akan muncul di sini secara langsung.
                </p>
              </div>
            ) : (
              turns
                .slice()
                .reverse()
                .map((turn) => (
                  <div key={turn.id} className="px-5 py-4 space-y-2">
                    <div className="text-[11px] font-mono tabular-nums text-slate-400">
                      {new Date(turn.timestamp).toLocaleTimeString("id-ID")}
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <div className="text-xs text-slate-500">Ucapan Masukan</div>
                        <p className="mt-0.5 text-sm text-slate-700 leading-relaxed">
                          {turn.input}
                        </p>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500">Terjemahan ({targetLang.name})</div>
                        <p className="mt-0.5 text-sm font-medium text-slate-900 leading-relaxed">
                          {turn.output}
                        </p>
                      </div>
                    </div>
                  </div>
                ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
