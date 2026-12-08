/**
 * Live Phoenix Mainnet REST reader with lightweight TTL caching, typed HTTP errors
 * (including upstream 429 Retry-After propagation), and explicit capture timestamps / slots.
 * Zero silent mocks or fallback synthetic prices.
 */

import { isValidSolanaPubkey } from "./pm-amm-core.mjs";

export const PHOENIX_API = "https://perp-api.phoenix.trade";
export const SUPPORTED_PHOENIX_SYMBOLS = new Set(["AVGO", "SOL"]);

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.extra = extra;
  }
}

const MAX_CACHE_ENTRIES = 100;
const memCache = new Map();
const inFlightRequests = new Map();

function pruneCache(now) {
  for (const [k, v] of memCache.entries()) {
    if (now - v.fetchedAtMs >= (v.ttlMs ?? 60_000)) {
      memCache.delete(k);
    }
  }
  while (memCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = memCache.keys().next().value;
    if (oldestKey === undefined) break;
    memCache.delete(oldestKey);
  }
}

function parseRetryAfter(headerVal) {
  if (!headerVal) return null;
  const num = Number(headerVal);
  if (Number.isFinite(num) && num > 0) return Math.ceil(num);
  const dt = Date.parse(headerVal);
  if (Number.isFinite(dt)) {
    const sec = Math.ceil((dt - Date.now()) / 1000);
    return sec > 0 ? sec : null;
  }
  return null;
}

async function fetchJsonCached(url, ttlSec = 15) {
  const now = Date.now();
  const ttlMs = ttlSec * 1000;
  const hit = memCache.get(url);
  if (ttlMs > 0 && hit && now - hit.fetchedAtMs < ttlMs) {
    return {
      data: hit.data,
      fetchedAt: new Date(hit.fetchedAtMs).toISOString(),
      ageSeconds: Math.round((now - hit.fetchedAtMs) / 1000),
      cacheHit: true,
    };
  }

  // Coalesce concurrent identical Phoenix REST calls (including ttlSec=0 fresh reads) into 1 upstream fetch
  // to prevent 429 bursts, while keeping ttlSec=0 strictly uncached after completion.
  if (inFlightRequests.has(url)) {
    return await inFlightRequests.get(url);
  }

  const doFetch = (async () => {
    let res;
    try {
      res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(12_000),
      });
    } catch (err) {
      throw new HttpError(503, `Phoenix upstream request timed out or failed on ${url.split("?")[0]}`, {
        upstream: "phoenix",
        retryAfterSeconds: 5,
        lastSnapshotAgeSeconds: hit ? Math.round((now - hit.fetchedAtMs) / 1000) : null,
      });
    }

    if (!res.ok) {
      const retryAfterSeconds = parseRetryAfter(res.headers.get("Retry-After")) || (res.status === 429 ? 15 : 5);
      const status = res.status === 429 ? 429 : res.status === 404 ? 404 : 502;
      throw new HttpError(status, `Phoenix API HTTP ${res.status} on ${url.split("?")[0]}`, {
        upstream: "phoenix",
        upstreamStatus: res.status,
        retryAfterSeconds,
        lastSnapshotAgeSeconds: hit ? Math.round((now - hit.fetchedAtMs) / 1000) : null,
      });
    }

    const data = await res.json();
    const doneNow = Date.now();
    if (ttlMs > 0) {
      pruneCache(doneNow);
      memCache.delete(url);
      memCache.set(url, { data, fetchedAtMs: doneNow, ttlMs });
    }
    return {
      data,
      fetchedAt: new Date(doneNow).toISOString(),
      ageSeconds: 0,
      cacheHit: false,
    };
  })();

  inFlightRequests.set(url, doFetch);
  try {
    return await doFetch;
  } finally {
    if (inFlightRequests.get(url) === doFetch) {
      inFlightRequests.delete(url);
    }
  }
}

function assertSupportedSymbol(symbol) {
  const sym = String(symbol || "").toUpperCase();
  if (!SUPPORTED_PHOENIX_SYMBOLS.has(sym)) {
    throw new HttpError(400, `Unsupported Phoenix asset '${symbol}'. Supported: AVGO, SOL`);
  }
  return sym;
}

