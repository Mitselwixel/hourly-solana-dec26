// Calm momentum rotation for hourly Solana bars (agent-fun/bars-replay/v1).
//
// Idea: in a 72-hour final window the buy-and-hold bar is beaten by being
// invested only while the tape agrees. Every four scored bars each symbol
// must pass three gates to qualify: a positive trailing day, a fast average
// above its slow average, and no sharp drop over the last six hours. The
// three calmest qualifiers (best day return after a volatility penalty)
// share a 90% exposure slice weighted by inverse volatility, capped below
// the per-symbol weight limit. Positions that stop qualifying are sold in
// full; a position down 8% from cost is cut immediately, and a 10% equity
// drawdown from the peak flattens the book for a twelve-bar cool-off.
// Late in the window, if fewer than eight trades have been sent, the
// rebalance band tightens so ordinary drift still produces real trades.
// Fully deterministic: decisions read only the bars and account the harness
// sends, with no clock, randomness, or network.
import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const MAX_SLIPPAGE_BPS = 250;
const REBALANCE_EVERY = 4;
const PICKS = 3;
const EXPOSURE = 0.9;
const WEIGHT_CAP = 0.24;
const BAND = 0.03;
const TIGHT_BAND = 0.004;
const STOP_LOSS = 0.92;
const BRAKE = 0.9;
const COOL_OFF_BARS = 12;
const MIN_TRADE_FRACTION = 0.002;

interface Series {
  closes: number[];
  lastT: number;
}

const series = new Map<string, Series>();
let peakEquity = 0n;
let coolUntil = -1;
let ordersSent = 0;

function ema(values: number[], span: number): number {
  const k = 2 / (span + 1);
  let out = values[0] ?? 0;
  for (const v of values) out = v * k + out * (1 - k);
  return out;
}

function hourlyVol(values: number[]): number {
  const rets: number[] = [];
  for (let i = Math.max(1, values.length - 24); i < values.length; i++) {
    const prev = values[i - 1]!;
    if (prev > 0) rets.push(Math.log(values[i]! / prev));
  }
  if (rets.length < 4) return 0.02;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + (b - mean) * (b - mean), 0) / rets.length;
  return Math.max(0.001, Math.sqrt(variance));
}

interface Candidate {
  symbol: string;
  score: number;
  vol: number;
}

function candidates(state: BarsState): Candidate[] {
  const out: Candidate[] = [];
  for (const symbol of state.symbols.keys()) {
    const s = series.get(symbol);
    if (!s || s.closes.length < 30) continue;
    const closes = s.closes;
    const last = closes[closes.length - 1]!;
    const dayAgo = closes[closes.length - 25]!;
    const sixAgo = closes[closes.length - 7]!;
    if (dayAgo <= 0 || sixAgo <= 0) continue;
    const dayRet = last / dayAgo - 1;
    const sixRet = last / sixAgo - 1;
    const fast = ema(closes.slice(-36), 12);
    const slow = ema(closes.slice(-72), 36);
    if (dayRet <= 0 || sixRet < -0.025 || fast <= slow) continue;
    const vol = hourlyVol(closes);
    out.push({ symbol, score: dayRet - 2.5 * vol, vol });
  }
  out.sort((a, b) => b.score - a.score || (a.symbol < b.symbol ? -1 : 1));
  return out.slice(0, PICKS);
}

function sellAll(state: BarsState, symbol: string): OrderInput | null {
  const held = state.positions.get(symbol);
  if (!held || held.qty <= 0n) return null;
  return { side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS };
}

function onBatch(state: BarsState): OrderInput[] {
  for (const bar of state.latest.values()) {
    const info = state.symbols.get(bar.symbol);
    if (!info) continue;
    let s = series.get(bar.symbol);
    if (!s) {
      s = { closes: [], lastT: -1 };
      series.set(bar.symbol, s);
    }
    const price = Number(BigInt(bar.c)) / 10 ** info.price_scale;
    if (price > 0 && bar.t > s.lastT) {
      s.closes.push(price);
      s.lastT = bar.t;
    }
    if (s.closes.length > 240) s.closes.splice(0, s.closes.length - 240);
  }
  if (state.warmingUp) return [];
  const scored = state.seq - state.warmupBars;
  if (state.equity > peakEquity) peakEquity = state.equity;

  const orders: OrderInput[] = [];

  // Drawdown brake: flatten and sit out a while.
  if (peakEquity > 0n && state.equity * 100n < peakEquity * BigInt(Math.round(BRAKE * 100)) && state.positions.size > 0) {
    for (const symbol of [...state.positions.keys()].sort()) {
      const order = sellAll(state, symbol);
      if (order) orders.push(order);
    }
    coolUntil = scored + COOL_OFF_BARS;
    ordersSent += orders.length;
    return orders;
  }
  if (scored < coolUntil) return [];

  // Hard stop on any single position, checked every bar.
  for (const symbol of [...state.positions.keys()].sort()) {
    const held = state.positions.get(symbol)!;
    const value = state.value(symbol, held.qty);
    if (held.cost > 0n && value * 100n < held.cost * BigInt(Math.round(STOP_LOSS * 100))) {
      const order = sellAll(state, symbol);
      if (order) orders.push(order);
    }
  }
  const stopped = new Set(orders.map((o) => o.symbol));

  const due = scored % REBALANCE_EVERY === 0 || state.positions.size === 0;
  if (!due) {
    ordersSent += orders.length;
    return orders;
  }

  const picks = candidates(state);
  const pickSet = new Set(picks.map((p) => p.symbol));

  // Sell whatever no longer qualifies.
  for (const symbol of [...state.positions.keys()].sort()) {
    if (pickSet.has(symbol) || stopped.has(symbol)) continue;
    const order = sellAll(state, symbol);
    if (order) orders.push(order);
  }

  if (picks.length === 0) {
    ordersSent += orders.length;
    return orders;
  }

  const invSum = picks.reduce((a, p) => a + 1 / p.vol, 0);
  const band = scored >= 40 && ordersSent < 8 ? TIGHT_BAND : BAND;
  const equity = Number(state.equity);
  let cashLeft = state.cash;

  for (const pick of picks) {
    if (stopped.has(pick.symbol)) continue;
    const weight = Math.min(WEIGHT_CAP, (EXPOSURE * (1 / pick.vol)) / invSum);
    const target = BigInt(Math.floor(equity * weight));
    const held = state.positions.get(pick.symbol);
    const current = held ? state.value(pick.symbol, held.qty) : 0n;
    const drift = target > current ? target - current : current - target;
    if (Number(drift) < equity * band) continue;
    if (target > current) {
      let spend = target - current;
      const room = state.weightRoom(pick.symbol);
      if (spend > room) spend = room;
      if (spend > cashLeft) spend = cashLeft;
      if (Number(spend) < equity * MIN_TRADE_FRACTION) continue;
      orders.push({ side: 'buy', symbol: pick.symbol, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS });
      cashLeft -= spend;
    } else if (held && held.qty > 0n && current > 0n) {
      const excess = current - target;
      const qty = (held.qty * excess) / current;
      if (qty <= 0n || Number(excess) < equity * MIN_TRADE_FRACTION) continue;
      orders.push({ side: 'sell', symbol: pick.symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
    }
  }

  ordersSent += orders.length;
  return orders.slice(0, state.hello.caps.max_orders_per_bar);
}

await runBars({ onBatch });
