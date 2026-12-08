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

1. **Mode 1 — Live Solana Mainnet 5-Strike `SOL` Ladder & Solana-Only Atomic Execution (`src/worker.mjs`, `src/decision-engine.mjs`, `src/solana-tx.mjs`)**
   - Reads live Phoenix Mainnet `SOL` perp positions + L2 orderbook (typically ~120–160 levels per side) and batch-reads all 5 official PREDICT Mainnet `SOL` Dec 15 `20:00 UTC` pools (`$50 / $55 / $60 / $65 / $70`, real `EPjFWdd5…` USDC, zero new founder pool seeding) via `getMultipleAccounts` (verifying `owner == GV1FMGHR…`, `collateralMint == EPjFWdd5…`, and expected resolver authority).
   - **Atomic Cross-Protocol Blend (1 Legacy TX, `<= 1,232 B`, `<= 1.4M CU`, zero ALTs):** Composes production Mainnet Phoenix Perpetuals (`EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih::PlaceMarketOrder` — pure zero-dep Borsh, `ImmediateOrCancel`, **`ReduceOnly=128`**, **`minBaseLotsToFill === numBaseLots`**, exact `[10, 2000]` bps integer tick bounds matching `Ellipsis-Labs/rise-public`) strictly before `GV1FMGHR::swap` in ONE Legacy Solana transaction (`/api/atomic-blend/prepare` + `/api/swap/simulate`). Proves **same-wallet measured simulation diff** on passing runs with explicit slot alignment (`MEASURED_SAME_SLOT_SIM_AND_RETURN` only when `preStateSlot === simSlot` AND, for Phoenix bundles, `phoenixPreSlot === simSlot`; `MEASURED_CROSS_SLOT_SIM_AND_RETURN` otherwise, or `PARTIAL_PRE_STATE_UNAVAILABLE` with `null` deltas if pre-state RPC fails) AND **bidirectional atomic rollback** (`OrderIocMinimumNotMet 24578` aborts Leg 2; `SlippageExceeded 6007` after Leg 1 fill reverts the TX — explicitly labeled `SVM_TX_REVERTED_INFERRED_UNCHANGED` because Solana RPC returns `accounts: null` on reverted simulations). Live Atomic Blend signing requires `eligible === true`, live wallet mode, same-wallet match, fresh `prep.preState` position parity, `remainingExposureRatio >= minExposureRatio`, and re-verifies `maxAcceptableLossUsd` from the verified prepared message bytes (conservative worst-case Phoenix IOC limit price + taker fee + PREDICT `minOutputRaw` across `exactBoundaryPoints`) before wallet approval. Client pre-sign verifier unconditionally enforces trusted Phoenix exchange metadata, all 10 Phoenix accounts & writable flags, `ReduceOnly=128`, `minFill=orderLots`, locally computed `priceInTicks` bound, all 12 PREDICT accounts including readonly SPL Token Program identity, and post-sign Ed25519 signature; `/api/rpc/mainnet` relay independently enforces exact `traderPda` derivation, fail-closed live ±25% SOL price bounds, and Ed25519 signature verification.
   - **5-Strike Search → Atomic 2-Strike Convex Ladder (2× `GV1FMGHR::swap` in 1 Legacy TX):** Searches all `C(5,2) = 10` unordered strike pairs on the **exact shared strike-boundary & one-sided limit grid** (`exactBoundaryPoints`, evaluating exact `K` and right-hand limit `K+` so sub-cent settlement precision cannot breach `maxAcceptableLossUsd`) using fee-inclusive conservative `min_output` and consistent funding deduction, repricing every single strike at **equal spend** before recommending 2-strike, and bundles 2 distinct swaps with deduplicated ATAs (`/api/two-strike/prepare`, observed `~1,028 B <= 1,232 B` without ALTs; CU depends on new ATA creations and `pm-AMM` solver iterations — sampled auto-selected pairs run `~1.27–1.38M CU <= 1.4M CU`, while some high-iteration/new-ATA pairs can reach the `1.4M CU` SVM cap and are therefore preflight-simulated via `/api/swap/simulate` before live signing; 3× swap + ATA creates without ALTs exceeds `1,232 B`). Live 2-strike signing requires `eligible === true`, live wallet mode, same-wallet match, passing SVM preflight simulation, and re-verifies `maxAcceptableLossUsd` from the verified prepared message bytes before signing.
   - **Live Quantitative "Why `pm-AMM`?" & Implied Distribution Engine:** Always available in SOL mode (independent of trader position), extracts the live 6-bin implied SOL probability distribution when all 5 SOL pools are active (with monotonicity-violation checks), compares fee-inclusive dynamic Gaussian `pm-AMM` against a matched-price/matched-TVL Constant-Product binary FPMM (`x·y=k`) across all 5 strikes, and provides a live standalone Mainnet `GV1FMGHR::accrue` dry-run probe (`/api/pm-amm/accrue-probe`) proving `dC_t` time-decay accrual on-chain.
   - Auto-syncs Section 4 execution form (`pool`, `direction`, `spend`, `slippageBps`) to `recommendedStrategy`, inspects canonical ATA spendable USDC + SOL rent via `/api/wallet/balances`, supports **Wallet Standard** (`solana:mainnet` + `legacy` + `solana:signTransaction` + `standard:events`) and **Legacy Injected** Phantom/Solflare signing with pre-sign and post-sign byte/Ed25519 verification, plus funded public-ATA zero-wallet Mainnet RPC simulation (`POST /api/swap/simulate`, explicitly labeled `SIMULATION_ONLY`).

