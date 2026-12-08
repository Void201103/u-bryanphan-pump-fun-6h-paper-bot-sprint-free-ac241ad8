// Runner Hunter: momentum-terakselerasi dengan payoff asimetris di pump.fun.
//
// Ide: sebagian besar koin pump.fun mati; segelintir runner naik 2-10x. Bot ini
// membeli kecil ke koin yang menunjukkan akselerasi inflow (banyak buyer
// berbeda, harga dekat high window, paruh baru flow lebih besar dari paruh
// lama), memotong rugi cepat (stop loss), menjual sebagian saat +100%, dan
// membiarkan sisanya ride dengan trailing stop sampai completion atau
// pembalikan. Probe round-trip 0,01 SOL menjaga guardrail 20 koin bila entry
// alami tertinggal.
//
// Murni fungsi dari batch yang masuk: tanpa jam, tanpa Math.random, tanpa I/O,
// iterasi hanya Map insertion-order — dua run grade menghasilkan log identik.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** Entry window dalam slot. */
  window: number;
  /** Net buy SOL (buy minus sell) selama window. */
  minNetSol: number;
  /** Jumlah trade buy dalam window. */
  minBuys: number;
  /** Jumlah wallet buyer berbeda dalam window. */
  minBuyers: number;
  /** Kenaikan harga minimal selama window (fraksi). */
  minPriceUp: number;
  /** Kenaikan harga maksimal selama window (lewati yang sudah lari terlalu jauh). */
  maxPriceUp: number;
  /** Net flow paruh baru minimal = accel x paruh lama (akselerasi). */
  accel: number;
  /** Harga sekarang minimal = nearHigh x high window. */
  nearHigh: number;
  /** Pangsa SOL buy maksimal satu wallet (1 = mati). */
  maxBuyerShare: number;
  /** Real SOL saat entry: [minRqSol, maxRqSol]. */
  minRqSol: number;
  maxRqSol: number;
  /** Slot sejak CreateEvent sebelum boleh entry. */
  minAge: number;
  /** Total SOL maksimal per posisi. */
  stakeSol: number;
  /** Buy pertama per posisi (SOL). */
  initialSol: number;
  /** Tiap buy tambahan (SOL). */
  addSol: number;
  /** Tambah hanya bila harga >= harga buy terakhir x (1 + addStep). */
  addStep: number;
  /** Tambah hanya bila nilai posisi >= cost x (1 + addIfUp). */
  addIfUp: number;
  /** Tambah hanya bila net flow window >= addNetSol. */
  addNetSol: number;
  /** Buy terkecil yang layak dikirim (SOL). */
  minBuySol: number;
  /** Slippage buy (bps); sell selalu 10000. */
  buySlipBps: number;
  /** Stop loss vs cost (fraksi). */
  stopLoss: number;
  /** Trailing stop: jual bila nilai turun trail dari peak. */
  trail: number;
  /** Trailing stop aktif setelah nilai >= cost x (1 + trailArm). */
  trailArm: number;
  /** Jual sebagian saat nilai >= cost x (1 + tp1): tpPart fraksi token dijual. */
  tp1: number;
  tpPart: number;
  /** Window flow untuk exit fade (slot). */
  fadeWindow: number;
  /** Exit bila net SOL selama fadeWindow < -fadeNetSol (besar = mati). */
  fadeNetSol: number;
  /** Exit saat ada satu sell tercatat >= bigSellSol (besar = mati). */
  bigSellSol: number;
  /** Exit setelah hold selama ini (slot). */
  maxHold: number;
  /** Slot tunggu setelah exit sebelum koin yang sama boleh dibeli lagi. */
  cooldown: number;
  /** Entry maksimal per koin selama run. */
  maxEntries: number;
  /** Posisi momentum maksimal yang terbuka bersamaan. */
  maxMain: number;
  /** Eksposur total maksimal (SOL at cost) semua posisi. */
  maxExposureSol: number;
  /** Pacing guardrail: target koin berbeda & fills pada paceSecs block time. */
  targetCoins: number;
  targetFills: number;
  paceSecs: number;
  /** Ukuran probe round-trip (SOL). */
  probeSol: number;
  maxProbes: number;
}

