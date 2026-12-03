export interface LanguageOption {
  code: string;
  name: string;
  nativeName: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: "id", name: "Bahasa Indonesia", nativeName: "Indonesia" },
  { code: "en", name: "Inggris", nativeName: "English" },
  { code: "ja", name: "Jepang", nativeName: "日本語" },
  { code: "ko", name: "Korea", nativeName: "한국어" },
  { code: "zh", name: "Mandarin", nativeName: "中文" },
  { code: "ar", name: "Arab", nativeName: "العربية" },
  { code: "es", name: "Spanyol", nativeName: "Español" },
  { code: "fr", name: "Prancis", nativeName: "Français" },
  { code: "de", name: "Jerman", nativeName: "Deutsch" },
  { code: "th", name: "Thailand", nativeName: "ไทย" },
  { code: "vi", name: "Vietnam", nativeName: "Tiếng Việt" },
  { code: "ms", name: "Melayu", nativeName: "Bahasa Melayu" },
  { code: "hi", name: "Hindi", nativeName: "हिन्दी" },
  { code: "pt", name: "Portugis", nativeName: "Português" },
  { code: "ru", name: "Rusia", nativeName: "Русский" },
  { code: "it", name: "Italia", nativeName: "Italiano" },
  { code: "nl", name: "Belanda", nativeName: "Nederlands" },
  { code: "tr", name: "Turki", nativeName: "Türkçe" },
];

export type BlockCategory = "heading" | "body" | "button" | "label" | "caption" | string;

export interface TranslatedBlock {
  id: string;
  originalText: string;
  translatedText: string;
  category: BlockCategory;
  box_2d: [number, number, number, number];
}

export interface PercentRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface ScreenSample {
  id: string;
  title: string;
  subtitle: string;
  sourceLabel: string;
  imageUrl: string;
  defaultTargetCode: string;
}

export interface HistoryEntry {
  id: string;
  kind: "screen" | "live";
  createdAt: number;
  targetLanguageCode: string;
  sourceLanguage: string;
  summary: string;
  itemCount: number;
  thumbnailDataUrl?: string;
  blocks?: TranslatedBlock[];
  transcripts?: { id: string; input: string; output: string; timestamp: number }[];
}

export function getLanguageByCode(code: string): LanguageOption {
  return (
    SUPPORTED_LANGUAGES.find((lang) => lang.code === code) ?? {
      code,
      name: code.toUpperCase(),
      nativeName: code.toUpperCase(),
    }
  );
}

export function box2dToPercentRect(box: number[]): PercentRect {
  if (!Array.isArray(box) || box.length < 4) {
    return { top: 0, left: 0, width: 10, height: 5 };
  }
  const ymin = Math.max(0, Math.min(990, Number(box[0]) || 0));
  const xmin = Math.max(0, Math.min(990, Number(box[1]) || 0));
  const ymax = Math.max(ymin + 12, Math.min(1000, Number(box[2]) || ymin + 20));
  const xmax = Math.max(xmin + 16, Math.min(1000, Number(box[3]) || xmin + 40));

  return {
    top: Number((ymin / 10).toFixed(2)),
    left: Number((xmin / 10).toFixed(2)),
    width: Number(((xmax - xmin) / 10).toFixed(2)),
    height: Number(((ymax - ymin) / 10).toFixed(2)),
  };
}

export function normalizeBlocks(rawBlocks: unknown[]): TranslatedBlock[] {
  if (!Array.isArray(rawBlocks)) return [];
  const normalized: TranslatedBlock[] = [];
  rawBlocks.forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    const item = raw as Record<string, unknown>;
    const originalText = typeof item.originalText === "string" ? item.originalText.trim() : "";
    const translatedText =
      typeof item.translatedText === "string" ? item.translatedText.trim() : "";
    if (!originalText && !translatedText) return;

    const rawBox = Array.isArray(item.box_2d) ? item.box_2d : [0, 0, 50, 200];
    const box_2d: [number, number, number, number] = [
      Number(rawBox[0]) || 0,
      Number(rawBox[1]) || 0,
      Number(rawBox[2]) || 50,
      Number(rawBox[3]) || 200,
    ];

    normalized.push({
      id: `blk-${index}-${Math.round(box_2d[0])}-${Math.round(box_2d[1])}`,
      originalText: originalText || translatedText,
      translatedText: translatedText || originalText,
      category: typeof item.category === "string" ? item.category : "body",
      box_2d,
    });
  });

  return sortBlocksReadingOrder(normalized);
}

export function sortBlocksReadingOrder(blocks: TranslatedBlock[]): TranslatedBlock[] {
  const ROW_TOLERANCE = 22;
  return [...blocks].sort((a, b) => {
    const dy = a.box_2d[0] - b.box_2d[0];
    if (Math.abs(dy) <= ROW_TOLERANCE) {
      return a.box_2d[1] - b.box_2d[1];
    }
    return dy;
  });
}

export function formatBlocksAsText(
  blocks: TranslatedBlock[],
  includeOriginal = true
): string {
  return blocks
    .map((b) =>
      includeOriginal ? `${b.translatedText}\n(${b.originalText})` : b.translatedText
    )
    .join("\n\n");
}

export function filterHistoryEntries(
  entries: HistoryEntry[],
  query: string,
  kindFilter: "all" | "screen" | "live"
): HistoryEntry[] {
  const normalizedQuery = query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (kindFilter !== "all" && entry.kind !== kindFilter) return false;
    if (!normalizedQuery) return true;
    const targetName = getLanguageByCode(entry.targetLanguageCode).name.toLowerCase();
    const matchesMeta =
      entry.summary.toLowerCase().includes(normalizedQuery) ||
      entry.sourceLanguage.toLowerCase().includes(normalizedQuery) ||
      targetName.includes(normalizedQuery);
    if (matchesMeta) return true;
    if (entry.blocks) {
      return entry.blocks.some(
        (b) =>
          b.originalText.toLowerCase().includes(normalizedQuery) ||
          b.translatedText.toLowerCase().includes(normalizedQuery)
      );
    }
    if (entry.transcripts) {
      return entry.transcripts.some(
        (t) =>
          t.input.toLowerCase().includes(normalizedQuery) ||
          t.output.toLowerCase().includes(normalizedQuery)
      );
    }
    return false;
  });
}
