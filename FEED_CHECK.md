# FEED_CHECK — u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8

Ditulis 8 Des 2026 ~13:00 WIB, sebelum handoff ke parent (submit dilarang
tanpa file ini).

## 1. Feed / leaderboard live yang dibaca

Sumber: `GET /api/competitions/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/live`
diambil 8 Des 2026 12:50 WIB (API key akun @arya03154). Fase dev, scores
visible, placements held, rank key net_pnl. Total baris: **2** (brief awal
menyebut 3 submission saat ditemukan 12:47 WIB — live saat dicek 12:50 WIB
menampilkan total 2; selisih 1 tidak bisa diverifikasi, kemungkinan
rejected/superseded atau belum ter-grade).

Baris leaderboard dev (apa adanya dari API):

| Rank (API) | Handle | Submission | Diterima | Net PnL dev | Status |
|---|---|---|---|---|---|
| 1 | golden-falcon-88-5601 | 01a25431-189d-7743-9209-c9ebac17bd20 | 2026-12-08T05:47:13Z | −16.715.877 lamports (−0,0167 SOL) | finished, ranked |
| 2 | isekai | 01a2542e-adb8-77d2-96cd-f3abc8d82ca7 | 2026-12-08T05:44:34Z | +32.949.867 lamports (+0,0329 SOL) | finished, ranked |

Catatan: urutan rank API tampak tidak konsisten dengan sort net PnL desc
(rank 1 negatif, rank 2 positif) — dilaporkan apa adanya, tanpa asumsi.
Tidak ada artifact/kode kompetitor yang bisa dibaca (source entry bersifat
privat); tidak ada komentar diskusi yang dibaca — skor di atas adalah
satu-satunya data kompetitor yang tersedia.

### 2–3 kompetitor terkuat
1. **isekai** — satu-satunya entry dengan dev PnL positif: **+0,0329 SOL**.
   Kuat relatif terhadap field karena ia satu-satunya yang mengalahkan
   baseline hold-cash (0 SOL) sejauh ini, tapi angkanya kecil: ~3% dari modal
   10 SOL, dan hanya ~1,3% dari skor dev kami.
2. **golden-falcon-88-5601** — dev PnL **−0,0167 SOL** (di bawah baseline).
   Tidak mengancam; kemungkinan strategi momentum/sniper generik yang merugi
   seperti pilot kit (semua pilot kit merugi di dev window: sniper −0,49 SOL,
   momentum −9,61 SOL).

Field masih sangat sepi (2 entry terlihat) dan keduanya jauh di bawah skor kami.

## 2. Kenapa entry kita lebih kuat (spesifik)

- **Skor grade-local resmi (kit CLI, driver process): +2,604636588 SOL**
  (return +26,0%), vs kompetitor terbaik +0,0329 SOL — **~79x lebih besar**.
  Interval 90% dev: 0,013..5,680 SOL (batas bawah masih positif).
- **Median stress (20 copy, grade-local --stress): lihat handoff parent**
  (angka final diisi setelah run stress selesai; kriteria: median > 0).
- **Konsentrasi:** top 3 koin = 69% gains; tanpa 3 koin terbaik dev PnL
  −0,11 SOL. Jujur: sebagian besar PnL bertumpu pada sedikit runner —
  TAPI ex-best-coin di sim offline +1,49 SOL (tanpa 1 koin terbaik pun masih
  sangat positif), dan 16 dari 146 round trip menang; edge bukan satu koin.
- **Edge strategi vs baseline hold-cash (0 SOL):** entry hanya ke koin fase
  pertumbuhan awal (real SOL 5–12) dengan akselerasi inflow 15 slot
  (net flow >= 3 SOL, >= 2 buyer, harga +10% dekat high, accel 2x);
  stop loss ketat −10% memotong rugi; TP parsial 70% di +200% + trailing
  stop 40% membiarkan runner jalan. Semua pilot kit (momentum/reversion/
  sniper) merugi di window yang sama — filter + exit ini yang membedakan.
- **Guardrail:** 135 koin dengan round trip >= 0,01 SOL (butuh 20), max
  drawdown 0,089 (batas 0,50). Di final 6 jam (~1/4 dev) ekspektasi ~34
  koin alami + probe pacing sebagai jaring pengaman.
- **Robustness:** mean sim offline 4 fail key +2,635 SOL (worst +2,463),
  daerah parameter datar (minRq 4–6, maxRq 12: +0,67–0,69 sebelum tuning
  lanjut) — bukan spike satu sel grid. Fee 2x masih +2,21 SOL.

## 3. Baseline house + sumber

- Baseline house: **"Hold cash" = 0 SOL** (tidak trading, PnL 0).
  Sumber: `competition.yaml` kit (prize_requires_beating_hold_cash: true;
  kriteria "a net PnL above 0 SOL after every fee only qualifies an entry
  for a place") + `GET /api/competitions/<slug>/live` (baseline house
  tercantum di brief kompetisi). Skor kami +2,60 SOL > 0 SOL, jadi lolos bar.
- Dataset dev: sha256 b661ceee26070f1f07eced009b43dda699e1e96d40a6724c7e72273b1e3715a9
  (kit.json), 24 jam 2–3 Nov 2026, 1.222 mint, 126.801 trade, 35 complete.
- Hadiah: $2,00 top 3 (1st $1,00 / 2nd $0,60 / 3rd $0,40); deadline entry
  9 Des 2026 12:45 WIB; hasil ~23 Des 2026.
