/**
 * ClearLine Gate 0 Falsifiable Proof Verifier
 * Usage:
 *   npm run verify:submission -- --url "https://clearline-solana.tranduybaocloud2026.workers.dev" --manifest proof/submission.json
 */

import fs from "node:fs";
import path from "node:path";
import {
  decodeBase64,
  decodeMarketAccount,
  marketState,
  PM_AMM_PROGRAM_ID,
  MUSDC_MINT,
  MAINNET_USDC_MINT,
  MAINNET_SOL_LADDER_POOLS,
} from "../src/pm-amm-core.mjs";
import { verifySwapMessageBytes } from "../src/solana-tx.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const envPath = path.join(ROOT, ".env");
const env = {};
if (fs.existsSync(envPath)) {
  for (const ln of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = ln.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim();
  }
}

const args = process.argv.slice(2);
function getArg(flag, fallback) {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}

const BASE_URL = (getArg("--url", process.env.CLEARLINE_SUBMISSION_URL || "") || "").replace(/\/+$/, "");
const MANIFEST_PATH = path.resolve(ROOT, getArg("--manifest", "proof/submission.json"));
const DEVNET_RPC = env.HELIUS_DEVNET_RPC || "https://api.devnet.solana.com";
const JUDGING_END_TS = Math.floor(Date.parse("2026-12-15T23:59:59Z") / 1000);

const checks = [];
function record(name, pass, evidence) {
  checks.push({ name, pass: Boolean(pass), evidence });
}

async function rpc(method, params) {
  const urls = [...new Set([DEVNET_RPC, "https://api.devnet.solana.com"])];
  let lastErr = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const url = urls[attempt % urls.length];
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`RPC HTTP ${res.status}`);
        await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
        continue;
      }
      const body = await res.json();
      if (body.error) {
        if (body.error.code === 429 || String(body.error.message || "").toLowerCase().includes("too many requests")) {
          lastErr = new Error(JSON.stringify(body.error));
          await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
          continue;
        }
        throw new Error(JSON.stringify(body.error));
      }
      return body.result;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
    }
  }
  throw lastErr || new Error("Devnet RPC unavailable");
}