export async function fetchPhoenixExchange(ttlSec = 60) {
  const res = await fetchJsonCached(`${PHOENIX_API}/v1/view/exchange`, ttlSec);
  const keys = res.data?.keys;
  const markets = Array.isArray(res.data?.markets) ? res.data.markets : [];
  if (!keys || typeof keys !== "object") {
    throw new HttpError(502, "Phoenix /v1/view/exchange missing keys object", { upstream: "phoenix" });
  }
  const requiredAddrs = [keys.globalConfig, keys.perpAssetMap];
  const gti = Array.isArray(keys.globalTraderIndex) ? keys.globalTraderIndex : [];
  const atb = Array.isArray(keys.activeTraderBuffer) ? keys.activeTraderBuffer : [];
  if (gti.length === 0 || atb.length === 0) {
    throw new HttpError(502, "Phoenix /v1/view/exchange missing globalTraderIndex or activeTraderBuffer", { upstream: "phoenix" });
  }
  for (const addr of [...requiredAddrs, ...gti, ...atb]) {
    if (!isValidSolanaPubkey(String(addr || ""))) {
      throw new HttpError(502, `Invalid Phoenix exchange pubkey in /v1/view/exchange`, { upstream: "phoenix" });
    }
  }
  const marketsBySymbol = {};
  for (const m of markets) {
    if (!m?.symbol || !SUPPORTED_PHOENIX_SYMBOLS.has(m.symbol)) continue;
    if (!isValidSolanaPubkey(String(m.marketPubkey || "")) || !isValidSolanaPubkey(String(m.splinePubkey || ""))) continue;
    marketsBySymbol[m.symbol] = {
      symbol: m.symbol,
      assetId: m.assetId,
      marketPubkey: m.marketPubkey,
      splinePubkey: m.splinePubkey,
      tickSize: m.tickSize,
      baseLotsDecimals: m.baseLotsDecimals,
      takerFee: m.takerFee,
      makerFee: m.makerFee,
      marketStatus: m.marketStatus,
    };
  }
  return {
    exchange: {
      globalConfig: keys.globalConfig,
      perpAssetMap: keys.perpAssetMap,
      globalTraderIndex: gti,
      activeTraderBuffer: atb,
      marketsBySymbol,
    },
    fetchedAt: res.fetchedAt,
    ageSeconds: res.ageSeconds,
    cacheHit: res.cacheHit,
  };
}

export async function fetchMarketConfig(symbol = "AVGO", ttlSec = 60) {
  const sym = assertSupportedSymbol(symbol);
  const res = await fetchJsonCached(`${PHOENIX_API}/v1/view/exchange/markets`, ttlSec);
  const mkt = (Array.isArray(res.data) ? res.data : []).find((m) => m.symbol === sym);
  if (!mkt) throw new HttpError(502, `${sym} market not found in Phoenix /v1/view/exchange/markets`, { upstream: "phoenix" });
  return {
    config: {
      symbol: mkt.symbol,
      assetId: mkt.assetId,
      marketPubkey: mkt.marketPubkey,
      splinePubkey: mkt.splinePubkey,
      marketStatus: mkt.marketStatus,
      tickSize: mkt.tickSize,
      tickSizeUsd: 0.01,
      baseLotsDecimals: mkt.baseLotsDecimals,
      takerFee: mkt.takerFee,
      makerFee: mkt.makerFee,
      riskFactors: mkt.riskFactors,
      statsSnapshot: mkt.statsSnapshot,
      earningsDatesV2: mkt.metadata?.earningsDatesV2 || [],
    },
    fetchedAt: res.fetchedAt,
    ageSeconds: res.ageSeconds,
    cacheHit: res.cacheHit,
  };
}

export async function fetchMarketOrderbook(symbol = "AVGO", ttlSec = 10) {
  const sym = assertSupportedSymbol(symbol);
  const res = await fetchJsonCached(`${PHOENIX_API}/v1/view/orderbook/${sym}`, ttlSec);
  const ob = res.data;
  if (!Array.isArray(ob?.bids) || !Array.isArray(ob?.asks) || !ob.bids.length || !ob.asks.length) {
    throw new HttpError(502, `Phoenix ${sym} orderbook missing bids or asks`, { upstream: "phoenix" });
  }
  const topBid = Number(ob.bids[0][0]);
  const topAsk = Number(ob.asks[0][0]);
  return {
    orderbook: {
      slot: ob.slot,
      symbol: ob.symbol || sym,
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

export async function fetchMarketCandles(symbol = "AVGO", { timeframe = "1m", fromMs, toMs, includePartial = false, ttlSec = 10 } = {}) {
  const sym = assertSupportedSymbol(symbol);
  const now = Date.now();
  const bucketMs = Math.max(1_000, ttlSec * 1_000);
  const to = toMs ?? Math.floor(now / bucketMs) * bucketMs;
  const from = fromMs ?? to - (timeframe === "15m" ? 4 * 15 * 60_000 : 12 * 60_000);
  const url = `${PHOENIX_API}/v1/candles_v2/${sym}?timeframe=${encodeURIComponent(timeframe)}&from=${Math.floor(from)}&to=${Math.floor(to)}&includePartial=${includePartial ? "true" : "false"}`;
  const res = await fetchJsonCached(url, ttlSec);
  return {
    candles: res.data,
    url,
    fetchedAt: res.fetchedAt,
    ageSeconds: res.ageSeconds,
    cacheHit: res.cacheHit,
  };
}

// Backward-compatible AVGO aliases
export function fetchAvgoConfig(ttlSec = 60) {
  return fetchMarketConfig("AVGO", ttlSec);
}
export function fetchAvgoOrderbook(ttlSec = 10) {
  return fetchMarketOrderbook("AVGO", ttlSec);
}
export function fetchAvgoCandles(opts = {}) {
  return fetchMarketCandles("AVGO", opts);
}

export async function fetchPhoenixTrader(walletAddress, ttlSec = 5) {
  if (!isValidSolanaPubkey(String(walletAddress || ""))) {
    throw new HttpError(400, "Invalid Solana wallet address (must decode to 32 bytes)");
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
