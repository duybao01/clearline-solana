# ClearLine — Dual-Mode Pre-Trade Catalyst Decision & Execution Engine

**Mode 1 (Solana Mainnet): Phoenix `SOL` Perp × PREDICT `pm-AMM` 5-Strike `USDC` Ladder (`EPjFWdd5…`)**  
**Mode 2 (Solana Devnet): Phoenix `AVGO` Earnings (`2026-12-09 amc`) × PREDICT `pm-AMM` + 2-PDA Timelock Controller (`F6Cdihii…`)**

ClearLine evaluates perpetual futures catalyst risk **before** you trade. On the **exact same baseline mark `S0`**, it compares **Hold**, **Trim (Phoenix L2 sweep + 3.5 bps taker fee)**, **Cover (PREDICT `pm-AMM` accrual-aware quote using conservative `min_output` shares)**, and a discrete **Trim + Cover Blend** across 6 mandatory price scenarios — including **Pin Risk** (exact 1-tick cliff where binary cover pays `$0`) and **Touch & Revert**.

- **Live Web App:** https://clearline-solana.tranduybaocloud2026.workers.dev
- **Live Proof & Receipts Page:** https://clearline-solana.tranduybaocloud2026.workers.dev/proof
- **Machine-Readable Proof Manifest:** https://clearline-solana.tranduybaocloud2026.workers.dev/api/proof.json
- **PREDICT `pm-AMM` Program (Mainnet & Devnet):** `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`
- **ClearLine 2-PDA Timelock Controller (Devnet):** `F6CdihiiNohTXCND5sP7EAtygYBiHzxG621A569VZcGs`
- **Mainnet Collateral Mint (`USDC`):** `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`
- **Devnet Collateral Mint (`mUSDC`):** `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`

---

## Core Architecture & Dual-Mode Design

1. **Mode 1 — Live Solana Mainnet 5-Strike `SOL` Ladder (`src/worker.mjs`, `src/decision-engine.mjs`)**
   - Reads live Phoenix Mainnet `SOL` perp positions + L2 orderbook (`124+` bid / `157+` ask levels) and batch-reads all 5 official PREDICT Mainnet `SOL` Dec 15 `20:00 UTC` pools (`$50 / $55 / $60 / $65 / $70`, real `EPjFWdd5…` USDC, `$0` founder seed capital) via `getMultipleAccounts` (verifying `owner == GV1FMGHR…`, `collateralMint == EPjFWdd5…`, and expected resolver authority).
   - Evaluates all 5 strikes on **one shared scenario grid** (`buildSharedLadderBounds`, so `Hold` and `Trim` are strictly identical across every pool), models strict `>` (`"SOL above $K"`), filters non-tradable/resolved pools out of hedge ranking, sets `autoBest = null` when no hedge is required (`HOLD`/`TRIM`), and prints exact tie-break / rejection reasons for every pool.
   - Auto-syncs Section 4 execution form (`pool`, `direction`, `spend`, `slippageBps`) to `recommendedStrategy` (locking signing if fresh live `min_output` drifts below evaluated `coverMinOutputShares`, and warning on 2-leg `BLEND` that Phoenix L2 Trim is still required), inspects canonical ATA spendable USDC + SOL rent via `/api/wallet/balances`, supports **Wallet Standard** (strict `solana:mainnet` + `legacy` + `solana:signTransaction` filtering + `standard:events` listener) and **Legacy Injected** Phantom/Solflare signing with independent 12-account + writable-header + ATA-binding pre-sign and post-sign byte/Ed25519 verification, plus funded public-ATA zero-wallet Mainnet RPC simulation (`POST /api/swap/simulate` via `/api/swap/dry-run-payer`, requiring `err === null`, `unitsConsumed > 0`, and `pmAmmSucceeded === true`, explicitly labeled `SIMULATION_ONLY`).

2. **Mode 2 — `AVGO` Q4 Earnings Catalyst & Zero-Wallet Devnet Burner (`src/ui.mjs`, `src/solana-tx.mjs`)**
   - Reads live Phoenix Mainnet `AVGO` (`baseLotsDecimals=3`, `takerFee=0.00035`, `earningsDatesV2`) and quotes live Devnet `AVGO Earnings` (`Fe21hkTB…`, cutoff `2026-12-09T20:55:00Z`) and `AVGO Practice` (`7pPVTjqV…`, open through `2026-12-20T00:00:00Z`, `350 mUSDC` liquidity), decoupled from Mainnet RPC.
   - Browser-local WebCrypto `Ed25519` Devnet burner inspects all 12 `GV1FMGHR::swap` accounts, bounded instruction count, and canonical ATAs locally before signing and re-verifies signed message bytes + Ed25519 signature before broadcasting through the full-instruction + Ed25519-verified RPC relay.
   - Stops recommendations immediately for `0`-position wallets (`NO_ACTIVE_POSITION`) and missing subaccounts (`SUBACCOUNT_NOT_FOUND`), never guesses liquidation when Phoenix returns `-1`, locks decision `strike` strictly to pool settlement strike (`HTTP 400` on mismatch), rejects sub-lot stress quantities (`HTTP 400`), and clears curve/quote + locks export on upstream errors.

