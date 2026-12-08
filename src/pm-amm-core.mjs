/**
 * Pure-JS accrual-aware PREDICT pm-AMM math & Market account decoder.
 * Matches official `pm-amm-helpers.ts` and `@pm-amm/sdk/math` with zero CJS/Node dependencies,
 * so it runs identically in Node 24 tests, Cloudflare Workers, and browsers.
 */

export const PM_AMM_PROGRAM_ID = "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
export const MUSDC_MINT = "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ";
export const MAINNET_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const PROTOCOL_DAO = "4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph";
export const FEE_BPS = 200; // 2% on USDC leg; YES<->NO is 0%
export const Z_CLAMP = 5.9;
export const MARKET_DISCRIMINATOR = [219, 190, 213, 55, 0, 227, 198, 154];
export const SWAP_DISCRIMINATOR = [248, 198, 158, 145, 225, 117, 135, 200];

/**
 * Official PREDICT Solana Mainnet 5-Strike SOL Dec 15 2026 USDC Ladder (`GV1FMGHR...`).
 * Pre-seeded by PREDICT with real Mainnet USDC (`EPjFWdd5...`), open through Dec 15 20:00 UTC.
 */
export const MAINNET_SOL_LADDER_POOLS = [
  {
    key: "sol_50",
    symbol: "SOL",
    strikeUsd: 50,
    comparison: "gt", // "SOL above $50 at 20:00 UTC on 15 Dec 2026?"
    marketPda: "BVqzEraKMua8pgZd6N5GyaKEfu7cYPmM3hZ3Y9rpgWrf",
    expectedAuthority: "5tiDSgjjgi5nWKmxRbE5Rej138KD6RpNPhf2MQmgUH9N",
    collateralMint: MAINNET_USDC_MINT,
    endIso: "2026-12-15T20:00:00.000Z",
    settlementNote:
      "PREDICT Mainnet pool ('SOL above $50 at 20:00 UTC on 15 Dec 2026?'). Modeled as strict > ($50). Settled by PREDICT authority 5tiDSgjj… off-chain (no integrated on-chain oracle; basis risk vs Phoenix SOL mark).",
  },
  {
    key: "sol_55",
    symbol: "SOL",
    strikeUsd: 55,
    comparison: "gt",
    marketPda: "Dvjv35BJP9eW7yiP9jpUstHkBkmXguAkos2tPkWbua1M",
    expectedAuthority: "5tiDSgjjgi5nWKmxRbE5Rej138KD6RpNPhf2MQmgUH9N",
    collateralMint: MAINNET_USDC_MINT,
    endIso: "2026-12-15T20:00:00.000Z",
    settlementNote:
      "PREDICT Mainnet pool ('SOL above $55 at 20:00 UTC on 15 Dec 2026?'). Modeled as strict > ($55). Settled by PREDICT authority 5tiDSgjj… off-chain (no integrated on-chain oracle; basis risk vs Phoenix SOL mark).",
  },
  {
    key: "sol_60",
    symbol: "SOL",
    strikeUsd: 60,
    comparison: "gt",
    marketPda: "BcAXYCYHEFfCDRkgSEXcSCvuD63bgMhgH9r1CC1fDgeq",
    expectedAuthority: "5tiDSgjjgi5nWKmxRbE5Rej138KD6RpNPhf2MQmgUH9N",
    collateralMint: MAINNET_USDC_MINT,
    endIso: "2026-12-15T20:00:00.000Z",
    settlementNote:
      "PREDICT Mainnet pool ('SOL above $60 at 20:00 UTC on 15 Dec 2026?'). Modeled as strict > ($60). Settled by PREDICT authority 5tiDSgjj… off-chain (no integrated on-chain oracle; basis risk vs Phoenix SOL mark).",
  },
  {
    key: "sol_65",
    symbol: "SOL",
    strikeUsd: 65,
    comparison: "gt",
    marketPda: "6nDYnfjqiLCUYXxrK1Cd8qX2Ed9aFurV9zWw6NkjTP7j",
    expectedAuthority: "5tiDSgjjgi5nWKmxRbE5Rej138KD6RpNPhf2MQmgUH9N",
    collateralMint: MAINNET_USDC_MINT,
    endIso: "2026-12-15T20:00:00.000Z",
    settlementNote:
      "PREDICT Mainnet pool ('SOL above $65 at 20:00 UTC on 15 Dec 2026?'). Modeled as strict > ($65). Settled by PREDICT authority 5tiDSgjj… off-chain (no integrated on-chain oracle; basis risk vs Phoenix SOL mark).",
  },
  {
    key: "sol_70",
    symbol: "SOL",
    strikeUsd: 70,
    comparison: "gt",
    marketPda: "2hfWx3uYkDnPuWjwNuk4vG38ggoS2HzanS8YnPRqiKZj",
    expectedAuthority: "5tiDSgjjgi5nWKmxRbE5Rej138KD6RpNPhf2MQmgUH9N",
    collateralMint: MAINNET_USDC_MINT,
    endIso: "2026-12-15T20:00:00.000Z",
    settlementNote:
      "PREDICT Mainnet pool ('SOL above $70 at 20:00 UTC on 15 Dec 2026?'). Modeled as strict > ($70). Settled by PREDICT authority 5tiDSgjj… off-chain (no integrated on-chain oracle; basis risk vs Phoenix SOL mark).",
  },
];