export const DEFAULT_PARAMS: Params = {
  window: 15,
  minNetSol: 3,
  minBuys: 2,
  minBuyers: 2,
  minPriceUp: 0.1,
  maxPriceUp: 2,
  accel: 2,
  nearHigh: 0.95,
  maxBuyerShare: 1,
  minRqSol: 5,
  maxRqSol: 12,
  minAge: 100,
  stakeSol: 0.8,
  initialSol: 0.12,
  addSol: 0.2,
  addStep: 0,
  addIfUp: 0,
  addNetSol: 0,
  minBuySol: 0.01,
  buySlipBps: 1500,
  stopLoss: 0.1,
  trail: 0.4,
  trailArm: 0.5,
  tp1: 2,
  tpPart: 0.7,
  fadeWindow: 30,
  fadeNetSol: 1e9,
  bigSellSol: 1e9,
  maxHold: 10000,
  cooldown: 150,
  maxEntries: 2,
  maxMain: 5,
  maxExposureSol: 5,
  targetCoins: 100,
  targetFills: 0,
  paceSecs: 21600,
  probeSol: 0.01,
  maxProbes: 1,
};

const LAMPORTS = 1e9;
const CURVE_FEE = 0.0125;
const BPS_PER_UNIT = 10_000;

interface Trade {
  slot: number;
  buy: boolean;
  sol: number;
  user: string;
  price: number;
}

interface Tape {
  created: number | null;
  creator: string;
  trades: Trade[];
  entries: number;
  lastExit: number;
  devSold: boolean;
}

