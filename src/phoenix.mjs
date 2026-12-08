/**
 * Live Phoenix Mainnet REST reader with lightweight TTL caching and explicit
 * capture timestamps / slots. Zero silent mocks or fallback synthetic prices.
 */

export const PHOENIX_API = "https://perp-api.phoenix.trade";

const memCache = new Map();

async function fetchJsonCached(url, ttlSec = 15) {
  const now = Date.now();
  const hit = memCache.get(url);
  if (hit && now - hit.fetchedAtMs < ttlSec * 1000) {
    return {
      data: hit.data,
      fetchedAt: new Date(hit.fetchedAtMs).toISOString(),
      ageSeconds: Math.round((now - hit.fetchedAtMs) / 1000),
      cacheHit: true,
    };
  }

  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    throw new Error(`Phoenix API HTTP ${res.status} on ${url.split("?")[0]}`);
  }
  const data = await res.json();
  memCache.set(url, { data, fetchedAtMs: now });
  return {
    data,
    fetchedAt: new Date(now).toISOString(),
    ageSeconds: 0,
    cacheHit: false,
  };
}

export async function fetchAvgoConfig(ttlSec = 60) {
  const res = await fetchJsonCached(`${PHOENIX_API}/v1/view/exchange/markets`, ttlSec);
  const avgo = (Array.isArray(res.data) ? res.data : []).find((m) => m.symbol === "AVGO");
  if (!avgo) throw new Error("AVGO market not found in Phoenix /v1/view/exchange/markets");
  return {
    config: {
      symbol: avgo.symbol,
      assetId: avgo.assetId,
      marketPubkey: avgo.marketPubkey,
      marketStatus: avgo.marketStatus,
      tickSize: avgo.tickSize,
      tickSizeUsd: 0.01,
      baseLotsDecimals: avgo.baseLotsDecimals,
      takerFee: avgo.takerFee,
      makerFee: avgo.makerFee,
      riskFactors: avgo.riskFactors,
      statsSnapshot: avgo.statsSnapshot,
      earningsDatesV2: avgo.metadata?.earningsDatesV2 || [],
    },
    fetchedAt: res.fetchedAt,
    ageSeconds: res.ageSeconds,
    cacheHit: res.cacheHit,
  };
}

export async function fetchAvgoOrderbook(ttlSec = 10) {
  const res = await fetchJsonCached(`${PHOENIX_API}/v1/view/orderbook/AVGO`, ttlSec);
  const ob = res.data;
  if (!Array.isArray(ob?.bids) || !Array.isArray(ob?.asks) || !ob.bids.length || !ob.asks.length) {
    throw new Error("Phoenix AVGO orderbook missing bids or asks");
  }
  const topBid = Number(ob.bids[0][0]);
  const topAsk = Number(ob.asks[0][0]);
  return {
    orderbook: {
      slot: ob.slot,
      symbol: ob.symbol || "AVGO",
      bids: ob.bids,
      asks: ob.asks,
      topBid,
      topAsk,
      mid: Math.round(((topBid + topAsk) / 2) * 1e6) / 1e6,
      bidCount: ob.bids.length,
      askCount: ob.asks.length,
    },
    fetchedAt: res.fetchedAt,
    ageSeconds: res.ageSeconds,
    cacheHit: res.cacheHit,
  };
}

export async function fetchAvgoCandles({ timeframe = "1m", fromMs, toMs, includePartial = false, ttlSec = 10 } = {}) {
  const now = Date.now();
  const to = toMs ?? now;
  const from = fromMs ?? to - (timeframe === "15m" ? 4 * 15 * 60_000 : 12 * 60_000);
  const url = `${PHOENIX_API}/v1/candles_v2/AVGO?timeframe=${encodeURIComponent(timeframe)}&from=${Math.floor(from)}&to=${Math.floor(to)}&includePartial=${includePartial ? "true" : "false"}`;
  const res = await fetchJsonCached(url, ttlSec);
  return {
    candles: res.data,
    url,
    fetchedAt: res.fetchedAt,
    ageSeconds: res.ageSeconds,
    cacheHit: res.cacheHit,
  };
}

export async function fetchPhoenixTrader(walletAddress, ttlSec = 5) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(walletAddress || ""))) {
    throw new Error("Invalid Solana wallet address");
  }
  const url = `${PHOENIX_API}/v1/trader/state/${walletAddress}`;
  const res = await fetchJsonCached(url, ttlSec);
  return {
    rawTrader: res.data,
    fetchedAt: res.fetchedAt,
    ageSeconds: res.ageSeconds,
    cacheHit: res.cacheHit,
  };
}