/**
 * Official PREDICT Solana Mainnet SOL Dec 31 2026 continuity pool (`GV1FMGHR...`).
 * Activated automatically if all 5 Dec 15 20:00 UTC ladder pools have reached cutoff/settlement,
 * keeping Mainnet SOL single-swap, Atomic Blend, Rollback, and Accrue live through Dec 31 16:00 UTC.
 */
export const MAINNET_SOL_CONTINUITY_POOL = {
  key: "sol_67_dec31",
  symbol: "SOL",
  strikeUsd: 67,
  comparison: "gt", // "Will SOL be above $67 on Dec 31?"
  marketPda: "H6Ga4Zh19gqPTxFDbCJCXhpBp3usjMeKKAKxxh4swigT",
  expectedAuthority: "GGdfm851W5PBvW82D3ga4CyeeJGViRsnCEZXtMFB3i8N",
  collateralMint: MAINNET_USDC_MINT,
  endIso: "2026-12-31T16:00:00.000Z",
  isContinuityPool: true,
  settlementNote:
    "PREDICT Mainnet continuity pool ('Will SOL be above $67 on Dec 31?'). Modeled as strict > ($67). Settled by PREDICT authority GGdfm851… off-chain (no integrated on-chain oracle; basis risk vs Phoenix SOL mark).",
};

export const ALL_MAINNET_SOL_POOLS = [...MAINNET_SOL_LADDER_POOLS, MAINNET_SOL_CONTINUITY_POOL];

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_MAP = (() => {
  const m = new Int16Array(128).fill(-1);
  for (let i = 0; i < BASE58_ALPHABET.length; i++) m[BASE58_ALPHABET.charCodeAt(i)] = i;
  return m;
})();

export function encodeBase58(bytes) {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  if (zeros === bytes.length) return "1".repeat(zeros);
  const digits = [0];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "1".repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) out += BASE58_ALPHABET[digits[i]];
  return out;
}

