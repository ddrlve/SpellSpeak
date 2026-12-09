# Cara Run SpellSpeak

Panduan singkat untuk dibaca ulang. Detail eksperimen ada di `docs/NOTEBOOKS.md`.

## 0. Game (web)

Game ada di https://spell-speak.vercel.app/. Semua pengenalan suara jalan di browser pemain. Untuk menjalankan di laptop:

```powershell
cd web
npm install
npm run dev                        # http://localhost:5173, model dari ../models (python backend/download_models.py sekali)
npm test
```

Detail ada di `web/README.md`.

## 1. Backend Python (lab, laptop CPU)

Backend dipakai untuk rekam data, Jalur B (fonem wav2vec2), eksperimen, dan benchmark. Game web tidak memakainya.

```powershell
cd backend
pip install -r requirements.txt
python download_models.py          # sekali saja, butuh internet. Setelah ini app jalan offline
python per.py                      # selftest PER, harus print "per.py selftest OK"
python -m pytest -q                # semua test
python server.py                   # backend asli di ws://127.0.0.1:8765
```

Tunggu sampai muncul `SpellSpeak backend (real)` (load model butuh waktu). Client UI lama (Godot) sudah dihapus, jadi server ini sekarang untuk tes dan eksperimen.

Status backend sekarang:
- NYATA: mic, endpoint Silero VAD, Jalur A (`partial`, zipformer streaming), Jalur B (`score`, wav2vec2 fonem + `per.py`).
- `python server.py --mock`: hanya untuk kerja UI tanpa model. `partial` dan `score` palsu dan membawa `"mock": true`.
- Parameter VAD masih PLACEHOLDER.

Cek Jalur A dari file: `python jalur_a.py file.wav` mencetak teks partial selagi audio mengalir.

Tes kepercayaan model (lihat `docs/TRUST_TEST.md`): tiap pelabel menjalankan `python label_clips.py --labeler L1`, lalu `python trust_eval.py` menulis `results/trust_eval.json`.

Server kedua untuk tes tanpa mengganggu server utama: `$env:SPELLSPEAK_PORT=8766; python server.py --replay clip.wav`.

Cara cek endpoint dengan mic asli: jalankan `python server.py`, tekan Cast, ucapkan satu kata, lalu diam.
Setelah diam melebihi `hesitation_ms`, `endpoint` terkirim. Kalau tidak ada suara sama sekali sampai `timeout_s`,
server kirim `{"type":"error","detail":"timeout: no speech"}`.

Parameter VAD ada di satu file: `backend/vad_config.json`, per tier. Semua nilainya `UNCALIBRATED`
(placeholder, bukan hasil kalibrasi) dan server mencetak peringatan di stderr. Kata yang tidak ada di
`backend/words.json` memakai `default_tier` dan server mencetak peringatan sekali per kata.
Weights Silero ikut paket pip `silero-vad`, tidak ada download dan tidak masuk git.

Tes logika endpoint (audio sintetis, bukan klaim akurasi): `cd backend && python -m pytest -q`.

Script yang memang harus jalan di laptop (bukan Kaggle):

```powershell
python backend/record_clips.py --speaker S01     # rekam clip sendiri, butuh consent, hasil ke data/own
python backend/bench_rtf.py clip1.wav clip2.wav  # gate RTF Jalur B di CPU laptop terlemah
```

`espeak-ng` harus terinstall di OS supaya phonemizer jalan.

## 2. Kaggle

Penting: notebook melakukan `git clone` dari GitHub. Push dulu sebelum run.
Kalau repo private, upload folder repo sebagai private Kaggle Dataset `spellspeak-code`.

Langkah per notebook:
1. Kaggle: New Notebook, File, Import Notebook, pilih `kaggle/NBxx.ipynb`.
2. Settings: Internet ON. Accelerator sesuai cell pertama notebook (GPU T4 atau none).
3. Add Input: pasang dataset yang dibutuhkan (tabel di bawah).
4. Run All.
5. Download `/kaggle/working/results/`, copy isinya ke `results/` di repo, commit.

## 3. Dataset yang dibutuhkan

