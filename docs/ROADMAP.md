# Roadmap 2 minggu (4 sampai 18 Desember 2026)

Tujuan akhir: SpellSpeak versi web di Vercel. Semua model jalan di browser pemain (lokal, sesuai form Section 11). Tester jauh cukup buka link.

## Gambaran besar

```
Browser pemain (laptop/HP)
  mic -> Silero VAD (ONNX) -> potong ucapan
      -> Telinga 1: zipformer ONNX yang sama dengan backend, di onnxruntime-web -> teks live + sorotan kata
      -> Telinga 2: wav2vec2 fonem (ONNX int8, onnxruntime-web) -> skor per bunyi
  game: Three.js (scene 2.5D) + GSAP (tween)

Vercel        : hanya file statis (HTML, JS, gambar). Tidak ada inference di server.
Hugging Face  : tempat file model .onnx milik kita, diunduh browser sekali lalu di-cache.
Python backend: tetap ada sebagai "lab" untuk rekam data, eksperimen, benchmark.
Godot         : versi desktop lama, dihapus dari repo pada 10 Desember 2026.
```

Kenapa model di Hugging Face, bukan di Vercel: file model besar, dan yang diambil dari HF hanya bobot model. Inference tetap di browser, jadi ini bukan API.

## Status 5 Desember 2026

Hari 1 sampai 3 selesai di folder `web/` (lihat `web/README.md`):

- Telinga 1 jalan di browser. Tidak ada build WebAssembly resmi sherpa-onnx untuk ASR streaming English, jadi fbank dan decoder ditulis ulang di TypeScript di atas onnxruntime-web. `npm run check:asr` membuktikan transkripnya sama dengan pipeline Python pada 10 clip referensi.
- Scroll Reading jalan: sorotan kata live, hasil per kata, WER, latihan kata, ekspor data untuk user testing.
- Tes browser sungguhan (Edge, mic palsu dari file WAV) lolos untuk build dev dan build produksi yang mengunduh model dari Hugging Face. Setelah kunjungan pertama, model dimuat dari cache browser tanpa request ke Hugging Face.
- Belum: deploy ke Vercel (perlu akun tim), Telinga 2 di browser (hari 3 sampai 4), tes dengan suara manusia sungguhan lewat mic.

Tambahan 5 Desember (setelah tes suara pertama oleh Dian): hutan digambar ulang sebagai vektor (tajam di semua layar), pose kucing yang tertukar diperbaiki, kucing berkedip dan bergerak, bab 4 dan total 23 mantra, mode Tantangan Kilat, bantuan bertahap di latihan kata. Istilah di layar: "Mantra".

## Mode game

1. **Scroll Reading (utama, dikerjakan duluan).** Pemain membaca 1 sampai 3 kalimat. Kata menyala satu per satu selagi dibaca. Kata yang meleset jadi kuning. Ini yang membuat real-time dan WER kelihatan.
2. **Battle (latihan).** Kata kuning dari scroll masuk ke sini. Dilatih per bunyi, dengan tombol dengar.

## Tampilan pengucapan

Tidak ada simbol IPA di layar utama (θ terlihat seperti angka 0). Setiap kata punya ejaan mudah yang ditulis tangan di bank kata, misalnya `think -> "thingk"`, `cat -> "ket"`. Bunyi yang dilatih diberi warna dan bisa diketuk untuk didengar. Umpan balik pakai kalimat, misalnya "bunyi **th** terdengar seperti **t**, coba lidah di antara gigi". IPA tetap ada di menu pengaturan untuk yang mau.

## Langkah demi langkah

Setiap langkah punya gerbang. Jangan lanjut kalau gerbangnya belum lolos.

| Hari | Langkah | Gerbang (bukti selesai) |
| --- | --- | --- |
| 1 | Kerangka web (`web/`, Vite + TypeScript), deploy kosong ke Vercel | Link Vercel terbuka |
| 1 sampai 2 | Telinga 1 di browser: sherpa-onnx WebAssembly streaming | Teks parsial muncul selagi bicara, dengan WiFi dimatikan setelah halaman terbuka |
| 2 sampai 3 | Scroll Reading versi polos: sorotan kata + hasil hijau/kuning + WER kalimat | Satu kalimat bisa dibaca sampai selesai |
| 3 sampai 4 | Telinga 2: ekspor wav2vec2 ke ONNX int8 (script Python), jalankan di onnxruntime-web, ukur waktunya | Angka waktu dari script, disimpan di `results/` |
| 4 | **Keputusan**: kalau Telinga 2 terlalu lambat di browser, cari model fonem yang lebih kecil atau skor bunyi hanya di mode Battle | Keputusan ditulis di sini |
| 5 sampai 7 | Battle mode di web, ejaan mudah, animasi (lihat bawah) | Satu sesi main penuh dari awal sampai akhir |
| 5 sampai 8 | Paralel: rekam kalimat scroll dari minimal 5 penutur (sekarang baru S01, kata saja). Jalankan NB01, NB03, NB04 | File JSON hasil di `results/` |
| 8 sampai 11 | User testing 5 mahasiswa lewat link Vercel + form kuesioner + wawancara singkat (video call boleh) | Data asli tester, lihat `docs/USER_TESTING.md` |
| 11 sampai 14 | Report bab 1 sampai 8, AI Usage Log, video demo (Remotion opsional) | Semua angka bisa ditelusuri ke file di `results/` |

Penting untuk report: eksperimen WER/PER harus memakai **file ONNX yang sama** dengan yang dipakai web. Kalau web pakai int8 dan eksperimen pakai fp32, angka di report tidak menggambarkan app.

## Animasi (supaya tidak flat)

- Scene 2.5D dengan Three.js: latar hutan beberapa lapis yang bergerak beda kecepatan (parallax), kamera sedikit bergoyang, cahaya dan partikel sihir.
- Karakter dari PNG yang ada, dihidupkan lewat kode: napas (skala naik turun pelan), squash and stretch saat cast, berkedip, bergoyang saat kena serangan.
- Hadiah langsung: kata benar memercik cahaya, combo berturut-turut, streak harian, teman yang dibebaskan menari.
- Tidak ada skor merah atau peringkat antar pemain. Yang dihargai konsistensi.
- Kalau ingin karakter yang benar-benar beranimasi (tangan, telinga, ekor bergerak sendiri), gambar karakter perlu dipecah per bagian oleh desainer. Ini opsional.
- Remotion untuk membuat video demo/trailer, bukan untuk di dalam game.

## Risiko terbesar

1. Telinga 2 (wav2vec2 besar) mungkin lambat atau terlalu berat diunduh di browser. Diukur di hari 3 sampai 4, bukan ditebak.
2. Data penutur baru 1 orang. Rekaman 5 penutur harus mulai paling lambat hari 5.
3. Model Telinga 1 dilatih di LibriSpeech (penutur asli). Bisa salah dengar aksen Indonesia. Ini bahan analisis di report, bukan sesuatu untuk disembunyikan.
