/**
 * ClearLine Cloudflare Worker Backend
 * Routes:
 *   GET  /                 - AVGO Catalyst Decision & Execution Desk UI
 *   GET  /proof            - Live RPC-checked Proof & Verification Page
 *   GET  /health           - Service & config healthcheck
 *   GET  /api/markets      - Live Devnet RPC decode of Earnings, Practice, and Short Lifecycle markets
 *   GET  /api/decision     - Live Phoenix Mainnet + Devnet pm-AMM decision JSON (same schema as UI + download)
 *   GET  /api/proof.json   - Canonical machine-readable submission manifest
 *   POST /api/faucet       - PREDICT Devnet mUSDC faucet + strictly capped micro-SOL gas drip when sol=0
 *   POST /api/swap/prepare - Fresh live-quoted unsigned GV1FMGHR::swap transaction + pre-sign card
 *   POST /api/rpc/devnet   - Strictly allowlisted Devnet JSON-RPC proxy (never leaks RPC keys)
 */

import { fetchAvgoCandles, fetchAvgoConfig, fetchAvgoOrderbook, fetchPhoenixTrader } from "./phoenix.mjs";
import {
  MUSDC_MINT,
  PM_AMM_PROGRAM_ID,
  buildPmAmmSizeCurve,
  decodeMarketAccount,
  marketState,
  quoteSwap,
} from "./pm-amm-core.mjs";
import { evaluateDecision, parsePhoenixAvgoTrader } from "./decision-engine.mjs";
import { buildSignedPracticeFaucetTx, buildUnsignedSwapTx } from "./solana-tx.mjs";
import { PROOF_MANIFEST } from "./proof-data.mjs";
import { renderDeskPage, renderProofPage } from "./ui.mjs";

const ALLOWED_DEVNET_RPC_METHODS = new Set([
  "getBalance",
  "getTokenAccountsByOwner",
  "getSignatureStatuses",
  "getTransaction",
  "sendTransaction",
  "getLatestBlockhash",
  "getSlot",
  "getBlockTime",
  "getAccountInfo",
]);

const GAS_DRIP_LAMPORTS = 4_000_000; // 0.004 SOL (ATA rent + several swaps)
const MIN_SOL_SKIP_DRIP = 3_000_000; // skip SOL top-up if wallet already >= 0.003 SOL
const RESERVE_MUSDC_DRIP_RAW = 15_000_000n; // 15 Devnet test mUSDC when PREDICT faucet hits 24h cap
const MIN_MUSDC_SKIP_DRIP = 10_000_000n; // skip mUSDC top-up if wallet already >= 10 mUSDC
const DRIP_WALLET_COOLDOWN_MS = 60 * 60 * 1000;
const DRIP_IP_COOLDOWN_MS = 10 * 60 * 1000;
const dripWalletHistory = new Map();
const dripIpHistory = new Map();

function sanitizeError(err) {
  return String(err?.message || err || "Unknown error")
    .replace(/api-key=[^&\s"']+/gi, "api-key=[REDACTED]")
    .replace(/https?:\/\/[^\s"']*helius[^\s"']*/gi, "[RPC_REDACTED]");
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
      ...extraHeaders,
    },
  });
}

function htmlResponse(html, status = 200) {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function getDevnetRpcCandidates(env) {
  const urls = [];
  if (env?.HELIUS_DEVNET_RPC) urls.push(env.HELIUS_DEVNET_RPC);
  urls.push(env?.SOLANA_DEVNET_FALLBACK_RPC || "https://api.devnet.solana.com");
  return [...new Set(urls)];
}

async function devnetRpcRaw(env, method, params) {
  const candidates = getDevnetRpcCandidates(env);
  let lastErr = null;
  for (const url of candidates) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(12_000),
      });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`Devnet RPC HTTP ${res.status}`);
        continue;
      }
      const body = await res.json();
      return body;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("All Devnet RPC endpoints unavailable");
}

async function devnetRpc(env, method, params) {
  const body = await devnetRpcRaw(env, method, params);
  if (body.error) {
    throw new Error(`Devnet RPC error ${body.error.code ?? ""}: ${body.error.message ?? JSON.stringify(body.error)}`);
  }
  return body.result;
}

async function fetchLiveChainClock(env) {
  const slot = await devnetRpc(env, "getSlot", [{ commitment: "confirmed" }]);
  let blockTime = null;
  try {
    blockTime = await devnetRpc(env, "getBlockTime", [slot]);
  } catch {
    blockTime = null;
  }
  return {
    slot,
    nowTs: typeof blockTime === "number" && blockTime > 0 ? blockTime : Math.floor(Date.now() / 1000),
    timeSource: typeof blockTime === "number" && blockTime > 0 ? "devnet_block_time" : "edge_clock_fallback",
  };
}