function txTokenDeltasForOwner(tx, ownerStr) {
  const pre = {};
  const post = {};
  for (const b of tx?.meta?.preTokenBalances || []) if (b.owner === ownerStr) pre[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
  for (const b of tx?.meta?.postTokenBalances || []) if (b.owner === ownerStr) post[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
  const out = {};
  for (const m of new Set([...Object.keys(pre), ...Object.keys(post)])) {
    out[m] = (post[m] ?? 0n) - (pre[m] ?? 0n);
  }
  return out;
}

function txTouchesAccounts(tx, requiredAddrs) {
  const keys = (tx?.transaction?.message?.accountKeys || []).map((k) => (typeof k === "string" ? k : k.pubkey));
  return requiredAddrs.every((a) => keys.includes(a));
}

function txSigners(tx) {
  return (tx?.transaction?.message?.accountKeys || []).filter((k) => k?.signer).map((k) => k.pubkey);
}

async function main() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new Error(`Manifest not found: ${MANIFEST_PATH}`);
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const targetUrl = BASE_URL || manifest.deploymentUrl;
  if (!targetUrl) throw new Error("Missing --url or CLEARLINE_SUBMISSION_URL");

  // 1. Live HTTP Endpoint Checks
  const healthRes = await fetch(`${targetUrl}/health`);
  const health = await healthRes.json();
  record(
    "Live /health + programId",
    healthRes.ok && health.ok && health.programId === PM_AMM_PROGRAM_ID,
    `HTTP ${healthRes.status}, commit=${(health.commitSha || "").slice(0, 10)}, program=${health.programId}`,
  );

  const [deskRes, proofRes, proofJsonRes, mktsRes] = await Promise.all([
    fetch(`${targetUrl}/`),
    fetch(`${targetUrl}/proof`),
    fetch(`${targetUrl}/api/proof.json`),
    fetch(`${targetUrl}/api/markets`),
  ]);
  const deskHtml = await deskRes.text();
  const proofHtml = await proofRes.text();
  const proofJson = await proofJsonRes.json();
  const mktsJson = await mktsRes.json();

  record("Live / Desk HTML", deskRes.ok && deskHtml.includes("ClearLine") && deskHtml.includes("GV1FMGHR"), `HTTP ${deskRes.status}, ${deskHtml.length} bytes`);
  record(
    "Live /proof HTML + /api/proof.json",
    proofRes.ok && proofJsonRes.ok && proofHtml.includes(manifest.markets.avgoPractice.marketPda.slice(0, 6)) && proofJson.programId === PM_AMM_PROGRAM_ID,
    `HTTP ${proofRes.status}/${proofJsonRes.status}, devnetSlot=${proofJson.liveRpcCheck?.devnetSlot}`,
  );

  const pract = mktsJson.markets?.practice;
  record(
    "Practice Market Open Past Dec 15",
    mktsRes.ok && pract?.tradable === true && pract.endTs > JUDGING_END_TS && pract.lEffUi > 0,
    `PDA=${pract?.marketPda}, endIso=${pract?.endIso}, L_eff=${pract?.lEffUi}, YES=$${pract?.spotPriceYes}`,
  );

  // 2. Live Phoenix Decision (Active auto-pick + Closed 0-position stop + Mainnet SOL 5-Strike Ladder)
  const [decActiveRes, decClosedRes, decSolRes] = await Promise.all([
    fetch(`${targetUrl}/api/decision?asset=AVGO`),
    fetch(`${targetUrl}/api/decision?asset=AVGO&wallet=9neW5s72WUe4CvJH48eiB6FSwnJihFXJcvoH5inXjAxf`),
    fetch(`${targetUrl}/api/decision?asset=SOL`),
  ]);
  const decActive = await decActiveRes.json();
  const decClosed = await decClosedRes.json();
  const decSol = await decSolRes.json();
  record(
    "Live Phoenix AVGO L2 + Active Trader Decision (Strict status=OK)",
    decActiveRes.ok &&
      decActive.snapshots?.phoenixOrderbook?.slot > 0 &&
      decActive.snapshots?.phoenixTrader?.slot > 0 &&
      decActive.decision?.status === "OK" &&
      decActive.decision?.verdict &&
      decActive.decision?.verdict !== "NO_RECOMMENDATION",
    `L2 slot=${decActive.snapshots?.phoenixOrderbook?.slot}, wallet=${decActive.snapshots?.phoenixTrader?.wallet?.slice(0, 8)}…, side=${decActive.decision?.trader?.side}, status=${decActive.decision?.status}, verdict=${decActive.decision?.verdict}`,
  );
  record(
    "Zero-Position Wallet Stops Recommendations",
    decClosedRes.ok && decClosed.decision?.status === "NO_ACTIVE_POSITION" && decClosed.decision?.verdict === "NO_RECOMMENDATION",
    `status=${decClosed.decision?.status}, verdict=${decClosed.decision?.verdict}`,
  );
  record(
    "Mode 1: Live Mainnet SOL 5-Strike Ladder (Real USDC EPjFWdd5…)",
    decSolRes.ok &&
      decSol.asset === "SOL" &&
      decSol.cluster === "mainnet-beta" &&
      decSol.decision?.status === "OK" &&
      decSol.decision?.unitCluster === "mainnet-beta" &&
      Array.isArray(decSol.decision?.ladderComparison) &&
      decSol.decision.ladderComparison.length === 5 &&
      decSol.selectedMarket?.collateralMint === MAINNET_USDC_MINT,
    `slot=${decSol.snapshots?.mainnetPmAmm?.slot}, strikes=5, bestStrike=$${decSol.decision?.autoBestStrikeUsd}, verdict=${decSol.decision?.verdict}`,
  );

  // 2b. Strict Validation & Anti-Silent-Fallback Regression Checks (all must return HTTP 400, zero HTTP 500)
  const [badStrikeRes, nanMinExpRes, emptyWalRes, badWalRes, badSwapEnumRes, tinySwapRes, nanSlipRes] = await Promise.all([
    fetch(`${targetUrl}/api/decision?asset=AVGO&strike=350`),
    fetch(`${targetUrl}/api/decision?asset=AVGO&minExp=NaN`),
    fetch(`${targetUrl}/api/decision?asset=AVGO&wallet=`),
    fetch(`${targetUrl}/api/decision?asset=AVGO&wallet=not-a-pubkey`),
    fetch(`${targetUrl}/api/swap/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signer: "34juMmNUMbMYKCsD4rQgKXLYsn3jQtowfCoLCLfwFeWs", marketKey: "oops", direction: "oops", amountInUsdc: 2, slippageBps: 100 }),
    }),
    fetch(`${targetUrl}/api/swap/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signer: "34juMmNUMbMYKCsD4rQgKXLYsn3jQtowfCoLCLfwFeWs", marketKey: "practice", direction: "usdcToYes", amountInUsdc: 0.0000001, slippageBps: 100 }),
    }),
    fetch(`${targetUrl}/api/swap/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signer: "34juMmNUMbMYKCsD4rQgKXLYsn3jQtowfCoLCLfwFeWs", marketKey: "practice", direction: "usdcToYes", amountInUsdc: 2, slippageBps: "NaN" }),
    }),
  ]);
  const all400 = [badStrikeRes, nanMinExpRes, emptyWalRes, badWalRes, badSwapEnumRes, tinySwapRes, nanSlipRes].every((r) => r.status === 400);
  record(
    "Strict 400 Validation (Strike Lock, minExp=NaN, Empty/Bad Wallet, Swap Enums/Bounds)",
    all400,
    `statuses=[strike350:${badStrikeRes.status}, minExpNaN:${nanMinExpRes.status}, emptyWal:${emptyWalRes.status}, badWal:${badWalRes.status}, badEnum:${badSwapEnumRes.status}, tinyAmt:${tinySwapRes.status}, nanSlip:${nanSlipRes.status}]`,
  );

  // 3. RPC Proxy Security Allowlist + Full-Instruction Relay Block + Fresh Devnet & Mainnet Swap Preparation/Simulation
  const [badRpcRes, badRelayRes] = await Promise.all([
    fetch(`${targetUrl}/api/rpc/devnet`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getProgramAccounts", params: [PM_AMM_PROGRAM_ID] }),
    }),
    fetch(`${targetUrl}/api/rpc/devnet`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: ["AAAA", { encoding: "base64" }] }),
    }),
  ]);
  record(
    "RPC Proxy Blocks Non-Allowlisted Method & Unverified sendTransaction",
    badRpcRes.status === 403 && badRelayRes.status === 403,
    `getProgramAccounts -> HTTP ${badRpcRes.status}, arbitrary sendTransaction -> HTTP ${badRelayRes.status}`,
  );

  const dummySigner = "34juMmNUMbMYKCsD4rQgKXLYsn3jQtowfCoLCLfwFeWs";
  const [prepRes, mnPrepRes] = await Promise.all([
    fetch(`${targetUrl}/api/swap/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cluster: "devnet", signer: dummySigner, marketKey: "practice", direction: "usdcToYes", amountInUsdc: 2, slippageBps: 100, mode: "normal" }),
    }),
    fetch(`${targetUrl}/api/swap/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cluster: "mainnet-beta", signer: dummySigner, marketPda: MAINNET_SOL_LADDER_POOLS[2].marketPda, direction: "usdcToNo", amountInUsdc: 0.5, slippageBps: 100 }),
    }),
  ]);
  const prep = await prepRes.json();
  const mnPrep = await mnPrepRes.json();
  let verifiedMsg = null;
  let verifiedMnMsg = null;
  if (prepRes.ok && prep.messageBase64) {
    verifiedMsg = verifySwapMessageBytes(decodeBase64(prep.messageBase64), {
      signer: dummySigner,
      market: prep.preSignCard.marketPda,
      collateralMint: MUSDC_MINT,
      amountInRaw: prep.preSignCard.amountInRaw,
      minOutputRaw: prep.preSignCard.minOutputRaw,
    });
  }
  if (mnPrepRes.ok && mnPrep.messageBase64) {
    verifiedMnMsg = verifySwapMessageBytes(decodeBase64(mnPrep.messageBase64), {
      signer: dummySigner,
      market: mnPrep.preSignCard.marketPda,
      collateralMint: MAINNET_USDC_MINT,
      amountInRaw: mnPrep.preSignCard.amountInRaw,
      minOutputRaw: mnPrep.preSignCard.minOutputRaw,
    });
  }
  let mnSimOk = false;
  let mnSimSlot = null;
  if (verifiedMnMsg) {
    const simRes = await fetch(`${targetUrl}/api/swap/simulate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cluster: "mainnet-beta", messageBase64: mnPrep.messageBase64 }),
    });
    const simJson = await simRes.json();
    mnSimOk = simRes.ok && simJson.ok === true && simJson.simulationOnly === true && simJson.slot > 0;
    mnSimSlot = simJson.slot;
  }
  record(
    "Fresh Unsigned Swap Build (Devnet + Mainnet USDC) & Local Byte Verification",
    Boolean(verifiedMsg && verifiedMnMsg && mnSimOk),
    verifiedMsg && verifiedMnMsg
      ? `devnet=${verifiedMsg.market.slice(0, 8)}…(amt=${verifiedMsg.amountInRaw}), mainnet=${verifiedMnMsg.market.slice(0, 8)}…(mint=EPjFWdd5…, simSlot=${mnSimSlot})`
      : JSON.stringify({ prep, mnPrep }),
  );

  // 4. Independent Solana Devnet RPC Verification of Markets + Short Lifecycle Receipts
  const mPdas = [
    manifest.markets.avgoEarnings.marketPda,
    manifest.markets.avgoPractice.marketPda,
    manifest.shortLifecycle.market.marketPda,
  ];
  const accts = await rpc("getMultipleAccounts", [mPdas, { encoding: "base64", commitment: "confirmed" }]);
  const decodedAll = accts.value.map((a) => (a?.owner === PM_AMM_PROGRAM_ID ? decodeMarketAccount(a.data[0]) : null));
  const practSt = decodedAll[1] ? marketState(decodedAll[1]) : null;
  record(
    "Devnet RPC Accounts Owned by GV1FMGHR & Decodable",
    decodedAll.every(Boolean) && practSt && !practSt.resolved && !practSt.expired && practSt.endTs > JUDGING_END_TS && decodedAll[2].resolved === true,
    `earningsResolved=${decodedAll[0]?.resolved}, practiceOpen=${!practSt?.expired}, shortResolved=${decodedAll[2]?.resolved}`,
  );

  const lc = manifest.shortLifecycle;
  const qaSigner = lc.receipts.allowedSwap.signer;
  const deployerSigner = lc.receipts.resolveMarket.signer;
  const shortPda = lc.market.marketPda;

  const [txSwap, tx6007, txResolve, txClaim] = await Promise.all([
    rpc("getTransaction", [lc.receipts.allowedSwap.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]),
    rpc("getTransaction", [lc.receipts.rejected6007Swap.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]),
    rpc("getTransaction", [lc.receipts.resolveMarket.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]),
    rpc("getTransaction", [lc.receipts.claimWinnings.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]),
  ]);

  const swapDeltas = txTokenDeltasForOwner(txSwap, qaSigner);
  const yesDelta = swapDeltas[lc.market.yesMint] ?? 0n;
  const musdcSwapDelta = swapDeltas[MUSDC_MINT] ?? 0n;
  record(
    "RPC Proof: Allowed Swap (Program + Signer + Token Delta)",
    txSwap?.meta?.err === null &&
      txTouchesAccounts(txSwap, [PM_AMM_PROGRAM_ID, shortPda]) &&
      txSigners(txSwap).includes(qaSigner) &&
      musdcSwapDelta === -5_000_000n &&
      yesDelta >= BigInt(lc.receipts.allowedSwap.minOutputRaw),
    `sig=${lc.receipts.allowedSwap.signature.slice(0, 12)}…, mUSDC=${musdcSwapDelta}, YES=+${yesDelta}`,
  );

  const d6007 = txTokenDeltasForOwner(tx6007, qaSigner);
  const zero6007 = Object.values(d6007).every((v) => v === 0n);
  record(
    "RPC Proof: On-Chain SlippageExceeded (6007) + 0 Token Delta",
    JSON.stringify(tx6007?.meta?.err || "").includes("6007") &&
      txTouchesAccounts(tx6007, [PM_AMM_PROGRAM_ID, shortPda]) &&
      txSigners(tx6007).includes(qaSigner) &&
      zero6007,
    `sig=${lc.receipts.rejected6007Swap.signature.slice(0, 12)}…, err=${JSON.stringify(tx6007?.meta?.err)}, zeroDelta=${zero6007}`,
  );

  record(
    "RPC Proof: Resolve Market from Committed Phoenix Candle",
    txResolve?.meta?.err === null &&
      txTouchesAccounts(txResolve, [PM_AMM_PROGRAM_ID, shortPda]) &&
      txSigners(txResolve).includes(deployerSigner) &&
      lc.resolutionRule.observedCandle?.isFinal === true,
    `sig=${lc.receipts.resolveMarket.signature.slice(0, 12)}…, markClose=${lc.resolutionRule.observedCandle?.markClose}, winner=${lc.receipts.resolveMarket.winningSide}`,
  );

  const claimDeltas = txTokenDeltasForOwner(txClaim, qaSigner);
  const claimGain = claimDeltas[MUSDC_MINT] ?? 0n;
  record(
    "RPC Proof: Claim Winnings Positive mUSDC Delta",
    txClaim?.meta?.err === null &&
      txTouchesAccounts(txClaim, [PM_AMM_PROGRAM_ID, shortPda]) &&
      txSigners(txClaim).includes(qaSigner) &&
      claimGain > 0n,
    `sig=${lc.receipts.claimWinnings.signature.slice(0, 12)}…, mUSDC=+${Number(claimGain) / 1e6} (${claimGain} raw)`,
  );

  // 4b. Verify clean-browser E2E Practice Market live swap & 6007 receipts
  if (manifest.browserE2e?.receipts) {
    const b = manifest.browserE2e;
    const [txBSwap, txB6007] = await Promise.all([
      rpc("getTransaction", [b.receipts.livePracticeSwap.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]),
      rpc("getTransaction", [b.receipts.liveBrowser6007.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]),
    ]);
    const bDeltas = txTokenDeltasForOwner(txBSwap, b.burnerPubkey);
    const bNoDelta = bDeltas[manifest.markets.avgoPractice.noMint] ?? 0n;
    const b6007Deltas = txTokenDeltasForOwner(txB6007, b.burnerPubkey);
    const b6007Zero = Object.values(b6007Deltas).every((v) => v === 0n);
    record(
      "RPC Proof: Browser Burner Live Practice Swap & UI 6007",
      txBSwap?.meta?.err === null &&
        txTouchesAccounts(txBSwap, [PM_AMM_PROGRAM_ID, b.practiceMarketPda]) &&
        bNoDelta >= BigInt(b.receipts.livePracticeSwap.minOutputRaw) &&
        JSON.stringify(txB6007?.meta?.err || "").includes("6007") &&
        b6007Zero,
      `swap=${b.receipts.livePracticeSwap.signature.slice(0, 10)}… (NO=+${bNoDelta}), 6007=${b.receipts.liveBrowser6007.signature.slice(0, 10)}… (zeroDelta=${b6007Zero})`,
    );
  }

  // 5. Required Gate 2 Timelock Controller verification (strict exact codes, create tx, window timing, inner CPI, claim ix)
  const ctrl = manifest.timelockController;
  if (!ctrl?.programId) {
    record("RPC Proof (Gate 2): Timelock Controller Present", false, "timelockController missing from submission manifest");
  } else {
    const lm = ctrl.lockedMarket;
    const byLabel = Object.fromEntries((ctrl.receipts || []).map((r) => [r.label, r]));
    const [ctrlAcct, txCreate2, tx6102, tx6008, tx6103, txValid, txClaim2] = await Promise.all([
      rpc("getAccountInfo", [lm.marketPda, { encoding: "base64", commitment: "confirmed" }]),
      rpc("getTransaction", [byLabel.controller_create_locked_market.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]),
      rpc("getTransaction", [byLabel.controller_6102_resolution_too_early.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]),
      rpc("getTransaction", [byLabel.controller_6008_direct_eoa_unauthorized.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]),
      rpc("getTransaction", [byLabel.controller_6103_wrong_candle_window.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]),
      rpc("getTransaction", [byLabel.controller_valid_cpi_resolve.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]),
      rpc("getTransaction", [byLabel.controller_internal_qa_positive_claim.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]),
    ]);
    const ctrlMkt = ctrlAcct?.value?.data?.[0] ? decodeMarketAccount(ctrlAcct.value.data[0]) : null;
    record(
      "RPC Proof (Gate 2): create_locked_market + Authority PDA",
      Boolean(
        txCreate2?.meta?.err === null &&
          txTouchesAccounts(txCreate2, [ctrl.programId, PM_AMM_PROGRAM_ID, lm.marketPda, lm.marketAuthorityPda]) &&
          ctrlMkt &&
          ctrlMkt.authority === lm.marketAuthorityPda &&
          ctrlMkt.resolved === true,
      ),
      `create=${byLabel.controller_create_locked_market.signature.slice(0, 10)}…, controller=${ctrl.programId.slice(0, 10)}…, authority=${ctrlMkt?.authority?.slice(0, 10)}…`,
    );

    const customCode = (tx) => (Array.isArray(tx?.meta?.err?.InstructionError) ? tx.meta.err.InstructionError[1]?.Custom : null);
    const inTimelockWindow =
      typeof tx6102?.blockTime === "number" &&
      tx6102.blockTime > lm.tradingCutoffTs &&
      tx6102.blockTime < lm.resolveAfterTs;
    record(
      "RPC Proof (Gate 2): Exact 6102 (in-window), 6008 EOA, 6103 Candle",
      customCode(tx6102) === 6102 &&
        inTimelockWindow &&
        txTouchesAccounts(tx6102, [ctrl.programId, lm.marketPda]) &&
        customCode(tx6008) === 6008 &&
        txTouchesAccounts(tx6008, [PM_AMM_PROGRAM_ID, lm.marketPda]) &&
        customCode(tx6103) === 6103 &&
        txTouchesAccounts(tx6103, [ctrl.programId, lm.marketPda]),
      `6102(bt=${tx6102?.blockTime} in (${lm.tradingCutoffTs},${lm.resolveAfterTs}))=${byLabel.controller_6102_resolution_too_early.signature.slice(0, 8)}…, 6008=${byLabel.controller_6008_direct_eoa_unauthorized.signature.slice(0, 8)}…, 6103=${byLabel.controller_6103_wrong_candle_window.signature.slice(0, 8)}…`,
    );

    const hasInnerPmAmmCpi = (txValid?.meta?.innerInstructions || []).some((grp) =>
      (grp.instructions || []).some((ix) => ix.programId === PM_AMM_PROGRAM_ID),
    );
    const claimHasPmAmmIx = (txClaim2?.transaction?.message?.instructions || []).some((ix) => ix.programId === PM_AMM_PROGRAM_ID);
    const c2Deltas = txTokenDeltasForOwner(txClaim2, byLabel.controller_internal_qa_positive_claim.signer);
    const c2Gain = c2Deltas[MUSDC_MINT] ?? 0n;
    record(
      "RPC Proof (Gate 2): Inner CPI Resolve + Positive mUSDC Claim",
      txValid?.meta?.err === null &&
        txTouchesAccounts(txValid, [ctrl.programId, PM_AMM_PROGRAM_ID, lm.marketPda]) &&
        hasInnerPmAmmCpi &&
        txClaim2?.meta?.err === null &&
        claimHasPmAmmIx &&
        c2Gain > 0n,
      `resolve=${byLabel.controller_valid_cpi_resolve.signature.slice(0, 10)}… (innerCPI=${hasInnerPmAmmCpi}), claim=${byLabel.controller_internal_qa_positive_claim.signature.slice(0, 10)}… (+${Number(c2Gain) / 1e6} mUSDC)`,
    );
  }

  // Output compact Markdown table
  console.log("| Check | PASS/FAIL | Evidence |");
  console.log("|---|---|---|");
  for (const c of checks) {
    console.log(`| ${c.name} | ${c.pass ? "PASS" : "FAIL"} | ${c.evidence} |`);
  }
  const failed = checks.filter((c) => !c.pass);
  console.log(`\nSummary: ${checks.length - failed.length}/${checks.length} PASS`);
  if (failed.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error("VERIFY FAILED:", err);
  process.exit(1);
});
