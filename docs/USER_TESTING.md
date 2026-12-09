# User testing SpellSpeak

Panduan untuk tim saat menguji aplikasi dengan target user. Form tugas meminta minimal 5 target user asli. Semua jawaban dicatat apa adanya. Jangan pernah mengarang tester, jawaban, atau angka.

## Target user

Mahasiswa Indonesia yang belajar berbicara bahasa Inggris dan ingin pelafalannya mendekati native, terutama bunyi /θ/, /ð/, /v/ vs /f/, /æ/ vs /ɛ/, dan konsonan akhir. Tester tidak boleh anggota tim.

Catat per tester (tanpa nama asli): kode `U1` sampai `U5`, umur kisaran, jurusan, lama belajar bahasa Inggris, dan penilaian diri level speaking (1 sampai 5).

## Persiapan

1. Laptop yang sama untuk semua tester. Catat mic dan ruangannya.
2. Buka https://spell-speak.vercel.app/ di Chrome atau Edge, izinkan mikrofon, dan tunggu model selesai dimuat.
3. Pastikan data latihan lama sudah diunduh dan tester mulai dari game baru.
4. Minta consent lisan atau tertulis: sesi direkam sebagai catatan dan angka game, tidak ada nama, data hanya untuk tugas kuliah.

## Task (sekitar 15 menit per tester)

| No | Task | Yang diamati |
| --- | --- | --- |
| T1 | Baca layar judul tanpa dibantu, lalu mulai Stage 1 | Apakah cara main dipahami tanpa penjelasan |
| T2 | Kalahkan 4 ghoul di Stage 1 | Apakah transkrip live terlihat saat bicara, berapa kali timeout atau fizzle |
| T3 | Saat spell fizzle, baca rune dan tip, lalu coba lagi kata yang sama | Apakah tester paham bunyi mana yang salah, apakah percobaan berikutnya berubah |
| T4 | Mainkan Stage 2 sampai bertemu boss | Apakah tekanan ghoul berjalan terasa adil, apakah jeda skor terasa lambat |
| T5 | Lihat layar ringkasan di akhir stage | Apakah ringkasan bunyi yang tertukar dipahami dan berguna |

## Lembar observasi (diisi tim)

Satu lembar per tester:

| Kolom | Isi |
| --- | --- |
| Tester | U1 |
| Waktu mulai dan selesai | |
| Task selesai tanpa bantuan | T1 ya/tidak, T2 ya/tidak, ... |
| Kebingungan yang terlihat | kutip kata tester bila ada |
| Masalah pengenalan | contoh: ucapan benar menurut tester tapi dinilai salah |
| Masalah latency | contoh: tester menunggu skor dan bertanya |
| Catatan lain | |

Data angka per mantra otomatis tersimpan di browser. Setelah tiap tester, buka Pengaturan, tekan "Unduh data latihan", dan beri nama file `U1_attempts.json`, dan seterusnya. File itu berisi transkrip dan angka, tanpa audio.

## Kuesioner (skala 1 sampai 5)

1 = sangat tidak setuju, 5 = sangat setuju. Empat item pertama sama dengan contoh tabel di form tugas.

| No | Pernyataan |
| --- | --- |
| Q1 Ease of Use | Aplikasi ini mudah digunakan tanpa banyak penjelasan. |
| Q2 Responsiveness | Teks muncul cukup cepat saat saya berbicara. |
| Q3 Transcription Quality | Teks yang muncul sesuai dengan yang saya ucapkan. |
| Q4 Overall Satisfaction | Secara keseluruhan saya puas dengan aplikasi ini. |
| Q5 Feedback Usefulness | Rune dan tip membantu saya tahu bunyi mana yang perlu diperbaiki. |
| Q6 Fairness | Penilaian pelafalan terasa adil. |
| Q7 Motivation | Bentuk game membuat saya mau latihan lebih lama. |
| Q8 Reuse | Saya mau memakai aplikasi ini lagi untuk latihan. |

## Wawancara singkat (5 menit)

1. Bagian mana yang paling membantu latihan pelafalan kamu?
2. Kapan kamu merasa penilaiannya salah? Ceritakan kata dan apa yang kamu ucapkan.
3. Apakah ada saat kamu menunggu terlalu lama? Di bagian mana?
4. Apa yang membingungkan di layar?
5. Fitur apa yang kamu harapkan ada?

## Analisis untuk report (bab 6 dan 7)

1. Tabel skor Q1 sampai Q8 per tester, lalu median per item. Hanya dari jawaban asli.
2. Kelompokkan jawaban wawancara dan catatan observasi: usability, recognition, latency, interaksi membingungkan, fitur berguna, fitur yang kurang.
3. Hubungkan dengan hasil teknis. Contoh pola: tester bilang /θ/ sering dianggap salah, lalu cek apakah `NB01_top_substitutions` juga menunjukkan /θ/ paling sering tertukar, dan apakah baseline native juga salah di bunyi itu.
4. Tulis kekuatan, kelemahan, dan rekomendasi perbaikan dari gabungan keduanya.