Semua dataset di bawah dibuat sendiri sebagai private Kaggle Dataset.

| Notebook | Dataset wajib | Accelerator | Bisa run sebelum rekam? |
| --- | --- | --- | --- |
| NB00_setup | tidak ada | none | ya |
| NB02_scratch_kws | tidak ada (Speech Commands didownload otomatis, sekitar 2.3 GB) | GPU T4 | ya |
| NB01_pretrained_phoneme_eval | `spellspeak-own-clips` (opsional `l2-arctic`) | GPU T4 | tidak |
| NB03_asr_stream_eval | `spellspeak-own-clips` | none | tidak |
| NB04_noise_conditions | `spellspeak-own-clips` + `demand` (folder noise .wav) | GPU T4 | tidak |
| NB06_results_report | `spellspeak-results` (folder `results/` repo) | none | setelah ada JSON |

Isi dataset:
- `spellspeak-own-clips`: isi folder `data/own` dari `record_clips.py`, yaitu `metadata.csv` dan `wav/`. Hanya speaker asli dengan consent.
- `l2-arctic`: folder speaker L2-ARCTIC (`<spk>/wav`, `<spk>/annotation`). Lisensi CC BY-NC 4.0.
- `demand`: file noise `.wav` dari DEMAND atau subset noise MUSAN.
- `spellspeak-results`: folder `results/` dari repo.

Kalau dataset wajib belum dipasang, notebook berhenti dengan `FileNotFoundError`. Notebook tidak pernah memalsukan data.

## 4. Fungsi tiap notebook

| Notebook | Fungsi | Output |
| --- | --- | --- |
| NB00_setup | Cek GPU dan versi, install espeak-ng, cek kata di `words.json` bisa di-phonemize dan tokennya ada di vocab wav2vec2, inventaris data | `NB00_setup.json`, `NB00_words_validation.csv` |
| NB01_pretrained_phoneme_eval | Jalur B zero-shot: PER (S/D/I/N) di rekaman sendiri, RTF di T4, CPU fp32, CPU int8. Opsional PER vs label manusia L2-ARCTIC | `NB01_*.json`, `NB01_per_clip.csv` |
| NB02_scratch_kws | CNN kecil dilatih dari nol di Speech Commands (35 kelas). Lengan "scratch" untuk perbandingan scratch vs pretrained | `NB02_scratch_kws.json`, `kws_scratch.pt` |
| NB03_asr_stream_eval | Jalur A: sherpa zipformer vs Vosk, streaming chunk 100 ms real-time. WER, latency partial pertama dan stabil, RTF, dengan dan tanpa hotwords | `NB03_*.json`, `NB03_per_clip.csv` |
| NB04_noise_conditions | Clip sendiri dicampur noise SNR 20/10/5 dB (seed tetap), ukur ulang PER dan WER | `NB04_*.json`, `NB04_per_clip.csv` |
| NB06_results_report | Baca semua `results/*.json`, buat tabel dan grafik. Tidak menghitung angka baru | `report_tables.md`, `fig_noise.png` |

NB05 (fine-tune, stretch) belum dibuat.

## 5. Urutan kerja yang disarankan

1. Push repo ke GitHub.
2. Run NB00 dan NB02 di Kaggle (tidak butuh rekaman).
3. Rekam clip dengan `record_clips.py`, upload sebagai `spellspeak-own-clips`.
4. Run `bench_rtf.py` di laptop terlemah. Ini gate Jalur B.
5. Run NB01 dan NB03, lalu NB04.
6. Copy semua `results/` ke repo, run NB06 untuk tabel laporan.

## 6. Catatan penting

- RTF dari CPU Kaggle bukan RTF laptop. Klaim real-time di laporan harus dari `bench_rtf.py` di laptop.
- `PER_MARGIN` di NB01 diisi sebelum melihat hasil. Kalau `None`, notebook hanya melapor tanpa verdict int8.
- Tabel ARPAbet ke IPA di NB01 masih draf. Cek dulu sebelum PER L2-ARCTIC dipakai di laporan.
- Angka hanya boleh masuk laporan kalau berasal dari file di `results/` yang dibuat oleh script atau notebook.
