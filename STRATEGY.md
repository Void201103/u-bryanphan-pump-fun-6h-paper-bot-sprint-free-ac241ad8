# Strategi: Runner Hunter (Pump.fun 6H Paper Bot Sprint)

## 1. Intelligence — apa yang dikatakan data

Kompetisi: `pumpfun-replay/v2`, template `pumpfun-forward-6h`, ranking by **net PnL**,
modal 10 SOL, baseline house "hold cash" = **0 SOL**. Guardrail final: round trip
>= 0,01 SOL di **>= 20 koin berbeda** + max drawdown <= 50%. Hadiah $2 (top 3),
deadline entry 9 Des 2026 12:45 WIB, final 6 jam data pump.fun mulai 12:45 WIB.

Dev window (kit): 24 jam, 2–3 Nov 2026, 1.222 mint universe, 126.801 trade,
35 complete (2,9%). Fee kurva 1,25% per sisi (95 + 30 bps) + tx fee 0,000105 SOL
per order. Latency 2 slot. Cap beli per reply per mint = 1% real SOL reserve —
jadi buy 0,01 SOL butuh real SOL >= 1 SOL saat keputusan.

### Benchmark pilot (grade-local, driver process, dev window)
| Bot | Net PnL | Fills | Koin | Win rate | Drawdown | Guardrail |
|---|---|---|---|---|---|---|
| hold-cash | 0,000 SOL | 0 | 0 | — | 0 | TIDAK |
| equal-weight | −0,019 SOL | 5 | 5 | 0% | 0,009 | TIDAK |
| sniper | −0,490 SOL | 845 | 353 | 12,5% | 0,053 | YA |
| reversion | −3,949 SOL | 2.332 | 197 | 26,6% | 0,488 | YA |
| momentum | −9,610 SOL | 441 | 52 | 5,8% | 0,964 | TIDAK (DD) |

Semua pilot RUGI. Pelajaran: TP kecil + SL kecil dengan win rate rendah = EV
negatif (sniper TP +15% / SL −12% butuh win rate > 44% untuk impas, nyatanya
12,5%). Reversion beli dip 30–45% — di memecoin, dip biasanya lanjut ke −90%.
Momentum pyramiding ke 2 SOL/posisi + hold 1.500 slot menghancurkan akun (DD 96%).

### Analisis distribusi (dari dataset dev, harga = vq/vt)
Kelipatan harga MAKSIMUM setelah entry saat real SOL pertama kali >= ambang:
- ambang 1 SOL (n=765): median 1,37x; >=2x: 23,1%; >=3x: 12,5%; >=5x: 6,8%; >=10x: 4,1%
- ambang 3 SOL (n=634): >=2x: 24,9%; >=3x: 14,0%; >=5x: 7,7%
- ambang 10 SOL (n=358): >=2x: 29,1%; >=3x: 17,6%; >=5x: 10,6%

Ini angka hindsight (puncak), bukan yang bisa direalisasi — tapi menunjukkan
ekor kanan gemuk: ~1 dari 4 koin yang mencapai 1 SOL real setidaknya 2x dari
situ. Edge harus datang dari: (a) entry selektif yang menaikkan P(2x) di atas
angka unconditional ini, (b) payoff asimetris — rugi kecil, menang besar
(TP jauh di atas SL), (c) trailing stop untuk menangkap sebagian puncak,
bukan TP tetap yang memotong runner.

### Hitungan EV kasar (entry real SOL >= 1, TP +100%, SL −25%)
Unconditional: 0,15×(+0,97) − 0,85×(−0,275) ≈ −0,09 → NEGATIF tanpa filter.
Maka filter entry WAJIB menaikkan P(2x) ke ~30%+ (flow akselerasi, banyak buyer
berbeda, harga dekat high window, creator belum jual, tanpa big sell) dan
trailing stop harus menangkap > TP tetap. Target sweep: mean net PnL positif
di 4 fail key + median stress positif + ex-best-coins tetap positif.

### Risiko guardrail final
Final hanya 6 jam (~300 mint vs 1.222 di dev 24 jam). Momentum pilot hanya
52 koin/24 jam → ~13 koin/6 jam = GAGAL guardrail 20 koin. Maka bot harus
cukup aktif: target >= 100 koin berbeda di dev (→ ~25 di final 6 jam) PLUS
probe round-trip 0,01 SOL yang dipacu waktu sebagai jaring pengaman bila
entry alami tertinggal (biaya probe ≈ 0,0003 SOL/round trip).

## 2. Strategi menang (tertulis sebelum coding)

**Entry (momentum terakselerasi, bukan sniper buta, bukan beli dip):**
- Koin matang: umur >= minAge slot sejak CreateEvent (hindari bundled launch
  yang langsung dump), real SOL di [minRq, maxRq].
- Window W slot: net SOL masuk >= minNet, jumlah buy >= minBuys, buyer berbeda
  >= minBuyers, harga naik [minUp, maxUp], harga >= nearHigh × high window,
  net flow paruh baru >= accel × paruh lama (akselerasi), creator belum jual,
  tidak ada single sell besar di window, pangsa buyer terbesar dibatasi.