export function decodeBase58(str) {
  if (typeof str !== "string" || str.length === 0) throw new Error("Invalid base58 string");
  let zeros = 0;
  while (zeros < str.length && str[zeros] === "1") zeros++;
  if (zeros === str.length) return new Uint8Array(zeros);
  const bytes = [];
  for (let i = zeros; i < str.length; i++) {
    const code = str.charCodeAt(i);
    const val = code < 128 ? BASE58_MAP[code] : -1;
    if (val < 0) throw new Error(`Invalid base58 char at ${i}`);
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  const out = new Uint8Array(zeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) out[zeros + i] = bytes[bytes.length - 1 - i];
  return out;
}

/**
 * Strict 32-byte Solana public key validator (rejects Base58 overflow strings such as "z".repeat(44)).
 */
export function isValidSolanaPubkey(str) {
  if (typeof str !== "string" || str.length < 32 || str.length > 44) return false;
  try {
    const raw = decodeBase58(str);
    return raw.length === 32 && encodeBase58(raw) === str;
  } catch {
    return false;
  }
}

export function decodeBase64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function readU64LE(dv, off) {
  const lo = BigInt(dv.getUint32(off, true));
  const hi = BigInt(dv.getUint32(off + 4, true));
  return lo | (hi << 32n);
}

function readI64LE(dv, off) {
  const u = readU64LE(dv, off);
  return u >= (1n << 63n) ? u - (1n << 64n) : u;
}

function readU128LE(dv, off) {
  const lo = readU64LE(dv, off);
  const hi = readU64LE(dv, off + 8);
  return lo | (hi << 64n);
}

/**
 * Exact port of `@pm-amm/sdk/math` `i80f48ToNumber` (unsigned u128 fixed-point with 48 frac bits).
 */
export function i80f48ToNumber(raw) {
  const bn = typeof raw === "bigint" ? raw : BigInt(raw.toString());
  const SCALE = 1n << 48n;
  const intPart = bn / SCALE;
  const fracPart = bn % SCALE;
  return Number(intPart) + Number(fracPart) / 2 ** 48;
}

export function phi(z) {
  return Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI);
}

export function capitalPhi(z) {
  if (z < -8) return 0;
  if (z > 8) return 1;
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + p * x);
  const erf = 1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

const baseCurve = (u) => u * capitalPhi(u) + phi(u);

function solveU(f, target, increasing) {
  let lo = -40;
  let hi = 40;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const v = f(mid);
    if (increasing ? v < target : v > target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

const xFromY = (y, L) => y - L * solveU(baseCurve, y / L, true);
const yFromX = (x, L) => {
  const u = solveU((v) => baseCurve(v) - v, x / L, false);
  return x + u * L;
};

/**
 * Decode raw base64 or Uint8Array account data of `GV1FMGHR::Market` (429 bytes per IDL).
 */
export function decodeMarketAccount(dataOrBase64) {
  const bytes = typeof dataOrBase64 === "string" ? decodeBase64(dataOrBase64) : dataOrBase64;
  if (!(bytes instanceof Uint8Array) || bytes.length < 429) {
    throw new Error(`Invalid Market account length: ${bytes?.length ?? 0} < 429`);
  }
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== MARKET_DISCRIMINATOR[i]) {
      throw new Error("Account discriminator does not match pm-AMM Market");
    }
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 8;
  const readPk = () => {
    const pk = encodeBase58(bytes.subarray(off, off + 32));
    off += 32;
    return pk;
  };
  const authority = readPk();
  const marketId = readU64LE(dv, off); off += 8;
  const collateralMint = readPk();
  const yesMint = readPk();
  const noMint = readPk();
  const vault = readPk();
  const startTs = Number(readI64LE(dv, off)); off += 8;
  const endTs = Number(readI64LE(dv, off)); off += 8;
  const lZero = readU128LE(dv, off); off += 16;
  const reserveYes = readU128LE(dv, off); off += 16;
  const reserveNo = readU128LE(dv, off); off += 16;
  const lastAccrualTs = Number(readI64LE(dv, off)); off += 8;
  const cumYesPerShare = readU128LE(dv, off); off += 16;
  const cumNoPerShare = readU128LE(dv, off); off += 16;
  const totalYesDistributed = readU64LE(dv, off); off += 8;
  const totalNoDistributed = readU64LE(dv, off); off += 8;
  const totalLpShares = readU128LE(dv, off); off += 16;
  const resolved = bytes[off] !== 0; off += 1;
  const winningSide = bytes[off]; off += 1;
  const bump = bytes[off]; off += 1;
  const nameRaw = bytes.subarray(off, off + 64); off += 64;
  let nameEnd = 64;
  while (nameEnd > 0 && nameRaw[nameEnd - 1] === 0) nameEnd--;
  const name = new TextDecoder("utf-8").decode(nameRaw.subarray(0, nameEnd));
  const initialPriceBps = dv.getUint16(off, true); off += 2;
  const group = readPk();
  const unclaimedExcessYes = readU64LE(dv, off); off += 8;
  const unclaimedExcessNo = readU64LE(dv, off); off += 8;

  return {
    authority,
    marketId: marketId.toString(),
    collateralMint,
    yesMint,
    noMint,
    vault,
    startTs,
    endTs,
    lZero,
    reserveYes,
    reserveNo,
    lastAccrualTs,
    cumYesPerShare,
    cumNoPerShare,
    totalYesDistributed: totalYesDistributed.toString(),
    totalNoDistributed: totalNoDistributed.toString(),
    totalLpShares: totalLpShares.toString(),
    resolved,
    winningSide,
    bump,
    name,
    initialPriceBps,
    group,
    unclaimedExcessYes: unclaimedExcessYes.toString(),
    unclaimedExcessNo: unclaimedExcessNo.toString(),
  };
}

function toNum(v) {
  if (typeof v === "number") return v;
  if (typeof v === "bigint") return Number(v);
  if (v && typeof v.toNumber === "function") return v.toNumber();
  return Number(v);
}

/**
 * Accrual-aware MarketState matching `pm-amm-helpers.ts:marketState`.
 * Accepts either a decoded `decodeMarketAccount()` object or an Anchor SDK `MarketAccount`.
 */
export function marketState(m, now = Math.floor(Date.now() / 1000)) {
  if (m && m.lEff !== undefined && m.x !== undefined && m.y !== undefined && m.reserveYes === undefined) {
    return m;
  }
  const endTs = toNum(m.endTs);
  const lastAccrualTs = toNum(m.lastAccrualTs);
  const lZero = typeof m.lZero === "number" ? m.lZero : i80f48ToNumber(m.lZero);
  const rYes = typeof m.reserveYes === "number" ? m.reserveYes : i80f48ToNumber(m.reserveYes);
  const rNo = typeof m.reserveNo === "number" ? m.reserveNo : i80f48ToNumber(m.reserveNo);

  const secondsLeft = Math.max(endTs - now, 0);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - lastAccrualTs, 1));
  const scale = lLast > 0 ? lEff / lLast : 0;
  const x = rYes * scale;
  const y = rNo * scale;
  const winner = m.winningSide === 1 ? "yes" : m.winningSide === 2 ? "no" : null;
  const priceYes = winner ? (winner === "yes" ? 1 : 0) : lEff > 0 ? capitalPhi((y - x) / lEff) : 0.5;
  return {
    x,
    y,
    lEff,
    lZero,
    price: priceYes,
    priceYes,
    priceNo: 1 - priceYes,
    endTs,
    lastAccrualTs,
    now,
    secondsLeft,
    expired: secondsLeft === 0,
    resolved: Boolean(m.resolved),
    winner,
  };
}