interface Held {
  opened: number;
  peakValue: number;
  invested: number;
  exiting: boolean;
  filled: boolean;
  lastAddPrice: number;
  lastValue: number;
  tookTp1: boolean;
}

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const tapes = new Map<Pubkey, Tape>();
  const held = new Map<Pubkey, Held>();
  /** Probe round trip yang berjalan, per mint: false saat buy, true saat sell. */
  const probes = new Map<Pubkey, boolean>();
  let myFills = 0;
  const myCoins = new Set<Pubkey>();
  let firstTime: number | null = null;
  let lastTime: number | null = null;
  const keep = Math.max(p.window, p.fadeWindow) + 5;

  const tapeOf = (mint: Pubkey): Tape => {
    let t = tapes.get(mint);
    if (t === undefined) {
      t = { created: null, creator: '', trades: [], entries: 0, lastExit: -1e12, devSold: false };
      tapes.set(mint, t);
    }
    return t;
  };

  const entrySignal = (t: Tape, now: number, rqSol: number): boolean => {
    if (rqSol < p.minRqSol || rqSol > p.maxRqSol) return false;
    if (t.created === null || now - t.created < p.minAge) return false;
    if (t.devSold) return false;
    const from = now - p.window;
    const mid = now - p.window / 2;
    let buySol = 0;
    let sellSol = 0;
    let buys = 0;
    let netOld = 0;
    let netNew = 0;
    let startPrice = -1;
    let high = 0;
    let last = 0;
    const byUser = new Map<string, number>();
    for (const tr of t.trades) {
      if (tr.slot <= from) {
        startPrice = tr.price;
        continue;
      }
      if (startPrice < 0) startPrice = tr.price;
      const signed = tr.buy ? tr.sol : -tr.sol;
      if (tr.slot <= mid) netOld += signed;
      else netNew += signed;
      if (tr.buy) {
        buySol += tr.sol;
        buys++;
        byUser.set(tr.user, (byUser.get(tr.user) ?? 0) + tr.sol);
      } else {
        sellSol += tr.sol;
      }
      if (tr.price > high) high = tr.price;
      last = tr.price;
    }
    if (buys < p.minBuys || byUser.size < p.minBuyers) return false;
    const net = buySol - sellSol;
    if (net < p.minNetSol) return false;
    if (startPrice <= 0) return false;
    const up = last / startPrice - 1;
    if (up < p.minPriceUp || up > p.maxPriceUp) return false;
    if (last < high * p.nearHigh) return false;
    if (netNew <= 0 || netNew < p.accel * netOld) return false;
    let top = 0;
    for (const v of byUser.values()) if (v > top) top = v;
    if (top > p.maxBuyerShare * buySol) return false;
    return true;
  };

  /** Net SOL tercatat (buy minus sell) selama w slot terakhir. */
  const flow = (t: Tape, now: number, w: number): number => {
    let net = 0;
    for (let i = t.trades.length - 1; i >= 0; i--) {
      const tr = t.trades[i]!;
      if (tr.slot <= now - w) break;
      net += tr.buy ? tr.sol : -tr.sol;
    }
    return net;
  };

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const now = batch.slot;
      const bigSell = new Set<Pubkey>();
      const traded = new Set<Pubkey>();
      for (const f of batch.fills) {
        if (f.status === 'filled' && !f.client_id.startsWith('_')) {
          myFills++;
          myCoins.add(f.mint);
          const h = held.get(f.mint);
          if (h !== undefined && f.side === 'buy') h.filled = true;
        }
      }
      for (const e of batch.events) {
        if (e.block_time !== null) {
          if (firstTime === null) firstTime = e.block_time;
          if (lastTime === null || e.block_time > lastTime) lastTime = e.block_time;
        }
        if (e.event === 'CreateEvent') {
          const t = tapeOf(e.mint);
          t.created = e.slot;
          t.creator = e.creator;
        } else if (e.event === 'TradeEvent') {
          const t = tapeOf(e.mint);
          const sol = Number(e.sol_amount) / LAMPORTS;
          t.trades.push({ slot: e.slot, buy: e.is_buy, sol, user: e.user, price: Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves) });
          traded.add(e.mint);
          if (!e.is_buy && e.user === t.creator) t.devSold = true;
          if (!e.is_buy && sol >= p.bigSellSol) bigSell.add(e.mint);
        }
      }
      for (const mint of traded) {
        const t = tapes.get(mint)!;
        let cut = 0;
        while (cut < t.trades.length && t.trades[cut]!.slot <= now - keep) cut++;
        if (cut > 0) t.trades.splice(0, cut);
      }
      const marks = new Map(batch.marks.map((m) => [m.mint, m] as const));
      const pendingByMint = new Map<Pubkey, number>();
      for (const po of state.pending.values()) pendingByMint.set(po.order.mint, (pendingByMint.get(po.order.mint) ?? 0) + 1);

      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = Number(state.txFeeLamports()) / LAMPORTS;

      /** Nilai likuidasi posisi (SOL) setelah fee kurva + tx. */
      const valueOf = (mint: Pubkey, tokens: bigint): number => {
        const curve = state.curves.get(mint);
        if (curve === undefined) return 0;
        const mk = marks.get(mint);
        const vq = mk ? Number(mk.virtual_quote_reserves) : Number(curve.virtual_quote_reserves);
        const vt = mk ? Number(mk.virtual_token_reserves) : Number(curve.virtual_token_reserves);
        const tk = Number(tokens);
        return ((tk * vq) / (vt + tk) / LAMPORTS) * (1 - CURVE_FEE) - tx;
      };

      // 1. Exit posisi momentum.
      for (const [mint, h] of held) {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingByMint.has(mint)) {
            held.delete(mint);
            const t = tapeOf(mint);
            if (h.filled) t.lastExit = now;
            else t.entries--;
          }
          continue;
        }
        h.filled = true;
        if (curve === undefined || curve.complete) continue;
        const value = valueOf(mint, pos.token_amount);
        const cost = Number(pos.cost_lamports) / LAMPORTS;
        if (value > h.peakValue) h.peakValue = value;
        h.lastValue = value;
        const t = tapeOf(mint);
        // Take-profit parsial: jual tpPart saat +tp1, sisanya ride.
        if (!h.tookTp1 && value >= cost * (1 + p.tp1) && !pendingByMint.has(mint)) {
          const part = (pos.token_amount * BigInt(Math.round(p.tpPart * 10000))) / 10000n;
          if (part > 0n && part < pos.token_amount && orders.length < cap) {
            orders.push({ side: 'sell', mint, token_amount: part, max_slippage_bps: 10_000 });
            h.tookTp1 = true;
            h.peakValue = value;
            continue;
          }
        }
        let exit = h.exiting;
        if (!exit && value < cost * (1 - p.stopLoss)) exit = true;
        if (!exit && h.peakValue >= cost * (1 + p.trailArm) && value < h.peakValue * (1 - p.trail)) exit = true;
        if (!exit && flow(t, now, p.fadeWindow) < -p.fadeNetSol) exit = true;
        if (!exit && bigSell.has(mint)) exit = true;
        if (!exit && t.devSold) exit = true;
        if (!exit && now - h.opened > p.maxHold) exit = true;
        if (!exit) continue;
        h.exiting = true;
        if (pendingByMint.has(mint)) {
          let sellPending = false;
          for (const po of state.pending.values()) if (po.order.mint === mint && po.order.side === 'sell') sellPending = true;
          if (sellPending) continue;
        }
        if (orders.length >= cap) break;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
      }

      // 2. Probe: jual seluruh probe begitu buy-nya mendarat.
      for (const [mint, selling] of probes) {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingByMint.has(mint)) probes.delete(mint);
          continue;
        }
        if (curve === undefined || curve.complete || pendingByMint.has(mint)) continue;
        if (orders.length >= cap) break;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
        if (!selling) probes.set(mint, true);
      }

      // 3. Entry baru + pyramid.
      let free = Number(state.freeCashLamports()) / LAMPORTS;
      let slotsLeft = state.hello.caps.max_open_positions - state.committedPositionCount();
      let mainLeft = p.maxMain - held.size;
      let exposure = 0;
      for (const [mint, h] of held) exposure += Math.max(h.invested, Number(state.positions.get(mint)?.cost_lamports ?? 0n) / LAMPORTS);
      for (const mint of traded) {
        if (orders.length >= cap) break;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        if (pendingByMint.has(mint) || probes.has(mint)) continue;
        const t = tapes.get(mint)!;
        const h = held.get(mint);
        const price = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
        const rqSol = Number(curve.real_quote_reserves) / LAMPORTS;
        let want: number;
        if (h === undefined) {
          if (slotsLeft <= 0 || mainLeft <= 0) continue;
          if (t.entries >= p.maxEntries || now - t.lastExit < p.cooldown) continue;
          if (!entrySignal(t, now, rqSol)) continue;
          want = Math.min(p.initialSol, p.stakeSol);
        } else {
          // Pyramid hanya saat kuat: harga naik dari buy terakhir, posisi untung,
          // net flow masih positif.
          if (h.exiting || !h.filled || h.invested >= p.stakeSol - p.minBuySol) continue;
          const pos = state.positions.get(mint);
          if (pos === undefined) continue;
          if (price < h.lastAddPrice * (1 + p.addStep)) continue;
          if (h.lastValue < Number(pos.cost_lamports) / LAMPORTS * (1 + p.addIfUp)) continue;
          if (flow(t, now, p.window) < p.addNetSol) continue;
          if (rqSol > p.maxRqSol) continue;
          want = Math.min(p.addSol, p.stakeSol - h.invested);
        }
        const capSol = Math.floor(Number(state.maxBuyLamports(mint)) * 0.97) / LAMPORTS;
        let amount = Math.min(capSol, want, p.maxExposureSol - exposure);
        if (amount > free - tx) amount = free - tx;
        if (amount < p.minBuySol) continue;
        const lamports = BigInt(Math.floor(amount * LAMPORTS));
        orders.push({ side: 'buy', mint, quote_lamports: lamports, max_slippage_bps: p.buySlipBps });
        free -= amount + tx;
        exposure += amount;
        if (h === undefined) {
          held.set(mint, { opened: now, peakValue: 0, invested: amount, exiting: false, filled: false, lastAddPrice: price, lastValue: 0, tookTp1: false });
          t.entries++;
          slotsLeft--;
          mainLeft--;
        } else {
          h.invested += amount;
          h.lastAddPrice = price;
        }
      }

      // 4. Pacing guardrail: probe bila koin/fill tertinggal dari pace waktu.
      if (probes.size < p.maxProbes && slotsLeft > 0 && firstTime !== null && lastTime !== null) {
        const pace = Math.min(1, (lastTime - firstTime) / p.paceSecs);
        const needCoins = myCoins.size < Math.ceil(p.targetCoins * pace);
        const needFills = myFills < Math.ceil(p.targetFills * pace);
        if (needCoins || needFills) {
          const minRq = (p.probeSol * Number(BPS_PER_UNIT)) / state.hello.caps.max_order_bps_of_real_reserve;
          for (const mint of traded) {
            if (orders.length >= cap || probes.size >= p.maxProbes) break;
            if (held.has(mint) || probes.has(mint) || pendingByMint.has(mint) || state.positions.has(mint)) continue;
            if (needCoins && !needFills && myCoins.has(mint)) continue;
            const curve = state.curves.get(mint);
            if (curve === undefined || curve.complete) continue;
            if (Number(curve.real_quote_reserves) / LAMPORTS < minRq * 1.5) continue;
            if (free < p.probeSol + 2 * tx) break;
            orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(p.probeSol * LAMPORTS)), max_slippage_bps: p.buySlipBps });
            probes.set(mint, false);
            free -= p.probeSol + tx;
          }
        }
      }
      return orders;
    },
  };
}
