import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { capitalPhi as sdkCapitalPhi, i80f48ToNumber as sdkI80, phi as sdkPhi } from "@pm-amm/sdk/math";
import {
  MARKET_DISCRIMINATOR,
  buildPmAmmSizeCurve,
  capitalPhi,
  decodeMarketAccount,
  encodeBase58,
  i80f48ToNumber,
  marketState,
  minOutput,
  phi,
  quoteSwap,
} from "../src/pm-amm-core.mjs";
import {
  buildScenarioGrid,
  buildSharedLadderBounds,
  computeAtomicLimitPriceUsd,
  computePmAmmQuantEdge,
  doesCoverTrigger,
  evaluateDecision,
  evaluateLadderDecision,
  parsePhoenixAvgoTrader,
  parsePhoenixTrader,
  walkOrderbookTrim,
} from "../src/decision-engine.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const step0 = JSON.parse(fs.readFileSync(path.join(ROOT, "proof", "step0_snapshot.json"), "utf8"));

/** Build a synthetic on-chain Market struct with realistic I80F48 reserves for unit tests. */
function makePoolSnapshot({ nowTs, endTs, depositUsdc = 150, priceYes = 0.38 }) {
  const scale48 = 2 ** 48;
  const dt = Math.max(endTs - nowTs, 1);
  // pm-AMM at price p = Phi(u): x = L*(u*Phi(u)+phi(u)-u), y = L*(u*Phi(u)+phi(u)), poolValue = L*phi(u)
  // Solve u for target priceYes by bisection
  let lo = -4, hi = 4;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (capitalPhi(mid) < priceYes) lo = mid;
    else hi = mid;
  }
  const u = (lo + hi) / 2;
  const lEff = (depositUsdc * 1e6) / phi(u);
  const lZero = lEff / Math.sqrt(dt);
  const b = u * capitalPhi(u) + phi(u);
  const x = lEff * (b - u);
  const y = lEff * b;
  const toI80 = (v) => BigInt(Math.round(v * scale48));
  return {
    endTs,
    lastAccrualTs: nowTs - 1800, // 30m ago to verify accrual scaling
    lZero: toI80(lZero),
    reserveYes: toI80(x * Math.sqrt((endTs - (nowTs - 1800)) / dt)),
    reserveNo: toI80(y * Math.sqrt((endTs - (nowTs - 1800)) / dt)),
    resolved: false,
    winningSide: 0,
  };
}

test("pm-amm-core matches @pm-amm/sdk/math exactly for phi, capitalPhi, i80f48ToNumber", () => {
  for (const z of [-6, -2.5, -0.75, 0, 0.35, 1.8, 5.5]) {
    assert.ok(Math.abs(phi(z) - sdkPhi(z)) < 1e-12, `phi mismatch at ${z}`);
    assert.ok(Math.abs(capitalPhi(z) - sdkCapitalPhi(z)) < 1e-12, `capitalPhi mismatch at ${z}`);
  }
  for (const raw of [0n, 1n << 48n, (123456789n << 48n) + 12345678901234n]) {
    assert.equal(i80f48ToNumber(raw), sdkI80(raw));
  }
});

test("pm-amm-core quoteSwap follows pm-amm-helpers.ts units: avgPrice=out/amountIn, pricePerShare=amountIn/out", () => {
  const nowTs = 1796706000;
  const pool = makePoolSnapshot({ nowTs, endTs: nowTs + 86400, depositUsdc: 200, priceYes: 0.4 });
  const st = marketState(pool, nowTs);
  assert.ok(Math.abs(st.priceYes - 0.4) < 1e-4, `expected ~0.40, got ${st.priceYes}`);

  const q = quoteSwap(pool, "usdcToYes", 10_000_000, nowTs, 100);
  assert.equal(q.feeRaw, 200_000); // 2% of 10 mUSDC
  assert.ok(q.outRaw > 10_000_000, "buying ~40c YES with 10 mUSDC yields >10 shares");
  assert.equal(q.avgPrice, q.outRaw / q.amountInRaw);
  assert.ok(Math.abs(q.pricePerShare - q.amountInRaw / q.outRaw) < 1e-12);
  assert.equal(q.minOutputRaw, minOutput(q, 100));
  assert.ok(q.maxPricePerShare > q.pricePerShare, "conservative cap must exceed expected fill price");

  const curve = buildPmAmmSizeCurve(pool, "usdcToYes", [1, 10, 50], nowTs, 100);
  assert.equal(curve.tradable, true);
  assert.equal(curve.quotes.length, 3);
  assert.ok(
    curve.quotes[0].pricePerShare < curve.quotes[1].pricePerShare &&
      curve.quotes[1].pricePerShare < curve.quotes[2].pricePerShare,
    "larger buy sizes must have strictly worse pricePerShare due to AMM impact",
  );
});

test("walkOrderbookTrim sweeps bids for LONG, asks for SHORT, applies 3.5 bps fee, keeps unfilled remainder", () => {
  const { bids, asks } = step0.phoenixAvgo.orderbook;
  const S0 = (bids[0][0] + asks[0][0]) / 2;

  const trimLong = walkOrderbookTrim({ side: "LONG", trimQty: 10, bids, asks, takerFeeRate: 0.00035, S0 });
  assert.equal(trimLong.bookSide, "bids");
  assert.equal(trimLong.filledQty, 10);
  assert.equal(trimLong.unfilledQty, 0);
  assert.ok(trimLong.levelsConsumed >= 3, "10 AVGO must walk >=3 bid levels (top bid is 0.97)");
  assert.ok(trimLong.vwap < bids[0][0], "VWAP selling 10 AVGO into bids must be below top bid");
  assert.ok(Math.abs(trimLong.feeUsd - trimLong.notionalUsd * 0.00035) < 1e-5);
  assert.ok(trimLong.realizedPnlVsS0Usd < 0, "crossing spread from S0 incurs negative realized slippage");

  const trimShort = walkOrderbookTrim({ side: "SHORT", trimQty: 10, bids, asks, takerFeeRate: 0.00035, S0 });
  assert.equal(trimShort.bookSide, "asks");
  assert.equal(trimShort.filledQty, 10);
  assert.ok(trimShort.vwap > asks[0][0], "VWAP buying 10 AVGO from asks must be above top ask");
  assert.ok(Math.abs(trimShort.feeUsd - trimShort.notionalUsd * 0.00035) < 1e-5);
  assert.ok(trimShort.realizedPnlVsS0Usd < 0, "buying asks above S0 incurs negative realized slippage");

  // Book exhaustion test: request more than entire book depth
  const totalBidDepth = bids.reduce((a, [, q]) => a + q, 0);
  const huge = walkOrderbookTrim({ side: "LONG", trimQty: totalBidDepth + 50, bids, asks, takerFeeRate: 0.00035, S0 });
  assert.equal(huge.exhaustedBook, true);
  assert.ok(Math.abs(huge.filledQty - totalBidDepth) < 1e-3);
  assert.ok(Math.abs(huge.unfilledQty - 50) < 1e-3);
});

