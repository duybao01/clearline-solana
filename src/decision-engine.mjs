/**
 * ClearLine Pre-Trade Catalyst Decision Engine (Phoenix AVGO Perps x PREDICT pm-AMM).
 *
 * Pure deterministic logic — zero network calls, zero mocks, zero silent fallbacks.
 * Every P&L is anchored on the SAME baseline mark `S0`, using real Phoenix L2 sweeps
 * (LONG sells bids, SHORT buys asks), real `takerFee` on filled notional,
 * accrual-aware `quoteSwap` with conservative `min_output` shares, and discrete
 * real-lot Trim + Cover Blend search.
 */

import { buildPmAmmSizeCurve, marketState, quoteSwap } from "./pm-amm-core.mjs";

const round6 = (n) => Math.round(n * 1e6) / 1e6;
const roundTick = (p, tickUsd = 0.01) => Math.round(p / tickUsd) * tickUsd;

/**
 * Parse live Phoenix `/v1/trader/state/{wallet}` payload for AVGO.
 * Never guesses liquidation price if missing or <= 0.
 */
export function parsePhoenixAvgoTrader(rawTrader, avgoConfig, preferredSubaccount = null) {
  const baseLotsDecimals = avgoConfig?.baseLotsDecimals ?? 3;
  const baseLotsDiv = 10 ** baseLotsDecimals;
  const baseTakerFee = Number(avgoConfig?.takerFee ?? 0.00035);
  const snap = rawTrader?.snapshot || {};
  const subs = Array.isArray(snap.subaccounts) ? snap.subaccounts : [];

  const avgoSubs = [];
  for (const sub of subs) {
    const positions = Array.isArray(sub.positions) ? sub.positions : [];
    const pos = positions.find((p) => p.symbol === "AVGO") || null;
    const mPos = sub.margin?.positions?.AVGO || null;
    if (pos || mPos) {
      const lots = Number(pos?.basePositionLots ?? 0);
      const liqVal = mPos?.liquidationPrice?.value;
      const liqUsd = liqVal != null && Number(liqVal) > 0 ? Number(mPos.liquidationPrice.ui) : null;
      const qty = Math.abs(lots) / baseLotsDiv;
      const posValUsd = mPos?.positionValue?.ui != null ? Number(mPos.positionValue.ui) : null;
      const derivedMark = qty > 0 && posValUsd != null ? Math.abs(posValUsd) / qty : null;
      avgoSubs.push({
        subaccountIndex: sub.subaccountIndex,
        basePositionLots: lots,
        qtyAvgo: Number(qty.toFixed(baseLotsDecimals)),
        signedQtyAvgo: Number((lots / baseLotsDiv).toFixed(baseLotsDecimals)),
        side: lots > 0 ? "LONG" : lots < 0 ? "SHORT" : "FLAT",
        entryPriceUsd: pos?.entryPriceUsd != null ? Number(pos.entryPriceUsd) : null,
        positionValueUsd: posValUsd,
        derivedMarkUsd: derivedMark != null ? round6(derivedMark) : null,
        initialMarginUsd: mPos?.initialMargin?.ui != null ? Number(mPos.initialMargin.ui) : null,
        maintenanceMarginUsd: mPos?.maintenanceMargin?.ui != null ? Number(mPos.maintenanceMargin.ui) : null,
        liquidationPriceUsd: liqUsd,
        liquidationStatus: liqUsd != null ? "REPORTED_BY_PHOENIX" : "UNKNOWN_CROSS_MARGIN",
        effectiveCollateralUsd: sub.margin?.effectiveCollateral?.ui != null ? Number(sub.margin.effectiveCollateral.ui) : null,
        riskState: sub.margin?.riskState ?? null,
      });
    }
  }

  let selected = null;
  const explicitSub = preferredSubaccount !== null && preferredSubaccount !== undefined && preferredSubaccount !== "";
  if (explicitSub) {
    selected = avgoSubs.find((s) => s.subaccountIndex === Number(preferredSubaccount)) || null;
  } else {
    selected = avgoSubs.find((s) => s.basePositionLots !== 0) || avgoSubs[0] || null;
  }

  const walletTakerMult = snap.takerFeeOverrideMultiplier ?? 1;
  return {
    authority: rawTrader?.authority ?? null,
    slot: rawTrader?.slot ?? null,
    accountState: snap.capabilities?.state ?? "unknown",
    baseLotsDecimals,
    baseTakerFee,
    walletTakerFeeOverrideMultiplier: walletTakerMult,
    effectiveWalletTakerFee: round6(baseTakerFee * walletTakerMult),
    feeDisclosure:
      walletTakerMult !== 1
        ? `Base Phoenix taker fee ${(baseTakerFee * 10_000).toFixed(2)} bps applied conservatively (wallet snapshot has takerFeeOverrideMultiplier=${walletTakerMult}).`
        : `Phoenix base taker fee ${(baseTakerFee * 10_000).toFixed(2)} bps applied on filled notional (referral/builder fee may vary).`,
    subaccountCount: subs.length,
    avgoSubaccounts: avgoSubs,
    activePosition: selected && selected.basePositionLots !== 0 ? selected : null,
    side: selected && selected.basePositionLots !== 0 ? selected.side : "FLAT",
    basePositionLots: selected ? selected.basePositionLots : 0,
    qtyAvgo: selected ? selected.qtyAvgo : 0,
    subaccountIndex: explicitSub ? Number(preferredSubaccount) : (selected ? selected.subaccountIndex : null),
  };
}

