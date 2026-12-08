# ClearLine

**Price the pin risk. Trim the perp and buy event cover in one Solana transaction.**

[Open Decision Desk](https://clearline-solana.tranduybaocloud2026.workers.dev) · [Verify Proof Ledger](https://clearline-solana.tranduybaocloud2026.workers.dev/proof) · [Machine-Readable Manifest](https://clearline-solana.tranduybaocloud2026.workers.dev/api/proof.json) · [Watch Demo](#demo-videos)

A perpetuals trader can be directionally right about a catalyst and still breach their loss cap at the exact settlement boundary: trimming on an orderbook locks in spread and gives up favorable upside, while buying binary event cover leaves a **1-tick Pin-Risk Cliff** where the binary option pays `$0` and does not prevent perp liquidation on touch-and-revert spikes.

ClearLine evaluates **Hold**, **Trim (Phoenix L2 sweep + 3.5 bps taker fee)**, **Cover (PREDICT `pm-AMM` accrual-aware `min_output`)**, and discrete **Trim + Cover Blend** from the exact same baseline mark `S0`. On Solana Mainnet, it composes the Phoenix Perpetuals `ReduceOnly` IOC trim strictly before the PREDICT `pm-AMM` swap inside **one Legacy transaction** (`<= 1,232 B`, `<= 1.4M CU`, zero ALTs) so both legs commit together or Solana SVM reverts both.

---

## 30-Second Judge Quickstart

1. **Open SOL Mainnet Desk:** Visit `/` (defaults to Mode 1: live Phoenix Mainnet `SOL` perp position + 5 official PREDICT Mainnet `EPjFWdd5…` USDC pools).
2. **Inspect the Pin-Risk Cliff & Verdict:** Check the top-left `VERDICT` and the two prices straddling the strike cliff (`$0` cover vs `$1/sh` payout), then toggle `Loose Limit → Hold` / `Tight + Pin-Risk → Blend / Trim` / `Ultra-Tight → None Eligible`.
3. **Run Unsigned Mainnet Atomic Simulations (`$0`):** In the top-right **Solana Atomic Execution Hub**, run:
   - `Simulate Atomic Blend (1 TX, $0)` → verifies Phoenix lot reduction + PREDICT USDC/share diff in one transaction.
   - `Abort #1: 24578` & `Rollback #2: 6007` → proves bidirectional SVM rollback when either leg fails.
   - `Simulate 2-Strike Bundle (1 TX, $0)` → executes two distinct `GV1FMGHR::swap` legs in one transaction when the equal-budget search beats single-strike cover.
4. **Verify On-Chain Devnet Receipts & Zero-Wallet Burner:** Switch to **Mode 2 (AVGO)** to sign a Devnet `mUSDC` swap with an in-browser WebCrypto `Ed25519` burner (no wallet extension needed), or open `/proof` for all confirmed Devnet lifecycle, browser QA, and 2-PDA Rust Timelock Controller receipts.

---

## Architecture

```text
Mode 1 / Solana Mainnet (Live Phoenix USD x Live Official PREDICT USDC)
  Phoenix SOL Perp State + L2 Book + 5 PREDICT Pools (Dec 15 ladder; Dec 31 continuity fallback)
    -> Unified S0 Decision Engine (Hold / Trim / Cover / Discrete Blend + 10-Pair 2-Strike Search)
    -> 1 Legacy TX [Phoenix ReduceOnly IOC (minFill=lots) -> PREDICT GV1FMGHR::swap]
    -> 1 Legacy TX [PREDICT swap @ K1 -> PREDICT swap @ K2] (deduplicated ATAs, <= 1,232B)
    -> Standalone Mainnet GV1FMGHR::accrue dry-run probe (dC_t time-decay verification)

Mode 2 / Solana Devnet (Phoenix Read-Only AVGO x Devnet mUSDC Sandbox)
  Phoenix AVGO Read-Only -> AVGO Earnings (Dec 9 AMC) / Auto-Practice (open to Dec 20)
    -> Browser-local WebCrypto Ed25519 Burner (local raw-byte pre-sign + post-sign verifier)
  Separate Locked Market (Fmm3ehUq…)
    -> Rust 2-PDA Controller (F6Cdihii…: controller_state + 0-byte market_authority PDA)
    -> Enforces resolve_after_ts > trading_cutoff_ts & exact candle_open_ms -> PREDICT resolve CPI
```

---

## Falsifiable Proof Matrix

ClearLine separates **live RPC simulations**, **confirmed internal QA Devnet transactions**, and **expected on-chain rejections**.

| Capability | Cluster & Evidence Class | Measured Result / Raw Proof | Verifier / Receipt |
|---|---|---|---|
| **Atomic Cross-Protocol Blend** (Phoenix Trim + PREDICT Cover in 1 TX) | Mainnet · `SIMULATION ONLY` | `1,142 B <= 1,232 B`, `err=null`, Phoenix lots `83 -> 73` (`ReduceOnly=128`), USDC `-2.00`, outcome shares `> 0`, explicit slot-alignment flag (`MEASURED_SAME_SLOT_SIM_AND_RETURN` when slots match) | `POST /api/atomic-blend/prepare` + `/api/swap/simulate` (`verify:submission`) |
| **Bidirectional Atomic Rollback** (`24578` & `6007`) | Mainnet · `EXPECTED REJECTION` (SVM Sim) | Leg 1 `OrderIocMinimumNotMet (24578)` aborts before Leg 2 (`pmAmmInvoked=false`); Leg 2 `SlippageExceeded (6007)` reverts after Leg 1 fill (`SVM_TX_REVERTED_INFERRED_UNCHANGED`) | `verify:submission` fault-injection checks |
| **Atomic 2-Strike Convex Ladder** (`2× GV1FMGHR::swap` in 1 TX) | Mainnet · `SIMULATION ONLY` | `1,028 B <= 1,232 B`, `err=null`, `pmAmmSuccessCount=2`; equal-`$6` search ($55 + $60 vs single $60) reduced worst-case grid loss by `$3.06` (`$8.68 -> $5.63`) on live snapshot (`S0=$59.55`) | `POST /api/two-strike/prepare` + `/api/swap/simulate` |
| **Mainnet `pm-AMM` Time-Decay `accrue` Probe** | Mainnet · `SIMULATION ONLY` | `GV1FMGHR::accrue` dry-run confirms `EXACT_SAME_SLOT` counter advancement (`dC_t`, `err=null`) on official Mainnet SOL pools | `POST /api/pm-amm/accrue-probe` |
| **Fail-Closed Client + Relay Security** | Mainnet & Devnet · `EXPECTED REJECTION` | Client raw-byte verifier locks all 10 Phoenix accounts (`ReduceOnly=128`, `minFill=orderLots`, local tick bounds) + all 12 PREDICT accounts + Ed25519 signature; relays return `403` on forged wire bytes & fault-injected Phoenix TXs | `test/solana-tx.test.mjs` + `verify:submission` |
| **Short Lifecycle End-to-End** (Swap → `6007` → Resolve → Claim) | Devnet · `CONFIRMED · INTERNAL QA` | Allowed swap [`3Ruvh5NT…`](https://solscan.io/tx/3Ruvh5NThYF4VzVseJ1EwYrBYSmNxKMWErB5Mu77pjHwnx3ZdUaLuPaDdhKh2kNbpdPPde6xjBZJi8vxyv1PYB6E?cluster=devnet), `6007` reject (`0` delta) [`2R2F89sU…`](https://solscan.io/tx/2R2F89sUJjKZBxQDKmVktj618MAhkS2Dsbq8B6HuRnzrDbffsJzRBpgFqz6kbS5mgCjgm8W1Rxi2nMLx3agPaviV?cluster=devnet), resolve from final 1m Phoenix `markClose=$314.53` [`5A5CsCd3…`](https://solscan.io/tx/5A5CsCd3ip1TDYb5u7fVeFYkdw9bSksWZcQe2g1rZ5wPTgfZmY99QKPjXnD3K9Bqq5nRYyWSbmvcF6xdp2q2myLc?cluster=devnet), claim `+9.65133 mUSDC` [`2AuDptvb…`](https://solscan.io/tx/2AuDptvbP2FC9Uduu1ExxmUhi1kudVAUh8zAiLwUwkqVFt3W7GxQqaCqtFUisHChspB4QZ87GNnevRi7dBWJ2MiK?cluster=devnet) | `/proof` & `proof/submission.json` |
| **Zero-Wallet Browser Burner E2E** (0 SOL → Fund → Swap + `6007`) | Devnet · `CONFIRMED · INTERNAL QA` | Fresh 0-SOL burner funded `0 -> 0.007 SOL + 15 mUSDC`, swapped `2 mUSDC -> +5.098142 YES` [`MG8yvRCT…`](https://solscan.io/tx/MG8yvRCTGPAenMfcqPeM4fULFSaHsn8UyxPb5LMSjUiHA2jRd2c7gK2j29N2fB9XZZA8f3vjR8b6F5LWkcpXjQh?cluster=devnet); Practice swap [`3nL9rk7C…`](https://solscan.io/tx/3nL9rk7C1E4sJFfr6qN3mHFRyF8SNwLStg1heLgvZBCeCjvJvjR4YGXwFZvubZw1rzVuVsUQCrCuvu1ctRccVfyM?cluster=devnet) & `6007` reject [`bWk7s5MW…`](https://solscan.io/tx/bWk7s5MWdk7f8gz78WN8vYMfpTm99iyYSo6bmUacXwFfyfTbz6QAdmyHEf23ejSKsTARPH5SJqFoiyPVh9EGRVc?cluster=devnet) | `/proof` & `proof/submission.json` |
| **Gate 2 Rust 2-PDA Timelock Controller** (`clearline_timelock`) | Devnet · `CONFIRMED · CONTROLLER` | Locked PDA init [`29xYyyZZ…`](https://solscan.io/tx/29xYyyZZp7CkcQMYofoZF3JosUjTNXmKfxzerM2bqq3wzkxpLSnBaPfCTr7EmrobrStUbQ7TSywWYVvUwDEao8Rx?cluster=devnet), `ResolutionTooEarly (6102)` [`2VwfGQXa…`](https://solscan.io/tx/2VwfGQXadKmWDiD7C3u45EP9itCE4dT5jAMYCR4nvrpvSi8UMhsGZRaZhzH6Kvhk8pB8Ag1PGqwzUbECq684Cb8i?cluster=devnet), direct EOA `Unauthorized (6008)` [`5imJS1D7…`](https://solscan.io/tx/5imJS1D7XFsg6qzAUveFVe66PzD1Zi2mou8QDgVF2Dao3598FA2yEqFeHLDi4c7jBgam955ZfqhEyVjWDmUNiksH?cluster=devnet), `WrongCandleWindow (6103)` [`47RsLugZ…`](https://solscan.io/tx/47RsLugZZNS1EWVv9yWxP2DZwCFJL8ZKmPfzpYz79LfgAfKCuJkV1qWekLv4BXtDimWsKoVNpGhCJk6fvJmJBB8j?cluster=devnet), CPI resolve [`5euiRpBy…`](https://solscan.io/tx/5euiRpByveM68KAoA1x1QfDF8TtYRUjPR3C1E1GZT3wR84DS61nYBNgaP2tUTu4Px8U7HyH7tUjQCRm2Ms1XS7JD?cluster=devnet), claim `+9.983588 mUSDC` [`3JPZJMxf…`](https://solscan.io/tx/3JPZJMxfagdxgjL1yCNxKRVik9yUzy27guVreCT4vHiNG33NY4gVaBXwxJE1WSiKHRcRFK4fGaKCm3xbgyxDixnD?cluster=devnet) | `programs/clearline-timelock/src/lib.rs` |
| **Judging-Window Continuity** (Dec 8 / Dec 10 / Dec 16) | Date-Shifted Verification | `24/24 PASS` across pre-cutoff (`2026-12-08`), post-AVGO auto-Practice (`2026-12-10`), and post-SOL-ladder Dec 31 continuity (`2026-12-16`, official pool `H6Ga4Zh1…`) | `npm run verify:submission` |

---

## Why PREDICT `pm-AMM` Is Load-Bearing

- **Time-decaying liquidity (`L_eff = L_0·√(T−t)`):** Dynamic Gaussian score-dynamics bound LP loss-versus-rebalancing as cutoff approaches, keeping small binary pools (`$5–$350`) continuously quotable without the zero-depth orderbook cliff common to thin event CLOBs before earnings.
- **Measured `pm-AMM` vs Matched-TVL CPMM (`x·y=k`):** ClearLine quotes every active Mainnet SOL pool with exact `@pm-amm/sdk/math` parity (`< 1e-12`), extracts the live 6-bin implied SOL probability distribution with monotonicity checks, and benchmarks a `$5` swap against a matched-price, matched-TVL constant-product FPMM (recomputed live on every `/api/decision?asset=SOL` call under `pmAmmQuantEdge.poolComparisons`). On a live Mainnet snapshot (`S0 = $59.55`, `2026-12-08`), `pm-AMM` delivered **`+18.63%`** (`$50`), **`+5.75%`** (`$55`), **`+6.19%`** (`$60`), **`+1.80%`** (`$65`), and **`-0.37%`** (`$70`, honestly reported where CPMM edged slightly ahead; figures update live with pool reserves and `T−t`).
- **Protocol limitation fixed on-chain:** Native `GV1FMGHR` shares a single `end_ts` for trading cutoff and earliest resolution under an EOA authority. `clearline_timelock` (`F6Cdihii…`) solves this with a 2-PDA architecture (`controller_state` + 0-byte `market_authority` CPI signer) enforcing `resolve_after_ts > trading_cutoff_ts` and exact candle-open equality on-chain.

---

## Authority, Risk & Honest Disclosures

- **External Traction:** All confirmed Devnet receipts and automated browser runs are labeled **internal QA / deployer seed**. **External user traction is unverified / not claimed.**
- **Cluster & Unit Separation:** Mode 1 (`SOL`) uses live Phoenix Mainnet USD and live Solana Mainnet USDC (`EPjFWdd5…`). Mode 2 (`AVGO`) uses read-only Mainnet USD and Devnet test `mUSDC` (`3WQ8hCqT…`) as a 1:1 practice numeraire — not a live Mainnet cash hedge.
- **Settlement & Authority Boundaries:** Official PREDICT Mainnet SOL pools are settled off-chain by PREDICT authority `5tiDSgjj…` without an integrated on-chain oracle. Devnet `AVGO Earnings` (`Fe21hkTB…`) and `AVGO Practice` (`7pPVTjqV…`) were initialized pre-Gate-2 under EOA `34juMm…`; the 2-PDA Timelock Controller (`F6Cdihii…`) is proven on locked market `Fmm3ehUq…` (Devnet prototype upgrade authority held by `34juMm…`; Phoenix candle values submitted off-chain by the authorized resolver).
- **Liquidation Boundary:** Binary Cover pays strictly at resolution and pays `$0` on touch-and-revert spikes; it does **not** prevent Phoenix margin liquidation.
- **Compute Budget & Zero-ALT Boundary:** 2-strike bundles fit in `~1,028 B <= 1,232 B` without ALTs (`3×` swaps exceed `1,232 B`). Depending on new ATA creations and `pm-AMM` solver iterations, some 2-strike pairs can approach the `1.4M CU` SVM cap and are therefore preflight-simulated via `/api/swap/simulate` before live wallet signing.
- **Cost & Devnet Faucet Scope:** Built on `$0` out-of-pocket spend. Devnet faucet rate limiting uses per-PoP Cloudflare Edge Cache (`caches.default`) + in-isolate state (sufficient for Devnet test tokens, not global multi-region KV/DO).

---

## One-Command Verification

```bash
npm install
npm test
npm run verify:submission -- --url "https://clearline-solana.tranduybaocloud2026.workers.dev" --manifest proof/submission.json
```

Expected: `18/18` unit tests pass (`node --test test/*.test.mjs`) and `24/24` live end-to-end submission checks pass (`verify:submission`).

---

## Program & Pool Registry

| Component | Cluster | Address |
|---|---|---|
| PREDICT `pm-AMM` Program | Mainnet & Devnet | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` |
| Phoenix Perpetuals Program | Mainnet | `EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih` |
| ClearLine 2-PDA Timelock Controller | Devnet | `F6CdihiiNohTXCND5sP7EAtygYBiHzxG621A569VZcGs` |
| Mainnet Collateral (`USDC`) | Mainnet | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` |
| Devnet Collateral (`mUSDC`) | Devnet | `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` |
| Devnet `AVGO Earnings` / `AVGO Practice` | Devnet | `Fe21hkTBWpE7ZyYkYSUBNSJZ3N742Ny5i3QTwhs83zN8` / `7pPVTjqVgWpzKXBUP2sRT8DFhgNxdWLrte1KqXS7yKkN` |
| Devnet 2-PDA Locked Market | Devnet | `Fmm3ehUqdv9jrHEGrhxpQT4UdyS6AdQoKYVzFsPLgitX` |
| Mainnet SOL Dec 31 Continuity Pool | Mainnet | `H6Ga4Zh19gqPTxFDbCJCXhpBp3usjMeKKAKxxh4swigT` (`src/pm-amm-core.mjs`) |

## Demo Videos

- **Pitch Video (`<= 3:00`):** *(Link added upon YouTube publish)*
- **Technical Demo Video (`<= 5:00`):** *(Link added upon YouTube publish)*