test("parsePhoenixAvgoTrader stops recommendations for closed/zero AVGO wallets and never guesses missing liquidation", () => {
  const avgoConfig = step0.phoenixAvgo.config;
  const ob = step0.phoenixAvgo.orderbook;
  const nowTs = 1796706000;
  const pool = makePoolSnapshot({ nowTs, endTs: nowTs + 86400, depositUsdc: 200, priceYes: 0.35 });

  // Closed wallet (0 AVGO)
  const closedRaw = {
    authority: "9neW5s72WUe4CvJH48eiB6FSwnJihFXJcvoH5inXjAxf",
    slot: 478866150,
    snapshot: { capabilities: { state: "cold" }, takerFeeOverrideMultiplier: 0.9, subaccounts: [{ subaccountIndex: 0, positions: [], margin: { positions: {} } }] },
  };
  const parsedClosed = parsePhoenixAvgoTrader(closedRaw, avgoConfig);
  assert.equal(parsedClosed.side, "FLAT");
  assert.equal(parsedClosed.qtyAvgo, 0);

  const resClosed = evaluateDecision({
    trader: parsedClosed,
    orderbook: ob,
    pmMarket: pool,
    nowTs,
    strike: 325,
    maxAcceptableLossUsd: 5,
    minExposureRatio: 0.5,
  });
  assert.equal(resClosed.status, "NO_ACTIVE_POSITION");
  assert.equal(resClosed.verdict, "NO_RECOMMENDATION");

  // Wallet with liquidationPrice = -1 must return null (UNKNOWN_CROSS_MARGIN)
  const longNoLiqRaw = {
    authority: "BJsbrDPdpxvzP35TYJ7gmrcumqxVSqwDeEb4Gg3aV4Ax",
    slot: 478866149,
    snapshot: {
      capabilities: { state: "cold" },
      takerFeeOverrideMultiplier: 0,
      subaccounts: [
        {
          subaccountIndex: 0,
          positions: [{ symbol: "AVGO", basePositionLots: "12", entryPriceUsd: "313.84" }],
          margin: {
            effectiveCollateral: { ui: "77.126536" },
            riskState: "healthy",
            positions: {
              AVGO: {
                positionValue: { ui: "3.766080" },
                liquidationPrice: { value: -1, decimals: 0, ui: "-1" },
              },
            },
          },
        },
      ],
    },
  };
  const parsedLong = parsePhoenixAvgoTrader(longNoLiqRaw, avgoConfig);
  assert.equal(parsedLong.side, "LONG");
  assert.equal(parsedLong.qtyAvgo, 0.012);
  assert.equal(parsedLong.activePosition.liquidationPriceUsd, null);
  assert.equal(parsedLong.activePosition.liquidationStatus, "UNKNOWN_CROSS_MARGIN");
});

test("Real live SHORT AVGO wallet: changing maxAcceptableLossUsd flips Hold -> Trim -> Blend -> None, and Pin Risk blocks pure Cover", () => {
  const avgoConfig = step0.phoenixAvgo.config;
  const ob = step0.phoenixAvgo.orderbook;
  const liveShortSnap = step0.traderSnapshots.find((t) => t.address === "DuyJffWSmNtaauW2UDiULLUeT1J57UQWphUoZCwvvDdm");
  assert.ok(liveShortSnap && liveShortSnap.avgoSubs.length > 0);
  const sub0 = liveShortSnap.avgoSubs[0];
  assert.equal(sub0.side, "SHORT");
  assert.equal(sub0.basePositionLots, -10);

  const trader = {
    authority: liveShortSnap.address,
    slot: liveShortSnap.slot,
    accountState: liveShortSnap.accountState,
    baseLotsDecimals: avgoConfig.baseLotsDecimals,
    baseTakerFee: avgoConfig.takerFee,
    walletTakerFeeOverrideMultiplier: liveShortSnap.takerFeeOverrideMultiplier,
    effectiveWalletTakerFee: 0,
    feeDisclosure: "Base 3.5 bps applied conservatively.",
    subaccountCount: liveShortSnap.subaccountCount,
    avgoSubaccounts: liveShortSnap.avgoSubs,
    activePosition: { ...sub0, derivedMarkUsd: 313.84, liquidationStatus: "REPORTED_BY_PHOENIX" },
    side: "SHORT",
    basePositionLots: -10,
    qtyAvgo: 0.01,
    subaccountIndex: 0,
  };

  const nowTs = 1796706000;
  const pool = makePoolSnapshot({ nowTs, endTs: nowTs + 86400, depositUsdc: 150, priceYes: 0.35 });
  const strike = 325.0; // +3.56% above 313.84

  // Case A: Loose loss limit ($1.00) -> HOLD passes
  const decHold = evaluateDecision({
    trader, orderbook: ob, pmMarket: pool, nowTs, strike,
    maxAcceptableLossUsd: 1.0, minExposureRatio: 0.5,
  });
  assert.equal(decHold.verdict, "HOLD");
  assert.equal(decHold.blendHasMeasurableAdvantage, false);

  // Case B: Tight loss limit ($0.24) + minExposure 60% (>= 6 lots = 0.006 AVGO):
  // - Hold loses ~$0.471 at far_adverse (360.92) -> FAIL
  // - Pure Trim keeping 6 lots loses 0.006 * 47.08 = $0.282 > $0.24 -> FAIL (must cut to 5 lots < 60%)
  // - Pure Cover keeping 10 lots needs >=0.23 net payout -> ~0.40 YES shares costing ~$0.15, pushing Pin Risk ($0.1115 + $0.15 = $0.2615 > $0.24) -> FAIL!
  // - Trim + Cover Blend (e.g. Trim 3-4 lots + small YES Cover) passes BOTH!
  const decBlend = evaluateDecision({
    trader, orderbook: ob, pmMarket: pool, nowTs, strike,
    maxAcceptableLossUsd: 0.24, minExposureRatio: 0.6,
  });
  assert.equal(decBlend.strategies.hold.eligible, false);
  assert.equal(decBlend.strategies.trim.eligible, false);
  assert.equal(decBlend.strategies.cover.eligible, false);
  assert.match(decBlend.strategies.cover.blockingReason, /Pin-Risk Cliff/i);
  assert.equal(decBlend.blendHasMeasurableAdvantage, true);
  assert.equal(decBlend.verdict, "TRIM_AND_COVER_BLEND");
  assert.ok(decBlend.strategies.blend.worstCaseLossUsd <= 0.24 + 1e-9);
  assert.ok(decBlend.strategies.blend.remainingExposureRatio >= 0.6 - 1e-9);

  // Case C: Ultra-tight loss limit ($0.05) + minExposure 80% -> NO_ELIGIBLE_STRATEGY
  const decNone = evaluateDecision({
    trader, orderbook: ob, pmMarket: pool, nowTs, strike,
    maxAcceptableLossUsd: 0.05, minExposureRatio: 0.8,
  });
  assert.equal(decNone.verdict, "NO_ELIGIBLE_STRATEGY");

  // Verify Touch & Revert scenario pays 0 on Cover
  const touchRow = decBlend.strategies.blend.scenarios.find((s) => s.id === "touch_and_revert");
  assert.equal(touchRow.coverTriggers, false);
  assert.equal(touchRow.coverPayoutMusdc, 0);
  assert.ok(touchRow.intradayTouchPrice > strike);
});

