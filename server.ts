import "dotenv/config";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import express from "express";
import { WebSocketServer, WebSocket } from "ws";
import {
  GoogleGenAI,
  Modality,
  ThinkingLevel,
  Type,
  type LiveServerMessage,
} from "@google/genai";

const PORT = Number(process.env.PORT) || 3000;

function createAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in server environment.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function extractGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  let extractedMsg = raw;
  let extractedCode: number | undefined;

  try {
    const jsonStart = raw.indexOf("{");
    if (jsonStart !== -1) {
      const parsed = JSON.parse(raw.slice(jsonStart));
      if (parsed?.error?.message) extractedMsg = String(parsed.error.message);
      if (typeof parsed?.error?.code === "number") extractedCode = parsed.error.code;
    }
  } catch {
    // Keep raw message
  }

  if (extractedMsg.includes("GEMINI_API_KEY is not configured")) {
    return {
      status: 500,
      message:
        "Kunci API Gemini belum dikonfigurasi. Tambahkan GEMINI_API_KEY di panel Settings > Secrets.",
    };
  }
  if (
    extractedCode === 403 ||
    extractedMsg.includes("403") ||
    extractedMsg.includes("PERMISSION_DENIED") ||
    extractedMsg.includes("API_KEY_INVALID")
  ) {
    return {
      status: 403,
      message:
        "Akses API ditolak atau kunci API tidak valid. Periksa GEMINI_API_KEY di panel Settings > Secrets.",
    };
  }
  if (
    extractedCode === 503 ||
    extractedMsg.includes("503") ||
    extractedMsg.includes("UNAVAILABLE") ||
    extractedMsg.includes("high demand")
  ) {
    return {
      status: 503,
      message:
        "Server model Gemini sedang mengalami lonjakan trafik sementara (503). Silakan klik Terjemahkan Ulang beberapa detik lagi.",
    };
  }
  if (
    extractedCode === 429 ||
    extractedMsg.includes("429") ||
    extractedMsg.includes("RESOURCE_EXHAUSTED")
  ) {
    return {
      status: 429,
      message: "Batas kuota API tercapai (429). Coba lagi beberapa saat lagi.",
    };
  }
  if (
    extractedCode === 404 ||
    extractedMsg.includes("404") ||
    extractedMsg.includes("NOT_FOUND")
  ) {
    return {
      status: 404,
      message: "Model terjemahan tidak ditemukan atau tidak tersedia.",
    };
  }
  return { status: 500, message: extractedMsg || "Terjadi kesalahan pada layanan Gemini." };
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const raw = err instanceof Error ? err.message : String(err);
      const isTransient =
        raw.includes("503") ||
        raw.includes("UNAVAILABLE") ||
        raw.includes("429") ||
        raw.includes("RESOURCE_EXHAUSTED");
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
  }
  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "15mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, hasKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post("/api/translate-screen", async (req, res) => {
    try {
      const { imageData, mimeType, targetLanguageName, targetLanguageCode } = req.body ?? {};
      if (typeof imageData !== "string" || !imageData.trim()) {
        res.status(400).json({ error: "Data gambar layar wajib disertakan." });
        return;
      }
      if (typeof targetLanguageName !== "string" || !targetLanguageName.trim()) {
        res.status(400).json({ error: "Bahasa tujuan wajib dipilih." });
        return;
      }

      const cleanBase64 = imageData.includes(",") ? imageData.split(",")[1] : imageData;
      const safeMime =
        typeof mimeType === "string" && mimeType.startsWith("image/") ? mimeType : "image/jpeg";

      const ai = createAiClient();

      const prompt = [
        `Analyze this screen capture or document image and extract every visible, readable text block.`,
        `Translate each extracted text block accurately and naturally into ${targetLanguageName} (code: ${targetLanguageCode || "id"}).`,
        `Return bounding box coordinates box_2d as [ymin, xmin, ymax, xmax] normalized from 0 to 1000 matching each text block's exact location on the image.`,
        `Preserve reading order from top to bottom, left to right. Keep brand names, numbers, and prices accurate.`,
      ].join(" ");

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: safeMime,
                  data: cleanBase64,
                },
              },
              { text: prompt },
            ],
          },
          config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              sourceLanguage: {
                type: Type.STRING,
                description: "Primary detected source language name in the target or Indonesian/English label.",
              },
              summary: {
                type: Type.STRING,
                description: "Concise one-sentence summary of the screen content in the target language.",
              },
              blocks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    originalText: {
                      type: Type.STRING,
                      description: "Exact visible text in the source region.",
                    },
                    translatedText: {
                      type: Type.STRING,
                      description: "Natural translation in the target language.",
                    },
                    category: {
                      type: Type.STRING,
                      description: "One of: heading, body, button, label, caption",
                    },
                    box_2d: {
                      type: Type.ARRAY,
                      items: { type: Type.INTEGER },
                      description: "Normalized [ymin, xmin, ymax, xmax] coordinates on a 0-1000 scale.",
                    },
                  },
                  required: ["originalText", "translatedText", "category", "box_2d"],
                },
              },
            },
            required: ["sourceLanguage", "summary", "blocks"],
          },
          },
        })
      );

      const rawJson = (response.text ?? "{}").trim();
      const parsed = JSON.parse(rawJson);
      res.json({
        sourceLanguage: parsed.sourceLanguage || "Terdeteksi Otomatis",
        summary: parsed.summary || "",
        blocks: Array.isArray(parsed.blocks) ? parsed.blocks : [],
      });
    } catch (err) {
      const { status, message } = extractGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  const server = http.createServer(app);

  // WebSocket bridge for real-time speech-to-speech translation (gemini-3.5-live-translate-preview)
  const wss = new WebSocketServer({ server, path: "/live" });

  wss.on("connection", (clientWs, req) => {
    const reqUrl = new URL(req.url ?? "/live", `http://${req.headers.host || "localhost"}`);
    const targetLanguageCode = reqUrl.searchParams.get("targetLanguageCode") || "id";
    const echoTargetLanguage = reqUrl.searchParams.get("echoTargetLanguage") === "true";

    let ai: GoogleGenAI;
    try {
      ai = createAiClient();
    } catch (err) {
      const { message } = extractGeminiError(err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: "error", message }));
        clientWs.close();
      }
      return;
    }

    let isClosed = false;

    const sessionPromise = ai.live
      .connect({
        model: "gemini-3.5-live-translate-preview",
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          translationConfig: {
            targetLanguageCode,
            echoTargetLanguage,
          },
        },
        callbacks: {
          onopen: () => {
            if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: "ready",
                  targetLanguageCode,
                  echoTargetLanguage,
                })
              );
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (isClosed || clientWs.readyState !== WebSocket.OPEN) return;
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(
                JSON.stringify({
                  type: "inputTranscript",
                  text: content.inputTranscription.text,
                })
              );
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(
                JSON.stringify({
                  type: "outputTranscript",
                  text: content.outputTranscription.text,
                })
              );
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ type: "interrupted" }));
            }
            if (content?.turnComplete) {
              clientWs.send(JSON.stringify({ type: "turnComplete" }));
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(
                  JSON.stringify({
                    type: "audio",
                    data: part.inlineData.data,
                  })
                );
              }
            }
          },
          onerror: (err: unknown) => {
            if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
              const { message } = extractGeminiError(err);
              clientWs.send(JSON.stringify({ type: "error", message }));
            }
          },
          onclose: () => {
            if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: "closed" }));
              clientWs.close();
            }
          },
        },
      })
      .catch((err) => {
        if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
          const { message } = extractGeminiError(err);
          clientWs.send(JSON.stringify({ type: "error", message }));
          clientWs.close();
        }
        return null;
      });

    clientWs.on("message", (raw) => {
      if (isClosed) return;
      try {
        const parsed = JSON.parse(raw.toString());
        if (typeof parsed?.audio === "string" && parsed.audio.length > 0) {
          sessionPromise.then((session) => {
            if (!isClosed && session) {
              session.sendRealtimeInput({
                audio: { data: parsed.audio, mimeType: "audio/pcm;rate=16000" },
              });
            }
          });
        }
      } catch {
        // Ignore malformed client audio frame
      }
    });

    clientWs.on("close", () => {
      isClosed = true;
      sessionPromise.then((session) => {
        try {
          session?.close();
        } catch {
          // Ignore close error
        }
      });
    });
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      const indexFile = path.join(distDir, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Build artifacts not found.");
      }
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`LayarTranslate server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