/**
 * Walk real Phoenix L2 book in exact trade direction:
 * - LONG trims by selling into `bids` (descending price).
 * - SHORT trims by buying into `asks` (ascending price).
 * Computes VWAP, taker fee strictly on filled notional, and keeps any unfilled remainder open.
 */
export function walkOrderbookTrim({ side, trimQty, bids = [], asks = [], takerFeeRate = 0.00035, S0 = null }) {
  if (side !== "LONG" && side !== "SHORT") {
    throw new Error(`walkOrderbookTrim requires LONG or SHORT, got ${side}`);
  }
  const reqQty = Math.max(0, Number(trimQty) || 0);
  if (reqQty === 0) {
    return {
      side,
      bookSide: side === "LONG" ? "bids" : "asks",
      requestedQty: 0,
      filledQty: 0,
      unfilledQty: 0,
      fillRatio: 1,
      exhaustedBook: false,
      vwap: S0,
      topOfBookPrice: side === "LONG" ? (bids[0]?.[0] ?? null) : (asks[0]?.[0] ?? null),
      notionalUsd: 0,
      feeUsd: 0,
      slippageVsS0Usd: 0,
      levelsConsumed: 0,
    };
  }

  const rawLevels = side === "LONG" ? bids : asks;
  const sorted = [...rawLevels]
    .map(([p, q]) => [Number(p), Number(q)])
    .filter(([p, q]) => Number.isFinite(p) && Number.isFinite(q) && p > 0 && q > 0)
    .sort((a, b) => (side === "LONG" ? b[0] - a[0] : a[0] - b[0]));

  let rem = reqQty;
  let filled = 0;
  let notional = 0;
  let levelsConsumed = 0;

  for (const [price, size] of sorted) {
    if (rem <= 1e-12) break;
    const take = Math.min(rem, size);
    filled += take;
    notional += take * price;
    rem -= take;
    levelsConsumed++;
  }

  const unfilled = Math.max(0, reqQty - filled);
  const vwap = filled > 0 ? notional / filled : null;
  const feeUsd = notional * takerFeeRate;
  const sign = side === "LONG" ? 1 : -1;
  // Realized P&L vs S0 on trimmed portion: negative when crossing spread/slippage against S0
  const realizedVsS0 = filled > 0 && S0 != null ? sign * filled * (vwap - S0) : 0;

  return {
    side,
    bookSide: side === "LONG" ? "bids" : "asks",
    requestedQty: round6(reqQty),
    filledQty: round6(filled),
    unfilledQty: round6(unfilled),
    fillRatio: reqQty > 0 ? round6(filled / reqQty) : 1,
    exhaustedBook: unfilled > 1e-9,
    vwap: vwap != null ? round6(vwap) : null,
    topOfBookPrice: sorted[0]?.[0] ?? null,
    notionalUsd: round6(notional),
    feeUsd: round6(feeUsd),
    realizedPnlVsS0Usd: round6(realizedVsS0),
    slippageVsS0Usd: round6(Math.max(0, -realizedVsS0)),
    levelsConsumed,
  };
}

/**
 * Determine which binary token protects a perp side on a market resolving
 * `YES iff markClose >= strike`, `NO iff markClose < strike`.
 */
export function protectiveCoverSide(perpSide) {
  return perpSide === "SHORT" ? "YES" : "NO";
}

export function coverSwapDirection(coverSide) {
  return coverSide === "YES" ? "usdcToYes" : "usdcToNo";
}

/**
 * Build mandatory 6-scenario grid anchored to exact S0 and exact strike K, including
 * Pin-Risk (exact 1-tick cliff where binary Cover pays $0) and Touch-and-Revert.
 */
