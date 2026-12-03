import test from "node:test";
import assert from "node:assert/strict";
import {
  box2dToPercentRect,
  normalizeBlocks,
  sortBlocksReadingOrder,
  formatBlocksAsText,
  filterHistoryEntries,
  getLanguageByCode,
  type TranslatedBlock,
  type HistoryEntry,
} from "./screenOverlay";

test("box2dToPercentRect converts normalized 0-1000 coordinates to clamped percentages", () => {
  const rect = box2dToPercentRect([100, 250, 300, 750]);
  assert.deepEqual(rect, { top: 10, left: 25, width: 50, height: 20 });

  const clamped = box2dToPercentRect([-50, -10, 1200, 1100]);
  assert.equal(clamped.top, 0);
  assert.equal(clamped.left, 0);
  assert.equal(clamped.height, 100);
  assert.equal(clamped.width, 100);
});

test("sortBlocksReadingOrder sorts top-to-bottom and left-to-right within row tolerance", () => {
  const blocks: TranslatedBlock[] = [
    {
      id: "right",
      originalText: "Right",
      translatedText: "Kanan",
      category: "label",
      box_2d: [108, 600, 140, 800],
    },
    {
      id: "bottom",
      originalText: "Bottom",
      translatedText: "Bawah",
      category: "body",
      box_2d: [400, 100, 450, 500],
    },
    {
      id: "left",
      originalText: "Left",
      translatedText: "Kiri",
      category: "label",
      box_2d: [100, 100, 140, 300],
    },
  ];
  const sorted = sortBlocksReadingOrder(blocks);
  assert.deepEqual(
    sorted.map((b) => b.id),
    ["left", "right", "bottom"]
  );
});

test("normalizeBlocks filters empty rows and assigns deterministic IDs", () => {
  const normalized = normalizeBlocks([
    { originalText: "", translatedText: "", box_2d: [0, 0, 10, 10] },
    {
      originalText: "Menu",
      translatedText: "Daftar Menu",
      category: "heading",
      box_2d: [50, 100, 100, 300],
    },
  ]);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].translatedText, "Daftar Menu");
  assert.equal(normalized[0].category, "heading");
});

test("formatBlocksAsText formats translation output cleanly", () => {
  const blocks: TranslatedBlock[] = [
    {
      id: "1",
      originalText: "Ramen",
      translatedText: "Mi Ramen",
      category: "heading",
      box_2d: [0, 0, 100, 200],
    },
  ];
  assert.equal(formatBlocksAsText(blocks, false), "Mi Ramen");
  assert.equal(formatBlocksAsText(blocks, true), "Mi Ramen\n(Ramen)");
});

test("filterHistoryEntries filters by kind and text query", () => {
  const entries: HistoryEntry[] = [
    {
      id: "h1",
      kind: "screen",
      createdAt: 1000,
      targetLanguageCode: "id",
      sourceLanguage: "Jepang",
      summary: "Menu Kafe En",
      itemCount: 5,
      blocks: [
        {
          id: "b1",
          originalText: "Matcha Latte",
          translatedText: "Matcha Latte",
          category: "label",
          box_2d: [0, 0, 10, 10],
        },
      ],
    },
    {
      id: "h2",
      kind: "live",
      createdAt: 2000,
      targetLanguageCode: "en",
      sourceLanguage: "Terdeteksi Otomatis",
      summary: "Sesi percakapan langsung",
      itemCount: 2,
      transcripts: [{ id: "t1", input: "Halo", output: "Hello", timestamp: 2000 }],
    },
  ];

  assert.equal(filterHistoryEntries(entries, "", "all").length, 2);
  assert.equal(filterHistoryEntries(entries, "", "live").length, 1);
  assert.equal(filterHistoryEntries(entries, "matcha", "all").length, 1);
  assert.equal(filterHistoryEntries(entries, "hello", "live").length, 1);
  assert.equal(getLanguageByCode("ja").name, "Jepang");
});