async function loadLiveMarkets(env) {
  const mkts = PROOF_MANIFEST.markets || {};
  const lc = PROOF_MANIFEST.shortLifecycle || null;
  const ctrl = PROOF_MANIFEST.timelockController || null;

  const entries = [];
  if (mkts.avgoEarnings?.marketPda) {
    entries.push({ key: "earnings", meta: mkts.avgoEarnings });
  }
  if (mkts.avgoPractice?.marketPda) {
    entries.push({ key: "practice", meta: mkts.avgoPractice });
  }
  if (lc?.market?.marketPda) {
    entries.push({ key: "shortLifecycle", meta: { ...lc.market, role: "short_lifecycle_proof", resolutionContract: lc.resolutionRule } });
  }
  if (ctrl?.lockedMarket?.marketPda) {
    entries.push({ key: "controllerLocked", meta: ctrl.lockedMarket });
  }

  const [clock, accountsRes] = await Promise.all([
    fetchLiveChainClock(env),
    entries.length
      ? devnetRpc(env, "getMultipleAccounts", [entries.map((e) => e.meta.marketPda), { encoding: "base64", commitment: "confirmed" }])
      : Promise.resolve({ context: { slot: 0 }, value: [] }),
  ]);

  const result = {};
  for (let i = 0; i < entries.length; i++) {
    const { key, meta } = entries[i];
    const acct = accountsRes?.value?.[i];
    if (!acct?.data?.[0]) {
      result[key] = { ...meta, liveStatus: "NOT_FOUND_ON_RPC", decoded: null, state: null };
      continue;
    }
    const decoded = decodeMarketAccount(acct.data[0]);
    const st = marketState(decoded, clock.nowTs);
    const tradable = !st.resolved && !st.expired && st.lEff > 0;
    const curveYes = buildPmAmmSizeCurve(st, "usdcToYes", [1, 10, 50], clock.nowTs, 100);
    const curveNo = buildPmAmmSizeCurve(st, "usdcToNo", [1, 10, 50], clock.nowTs, 100);
    result[key] = {
      key,
      role: meta.role,
      name: decoded.name || meta.name,
      marketPda: meta.marketPda,
      authority: decoded.authority,
      collateralMint: decoded.collateralMint,
      yesMint: decoded.yesMint,
      noMint: decoded.noMint,
      vault: decoded.vault,
      startTs: decoded.startTs,
      endTs: decoded.endTs,
      endIso: new Date(decoded.endTs * 1000).toISOString(),
      initialPriceBps: decoded.initialPriceBps,
      resolved: st.resolved,
      expired: st.expired,
      winner: st.winner,
      tradable,
      secondsLeft: st.secondsLeft,
      spotPriceYes: Math.round(st.priceYes * 1e6) / 1e6,
      spotPriceNo: Math.round(st.priceNo * 1e6) / 1e6,
      lEffUi: Math.round((st.lEff / 1e6) * 100) / 100,
      liveStatus: st.resolved ? `RESOLVED_${(st.winner || "").toUpperCase()}` : st.expired ? "PENDING_RESOLUTION_TRADING_CLOSED" : "OPEN_TRADABLE",
      resolutionContract: meta.resolutionContract || null,
      createSignature: meta.createSignature || null,
      curveYes,
      curveNo,
      // Keep raw numeric state for engine consumption
      _state: st,
      _decoded: {
        authority: decoded.authority,
        collateralMint: decoded.collateralMint,
        yesMint: decoded.yesMint,
        noMint: decoded.noMint,
        vault: decoded.vault,
        name: decoded.name,
        endTs: decoded.endTs,
      },
    };
  }

  return {
    capturedAt: new Date().toISOString(),
    devnetSlot: accountsRes?.context?.slot ?? clock.slot,
    chainNowTs: clock.nowTs,
    timeSource: clock.timeSource,
    programId: PM_AMM_PROGRAM_ID,
    collateralMint: MUSDC_MINT,
    markets: result,
  };
}

function stripInternal(m) {
  if (!m) return null;
  const copy = { ...m };
  delete copy._state;
  delete copy._decoded;
  return copy;
}