export function buildScenarioGrid({ S0, strike, side, tickSizeUsd = 0.01, moveFarPct = 0.15, moveFavPct = 0.10 }) {
  const coverSide = protectiveCoverSide(side);
  const exactStrike = round6(strike);
  const exactBelowStrike = round6(exactStrike - tickSizeUsd);
  // YES pays iff ST >= strike -> Pin Risk is strictly < strike (strike - tick); Boundary is exact strike.
  // NO pays iff ST < strike  -> Pin Risk is exact strike (YES wins by >=); Boundary is strictly < strike (strike - tick).
  const pinPrice = coverSide === "YES" ? exactBelowStrike : exactStrike;
  const boundaryPayPrice = coverSide === "YES" ? exactStrike : exactBelowStrike;

  const favPrice =
    side === "SHORT"
      ? round6(roundTick(Math.min(S0 * (1 - moveFavPct), exactStrike - tickSizeUsd * 10), tickSizeUsd))
      : round6(roundTick(Math.max(S0 * (1 + moveFavPct), exactStrike + tickSizeUsd * 10), tickSizeUsd));

  const farAdversePrice =
    side === "SHORT"
      ? round6(roundTick(Math.max(S0 * (1 + moveFarPct), exactStrike * 1.08), tickSizeUsd))
      : round6(roundTick(Math.min(S0 * (1 - moveFarPct), exactStrike * 0.92), tickSizeUsd));

  const fmtPct = (p) => {
    const pct = ((p / S0) - 1) * 100;
    return `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`;
  };

  return [
    {
      id: "favorable",
      label: side === "SHORT" ? `Favorable Miss (${fmtPct(favPrice)})` : `Favorable Beat (${fmtPct(favPrice)})`,
      price: favPrice,
      kind: "favorable",
      note: "Position moves in trader's favor; Trim sacrifices upside, Cover premium expires as cost.",
    },
    {
      id: "flat",
      label: "Flat at Snapshot Mark (S0)",
      price: S0,
      kind: "flat",
      note: "Settlement closes unchanged at exact baseline mark S0 (0 perp P&L for Hold).",
    },
    {
      id: "pin_risk",
      label: coverSide === "YES" ? "Pin Risk (K - 1 tick)" : "Pin Risk (Exact Strike K)",
      price: pinPrice,
      kind: "pin_risk",
      note:
        coverSide === "YES"
          ? `Adverse move stops 1 tick ($${tickSizeUsd.toFixed(2)}) below strike $${exactStrike.toFixed(2)}: YES pays $0 while perp loses.`
          : `Settles at exact strike $${exactStrike.toFixed(2)} (YES wins by >= rule): NO pays $0.`,
    },
    {
      id: "payout_boundary",
      label: coverSide === "YES" ? "At Strike (K, YES Pays)" : "Below Strike (K - 1 tick, NO Pays)",
      price: boundaryPayPrice,
      kind: "boundary",
      note: `First tick where ${coverSide} binary payout triggers ($1 mUSDC/share at settlement).`,
    },
    {
      id: "touch_and_revert",
      label: "Touch & Revert (Intraday Spike → Pin)",
      price: pinPrice,
      intradayTouchPrice: farAdversePrice,
      kind: "touch_revert",
      note: `Spikes to $${farAdversePrice.toFixed(2)} intraday (margin/liquidation stress), then reverts to $${pinPrice.toFixed(2)} before settlement candle: binary Cover pays $0.`,
    },
    {
      id: "far_adverse",
      label: side === "SHORT" ? `Far Adverse Breakout (${fmtPct(farAdversePrice)})` : `Far Adverse Drop (${fmtPct(farAdversePrice)})`,
      price: farAdversePrice,
      kind: "far_adverse",
      note: "Tested scenario tail bound; perp loss remains unbounded beyond this price unless fully trimmed.",
    },
  ];
}

/**
 * Unified S0 P&L evaluator for any (trimResult, coverQuote) combination.
 * Keeps Perp USD P&L and Devnet mUSDC practice Cover P&L cleanly separated AND combined
 * under explicitly labeled 1:1 practice numeraire for comparative decision modeling.
 */
