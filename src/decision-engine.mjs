/**
 * ClearLine Pre-Trade Catalyst Decision Engine (Phoenix Mainnet Perps x PREDICT pm-AMM).
 *
 * Supports:
 * - Mode 1 (Mainnet Live): Phoenix Mainnet SOL Perp x PREDICT Mainnet 5-Strike SOL Dec 15 USDC Ladder
 *   (1:1 real Mainnet USD/USDC, automatic optimal strike selection + explicit rejection reasons for other strikes).
 * - Mode 2 (Devnet Catalyst Sandbox): Phoenix Mainnet AVGO Perp x PREDICT Devnet AVGO Earnings/Practice mUSDC Pools.
 *
 * Pure deterministic logic — zero network calls, zero mocks, zero silent fallbacks.
 */

import { buildPmAmmSizeCurve, capitalPhi, marketState, phi, quoteSwap } from "./pm-amm-core.mjs";

const round6 = (n) => Math.round(n * 1e6) / 1e6;
const roundTick = (p, tickUsd = 0.01) => Math.round(p / tickUsd) * tickUsd;

/**
 * Parse live Phoenix `/v1/trader/state/{wallet}` payload for any supported symbol (`AVGO`, `SOL`).
 * Never guesses liquidation price if missing or <= 0.
 * Strictly validates explicit `preferredSubaccount` as a non-negative integer.
 */
