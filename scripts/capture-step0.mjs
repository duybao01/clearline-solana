import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const envPath = path.join(ROOT, ".env");
const env = {};
if (fs.existsSync(envPath)) {
  for (const ln of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = ln.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim();
  }
}

const DEVNET_RPC = env.HELIUS_DEVNET_RPC || "https://api.devnet.solana.com";
const PHOENIX_API = "https://perp-api.phoenix.trade";
const DEPLOYER = "34juMmNUMbMYKCsD4rQgKXLYsn3jQtowfCoLCLfwFeWs";
const MUSDC_MINT = "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ";
const SAMPLE_WALLETS = [
  { label: "AVGO_ACTIVE_TRADER_1", address: "BdHBxJjFrR8Ra6wQfp3P5VyinXm7u2EcJ1CRwtN38BBA" },
  { label: "AVGO_ACTIVE_TRADER_2", address: "DuyJffWSmNtaauW2UDiULLUeT1J57UQWphUoZCwvvDdm" },
  { label: "AVGO_ACTIVE_TRADER_3", address: "BJsbrDPdpxvzP35TYJ7gmrcumqxVSqwDeEb4Gg3aV4Ax" },
  { label: "AVGO_CLOSED_TRADER", address: "9neW5s72WUe4CvJH48eiB6FSwnJihFXJcvoH5inXjAxf" },
  { label: "UNINITIALIZED_ZERO_WALLET", address: DEPLOYER },
];