3. **Why PREDICT `pm-AMM` (vs CLOB / LMSR / CPMM) for Catalyst Risk**
   - **Time-decaying liquidity (`L_eff = L_0·√(T−t)`):** Unlike constant-product AMMs (`x·y=k`) or static LMSR where LP loss-versus-rebalancing (LVR) explodes into expiry, `pm-AMM` decays effective liquidity automatically toward cutoff so small pools (`$5–$350`) remain continuously quotable right up to catalyst cutoff.
   - **No zero-depth book cliff:** Thin binary CLOBs often pull quotes minutes before earnings; `pm-AMM` gives deterministic closed-form fill quotes across `[0.25, 1, 5]` (Mainnet) and `[1, 10, 50]` (Devnet) with native on-chain slippage protection (`SlippageExceeded 6007`).
   - **Accrual-aware `quoteSwap` & conservative `min_output`:** ClearLine matches `@pm-amm/sdk/math` (`< 1e-12`) and official `pm-amm-helpers.ts`, reporting all-in `pricePerShare = amountIn / out` and capping payout conservatively at `min_output` shares.
   - **Identified protocol limitation solved on-chain:** Native `pm-AMM` shares a single `end_ts` between trading cutoff and earliest resolution under an EOA authority — solved by ClearLine's 2-PDA Rust controller below.

4. **On-Chain 2-PDA Timelock & Exact-Candle Controller (`programs/clearline-timelock/src/lib.rs`)**
   - Deployed on Solana Devnet (`F6CdihiiNohTXCND5sP7EAtygYBiHzxG621A569VZcGs`) with 2 PDAs (`controller_state` + 0-byte System-owned `market_authority` PDA so `Market.authority == PDA`), enforcing `resolve_after_ts > trading_cutoff_ts`, exact `candle_open_ms == expected_candle_open_ms`, authorized resolver, and on-chain `mark_close_e6 >= strike_e6`.
   - Verified on Devnet (`proof/controller.json`) with 6 on-chain receipts: `create_locked_market` (`29xYyyZZ…`), QA swap (`2YtuBz77…`), `ResolutionTooEarly 6102` (`2VwfGQXa…`), direct EOA `Unauthorized 6008` (`5imJS1D7…`), `WrongCandleWindow 6103` (`47RsLugZ…`), and CPI `resolve` (`5euiRpBy…`) + `+9.983588 mUSDC` `claimWinnings` (`3JPZJMxf…`).

---

## Falsifiable Verification

```bash
npm install
npm test
npm run verify:submission -- --url "https://clearline-solana.tranduybaocloud2026.workers.dev" --manifest proof/submission.json
```

`verify:submission` independently verifies live Worker endpoints & `HEAD` build SHA parity, strict `400` validation (`strike=350`, `minExp=NaN`, empty/invalid wallet, SOL sub-lot `stressQty=0.001`, invalid swap enums/bounds), full-length forged wire TX relay blocking on both Devnet & Mainnet, Mode 1 live Mainnet 5-strike `SOL` shared-grid invariance + Mainnet USDC `GV1FMGHR::swap` simulation (`err === null`, `CU > 0`, `pmAmmSucceeded === true`), Mode 2 live Phoenix `AVGO` active decision (`status=OK`), closed-wallet & missing-subaccount stops, Practice Market open status past Dec 15, all Short Lifecycle Devnet receipts, mandatory Browser E2E receipts (including fresh 0-SOL burner `0 -> 7,000,000` lamports top-up + live swap `MG8yvRCT…`), and all Gate 2 2-PDA Timelock Controller proofs (`6102`/`6008`/`6103`/inner CPI/claim).

---

## Honest Disclosures

- **Units & Cluster Separation:** Mode 1 (`SOL` Mainnet Ladder) uses live Phoenix Mainnet USD and live Solana Mainnet USDC (`EPjFWdd5…`); Mode 2 (`AVGO` Devnet) uses Mainnet read-only perp USD and Devnet test `mUSDC` (`3WQ8hCqT…`) as a 1:1 practice numeraire — not a live Mainnet cash hedge.
- **Authority & Settlement Scope:**
  - Mode 1 Mainnet `SOL` pools (`5tiDSgjj…`) are official PREDICT Mainnet pools settled off-chain by PREDICT's authority without an integrated on-chain oracle.
  - Mode 2 Devnet `AVGO Earnings` (`Fe21hkTB…`) and `AVGO Practice` (`7pPVTjqV…`) were initialized pre-Gate-2 under EOA `34juMm…`; the 2-PDA Timelock Controller (`F6Cdihii…`) is proven on locked market `Fmm3ehUq…` (with Devnet prototype upgrade authority held by `34juMm…` and off-chain Phoenix candle submission by the authorized resolver).
- **Liquidation Boundary:** Binary Cover settles strictly at market resolution and can pay `$0` on touch-and-revert spikes; it does **not** prevent Phoenix margin liquidation.
- **Internal QA Labeling, Devnet Faucet Scope & Zero Paid Spend:** Built and operated strictly on `$0` out-of-pocket spend; all seed, Short Lifecycle, Browser E2E, and Controller receipts are explicitly labeled internal QA separately from external user runs. Devnet test faucet rate-limiting uses per-PoP Cloudflare Edge Cache (`caches.default`) + in-isolate tracking (sufficient for Devnet test tokens; not global multi-region KV/DO).