test("Symmetric LONG case with downside strike K < S0 has exact pin risk at K and pays NO at K - 1 tick", () => {
  const ob = step0.phoenixAvgo.orderbook;
  const nowTs = 1796706000;
  const pool = makePoolSnapshot({ nowTs, endTs: nowTs + 86400, depositUsdc: 200, priceYes: 0.65 }); // NO ~0.35
  const S0 = 313.84;
  const strike = 300.0;

  const grid = buildScenarioGrid({ S0, strike, side: "LONG", tickSizeUsd: 0.01 });
  const pin = grid.find((s) => s.id === "pin_risk");
  const boundary = grid.find((s) => s.id === "payout_boundary");
  assert.equal(pin.price, 300.0);
  assert.equal(boundary.price, 299.99);

  const trader = {
    authority: "BJsbrDPdpxvzP35TYJ7gmrcumqxVSqwDeEb4Gg3aV4Ax",
    slot: 478866149,
    baseLotsDecimals: 3,
    baseTakerFee: 0.00035,
    walletTakerFeeOverrideMultiplier: 0,
    effectiveWalletTakerFee: 0,
    feeDisclosure: "Base 3.5 bps applied.",
    activePosition: { derivedMarkUsd: S0, liquidationPriceUsd: null, liquidationStatus: "UNKNOWN_CROSS_MARGIN" },
    side: "LONG",
    basePositionLots: 12,
    qtyAvgo: 0.012,
    subaccountIndex: 0,
  };

  const dec = evaluateDecision({
    trader, orderbook: ob, pmMarket: pool, nowTs, strike,
    maxAcceptableLossUsd: 0.30, minExposureRatio: 0.6,
  });
  assert.equal(dec.baseline.coverSide, "NO");
  assert.equal(dec.baseline.coverDirection, "usdcToNo");
  const coverPin = dec.strategies.cover.scenarios.find((s) => s.id === "pin_risk");
  const coverBoundary = dec.strategies.cover.scenarios.find((s) => s.id === "payout_boundary");
  assert.equal(coverPin.coverTriggers, false, "At exact K=300, YES wins so NO pays 0");
  assert.equal(coverBoundary.coverTriggers, true, "At K-$0.01=299.99, NO pays 1");
});