async function handleApiDecision(url, env) {
  const sp = url.searchParams;
  const wallet = (sp.get("wallet") || "DuyJffWSmNtaauW2UDiULLUeT1J57UQWphUoZCwvvDdm").trim();
  const subParam = sp.get("sub");
  const marketKey = sp.get("market") === "practice" ? "practice" : "earnings";
  const slippageBps = Math.max(10, Math.min(2000, Number(sp.get("slippageBps") || 100) || 100));
  const minExp = Math.max(0, Math.min(1, Number(sp.get("minExp") ?? 0.6)));
  const funding = Number(sp.get("funding") || 0) || 0;
  const stressMode = sp.get("stressMode") === "1";
  const stressQty = stressMode ? Math.max(0.001, Math.min(500, Number(sp.get("stressQty") || 10) || 10)) : null;
  const stressSide = stressMode && (sp.get("stressSide") === "LONG" || sp.get("stressSide") === "SHORT") ? sp.get("stressSide") : null;

  const [cfgRes, obRes, traderRes, candlesRes, mktsRes] = await Promise.all([
    fetchAvgoConfig(60),
    fetchAvgoOrderbook(10),
    fetchPhoenixTrader(wallet, 5),
    fetchAvgoCandles({ timeframe: "1m", includePartial: false, ttlSec: 15 }).catch(() => null),
    loadLiveMarkets(env),
  ]);

  let trader = parsePhoenixAvgoTrader(traderRes.rawTrader, cfgRes.config, subParam);
  let positionMode = "LIVE_PHOENIX_WALLET";
  let positionModeLabel = "Live Phoenix Mainnet Wallet (side, qty, subaccount read live from /v1/trader/state)";

  if (stressMode && stressQty) {
    const baseLotsDiv = 10 ** (cfgRes.config.baseLotsDecimals ?? 3);
    const chosenSide = stressSide || (trader.side !== "FLAT" ? trader.side : "SHORT");
    const lots = Math.round(stressQty * baseLotsDiv) * (chosenSide === "SHORT" ? -1 : 1);
    positionMode = "HYPOTHETICAL_SIZE_STRESS_TEST";
    positionModeLabel = `Hypothetical Size Stress-Test (${chosenSide} ${stressQty} AVGO on LIVE Phoenix L2 + LIVE Devnet pm-AMM pool — NOT live wallet qty)`;
    trader = {
      ...trader,
      side: chosenSide,
      basePositionLots: lots,
      qtyAvgo: stressQty,
      activePosition: {
        ...(trader.activePosition || {}),
        subaccountIndex: trader.subaccountIndex ?? 0,
        basePositionLots: lots,
        qtyAvgo: stressQty,
        signedQtyAvgo: chosenSide === "SHORT" ? -stressQty : stressQty,
        side: chosenSide,
        entryPriceUsd: obRes.orderbook.mid,
        derivedMarkUsd: obRes.orderbook.mid,
        positionValueUsd: Math.round(stressQty * obRes.orderbook.mid * (chosenSide === "SHORT" ? -1 : 1) * 1e6) / 1e6,
        liquidationPriceUsd: null,
        liquidationStatus: "NOT_APPLICABLE_STRESS_TEST",
      },
    };
  }

  const selectedMkt = mktsRes.markets[marketKey] || mktsRes.markets.practice || mktsRes.markets.earnings;
  const practiceMkt = mktsRes.markets.practice || null;
  // Use selected market for decision; if selected market is closed/expired, also attach open practice market for live execution
  const decisionPmState = selectedMkt?._state || practiceMkt?._state || null;
  const strike = Number(sp.get("strike")) || selectedMkt?.resolutionContract?.strikeUsd || 325;

  // Smart default maxLoss if omitted: calibrated to ~52% of far-adverse Hold loss so decision tradeoffs are immediately visible
  const S0Est = trader?.activePosition?.derivedMarkUsd ?? obRes.orderbook.mid;
  const farMoveEst = trader.side === "SHORT" ? Math.max(S0Est * 1.15, strike * 1.08) - S0Est : S0Est - Math.min(S0Est * 0.85, strike * 0.92);
  const autoMaxLoss = trader.qtyAvgo > 0 ? Math.max(0.05, Math.round(trader.qtyAvgo * Math.max(farMoveEst, 20) * 0.52 * 10000) / 10000) : 1;
  const maxLossParam = sp.get("maxLoss");
  const maxAcceptableLossUsd = maxLossParam !== null && maxLossParam !== "" && Number.isFinite(Number(maxLossParam))
    ? Math.max(0.01, Number(maxLossParam))
    : autoMaxLoss;

  const latestFinalBar = (candlesRes?.candles?.bars || []).filter((b) => b.isFinal).slice(-1)[0] || null;
  const decision = evaluateDecision({
    trader,
    orderbook: obRes.orderbook,
    pmMarket: decisionPmState,
    nowTs: mktsRes.chainNowTs,
    strike,
    maxAcceptableLossUsd,
    minExposureRatio: minExp,
    slippageBps,
    fundingAssumptionUsd: funding,
    tickSizeUsd: cfgRes.config.tickSizeUsd,
  });

  // Compute recommended live execution target (fallback to Practice if Earnings is closed!)
  const executionMarket = selectedMkt?.tradable ? selectedMkt : (practiceMkt?.tradable ? practiceMkt : selectedMkt);
  const earningsClosedRedirect = Boolean(selectedMkt && !selectedMkt.tradable && practiceMkt?.tradable);

  return {
    schemaVersion: "clearline-decision-v1",
    capturedAt: new Date().toISOString(),
    commitSha: PROOF_MANIFEST.commitSha,
    positionMode,
    positionModeLabel,
    snapshots: {
      phoenixConfig: { fetchedAt: cfgRes.fetchedAt, ageSeconds: cfgRes.ageSeconds, cacheHit: cfgRes.cacheHit, earningsDatesV2: cfgRes.config.earningsDatesV2, takerFee: cfgRes.config.takerFee, baseLotsDecimals: cfgRes.config.baseLotsDecimals },
      phoenixOrderbook: { slot: obRes.orderbook.slot, fetchedAt: obRes.fetchedAt, ageSeconds: obRes.ageSeconds, cacheHit: obRes.cacheHit, topBid: obRes.orderbook.topBid, topAsk: obRes.orderbook.topAsk, mid: obRes.orderbook.mid, bidCount: obRes.orderbook.bidCount, askCount: obRes.orderbook.askCount },
      phoenixTrader: { wallet, slot: traderRes.rawTrader?.slot ?? null, fetchedAt: traderRes.fetchedAt, ageSeconds: traderRes.ageSeconds, cacheHit: traderRes.cacheHit },
      phoenixLatestFinal1mCandle: latestFinalBar,
      devnetPmAmm: { slot: mktsRes.devnetSlot, chainNowTs: mktsRes.chainNowTs, timeSource: mktsRes.timeSource },
    },
    selectedMarket: stripInternal(selectedMkt),
    executionMarket: stripInternal(executionMarket),
    earningsClosedRedirect,
    decision,
  };
}

