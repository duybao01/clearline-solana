# ClearLine — Pre-Trade Catalyst Decision & Execution Engine

**Phoenix Perpetuals (Mainnet Read-Only) × PREDICT `pm-AMM` (Solana Devnet `GV1FMGHR…`)**

ClearLine helps perpetual futures traders evaluate catalyst risk on **Broadcom (`AVGO`) earnings (`2026-12-09 amc`)** before clicking trade. Instead of showing disconnected quotes, ClearLine compares **Hold**, **Trim (Phoenix L2 sweep + 3.5 bps taker fee)**, **Cover (PREDICT `pm-AMM` accrual-aware quote using conservative `min_output` shares)**, and a discrete **Trim + Cover Blend** on the **exact same baseline mark `S0`** across 6 mandatory price scenarios — including **Pin Risk (`K - 1 tick`)** and **Touch & Revert**.

- **Live Web App:** https://clearline-solana.tranduybaocloud2026.workers.dev
- **Live Proof & Receipts Page:** https://clearline-solana.tranduybaocloud2026.workers.dev/proof
- **Machine-Readable Proof Manifest:** https://clearline-solana.tranduybaocloud2026.workers.dev/api/proof.json
- **PREDICT `pm-AMM` Program (Devnet):** `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`
- **ClearLine 2-PDA Timelock Controller (Devnet):** `F6CdihiiNohTXCND5sP7EAtygYBiHzxG621A569VZcGs`
- **Devnet Collateral Mint (`mUSDC`):** `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`

---

## Core Architecture & Decision Math

1. **Live Phoenix Mainnet Reader (`src/phoenix.mjs`)**
   - Reads `/v1/view/exchange/markets` (`AVGO`: `baseLotsDecimals=3`, `takerFee=0.00035`, `earningsDatesV2`), `/v1/view/orderbook/AVGO`, `/v1/candles_v2/AVGO` (`includePartial=false`, `isFinal: true`, `markClose`), and `/v1/trader/state/{wallet}` (`snapshot.subaccounts`).
   - Stops recommendations immediately when a wallet has `0` open AVGO position (`NO_ACTIVE_POSITION`), and never guesses liquidation price when Phoenix reports `-1` (`UNKNOWN_CROSS_MARGIN`).

2. **Unified `S0` Decision Engine (`src/decision-engine.mjs`)**
   - **Trim:** Sweeps real Phoenix L2 `bids` for `LONG` and `asks` for `SHORT`, applies base `3.5 bps` taker fee strictly on filled notional, and retains any unfilled book remainder in open scenario P&L.
   - **Cover:** Uses exact accrual-aware `quoteSwap` (`L_eff = L_0 * sqrt(max(end_ts - now, 1))`, 2% USDC fee) matching official `pm-amm-helpers.ts`, computing all-in `pricePerShare = amountIn / out` and conservative payout from `min_output` shares (`maxPricePerShare = amountIn / minOutput`).
   - **Discrete Trim + Cover Blend:** Tests discrete Phoenix lot increments × discrete Devnet `pm-AMM` quotes on the same snapshot. Recommended **only** when it satisfies both `maxAcceptableLossUsd` (scenario-bounded) and `minExposureRatio` while measurably outperforming pure `Hold`, `Trim`, and `Cover`.
   - **Pin Risk & Touch-and-Revert:** Exposes the exact 1-tick binary cliff (`K - $0.01` for `YES`, exact `K` for `NO`) and path-dependent intraday spikes that revert before settlement (`$0` binary payout).

3. **Three Devnet Market Roles (`proof/markets.json`, `proof/lifecycle.json`)**
   - **AVGO Earnings Market (`Pending`):** Trading cutoff `2026-12-09T20:55:00Z` (before Broadcom Q4 FY26 AMC release), deterministic Phoenix `/v1/candles_v2/AVGO` `15m` `isFinal: true` `markClose` resolution spec.
   - **AVGO Practice Market (Open Past Dec 15 Judging):** Trading cutoff `2026-12-20T00:00:00Z`, seeded with `350 mUSDC` Devnet liquidity so judges can execute a brand-new swap at any point during judging.
   - **Short Lifecycle Market (Settled Proof):** Complete end-to-end Devnet receipts for `swap`, native on-chain `SlippageExceeded (6007)` rejection with `0` token delta, `resolveMarket` from committed Phoenix 1m `markClose`, and `claimWinnings` with verified positive `+mUSDC` balance increase.