test("Codex Audit #1 regressions: 429-byte Market decode, 32-char zero pubkey, slippage bounds, explicit flat subaccount, exact S0/K boundaries", () => {
  // 1. 429-byte exact Market layout + zero pubkey -> exactly 32 ones
  const raw429 = new Uint8Array(429);
  raw429.set(MARKET_DISCRIMINATOR, 0);
  const decoded = decodeMarketAccount(raw429);
  assert.equal(decoded.group, "1".repeat(32));
  assert.equal(encodeBase58(new Uint8Array(32)), "1".repeat(32));

  // 2. Slippage bounds validation
  const nowTs = 1796706000;
  const pool = makePoolSnapshot({ nowTs, endTs: nowTs + 86400, depositUsdc: 200, priceYes: 0.4 });
  assert.throws(() => quoteSwap(pool, "usdcToYes", 1_000_000, nowTs, 10001), /Invalid slippageBps/);
  assert.throws(() => quoteSwap(pool, "usdcToYes", 1_000_000, nowTs, -1), /Invalid slippageBps/);
  assert.throws(() => minOutput({ outRaw: 1000 }, 10001), /Invalid slippageBps/);

  // 3. Explicit flat subaccount=1 does NOT fall back to active subaccount=0
  const avgoConfig = step0.phoenixAvgo.config;
  const rawTrader = {
    authority: "DuyJffWSmNtaauW2UDiULLUeT1J57UQWphUoZCwvvDdm",
    slot: 478866148,
    snapshot: {
      capabilities: { state: "cold" },
      takerFeeOverrideMultiplier: 0,
      subaccounts: [
        { subaccountIndex: 0, positions: [{ symbol: "AVGO", basePositionLots: "-10", entryPriceUsd: "314.04" }], margin: { positions: { AVGO: { positionValue: { ui: "-3.1384" } } } } },
        { subaccountIndex: 1, positions: [], margin: { positions: {} } },
      ],
    },
  };
  const sub1 = parsePhoenixAvgoTrader(rawTrader, avgoConfig, 1);
  assert.equal(sub1.side, "FLAT");
  assert.equal(sub1.qtyAvgo, 0);
  assert.equal(sub1.subaccountIndex, 1);

  // 4. Exact S0=313.844 has 0 flat loss; LONG K=300.004 pays 0 at pin_risk and touch_and_revert
  const grid = buildScenarioGrid({ S0: 313.844, strike: 300.004, side: "LONG" });
  assert.equal(grid.find((g) => g.id === "flat").price, 313.844);
  assert.equal(grid.find((g) => g.id === "pin_risk").price, 300.004);
  assert.ok(grid.find((g) => g.id === "payout_boundary").price < 300.004);
  const gridHighK = buildScenarioGrid({ S0: 313.84, strike: 350, side: "LONG" });
  assert.doesNotMatch(gridHighK.find((g) => g.id === "favorable").label, /\+10\.0%/);

  // 5. Thin book Blend diagnosis cites book depth exhaustion (not exposure floor)
  const obThin = { slot: 1, bids: [[313.8, 0.004]], asks: [[314.0, 0.004]] };
  const activeTrader = parsePhoenixAvgoTrader(rawTrader, avgoConfig, 0);
  const thinDec = evaluateDecision({
    trader: activeTrader,
    orderbook: obThin,
    pmMarket: pool,
    nowTs,
    strike: 325,
    maxAcceptableLossUsd: 0.24,
    minExposureRatio: 0.5,
  });
  assert.match(thinDec.strategies.trim.blockingReason, /lacks depth/i);
  assert.match(thinDec.disclosures.scenarioBoundNote, /scenario-bounded/i);
  assert.ok(typeof thinDec.coverQuoteDiagnostics.quotedCount === "number");

  // 6. marketState is idempotent when passed an already-computed MarketState
  const st1 = marketState(pool, nowTs);
  const st2 = marketState(st1, nowTs);
  assert.deepEqual(st2, st1);
});