- Cooldown setelah exit; maks maxEntries per koin.

**Sizing (kecil dulu, tambah hanya saat kuat):**
- Buy pertama kecil (initialSol), tambah (addSol) hanya bila harga >= harga
  buy terakhir + addStep DAN posisi sedang untung (addIfUp) DAN net flow masih
  positif; total per posisi <= stakeSol; eksposur total dibatasi
  (maxExposureSol) untuk menjaga drawdown <= 50%.

**Exit (rugi kecil, menang besar):**
- Stop loss vs cost (stopLoss, mis. −25%).
- Trailing stop: setelah untung >= trailArm, jual bila nilai turun trail dari
  peak.
- Take-profit parsial: jual sebagian (tpPart) saat +tp1 (mis. +100%), sisanya
  ride dengan trailing stop (tangkap runner ke 3–5x+).
- Max hold slot; exit segera bila creator jual / big sell / flow balik negatif
  besar.
- Sells selalu max_slippage 10000 agar exit pasti terisi (lebih baik keluar
  dengan slippage daripada nyangkut).

**Determinisme:** murni fungsi batch yang masuk — tanpa jam, tanpa
Math.random, tanpa I/O; iterasi hanya Map insertion-order. Seed hanya dari
hello.seed bila butuh (tidak dipakai).

**Anti-overfit:** pilih parameter dari daerah datar grid (bukan sel terbaik
tunggal), verifikasi dengan --stress (20 copy) + 4 fail key, dan laporkan
concentration line (PnL tanpa 3 koin terbaik harus tetap >= 0 idealnya).

## 3. Implementasi
- `main.ts`: entrypoint, `runBot(createStrategy(DEFAULT_PARAMS))`.
- `strategy.ts`: implementasi sendiri (ditulis dari nol di sesi ini; ide umum
  — momentum + trailing stop + probe guardrail — dipelajari dari pilot kit,
  bukan salinan kode pilot).
- `vendor/makefun-bot.ts`: SDK shim kit, di-vendor byte-for-byte sesuai
  petunjuk SDK (di luar hitungan authorship).
- `STRATEGY.md`: file ini. `README.md`: template requirements (parent yang
  isi referral code saat submit).

## 4. Testing
- Sweep offline dengan simulator kit (`tools/sim.ts` pilot momentum) + 4 fail
  key, lalu `grade-local --driver process`, lalu `--stress 20`.
- Kriteria siap submit: dev net PnL > 0 SOL (di atas baseline hold-cash 0),
  median stress > 0, < 50% copy stress rugi, guardrail terpenuhi di dev,
  concentration: PnL tanpa 3 koin terbaik tidak negatif dalam-dalam.

## 5. Hasil sweep (simulator offline, mean 4 fail key)
Jalur tuning (semua angka SOL, dev window 24 jam):
- Default awal: −2,92 (228 trip, win 10,5%, DD 0,34)
- Exit ketat (SL 0,15, trail 0,2): −1,91
- Entry real SOL 5–15 + net flow >= 2: −0,03 (hampir impas)
- Entry real SOL 5–12 + net flow >= 3: +0,68 (daerah datar minRq 4–6: +0,67–0,69)
- SL 0,10 + trail 0,4 + TP +200%: +0,80
- Stake 0,8 / initial 0,08 / add 0,2: +1,06
- Window 20 + minBuyers 3: +1,99; window 15 + minBuyers 2: +2,17
- Accel 2 + TP part 70%: +2,24; initial 0,12: **+2,64** (worst fail key +2,46)
- Plateau: initial 0,12–0,20 dan add 0,2–0,3 identik — cap 1% real reserve
  yang mengikat sizing, bukan parameter. SL 0,10 puncak (0,08/0,12 lebih buruk).

Parameter final (di `strategy.ts`): window 15, minNetSol 3, minBuys 2,
minBuyers 2, minPriceUp 0,1, maxPriceUp 2, accel 2, nearHigh 0,95, minRqSol 5,
maxRqSol 12, minAge 100, stakeSol 0,8, initialSol 0,12, addSol 0,2, addStep 0,
stopLoss 0,1, trail 0,4, trailArm 0,5, tp1 2, tpPart 0,7, maxHold 10000,
cooldown 150, maxEntries 2, maxMain 5, maxExposureSol 5, probe 0,01 SOL
(target 100 koin / pace 6 jam).

## 6. Grade resmi (kit CLI, driver process)
- Run 1: **net PnL +2,604636588 SOL** (return +26,0%, interval 90%
  0,013..5,680 SOL), 362 fills / 135 koin / 146 round trip, win rate 10,96%,
  max drawdown 0,089, fee kurva 0,327 + tx 0,039 SOL, 2x fees masih +2,21 SOL.
  Guardrail TERPENUHI (135 koin >= 0,01 SOL, DD ok).
- Top 3 koin = 69% gains; tanpa mereka −0,11 SOL (konsentrasi tinggi tapi
  ex-best-coin masih +1,49 SOL di sim).
- Lihat handoff parent untuk result_sha256 run 1 vs 2 + hasil --stress 20.