4. **Local WebCrypto `Ed25519` Devnet Burner (`src/ui.mjs`, `src/solana-tx.mjs`)**
   - Generates a browser-local `Ed25519` Devnet keypair (private key never leaves browser).
   - Verifies raw compiled Solana Legacy Message bytes locally before signing (program allowlist, exactly 1 `GV1FMGHR::swap` instruction, validated ComputeBudget & idempotent ATA instructions, exact market PDA, mint, direction, `amount_in`, `min_output`).
   - Supports 1-click Devnet funding (`POST /api/faucet` with automatic fallback to ClearLine's Devnet Practice Reserve when PREDICT's faucet hits its 24h `429` cap) and 1-click deliberate on-chain `6007` rejection testing.

5. **On-Chain 2-PDA Timelock & Exact-Candle Resolution Controller (`programs/clearline-timelock/src/lib.rs`)**
   - Solves native `pm-AMM`'s shared `end_ts` limitation where trading cutoff and earliest resolution share one timestamp under a human EOA authority.
   - Splits each locked market into a program-owned `controller_state` PDA (locking `trading_cutoff_ts`, `resolve_after_ts > trading_cutoff_ts`, `expected_candle_open_ms`, `strike_e6`, and `resolver`) and a 0-byte System-Program-owned `market_authority` PDA that funds & CPIs `GV1FMGHR::initialize_market` (sweeping unused lamports back to payer) so **`Market.authority == market_authority` PDA**.
   - Verified on Solana Devnet (`proof/controller.json`, Program ID `F6CdihiiNohTXCND5sP7EAtygYBiHzxG621A569VZcGs`):
     1. `create_locked_market` (`29xYyyZZ…`): `Market.authority == PDA`, measured net rent `28,561,725` lamports + liquidity + swaps.
     2. `ResolutionTooEarly (6102)` (`2VwfGQXa…`): blocked inside `end_ts < Clock.now < resolve_after_ts`.
     3. Direct Human EOA Bypass Blocked (`5imJS1D7…`): native `GV1FMGHR` rejects direct EOA with `Unauthorized (6008)`.
     4. `WrongCandleWindow (6103)` (`47RsLugZ…`): rejects wrong `candle_open_ms`.
     5. Valid `resolve_locked_market` CPI (`5euiRpBy…`) + QA `claimWinnings` (`3JPZJMxf…`, `+9.983588 mUSDC`).
   - **Trust Disclosure:** Devnet prototype upgrade authority is held by deployer `34juMm…FeWs`; resolver reports Phoenix REST `markClose` off-chain, while timelock, exact candle-open timestamp equality, PDA ownership, authorized resolver, and `mark_close_e6 >= strike_e6` strike math are enforced on-chain by BPF bytecode.

---

## Falsifiable Verification

```bash
npm install
npm test
npm run verify:submission -- --url "https://clearline-solana.tranduybaocloud2026.workers.dev" --manifest proof/submission.json
```

`verify:submission` independently verifies live Worker endpoints, live Phoenix L2/trader slots, RPC proxy security allowlist, unsigned swap byte verification, live Devnet `Market` account decoding (`GV1FMGHR…`), Practice Market open status past Dec 15, and every Short Lifecycle Devnet transaction (`swap`, `6007` rejection with `0` delta, `resolve`, and positive `mUSDC` `claimWinnings`).

---

## Honest Disclosures

- **Units & Cluster Separation:** Phoenix perpetuals P&L is Mainnet USD (read-only); PREDICT `pm-AMM` quotes and swaps execute on **Solana Devnet** using test `mUSDC` (`3WQ8hCqT…`) as a 1:1 practice numeraire for pre-trade decision modeling — **not** a live Mainnet cash hedge.
- **Liquidation Boundary:** Binary Cover settles strictly after the committed Phoenix `markClose` candle (`isFinal: true`) and does **not** prevent Phoenix margin liquidation on intraday spikes.
- **Internal QA Labeling:** Seed liquidity and Short Lifecycle receipts (`proof/lifecycle.json`) are explicitly labeled internal QA from dedicated Devnet signers separate from external testers.
- **Zero Paid Spend:** Built and operated strictly on `$0` out-of-pocket spend using read-only Mainnet REST, Solana Devnet test tokens, and free tiers.