test("Audit #4 regressions: strict gt (>) SOL above $K rule, invalid NaN/sub guards, and 5-strike Mainnet SOL ladder selector", () => {
  // 1. Strict > rule ("SOL above $60")
  assert.equal(doesCoverTrigger({ ST: 60.0, strike: 60, coverSide: "YES", comparison: "gt" }), false);
  assert.equal(doesCoverTrigger({ ST: 60.01, strike: 60, coverSide: "YES", comparison: "gt" }), true);
  assert.equal(doesCoverTrigger({ ST: 60.0, strike: 60, coverSide: "NO", comparison: "gt" }), true);
  assert.equal(doesCoverTrigger({ ST: 60.01, strike: 60, coverSide: "NO", comparison: "gt" }), false);

  const gtGridLong = buildScenarioGrid({ S0: 60.31, strike: 55, side: "LONG", tickSizeUsd: 0.01, comparison: "gt" });
  assert.equal(gtGridLong.find((s) => s.id === "pin_risk").price, 55.01);
  assert.equal(gtGridLong.find((s) => s.id === "payout_boundary").price, 55.0);
  assert.match(gtGridLong.find((s) => s.id === "touch_and_revert").note, /^Drops to /);

  // 2. Non-numeric subaccount throws instead of returning NaN
  const avgoConfig = step0.phoenixAvgo.config;
  assert.throws(() => parsePhoenixTrader({ authority: "abc", snapshot: { subaccounts: [] } }, avgoConfig, "abc", "AVGO"), /Invalid subaccount index/);

  // 3. Invalid NaN minExposureRatio or non-positive strike throws in evaluateDecision
  const nowTs = 1796706000;
  const pool = makePoolSnapshot({ nowTs, endTs: nowTs + 86400, depositUsdc: 5, priceYes: 0.47 });
  const solOb = { slot: 1, symbol: "SOL", bids: [[60.31, 19], [60.30, 50]], asks: [[60.32, 135]] };
  const solTrader = {
    symbol: "SOL",
    authority: "DuyJffWSmNtaauW2UDiULLUeT1J57UQWphUoZCwvvDdm",
    slot: 1,
    baseLotsDecimals: 2,
    baseTakerFee: 0.00035,
    feeDisclosure: "Base 3.5 bps.",
    activePosition: { derivedMarkUsd: 60.31, liquidationPriceUsd: null, liquidationStatus: "UNKNOWN_CROSS_MARGIN" },
    side: "LONG",
    basePositionLots: 2,
    qtyBase: 0.02,
    qtyAvgo: 0.02,
    subaccountIndex: 0,
  };
  assert.throws(
    () => evaluateDecision({ trader: solTrader, orderbook: solOb, pmMarket: pool, nowTs, strike: 60, maxAcceptableLossUsd: 0.1, minExposureRatio: NaN }),
    /Invalid minExposureRatio/,
  );
  assert.throws(
    () => evaluateDecision({ trader: solTrader, orderbook: solOb, pmMarket: pool, nowTs, strike: -100, maxAcceptableLossUsd: 0.1, minExposureRatio: 0.6 }),
    /Invalid strike/,
  );

  // 4. 5-Strike SOL Mainnet Ladder evaluates all 5 pools, picks 1 optimal strike, and gives explicit reasons for all 5
  const ladderSpecs = [
    { key: "sol_50", strikeUsd: 50, priceYes: 0.83, pda: "BVqzEraKMua8pgZd6N5GyaKEfu7cYPmM3hZ3Y9rpgWrf" },
    { key: "sol_55", strikeUsd: 55, priceYes: 0.66, pda: "Dvjv35BJP9eW7yiP9jpUstHkBkmXguAkos2tPkWbua1M" },
    { key: "sol_60", strikeUsd: 60, priceYes: 0.47, pda: "BcAXYCYHEFfCDRkgSEXcSCvuD63bgMhgH9r1CC1fDgeq" },
    { key: "sol_65", strikeUsd: 65, priceYes: 0.30, pda: "6nDYnfjqiLCUYXxrK1Cd8qX2Ed9aFurV9zWw6NkjTP7j" },
    { key: "sol_70", strikeUsd: 70, priceYes: 0.18, pda: "2hfWx3uYkDnPuWjwNuk4vG38ggoS2HzanS8YnPRqiKZj" },
  ].map((s) => {
    const raw = makePoolSnapshot({ nowTs, endTs: nowTs + 6 * 86400, depositUsdc: 5, priceYes: s.priceYes });
    const st = marketState(raw, nowTs);
    return {
      key: s.key,
      marketPda: s.pda,
      name: `SOL above $${s.strikeUsd} at 20:00 UTC on 15 Dec 2026?`,
      strikeUsd: s.strikeUsd,
      comparison: "gt",
      authority: "5tiDSgjjgi5nWKmxRbE5Rej138KD6RpNPhf2MQmgUH9N",
      spotPriceYes: st.priceYes,
      spotPriceNo: st.priceNo,
      lEffUi: Math.round((st.lEff / 1e6) * 100) / 100,
      vaultUsdcUi: 5,
      tradable: true,
      liveStatus: "OPEN_TRADABLE",
      _state: st,
    };
  });

  const ladderRes = evaluateLadderDecision({
    trader: solTrader,
    orderbook: solOb,
    ladderMarkets: ladderSpecs,
    nowTs,
    maxAcceptableLossUsd: 0.12,
    minExposureRatio: 0.6,
    slippageBps: 100,
  });
  assert.equal(ladderRes.decision.status, "OK");
  assert.equal(ladderRes.decision.unitCluster, "mainnet-beta");
  assert.equal(ladderRes.decision.coverUnit, "USDC");
  assert.equal(ladderRes.decision.ladderComparison.length, 5);
  assert.equal(ladderRes.decision.ladderComparison.filter((r) => r.selected).length, 1);
  assert.ok(ladderRes.decision.ladderComparison.every((r) => typeof r.reason === "string" && r.reason.length > 10));

  // 5. Round-2 P0 regression: shared ladder scenario bounds keep HOLD & TRIM 100% invariant across all 5 strikes,
  //    and loose maxLoss=100 returns autoBest=null (no fake BEST STRIKE badge when HOLD wins everywhere!)
  const bounds = buildSharedLadderBounds({ S0: 60.31, strikes: [50, 55, 60, 65, 70], side: "LONG", tickSizeUsd: 0.01, comparison: "gt" });
  assert.equal(bounds.favPrice, 70.1);
  assert.equal(bounds.farAdversePrice, 46);
  const loose50 = evaluateLadderDecision({
    trader: solTrader,
    orderbook: solOb,
    ladderMarkets: ladderSpecs,
    preferredMarketPda: ladderSpecs[0].marketPda,
    nowTs,
    maxAcceptableLossUsd: 100,
    minExposureRatio: 0.6,
    slippageBps: 100,
  });
  const loose70 = evaluateLadderDecision({
    trader: solTrader,
    orderbook: solOb,
    ladderMarkets: ladderSpecs,
    preferredMarketPda: ladderSpecs[4].marketPda,
    nowTs,
    maxAcceptableLossUsd: 100,
    minExposureRatio: 0.6,
    slippageBps: 100,
  });
  assert.equal(loose50.decision.verdict, "HOLD");
  assert.equal(loose70.decision.verdict, "HOLD");
  assert.equal(loose50.decision.autoBestStrikeUsd, null);
  assert.equal(loose70.decision.autoBestStrikeUsd, null);
  assert.equal(loose50.decision.strategies.hold.favorablePnl, loose70.decision.strategies.hold.favorablePnl);
  assert.equal(loose50.decision.strategies.hold.worstCaseLossUsd, loose70.decision.strategies.hold.worstCaseLossUsd);
  assert.equal(loose50.decision.strategies.trim.favorablePnl, loose70.decision.strategies.trim.favorablePnl);
  assert.equal(loose50.decision.strategies.trim.worstCaseLossUsd, loose70.decision.strategies.trim.worstCaseLossUsd);
  assert.ok(loose50.decision.ladderComparison.every((r) => r.autoBest === false));

  // 6. Round-2 P1 regression: closed/resolved pool ($70) is NEVER selected as autoBest or inspected by default
  const withResolved70 = ladderSpecs.map((m, idx) =>
    idx === 4
      ? { ...m, tradable: false, liveStatus: "RESOLVED_YES", _state: { ...m._state, resolved: true, winner: "yes" } }
      : m,
  );
  const tightRes = evaluateLadderDecision({
    trader: solTrader,
    orderbook: solOb,
    ladderMarkets: withResolved70,
    nowTs,
    maxAcceptableLossUsd: 0.01,
    minExposureRatio: 0.9,
    slippageBps: 100,
  });
  assert.equal(tightRes.decision.autoBestStrikeUsd, null);
  assert.notEqual(tightRes.selectedMarket.strikeUsd, 70);
  const row70 = tightRes.decision.ladderComparison.find((r) => r.strikeUsd === 70);
  assert.equal(row70.autoBest, false);
  assert.match(row70.reason, /not tradable/i);

  // 7. Round-2 P1 regression: nonexistent subaccount returns SUBACCOUNT_NOT_FOUND (distinct from FLAT)
  const missingSubTrader = parsePhoenixTrader(
    { authority: "DuyJffWSmNtaauW2UDiULLUeT1J57UQWphUoZCwvvDdm", slot: 1, snapshot: { subaccounts: [{ subaccountIndex: 0, positions: [], margin: {} }] } },
    { symbol: "SOL", baseLotsDecimals: 2, takerFee: 0.00035 },
    99999,
    "SOL",
  );
  assert.equal(missingSubTrader.subaccountExists, false);
  assert.equal(missingSubTrader.positionState, "SUBACCOUNT_NOT_FOUND");
  const missingSubDec = evaluateDecision({
    trader: missingSubTrader,
    orderbook: solOb,
    pmMarket: pool,
    nowTs,
    strike: 60,
    comparison: "gt",
    maxAcceptableLossUsd: 1,
    minExposureRatio: 0.6,
  });
  assert.equal(missingSubDec.status, "SUBACCOUNT_NOT_FOUND");
  assert.equal(missingSubDec.verdict, "NO_RECOMMENDATION");

  // 8. Round-3 regression: equidistant strikes ($55 & $65 at S0=$60) tied on metrics never falsely claim "closer to S0"
  const eqOb = { slot: 2, symbol: "SOL", bids: [[60.0, 50]], asks: [[60.0, 50]] };
  const eqTrader = {
    ...solTrader,
    activePosition: { derivedMarkUsd: 60.0, liquidationPriceUsd: null, liquidationStatus: "UNKNOWN_CROSS_MARGIN" },
    basePositionLots: 5,
    qtyBase: 0.05,
    qtyAvgo: 0.05,
  };
  // Identical pool prices & deep liquidity on two equidistant strikes $55 and $65 so metrics tie cleanly when Cover wins
  const eqPool55 = marketState(makePoolSnapshot({ nowTs, endTs: nowTs + 6 * 86400, depositUsdc: 500, priceYes: 0.5 }), nowTs);
  const eqPool65 = marketState(makePoolSnapshot({ nowTs, endTs: nowTs + 6 * 86400, depositUsdc: 500, priceYes: 0.5 }), nowTs);
  const eqLadder = [
    { key: "sol_55", marketPda: "Dvjv35BJP9eW7yiP9jpUstHkBkmXguAkos2tPkWbua1M", name: "SOL > $55", strikeUsd: 55, comparison: "gt", authority: "5tiDSgjjgi5nWKmxRbE5Rej138KD6RpNPhf2MQmgUH9N", spotPriceYes: eqPool55.priceYes, spotPriceNo: eqPool55.priceNo, lEffUi: 500, vaultUsdcUi: 500, tradable: true, liveStatus: "OPEN_TRADABLE", _state: eqPool55 },
    { key: "sol_65", marketPda: "6nDYnfjqiLCUYXxrK1Cd8qX2Ed9aFurV9zWw6NkjTP7j", name: "SOL > $65", strikeUsd: 65, comparison: "gt", authority: "5tiDSgjjgi5nWKmxRbE5Rej138KD6RpNPhf2MQmgUH9N", spotPriceYes: eqPool65.priceYes, spotPriceNo: eqPool65.priceNo, lEffUi: 500, vaultUsdcUi: 500, tradable: true, liveStatus: "OPEN_TRADABLE", _state: eqPool65 },
  ];
  const eqRes = evaluateLadderDecision({
    trader: eqTrader,
    orderbook: eqOb,
    ladderMarkets: eqLadder,
    nowTs,
    maxAcceptableLossUsd: 0.45,
    minExposureRatio: 0.8,
    slippageBps: 100,
  });
  for (const row of eqRes.decision.ladderComparison) {
    assert.doesNotMatch(row.reason, /closer to S0/i, "Equidistant strikes ($55 vs $65 at S0=$60) must never say 'closer to S0'");
  }
});

