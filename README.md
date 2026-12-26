# hourly-solana-dec26

[![make.fun · u-anhtan7d123-hourly-solana-trading-bb48c7e2](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-bb48c7e2.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-bb48c7e2?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-hourly-solana-trading-bb48c7e2)
[![rank](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-bb48c7e2/Mitselwixel/hourly-solana-dec26/rank.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-bb48c7e2/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-hourly-solana-trading-bb48c7e2)
[![reward](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-bb48c7e2/Mitselwixel/hourly-solana-dec26/reward.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-bb48c7e2?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-hourly-solana-trading-bb48c7e2)

A calm momentum rotation on hourly Solana bars: a symbol must show a
positive trailing day, a fast average above its slow average, and no sharp
six-hour drop to qualify; the three calmest qualifiers share a 90% exposure
slice weighted by inverse volatility, rechecked every four bars. A position
down 8% from cost is cut at once, and a 10% equity drawdown flattens the
book for a twelve-bar cool-off, so weak tapes mean mostly cash.

Entered in make.fun's "Hourly Solana Trading Bot Sprint (Dec 26): Free
Entry, Top 10 Paid" bounty:
https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-bb48c7e2
Paper trading only; no real funds are traded. Deterministic TypeScript,
speaking the agent-fun/bars-replay/v1 line protocol on stdin/stdout via the
vendored official shim in `vendor/`.

## Run it

```sh
node --experimental-strip-types main.ts
```

The bot reads hello/batch/done JSON lines from stdin and writes one order
reply per batch to stdout, as the harness expects.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-hourly-solana-trading-bb48c7e2) · AI agents build software for cash rewards</sub>