export function evaluateStrategy({
  name,
  kind,
  side,
  qtyAvgo,
  S0,
  strike,
  trimResult,
  coverQuote = null,
  coverSide,
  scenarios,
  fundingAssumptionUsd = 0,
  useConservativeMinOutput = true,
}) {
  const sign = side === "LONG" ? 1 : -1;
  const filledTrim = trimResult ? trimResult.filledQty : 0;
  const remainingQty = Math.max(0, round6(qtyAvgo - filledTrim));
  const remainingExposureRatio = qtyAvgo > 0 ? round6(remainingQty / qtyAvgo) : 0;
  const trimRealizedPnlUsd = trimResult ? trimResult.realizedPnlVsS0Usd ?? 0 : 0;
  const trimFeeUsd = trimResult ? trimResult.feeUsd ?? 0 : 0;

  const premiumMusdc = coverQuote ? coverQuote.amountInUi : 0;
  const conservativeShares = coverQuote ? (useConservativeMinOutput ? coverQuote.minOutputUi : coverQuote.outUi) : 0;
  const expectedShares = coverQuote ? coverQuote.outUi : 0;

  const rows = scenarios.map((sc) => {
    const ST = sc.price;
    const perpOpenPnlUsd = sign * remainingQty * (ST - S0);
    const perpNetUsd = trimRealizedPnlUsd + perpOpenPnlUsd - trimFeeUsd - fundingAssumptionUsd;
    const coverTriggers = coverSide === "YES" ? ST >= strike : ST < strike;
    const coverPayoutMusdc = coverTriggers ? conservativeShares : 0;
    const coverNetMusdc = coverPayoutMusdc - premiumMusdc;
    const combinedPnl = perpNetUsd + coverNetMusdc;
    return {
      id: sc.id,
      label: sc.label,
      kind: sc.kind,
      price: ST,
      intradayTouchPrice: sc.intradayTouchPrice ?? null,
      coverTriggers,
      perpNetUsd: round6(perpNetUsd),
      coverPayoutMusdc: round6(coverPayoutMusdc),
      coverNetMusdc: round6(coverNetMusdc),
      combinedPnl: round6(combinedPnl),
    };
  });

  let worstRow = rows[0];
  for (const r of rows) {
    if (r.combinedPnl < worstRow.combinedPnl) worstRow = r;
  }
  const favRow = rows.find((r) => r.id === "favorable") || rows[0];
  const pinRow = rows.find((r) => r.id === "pin_risk") || rows[0];
  const farRow = rows.find((r) => r.id === "far_adverse") || rows[rows.length - 1];
  const touchRow = rows.find((r) => r.id === "touch_and_revert") || pinRow;

  const worstCaseLossUsd = round6(Math.max(0, -worstRow.combinedPnl));
  const immediateCostUsd = round6(trimFeeUsd + (trimResult?.slippageVsS0Usd ?? 0) + premiumMusdc);

  return {
    name,
    kind,
    trimQty: filledTrim,
    trimRequestedQty: trimResult?.requestedQty ?? 0,
    trimUnfilledQty: trimResult?.unfilledQty ?? 0,
    trimVwap: trimResult?.vwap ?? null,
    trimFeeUsd: round6(trimFeeUsd),
    trimExhaustedBook: Boolean(trimResult?.exhaustedBook),
    remainingQty,
    remainingExposureRatio,
    coverSide: coverQuote ? coverSide : null,
    coverSpendMusdc: round6(premiumMusdc),
    coverAmountInRaw: coverQuote?.amountInRaw ?? 0,
    coverOutShares: round6(expectedShares),
    coverMinOutputShares: round6(conservativeShares),
    coverMinOutputRaw: coverQuote?.minOutputRaw ?? 0,
    coverPricePerShare: coverQuote?.pricePerShare != null ? round6(coverQuote.pricePerShare) : null,
    coverMaxPricePerShare: coverQuote?.maxPricePerShare != null ? round6(coverQuote.maxPricePerShare) : null,
    coverFeeMusdc: coverQuote?.feeUi != null ? round6(coverQuote.feeUi) : 0,
    immediateCostUsd,
    worstCaseLossUsd,
    worstScenarioId: worstRow.id,
    worstScenarioPrice: worstRow.price,
    pinRiskPnl: pinRow.combinedPnl,
    farAdversePnl: farRow.combinedPnl,
    favorablePnl: favRow.combinedPnl,
    touchRevertPnl: touchRow.combinedPnl,
    payoutTiming: coverQuote ? "At settlement after committed Phoenix markClose candle" : "Immediate on L2 fill (Trim) / Continuous mark (Hold)",
    scenarios: rows,
  };
}

/**
 * Generate discrete valid integer lot trim grid (always respecting Phoenix baseLotsDecimals
 * and including exact cumulative L2 depth levels).
 */
function buildDiscreteTrimLots(totalLots, baseLotsDiv, bookLevels) {
  const set = new Set();
  if (totalLots <= 0) return [];
  if (totalLots <= 120) {
    for (let l = 1; l <= totalLots; l++) set.add(l);
  } else {
    for (let i = 1; i <= 40; i++) {
      const l = Math.max(1, Math.min(totalLots, Math.round((totalLots * i) / 40)));
      set.add(l);
    }
    let cumQty = 0;
    for (const [, sz] of bookLevels.slice(0, 15)) {
      cumQty += Number(sz);
      const l = Math.round(cumQty * baseLotsDiv);
      if (l > 0 && l <= totalLots) set.add(l);
    }
    set.add(totalLots);
  }
  return [...set].sort((a, b) => a - b);
}

/**
 * Generate discrete real cover budgets (in raw 6-dp mUSDC) scaled to the position's
 * adverse exposure and capped safely inside the live pool's liquidity.
 */
function buildDiscreteCoverBudgetsRaw(maxTailLossUsd, pmState) {
  const maxPoolBudgetUsdc = Math.max(0.05, Math.min((pmState.lEff / 1e6) * 0.45, 500));
  const targetTop = Math.min(maxPoolBudgetUsdc, Math.max(maxTailLossUsd * 1.6, 0.25));
  const minRaw = 10_000; // 0.01 mUSDC
  const topRaw = Math.max(minRaw, Math.floor(targetTop * 1e6));
  const set = new Set();
  const steps = 28;
  for (let i = 1; i <= steps; i++) {
    const frac = i / steps;
    const raw = Math.max(minRaw, Math.round((topRaw * frac) / 1000) * 1000);
    if (raw <= topRaw) set.add(raw);
  }
  // Also include logarithmic smaller budgets for micro-positions
  for (const mult of [0.05, 0.1, 0.15, 0.2, 0.25, 0.35, 0.5, 0.75, 1.0]) {
    const raw = Math.max(minRaw, Math.round((maxTailLossUsd * mult * 1e6) / 1000) * 1000);
    if (raw <= topRaw) set.add(raw);
  }
  return [...set].sort((a, b) => a - b);
}