2. **Mode 2 — `AVGO` Q4 Earnings Catalyst & Zero-Wallet Devnet Burner (`src/ui.mjs`, `src/solana-tx.mjs`)**
   - Reads live Phoenix Mainnet `AVGO` (`baseLotsDecimals=3`, `takerFee=0.00035`, `earningsDatesV2`) and quotes live Devnet `AVGO Earnings` (`Fe21hkTB…`, cutoff `2026-12-09T20:55:00Z`) and `AVGO Practice` (`7pPVTjqV…`, open through `2026-12-20T00:00:00Z`, `350 mUSDC` liquidity), decoupled from Mainnet RPC.
   - Browser-local WebCrypto `Ed25519` Devnet burner inspects all 12 `GV1FMGHR::swap` accounts, bounded instruction count, and canonical ATAs locally before signing and re-verifies signed message bytes + Ed25519 signature before broadcasting through the full-instruction + Ed25519-verified RPC relay.
   - Stops recommendations immediately for `0`-position wallets (`NO_ACTIVE_POSITION`) and missing subaccounts (`SUBACCOUNT_NOT_FOUND`), never guesses liquidation when Phoenix returns `-1`, locks decision `strike` strictly to pool settlement strike (`HTTP 400` on mismatch), rejects sub-lot stress quantities (`HTTP 400`), and clears curve/quote + locks export on upstream errors.

3. **Why PREDICT `pm-AMM` (vs CLOB / LMSR / CPMM) for Catalyst Risk**
   - **Time-decaying liquidity (`L_eff = L_0·√(T−t)`):** Under Paradigm's Gaussian score-dynamics `pm-AMM` model, decaying effective liquidity automatically toward cutoff bounds LP loss-versus-rebalancing (LVR) relative to static constant-product AMMs (`x·y=k`) or static LMSR so small pools (`$5–$350`) remain continuously quotable right up to catalyst cutoff.
   - **No zero-depth book cliff:** Thin binary CLOBs often pull quotes minutes before earnings; `pm-AMM` gives deterministic closed-form fill quotes across `[0.25, 1, 5]` (Mainnet) and `[1, 10, 50]` (Devnet) with native on-chain slippage protection (`SlippageExceeded 6007`).
   - **Accrual-aware `quoteSwap` & conservative `min_output`:** ClearLine matches `@pm-amm/sdk/math` (`< 1e-12`) and official `pm-amm-helpers.ts`, reporting all-in `pricePerShare = amountIn / out` and capping payout conservatively at `min_output` shares.
   - **Identified protocol limitation solved on-chain:** Native `pm-AMM` shares a single `end_ts` between trading cutoff and earliest resolution under an EOA authority — solved by ClearLine's 2-PDA Rust controller below.