function curveOut(s, direction, dIn) {
  const { x, y, lEff: L } = s;
  const clampZ = (z) => Math.max(-Z_CLAMP, Math.min(Z_CLAMP, z));
  switch (direction) {
    case "usdcToYes":
      return dIn + (x - xFromY(y + dIn, L));
    case "usdcToNo":
      return dIn + (y - yFromX(x + dIn, L));
    case "yesToUsdc":
      return y - L * baseCurve(clampZ((y - x - dIn) / L));
    case "noToUsdc": {
      const z = clampZ((y - x + dIn) / L);
      return x - L * (baseCurve(z) - z);
    }
    case "yesToNo":
      return y - yFromX(x + dIn, L);
    case "noToYes":
      return x - xFromY(y + dIn, L);
    default:
      throw new Error(`Unsupported swap direction: ${direction}`);
  }
}

function assertValidSlippageBps(slippageBps) {
  if (!Number.isFinite(slippageBps) || slippageBps < 0 || slippageBps > 10_000) {
    throw new Error(`Invalid slippageBps: ${slippageBps} (must be in [0, 10000])`);
  }
}

/**
 * Exact accrual-aware swap quote matching `pm-amm-helpers.ts:quoteSwap`.
 * Note: for buy directions (`usdcToYes`, `usdcToNo`):
 * - `avgPrice` matches official helper line 133 (`out / amountIn` = shares per mUSDC).
 * - `pricePerShare` = `amountIn / out` (mUSDC per share, fee included).
 * - `maxPricePerShare` = `amountIn / minOutput` (effective cap enforced on-chain by `6007`).
 */
