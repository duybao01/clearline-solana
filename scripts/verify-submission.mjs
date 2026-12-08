/**
 * ClearLine Gate 0 Falsifiable Proof Verifier
 * Usage:
 *   npm run verify:submission -- --url "https://clearline-solana.tranduybaocloud2026.workers.dev" --manifest proof/submission.json
 */

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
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
  for (let attempt = 0; attempt < 8; attempt++) {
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
        await new Promise((r) => setTimeout(r, Math.min(5000, 1100 * (attempt + 1))));
        continue;
      }
      const body = await res.json();
      if (body.error) {
        if (body.error.code === 429 || body.error.code === -32005 || String(body.error.message || "").toLowerCase().includes("too many requests")) {
          lastErr = new Error(JSON.stringify(body.error));
          await new Promise((r) => setTimeout(r, Math.min(5000, 1200 * (attempt + 1))));
          continue;
        }
        throw new Error(JSON.stringify(body.error));
      }
      return body.result;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, Math.min(5000, 1000 * (attempt + 1))));
    }
  }
  throw lastErr || new Error("Devnet RPC unavailable");
}

async function rpcGetTx(sig) {
  await new Promise((r) => setTimeout(r, 260));
  return rpc("getTransaction", [sig, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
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

  // 1. Live HTTP Endpoint Checks + Build Commit Parity
  let localHeadSha = null;
  if (!args.includes("--skip-head-check")) {
    try {
      localHeadSha = execSync("git rev-parse HEAD", { cwd: ROOT, encoding: "utf8" }).trim();
    } catch {
      localHeadSha = null;
    }
  }

  const healthRes = await fetch(`${targetUrl}/health`);
  const health = await healthRes.json();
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

  const shaParityOk =
    Boolean(health.buildCommitSha) &&
    health.buildCommitSha === proofJson.buildCommitSha &&
    (!localHeadSha || health.buildCommitSha === localHeadSha);
  record(
    "Live /health + programId + HEAD Build SHA Parity",
    healthRes.ok && health.ok && health.programId === PM_AMM_PROGRAM_ID && shaParityOk,
    `HTTP ${healthRes.status}, liveBuild=${(health.buildCommitSha || "").slice(0, 10)}, head=${(localHeadSha || "skipped").slice(0, 10)}, proofCaptured=${(health.proofCapturedCommit || "").slice(0, 10)}`,
  );

  record("Live / Desk HTML", deskRes.ok && deskHtml.includes("ClearLine") && deskHtml.includes("GV1FMGHR"), `HTTP ${deskRes.status}, ${deskHtml.length} bytes`);
  record(
    "Live /proof HTML + /api/proof.json",
    proofRes.ok && proofJsonRes.ok && proofHtml.includes(manifest.markets.avgoPractice.marketPda.slice(0, 6)) && proofJson.programId === PM_AMM_PROGRAM_ID,
    `HTTP ${proofRes.status}/${proofJsonRes.status}, devnetSlot=${proofJson.liveRpcCheck?.devnetSlot}, mainnetSlot=${proofJson.liveMainnetRpcCheck?.mainnetSlot}`,
  );

  const pract = mktsJson.markets?.practice;
  record(
    "Practice Market Open Past Dec 15",
    mktsRes.ok && pract?.tradable === true && pract.endTs > JUDGING_END_TS && pract.lEffUi > 0,
    `PDA=${pract?.marketPda}, endIso=${pract?.endIso}, L_eff=${pract?.lEffUi}, YES=$${pract?.spotPriceYes}`,
  );

  // 2. Live Phoenix Decision (Active auto-pick + Closed 0-position stop + Mainnet SOL 5-Strike Shared-Grid Ladder)
  const [decActiveRes, decClosedRes, decSolRes, decSolLooseRes, decSolMissingSubRes] = await Promise.all([
    fetch(`${targetUrl}/api/decision?asset=AVGO`),
    fetch(`${targetUrl}/api/decision?asset=AVGO&wallet=9neW5s72WUe4CvJH48eiB6FSwnJihFXJcvoH5inXjAxf`),
    fetch(`${targetUrl}/api/decision?asset=SOL`),
    fetch(`${targetUrl}/api/decision?asset=SOL&maxLoss=100`),
    fetch(`${targetUrl}/api/decision?asset=SOL&sub=99999`),
  ]);
  const decActive = await decActiveRes.json();
  const decClosed = await decClosedRes.json();
  const decSol = await decSolRes.json();
  const decSolLoose = await decSolLooseRes.json();
  const decSolMissingSub = await decSolMissingSubRes.json();
  record(
    "Live Phoenix AVGO L2 + Active Trader Decision (Strict status=OK & Tradable Pool)",
    decActiveRes.ok &&
      decActive.snapshots?.phoenixOrderbook?.slot > 0 &&
      decActive.snapshots?.phoenixTrader?.slot > 0 &&
      decActive.selectedMarket?.tradable === true &&
      decActive.decision?.status === "OK" &&
      decActive.decision?.verdict &&
      decActive.decision?.verdict !== "NO_RECOMMENDATION" &&
      (decActive.decision?.strategies?.cover?.coverOutShares > 0 || decActive.decision?.pmAmmSizeCurve?.some((r) => r.outUi > 0)),
    `L2 slot=${decActive.snapshots?.phoenixOrderbook?.slot}, pool=${decActive.selectedMarketKey || decActive.selectedMarket?.key || "?"}, tradable=${decActive.selectedMarket?.tradable}, wallet=${decActive.snapshots?.phoenixTrader?.wallet?.slice(0, 8)}…, side=${decActive.decision?.trader?.side}, verdict=${decActive.decision?.verdict}`,
  );
  record(
    "Zero-Position Wallet & Missing Subaccount Stop Recommendations",
    decClosedRes.ok &&
      decClosed.decision?.status === "NO_ACTIVE_POSITION" &&
      decClosed.decision?.verdict === "NO_RECOMMENDATION" &&
      decSolMissingSubRes.ok &&
      decSolMissingSub.decision?.status === "SUBACCOUNT_NOT_FOUND" &&
      decSolMissingSub.decision?.verdict === "NO_RECOMMENDATION",
    `closed=${decClosed.decision?.status}, sub99999=${decSolMissingSub.decision?.status}`,
  );
  const isContinuityMode = Boolean(decSol.continuityFallbackActive);
  const expectedStrikeCount = isContinuityMode ? 1 : 5;
  const looseRows = decSolLoose.decision?.ladderComparison || [];
  const favVals = new Set(looseRows.map((r) => r.favorablePnl));
  const worstVals = new Set(looseRows.map((r) => r.worstCaseLossUsd));
  const sharedGridInvariant =
    decSolLooseRes.ok &&
    decSolLoose.decision?.verdict === "HOLD" &&
    decSolLoose.decision?.autoBestStrikeUsd === null &&
    looseRows.length === expectedStrikeCount &&
    looseRows.every((r) => r.verdict === "HOLD" && r.autoBest === false) &&
    favVals.size === 1 &&
    worstVals.size === 1;
  record(
    "Mode 1: Live Mainnet SOL Ladder & Shared-Grid Invariance",
    decSolRes.ok &&
      decSol.asset === "SOL" &&
      decSol.cluster === "mainnet-beta" &&
      decSol.decision?.status === "OK" &&
      decSol.decision?.unitCluster === "mainnet-beta" &&
      decSol.selectedMarket?.tradable === true &&
      Array.isArray(decSol.decision?.ladderComparison) &&
      decSol.decision.ladderComparison.length === expectedStrikeCount &&
      decSol.selectedMarket?.collateralMint === MAINNET_USDC_MINT &&
      sharedGridInvariant,
    `slot=${decSol.snapshots?.mainnetPmAmm?.slot}, strikes=${expectedStrikeCount}${isContinuityMode ? " (post-Dec15 continuity)" : ""}, bestStrike=${decSol.decision?.autoBestStrikeUsd ?? "null"}, holdFav=${[...favVals].join("/")}, holdWorst=${[...worstVals].join("/")}`,
  );

  // 2b. Strict Validation & Anti-Silent-Fallback Regression Checks (all must return HTTP 400, zero HTTP 500/502)
  const overflowPubkey = "z".repeat(44);
  const [badStrikeRes, nanMinExpRes, emptyWalRes, badWalRes, overflowWalDecRes, overflowWalBalRes, subLotStressRes, badSwapEnumRes, tinySwapRes, nanSlipRes] = await Promise.all([
    fetch(`${targetUrl}/api/decision?asset=AVGO&strike=350`),
    fetch(`${targetUrl}/api/decision?asset=AVGO&minExp=NaN`),
    fetch(`${targetUrl}/api/decision?asset=AVGO&wallet=`),
    fetch(`${targetUrl}/api/decision?asset=AVGO&wallet=not-a-pubkey`),
    fetch(`${targetUrl}/api/decision?asset=SOL&wallet=${overflowPubkey}`),
    fetch(`${targetUrl}/api/wallet/balances?cluster=mainnet-beta&wallet=${overflowPubkey}`),
    fetch(`${targetUrl}/api/decision?asset=SOL&stressMode=1&stressQty=0.001`),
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
  const all400 = [badStrikeRes, nanMinExpRes, emptyWalRes, badWalRes, overflowWalDecRes, overflowWalBalRes, subLotStressRes, badSwapEnumRes, tinySwapRes, nanSlipRes].every((r) => r.status === 400);
  record(
    "Strict 400 Validation (Strike, minExp, 32-Byte Pubkey Overflow, SOL Sub-Lot, Swap Bounds)",
    all400,
    `statuses=[strike350:${badStrikeRes.status}, minExpNaN:${nanMinExpRes.status}, emptyWal:${emptyWalRes.status}, badWal:${badWalRes.status}, z44Dec:${overflowWalDecRes.status}, z44Bal:${overflowWalBalRes.status}, solSubLot:${subLotStressRes.status}, badEnum:${badSwapEnumRes.status}, tinyAmt:${tinySwapRes.status}, nanSlip:${nanSlipRes.status}]`,
  );

  // 3. RPC Proxy Security Allowlist + Full-Length Signed Non-Allowlisted Wire TX Relay Block (Devnet & Mainnet)
  const probeKp = Keypair.generate();
  const sysTx = new Transaction({ feePayer: probeKp.publicKey, recentBlockhash: "11111111111111111111111111111111" });
  sysTx.add(SystemProgram.transfer({ fromPubkey: probeKp.publicKey, toPubkey: probeKp.publicKey, lamports: 1000 }));
  sysTx.sign(probeKp);
  const forgedWireB64 = Buffer.from(sysTx.serialize()).toString("base64");

  const [badRpcRes, badDevRelayRes, badMnRelayRes] = await Promise.all([
    fetch(`${targetUrl}/api/rpc/devnet`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getProgramAccounts", params: [PM_AMM_PROGRAM_ID] }),
    }),
    fetch(`${targetUrl}/api/rpc/devnet`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: [forgedWireB64, { encoding: "base64" }] }),
    }),
    fetch(`${targetUrl}/api/rpc/mainnet`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: [forgedWireB64, { encoding: "base64" }] }),
    }),
  ]);
  record(
    "RPC Proxy Blocks Non-Allowlisted Method & Full-Length Forged Wire TX (Devnet + Mainnet)",
    badRpcRes.status === 403 && badDevRelayRes.status === 403 && badMnRelayRes.status === 403,
    `getProgramAccounts -> ${badRpcRes.status}, forgedDevnetTx(${forgedWireB64.length}b) -> ${badDevRelayRes.status}, forgedMainnetTx -> ${badMnRelayRes.status}`,
  );

  // Pick a live funded Mainnet canonical-ATA holder via /api/swap/dry-run-payer and active tradable Mainnet pool dynamically (zero hardcoded pre-cutoff pool/trader!)
  const devSigner = "34juMmNUMbMYKCsD4rQgKXLYsn3jQtowfCoLCLfwFeWs";
  let mnSimSigner = null;
  let mnSimAmount = 0.1;
  let mnSimRole = "unavailable";
  try {
    const dr = await (await fetch(`${targetUrl}/api/swap/dry-run-payer?minUsdc=0.1`)).json();
    if (dr?.ok && dr.payer) {
      mnSimSigner = dr.payer;
      mnSimRole = dr.role || "funded_ata";
    }
  } catch {}

  const activeSolPoolsPre = (decSol.mainnetSolLadder || []).filter((p) => p.tradable);
  const liveSingleSwapPda = decSol.selectedMarket?.tradable
    ? decSol.selectedMarket.marketPda
    : activeSolPoolsPre[0]?.marketPda || null;
  const [prepRes, mnPrepRes] = await Promise.all([
    fetch(`${targetUrl}/api/swap/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cluster: "devnet", signer: devSigner, marketKey: "practice", direction: "usdcToYes", amountInUsdc: 2, slippageBps: 100, mode: "normal" }),
    }),
    mnSimSigner && liveSingleSwapPda
      ? fetch(`${targetUrl}/api/swap/prepare`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cluster: "mainnet-beta", signer: mnSimSigner, marketPda: liveSingleSwapPda, direction: "usdcToNo", amountInUsdc: mnSimAmount, slippageBps: 100 }),
        })
      : Promise.resolve({ ok: false, json: async () => ({ error: "Missing live dry-run payer or active Mainnet pool" }) }),
  ]);
  const prep = await prepRes.json();
  const mnPrep = await mnPrepRes.json();
  let verifiedMsg = null;
  let verifiedMnMsg = null;
  if (prepRes.ok && prep.messageBase64) {
    verifiedMsg = verifySwapMessageBytes(decodeBase64(prep.messageBase64), {
      signer: devSigner,
      market: prep.preSignCard.marketPda,
      collateralMint: MUSDC_MINT,
      amountInRaw: prep.preSignCard.amountInRaw,
      minOutputRaw: prep.preSignCard.minOutputRaw,
    });
  }
  if (mnPrepRes.ok && mnPrep.messageBase64) {
    verifiedMnMsg = verifySwapMessageBytes(decodeBase64(mnPrep.messageBase64), {
      signer: mnSimSigner,
      market: mnPrep.preSignCard.marketPda,
      collateralMint: MAINNET_USDC_MINT,
      amountInRaw: mnPrep.preSignCard.amountInRaw,
      minOutputRaw: mnPrep.preSignCard.minOutputRaw,
    });
  }
  let simJson = null;
  if (verifiedMnMsg) {
    const simRes = await fetch(`${targetUrl}/api/swap/simulate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cluster: "mainnet-beta", messageBase64: mnPrep.messageBase64 }),
    });
    simJson = await simRes.json();
  }
  const mnSimPassed = Boolean(
    simJson &&
      simJson.ok === true &&
      simJson.rpcResponded === true &&
      simJson.simulationOnly === true &&
      simJson.simulationPassed === true &&
      simJson.err === null &&
      simJson.unitsConsumed > 0 &&
      simJson.pmAmmSucceeded === true &&
      simJson.slot > 0,
  );
  record(
    "Fresh Swap Build + Live Mainnet GV1FMGHR::swap Simulation (err=null, CU>0, pmAmmSuccess)",
    Boolean(verifiedMsg && verifiedMnMsg && mnSimPassed),
    verifiedMsg && verifiedMnMsg && simJson
      ? `devnet=${verifiedMsg.market.slice(0, 8)}…, mainnet=${verifiedMnMsg.market.slice(0, 8)}… (${mnSimRole}, err=${JSON.stringify(simJson.err)}, CU=${simJson.unitsConsumed}, pmAmmSuccess=${simJson.pmAmmSucceeded}, slot=${simJson.slot})`
      : JSON.stringify({ prep: prep?.error, mnPrep: mnPrep?.error, simJson }),
  );

  // 3b. V2 Checks: Atomic Cross-Protocol Blend (Phoenix + PREDICT in 1 TX), Bidirectional Rollback (24578 & 6007), 2-Strike Atomic Bundle, Accrue Probe, and Full Tamper Matrix
  // Strictly read live trader, side, subaccount, and active Mainnet pools dynamically from /api/decision?asset=SOL (zero hardcoded pre-cutoff keys or fallback traders!)
  const apLive = decSol.decision?.atomicBlendPlan;
  const activeSolPools = (decSol.mainnetSolLadder || []).filter((p) => p.tradable);
  const atomicSigner = decSol.snapshots?.phoenixTrader?.wallet || null;
  const atomicSub = apLive?.subaccountIndex ?? decSol.decision?.trader?.subaccountIndex ?? 0;
  const atomicSide = apLive?.phoenixSide ?? (decSol.decision?.trader?.side === "SHORT" ? 0 : 1);
  const atomicLots = Math.max(1, Math.min(10, Math.abs(Number(apLive?.currentBaseLots ?? decSol.decision?.trader?.basePositionLots ?? 0)) || 1));
  const sortedByDepth = [...activeSolPools].sort((a, b) => Number(b.vaultUsdcUi || 0) - Number(a.vaultUsdcUi || 0));
  const atomicPoolObj =
    activeSolPools.find((p) => p.marketPda === apLive?.coverMarketPda) ||
    sortedByDepth[0] ||
    decSol.selectedMarket ||
    null;
  const atomicMktKey = atomicPoolObj?.key || null;
  const atomicSpendUsdc = Number(atomicPoolObj?.vaultUsdcUi || 0) < 3 ? 0.25 : 2;
  const atomicDir = atomicSide === 1 ? "usdcToNo" : "usdcToYes";
  const twoStrikePools = sortedByDepth.slice(0, 2);
  const canRunTwoStrike = twoStrikePools.length >= 2;
  const accruePoolObj = activeSolPools.find((p) => p.tradable && Number(p.lEffUi || 0) > 0) || activeSolPools[0] || null;
  const accrueMktKey = accruePoolObj?.key || null;

  const [abPassPrep, ab24578Prep, ab6007Prep, twoStrikePrep, accrueProbeRes] = await Promise.all([
    atomicSigner && atomicMktKey
      ? fetch(`${targetUrl}/api/atomic-blend/prepare`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ signer: atomicSigner, subaccountIndex: atomicSub, marketKey: atomicMktKey, direction: atomicDir, amountInUsdc: atomicSpendUsdc, slippageBps: 200, trimBaseLots: atomicLots, phoenixSide: atomicSide, simulationFault: "none" }),
        }).then(async (r) => ({ status: r.status, json: await r.json() }))
      : Promise.resolve({ status: 0, json: { error: "Missing live atomicSigner or active Mainnet pool" } }),
    atomicSigner && atomicMktKey
      ? fetch(`${targetUrl}/api/atomic-blend/prepare`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ signer: atomicSigner, subaccountIndex: atomicSub, marketKey: atomicMktKey, direction: atomicDir, amountInUsdc: atomicSpendUsdc, slippageBps: 200, trimBaseLots: atomicLots, phoenixSide: atomicSide, simulationFault: "phoenix_ioc_abort_24578" }),
        }).then(async (r) => ({ status: r.status, json: await r.json() }))
      : Promise.resolve({ status: 0, json: { error: "Missing live atomicSigner or active Mainnet pool" } }),
    atomicSigner && atomicMktKey
      ? fetch(`${targetUrl}/api/atomic-blend/prepare`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ signer: atomicSigner, subaccountIndex: atomicSub, marketKey: atomicMktKey, direction: atomicDir, amountInUsdc: atomicSpendUsdc, slippageBps: 200, trimBaseLots: atomicLots, phoenixSide: atomicSide, simulationFault: "predict_slippage_6007" }),
        }).then(async (r) => ({ status: r.status, json: await r.json() }))
      : Promise.resolve({ status: 0, json: { error: "Missing live atomicSigner or active Mainnet pool" } }),
    !canRunTwoStrike
      ? Promise.resolve({ status: 200, json: { continuitySinglePool: true } })
      : fetch(`${targetUrl}/api/two-strike/prepare`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            signer: atomicSigner,
            slippageBps: 500,
            legs: [
              { marketKey: twoStrikePools[0].key, direction: atomicDir, amountInUsdc: 2 },
              { marketKey: twoStrikePools[1].key, direction: atomicDir, amountInUsdc: 2 },
            ],
          }),
        }).then(async (r) => ({ status: r.status, json: await r.json() })),
    accrueMktKey
      ? fetch(`${targetUrl}/api/pm-amm/accrue-probe`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ marketKey: accrueMktKey }),
        }).then(async (r) => ({ status: r.status, json: await r.json() }))
      : Promise.resolve({ status: 0, json: { error: "No active Mainnet SOL pool for accrue probe" } }),
  ]);

  const [abPassSim, ab24578Sim, ab6007Sim, twoStrikeSim] = await Promise.all([
    abPassPrep.json?.messageBase64
      ? fetch(`${targetUrl}/api/swap/simulate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cluster: "mainnet-beta", messageBase64: abPassPrep.json.messageBase64 }) }).then((r) => r.json())
      : Promise.resolve(null),
    ab24578Prep.json?.messageBase64
      ? fetch(`${targetUrl}/api/swap/simulate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cluster: "mainnet-beta", messageBase64: ab24578Prep.json.messageBase64 }) }).then((r) => r.json())
      : Promise.resolve(null),
    ab6007Prep.json?.messageBase64
      ? fetch(`${targetUrl}/api/swap/simulate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cluster: "mainnet-beta", messageBase64: ab6007Prep.json.messageBase64 }) }).then((r) => r.json())
      : Promise.resolve(null),
    twoStrikePrep.json?.messageBase64
      ? fetch(`${targetUrl}/api/swap/simulate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cluster: "mainnet-beta", messageBase64: twoStrikePrep.json.messageBase64 }) }).then((r) => r.json())
      : Promise.resolve(null),
  ]);

  const passBeforeLots = abPassSim?.postStateDiff?.phoenix?.beforeBaseLots;
  const passAfterLots = abPassSim?.postStateDiff?.phoenix?.afterBaseLots;
  const expectedAfterLots =
    Number.isInteger(passBeforeLots) ? passBeforeLots + (atomicSide === 1 ? -atomicLots : atomicLots) : null;
  const abPassOk = Boolean(
    abPassPrep.status === 200 &&
      abPassPrep.json.wireBytesLength <= 1232 &&
      abPassSim?.simulationPassed === true &&
      abPassSim.err === null &&
      abPassSim.phoenixSucceeded === true &&
      abPassSim.pmAmmSucceeded === true &&
      Number.isInteger(passBeforeLots) &&
      Number.isInteger(passAfterLots) &&
      passAfterLots === expectedAfterLots &&
      abPassSim.postStateDiff?.phoenix?.effectiveFilledBaseLots === atomicLots &&
      Math.abs((abPassSim.postStateDiff?.usdcDeltaUi ?? 0) + atomicSpendUsdc) < 1e-5 &&
      abPassSim.postStateDiff?.legs?.[0]?.sharesDeltaUi > 0,
  );
  record(
    "V2 Module A: Atomic Cross-Protocol Blend (Phoenix Perp Trim + PREDICT Swap in 1 Legacy TX)",
    abPassOk,
    `pool=${atomicMktKey}, wire=${abPassPrep.json?.wireBytesLength}B, CU=${abPassSim?.unitsConsumed}, err=${JSON.stringify(abPassSim?.err)}, lots=${passBeforeLots}->${passAfterLots}, usdc=${abPassSim?.postStateDiff?.usdcDeltaUi}, out=+${abPassSim?.postStateDiff?.legs?.[0]?.sharesDeltaUi}`,
  );

  const rbBeforeLots = ab6007Sim?.postStateDiff?.phoenix?.beforeBaseLots;
  const rbAfterLots = ab6007Sim?.postStateDiff?.phoenix?.afterBaseLots;
  const abRollbackOk = Boolean(
    ab24578Sim?.rollbackProof?.direction === "LEG1_PHOENIX_IOC_ABORT_24578" &&
      ab24578Sim.pmAmmInvoked === false &&
      ab24578Sim.postStateDiff?.usdcDeltaUi === 0 &&
      ab6007Sim?.rollbackProof?.direction === "LEG2_PREDICT_SLIPPAGE_6007_ROLLED_BACK_PHOENIX" &&
      ab6007Sim.phoenixSucceeded === true &&
      ab6007Sim.postStateDiff?.usdcDeltaUi === 0 &&
      Number.isInteger(rbBeforeLots) &&
      Number.isInteger(rbAfterLots) &&
      rbBeforeLots === rbAfterLots,
  );
  record(
    "V2 Module A/D: Bidirectional Atomic Rollback Proof (Phoenix 24578 Abort + PREDICT 6007 Rolls Back Phoenix)",
    abRollbackOk,
    `leg1Abort=${ab24578Sim?.rollbackProof?.direction}(pmInvoked=${ab24578Sim?.pmAmmInvoked},usdc=${ab24578Sim?.postStateDiff?.usdcDeltaUi}), leg2Rollback=${ab6007Sim?.rollbackProof?.direction}(phxPreFill=${ab6007Sim?.phoenixSucceeded},lots=${rbBeforeLots}->${rbAfterLots})`,
  );

  const accrueDeltaYes = BigInt(accrueProbeRes.json?.accrualDelta?.yesDistributedDeltaRaw || 0);
  const accrueDeltaNo = BigInt(accrueProbeRes.json?.accrualDelta?.noDistributedDeltaRaw || 0);
  const accrueOk = Boolean(
    accrueProbeRes.status === 200 &&
      accrueProbeRes.json?.simulationPassed === true &&
      accrueProbeRes.json?.unitsConsumed > 0 &&
      accrueProbeRes.json?.beforeSlot > 0 &&
      accrueProbeRes.json?.simSlot > 0 &&
      accrueProbeRes.json?.sameSlotObservation === true &&
      accrueProbeRes.json?.accrualObserved === true &&
      (accrueProbeRes.json?.accrualDelta?.elapsedSeconds ?? 0) > 0 &&
      (accrueDeltaYes > 0n || accrueDeltaNo > 0n),
  );
  const twoStrikeOk = !canRunTwoStrike
    ? decSol.decision?.twoStrikeLadder?.available === false
    : Boolean(
        twoStrikePrep.status === 200 &&
          twoStrikePrep.json.wireBytesLength <= 1232 &&
          twoStrikeSim?.simulationPassed === true &&
          twoStrikeSim.pmAmmSuccessCount === 2 &&
          twoStrikeSim.postStateDiff?.usdcDeltaUi === -4 &&
          twoStrikeSim.postStateDiff?.legs?.length === 2 &&
          twoStrikeSim.postStateDiff.legs.every((l) => l.sharesDeltaUi > 0),
      );
  record(
    "V2 Module B/C: Atomic 2-Strike PREDICT Bundle (1 TX) + Live Mainnet pm-AMM Accrue Probe",
    twoStrikeOk && accrueOk,
    !canRunTwoStrike
      ? `2strike=continuity_1pool(honest unavailable), accrue=(pool=${accrueMktKey}, mode=${accrueProbeRes.json?.slotObservationMode}, slots=${accrueProbeRes.json?.beforeSlot}->${accrueProbeRes.json?.simSlot}, CU=${accrueProbeRes.json?.unitsConsumed}, yesDelta=+${accrueDeltaYes}, noDelta=+${accrueDeltaNo})`
      : `2strike=(pools=${twoStrikePools.map((p) => p.key).join("+")}, ${twoStrikePrep.json?.wireBytesLength}B, CU=${twoStrikeSim?.unitsConsumed}, pmSucc=${twoStrikeSim?.pmAmmSuccessCount}, usdc=${twoStrikeSim?.postStateDiff?.usdcDeltaUi}, legs=${JSON.stringify(twoStrikeSim?.postStateDiff?.legs?.map((l) => l.sharesDeltaUi))}), accrue=(pool=${accrueMktKey}, mode=${accrueProbeRes.json?.slotObservationMode}, slots=${accrueProbeRes.json?.beforeSlot}->${accrueProbeRes.json?.simSlot}, CU=${accrueProbeRes.json?.unitsConsumed}, yesDelta=+${accrueDeltaYes})`,
  );

  // V2 Relay & Simulation Tamper Matrix: test real Ed25519-signed out-of-bounds ticks, non-ReduceOnly, partial-fill IOC, malformed accrue JSON & strict schema rejections!
  const tamperKp = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const tamperPub = new PublicKey(new Uint8Array(await crypto.subtle.exportKey("raw", tamperKp.publicKey))).toBase58();
  const [tamperPassPrep, tamperOobPrep, badAccrueRes, boolAmtRes, nullClusterRes, objStrRes, hugeSubRes] = await Promise.all([
    fetch(`${targetUrl}/api/atomic-blend/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signer: tamperPub, subaccountIndex: 0, marketKey: atomicMktKey, direction: "usdcToNo", amountInUsdc: atomicSpendUsdc, slippageBps: 200, trimBaseLots: 10, phoenixSide: 1, simulationFault: "none" }),
    }).then((r) => r.json()),
    fetch(`${targetUrl}/api/atomic-blend/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signer: tamperPub, subaccountIndex: 0, marketKey: atomicMktKey, direction: "usdcToNo", amountInUsdc: atomicSpendUsdc, slippageBps: 200, trimBaseLots: 10, phoenixSide: 1, simulationFault: "phoenix_ioc_abort_24578" }),
    }).then((r) => r.json()),
    fetch(`${targetUrl}/api/pm-amm/accrue-probe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{",
    }),
    fetch(`${targetUrl}/api/swap/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cluster: "devnet", signer: tamperPub, marketKey: "practice", direction: "usdcToYes", amountInUsdc: true, slippageBps: 100 }),
    }),
    fetch(`${targetUrl}/api/swap/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cluster: null, signer: tamperPub, marketKey: "practice", direction: "usdcToYes", amountInUsdc: 2, slippageBps: 100 }),
    }),
    fetch(`${targetUrl}/api/faucet`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wallet: { toString: null } }),
    }),
    fetch(`${targetUrl}/api/decision?asset=SOL&sub=999999999999999999999999`),
  ]);

  const signMsgToWireB64 = async (msgBytes) => {
    const sig = new Uint8Array(await crypto.subtle.sign("Ed25519", tamperKp.privateKey, msgBytes));
    const wire = new Uint8Array(1 + 64 + msgBytes.length);
    wire[0] = 1;
    wire.set(sig, 1);
    wire.set(msgBytes, 65);
    return Buffer.from(wire).toString("base64");
  };

  let oobRelayStatus = 0, oobRelayMsg = "";
  let nonReduceRelayStatus = 0, nonReduceSimStatus = 0;
  let partialFillRelayStatus = 0, partialFillSimStatus = 0;

  if (tamperOobPrep?.messageBase64) {
    const oobWire = await signMsgToWireB64(Buffer.from(tamperOobPrep.messageBase64, "base64"));
    const r = await fetch(`${targetUrl}/api/rpc/mainnet`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: [oobWire, { encoding: "base64" }] }),
    });
    oobRelayStatus = r.status;
    oobRelayMsg = (await r.json()).error?.message || "";
  }
  if (tamperPassPrep?.messageBase64) {
    const baseMsg = new Uint8Array(Buffer.from(tamperPassPrep.messageBase64, "base64"));
    let phxOff = -1;
    for (let i = 0; i <= baseMsg.length - 65; i++) {
      if (baseMsg[i] === 90 && baseMsg[i + 1] === 118 && baseMsg[i + 2] === 192 && baseMsg[i + 3] === 252) {
        phxOff = i;
        break;
      }
    }
    if (phxOff > 0) {
      // Variant 1: strip ReduceOnly (128 -> 0)
      const msgNoReduce = new Uint8Array(baseMsg);
      msgNoReduce[phxOff + 63] = 0;
      const wireNoReduce = await signMsgToWireB64(msgNoReduce);
      const [rRelay1, rSim1] = await Promise.all([
        fetch(`${targetUrl}/api/rpc/mainnet`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: [wireNoReduce, { encoding: "base64" }] }) }),
        fetch(`${targetUrl}/api/swap/simulate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cluster: "mainnet-beta", messageBase64: Buffer.from(msgNoReduce).toString("base64") }) }),
      ]);
      nonReduceRelayStatus = rRelay1.status;
      nonReduceSimStatus = rSim1.status;

      // Variant 2: weaken minBaseLotsToFill (10 -> 1)
      const msgPartial = new Uint8Array(baseMsg);
      msgPartial[phxOff + 28] = 1;
      const wirePartial = await signMsgToWireB64(msgPartial);
      const [rRelay2, rSim2] = await Promise.all([
        fetch(`${targetUrl}/api/rpc/mainnet`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: [wirePartial, { encoding: "base64" }] }) }),
        fetch(`${targetUrl}/api/swap/simulate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cluster: "mainnet-beta", messageBase64: Buffer.from(msgPartial).toString("base64") }) }),
      ]);
      partialFillRelayStatus = rRelay2.status;
      partialFillSimStatus = rSim2.status;
    }
  }
  const oobReasonOk = /above allowed ceiling|below allowed floor/i.test(oobRelayMsg);
  const sub99999HasQuant = Array.isArray(decSolMissingSub?.decision?.pmAmmQuantEdge?.poolComparisons) && decSolMissingSub.decision.pmAmmQuantEdge.poolComparisons.length === expectedStrikeCount;
  const strictSchemaOk = boolAmtRes.status === 400 && nullClusterRes.status === 400 && objStrRes.status === 400 && hugeSubRes.status === 400;
  record(
    "V2 Security: Full Relay + Simulate Tamper Matrix & Strict Schema Guards",
    oobRelayStatus === 403 && oobReasonOk && nonReduceRelayStatus === 403 && nonReduceSimStatus === 400 && partialFillRelayStatus === 403 && partialFillSimStatus === 400 && badAccrueRes.status === 400 && sub99999HasQuant && strictSchemaOk,
    `oobSignedRelay=${oobRelayStatus}(priceGuard=${oobReasonOk}), nonReduce=(relay:${nonReduceRelayStatus},sim:${nonReduceSimStatus}), partialFill=(relay:${partialFillRelayStatus},sim:${partialFillSimStatus}), badAccrue=${badAccrueRes.status}, strict400=[bool:${boolAmtRes.status},nullCl:${nullClusterRes.status},obj:${objStrRes.status},sub:${hugeSubRes.status}], sub99999Quant=${sub99999HasQuant}`,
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

  const txSwap = await rpcGetTx(lc.receipts.allowedSwap.signature);
  const tx6007 = await rpcGetTx(lc.receipts.rejected6007Swap.signature);
  const txResolve = await rpcGetTx(lc.receipts.resolveMarket.signature);
  const txClaim = await rpcGetTx(lc.receipts.claimWinnings.signature);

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

  // 4b. Mandatory clean-browser E2E Practice Market live swap, 6007, & fresh 0-SOL burner receipts
  if (!manifest.browserE2e?.receipts) {
    record("RPC Proof: Browser Burner Live Practice Swap & UI 6007", false, "browserE2e receipts missing from submission manifest");
    record("RPC Proof: Fresh 0-SOL Browser Burner 0.007 SOL Top-Up + Swap", false, "browserE2e receipts missing from submission manifest");
  } else {
    const b = manifest.browserE2e;
    const txBSwap = await rpcGetTx(b.receipts.livePracticeSwap.signature);
    const txB6007 = await rpcGetTx(b.receipts.liveBrowser6007.signature);
    const bDeltas = txTokenDeltasForOwner(txBSwap, b.burnerPubkey);
    const bNoDelta = bDeltas[manifest.markets.avgoPractice.noMint] ?? 0n;
    const b6007Deltas = txTokenDeltasForOwner(txB6007, b.burnerPubkey);
    const b6007Zero = Object.values(b6007Deltas).every((v) => v === 0n);
    record(
      "RPC Proof: Browser Burner Live Practice Swap & UI 6007",
      txBSwap?.meta?.err === null &&
        txTouchesAccounts(txBSwap, [PM_AMM_PROGRAM_ID, b.practiceMarketPda]) &&
        txSigners(txBSwap).includes(b.burnerPubkey) &&
        bNoDelta >= BigInt(b.receipts.livePracticeSwap.minOutputRaw) &&
        JSON.stringify(txB6007?.meta?.err || "").includes("6007") &&
        txSigners(txB6007).includes(b.burnerPubkey) &&
        b6007Zero,
      `swap=${b.receipts.livePracticeSwap.signature.slice(0, 10)}… (NO=+${bNoDelta}), 6007=${b.receipts.liveBrowser6007.signature.slice(0, 10)}… (zeroDelta=${b6007Zero})`,
    );

    const fresh = b.receipts.freshZeroSolBurnerSwap;
    if (!fresh?.signature || !fresh?.fundingSignature) {
      record("RPC Proof: Fresh 0-SOL Browser Burner 0.007 SOL Top-Up + Swap", false, "freshZeroSolBurnerSwap missing from browserE2e manifest");
    } else {
      const txFund = await rpcGetTx(fresh.fundingSignature);
      const txFreshSwap = await rpcGetTx(fresh.signature);
      const fundKeys = (txFund?.transaction?.message?.accountKeys || []).map((k) => (typeof k === "string" ? k : k.pubkey));
      const recipIdx = fundKeys.indexOf(fresh.signer);
      const preLam = recipIdx >= 0 ? txFund?.meta?.preBalances?.[recipIdx] : -1;
      const postLam = recipIdx >= 0 ? txFund?.meta?.postBalances?.[recipIdx] : -1;
      const fDeltas = txTokenDeltasForOwner(txFreshSwap, fresh.signer);
      const fMusdc = fDeltas[MUSDC_MINT] ?? 0n;
      const outMint = fresh.direction === "usdcToYes" ? manifest.markets.avgoPractice.yesMint : manifest.markets.avgoPractice.noMint;
      const outSide = fresh.direction === "usdcToYes" ? "YES" : "NO";
      const fOut = fDeltas[outMint] ?? 0n;
      record(
        "RPC Proof: Fresh 0-SOL Browser Burner 0.007 SOL Top-Up + Swap",
        txFund?.meta?.err === null &&
          preLam === 0 &&
          postLam === 7_000_000 &&
          txFreshSwap?.meta?.err === null &&
          txFreshSwap?.slot === fresh.slot &&
          txTouchesAccounts(txFreshSwap, [PM_AMM_PROGRAM_ID, b.practiceMarketPda]) &&
          txSigners(txFreshSwap).includes(fresh.signer) &&
          fMusdc === -BigInt(fresh.amountInRaw) &&
          fOut === BigInt(fresh.actualOutRaw ?? fresh.actualNoOutRaw),
        `fund=${fresh.fundingSignature.slice(0, 10)}… (${preLam}->${postLam} lamports), swap=${fresh.signature.slice(0, 10)}… (slot=${txFreshSwap?.slot}, mUSDC=${fMusdc}, ${outSide}=+${fOut})`,
      );
    }
  }

  // 5. Required Gate 2 Timelock Controller verification (strict exact codes, create tx, window timing, inner CPI, claim ix)
  const ctrl = manifest.timelockController;
  if (!ctrl?.programId) {
    record("RPC Proof (Gate 2): Timelock Controller Present", false, "timelockController missing from submission manifest");
  } else {
    const lm = ctrl.lockedMarket;
    const byLabel = Object.fromEntries((ctrl.receipts || []).map((r) => [r.label, r]));
    const ctrlAcct = await rpc("getAccountInfo", [lm.marketPda, { encoding: "base64", commitment: "confirmed" }]);
    const txCreate2 = await rpcGetTx(byLabel.controller_create_locked_market.signature);
    const tx6102 = await rpcGetTx(byLabel.controller_6102_resolution_too_early.signature);
    const tx6008 = await rpcGetTx(byLabel.controller_6008_direct_eoa_unauthorized.signature);
    const tx6103 = await rpcGetTx(byLabel.controller_6103_wrong_candle_window.signature);
    const txValid = await rpcGetTx(byLabel.controller_valid_cpi_resolve.signature);
    const txClaim2 = await rpcGetTx(byLabel.controller_internal_qa_positive_claim.signature);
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