test("V2 Module B & C: 2-Strike Convex Ladder search (10 pairs), live pm-AMM vs CPMM comparison, and monotonicity coherence flag", () => {
  const nowTs = 1796706000;
  const solOb = { slot: 10, symbol: "SOL", bids: [[60.4, 50], [60.35, 100]], asks: [[60.42, 100]] };
  const solTrader = {
    symbol: "SOL",
    authority: "96GLv8FHdDH1UbkkqBwwqMi3j5duydiRZLr9WkmTPDEZ",
    slot: 10,
    baseLotsDecimals: 2,
    baseTakerFee: 0.00035,
    feeDisclosure: "Base 3.5 bps.",
    activePosition: { derivedMarkUsd: 60.4, liquidationPriceUsd: null, liquidationStatus: "UNKNOWN_CROSS_MARGIN" },
    side: "LONG",
    basePositionLots: 83,
    qtyBase: 0.83,
    qtyAvgo: 0.83,
    subaccountIndex: 0,
  };
  const ladderSpecs = [
    { key: "sol_50", strikeUsd: 50, priceYes: 0.83, dep: 5, pda: "BVqzEraKMua8pgZd6N5GyaKEfu7cYPmM3hZ3Y9rpgWrf" },
    { key: "sol_55", strikeUsd: 55, priceYes: 0.63, dep: 45, pda: "Dvjv35BJP9eW7yiP9jpUstHkBkmXguAkos2tPkWbua1M" },
    { key: "sol_60", strikeUsd: 60, priceYes: 0.47, dep: 11, pda: "BcAXYCYHEFfCDRkgSEXcSCvuD63bgMhgH9r1CC1fDgeq" },
    { key: "sol_65", strikeUsd: 65, priceYes: 0.30, dep: 7, pda: "6nDYnfjqiLCUYXxrK1Cd8qX2Ed9aFurV9zWw6NkjTP7j" },
    { key: "sol_70", strikeUsd: 70, priceYes: 0.18, dep: 5, pda: "2hfWx3uYkDnPuWjwNuk4vG38ggoS2HzanS8YnPRqiKZj" },
  ].map((s) => {
    const raw = makePoolSnapshot({ nowTs, endTs: nowTs + 6 * 86400, depositUsdc: s.dep, priceYes: s.priceYes });
    const st = marketState(raw, nowTs);
    return {
      key: s.key,
      marketPda: s.pda,
      name: `SOL above $${s.strikeUsd}`,
      strikeUsd: s.strikeUsd,
      comparison: "gt",
      authority: "5tiDSgjjgi5nWKmxRbE5Rej138KD6RpNPhf2MQmgUH9N",
      spotPriceYes: st.priceYes,
      spotPriceNo: st.priceNo,
      lEffUi: st.lEff / 1e6,
      vaultUsdcUi: s.dep,
      tradable: true,
      liveStatus: "OPEN_TRADABLE",
      _state: st,
    };
  });

  const res = evaluateLadderDecision({
    trader: solTrader,
    orderbook: solOb,
    ladderMarkets: ladderSpecs,
    nowTs,
    maxAcceptableLossUsd: 5.0,
    minExposureRatio: 0.6,
    slippageBps: 200,
  });

  // Module B assertions
  const ts = res.decision.twoStrikeLadder;
  assert.equal(ts.available, true);
  assert.equal(ts.pairsTested, 10);
  assert.equal(ts.bestCandidate.legs.length, 2);
  assert.notEqual(ts.bestCandidate.legs[0].marketPda, ts.bestCandidate.legs[1].marketPda);
  assert.ok(ts.bestCandidate.totalMinOutputShares > 0);
  assert.ok(ts.equalBudgetComparison !== null);

  // Module C assertions (6 bins summing to 100%, coherent, 5 pool comparisons)
  const qe = res.decision.pmAmmQuantEdge;
  assert.equal(qe.impliedDistributionBins.length, 6);
  const sumPct = qe.impliedDistributionBins.reduce((s, b) => s + b.probPct, 0);
  assert.ok(Math.abs(sumPct - 100) < 1e-4, `Expected bins to sum to 100%, got ${sumPct}`);
  assert.equal(qe.monotonicityViolation, false);
  assert.equal(qe.poolComparisons.length, 5);
  assert.ok(qe.poolComparisons.every((p) => p.pmAmmOutShares > 0 && p.cpmmOutShares > 0));

  // Module A plan assertions
  const ap = res.decision.atomicBlendPlan;
  assert.equal(ap.available, true);
  assert.equal(ap.phoenixSide, 1); // ASK reduces LONG
  assert.equal(ap.currentBaseLots, 83);
  assert.ok(ap.trimBaseLots >= 1 && ap.trimBaseLots <= 83);

  // Inverted probability ladder MUST trigger monotonicityViolation === true
  const invertedSpecs = ladderSpecs.map((m) => {
    if (m.strikeUsd !== 65) return m;
    const rawInv = makePoolSnapshot({ nowTs, endTs: nowTs + 6 * 86400, depositUsdc: 7, priceYes: 0.55 }); // > $60's 0.47!
    return { ...m, _state: marketState(rawInv, nowTs) };
  });
  const invRes = evaluateLadderDecision({
    trader: solTrader,
    orderbook: solOb,
    ladderMarkets: invertedSpecs,
    nowTs,
    maxAcceptableLossUsd: 5.0,
    minExposureRatio: 0.6,
  });
  assert.equal(invRes.decision.pmAmmQuantEdge.monotonicityViolation, true);
  assert.match(invRes.decision.pmAmmQuantEdge.coherenceStatus, /MONOTONICITY_VIOLATION_DETECTED/i);
  assert.doesNotMatch(invRes.decision.pmAmmQuantEdge.coherenceStatus, /ARB/i);

  // Audit V2 P0 + P1 regressions:
  // 1. 2-strike worstCaseLossUsd MUST check EVERY strike boundary in sharedBounds.unionPrices (e.g. $55.01!)
  const p0Res = evaluateLadderDecision({
    trader: solTrader,
    orderbook: solOb,
    ladderMarkets: ladderSpecs,
    nowTs,
    maxAcceptableLossUsd: 6.49,
    minExposureRatio: 0.6,
    slippageBps: 100,
  });
  const bc = p0Res.decision.twoStrikeLadder.bestCandidate;
  // Manually recompute worst loss across EVERY union price for bestCandidate (must match worstCaseLossUsd!)
  const S0 = p0Res.decision.baseline.S0;
  let manualMinPnl = Infinity;
  for (const p of p0Res.decision.sharedLadderBounds.unionPrices) {
    const pay0 = p <= bc.legs[0].strikeUsd ? bc.legs[0].minOutputShares : 0;
    const pay1 = p <= bc.legs[1].strikeUsd ? bc.legs[1].minOutputShares : 0;
    const pnl = (p - S0) * solTrader.qtyBase - bc.totalSpendUsdc + pay0 + pay1;
    if (pnl < manualMinPnl) manualMinPnl = pnl;
  }
  const manualWorstLoss = Math.max(0, -manualMinPnl);
  assert.ok(
    bc.worstCaseLossUsd + 1e-4 >= manualWorstLoss,
    `2-strike worstCaseLossUsd (${bc.worstCaseLossUsd}) must include all unionPrices (manual ${manualWorstLoss})`,
  );
  if (p0Res.decision.twoStrikeLadder.recommended) {
    assert.ok(bc.worstCaseLossUsd <= 6.49 + 1e-6, "Recommended 2-strike must never breach maxAcceptableLossUsd");
  }

  // 2. Funding sign consistency: funding=+1 MUST reduce BOTH Hold favorablePnl AND 2-strike favorablePnl by $1
  const fund0 = evaluateLadderDecision({
    trader: solTrader,
    orderbook: solOb,
    ladderMarkets: ladderSpecs,
    nowTs,
    maxAcceptableLossUsd: 10,
    minExposureRatio: 0.6,
    fundingAssumptionUsd: 0,
  });
  const fund1 = evaluateLadderDecision({
    trader: solTrader,
    orderbook: solOb,
    ladderMarkets: ladderSpecs,
    nowTs,
    maxAcceptableLossUsd: 10,
    minExposureRatio: 0.6,
    fundingAssumptionUsd: 1,
  });
  assert.ok(
    fund1.decision.strategies.hold.favorablePnl < fund0.decision.strategies.hold.favorablePnl - 0.99,
    "funding=+1 must reduce Hold favorablePnl",
  );
  // Compare same pair/budget on funding=0 vs funding=1 via equalBudgetComparison or bestCandidate worst loss
  assert.ok(
    fund1.decision.twoStrikeLadder.bestCandidate.favorablePnl < fund0.decision.twoStrikeLadder.bestCandidate.favorablePnl - 0.5 ||
      fund1.decision.twoStrikeLadder.bestCandidate.worstCaseLossUsd > fund0.decision.twoStrikeLadder.bestCandidate.worstCaseLossUsd + 0.5,
    "funding=+1 must worsen 2-strike P&L consistently with Hold",
  );

  // 3. Market-only pmAmmQuantEdge MUST still be present even when trader is FLAT / SUBACCOUNT_NOT_FOUND
  const flatLadder = evaluateLadderDecision({
    trader: { ...solTrader, positionState: "SUBACCOUNT_NOT_FOUND", subaccountExists: false, side: "FLAT", basePositionLots: 0, qtyBase: 0, qtyAvgo: 0, activePosition: null },
    orderbook: solOb,
    ladderMarkets: ladderSpecs,
    nowTs,
    maxAcceptableLossUsd: 5,
    minExposureRatio: 0.6,
  });
  assert.equal(flatLadder.decision.status, "SUBACCOUNT_NOT_FOUND");
  assert.equal(flatLadder.decision.pmAmmQuantEdge.impliedDistributionBins.length, 6);
  assert.equal(flatLadder.decision.pmAmmQuantEdge.poolComparisons.length, 5);

  // 4. Codex Audit Round 2 P1 regression: exact one-sided right-hand limit K+ prevents sub-cent ($60.000001) cap breach!
  assert.equal(doesCoverTrigger({ ST: 60, strike: 60, coverSide: "NO", comparison: "gt", limitSide: 0 }), true);
  assert.equal(doesCoverTrigger({ ST: 60, strike: 60, coverSide: "NO", comparison: "gt", limitSide: 1 }), false);
  assert.equal(doesCoverTrigger({ ST: 60, strike: 60, coverSide: "YES", comparison: "gt", limitSide: 1 }), true);
  assert.equal(doesCoverTrigger({ ST: 60, strike: 60, coverSide: "YES", comparison: "gte", limitSide: 0 }), true);
  assert.equal(doesCoverTrigger({ ST: 60, strike: 60, coverSide: "YES", comparison: "gte", limitSide: -1 }), false);

  // Verify the 2-strike candidate's worstCaseLossUsd covers sub-cent ST = K + 1e-6 on every strike K
  const epsRes = evaluateLadderDecision({
    trader: solTrader,
    orderbook: solOb,
    ladderMarkets: ladderSpecs,
    nowTs,
    maxAcceptableLossUsd: 10,
    minExposureRatio: 0.6,
    slippageBps: 100,
  });
  const epsCand = epsRes.decision.twoStrikeLadder.bestCandidate;
  let manualSubCentWorst = 0;
  for (const k of [50, 55, 60, 65, 70]) {
    const pSub = k + 1e-6;
    const pay = epsCand.legs.reduce((acc, l) => acc + (pSub <= l.strikeUsd ? l.minOutputShares : 0), 0);
    const loss = Math.max(0, -((pSub - 60.31) * solTrader.qtyBase - epsCand.totalSpendUsdc + pay));
    if (loss > manualSubCentWorst) manualSubCentWorst = loss;
  }
  assert.ok(
    epsCand.worstCaseLossUsd + 1e-5 >= manualSubCentWorst,
    `Exact K+ limit worstCaseLossUsd (${epsCand.worstCaseLossUsd}) must dominate sub-cent ST=K+1e-6 loss (${manualSubCentWorst})`,
  );
  // Setting maxLoss strictly below exact K+ limit loss MUST mark ineligible
  const tightCap = Number((epsCand.worstCaseLossUsd - 0.002).toFixed(6));
  const tightRes = evaluateLadderDecision({
    trader: solTrader,
    orderbook: solOb,
    ladderMarkets: ladderSpecs,
    nowTs,
    maxAcceptableLossUsd: tightCap,
    minExposureRatio: 0.6,
    slippageBps: 100,
  });
  if (tightRes.decision.twoStrikeLadder.recommended) {
    assert.ok(
      tightRes.decision.twoStrikeLadder.bestCandidate.worstCaseLossUsd <= tightCap + 1e-9,
      "No sub-cent loophole may mark an over-cap 2-strike candidate eligible",
    );
  }

  // 5. Codex Audit Round 3 P1/P2 regressions:
  //    (a) 10 bps Phoenix limit price honored (no 50 bps floor!)
  assert.equal(computeAtomicLimitPriceUsd(100, 1, 10), 99.9);
  assert.equal(computeAtomicLimitPriceUsd(100, 0, 10), 100.1);
  //    (b) Tight $0.01 cap MUST mark atomicBlendPlan.eligible = false
  const pennyRes = evaluateLadderDecision({
    trader: solTrader,
    orderbook: solOb,
    ladderMarkets: ladderSpecs,
    nowTs,
    maxAcceptableLossUsd: 0.01,
    minExposureRatio: 0.6,
    slippageBps: 100,
  });
  assert.equal(pennyRes.decision.verdict, "NO_ELIGIBLE_STRATEGY");
  assert.equal(pennyRes.decision.atomicBlendPlan.eligible, false);
  //    (c) computePmAmmQuantEdge filters out expired/inactive pools from BOTH impliedDistributionBins AND poolComparisons
  const withExpired = ladderSpecs.map((m, idx) =>
    idx === 0 ? { ...m, tradable: false } : m,
  );
  const quantFiltered = computePmAmmQuantEdge({ ladderMarkets: withExpired, nowTs });
  assert.equal(quantFiltered.activePoolCount, 4);
  assert.equal(quantFiltered.impliedDistributionBins.length, 5);
  assert.equal(quantFiltered.poolComparisons.length, 4);
  assert.match(quantFiltered.coherenceStatus, /^PARTIAL_LADDER/);

  // 6. Longevity audit #12: 0 active pools MUST NOT claim COHERENT
  const allExpired = ladderSpecs.map((m) => ({ ...m, tradable: false }));
  const quantEmpty = computePmAmmQuantEdge({ ladderMarkets: allExpired, nowTs });
  assert.equal(quantEmpty.activePoolCount, 0);
  assert.match(quantEmpty.coherenceStatus, /^NO_ACTIVE_POOLS/);
  assert.equal(quantEmpty.monotonicityViolation, false);

  // Full 5 active coherent ladder returns COHERENT
  const quantFull = computePmAmmQuantEdge({ ladderMarkets: ladderSpecs, nowTs });
  assert.equal(quantFull.activePoolCount, 5);
  assert.match(quantFull.coherenceStatus, /^COHERENT/);
});