export function quoteSwap(m, direction, amountInRaw, now = Math.floor(Date.now() / 1000), slippageBps = 100) {
  const amountIn = Math.floor(Number(amountInRaw));
  if (!Number.isFinite(amountIn) || amountIn <= 0) {
    throw new Error(`Invalid amountInRaw: ${amountInRaw}`);
  }
  assertValidSlippageBps(slippageBps);
  const s = m.lEff !== undefined && m.x !== undefined && m.y !== undefined ? m : marketState(m, now);
  if (s.resolved || s.expired) throw new Error("market is resolved or expired: no swaps");
  if (s.lEff <= 0) throw new Error("market has zero effective liquidity");

  const usdcIn = direction === "usdcToYes" || direction === "usdcToNo";
  const usdcOut = direction === "yesToUsdc" || direction === "noToUsdc";
  const feeIn = usdcIn ? Math.floor((amountIn * FEE_BPS) / 10_000) : 0;
  const gross = Math.max(Math.floor(curveOut(s, direction, amountIn - feeIn)), 0);
  const feeOut = usdcOut ? Math.floor((gross * FEE_BPS) / 10_000) : 0;
  const out = Math.max(gross - feeOut, 0);
  const minOut = Math.floor((out * (10_000 - slippageBps)) / 10_000);
  const fee = feeIn + feeOut;
  const avgPrice = amountIn > 0 ? out / amountIn : 0; // helper convention: shares per mUSDC when buying
  const pricePerShare = out > 0 ? amountIn / out : null; // mUSDC per share (all-in, fee included)
  const maxPricePerShare = minOut > 0 ? amountIn / minOut : null;
  const spotPrice = direction === "usdcToYes" ? s.priceYes : direction === "usdcToNo" ? s.priceNo : s.priceYes;
  const priceImpactBps =
    usdcIn && pricePerShare !== null && spotPrice > 0
      ? Math.round(((pricePerShare - spotPrice) / spotPrice) * 10_000)
      : null;

  return {
    direction,
    amountInRaw: amountIn,
    amountInUi: amountIn / 1e6,
    feeRaw: fee,
    feeUi: fee / 1e6,
    outRaw: out,
    outUi: out / 1e6,
    minOutputRaw: minOut,
    minOutputUi: minOut / 1e6,
    slippageBps,
    avgPrice, // official helper line 133: out / amountIn
    pricePerShare, // mUSDC per share
    maxPricePerShare, // conservative cap: amountIn / minOutput
    spotPrice,
    priceImpactBps,
    secondsLeft: s.secondsLeft,
    lEffUi: s.lEff / 1e6,
  };
}

export function minOutput(q, slippageBps = 100) {
  assertValidSlippageBps(slippageBps);
  const out = q.outRaw ?? q.out;
  return Math.floor((out * (10_000 - slippageBps)) / 10_000);
}

/**
 * Quote a standard 3-size curve on the SAME market snapshot & chain time
 * to expose pm-AMM price impact, fees, and depth limits honestly.
 */
export function buildPmAmmSizeCurve(m, direction, sizesUsdc = [1, 10, 50], now = Math.floor(Date.now() / 1000), slippageBps = 100) {
  const s = m.lEff !== undefined && m.x !== undefined ? m : marketState(m, now);
  if (s.resolved || s.expired || s.lEff <= 0) {
    return {
      tradable: false,
      reason: s.resolved ? "Market resolved" : s.expired ? "Market expired" : "Zero liquidity",
      spotPriceYes: s.priceYes,
      spotPriceNo: s.priceNo,
      secondsLeft: s.secondsLeft,
      quotes: [],
    };
  }
  const quotes = sizesUsdc.map((sz) => quoteSwap(s, direction, Math.round(sz * 1e6), now, slippageBps));
  return {
    tradable: true,
    direction,
    spotPriceYes: s.priceYes,
    spotPriceNo: s.priceNo,
    secondsLeft: s.secondsLeft,
    lEffUi: s.lEff / 1e6,
    quotes,
  };
}