export function parsePhoenixTrader(rawTrader, marketConfig, preferredSubaccount = null, symbolOverride = null) {
  const symbol = String(symbolOverride || marketConfig?.symbol || "AVGO").toUpperCase();
  const baseLotsDecimals = marketConfig?.baseLotsDecimals ?? (symbol === "SOL" ? 2 : 3);
  const baseLotsDiv = 10 ** baseLotsDecimals;
  const baseTakerFee = Number(marketConfig?.takerFee ?? 0.00035);
  const snap = rawTrader?.snapshot || {};
  const subs = Array.isArray(snap.subaccounts) ? snap.subaccounts : [];

  const explicitSub = preferredSubaccount !== null && preferredSubaccount !== undefined && String(preferredSubaccount).trim() !== "";
  let parsedSubIdx = null;
  if (explicitSub) {
    const rawStr = String(preferredSubaccount).trim();
    if (!/^\d+$/.test(rawStr)) {
      throw new Error(`Invalid subaccount index: ${rawStr} (must be a non-negative integer)`);
    }
    parsedSubIdx = Number(rawStr);
  }

  const symbolSubs = [];
  for (const sub of subs) {
    const positions = Array.isArray(sub.positions) ? sub.positions : [];
    const pos = positions.find((p) => p.symbol === symbol) || null;
    const mPos = sub.margin?.positions?.[symbol] || null;
    if (pos || mPos) {
      const lots = Number(pos?.basePositionLots ?? 0);
      const liqVal = mPos?.liquidationPrice?.value;
      const liqUsd = liqVal != null && Number(liqVal) > 0 ? Number(mPos.liquidationPrice.ui) : null;
      const qty = Math.abs(lots) / baseLotsDiv;
      const posValUsd = mPos?.positionValue?.ui != null ? Number(mPos.positionValue.ui) : null;
      const derivedMark = qty > 0 && posValUsd != null ? Math.abs(posValUsd) / qty : null;
      symbolSubs.push({
        subaccountIndex: sub.subaccountIndex,
        symbol,
        basePositionLots: lots,
        qtyBase: Number(qty.toFixed(baseLotsDecimals)),
        qtyAvgo: Number(qty.toFixed(baseLotsDecimals)), // backward-compat field
        signedQtyBase: Number((lots / baseLotsDiv).toFixed(baseLotsDecimals)),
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
  let subaccountExists = subs.length > 0;
  if (explicitSub) {
    const rawSubExists = subs.some((s) => s.subaccountIndex === parsedSubIdx);
    subaccountExists = rawSubExists;
    selected = symbolSubs.find((s) => s.subaccountIndex === parsedSubIdx) || null;
  } else {
    selected = symbolSubs.find((s) => s.basePositionLots !== 0) || symbolSubs[0] || null;
  }

  const walletTakerMult = snap.takerFeeOverrideMultiplier ?? 1;
  const qtyBase = selected ? selected.qtyBase : 0;
  const positionState =
    explicitSub && !subaccountExists
      ? "SUBACCOUNT_NOT_FOUND"
      : selected && selected.basePositionLots !== 0
        ? "ACTIVE"
        : "FLAT";
  return {
    symbol,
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
    subaccountExists,
    positionState,
    symbolSubaccounts: symbolSubs,
    avgoSubaccounts: symbolSubs, // backward-compat alias
    activePosition: selected && selected.basePositionLots !== 0 ? selected : null,
    side: selected && selected.basePositionLots !== 0 ? selected.side : "FLAT",
    basePositionLots: selected ? selected.basePositionLots : 0,
    qtyBase,
    qtyAvgo: qtyBase, // backward-compat alias
    subaccountIndex: explicitSub ? parsedSubIdx : (selected ? selected.subaccountIndex : null),
  };
}

export function parsePhoenixAvgoTrader(rawTrader, avgoConfig, preferredSubaccount = null) {
  return parsePhoenixTrader(rawTrader, avgoConfig, preferredSubaccount, "AVGO");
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
      realizedPnlVsS0Usd: 0,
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
 * Determine which binary token protects a perp side on an upside binary market:
 * - `gte` (`YES iff ST >= K`, `NO iff ST < K`)
 * - `gt`  (`YES iff ST > K`,  `NO iff ST <= K`, e.g. "SOL above $K")
 */
export function protectiveCoverSide(perpSide) {
  return perpSide === "SHORT" ? "YES" : "NO";
}

export function coverSwapDirection(coverSide) {
  return coverSide === "YES" ? "usdcToYes" : "usdcToNo";
}

export function doesCoverTrigger({ ST, strike, coverSide, comparison = "gte", limitSide = 0 }) {
  const yesWins =
    comparison === "gt"
      ? ST > strike || (ST === strike && limitSide > 0)
      : ST > strike || (ST === strike && limitSide >= 0);
  return coverSide === "YES" ? yesWins : !yesWins;
}

/**
 * Compute shared ladder scenario bounds (`favPrice`, `farAdversePrice`, plus union of
 * all strike pin/boundary prices) so every strike in a multi-strike ladder is ranked
 * on the EXACT same underlying price grid and HOLD/TRIM are invariant across strikes.
 */
export function buildSharedLadderBounds({
  S0,
  strikes,
  side,
  tickSizeUsd = 0.01,
  moveFarPct = 0.15,
  moveFavPct = 0.10,
  comparison = "gt",
}) {
  const validStrikes = (strikes || []).map(Number).filter((k) => Number.isFinite(k) && k > 0);
  if (!validStrikes.length) throw new Error("buildSharedLadderBounds requires at least 1 positive strike");
  const minStrike = Math.min(...validStrikes);
  const maxStrike = Math.max(...validStrikes);
  const coverSide = protectiveCoverSide(side);

  const favPrice =
    side === "SHORT"
      ? round6(roundTick(Math.min(S0 * (1 - moveFavPct), minStrike - tickSizeUsd * 10), tickSizeUsd))
      : round6(roundTick(Math.max(S0 * (1 + moveFavPct), maxStrike + tickSizeUsd * 10), tickSizeUsd));

  const farAdversePrice =
    side === "SHORT"
      ? round6(roundTick(Math.max(S0 * (1 + moveFarPct), maxStrike * 1.08), tickSizeUsd))
      : round6(roundTick(Math.min(S0 * (1 - moveFarPct), minStrike * 0.92), tickSizeUsd));

  const boundarySet = new Set([round6(S0), favPrice, farAdversePrice]);
  const exactMap = new Map();
  const addExactPt = (price, limitSide = 0) => {
    const p = round6(price);
    exactMap.set(`${p}|${limitSide}`, { price: p, limitSide });
  };
  addExactPt(S0, 0);
  addExactPt(favPrice, 0);
  addExactPt(farAdversePrice, 0);
  for (const k of validStrikes) {
    const exactK = round6(k);
    if (comparison === "gt") {
      boundarySet.add(exactK);
      boundarySet.add(round6(exactK + tickSizeUsd));
      addExactPt(exactK, 0);
      addExactPt(exactK, 1); // Exact right-hand limit K+ (ST -> K+, strict > triggers YES / drops NO)
      addExactPt(exactK + tickSizeUsd, 0);
    } else {
      boundarySet.add(exactK);
      boundarySet.add(round6(exactK - tickSizeUsd));
      addExactPt(exactK, 0);
      addExactPt(exactK, -1); // Exact left-hand limit K- (ST -> K-, >= drops YES / triggers NO)
      addExactPt(exactK - tickSizeUsd, 0);
    }
  }

  return {
    S0: round6(S0),
    side,
    coverSide,
    minStrike: round6(minStrike),
    maxStrike: round6(maxStrike),
    favPrice,
    farAdversePrice,
    unionPrices: [...boundarySet].sort((a, b) => a - b),
    exactBoundaryPoints: [...exactMap.values()].sort((a, b) => a.price - b.price || a.limitSide - b.limitSide),
  };
}

/**
 * Build mandatory 6-scenario grid anchored to exact S0 and exact strike K, including
 * Pin-Risk (exact 1-tick cliff where binary Cover pays $0) and Touch-and-Revert.
 * Supports both `gte` (`>=`, e.g. AVGO) and `gt` (`>`, e.g. "SOL above $K").
 * Optional `favPriceOverride` and `farAdversePriceOverride` lock multi-strike ladders
 * onto one shared stress/favorable price grid.
 */
export function buildScenarioGrid({
  S0,
  strike,
  side,
  tickSizeUsd = 0.01,
  moveFarPct = 0.15,
  moveFavPct = 0.10,
  comparison = "gte",
  favPriceOverride = null,
  farAdversePriceOverride = null,
}) {
  const coverSide = protectiveCoverSide(side);
  const exactStrike = round6(strike);
  const exactBelowStrike = round6(exactStrike - tickSizeUsd);
  const exactAboveStrike = round6(exactStrike + tickSizeUsd);

  let pinPrice;
  let boundaryPayPrice;
  let pinLabel;
  let boundaryLabel;
  let pinNote;

  if (comparison === "gt") {
    // YES pays iff ST > K; NO pays iff ST <= K
    pinPrice = coverSide === "YES" ? exactStrike : exactAboveStrike;
    boundaryPayPrice = coverSide === "YES" ? exactAboveStrike : exactStrike;
    pinLabel = coverSide === "YES" ? "Pin Risk (Exact Strike K)" : "Pin Risk (K + 1 tick)";
    boundaryLabel = coverSide === "YES" ? "Above Strike (K + 1 tick, YES Pays)" : "At Strike (K, NO Pays)";
    pinNote =
      coverSide === "YES"
        ? `Settles at exact strike $${exactStrike.toFixed(2)} (strict > rule): YES pays $0.`
        : `Adverse move stops 1 tick ($${tickSizeUsd.toFixed(2)}) above strike $${exactStrike.toFixed(2)} (strict > rule): NO pays $0.`;
  } else {
    // YES pays iff ST >= K; NO pays iff ST < K
    pinPrice = coverSide === "YES" ? exactBelowStrike : exactStrike;
    boundaryPayPrice = coverSide === "YES" ? exactStrike : exactBelowStrike;
    pinLabel = coverSide === "YES" ? "Pin Risk (K - 1 tick)" : "Pin Risk (Exact Strike K)";
    boundaryLabel = coverSide === "YES" ? "At Strike (K, YES Pays)" : "Below Strike (K - 1 tick, NO Pays)";
    pinNote =
      coverSide === "YES"
        ? `Adverse move stops 1 tick ($${tickSizeUsd.toFixed(2)}) below strike $${exactStrike.toFixed(2)}: YES pays $0 while perp loses.`
        : `Settles at exact strike $${exactStrike.toFixed(2)} (YES wins by >= rule): NO pays $0.`;
  }

  const favPrice =
    favPriceOverride != null && Number.isFinite(favPriceOverride)
      ? round6(favPriceOverride)
      : side === "SHORT"
        ? round6(roundTick(Math.min(S0 * (1 - moveFavPct), exactStrike - tickSizeUsd * 10), tickSizeUsd))
        : round6(roundTick(Math.max(S0 * (1 + moveFavPct), exactStrike + tickSizeUsd * 10), tickSizeUsd));

  const farAdversePrice =
    farAdversePriceOverride != null && Number.isFinite(farAdversePriceOverride)
      ? round6(farAdversePriceOverride)
      : side === "SHORT"
        ? round6(roundTick(Math.max(S0 * (1 + moveFarPct), exactStrike * 1.08), tickSizeUsd))
        : round6(roundTick(Math.min(S0 * (1 - moveFarPct), exactStrike * 0.92), tickSizeUsd));

  const fmtPct = (p) => {
    const pct = ((p / S0) - 1) * 100;
    return `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`;
  };

  const intradayVerb = side === "SHORT" ? "Spikes" : "Drops";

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
      label: pinLabel,
      price: pinPrice,
      kind: "pin_risk",
      note: pinNote,
    },
    {
      id: "payout_boundary",
      label: boundaryLabel,
      price: boundaryPayPrice,
      kind: "boundary",
      note: `First tick where ${coverSide} binary payout triggers ($1/share at settlement).`,
    },
    {
      id: "touch_and_revert",
      label: side === "SHORT" ? "Touch & Revert (Intraday Spike → Pin)" : "Touch & Revert (Intraday Drop → Pin)",
      price: pinPrice,
      intradayTouchPrice: farAdversePrice,
      kind: "touch_revert",
      note: `${intradayVerb} to $${farAdversePrice.toFixed(2)} intraday (margin/liquidation stress), then reverts to $${pinPrice.toFixed(2)} before settlement: binary Cover pays $0.`,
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
  extraCheckPrices = null,
  comparison = "gte",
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

  const calcAtPrice = (ST, limitSide = 0) => {
    const perpOpenPnlUsd = sign * remainingQty * (ST - S0);
    const perpNetUsd = trimRealizedPnlUsd + perpOpenPnlUsd - trimFeeUsd - fundingAssumptionUsd;
    const coverTriggers = doesCoverTrigger({ ST, strike, coverSide, comparison, limitSide });
    const coverPayoutMusdc = coverTriggers ? conservativeShares : 0;
    const coverNetMusdc = coverPayoutMusdc - premiumMusdc;
    const combinedPnl = perpNetUsd + coverNetMusdc;
    return {
      coverTriggers,
      perpNetUsd: round6(perpNetUsd),
      coverPayoutMusdc: round6(coverPayoutMusdc),
      coverNetMusdc: round6(coverNetMusdc),
      combinedPnl: round6(combinedPnl),
    };
  };

  const rows = scenarios.map((sc) => {
    const ST = sc.price;
    const calc = calcAtPrice(ST, 0);
    return {
      id: sc.id,
      label: sc.label,
      kind: sc.kind,
      price: ST,
      intradayTouchPrice: sc.intradayTouchPrice ?? null,
      ...calc,
    };
  });

  let worstRow = rows[0];
  for (const r of rows) {
    if (r.combinedPnl < worstRow.combinedPnl) worstRow = r;
  }
  // Always evaluate exact mathematical one-sided limit at the option strike K (K+ for strict >, K- for >=)
  // so sub-cent settlement precision (e.g. $60.000001) can NEVER breach maxAcceptableLossUsd!
  const strikeLimitSide = comparison === "gt" ? 1 : -1;
  const exactStrikeLimit = calcAtPrice(round6(strike), strikeLimitSide);
  if (exactStrikeLimit.combinedPnl < worstRow.combinedPnl - 1e-9) {
    worstRow = {
      id: `pin_limit_${round6(strike).toFixed(2)}${strikeLimitSide > 0 ? "+" : "-"}`,
      price: round6(strike),
      limitSide: strikeLimitSide,
      combinedPnl: exactStrikeLimit.combinedPnl,
    };
  }
  if (Array.isArray(extraCheckPrices)) {
    for (const item of extraCheckPrices) {
      const p = typeof item === "object" && item !== null ? Number(item.price) : Number(item);
      const ls = typeof item === "object" && item !== null ? Number(item.limitSide || 0) : 0;
      if (!Number.isFinite(p)) continue;
      const calc = calcAtPrice(p, ls);
      if (calc.combinedPnl < worstRow.combinedPnl - 1e-9) {
        worstRow = {
          id: `ladder_grid_${p.toFixed(2)}${ls > 0 ? "+" : ls < 0 ? "-" : ""}`,
          price: p,
          limitSide: ls,
          combinedPnl: calc.combinedPnl,
        };
      }
    }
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
    coverPriceImpactBps: coverQuote?.priceImpactBps ?? null,
    coverFeeMusdc: coverQuote?.feeUi != null ? round6(coverQuote.feeUi) : 0,
    immediateCostUsd,
    worstCaseLossUsd,
    worstScenarioId: worstRow.id,
    worstScenarioPrice: worstRow.price,
    pinRiskPnl: pinRow.combinedPnl,
    farAdversePnl: farRow.combinedPnl,
    favorablePnl: favRow.combinedPnl,
    touchRevertPnl: touchRow.combinedPnl,
    payoutTiming: coverQuote ? "At settlement after market resolution" : "Immediate on L2 fill (Trim) / Continuous mark (Hold)",
    scenarios: rows,
  };
}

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

function buildDiscreteCoverBudgetsRaw(maxTailLossUsd, pmState) {
  const maxPoolBudgetUsdc = Math.max(0.05, Math.min((pmState.lEff / 1e6) * 0.45, 500));
  const targetTop = Math.min(maxPoolBudgetUsdc, Math.max(maxTailLossUsd * 1.6, 0.25));
  const minRaw = 10_000; // 0.01 USDC/mUSDC
  const topRaw = Math.max(minRaw, Math.floor(targetTop * 1e6));
  const set = new Set();
  const steps = 28;
  for (let i = 1; i <= steps; i++) {
    const frac = i / steps;
    const raw = Math.max(minRaw, Math.round((topRaw * frac) / 1000) * 1000);
    if (raw <= topRaw) set.add(raw);
  }
  for (const mult of [0.05, 0.1, 0.15, 0.2, 0.25, 0.35, 0.5, 0.75, 1.0]) {
    const raw = Math.max(minRaw, Math.round((maxTailLossUsd * mult * 1e6) / 1000) * 1000);
    if (raw <= topRaw) set.add(raw);
  }
  return [...set].sort((a, b) => a - b);
}

/**
 * Full ClearLine Pre-Trade Catalyst Decision Engine (single market).
 */
export function evaluateDecision({
  trader,
  orderbook,
  pmMarket,
  nowTs = Math.floor(Date.now() / 1000),
  strike,
  comparison = "gte",
  maxAcceptableLossUsd,
  minExposureRatio = 0.5,
  slippageBps = 100,
  fundingAssumptionUsd = 0,
  tickSizeUsd = 0.01,
  markPriceOverride = null,
  markSourceOverride = null,
  unitCluster = "devnet",
  curveSizesUsdc = null,
  settlementDisclosure = null,
  sharedBounds = null,
  precomputedTrimMap = null,
}) {
  if (!Number.isFinite(strike) || strike <= 0) {
    throw new Error(`Invalid strike: ${strike}`);
  }
  if (!Number.isFinite(maxAcceptableLossUsd) || maxAcceptableLossUsd <= 0) {
    throw new Error(`Invalid maxAcceptableLossUsd: ${maxAcceptableLossUsd}`);
  }
  if (!Number.isFinite(minExposureRatio) || minExposureRatio < 0 || minExposureRatio > 1) {
    throw new Error(`Invalid minExposureRatio: ${minExposureRatio}`);
  }
  if (!Number.isFinite(slippageBps) || slippageBps < 0 || slippageBps > 10_000) {
    throw new Error(`Invalid slippageBps: ${slippageBps}`);
  }
  if (!Number.isFinite(fundingAssumptionUsd)) {
    throw new Error(`Invalid fundingAssumptionUsd: ${fundingAssumptionUsd}`);
  }

  const symbol = String(trader?.symbol || orderbook?.symbol || "AVGO").toUpperCase();
  const coverUnit = unitCluster === "mainnet-beta" ? "USDC" : "mUSDC";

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
      reason: `Unable to determine valid baseline mark S0 from Phoenix ${symbol} snapshot.`,
    };
  }

  if (trader?.positionState === "SUBACCOUNT_NOT_FOUND") {
    return {
      status: "SUBACCOUNT_NOT_FOUND",
      verdict: "NO_RECOMMENDATION",
      reason: `Subaccount #${trader.subaccountIndex} does not exist on this Phoenix wallet snapshot. Recommendations stopped.`,
      symbol,
      S0,
      S0Source,
      strike,
      comparison,
      orderbookSlot: orderbook?.slot ?? null,
      traderSlot: trader?.slot ?? null,
      trader,
    };
  }

  const qtyBase = trader?.qtyBase ?? trader?.qtyAvgo ?? 0;
  if (!trader || trader.side === "FLAT" || !qtyBase || qtyBase <= 0) {
    return {
      status: "NO_ACTIVE_POSITION",
      verdict: "NO_RECOMMENDATION",
      reason: `Wallet has 0 open ${symbol} position on Phoenix at this snapshot. Recommendations stopped.`,
      symbol,
      S0,
      S0Source,
      strike,
      comparison,
      orderbookSlot: orderbook?.slot ?? null,
      traderSlot: trader?.slot ?? null,
      trader,
    };
  }

  const side = trader.side;
  const baseLotsDecimals = trader.baseLotsDecimals ?? (symbol === "SOL" ? 2 : 3);
  const baseLotsDiv = 10 ** baseLotsDecimals;
  const totalLots = Math.abs(trader.basePositionLots);
  const takerFeeRate = trader.baseTakerFee ?? 0.00035;
  const coverSide = protectiveCoverSide(side);
  const direction = coverSwapDirection(coverSide);

  const scenarios = buildScenarioGrid({
    S0,
    strike,
    side,
    tickSizeUsd,
    comparison,
    favPriceOverride: sharedBounds?.favPrice ?? null,
    farAdversePriceOverride: sharedBounds?.farAdversePrice ?? null,
  });
  const extraCheckPrices = sharedBounds?.exactBoundaryPoints || sharedBounds?.unionPrices || null;
  const pmState = pmMarket ? marketState(pmMarket, nowTs) : null;
  const pmTradable = Boolean(pmState && !pmState.resolved && !pmState.expired && pmState.lEff > 0);
  const zeroTrimResult =
    precomputedTrimMap?.get(0) || walkOrderbookTrim({ side, trimQty: 0, bids, asks, takerFeeRate, S0 });

  // 1. HOLD
  const holdEval = evaluateStrategy({
    name: "Hold",
    kind: "HOLD",
    side,
    qtyAvgo: qtyBase,
    S0,
    strike,
    trimResult: zeroTrimResult,
    coverQuote: null,
    coverSide,
    scenarios,
    extraCheckPrices,
    comparison,
    fundingAssumptionUsd,
  });
  holdEval.passesMaxLoss = holdEval.worstCaseLossUsd <= maxAcceptableLossUsd + 1e-9;
  holdEval.passesMinExposure = holdEval.remainingExposureRatio >= minExposureRatio - 1e-9;
  holdEval.eligible = holdEval.passesMaxLoss && holdEval.passesMinExposure;
  holdEval.blockingReason = holdEval.eligible
    ? null
    : `Worst-case loss $${holdEval.worstCaseLossUsd.toFixed(4)} at ${holdEval.worstScenarioId} ($${holdEval.worstScenarioPrice.toFixed(2)}) exceeds max loss $${maxAcceptableLossUsd.toFixed(4)}.`;

  // 2. BEST PURE TRIM (discrete real lots — reuses precomputed L2 sweep when in ladder mode)
  const bookSideLevels = side === "LONG" ? bids : asks;
  const trimLotsGrid = buildDiscreteTrimLots(totalLots, baseLotsDiv, bookSideLevels);
  const getTrimResult = (lots) => {
    if (precomputedTrimMap?.has(lots)) return precomputedTrimMap.get(lots);
    return walkOrderbookTrim({ side, trimQty: lots / baseLotsDiv, bids, asks, takerFeeRate, S0 });
  };
  const trimEvals = trimLotsGrid.map((lots) => {
    const tr = getTrimResult(lots);
    const ev = evaluateStrategy({
      name: `Trim ${lots} lots (${(tr.filledQty / qtyBase * 100).toFixed(0)}%)`,
      kind: "TRIM",
      side,
      qtyAvgo: qtyBase,
      S0,
      strike,
      trimResult: tr,
      coverQuote: null,
      coverSide,
      scenarios,
      extraCheckPrices,
      comparison,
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
    eligibleTrims.sort((a, b) => b.remainingExposureRatio - a.remainingExposureRatio || a.immediateCostUsd - b.immediateCostUsd);
    bestTrim = { ...eligibleTrims[0], blockingReason: null };
  } else {
    const hitsMaxLoss = trimEvals.filter((e) => e.passesMaxLoss).sort((a, b) => b.remainingExposureRatio - a.remainingExposureRatio);
    const rep = hitsMaxLoss[0] || trimEvals[trimEvals.length - 1] || holdEval;
    const reason = hitsMaxLoss[0]
      ? `Hitting max loss $${maxAcceptableLossUsd.toFixed(4)} requires trimming to ${(rep.remainingExposureRatio * 100).toFixed(1)}% exposure, below your ${(minExposureRatio * 100).toFixed(0)}% minimum exposure floor.`
      : rep.trimExhaustedBook
        ? `Phoenix L2 book lacks depth to fill full trim (${rep.trimQty} filled, ${rep.trimUnfilledQty} left open); residual exposure exceeds max loss.`
        : `Even trimming 100% does not meet max loss $${maxAcceptableLossUsd.toFixed(4)} after L2 spread + fee ($${rep.worstCaseLossUsd.toFixed(4)}).`;
    bestTrim = { ...rep, eligible: false, blockingReason: reason };
  }

  // 3. BEST PURE COVER (keeps 100% exposure, discrete real pm-AMM quotes)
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
            ? "PREDICT market past end_ts trading cutoff."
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
          name: `Cover ${q.amountInUi.toFixed(4)} ${coverUnit} (${coverSide})`,
          kind: "COVER",
          side,
          qtyAvgo: qtyBase,
          S0,
          strike,
          trimResult: zeroTrimResult,
          coverQuote: q,
          coverSide,
          scenarios,
          extraCheckPrices,
          comparison,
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
      eligibleCovers.sort((a, b) => a.coverSpendMusdc - b.coverSpendMusdc || a.worstCaseLossUsd - b.worstCaseLossUsd);
      bestCover = { ...eligibleCovers[0], blockingReason: null };
    } else {
      coverEvals.sort((a, b) => a.worstCaseLossUsd - b.worstCaseLossUsd || a.coverSpendMusdc - b.coverSpendMusdc);
      const rep = coverEvals[0] || { ...holdEval, name: "Cover", kind: "COVER", eligible: false };
      const pinLossHold = Math.max(0, -holdEval.pinRiskPnl);
      let reason;
      if (pinLossHold >= maxAcceptableLossUsd - 1e-9) {
        reason = `Pin-Risk Cliff at $${scenarios.find((s) => s.id === "pin_risk").price.toFixed(2)}: unhedged perp loss ($${pinLossHold.toFixed(4)}) already exceeds max loss $${maxAcceptableLossUsd.toFixed(4)}, and ${coverSide} pays $0 at pin risk — so any positive Cover premium makes pin-risk loss worse ($${Math.max(0, -rep.pinRiskPnl).toFixed(4)}).`;
      } else if (
        rep.worstScenarioId === "pin_risk" ||
        rep.worstScenarioId === "touch_and_revert" ||
        String(rep.worstScenarioId || "").startsWith("pin_limit_")
      ) {
        reason = `Pin-Risk Cliff: buying enough ${coverSide} shares to cap far-tail loss pushes pin-risk loss (perp + premium, $0 payout) to $${rep.worstCaseLossUsd.toFixed(4)} > $${maxAcceptableLossUsd.toFixed(4)}.`;
      } else {
        reason = `Pool depth / price cap (${(rep.coverMaxPricePerShare ?? 0).toFixed(4)} ${coverUnit}/share, L_eff ${(pmState.lEff / 1e6).toFixed(2)}) cannot bring worst-case loss ($${rep.worstCaseLossUsd.toFixed(4)}) under $${maxAcceptableLossUsd.toFixed(4)}.`;
      }
      bestCover = { ...rep, eligible: false, blockingReason: reason };
    }
  }

  // 4. DISCRETE TRIM + COVER BLEND
  let bestBlend = null;
  let blendTestedCount = 0;
  if (pmTradable && trimEvals.length > 0 && coverQuotesCache.length > 0) {
    const validTrimLots = trimLotsGrid.filter((lots) => (totalLots - lots) / totalLots >= minExposureRatio - 1e-9 && lots < totalLots);
    const stepT = Math.max(1, Math.floor(validTrimLots.length / 20));
    const sampledTrimLots = validTrimLots.filter((_, idx) => idx % stepT === 0 || idx === validTrimLots.length - 1);

    const stepC = Math.max(1, Math.floor(coverQuotesCache.length / 16));
    const sampledQuotes = coverQuotesCache.filter((_, idx) => idx % stepC === 0 || idx === coverQuotesCache.length - 1);

    const eligibleBlends = [];
    for (const lots of sampledTrimLots) {
      const tr = getTrimResult(lots);
      for (const q of sampledQuotes) {
        blendTestedCount++;
        const ev = evaluateStrategy({
          name: `Blend: Trim ${lots} lots + Cover ${q.amountInUi.toFixed(4)} ${coverUnit}`,
          kind: "BLEND",
          side,
          qtyAvgo: qtyBase,
          S0,
          strike,
          trimResult: tr,
          coverQuote: q,
          coverSide,
          scenarios,
          extraCheckPrices,
          comparison,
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

  const defaultCurveSizes = curveSizesUsdc || (unitCluster === "mainnet-beta" ? [0.25, 1, 5] : [1, 10, 50]);
  const pmAmmCurve = pmMarket
    ? buildPmAmmSizeCurve(pmMarket, direction, defaultCurveSizes, nowTs, slippageBps)
    : { tradable: false, reason: "No market snapshot", quotes: [] };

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

  const unitModelNote =
    unitCluster === "mainnet-beta"
      ? "LIVE MAINNET 1:1 CURRENCY: Both Phoenix Perpetuals P&L (Mainnet USD) and PREDICT pm-AMM Cover (Solana Mainnet USDC EPjFWdd5…) are denominated in live Mainnet USD/USDC."
      : "Perp P&L is in Mainnet Phoenix USD; Cover spend and payout are Solana Devnet mUSDC (practice numeraire 1:1 for decision modeling, NOT a live Mainnet cash hedge).";

  const liquidationNote =
    settlementDisclosure ||
    "Cover settles ONLY after the committed Phoenix markClose candle and can pay $0 if price spikes intraday and reverts before settlement. Cover does NOT prevent Phoenix liquidation.";

  return {
    status: "OK",
    symbol,
    unitCluster,
    coverUnit,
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
      symbol,
      S0: round6(S0),
      S0Source,
      strike: round6(strike),
      comparison,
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
      unitModel: unitModelNote,
      scenarioBoundNote: `Max-loss compliance is scenario-bounded across the tested price grid up to $${scenarios.find((s) => s.id === "far_adverse")?.price.toFixed(2)}. Perp loss beyond the far-adverse scenario remains unbounded unless 100% trimmed.`,
      liquidationNote,
      feeNote: trader.feeDisclosure,
      blendNote:
        "Trim + Cover Blend is chosen over discrete tested Phoenix lots and pm-AMM quotes only (not a global continuous optimum).",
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

/**
 * Evaluate a multi-strike PREDICT Mainnet ladder (e.g. 5 SOL Dec 15 strikes: $50/$55/$60/$65/$70),
 * automatically selecting the SINGLE BEST STRIKE under user risk constraints and producing
 * explicit rejection / ranking reasons for every other pool in the ladder.
 */
export function evaluateLadderDecision({
  trader,
  orderbook,
  ladderMarkets,
  preferredMarketPda = null,
  nowTs = Math.floor(Date.now() / 1000),
  maxAcceptableLossUsd,
  minExposureRatio = 0.6,
  slippageBps = 100,
  fundingAssumptionUsd = 0,
  tickSizeUsd = 0.01,
}) {
  if (!Array.isArray(ladderMarkets) || ladderMarkets.length === 0) {
    throw new Error("evaluateLadderDecision requires at least 1 ladder market");
  }

  const bids = orderbook?.bids || [];
  const asks = orderbook?.asks || [];
  const topBid = bids[0]?.[0] ?? null;
  const topAsk = asks[0]?.[0] ?? null;
  const midPrice = topBid != null && topAsk != null ? round6((topBid + topAsk) / 2) : null;
  const S0Pre = trader?.activePosition?.derivedMarkUsd ?? midPrice;
  const hasActivePos =
    trader &&
    trader.positionState !== "SUBACCOUNT_NOT_FOUND" &&
    trader.side !== "FLAT" &&
    (trader.qtyBase ?? trader.qtyAvgo ?? 0) > 0 &&
    S0Pre != null &&
    Number.isFinite(S0Pre) &&
    S0Pre > 0;

  let sharedBounds = null;
  let precomputedTrimMap = null;
  if (hasActivePos) {
    const strikes = ladderMarkets.map((m) => m.strikeUsd);
    const comp = ladderMarkets[0]?.comparison || "gt";
    sharedBounds = buildSharedLadderBounds({
      S0: S0Pre,
      strikes,
      side: trader.side,
      tickSizeUsd,
      comparison: comp,
    });
    const baseLotsDecimals = trader.baseLotsDecimals ?? 2;
    const baseLotsDiv = 10 ** baseLotsDecimals;
    const totalLots = Math.abs(trader.basePositionLots);
    const takerFeeRate = trader.baseTakerFee ?? 0.00035;
    const bookSideLevels = trader.side === "LONG" ? bids : asks;
    const lotsGrid = buildDiscreteTrimLots(totalLots, baseLotsDiv, bookSideLevels);
    precomputedTrimMap = new Map();
    precomputedTrimMap.set(0, walkOrderbookTrim({ side: trader.side, trimQty: 0, bids, asks, takerFeeRate, S0: S0Pre }));
    for (const lots of lotsGrid) {
      precomputedTrimMap.set(
        lots,
        walkOrderbookTrim({ side: trader.side, trimQty: lots / baseLotsDiv, bids, asks, takerFeeRate, S0: S0Pre }),
      );
    }
  }

  const evals = ladderMarkets.map((mkt) => {
    const dec = evaluateDecision({
      trader,
      orderbook,
      pmMarket: mkt._state || null,
      nowTs,
      strike: mkt.strikeUsd,
      comparison: mkt.comparison || "gt",
      maxAcceptableLossUsd,
      minExposureRatio,
      slippageBps,
      fundingAssumptionUsd,
      tickSizeUsd,
      unitCluster: "mainnet-beta",
      curveSizesUsdc: [0.25, 1, 5],
      sharedBounds,
      precomputedTrimMap,
      settlementDisclosure:
        `${mkt.settlementNote || "Settled off-chain by PREDICT authority; no on-chain oracle integrated."} Binary Cover does NOT prevent Phoenix margin liquidation.`,
    });
    const pmSt = mkt._state ? marketState(mkt._state, nowTs) : null;
    const isTradable = Boolean(mkt.tradable && pmSt && !pmSt.resolved && !pmSt.expired && pmSt.lEff > 0);
    return { mkt, dec, isTradable };
  });

  // Market-only quantitative edge (independent of whether the pasted wallet has an open Phoenix position)
  const quantDir = trader?.side === "SHORT" ? "usdcToYes" : "usdcToNo";
  const pmAmmQuantEdge = computePmAmmQuantEdge({
    ladderMarkets,
    nowTs,
    direction: quantDir,
    slippageBps,
    benchmarkSpendUsdc: 5,
  });

  // If trader is FLAT, subaccount missing, or missing market data, pick tradable ATM / preferred pool and return cleanly
  if (evals[0].dec.status !== "OK") {
    const tradableFallback = evals.filter((e) => e.isTradable);
    const fallbackPool = tradableFallback.length ? tradableFallback : evals;
    const fallback =
      (preferredMarketPda && evals.find((e) => e.mkt.marketPda === preferredMarketPda)) ||
      fallbackPool[Math.floor(fallbackPool.length / 2)];
    return {
      selectedMarket: fallback.mkt,
      autoBestMarketPda: null,
      decision: {
        ...fallback.dec,
        ladderMode: true,
        autoBestStrikeUsd: null,
        sharedLadderBounds: null,
        pmAmmQuantEdge,
        ladderComparison: evals.map(({ mkt, isTradable }) => ({
          key: mkt.key,
          marketPda: mkt.marketPda,
          name: mkt.name,
          strikeUsd: mkt.strikeUsd,
          comparison: mkt.comparison || "gt",
          spotPriceYes: mkt.spotPriceYes,
          spotPriceNo: mkt.spotPriceNo,
          lEffUi: mkt.lEffUi,
          vaultUsdcUi: mkt.vaultUsdcUi ?? null,
          tradable: isTradable,
          selected: mkt.marketPda === fallback.mkt.marketPda,
          autoBest: false,
          status: fallback.dec.status,
          verdict: fallback.dec.verdict,
          reason: fallback.dec.reason || "No active SOL position; ladder evaluation stopped.",
        })),
      },
    };
  }

  const S0 = evals[0].dec.baseline.S0;
  const isHedgeVerdict = (v) => v === "COVER" || v === "TRIM_AND_COVER_BLEND";

  // Single shared comparator used BOTH for ranking hedge candidates AND for generating exact tie-break reasons
  function compareHedgeCandidates(a, b) {
    const aRec = a.dec.recommendedStrategy;
    const bRec = b.dec.recommendedStrategy;
    if (Math.abs(bRec.favorablePnl - aRec.favorablePnl) > 1e-6) {
      return { cmp: bRec.favorablePnl - aRec.favorablePnl, criterion: "favorablePnl", diff: round6(bRec.favorablePnl - aRec.favorablePnl) };
    }
    if (Math.abs(bRec.remainingExposureRatio - aRec.remainingExposureRatio) > 1e-6) {
      return {
        cmp: bRec.remainingExposureRatio - aRec.remainingExposureRatio,
        criterion: "remainingExposureRatio",
        diff: round6(bRec.remainingExposureRatio - aRec.remainingExposureRatio),
      };
    }
    if (Math.abs(aRec.immediateCostUsd - bRec.immediateCostUsd) > 1e-6) {
      return { cmp: aRec.immediateCostUsd - bRec.immediateCostUsd, criterion: "immediateCostUsd", diff: round6(aRec.immediateCostUsd - bRec.immediateCostUsd) };
    }
    if (Math.abs(aRec.worstCaseLossUsd - bRec.worstCaseLossUsd) > 1e-6) {
      return { cmp: aRec.worstCaseLossUsd - bRec.worstCaseLossUsd, criterion: "worstCaseLossUsd", diff: round6(aRec.worstCaseLossUsd - bRec.worstCaseLossUsd) };
    }
    const distA = Math.abs(a.mkt.strikeUsd - S0);
    const distB = Math.abs(b.mkt.strikeUsd - S0);
    if (Math.abs(distA - distB) > 1e-6) {
      return { cmp: distA - distB, criterion: "distanceToS0", diff: round6(distA - distB) };
    }
    return { cmp: a.mkt.strikeUsd - b.mkt.strikeUsd, criterion: "strikeOrder", diff: round6(a.mkt.strikeUsd - b.mkt.strikeUsd) };
  }

  // Filter strictly to tradable pools where a binary hedge (COVER or TRIM_AND_COVER_BLEND) actually wins
  const hedgeWinners = evals.filter((e) => e.isTradable && isHedgeVerdict(e.dec.verdict) && e.dec.recommendedStrategy);
  hedgeWinners.sort((a, b) => compareHedgeCandidates(a, b).cmp);

  const autoBest = hedgeWinners[0] || null;
  const tradableByAtm = [...evals.filter((e) => e.isTradable)].sort(
    (a, b) => Math.abs(a.mkt.strikeUsd - S0) - Math.abs(b.mkt.strikeUsd - S0) || a.mkt.strikeUsd - b.mkt.strikeUsd,
  );
  const defaultInspect = autoBest || tradableByAtm[0] || evals[0];
  const chosen = (preferredMarketPda && evals.find((e) => e.mkt.marketPda === preferredMarketPda)) || defaultInspect;
  const bestRec = autoBest?.dec?.recommendedStrategy || null;

  const ladderComparison = evals.map((entry) => {
    const { mkt, dec, isTradable } = entry;
    const isChosen = mkt.marketPda === chosen.mkt.marketPda;
    const isAutoBest = Boolean(autoBest && mkt.marketPda === autoBest.mkt.marketPda);
    const rec = dec.recommendedStrategy;
    const cov = dec.strategies.cover;
    const bld = dec.strategies.blend;

    let reason;
    if (!isTradable) {
      reason = `Rejected: Pool not tradable (${mkt.liveStatus || "CLOSED"}).`;
    } else if (isAutoBest && rec) {
      reason = `Optimal Hedge Strike ($${mkt.strikeUsd}): ${dec.verdict} (worst loss $${rec.worstCaseLossUsd.toFixed(4)}, favorable ${rec.favorablePnl >= 0 ? "+" : ""}$${rec.favorablePnl.toFixed(4)}, cost $${rec.immediateCostUsd.toFixed(4)}).`;
    } else if (!cov?.eligible && !bld?.eligible) {
      if (dec.verdict === "HOLD" || dec.verdict === "TRIM") {
        reason = `${dec.verdict} passes without binary Cover (Cover/Blend blocked: ${cov?.blockingReason || "failed max-loss limit"}).`;
      } else {
        reason = `Cover/Blend rejected: ${cov?.blockingReason || "Pool depth or Pin-Risk cliff failed max-loss limit."}`;
      }
    } else if (!isHedgeVerdict(dec.verdict)) {
      const alt = cov?.eligible ? cov : bld;
      const diff = rec && alt ? round6(rec.favorablePnl - alt.favorablePnl) : 0;
      reason = `Hedge eligible, but pure ${dec.verdict} dominates here (${diff > 1e-6 ? `+$${diff.toFixed(4)} higher favorable P&L` : "equal/better exposure & lower cost"}).`;
    } else if (rec && bestRec && autoBest) {
      const tie = compareHedgeCandidates(autoBest, entry);
      if (tie.criterion === "favorablePnl") {
        reason = `Ranked lower: Eligible (${dec.verdict}), but $${autoBest.mkt.strikeUsd} gives +$${Math.abs(tie.diff).toFixed(4)} higher favorable P&L on the same shared grid.`;
      } else if (tie.criterion === "remainingExposureRatio") {
        reason = `Ranked lower: Tied on favorable P&L, but $${autoBest.mkt.strikeUsd} keeps ${(Math.abs(tie.diff) * 100).toFixed(1)}% more exposure.`;
      } else if (tie.criterion === "immediateCostUsd") {
        reason = `Ranked lower: Tied on favorable P&L & exposure, but $${autoBest.mkt.strikeUsd} costs $${Math.abs(tie.diff).toFixed(4)} less upfront.`;
      } else if (tie.criterion === "worstCaseLossUsd") {
        reason = `Ranked lower: Tied on P&L/exposure/cost, but $${autoBest.mkt.strikeUsd} has $${Math.abs(tie.diff).toFixed(4)} lower worst-case loss.`;
      } else if (tie.criterion === "distanceToS0") {
        reason = `Ranked lower: Tied on strategy metrics; $${autoBest.mkt.strikeUsd} strike is closer to S0 ($${S0.toFixed(2)}).`;
      } else {
        reason = `Ranked lower: Tied on strategy metrics and equidistant from S0 ($${S0.toFixed(2)}); deterministic lower-strike tie-break chose $${autoBest.mkt.strikeUsd}.`;
      }
    } else {
      reason = `No eligible strategy under current limits (closest cover worst loss $${(cov?.worstCaseLossUsd ?? 0).toFixed(4)}).`;
    }

    return {
      key: mkt.key,
      marketPda: mkt.marketPda,
      name: mkt.name,
      strikeUsd: mkt.strikeUsd,
      comparison: mkt.comparison || "gt",
      authority: mkt.authority,
      spotPriceYes: mkt.spotPriceYes,
      spotPriceNo: mkt.spotPriceNo,
      lEffUi: mkt.lEffUi,
      vaultUsdcUi: mkt.vaultUsdcUi ?? null,
      tradable: isTradable,
      selected: isChosen,
      autoBest: isAutoBest,
      verdict: dec.verdict,
      coverEligible: Boolean(cov?.eligible),
      blendEligible: Boolean(bld?.eligible),
      coverSpendUsdc: cov?.coverSpendMusdc ?? 0,
      coverMinOutShares: cov?.coverMinOutputShares ?? 0,
      coverPricePerShare: cov?.coverPricePerShare ?? null,
      coverImpactBps: cov?.coverPriceImpactBps ?? null,
      worstCaseLossUsd: rec?.worstCaseLossUsd ?? cov?.worstCaseLossUsd ?? null,
      favorablePnl: rec?.favorablePnl ?? null,
      reason,
    };
  });

  const twoStrikeLadder = evaluateTwoStrikeConvexLadder({
    trader,
    S0,
    evals,
    sharedBounds,
    nowTs,
    maxAcceptableLossUsd,
    minExposureRatio,
    slippageBps,
    fundingAssumptionUsd,
    tickSizeUsd,
  });

  const atomicBlendPlan = buildAtomicBlendPlan({
    trader,
    orderbook,
    chosenEval: chosen,
    autoBestEval: autoBest,
    slippageBps,
  });

  return {
    selectedMarket: chosen.mkt,
    autoBestMarketPda: autoBest ? autoBest.mkt.marketPda : null,
    decision: {
      ...chosen.dec,
      ladderMode: true,
      autoBestStrikeUsd: autoBest ? autoBest.mkt.strikeUsd : null,
      sharedLadderBounds: sharedBounds,
      ladderComparison,
      twoStrikeLadder,
      pmAmmQuantEdge,
      atomicBlendPlan,
    },
  };
}

function inverseNormalCdf(p) {
  const clamped = Math.min(1 - 1e-9, Math.max(1e-9, p));
  let lo = -6;
  let hi = 6;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (capitalPhi(mid) < clamped) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Module B: Search all unordered pairs of tradable SOL ladder pools on the exact same
 * shared strike-boundary grid using fee-inclusive conservative `min_output` shares.
 * Strictly gated: recommends a 2-strike atomic bundle ONLY when it measurably improves
 * worst-case loss or favorable P&L vs the best single-strike cover at equal budget/exposure.
 */
export function evaluateTwoStrikeConvexLadder({
  trader,
  S0,
  evals,
  sharedBounds,
  nowTs,
  maxAcceptableLossUsd,
  minExposureRatio = 0.6,
  slippageBps = 100,
  fundingAssumptionUsd = 0,
  tickSizeUsd = 0.01,
}) {
  const tradable = (evals || []).filter((e) => e.isTradable && e.mkt?._state);
  if (tradable.length < 2 || !sharedBounds || !trader || trader.side === "FLAT" || !(trader.qtyBase > 0)) {
    return {
      available: false,
      recommended: false,
      reason: "Need at least 2 tradable SOL pools and an active position for 2-strike convex ladder.",
    };
  }

  const side = trader.side;
  const qtyBase = trader.qtyBase;
  const coverSide = side === "LONG" ? "NO" : "YES";
  const direction = coverSide === "YES" ? "usdcToYes" : "usdcToNo";
  const comparison = tradable[0].mkt.comparison || "gt";
  const isCoverWinner = (price, strike, limitSide = 0) =>
    doesCoverTrigger({ ST: price, strike, coverSide, comparison, limitSide });
  const perpPnl = (price) => (side === "LONG" ? (price - S0) * qtyBase : (S0 - price) * qtyBase);

  // Build exact mathematical boundary set including one-sided limits (K+ for strict >, K- for >=)
  // so sub-cent settlement precision (e.g. $60.000001) can never bypass maxAcceptableLossUsd!
  const exactCheckMap = new Map();
  const addCheckPt = (price, limitSide = 0) => {
    const p = round6(price);
    exactCheckMap.set(`${p}|${limitSide}`, { price: p, limitSide });
  };
  addCheckPt(S0, 0);
  addCheckPt(sharedBounds.favPrice, 0);
  addCheckPt(sharedBounds.farAdversePrice, 0);
  for (const p of sharedBounds.unionPrices || []) addCheckPt(p, 0);
  for (const pt of sharedBounds.exactBoundaryPoints || []) addCheckPt(pt.price, pt.limitSide || 0);
  for (const e of tradable) {
    const k = round6(e.mkt.strikeUsd);
    addCheckPt(k, 0);
    addCheckPt(k, comparison === "gt" ? 1 : -1);
  }
  const exactCheckPoints = [...exactCheckMap.values()].sort((a, b) => a.price - b.price || a.limitSide - b.limitSide);

  // Best single-strike pure Cover benchmark across all 5 pools on the EXACT same grid
  const singleCoverBenchmarks = tradable
    .map((e) => {
      const cov = e.dec?.strategies?.cover;
      if (!cov || !(cov.coverSpendMusdc > 0)) return null;
      return {
        marketPda: e.mkt.marketPda,
        key: e.mkt.key,
        strikeUsd: e.mkt.strikeUsd,
        spendUsdc: cov.coverSpendMusdc,
        minOutShares: cov.coverMinOutputShares,
        worstCaseLossUsd: cov.worstCaseLossUsd,
        favorablePnl: cov.favorablePnl,
        eligible: Boolean(cov.eligible),
      };
    })
    .filter(Boolean);

  singleCoverBenchmarks.sort(
    (a, b) =>
      Number(b.eligible) - Number(a.eligible) ||
      a.worstCaseLossUsd - b.worstCaseLossUsd ||
      b.favorablePnl - a.favorablePnl ||
      a.spendUsdc - b.spendUsdc,
  );
  const bestSingleCover = singleCoverBenchmarks[0] || null;

  // Build realistic total USDC budget grid (always includes exact bestSingleCover.spendUsdc for apples-to-apples comparison!)
  const rawBudgets = new Set([0.5, 1, 2, 4, 6, 10, 15, 25]);
  if (bestSingleCover?.spendUsdc >= 0.1) {
    rawBudgets.add(round6(bestSingleCover.spendUsdc));
    if (bestSingleCover.spendUsdc * 0.75 >= 0.1) rawBudgets.add(round6(bestSingleCover.spendUsdc * 0.75));
    if (bestSingleCover.spendUsdc * 1.25 <= 200) rawBudgets.add(round6(bestSingleCover.spendUsdc * 1.25));
  }
  const budgets = Array.from(rawBudgets)
    .filter((b) => b >= 0.1 && b <= 200)
    .sort((a, b) => a - b);
  const splits = [0.25, 0.35, 0.5, 0.65, 0.75];

  // Memoize per-pool quotes by raw input
  const quoteCache = new Map();
  const safeQuote = (pool, amountUsdc) => {
    const raw = Math.round(amountUsdc * 1e6);
    if (raw < 10_000 || raw > 200_000_000) return null;
    const key = `${pool.marketPda}:${raw}`;
    if (quoteCache.has(key)) return quoteCache.get(key);
    try {
      const q = quoteSwap(pool._state, direction, raw, nowTs, slippageBps);
      if (!(q.minOutputRaw > 0)) {
        quoteCache.set(key, null);
        return null;
      }
      quoteCache.set(key, q);
      return q;
    } catch {
      quoteCache.set(key, null);
      return null;
    }
  };

  function evaluatePairBudget(entryA, entryB, totalSpendUsdc, splitA) {
    const spendA = round6(totalSpendUsdc * splitA);
    const spendB = round6(totalSpendUsdc - spendA);
    if (spendA < 0.05 || spendB < 0.05) return null;
    const qA = safeQuote(entryA.mkt, spendA);
    const qB = safeQuote(entryB.mkt, spendB);
    if (!qA || !qB) return null;
    const totalSpend = round6(qA.amountInUi + qB.amountInUi);
    let minPnl = Infinity;
    let worstPrice = S0;
    let worstLimitSide = 0;
    for (const pt of exactCheckPoints) {
      const payA = isCoverWinner(pt.price, entryA.mkt.strikeUsd, pt.limitSide) ? qA.minOutputUi : 0;
      const payB = isCoverWinner(pt.price, entryB.mkt.strikeUsd, pt.limitSide) ? qB.minOutputUi : 0;
      const pnl = perpPnl(pt.price) - fundingAssumptionUsd - totalSpend + payA + payB;
      if (pnl < minPnl) {
        minPnl = pnl;
        worstPrice = pt.price;
        worstLimitSide = pt.limitSide;
      }
    }

    const favPayA = isCoverWinner(sharedBounds.favPrice, entryA.mkt.strikeUsd) ? qA.minOutputUi : 0;
    const favPayB = isCoverWinner(sharedBounds.favPrice, entryB.mkt.strikeUsd) ? qB.minOutputUi : 0;
    const favorablePnl = round6(perpPnl(sharedBounds.favPrice) - fundingAssumptionUsd - totalSpend + favPayA + favPayB);
    const worstCaseLossUsd = round6(Math.max(0, -minPnl));
    const eligible = worstCaseLossUsd <= maxAcceptableLossUsd + 1e-9 && 1 >= minExposureRatio - 1e-9;

    // Order legs deterministically by strike descending for LONG (NO) or ascending for SHORT (YES)
    const legs = [
      {
        key: entryA.mkt.key,
        marketPda: entryA.mkt.marketPda,
        strikeUsd: entryA.mkt.strikeUsd,
        direction,
        weightPct: Math.round(splitA * 100),
        spendUsdc: qA.amountInUi,
        amountInRaw: qA.amountInRaw,
        expectedOutShares: qA.outUi,
        minOutputShares: qA.minOutputUi,
        minOutputRaw: qA.minOutputRaw,
        pricePerShare: qA.pricePerShare,
        priceImpactBps: qA.priceImpactBps,
      },
      {
        key: entryB.mkt.key,
        marketPda: entryB.mkt.marketPda,
        strikeUsd: entryB.mkt.strikeUsd,
        direction,
        weightPct: Math.round((1 - splitA) * 100),
        spendUsdc: qB.amountInUi,
        amountInRaw: qB.amountInRaw,
        expectedOutShares: qB.outUi,
        minOutputShares: qB.minOutputUi,
        minOutputRaw: qB.minOutputRaw,
        pricePerShare: qB.pricePerShare,
        priceImpactBps: qB.priceImpactBps,
      },
    ];

    return {
      legs,
      direction,
      coverSide,
      totalSpendUsdc: totalSpend,
      totalMinOutputShares: round6(qA.minOutputUi + qB.minOutputUi),
      totalExpectedOutShares: round6(qA.outUi + qB.outUi),
      worstCaseLossUsd,
      worstCasePriceUsd: worstPrice,
      worstCaseLimitSide: worstLimitSide > 0 ? "+" : worstLimitSide < 0 ? "-" : "",
      favorablePnl,
      remainingExposureRatio: 1,
      eligible,
    };
  }

  let pairsTested = 0;
  let candidatesTested = 0;
  const allCandidates = [];
  const equalBudgetCandidates = [];

  for (let i = 0; i < tradable.length; i++) {
    for (let j = i + 1; j < tradable.length; j++) {
      pairsTested++;
      for (const budget of budgets) {
        for (const splitA of splits) {
          candidatesTested++;
          const cand = evaluatePairBudget(tradable[i], tradable[j], budget, splitA);
          if (!cand) continue;
          allCandidates.push(cand);
          if (bestSingleCover && Math.abs(budget - bestSingleCover.spendUsdc) <= 1e-4) {
            equalBudgetCandidates.push(cand);
          }
        }
      }
    }
  }

  if (allCandidates.length === 0) {
    return {
      available: false,
      recommended: false,
      pairsTested,
      candidatesTested,
      reason: "No valid 2-strike swap splits could be quoted under current pool depth and slippage bounds.",
    };
  }

  const rankTwoStrike = (a, b) =>
    Number(b.eligible) - Number(a.eligible) ||
    (a.eligible && b.eligible
      ? b.favorablePnl - a.favorablePnl || a.totalSpendUsdc - b.totalSpendUsdc || a.worstCaseLossUsd - b.worstCaseLossUsd
      : a.worstCaseLossUsd - b.worstCaseLossUsd || b.favorablePnl - a.favorablePnl || a.totalSpendUsdc - b.totalSpendUsdc);

  // Reprice EVERY tradable single strike at the EXACT same spend as a given 2-strike candidate
  // on the exact same shared unionPrices grid & funding sign so comparisons are strictly apples-to-apples!
  function bestSingleAtExactSpend(spendUsdc) {
    const singles = [];
    for (const entry of tradable) {
      const q = safeQuote(entry.mkt, spendUsdc);
      if (!q) continue;
      let minPnl = Infinity;
      for (const pt of exactCheckPoints) {
        const pay = isCoverWinner(pt.price, entry.mkt.strikeUsd, pt.limitSide) ? q.minOutputUi : 0;
        const pnl = perpPnl(pt.price) - fundingAssumptionUsd - q.amountInUi + pay;
        if (pnl < minPnl) minPnl = pnl;
      }
      const favPay = isCoverWinner(sharedBounds.favPrice, entry.mkt.strikeUsd) ? q.minOutputUi : 0;
      const favPnl = round6(perpPnl(sharedBounds.favPrice) - fundingAssumptionUsd - q.amountInUi + favPay);
      const worstLoss = round6(Math.max(0, -minPnl));
      const elig = worstLoss <= maxAcceptableLossUsd + 1e-9 && 1 >= minExposureRatio - 1e-9;
      singles.push({
        marketPda: entry.mkt.marketPda,
        key: entry.mkt.key,
        strikeUsd: entry.mkt.strikeUsd,
        spendUsdc: q.amountInUi,
        minOutShares: q.minOutputUi,
        worstCaseLossUsd: worstLoss,
        favorablePnl: favPnl,
        eligible: elig,
      });
    }
    singles.sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        a.worstCaseLossUsd - b.worstCaseLossUsd ||
        b.favorablePnl - a.favorablePnl,
    );
    return singles[0] || null;
  }

  allCandidates.sort(rankTwoStrike);
  const bestOverall = allCandidates[0];
  const matchedSingleForBest = bestSingleAtExactSpend(bestOverall.totalSpendUsdc);

  equalBudgetCandidates.sort(
    (a, b) => a.worstCaseLossUsd - b.worstCaseLossUsd || b.favorablePnl - a.favorablePnl || b.totalMinOutputShares - a.totalMinOutputShares,
  );
  const bestAtEqualBudget = equalBudgetCandidates[0] || null;

  const eqPair = matchedSingleForBest ? bestOverall : bestAtEqualBudget;
  const eqSingle = matchedSingleForBest || bestSingleCover;
  const equalBudgetComparison =
    eqSingle && eqPair
      ? {
          budgetUsdc: eqPair.totalSpendUsdc,
          singleStrikeUsd: eqSingle.strikeUsd,
          singleWorstCaseLossUsd: eqSingle.worstCaseLossUsd,
          singleFavorablePnl: eqSingle.favorablePnl,
          singleMinOutShares: eqSingle.minOutShares,
          twoStrikePair: eqPair.legs.map((l) => `$${l.strikeUsd} (${l.weightPct}%)`).join(" + "),
          twoStrikeWorstCaseLossUsd: eqPair.worstCaseLossUsd,
          twoStrikeFavorablePnl: eqPair.favorablePnl,
          twoStrikeMinOutShares: eqPair.totalMinOutputShares,
          worstLossImprovementUsd: round6(eqSingle.worstCaseLossUsd - eqPair.worstCaseLossUsd),
          beatsSingleAtEqualBudget:
            eqPair.worstCaseLossUsd < eqSingle.worstCaseLossUsd - 1e-4 ||
            (Math.abs(eqPair.worstCaseLossUsd - eqSingle.worstCaseLossUsd) <= 1e-4 &&
              eqPair.favorablePnl > eqSingle.favorablePnl + 1e-4),
        }
      : null;

  let beatsBestSingleCover = false;
  let advantageReason = null;
  if (bestOverall.eligible) {
    // Strictly require beating the repriced single strike at EQUAL spend AND beating bestSingleCover overall!
    const beatsEqualSpendSingle =
      !matchedSingleForBest ||
      !matchedSingleForBest.eligible ||
      bestOverall.worstCaseLossUsd < matchedSingleForBest.worstCaseLossUsd - 1e-4 ||
      bestOverall.favorablePnl > matchedSingleForBest.favorablePnl + 1e-4;
    const beatsGlobalSingle =
      !bestSingleCover ||
      !bestSingleCover.eligible ||
      bestOverall.favorablePnl > bestSingleCover.favorablePnl + 1e-4 ||
      (Math.abs(bestOverall.favorablePnl - bestSingleCover.favorablePnl) <= 1e-4 &&
        bestOverall.worstCaseLossUsd < bestSingleCover.worstCaseLossUsd - 1e-4);

    if (beatsEqualSpendSingle && beatsGlobalSingle) {
      beatsBestSingleCover = true;
      advantageReason =
        !matchedSingleForBest?.eligible && !bestSingleCover?.eligible
          ? `2-Strike Convex Ladder (${bestOverall.legs.map((l) => `$${l.strikeUsd} ${l.weightPct}%`).join(" + ")}) at $${bestOverall.totalSpendUsdc.toFixed(2)} satisfies max loss <= $${maxAcceptableLossUsd.toFixed(4)} (worst $${bestOverall.worstCaseLossUsd.toFixed(4)}) where NO single strike was eligible at equal spend.`
          : `2-Strike Ladder (${bestOverall.legs.map((l) => `$${l.strikeUsd}`).join("+")}) beats single strike $${matchedSingleForBest?.strikeUsd ?? bestSingleCover?.strikeUsd} at equal $${bestOverall.totalSpendUsdc.toFixed(2)} budget (worst loss $${bestOverall.worstCaseLossUsd.toFixed(4)} vs $${(matchedSingleForBest?.worstCaseLossUsd ?? bestSingleCover?.worstCaseLossUsd ?? 0).toFixed(4)}).`;
    } else {
      advantageReason = `Single-strike $${matchedSingleForBest?.strikeUsd ?? bestSingleCover?.strikeUsd} matches or beats 2-strike at equal $${bestOverall.totalSpendUsdc.toFixed(2)} budget (worst loss $${(matchedSingleForBest?.worstCaseLossUsd ?? 0).toFixed(4)} vs 2-strike $${bestOverall.worstCaseLossUsd.toFixed(4)}); keeping single-strike as primary.`;
    }
  } else if (equalBudgetComparison?.beatsSingleAtEqualBudget) {
    advantageReason = `At equal $${equalBudgetComparison.budgetUsdc.toFixed(2)} budget, 2-Strike (${equalBudgetComparison.twoStrikePair}) cuts worst-case loss by $${equalBudgetComparison.worstLossImprovementUsd.toFixed(4)} vs single $${equalBudgetComparison.singleStrikeUsd}, though neither alone meets strict $${maxAcceptableLossUsd.toFixed(4)} limit (Phoenix Trim or Atomic Blend required).`;
  } else {
    advantageReason = `Neither single-strike nor 2-strike pure Cover alone satisfies $${maxAcceptableLossUsd.toFixed(4)} max loss on the full shared strike-boundary grid (best 2-strike worst loss $${bestOverall.worstCaseLossUsd.toFixed(4)}); Phoenix Trim or Atomic Blend is required.`;
  }

  return {
    available: true,
    recommended: beatsBestSingleCover,
    beatsBestSingleCover,
    reason: advantageReason,
    pairsTested,
    candidatesTested,
    svmConstraintNote: "2-strike Legacy TX fits <= 1,232 B (~940–1,058 B without ALTs); CU depends on ATA creates & pm-AMM iterations (sampled auto-selected pairs ~1.27–1.38M CU <= 1.4M CU; some pairs can hit 1.4M CU and are preflight-simulated before live signing; 3-strike exceeds 1,232 B).",
    bestCandidate: bestOverall,
    bestSingleCover,
    matchedSingleAtBestSpend: matchedSingleForBest,
    equalBudgetComparison,
  };
}

/**
 * Module C: Quantitative "Why pm-AMM?" & 5-Strike Implied Distribution Engine from live reserves.
 * Compares PREDICT dynamic Gaussian pm-AMM (fee-inclusive) against a matched starting-price &
 * matched pool-USD-value Constant-Product FPMM (x*y=k) across all live strikes.
 */
export function computePmAmmQuantEdge({
  ladderMarkets,
  nowTs,
  direction = "usdcToNo",
  slippageBps = 100,
  benchmarkSpendUsdc = 5,
}) {
  // Strictly filter to active, tradable, unexpired pools with positive effective liquidity for BOTH bins & CPMM comparisons
  const sorted = [...(ladderMarkets || [])]
    .filter((m) => {
      if (!m?._state || m.tradable === false) return false;
      const st = marketState(m._state, nowTs);
      return !st.resolved && !st.expired && st.lEff > 0;
    })
    .sort((a, b) => a.strikeUsd - b.strikeUsd);

  const impliedDistributionBins = [];
  let monotonicityViolation = false;
  if (sorted.length > 0) {
    const pList = sorted.map((m) => {
      const st = marketState(m._state, nowTs);
      return { strikeUsd: m.strikeUsd, pYes: st.priceYes, marketPda: m.marketPda };
    });
    impliedDistributionBins.push({
      label: `<= $${pList[0].strikeUsd}`,
      probPct: round6((1 - pList[0].pYes) * 100),
      monotonicityViolationFlag: false,
    });
    for (let i = 0; i < pList.length - 1; i++) {
      const mass = pList[i].pYes - pList[i + 1].pYes;
      const neg = mass < -1e-6;
      if (neg) monotonicityViolation = true;
      impliedDistributionBins.push({
        label: `($${pList[i].strikeUsd}, $${pList[i + 1].strikeUsd}]`,
        probPct: round6(mass * 100),
        monotonicityViolationFlag: neg,
      });
    }
    impliedDistributionBins.push({
      label: `> $${pList[pList.length - 1].strikeUsd}`,
      probPct: round6(pList[pList.length - 1].pYes * 100),
      monotonicityViolationFlag: false,
    });
  }

  const benchmarkRaw = Math.round(benchmarkSpendUsdc * 1e6);
  const poolComparisons = [];
  for (const m of sorted) {
    const st = marketState(m._state, nowTs);
    if (st.resolved || st.expired || !(st.lEff > 0)) continue;
    let q;
    try {
      q = quoteSwap(m._state, direction, benchmarkRaw, nowTs, slippageBps);
    } catch {
      continue;
    }
    const pY = st.priceYes;
    const lEffUsdc = q.lEffUi;
    const z = inverseNormalCdf(pY);
    const tvlUsdc = lEffUsdc * phi(z);
    // Matched-TVL, matched-starting-price Gnosis FPMM (x*y=k):
    // priceYes = rN/(rY+rN) = pY, pool USD value = 2*rY*rN/(rY+rN) = tvlUsdc => rY = tvl/(2*pY), rN = tvl/(2*(1-pY))
    const rY = tvlUsdc / (2 * Math.max(1e-6, pY));
    const rN = tvlUsdc / (2 * Math.max(1e-6, 1 - pY));
    const feeRate = q.amountInUi > 0 ? q.feeUi / q.amountInUi : 0;
    const netIn = benchmarkSpendUsdc * (1 - feeRate);
    const cpmmOutUi =
      direction === "usdcToYes"
        ? netIn + (rY * netIn) / (rN + netIn)
        : netIn + (rN * netIn) / (rY + netIn);
    const pmVsCpmmEdgePct = cpmmOutUi > 0 ? round6(((q.outUi / cpmmOutUi) - 1) * 100) : 0;
    poolComparisons.push({
      key: m.key,
      marketPda: m.marketPda,
      strikeUsd: m.strikeUsd,
      spotPriceYes: round6(pY),
      lEffUsdc: round6(lEffUsdc),
      gaussianTvlUsdc: round6(tvlUsdc),
      secondsLeft: Math.round(st.secondsLeft),
      feeBps: Math.round(feeRate * 10_000),
      benchmarkSpendUsdc,
      direction,
      pmAmmOutShares: round6(q.outUi),
      pmAmmImpactBps: q.priceImpactBps,
      cpmmOutShares: round6(cpmmOutUi),
      pmVsCpmmEdgePct,
    });
  }

  const totalConfigured = (ladderMarkets || []).length;
  const coherenceStatus =
    sorted.length === 0
      ? "NO_ACTIVE_POOLS (all configured pools expired or resolved)"
      : monotonicityViolation
        ? "MONOTONICITY_VIOLATION_DETECTED (indicative mid inversion; verify executable quotes & fees)"
        : sorted.length < totalConfigured
          ? `PARTIAL_LADDER (${sorted.length}/${totalConfigured} active pools; non-increasing across active strikes)`
          : "COHERENT (strictly non-increasing across active strikes)";

  return {
    activePoolCount: sorted.length,
    totalConfiguredPools: totalConfigured,
    benchmarkSpendUsdc,
    direction,
    methodology: "Fee-inclusive PREDICT dynamic Gaussian pm-AMM vs constant-product binary FPMM (x·y=k) matched on exact starting spot price p_YES and Gaussian pool USD value V(p)=L_eff·φ(Φ⁻¹(p)).",
    impliedDistributionBins,
    monotonicityViolation,
    coherenceStatus,
    poolComparisons,
  };
}

/**
 * Single shared Phoenix IOC limit-price bound formula used identically by BOTH
 * `buildAtomicBlendPlan` (decision) and `/api/atomic-blend/prepare` (execution).
 * Honors exact user slippage in [10, 2000] bps (0.10% to 20.00%).
 */
export function computeAtomicLimitPriceUsd(refPrice, phoenixSide, slippageBps = 100) {
  const ref = Number(refPrice);
  if (!Number.isFinite(ref) || ref <= 0) return null;
  const slipFrac = Math.max(0.001, Math.min(0.20, Number(slippageBps || 100) / 10_000));
  return round6(phoenixSide === 1 ? ref * (1 - slipFrac) : ref * (1 + slipFrac));
}

/**
 * Module A metadata: compute exact Phoenix Reduce-Only IOC Trim + PREDICT Cover parameters
 * for 1-transaction atomic execution on Solana Mainnet (`EtrnLzgb...` + `GV1FMGHR...`).
 */
export function buildAtomicBlendPlan({ trader, orderbook, chosenEval, autoBestEval, slippageBps = 100 }) {
  if (!trader || trader.side === "FLAT" || !(trader.qtyBase > 0)) {
    return { available: false, reason: "No active Phoenix SOL position to trim." };
  }
  const srcEval = autoBestEval || chosenEval;
  const dec = srcEval?.dec;
  const mkt = srcEval?.mkt;
  if (!dec || !mkt) return { available: false, reason: "Missing ladder evaluation." };

  const rec = dec.recommendedStrategy;
  const bld = dec.strategies?.blend;
  const cov = dec.strategies?.cover;
  const isRecommendedBlend = dec.verdict === "TRIM_AND_COVER_BLEND" && rec?.trimLots > 0 && rec?.coverSpendMusdc > 0;

  const baseLotsDecimals = trader.baseLotsDecimals ?? 2;
  const baseLotsDiv = 10 ** baseLotsDecimals;
  const totalLots = Math.abs(trader.basePositionLots);
  const trimLots = isRecommendedBlend
    ? rec.trimLots
    : bld?.trimLots > 0
      ? bld.trimLots
      : Math.max(1, Math.min(totalLots, Math.round(totalLots * 0.15)));

  const coverSpendUsdc = isRecommendedBlend
    ? rec.coverSpendMusdc
    : bld?.coverSpendMusdc > 0
      ? bld.coverSpendMusdc
      : cov?.coverSpendMusdc > 0
        ? Math.min(cov.coverSpendMusdc, 2)
        : 1;

  const phoenixSide = trader.side === "LONG" ? 1 : 0; // 1=Ask sells LONG, 0=Bid covers SHORT
  const phoenixSideLabel = phoenixSide === 1 ? "ASK (Sell / Reduce LONG)" : "BID (Buy / Reduce SHORT)";
  const refPrice =
    phoenixSide === 1
      ? (orderbook?.topBid ?? orderbook?.bids?.[0]?.[0] ?? null)
      : (orderbook?.topAsk ?? orderbook?.asks?.[0]?.[0] ?? null);
  const limitPriceUsd = computeAtomicLimitPriceUsd(refPrice, phoenixSide, slippageBps);

  const blendEligible = Boolean(isRecommendedBlend || bld?.eligible);
  const modeledWorstCaseLossUsd = isRecommendedBlend ? rec.worstCaseLossUsd : (bld?.worstCaseLossUsd ?? null);

  return {
    available: Boolean(limitPriceUsd && trimLots >= 1 && trimLots <= totalLots),
    eligible: blendEligible,
    modeledWorstCaseLossUsd,
    isRecommendedVerdict: isRecommendedBlend,
    verdict: dec.verdict,
    phoenixSymbol: "SOL",
    subaccountIndex: trader.subaccountIndex ?? 0,
    positionSide: trader.side,
    currentBaseLots: totalLots,
    currentQtyBase: trader.qtyBase,
    phoenixSide,
    phoenixSideLabel,
    trimBaseLots: trimLots,
    trimQtyBase: round6(trimLots / baseLotsDiv),
    postTrimBaseLots: Math.max(0, totalLots - trimLots),
    postTrimQtyBase: round6(Math.max(0, totalLots - trimLots) / baseLotsDiv),
    refBookPriceUsd: refPrice ?? null,
    limitPriceUsd,
    slippageBps,
    coverMarketPda: mkt.marketPda,
    coverStrikeUsd: mkt.strikeUsd,
    coverDirection: dec.baseline.coverDirection,
    coverSpendUsdc: round6(Math.min(200, Math.max(0.01, coverSpendUsdc))),
  };
}
