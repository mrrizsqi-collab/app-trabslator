# LayarTranslate

**LayarTranslate** adalah aplikasi web penerjemah layar interaktif dan terjemahan suara langsung (*real-time speech-to-speech*) yang ditenagai oleh Gemini API melalui arsitektur full-stack React + Express + WebSocket.

---

## Fitur Utama

### 1. Terjemahan Layar Instan
- **Berbagi Layar Langsung (*Screen Share*)**: Tangkap jendela aplikasi atau tab browser menggunakan `getDisplayMedia`, lengkap dengan opsi tangkap manual maupun otomatis setiap 4,5 detik.
- **Unggah, Seret & Tempel Gambar**: Mendukung unggah file gambar (`PNG`, `JPG`, `WEBP`), *drag-and-drop*, serta tempel tangkapan layar langsung dari clipboard (`Ctrl+V`).
- **Contoh Layar Siap Uji**: Dilengkapi gambar contoh bawaan (*Menu Kafe Jepang* dan *Panduan Teknis Produk*) untuk langsung menguji ekstraksi teks dan terjemahan.
- **3 Mode Tampilan**:
  - **Overlay Visual**: Menampilkan teks terjemahan tepat di atas koordinat posisi teks asli dengan pengaturan opasitas (55%–100%).
  - **Berdampingan (*Split*)**: Menyorot kotak bernomor pada gambar yang terhubung dengan daftar blok teks di panel kanan.
  - **Gambar Asli**: Menampilkan gambar sumber tanpa lapisan overlay.
- **Ekspor Hasil**: Salin terjemahan per blok, salin seluruh hasil terjemahan, atau unduh sebagai file `.txt`.

### 2. Terjemahan Suara Langsung (*Live Speech-to-Speech*)
- **Streaming Audio Dua Arah**: Menggunakan WebSocket (`/live`) yang menjembatani audio mikrofon (`PCM 16kHz`) ke Gemini Live API (`gemini-3.5-live-translate-preview`) dan memutar audio hasil terjemahan (`PCM 24kHz`) secara berlatensi rendah.
- **Visualisasi Gelombang Audio**: Kanvas *waveform* real-time untuk memantau level masukan mikrofon dan keluaran suara terjemahan.
- **Transkrip Percakapan Langsung**: Menampilkan transkripsi ucapan asli dan hasil terjemahannya per giliran (*turn*), termasuk opsi **Ulangi input bahasa tujuan** dan ekspor transkrip ke `.txt`.

### 3. Riwayat Lokal
- Menyimpan riwayat hasil terjemahan layar (beserta thumbnail dan blok teks) maupun sesi suara langsung di `localStorage` browser (maksimal 25 entri terbaru).
- Mendukung pencarian teks/bahasa, filter kategori (**Semua**, **Layar**, **Suara**), pemulihan ulang hasil terjemahan layar ke kanvas, salin cepat, dan hapus riwayat.

---

## Bahasa yang Didukung

LayarTranslate mendukung terjemahan ke 18 bahasa tujuan:
- Bahasa Indonesia (`id`)
- Inggris (`en`)
- Jepang (`ja`)
- Korea (`ko`)
- Mandarin (`zh`)
- Arab (`ar`)
- Spanyol (`es`)
- Prancis (`fr`)
- Jerman (`de`)
- Thailand (`th`)
- Vietnam (`vi`)
- Melayu (`ms`)
- Hindi (`hi`)
- Portugis (`pt`)
- Rusia (`ru`)
- Italia (`it`)
- Belanda (`nl`)
- Turki (`tr`)

---

## Teknologi yang Digunakan

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide React
- **Backend**: Node.js, Express, `ws` (WebSocket Server), `tsx`
- **AI SDK**: `@google/genai`
  - Terjemahan layar terstruktur (`box_2d` 0–1000 & blok teks) melalui `/api/translate-screen`
  - Terjemahan suara langsung melalui Gemini Live API (`/live`)

---

## Struktur Proyek

```text
├── index.html                  # Entry HTML & metadata halaman
├── package.json                # Dependensi dan skrip npm
├── server.ts                   # Server Express, API terjemahan layar, & WebSocket /live
├── vite.config.ts              # Konfigurasi Vite & Tailwind CSS
├── .env.example                # Contoh variabel lingkungan
└── src/
    ├── App.tsx                 # State utama, navigasi tab, & penyimpanan riwayat lokal
    ├── main.tsx                # Titik masuk React
    ├── index.css               # Konfigurasi tema & font Tailwind CSS
    ├── assets/images/          # Gambar contoh bawaan
    ├── components/
    │   ├── TopBar.tsx          # Bilah navigasi atas & tombol Bagikan Layar
    │   ├── ScreenTranslator.tsx# Workspace terjemahan layar & overlay visual
    │   ├── LiveTranslator.tsx  # Workspace terjemahan suara langsung & waveform
    │   └── HistoryPanel.tsx    # Daftar, filter, dan pencarian riwayat lokal
    └── utils/
        ├── audioPcm.ts         # Konversi PCM Float32/Int16, Base64, & kalkulasi RMS
        ├── audioPcm.test.ts    # Unit test utilitas audio PCM
        ├── screenOverlay.ts    # Konversi koordinat box_2d, normalisasi blok, & filter riwayat
        └── screenOverlay.test.ts # Unit test utilitas overlay & riwayat
```

---

## Prasyarat & Konfigurasi

1. **Node.js** (disarankan versi 20 atau lebih baru).
2. **Kunci API Gemini (`GEMINI_API_KEY`)**.

Salin `.env.example` menjadi `.env` (atau atur variabel lingkungan pada platform hosting Anda):

```env
GEMINI_API_KEY="MASUKKAN_API_KEY_GEMINI_ANDA"
APP_URL="http://localhost:3000"
```

---

## Cara Menjalankan

### 1. Instalasi Dependensi
```bash
npm install
```

### 2. Menjalankan di Mode Pengembangan
Menjalankan server Express sekaligus middleware Vite pada port `3000`:
```bash
npm run dev
```
Buka browser dan akses `http://localhost:3000`.

### 3. Build & Menjalankan Mode Produksi
```bash
npm run build
npm start
```

### 4. Pemeriksaan Tipe & Unit Test
```bash
# Cek TypeScript (lint)
npm run lint

# Jalankan unit test
npx tsx --test src/utils/audioPcm.test.ts
npx tsx --test src/utils/screenOverlay.test.ts
```

---

## Ringkasan Endpoint Server

- `GET /api/health` — Memeriksa status server dan ketersediaan `GEMINI_API_KEY`.
- `POST /api/translate-screen` — Menerima gambar (`imageData`, `mimeType`) serta bahasa tujuan (`targetLanguageCode`, `targetLanguageName`), lalu mengembalikan `sourceLanguage`, `summary`, dan daftar `blocks` beserta koordinat `box_2d`.
- `WS /live` — Koneksi WebSocket dua arah untuk mengirim frame audio `PCM 16kHz` dari mikrofon dan menerima transkripsi serta audio terjemahan `PCM 24kHz`.
