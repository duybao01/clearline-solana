/**
 * ClearLine Gate 0 Falsifiable Proof Verifier
 * Usage:
 *   npm run verify:submission -- --url "https://clearline-solana.tranduybaocloud2026.workers.dev" --manifest proof/submission.json
 */

import fs from "node:fs";
import path from "node:path";
import { decodeBase64, decodeMarketAccount, marketState, PM_AMM_PROGRAM_ID, MUSDC_MINT } from "../src/pm-amm-core.mjs";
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
  const res = await fetch(DEVNET_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json();
  if (body.error) throw new Error(JSON.stringify(body.error));
  return body.result;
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

  // 2. Live Phoenix Decision (Active + Closed 0-position stop)
  const [decActiveRes, decClosedRes] = await Promise.all([
    fetch(`${targetUrl}/api/decision?wallet=DuyJffWSmNtaauW2UDiULLUeT1J57UQWphUoZCwvvDdm`),
    fetch(`${targetUrl}/api/decision?wallet=9neW5s72WUe4CvJH48eiB6FSwnJihFXJcvoH5inXjAxf`),
  ]);
  const decActive = await decActiveRes.json();
  const decClosed = await decClosedRes.json();
  record(
    "Live Phoenix L2 + Trader Decision",
    decActiveRes.ok && decActive.snapshots?.phoenixOrderbook?.slot > 0 && decActive.snapshots?.phoenixTrader?.slot > 0 && decActive.decision?.verdict,
    `L2 slot=${decActive.snapshots?.phoenixOrderbook?.slot}, trader slot=${decActive.snapshots?.phoenixTrader?.slot}, side=${decActive.decision?.trader?.side}, verdict=${decActive.decision?.verdict}`,
  );
  record(
    "Zero-Position Wallet Stops Recommendations",
    decClosedRes.ok && decClosed.decision?.status === "NO_ACTIVE_POSITION" && decClosed.decision?.verdict === "NO_RECOMMENDATION",
    `status=${decClosed.decision?.status}, verdict=${decClosed.decision?.verdict}`,
  );

  // 3. RPC Proxy Security Allowlist + Fresh Unsigned Swap Preparation Verification
  const badRpcRes = await fetch(`${targetUrl}/api/rpc/devnet`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getProgramAccounts", params: [PM_AMM_PROGRAM_ID] }),
  });
  record("Devnet RPC Proxy Blocks Non-Allowlisted Method", badRpcRes.status === 403, `getProgramAccounts -> HTTP ${badRpcRes.status}`);

  const dummySigner = "34juMmNUMbMYKCsD4rQgKXLYsn3jQtowfCoLCLfwFeWs";
  const prepRes = await fetch(`${targetUrl}/api/swap/prepare`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ signer: dummySigner, marketKey: "practice", direction: "usdcToYes", amountInUsdc: 2, slippageBps: 100, mode: "normal" }),
  });
  const prep = await prepRes.json();
  let verifiedMsg = null;
  if (prepRes.ok && prep.messageBase64) {
    verifiedMsg = verifySwapMessageBytes(decodeBase64(prep.messageBase64), {
      signer: dummySigner,
      market: prep.preSignCard.marketPda,
      collateralMint: MUSDC_MINT,
      amountInRaw: prep.preSignCard.amountInRaw,
      minOutputRaw: prep.preSignCard.minOutputRaw,
    });
  }
  record(
    "Fresh Unsigned Swap Build + Local Byte Verification",
    Boolean(verifiedMsg),
    verifiedMsg ? `market=${verifiedMsg.market.slice(0, 10)}…, amtIn=${verifiedMsg.amountInRaw}, minOut=${verifiedMsg.minOutputRaw}` : JSON.stringify(prep),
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

  // 5. Optional Gate 2 Timelock Controller verification if present
  if (manifest.timelockController?.programId) {
    const ctrl = manifest.timelockController;
    const lm = ctrl.lockedMarket;
    const ctrlAcct = await rpc("getAccountInfo", [lm.marketPda, { encoding: "base64", commitment: "confirmed" }]);
    const ctrlMkt = ctrlAcct?.value?.data?.[0] ? decodeMarketAccount(ctrlAcct.value.data[0]) : null;
    record(
      "RPC Proof (Gate 2): Timelock Controller Authority PDA",
      Boolean(ctrlMkt && ctrlMkt.authority === lm.marketAuthorityPda && ctrlMkt.resolved === true),
      `controller=${ctrl.programId.slice(0, 10)}…, market.authority=${ctrlMkt?.authority?.slice(0, 10)}…, resolved=${ctrlMkt?.resolved}`,
    );

    const byLabel = Object.fromEntries((ctrl.receipts || []).map((r) => [r.label, r]));
    const [tx6102, tx6008, tx6103, txValid, txClaim2] = await Promise.all([
      rpc("getTransaction", [byLabel.controller_6102_resolution_too_early.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]),
      rpc("getTransaction", [byLabel.controller_6008_direct_eoa_unauthorized.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]),
      rpc("getTransaction", [byLabel.controller_6103_wrong_candle_window.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]),
      rpc("getTransaction", [byLabel.controller_valid_cpi_resolve.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]),
      rpc("getTransaction", [byLabel.controller_internal_qa_positive_claim.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]),
    ]);
    const c2Deltas = txTokenDeltasForOwner(txClaim2, byLabel.controller_internal_qa_positive_claim.signer);
    const c2Gain = c2Deltas[MUSDC_MINT] ?? 0n;
    record(
      "RPC Proof (Gate 2): 6102 Early, 6008 Direct EOA, 6103 Wrong Candle",
      JSON.stringify(tx6102?.meta?.err || "").includes("6102") &&
        JSON.stringify(tx6008?.meta?.err || "").includes("6008") &&
        JSON.stringify(tx6103?.meta?.err || "").includes("6103"),
      `6102=${byLabel.controller_6102_resolution_too_early.signature.slice(0, 8)}…, 6008=${byLabel.controller_6008_direct_eoa_unauthorized.signature.slice(0, 8)}…, 6103=${byLabel.controller_6103_wrong_candle_window.signature.slice(0, 8)}…`,
    );
    record(
      "RPC Proof (Gate 2): Valid CPI Resolve + Positive mUSDC Claim",
      txValid?.meta?.err === null &&
        txTouchesAccounts(txValid, [ctrl.programId, PM_AMM_PROGRAM_ID, lm.marketPda]) &&
        txClaim2?.meta?.err === null &&
        c2Gain > 0n,
      `resolve=${byLabel.controller_valid_cpi_resolve.signature.slice(0, 10)}…, claim=${byLabel.controller_internal_qa_positive_claim.signature.slice(0, 10)}… (+${Number(c2Gain) / 1e6} mUSDC)`,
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