async function handleApiFaucet(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }
  const wallet = String(body?.wallet || "").trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) {
    return jsonResponse({ ok: false, error: "Invalid Solana Devnet wallet address" }, 400);
  }

  // 1. Try PREDICT's official Devnet faucet first
  const faucetUrl = env?.PREDICT_FAUCET_URL || "https://pm-amm-devnet.vercel.app/api/faucet";
  let faucetStatus = 0;
  let faucetData = {};
  let predictOk = false;
  try {
    const fRes = await fetch(faucetUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wallet }),
      signal: AbortSignal.timeout(12_000),
    });
    faucetStatus = fRes.status;
    faucetData = await fRes.json().catch(() => ({}));
    predictOk = fRes.ok && Boolean(faucetData?.ok);
  } catch (err) {
    faucetStatus = 502;
    faucetData = { error: sanitizeError(err) };
  }

  // 2. Fail-closed Devnet balance check before deciding reserve top-up
  let balLamports = 0;
  let balMusdcRaw = 0n;
  try {
    const [balRes, tokRes] = await Promise.all([
      devnetRpc(env, "getBalance", [wallet, { commitment: "confirmed" }]),
      devnetRpc(env, "getTokenAccountsByOwner", [wallet, { mint: MUSDC_MINT }, { encoding: "jsonParsed", commitment: "confirmed" }]),
    ]);
    balLamports = Number(balRes?.value ?? -1);
    if (!Number.isFinite(balLamports) || balLamports < 0 || !Array.isArray(tokRes?.value)) {
      throw new Error("Incomplete balance or token account response");
    }
    for (const t of tokRes.value) {
      const amtStr = t?.account?.data?.parsed?.info?.tokenAmount?.amount;
      if (typeof amtStr !== "string" || !/^\d+$/.test(amtStr)) {
        throw new Error("Malformed token account balance");
      }
      balMusdcRaw += BigInt(amtStr);
    }
  } catch {
    return jsonResponse(
      {
        ok: false,
        error: "Unable to verify current Devnet wallet balances; failing closed before sending reserve funds.",
        retryAfterSeconds: 15,
        historicalReceiptsUrl: "/proof",
      },
      503,
    );
  }

  const needSol = balLamports < MIN_SOL_SKIP_DRIP ? GAS_DRIP_LAMPORTS : 0;
  const needMusdc = !predictOk && balMusdcRaw < MIN_MUSDC_SKIP_DRIP ? RESERVE_MUSDC_DRIP_RAW : 0n;

  let reserveDrip = { attempted: false, sent: false, reason: "already_sufficient_balance" };
  if ((needSol > 0 || needMusdc > 0n) && env?.DEVNET_GAS_FUNDER_SECRET) {
    const now = Date.now();
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const lastW = dripWalletHistory.get(wallet) || 0;
    const ipHits = (dripIpHistory.get(ip) || []).filter((t) => now - t < DRIP_IP_COOLDOWN_MS);
    if (now - lastW < DRIP_WALLET_COOLDOWN_MS) {
      reserveDrip = { attempted: true, sent: false, reason: "wallet_cooldown", retryAfterSeconds: Math.ceil((DRIP_WALLET_COOLDOWN_MS - (now - lastW)) / 1000) };
    } else if (ipHits.length >= 6) {
      reserveDrip = { attempted: true, sent: false, reason: "ip_rate_limited", retryAfterSeconds: Math.ceil((DRIP_IP_COOLDOWN_MS - (now - ipHits[0])) / 1000) };
    } else {
      // Reserve cooldown slot BEFORE broadcast to prevent concurrent double-drip races inside isolate
      dripWalletHistory.set(wallet, now);
      ipHits.push(now);
      dripIpHistory.set(ip, ipHits);
      try {
        const secretArr = JSON.parse(env.DEVNET_GAS_FUNDER_SECRET);
        const bh = await devnetRpc(env, "getLatestBlockhash", [{ commitment: "confirmed" }]);
        const signed = buildSignedPracticeFaucetTx({
          funderSecretArray: secretArr,
          recipientPubkeyStr: wallet,
          lamports: needSol,
          musdcRaw: needMusdc,
          recentBlockhash: bh.value.blockhash,
        });
        const sig = await devnetRpc(env, "sendTransaction", [signed.rawBase64, { encoding: "base64", preflightCommitment: "confirmed" }]);
        // Quick confirmation check (up to 4s) so response distinguishes confirmed vs broadcast_pending honestly
        let confirmed = false;
        for (let i = 0; i < 4; i++) {
          await new Promise((r) => setTimeout(r, 900));
          const st = await devnetRpc(env, "getSignatureStatuses", [[sig], { searchTransactionHistory: true }]).catch(() => null);
          const s0 = st?.value?.[0];
          if (s0 && !s0.err && (s0.confirmationStatus === "confirmed" || s0.confirmationStatus === "finalized")) {
            confirmed = true;
            break;
          }
        }
        reserveDrip = {
          attempted: true,
          sent: true,
          confirmed,
          status: confirmed ? "confirmed" : "broadcast_pending",
          lamports: needSol,
          sol: needSol / 1e9,
          musdcUi: Number(needMusdc) / 1e6,
          signature: sig,
          funder: signed.funderPubkey,
          note: predictOk
            ? "Devnet-only micro-SOL gas top-up (PREDICT faucet SOL reserve was 0)."
            : `Supplied from ClearLine Devnet Practice Reserve because upstream PREDICT faucet returned HTTP ${faucetStatus}.`,
        };
      } catch (err) {
        dripWalletHistory.delete(wallet);
        reserveDrip = { attempted: true, sent: false, reason: sanitizeError(err) };
      }
    }
  }

  // If neither PREDICT faucet nor ClearLine Practice Reserve supplied mUSDC (and wallet still lacks mUSDC), return honest 429/error
  if (!predictOk && !reserveDrip.sent && balMusdcRaw < MIN_MUSDC_SKIP_DRIP) {
    return jsonResponse(
      {
        ok: false,
        error: "Devnet faucet rate-limited or unavailable; wait and retry or inspect verified historical receipts on /proof.",
        upstreamStatus: faucetStatus,
        retryAfterSeconds: reserveDrip.retryAfterSeconds || Number(faucetData?.retryAfterSeconds || 60),
        historicalReceiptsUrl: "/proof",
      },
      faucetStatus === 429 ? 429 : 502,
    );
  }

  const fundingSource = predictOk
    ? "predict_faucet_plus_gas_drip"
    : reserveDrip.sent
      ? "clearline_devnet_practice_reserve"
      : "already_funded";

  const upstreamAmount = Number.isFinite(Number(faucetData?.amount)) ? Number(faucetData.amount) : null;
  return jsonResponse({
    ok: true,
    cluster: "devnet",
    wallet,
    source: fundingSource,
    musdc: {
      amount: predictOk ? upstreamAmount : (reserveDrip.sent ? reserveDrip.musdcUi : 0),
      existingBalanceUi: Number(balMusdcRaw) / 1e6,
      signature: predictOk ? (faucetData.signature ?? null) : (reserveDrip.signature ?? null),
      upstreamStatus: faucetStatus,
    },
    gasDrip: reserveDrip,
  });
}