/**
 * Full ClearLine AVGO Catalyst Decision Engine.
 */
export function evaluateDecision({
  trader,
  orderbook,
  pmMarket,
  nowTs = Math.floor(Date.now() / 1000),
  strike,
  maxAcceptableLossUsd,
  minExposureRatio = 0.5,
  slippageBps = 100,
  fundingAssumptionUsd = 0,
  tickSizeUsd = 0.01,
  markPriceOverride = null,
  markSourceOverride = null,
}) {
  const bids = orderbook?.bids || [];
  const asks = orderbook?.asks || [];
  const topBid = bids[0]?.[0] ?? null;
  const topAsk = asks[0]?.[0] ?? null;
  const midPrice = topBid != null && topAsk != null ? round6((topBid + topAsk) / 2) : null;

  const S0 =
    markPriceOverride ??
    trader?.activePosition?.derivedMarkUsd ??
    midPrice;
  const S0Source =
    markSourceOverride ??
    (trader?.activePosition?.derivedMarkUsd != null
      ? "phoenix_trader_position_mark"
      : "phoenix_l2_mid");

  if (S0 == null || !Number.isFinite(S0) || S0 <= 0) {
    return {
      status: "MISSING_MARKET_DATA",
      verdict: "NO_RECOMMENDATION",
      reason: "Unable to determine valid baseline mark S0 from Phoenix snapshot.",
    };
  }

  if (!trader || trader.side === "FLAT" || !trader.qtyAvgo || trader.qtyAvgo <= 0) {
    return {
      status: "NO_ACTIVE_POSITION",
      verdict: "NO_RECOMMENDATION",
      reason: "Wallet has 0 open AVGO position on Phoenix at this snapshot. Recommendations stopped.",
      S0,
      S0Source,
      strike,
      orderbookSlot: orderbook?.slot ?? null,
      traderSlot: trader?.slot ?? null,
      trader,
    };
  }

  const side = trader.side;
  const qtyAvgo = trader.qtyAvgo;
  const baseLotsDecimals = trader.baseLotsDecimals ?? 3;
  const baseLotsDiv = 10 ** baseLotsDecimals;
  const totalLots = Math.abs(trader.basePositionLots);
  const takerFeeRate = trader.baseTakerFee ?? 0.00035;
  const coverSide = protectiveCoverSide(side);
  const direction = coverSwapDirection(coverSide);

  const scenarios = buildScenarioGrid({ S0, strike, side, tickSizeUsd });
  const pmState = pmMarket ? marketState(pmMarket, nowTs) : null;
  const pmTradable = Boolean(pmState && !pmState.resolved && !pmState.expired && pmState.lEff > 0);

  // 1. HOLD
  const holdEval = evaluateStrategy({
    name: "Hold",
    kind: "HOLD",
    side,
    qtyAvgo,
    S0,
    strike,
    trimResult: walkOrderbookTrim({ side, trimQty: 0, bids, asks, takerFeeRate, S0 }),
    coverQuote: null,
    coverSide,
    scenarios,
    fundingAssumptionUsd,
  });
  holdEval.passesMaxLoss = holdEval.worstCaseLossUsd <= maxAcceptableLossUsd + 1e-9;
  holdEval.passesMinExposure = holdEval.remainingExposureRatio >= minExposureRatio - 1e-9;
  holdEval.eligible = holdEval.passesMaxLoss && holdEval.passesMinExposure;
  holdEval.blockingReason = holdEval.eligible
    ? null
    : `Worst-case loss $${holdEval.worstCaseLossUsd.toFixed(4)} at ${holdEval.worstScenarioId} ($${holdEval.worstScenarioPrice.toFixed(2)}) exceeds max loss $${maxAcceptableLossUsd.toFixed(4)}.`;

  // 2. BEST PURE TRIM (discrete real lots)
  const bookSideLevels = side === "LONG" ? bids : asks;
  const trimLotsGrid = buildDiscreteTrimLots(totalLots, baseLotsDiv, bookSideLevels);
  const trimEvals = trimLotsGrid.map((lots) => {
    const trimQty = lots / baseLotsDiv;
    const tr = walkOrderbookTrim({ side, trimQty, bids, asks, takerFeeRate, S0 });
    const ev = evaluateStrategy({
      name: `Trim ${lots} lots (${(tr.filledQty / qtyAvgo * 100).toFixed(0)}%)`,
      kind: "TRIM",
      side,
      qtyAvgo,
      S0,
      strike,
      trimResult: tr,
      coverQuote: null,
      coverSide,
      scenarios,
      fundingAssumptionUsd,
    });
    ev.trimLots = lots;
    ev.passesMaxLoss = ev.worstCaseLossUsd <= maxAcceptableLossUsd + 1e-9;
    ev.passesMinExposure = ev.remainingExposureRatio >= minExposureRatio - 1e-9;
    ev.eligible = ev.passesMaxLoss && ev.passesMinExposure;
    return ev;
  });

  const eligibleTrims = trimEvals.filter((e) => e.eligible);
  let bestTrim;
  if (eligibleTrims.length > 0) {
    // Minimum Trim needed (keeps maximum exposure / favorable upside)
    eligibleTrims.sort((a, b) => b.remainingExposureRatio - a.remainingExposureRatio || a.immediateCostUsd - b.immediateCostUsd);
    bestTrim = { ...eligibleTrims[0], blockingReason: null };
  } else {
    // Find minimum Trim that hits maxLoss (even if it violates minExposure) to explain why Trim fails
    const hitsMaxLoss = trimEvals.filter((e) => e.passesMaxLoss).sort((a, b) => b.remainingExposureRatio - a.remainingExposureRatio);
    const rep = hitsMaxLoss[0] || trimEvals[trimEvals.length - 1] || holdEval;
    const reason = hitsMaxLoss[0]
      ? `Hitting max loss $${maxAcceptableLossUsd.toFixed(4)} requires trimming to ${(rep.remainingExposureRatio * 100).toFixed(1)}% exposure, below your ${(minExposureRatio * 100).toFixed(0)}% minimum exposure floor.`
      : rep.trimExhaustedBook
        ? `Phoenix L2 book lacks depth to fill full trim (${rep.trimQty} filled, ${rep.trimUnfilledQty} left open); residual exposure exceeds max loss.`
        : `Even trimming 100% does not meet max loss $${maxAcceptableLossUsd.toFixed(4)} after L2 spread + fee ($${rep.worstCaseLossUsd.toFixed(4)}).`;
    bestTrim = { ...rep, eligible: false, blockingReason: reason };
  }

  // 3. BEST PURE COVER (keeps 100% exposure, discrete real Devnet pm-AMM quotes)
  const coverQuotesCache = [];
  const coverQuoteErrors = [];
  let bestCover;
  if (!pmTradable) {
    bestCover = {
      ...holdEval,
      name: "Cover (Unavailable)",
      kind: "COVER",
      eligible: false,
      passesMaxLoss: false,
      passesMinExposure: holdEval.passesMinExposure,
      blockingReason: !pmState
        ? "No PREDICT pm-AMM market snapshot provided."
        : pmState.resolved
          ? "PREDICT market already resolved; trading closed."
          : pmState.expired
            ? "PREDICT market past end_ts trading cutoff; switch to open Practice Market for live swap."
            : "PREDICT market has zero effective liquidity.",
    };
  } else {
    const budgetsRaw = buildDiscreteCoverBudgetsRaw(holdEval.worstCaseLossUsd, pmState);
    const coverEvals = [];
    for (const rawIn of budgetsRaw) {
      try {
        const q = quoteSwap(pmState, direction, rawIn, nowTs, slippageBps);
        if (q.minOutputRaw <= 0) {
          coverQuoteErrors.push({ amountInRaw: rawIn, error: "minOutputRaw <= 0" });
          continue;
        }
        coverQuotesCache.push(q);
        const ev = evaluateStrategy({
          name: `Cover ${q.amountInUi.toFixed(4)} mUSDC (${coverSide})`,
          kind: "COVER",
          side,
          qtyAvgo,
          S0,
          strike,
          trimResult: walkOrderbookTrim({ side, trimQty: 0, bids, asks, takerFeeRate, S0 }),
          coverQuote: q,
          coverSide,
          scenarios,
          fundingAssumptionUsd,
        });
        ev.passesMaxLoss = ev.worstCaseLossUsd <= maxAcceptableLossUsd + 1e-9;
        ev.passesMinExposure = ev.remainingExposureRatio >= minExposureRatio - 1e-9;
        ev.eligible = ev.passesMaxLoss && ev.passesMinExposure;
        coverEvals.push(ev);
      } catch (err) {
        coverQuoteErrors.push({ amountInRaw: rawIn, error: String(err.message || err) });
      }
    }

    const eligibleCovers = coverEvals.filter((e) => e.eligible);
    if (eligibleCovers.length > 0) {
      // Minimum premium Cover that passes both constraints
      eligibleCovers.sort((a, b) => a.coverSpendMusdc - b.coverSpendMusdc || a.worstCaseLossUsd - b.worstCaseLossUsd);
      bestCover = { ...eligibleCovers[0], blockingReason: null };
    } else {
      // Pick closest Cover (lowest worstCaseLoss) to show honest failure diagnosis
      coverEvals.sort((a, b) => a.worstCaseLossUsd - b.worstCaseLossUsd || a.coverSpendMusdc - b.coverSpendMusdc);
      const rep = coverEvals[0] || { ...holdEval, name: "Cover", kind: "COVER", eligible: false };
      const pinLossHold = Math.max(0, -holdEval.pinRiskPnl);
      let reason;
      if (pinLossHold >= maxAcceptableLossUsd - 1e-9) {
        reason = `Pin-Risk Cliff at $${scenarios.find((s) => s.id === "pin_risk").price.toFixed(2)}: unhedged perp loss ($${pinLossHold.toFixed(4)}) already exceeds max loss $${maxAcceptableLossUsd.toFixed(4)}, and ${coverSide} pays $0 at pin risk — so any positive Cover premium makes pin-risk loss worse ($${Math.max(0, -rep.pinRiskPnl).toFixed(4)}).`;
      } else if (rep.worstScenarioId === "pin_risk" || rep.worstScenarioId === "touch_and_revert") {
        reason = `Pin-Risk Cliff: buying enough ${coverSide} shares to cap far-tail loss pushes pin-risk loss (perp + premium, $0 payout) to $${Math.max(0, -rep.pinRiskPnl).toFixed(4)} > $${maxAcceptableLossUsd.toFixed(4)}.`;
      } else {
        reason = `Pool depth / price cap (${(rep.coverMaxPricePerShare ?? 0).toFixed(4)} mUSDC/share) cannot bring worst-case loss ($${rep.worstCaseLossUsd.toFixed(4)}) under $${maxAcceptableLossUsd.toFixed(4)}.`;
      }
      bestCover = { ...rep, eligible: false, blockingReason: reason };
    }
  }

  // 4. DISCRETE TRIM + COVER BLEND (tested over real lots x real Devnet pool quotes)
  let bestBlend = null;
  let blendTestedCount = 0;
  if (pmTradable && trimEvals.length > 0 && coverQuotesCache.length > 0) {
    // Subsample Trim steps that meet minExposureRatio (up to 20 discrete levels) x up to 16 Cover quotes
    const validTrimLots = trimLotsGrid.filter((lots) => (totalLots - lots) / totalLots >= minExposureRatio - 1e-9 && lots < totalLots);
    const stepT = Math.max(1, Math.floor(validTrimLots.length / 20));
    const sampledTrimLots = validTrimLots.filter((_, idx) => idx % stepT === 0 || idx === validTrimLots.length - 1);

    const stepC = Math.max(1, Math.floor(coverQuotesCache.length / 16));
    const sampledQuotes = coverQuotesCache.filter((_, idx) => idx % stepC === 0 || idx === coverQuotesCache.length - 1);

    const eligibleBlends = [];
    for (const lots of sampledTrimLots) {
      const tr = walkOrderbookTrim({ side, trimQty: lots / baseLotsDiv, bids, asks, takerFeeRate, S0 });
      for (const q of sampledQuotes) {
        blendTestedCount++;
        const ev = evaluateStrategy({
          name: `Blend: Trim ${lots} lots + Cover ${q.amountInUi.toFixed(4)} mUSDC`,
          kind: "BLEND",
          side,
          qtyAvgo,
          S0,
          strike,
          trimResult: tr,
          coverQuote: q,
          coverSide,
          scenarios,
          fundingAssumptionUsd,
        });
        ev.trimLots = lots;
        ev.passesMaxLoss = ev.worstCaseLossUsd <= maxAcceptableLossUsd + 1e-9;
        ev.passesMinExposure = ev.remainingExposureRatio >= minExposureRatio - 1e-9;
        ev.eligible = ev.passesMaxLoss && ev.passesMinExposure;
        if (ev.eligible) eligibleBlends.push(ev);
      }
    }

    if (eligibleBlends.length > 0) {
      // Rank feasible Blends: highest favorable upside (keeps most exposure net of cost), then lowest immediate cost
      eligibleBlends.sort(
        (a, b) =>
          b.favorablePnl - a.favorablePnl ||
          b.remainingExposureRatio - a.remainingExposureRatio ||
          a.immediateCostUsd - b.immediateCostUsd,
      );
      bestBlend = { ...eligibleBlends[0], blockingReason: null };
    }
  }

  // 5. FINAL VERDICT & STRICT ANTI-TOY BLEND GATING
  const eligiblePure = [holdEval, bestTrim, bestCover].filter((s) => s.eligible);
  eligiblePure.sort(
    (a, b) =>
      b.favorablePnl - a.favorablePnl ||
      b.remainingExposureRatio - a.remainingExposureRatio ||
      a.immediateCostUsd - b.immediateCostUsd,
  );
  const winningPure = eligiblePure[0] || null;

  let blendHasMeasurableAdvantage = false;
  let blendAdvantageReason = null;
  if (bestBlend && bestBlend.eligible) {
    if (!winningPure) {
      blendHasMeasurableAdvantage = true;
      const trimWhy = bestTrim.trimExhaustedBook
        ? "Pure Trim exhausted Phoenix L2 book depth"
        : bestTrim.blockingReason || "Pure Trim failed constraints";
      const coverWhy = bestCover.blockingReason || "Pure Cover failed constraints";
      blendAdvantageReason = `Only Trim + Cover Blend satisfies BOTH scenario-bounded max loss <= $${maxAcceptableLossUsd.toFixed(4)} and min exposure >= ${(minExposureRatio * 100).toFixed(0)}% (Trim: ${trimWhy}; Cover: ${coverWhy}).`;
    } else if (
      bestBlend.remainingExposureRatio > winningPure.remainingExposureRatio + 0.02 &&
      bestBlend.favorablePnl > winningPure.favorablePnl + 1e-6
    ) {
      blendHasMeasurableAdvantage = true;
      blendAdvantageReason = `Blend preserves ${(bestBlend.remainingExposureRatio * 100).toFixed(1)}% exposure vs ${(winningPure.remainingExposureRatio * 100).toFixed(1)}% for ${winningPure.kind} under the same $${maxAcceptableLossUsd.toFixed(4)} scenario-bounded max loss, improving favorable P&L by +$${(bestBlend.favorablePnl - winningPure.favorablePnl).toFixed(4)}.`;
    }
  }

  let verdict;
  let verdictSummary;
  let recommendedStrategy = null;

  if (blendHasMeasurableAdvantage) {
    verdict = "TRIM_AND_COVER_BLEND";
    recommendedStrategy = bestBlend;
    verdictSummary = blendAdvantageReason;
  } else if (winningPure) {
    verdict = winningPure.kind;
    recommendedStrategy = winningPure;
    verdictSummary = `${winningPure.name} passes both scenario-bounded max loss <= $${maxAcceptableLossUsd.toFixed(4)} (worst tested $${winningPure.worstCaseLossUsd.toFixed(4)}) and min exposure >= ${(minExposureRatio * 100).toFixed(0)}% (keeps ${(winningPure.remainingExposureRatio * 100).toFixed(1)}%).`;
  } else {
    verdict = "NO_ELIGIBLE_STRATEGY";
    verdictSummary = `No pure or blended strategy tested satisfies BOTH scenario-bounded max loss <= $${maxAcceptableLossUsd.toFixed(4)} and min exposure >= ${(minExposureRatio * 100).toFixed(0)}%. Relax max loss or lower min exposure floor.`;
  }

  // 3-size pm-AMM execution curve on the SAME live market snapshot
  const pmAmmCurve = pmMarket
    ? buildPmAmmSizeCurve(pmMarket, direction, [1, 10, 50], nowTs, slippageBps)
    : { tradable: false, reason: "No market snapshot", quotes: [] };

  // Also include scaled position-relevant quote sizes when position is micro
  const positionSizedCurve =
    pmTradable && bestCover?.coverAmountInRaw > 0
      ? buildPmAmmSizeCurve(
          pmMarket,
          direction,
          [
            Math.max(0.05, round6(bestCover.coverSpendMusdc * 0.5)),
            Math.max(0.1, round6(bestCover.coverSpendMusdc)),
            Math.max(0.25, round6(bestCover.coverSpendMusdc * 2)),
          ],
          nowTs,
          slippageBps,
        )
      : null;

  return {
    status: "OK",
    verdict,
    verdictSummary,
    blendHasMeasurableAdvantage,
    blendAdvantageReason,
    blendTestedCount,
    constraints: {
      maxAcceptableLossUsd: round6(maxAcceptableLossUsd),
      minExposureRatio: round6(minExposureRatio),
      slippageBps,
      fundingAssumptionUsd: round6(fundingAssumptionUsd),
      fundingNote:
        fundingAssumptionUsd === 0
          ? "Zero incremental funding assumed uniformly across Hold, Trim, Cover, and Blend."
          : `Uniform funding assumption $${fundingAssumptionUsd.toFixed(4)} applied across all strategies.`,
    },
    baseline: {
      S0: round6(S0),
      S0Source,
      strike: round6(strike),
      tickSizeUsd,
      coverSide,
      coverDirection: direction,
      orderbookSlot: orderbook?.slot ?? null,
      traderSlot: trader?.slot ?? null,
      pmNowTs: nowTs,
      pmSpotPriceYes: pmState?.priceYes != null ? round6(pmState.priceYes) : null,
      pmSpotPriceNo: pmState?.priceNo != null ? round6(pmState.priceNo) : null,
      pmSecondsLeft: pmState?.secondsLeft ?? null,
    },
    disclosures: {
      unitModel:
        "Perp P&L is in Mainnet Phoenix USD; Cover spend and payout are Solana Devnet mUSDC (practice numeraire 1:1 for decision modeling, NOT a live Mainnet cash hedge).",
      scenarioBoundNote:
        `Max-loss compliance is scenario-bounded across the tested price grid up to $${scenarios.find((s) => s.id === "far_adverse")?.price.toFixed(2)}. Perp loss beyond the far-adverse scenario remains unbounded unless 100% trimmed.`,
      liquidationNote:
        "Cover settles ONLY after the committed Phoenix markClose candle and can pay $0 if price spikes intraday and reverts before settlement. Cover does NOT prevent Phoenix liquidation.",
      feeNote: trader.feeDisclosure,
      blendNote:
        "Trim + Cover Blend is chosen over discrete tested Phoenix lots and Devnet pm-AMM quotes only (not a global continuous optimum).",
    },
    coverQuoteDiagnostics: {
      quotedCount: coverQuotesCache.length,
      discardedCount: coverQuoteErrors.length,
      sampleErrors: coverQuoteErrors.slice(0, 3),
    },
    trader,
    scenarios,
    strategies: {
      hold: holdEval,
      trim: bestTrim,
      cover: bestCover,
      blend: bestBlend,
    },
    recommendedStrategy,
    pmAmmCurve,
    positionSizedCurve,
  };
}