async function getJson(url, opts = {}) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${url.split("?")[0]}`);
  return res.json();
}

async function rpc(method, params) {
  const d = await getJson(DEVNET_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (d.error) throw new Error(JSON.stringify(d.error));
  return d.result;
}

const nowMs = Date.now();
const [solBal, tokAccts, markets, orderbook, candles15m, candles1m] = await Promise.all([
  rpc("getBalance", [DEPLOYER, { commitment: "finalized" }]),
  rpc("getTokenAccountsByOwner", [DEPLOYER, { mint: MUSDC_MINT }, { encoding: "jsonParsed", commitment: "confirmed" }]),
  getJson(`${PHOENIX_API}/v1/view/exchange/markets`),
  getJson(`${PHOENIX_API}/v1/view/orderbook/AVGO`),
  getJson(`${PHOENIX_API}/v1/candles_v2/AVGO?timeframe=15m&from=${nowMs - 4 * 15 * 60_000}&to=${nowMs}&includePartial=true`),
  getJson(`${PHOENIX_API}/v1/candles_v2/AVGO?timeframe=1m&from=${nowMs - 10 * 60_000}&to=${nowMs}&includePartial=false`),
]);

const avgoMarket = markets.find((m) => m.symbol === "AVGO");
const baseLotsDiv = 10 ** (avgoMarket.baseLotsDecimals ?? 3);

const traderSnapshots = [];
for (const w of SAMPLE_WALLETS) {
  try {
    const raw = await getJson(`${PHOENIX_API}/v1/trader/state/${w.address}`);
    const snap = raw.snapshot || {};
    const subs = Array.isArray(snap.subaccounts) ? snap.subaccounts : [];
    const avgoSubs = [];
    for (const sub of subs) {
      const positions = Array.isArray(sub.positions) ? sub.positions : [];
      const avgoPos = positions.find((p) => p.symbol === "AVGO") || null;
      const avgoMargin = sub.margin?.positions?.AVGO || null;
      if (avgoPos || avgoMargin) {
        const lots = Number(avgoPos?.basePositionLots ?? 0);
        const liqRaw = avgoMargin?.liquidationPrice?.value;
        avgoSubs.push({
          subaccountIndex: sub.subaccountIndex,
          basePositionLots: lots,
          qtyAvgo: Number((Math.abs(lots) / baseLotsDiv).toFixed(avgoMarket.baseLotsDecimals ?? 3)),
          signedQtyAvgo: Number((lots / baseLotsDiv).toFixed(avgoMarket.baseLotsDecimals ?? 3)),
          side: lots > 0 ? "LONG" : lots < 0 ? "SHORT" : "FLAT",
          entryPriceUsd: avgoPos?.entryPriceUsd != null ? Number(avgoPos.entryPriceUsd) : null,
          entryPriceTicks: avgoPos?.entryPriceTicks != null ? Number(avgoPos.entryPriceTicks) : null,
          positionValueUsd: avgoMargin?.positionValue?.ui != null ? Number(avgoMargin.positionValue.ui) : null,
          initialMarginUsd: avgoMargin?.initialMargin?.ui != null ? Number(avgoMargin.initialMargin.ui) : null,
          maintenanceMarginUsd: avgoMargin?.maintenanceMargin?.ui != null ? Number(avgoMargin.maintenanceMargin.ui) : null,
          liquidationPriceUsd: liqRaw != null && Number(liqRaw) > 0 ? Number(avgoMargin.liquidationPrice.ui) : null,
          liquidationPriceRaw: avgoMargin?.liquidationPrice ?? null,
          effectiveCollateralUsd: sub.margin?.effectiveCollateral?.ui != null ? Number(sub.margin.effectiveCollateral.ui) : null,
          riskState: sub.margin?.riskState ?? null,
        });
      }
    }
    traderSnapshots.push({
      label: w.label,
      address: w.address,
      slot: raw.slot ?? null,
      accountState: snap.capabilities?.state ?? null,
      takerFeeOverrideMultiplier: snap.takerFeeOverrideMultiplier ?? 1,
      makerFeeOverrideMultiplier: snap.makerFeeOverrideMultiplier ?? 1,
      subaccountCount: subs.length,
      avgoSubs,
    });
  } catch (err) {
    traderSnapshots.push({ label: w.label, address: w.address, error: String(err.message || err) });
  }
}

const musdcRaw = tokAccts.value?.reduce((acc, a) => acc + Number(a.account?.data?.parsed?.info?.tokenAmount?.amount || 0), 0) || 0;
const snapshot = {
  capturedAt: new Date().toISOString(),
  deployer: {
    address: DEPLOYER,
    devnetSlot: solBal.context.slot,
    solLamports: solBal.value,
    solUi: Number((solBal.value / 1e9).toFixed(6)),
    musdcRaw,
    musdcUi: Number((musdcRaw / 1e6).toFixed(6)),
  },
  phoenixAvgo: {
    config: {
      symbol: avgoMarket.symbol,
      assetId: avgoMarket.assetId,
      marketPubkey: avgoMarket.marketPubkey,
      marketStatus: avgoMarket.marketStatus,
      tickSize: avgoMarket.tickSize,
      tickSizeUsd: 0.01,
      baseLotsDecimals: avgoMarket.baseLotsDecimals,
      takerFee: avgoMarket.takerFee,
      makerFee: avgoMarket.makerFee,
      riskFactors: avgoMarket.riskFactors,
      statsSnapshot: avgoMarket.statsSnapshot,
      earningsDatesV2: avgoMarket.metadata?.earningsDatesV2 || [],
    },
    orderbook: {
      slot: orderbook.slot,
      bidCount: orderbook.bids.length,
      askCount: orderbook.asks.length,
      bids: orderbook.bids,
      asks: orderbook.asks,
    },
    candles15m,
    candles1m,
  },
  traderSnapshots,
};

fs.writeFileSync(path.join(ROOT, "proof", "step0_snapshot.json"), JSON.stringify(snapshot, null, 2));
console.log(JSON.stringify({
  capturedAt: snapshot.capturedAt,
  deployer: snapshot.deployer,
  avgoConfig: {
    symbol: snapshot.phoenixAvgo.config.symbol,
    marketPubkey: snapshot.phoenixAvgo.config.marketPubkey,
    baseLotsDecimals: snapshot.phoenixAvgo.config.baseLotsDecimals,
    takerFee: snapshot.phoenixAvgo.config.takerFee,
    earningsDatesV2: snapshot.phoenixAvgo.config.earningsDatesV2,
    openInterestBaseLots: snapshot.phoenixAvgo.config.statsSnapshot?.openInterestBaseLots,
  },
  l2Slot: snapshot.phoenixAvgo.orderbook.slot,
  bidCount: snapshot.phoenixAvgo.orderbook.bidCount,
  askCount: snapshot.phoenixAvgo.orderbook.askCount,
  topBid: snapshot.phoenixAvgo.orderbook.bids[0],
  topAsk: snapshot.phoenixAvgo.orderbook.asks[0],
  traders: snapshot.traderSnapshots,
}, null, 2));