async function handleApiSwapPrepare(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }
  const signer = String(body?.signer || "").trim();
  const marketKey = body?.marketKey === "earnings" ? "earnings" : "practice";
  const direction = body?.direction === "usdcToNo" ? "usdcToNo" : "usdcToYes";
  const amountInUsdc = Number(body?.amountInUsdc);
  const slippageBps = Math.max(10, Math.min(2000, Number(body?.slippageBps || 100)));
  const mode = body?.mode === "test_6007" ? "test_6007" : "normal";

  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(signer)) {
    return jsonResponse({ ok: false, error: "Invalid signer pubkey" }, 400);
  }
  if (!Number.isFinite(amountInUsdc) || amountInUsdc <= 0 || amountInUsdc > 200) {
    return jsonResponse({ ok: false, error: "amountInUsdc must be between 0.01 and 200 mUSDC" }, 400);
  }

  // Always read FRESH chain market state & blockhash right before signing
  const [mktsRes, bhRes] = await Promise.all([
    loadLiveMarkets(env),
    devnetRpc(env, "getLatestBlockhash", [{ commitment: "confirmed" }]),
  ]);

  const mkt = mktsRes.markets[marketKey];
  if (!mkt || !mkt._state) {
    return jsonResponse({ ok: false, error: `Market '${marketKey}' not found on Devnet` }, 404);
  }
  if (!mkt.tradable) {
    return jsonResponse(
      {
        ok: false,
        error: `Market '${mkt.name}' is not tradable (${mkt.liveStatus}). Switch to AVGO Practice Market to execute a live Devnet swap.`,
        practiceMarketPda: mktsRes.markets.practice?.marketPda || null,
      },
      409,
    );
  }

  const amountInRaw = Math.round(amountInUsdc * 1e6);
  const quote = quoteSwap(mkt._state, direction, amountInRaw, mktsRes.chainNowTs, slippageBps);
  const effectiveMinOutRaw = mode === "test_6007" ? quote.outRaw * 2 : quote.minOutputRaw;

  const built = buildUnsignedSwapTx({
    signerPubkeyStr: signer,
    marketPdaStr: mkt.marketPda,
    marketDecoded: mkt._decoded,
    direction,
    amountInRaw: quote.amountInRaw,
    minOutputRaw: effectiveMinOutRaw,
    recentBlockhash: bhRes.value.blockhash,
  });

  return jsonResponse({
    ok: true,
    mode,
    cluster: "devnet",
    programId: PM_AMM_PROGRAM_ID,
    messageBase64: built.messageBase64,
    accounts: built.accounts,
    blockhash: bhRes.value.blockhash,
    lastValidBlockHeight: bhRes.value.lastValidBlockHeight,
    quote: {
      ...quote,
      effectiveMinOutputRaw: effectiveMinOutRaw,
      effectiveMinOutputUi: effectiveMinOutRaw / 1e6,
    },
    preSignCard: {
      cluster: "Solana Devnet (Test Tokens — NOT Mainnet Cash)",
      programId: PM_AMM_PROGRAM_ID,
      marketPda: mkt.marketPda,
      marketName: mkt.name,
      marketRole: mkt.role,
      marketEndIso: mkt.endIso,
      collateralMint: mkt.collateralMint,
      direction,
      tokenSide: direction === "usdcToYes" ? "YES" : "NO",
      maxSpendMusdc: quote.amountInUi,
      expectedOutShares: quote.outUi,
      minOutputShares: effectiveMinOutRaw / 1e6,
      minOutputRaw: effectiveMinOutRaw,
      amountInRaw: quote.amountInRaw,
      pricePerShare: quote.pricePerShare,
      maxPricePerShare: effectiveMinOutRaw > 0 ? quote.amountInRaw / effectiveMinOutRaw : null,
      slippageBps: mode === "test_6007" ? "IMPOSSIBLE (200% — deliberate 6007 test)" : slippageBps,
      quotedAtChainTs: mktsRes.chainNowTs,
      quotedAtIso: new Date(mktsRes.chainNowTs * 1000).toISOString(),
      expiresInSeconds: 45,
    },
  });
}