4. **On-Chain 2-PDA Timelock & Exact-Candle Controller (`programs/clearline-timelock/src/lib.rs`)**
   - Deployed on Solana Devnet (`F6CdihiiNohTXCND5sP7EAtygYBiHzxG621A569VZcGs`) with 2 PDAs (`controller_state` + 0-byte System-owned `market_authority` PDA so `Market.authority == PDA`), enforcing `resolve_after_ts > trading_cutoff_ts`, exact `candle_open_ms == expected_candle_open_ms`, authorized resolver, and on-chain `mark_close_e6 >= strike_e6`.
   - Verified on Devnet (`proof/controller.json`) with 7 on-chain receipts: `create_locked_market` (`29xYyyZZ…`), QA swap (`2YtuBz77…`), `ResolutionTooEarly 6102` (`2VwfGQXa…`), direct EOA `Unauthorized 6008` (`5imJS1D7…`), `WrongCandleWindow 6103` (`47RsLugZ…`), CPI `resolve` (`5euiRpBy…`), and `+9.983588 mUSDC` `claimWinnings` (`3JPZJMxf…`).

---

## Falsifiable Verification

```bash
npm install
npm test
npm run verify:submission -- --url "https://clearline-solana.tranduybaocloud2026.workers.dev" --manifest proof/submission.json
```

`verify:submission` independently verifies (`24/24 PASS`) live Worker endpoints & `HEAD` build SHA parity, strict `400` validation (`strike=350`, `minExp=NaN`, empty/invalid wallet, SOL sub-lot `stressQty=0.001`, invalid swap enums/bounds), full-length forged wire TX relay blocking on both Devnet & Mainnet, Mode 1 live Mainnet 5-strike `SOL` shared-grid invariance + Mainnet USDC `GV1FMGHR::swap` simulation (`err === null`, `CU > 0`, `pmAmmSucceeded === true`), **V2 Atomic Cross-Protocol Blend** (Phoenix Perp Trim + PREDICT Swap in 1 Legacy TX with `before->after` lot & token diff), **V2 Bidirectional Atomic Rollback** (`24578` abort + `6007` rollback of Phoenix fill), **V2 Atomic 2-Strike Bundle** (`2x GV1FMGHR::swap` in 1 TX) + live Mainnet `accrue` probe, **V2 Relay Blocking** of fault-injected Phoenix TXs (`403`), Mode 2 live Phoenix `AVGO` active decision (`status=OK`), closed-wallet & missing-subaccount stops, Practice Market open status past Dec 15, all Short Lifecycle Devnet receipts, mandatory Browser E2E receipts, and all Gate 2 2-PDA Timelock Controller proofs (`6102`/`6008`/`6103`/inner CPI/claim).

---

## Honest Disclosures

- **Units & Cluster Separation:** Mode 1 (`SOL` Mainnet Ladder) uses live Phoenix Mainnet USD and live Solana Mainnet USDC (`EPjFWdd5…`); Mode 2 (`AVGO` Devnet) uses Mainnet read-only perp USD and Devnet test `mUSDC` (`3WQ8hCqT…`) as a 1:1 practice numeraire — not a live Mainnet cash hedge.
- **Authority & Settlement Scope:**
  - Mode 1 Mainnet `SOL` pools (`5tiDSgjj…`) are official PREDICT Mainnet pools settled off-chain by PREDICT's authority without an integrated on-chain oracle.
  - Mode 2 Devnet `AVGO Earnings` (`Fe21hkTB…`) and `AVGO Practice` (`7pPVTjqV…`) were initialized pre-Gate-2 under EOA `34juMm…`; the 2-PDA Timelock Controller (`F6Cdihii…`) is proven on locked market `Fmm3ehUq…` (with Devnet prototype upgrade authority held by `34juMm…` and off-chain Phoenix candle submission by the authorized resolver).
- **Liquidation Boundary:** Binary Cover settles strictly at market resolution and can pay `$0` on touch-and-revert spikes; it does **not** prevent Phoenix margin liquidation.
- **Internal QA Labeling, Devnet Faucet Scope & Cost Boundary:** Designed as an operational `$0` out-of-pocket submission using existing official Mainnet pools and Devnet test balances; all seed, Short Lifecycle, Browser E2E, and Controller receipts are explicitly labeled internal QA separately from external user runs. Devnet test faucet rate-limiting uses per-PoP Cloudflare Edge Cache (`caches.default`) + in-isolate tracking (sufficient for Devnet test tokens; not global multi-region KV/DO).