async function handleApiRpcProxy(request, env) {
  let rawText;
  try {
    rawText = await request.text();
    if (rawText.length > 12_288) {
      return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "RPC payload exceeds 12KB limit" } }, 413);
    }
  } catch {
    return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Invalid request body" } }, 400);
  }
  let body;
  try {
    body = JSON.parse(rawText);
  } catch {
    return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  }
  const method = body?.method;
  if (typeof method !== "string" || !ALLOWED_DEVNET_RPC_METHODS.has(method)) {
    return jsonResponse(
      { jsonrpc: "2.0", id: body?.id ?? 1, error: { code: -32601, message: "RPC method is not allowlisted on ClearLine Devnet proxy." } },
      403,
    );
  }
  if (!Array.isArray(body?.params)) {
    return jsonResponse({ jsonrpc: "2.0", id: body?.id ?? 1, error: { code: -32602, message: "RPC params must be an array" } }, 400);
  }
  const params = body.params;
  const B58_PK = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  const B58_SIG = /^[1-9A-HJ-NP-Za-km-z]{64,96}$/;
  const VALID_COMMIT = new Set(["processed", "confirmed", "finalized"]);
  const pickCommit = (o) => (o && VALID_COMMIT.has(o.commitment) ? o.commitment : "confirmed");

  let sanitizedParams;
  if (method === "sendTransaction") {
    if (params.length < 1 || params.length > 2 || typeof params[0] !== "string" || params[0].length === 0 || params[0].length > 4096) {
      return jsonResponse({ jsonrpc: "2.0", id: body?.id ?? 1, error: { code: -32602, message: "Invalid serialized transaction parameter" } }, 400);
    }
    const opts = params[1] && typeof params[1] === "object" ? params[1] : {};
    sanitizedParams = [
      params[0],
      {
        encoding: "base64",
        skipPreflight: Boolean(opts.skipPreflight),
        preflightCommitment: VALID_COMMIT.has(opts.preflightCommitment) ? opts.preflightCommitment : "confirmed",
      },
    ];
  } else if (method === "getBalance") {
    if (params.length < 1 || params.length > 2 || typeof params[0] !== "string" || !B58_PK.test(params[0])) {
      return jsonResponse({ jsonrpc: "2.0", id: body?.id ?? 1, error: { code: -32602, message: "Invalid getBalance pubkey" } }, 400);
    }
    sanitizedParams = [params[0], { commitment: pickCommit(params[1]) }];
  } else if (method === "getAccountInfo") {
    if (params.length < 1 || params.length > 2 || typeof params[0] !== "string" || !B58_PK.test(params[0])) {
      return jsonResponse({ jsonrpc: "2.0", id: body?.id ?? 1, error: { code: -32602, message: "Invalid getAccountInfo pubkey" } }, 400);
    }
    const enc = params[1]?.encoding === "jsonParsed" ? "jsonParsed" : "base64";
    sanitizedParams = [params[0], { encoding: enc, commitment: pickCommit(params[1]) }];
  } else if (method === "getTokenAccountsByOwner") {
    if (params.length < 2 || params.length > 3 || typeof params[0] !== "string" || !B58_PK.test(params[0]) || typeof params[1]?.mint !== "string" || !B58_PK.test(params[1].mint)) {
      return jsonResponse({ jsonrpc: "2.0", id: body?.id ?? 1, error: { code: -32602, message: "Invalid getTokenAccountsByOwner params" } }, 400);
    }
    sanitizedParams = [params[0], { mint: params[1].mint }, { encoding: "jsonParsed", commitment: pickCommit(params[2]) }];
  } else if (method === "getSignatureStatuses") {
    if (params.length < 1 || params.length > 2 || !Array.isArray(params[0]) || params[0].length === 0 || params[0].length > 5 || !params[0].every((s) => typeof s === "string" && B58_SIG.test(s))) {
      return jsonResponse({ jsonrpc: "2.0", id: body?.id ?? 1, error: { code: -32602, message: "Invalid getSignatureStatuses signatures" } }, 400);
    }
    sanitizedParams = [params[0], { searchTransactionHistory: Boolean(params[1]?.searchTransactionHistory) }];
  } else if (method === "getTransaction") {
    if (params.length < 1 || params.length > 2 || typeof params[0] !== "string" || !B58_SIG.test(params[0])) {
      return jsonResponse({ jsonrpc: "2.0", id: body?.id ?? 1, error: { code: -32602, message: "Invalid getTransaction signature" } }, 400);
    }
    sanitizedParams = [params[0], { encoding: "jsonParsed", commitment: pickCommit(params[1]), maxSupportedTransactionVersion: 0 }];
  } else if (method === "getLatestBlockhash" || method === "getSlot") {
    if (params.length > 1) {
      return jsonResponse({ jsonrpc: "2.0", id: body?.id ?? 1, error: { code: -32602, message: "Invalid params length" } }, 400);
    }
    sanitizedParams = [{ commitment: pickCommit(params[0]) }];
  } else if (method === "getBlockTime") {
    if (params.length !== 1 || !Number.isInteger(params[0]) || params[0] < 0) {
      return jsonResponse({ jsonrpc: "2.0", id: body?.id ?? 1, error: { code: -32602, message: "Invalid slot for getBlockTime" } }, 400);
    }
    sanitizedParams = [params[0]];
  }
  try {
    const rpcBody = await devnetRpcRaw(env, method, sanitizedParams);
    if (rpcBody?.error) {
      return jsonResponse({ jsonrpc: "2.0", id: body?.id ?? 1, error: { code: Number(rpcBody.error.code) || -32000, message: sanitizeError(rpcBody.error.message || "RPC error") } }, 200);
    }
    return jsonResponse({ jsonrpc: "2.0", id: body?.id ?? 1, result: rpcBody?.result }, 200);
  } catch (err) {
    return jsonResponse(
      { jsonrpc: "2.0", id: body?.id ?? 1, error: { code: -32000, message: "Devnet RPC temporarily unavailable" } },
      502,
    );
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        },
      });
    }

    try {
      if (pathname === "/health") {
        return jsonResponse({
          ok: true,
          service: "clearline-solana",
          cluster: "devnet",
          phoenixCluster: "mainnet-beta (read-only)",
          programId: PM_AMM_PROGRAM_ID,
          collateralMint: MUSDC_MINT,
          commitSha: PROOF_MANIFEST.commitSha,
          markets: {
            avgoEarnings: PROOF_MANIFEST.markets?.avgoEarnings?.marketPda || null,
            avgoPractice: PROOF_MANIFEST.markets?.avgoPractice?.marketPda || null,
            shortLifecycle: PROOF_MANIFEST.shortLifecycle?.market?.marketPda || null,
            controllerLocked: PROOF_MANIFEST.timelockController?.lockedMarket?.marketPda || null,
          },
          timestamp: new Date().toISOString(),
        });
      }

      if (pathname === "/api/markets" && request.method === "GET") {
        const res = await loadLiveMarkets(env);
        const clean = {};
        for (const [k, v] of Object.entries(res.markets)) clean[k] = stripInternal(v);
        return jsonResponse({ ...res, markets: clean });
      }

      if (pathname === "/api/decision" && request.method === "GET") {
        const payload = await handleApiDecision(url, env);
        return jsonResponse(payload);
      }

      if (pathname === "/api/proof.json" && request.method === "GET") {
        const live = await loadLiveMarkets(env).catch((err) => ({ error: sanitizeError(err) }));
        const liveSummary = {};
        if (live.markets) {
          for (const [k, v] of Object.entries(live.markets)) liveSummary[k] = stripInternal(v);
        }
        return jsonResponse({
          ...PROOF_MANIFEST,
          liveRpcCheck: live.error ? { ok: false, error: live.error } : { ok: true, devnetSlot: live.devnetSlot, chainNowTs: live.chainNowTs, markets: liveSummary },
        });
      }

      if (pathname === "/api/faucet" && request.method === "POST") {
        return await handleApiFaucet(request, env);
      }

      if (pathname === "/api/swap/prepare" && request.method === "POST") {
        return await handleApiSwapPrepare(request, env);
      }

      if (pathname === "/api/rpc/devnet" && request.method === "POST") {
        return await handleApiRpcProxy(request, env);
      }

      if (pathname === "/proof" && request.method === "GET") {
        const live = await loadLiveMarkets(env).catch((err) => ({ error: sanitizeError(err), markets: {} }));
        const cleanMarkets = {};
        for (const [k, v] of Object.entries(live.markets || {})) cleanMarkets[k] = stripInternal(v);
        return htmlResponse(renderProofPage(PROOF_MANIFEST, { ...live, markets: cleanMarkets }));
      }

      if (pathname === "/" && request.method === "GET") {
        const initial = await handleApiDecision(url, env).catch((err) => ({ error: sanitizeError(err) }));
        const liveMkts = await loadLiveMarkets(env).catch(() => ({ markets: {} }));
        const cleanMarkets = {};
        for (const [k, v] of Object.entries(liveMkts.markets || {})) cleanMarkets[k] = stripInternal(v);
        return htmlResponse(renderDeskPage(PROOF_MANIFEST, initial, cleanMarkets));
      }

      return jsonResponse({ ok: false, error: "Not found" }, 404);
    } catch (err) {
      return jsonResponse({ ok: false, error: sanitizeError(err) }, 500);
    }
  },
};
