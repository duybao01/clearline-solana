/**
 * Solana Devnet transaction builders (Worker-side via @solana/web3.js + @solana/spl-token)
 * and pure-JS pre-sign Legacy Message verifier (shared with browser burner).
 */

import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  MAINNET_USDC_MINT,
  MUSDC_MINT,
  PM_AMM_PROGRAM_ID,
  PROTOCOL_DAO,
  SWAP_DISCRIMINATOR,
  decodeBase64,
  encodeBase58,
} from "./pm-amm-core.mjs";

const SWAP_DIR_INDEX = {
  usdcToYes: 0,
  usdcToNo: 1,
  yesToUsdc: 2,
  noToUsdc: 3,
  yesToNo: 4,
  noToYes: 5,
};

const SYSTEM_PROGRAM_ID_STR = SystemProgram.programId.toBase58();
const TOKEN_PROGRAM_ID_STR = TOKEN_PROGRAM_ID.toBase58();
const ATA_PROGRAM_ID_STR = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const COMPUTE_BUDGET_PROGRAM_ID_STR = "ComputeBudget111111111111111111111111111111";

export const PHOENIX_PERPS_PROGRAM_ID = "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih";
export const PHOENIX_LOG_AUTHORITY = "GdxfTLSsdSY37G6fZoYtdGDSfgFnbT2EmRpuePZxWShS";
export const PHOENIX_GLOBAL_CONFIG = "2zskx2iyCvb6Stg7RBZkt1f6MrF4dpYtMG3yMvKwqtUZ";
export const PHOENIX_PLACE_MARKET_ORDER_DISC = new Uint8Array([90, 118, 192, 252, 192, 99, 39, 145]);
export const PHOENIX_ORDER_FLAG_REDUCE_ONLY = 128;
export const PHOENIX_IOC_VARIANT = 2;
export const PM_AMM_ACCRUE_DISC = new Uint8Array([23, 76, 128, 149, 229, 247, 72, 228]);
export const MAX_SOLANA_LEGACY_WIRE_BYTES = 1232;

export const ALLOWLISTED_SWAP_PROGRAMS = new Set([
  COMPUTE_BUDGET_PROGRAM_ID_STR,
  ATA_PROGRAM_ID_STR,
  PM_AMM_PROGRAM_ID,
]);

export const ALLOWLISTED_MAINNET_BUNDLE_PROGRAMS = new Set([
  COMPUTE_BUDGET_PROGRAM_ID_STR,
  ATA_PROGRAM_ID_STR,
  PM_AMM_PROGRAM_ID,
  PHOENIX_PERPS_PROGRAM_ID,
]);

export function getCanonicalAtaAddress(mintStr, ownerStr, allowOwnerOffCurve = false) {
  return getAssociatedTokenAddressSync(new PublicKey(mintStr), new PublicKey(ownerStr), allowOwnerOffCurve).toBase58();
}

export function derivePhoenixTraderPda(
  authorityStr,
  pdaIndex = 0,
  subaccountIndex = 0,
  programIdStr = PHOENIX_PERPS_PROGRAM_ID,
) {
  if (!Number.isInteger(pdaIndex) || pdaIndex < 0 || pdaIndex > 255) {
    throw new Error(`Invalid Phoenix pdaIndex: ${pdaIndex}`);
  }
  if (!Number.isInteger(subaccountIndex) || subaccountIndex < 0 || subaccountIndex > 255) {
    throw new Error(`Invalid Phoenix subaccountIndex: ${subaccountIndex}`);
  }
  const [pda] = PublicKey.findProgramAddressSync(
    [
      new TextEncoder().encode("trader"),
      new PublicKey(authorityStr).toBytes(),
      new Uint8Array([pdaIndex]),
      new Uint8Array([subaccountIndex]),
    ],
    new PublicKey(programIdStr),
  );
  return pda.toBase58();
}

function parseNonNegativeDecimalToFraction(value) {
  const str = typeof value === "bigint" ? value.toString() : typeof value === "number" ? value.toFixed(8) : String(value || "").trim();
  const m = /^(\d+)(?:\.(\d+))?$/.exec(str);
  if (!m) throw new Error(`Invalid non-negative decimal price: ${value}`);
  const intPart = m[1];
  const fracPart = m[2] || "";
  const scale = 10n ** BigInt(fracPart.length);
  const numerator = BigInt(intPart + fracPart);
  return { numerator, scale };
}

/**
 * Exact integer USD -> Phoenix tick conversion matching Ellipsis-Labs/rise-public `ts/src/units.ts`.
 * Bid (side=0) rounds floor; Ask (side=1) rounds ceil so orders stay conservative.
 */
export function priceUsdToPhoenixTicks(priceUsd, { tickSize, baseLotsDecimals, side }) {
  if (side !== 0 && side !== 1) throw new Error(`Invalid Phoenix order side: ${side} (expected 0=Bid or 1=Ask)`);
  const ts = BigInt(tickSize);
  if (ts <= 0n) throw new Error(`Invalid Phoenix tickSize: ${tickSize}`);
  if (!Number.isInteger(baseLotsDecimals) || baseLotsDecimals < -9 || baseLotsDecimals > 9) {
    throw new Error(`Invalid baseLotsDecimals: ${baseLotsDecimals}`);
  }
  const { numerator, scale } = parseNonNegativeDecimalToFraction(priceUsd);
  let scaledNumerator = numerator * 1_000_000n;
  let denominator = scale * ts;
  const decScale = 10n ** BigInt(Math.abs(baseLotsDecimals));
  if (baseLotsDecimals >= 0) denominator *= decScale;
  else scaledNumerator *= decScale;

  const ticks = side === 0 ? scaledNumerator / denominator : (scaledNumerator + denominator - 1n) / denominator;
  if (ticks <= 0n) throw new Error(`Price $${priceUsd} resolves to 0 Phoenix ticks`);
  return ticks;
}

export function phoenixTicksToUsd(priceInTicks, { tickSize, baseLotsDecimals }) {
  const t = BigInt(priceInTicks);
  const ts = BigInt(tickSize);
  const decScale = 10 ** Math.abs(baseLotsDecimals);
  if (baseLotsDecimals >= 0) {
    return (Number(t) * Number(ts) * decScale) / 1e6;
  }
  return (Number(t) * Number(ts)) / (1e6 * decScale);
}

export function encodePhoenixPlaceMarketOrderIoc({
  side,
  priceInTicks,
  numBaseLots,
  minBaseLotsToFill = numBaseLots,
  orderFlags = PHOENIX_ORDER_FLAG_REDUCE_ONLY,
  clientOrderId = 0n,
}) {
  if (side !== 0 && side !== 1) throw new Error(`Invalid Phoenix side: ${side}`);
  const ticks = BigInt(priceInTicks);
  const lots = BigInt(numBaseLots);
  const minLots = BigInt(minBaseLotsToFill);
  if (ticks <= 0n) throw new Error(`Phoenix priceInTicks must be > 0, got ${ticks}`);
  if (lots <= 0n || lots > 100_000n) throw new Error(`Phoenix numBaseLots out of bounds [1, 100000]: ${lots}`);
  if (minLots !== lots) throw new Error(`Atomic Blend requires minBaseLotsToFill === numBaseLots (${minLots} !== ${lots})`);
  if (orderFlags !== PHOENIX_ORDER_FLAG_REDUCE_ONLY) {
    throw new Error(`Atomic Blend requires orderFlags === 128 (ReduceOnly), got ${orderFlags}`);
  }
  const cid = BigInt(clientOrderId);
  if (cid < 0n) throw new Error("clientOrderId must be non-negative");

  const data = new Uint8Array(65);
  data.set(PHOENIX_PLACE_MARKET_ORDER_DISC, 0);
  data[8] = PHOENIX_IOC_VARIANT;
  data[9] = side;
  data[10] = 1; // Option::Some(priceInTicks)
  data.set(encodeU64LE(ticks), 11);
  data.set(encodeU64LE(lots), 19);
  data[27] = 0; // numQuoteLots: None
  data.set(encodeU64LE(minLots), 28);
  data.set(encodeU64LE(0n), 36); // minQuoteLotsToFill: 0
  data[44] = 0; // selfTradeBehavior: Abort
  data[45] = 0; // matchLimit: None
  data.set(encodeU64LE(cid & 0xffffffffffffffffn), 46);
  data.set(encodeU64LE((cid >> 64n) & 0xffffffffffffffffn), 54);
  data[62] = 0; // lastValidSlot: None
  data[63] = orderFlags;
  data[64] = 0; // cancelExisting: false
  return data;
}

export function decodePhoenixPlaceMarketOrderIoc(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.length !== 65) {
    throw new Error(`Unexpected Phoenix PlaceMarketOrder IOC data length: ${bytes.length} (expected 65)`);
  }
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PHOENIX_PLACE_MARKET_ORDER_DISC[i]) {
      throw new Error("Phoenix instruction is not global:place_market_order");
    }
  }
  if (bytes[8] !== PHOENIX_IOC_VARIANT) {
    throw new Error(`Phoenix order packet variant must be ImmediateOrCancel (2), got ${bytes[8]}`);
  }
  const side = bytes[9];
  if (side !== 0 && side !== 1) throw new Error(`Invalid Phoenix order side byte: ${side}`);
  if (bytes[10] !== 1) throw new Error("Phoenix IOC order must specify bounded Option::Some(priceInTicks)");
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const readU64 = (off) => BigInt(dv.getUint32(off, true)) | (BigInt(dv.getUint32(off + 4, true)) << 32n);
  const priceInTicks = readU64(11);
  const numBaseLots = readU64(19);
  if (bytes[27] !== 0) throw new Error("Phoenix IOC numQuoteLots must be None");
  const minBaseLotsToFill = readU64(28);
  const minQuoteLotsToFill = readU64(36);
  const selfTradeBehavior = bytes[44];
  const hasMatchLimit = bytes[45];
  const hasLastValidSlot = bytes[62];
  const orderFlags = bytes[63];
  const cancelExisting = bytes[64];

  if (priceInTicks <= 0n) throw new Error("Phoenix priceInTicks must be positive");
  if (numBaseLots < 1n || numBaseLots > 100_000n) {
    throw new Error(`Phoenix numBaseLots out of bounds [1, 100000]: ${numBaseLots}`);
  }
  if (minBaseLotsToFill !== numBaseLots) {
    throw new Error(`Phoenix minBaseLotsToFill (${minBaseLotsToFill}) must equal numBaseLots (${numBaseLots}) for all-or-nothing atomic trim`);
  }
  if (minQuoteLotsToFill !== 0n) throw new Error("Phoenix minQuoteLotsToFill must be 0");
  if (selfTradeBehavior !== 0) throw new Error(`Phoenix selfTradeBehavior must be Abort (0), got ${selfTradeBehavior}`);
  if (hasMatchLimit !== 0) throw new Error("Phoenix matchLimit must be None");
  if (hasLastValidSlot !== 0) throw new Error("Phoenix lastValidSlot must be None");
  if (orderFlags !== PHOENIX_ORDER_FLAG_REDUCE_ONLY) {
    throw new Error(`Phoenix orderFlags must be ReduceOnly (128), got ${orderFlags}`);
  }
  if (cancelExisting !== 0) throw new Error("Phoenix cancelExisting must be false");

  return {
    side,
    sideLabel: side === 0 ? "BID" : "ASK",
    priceInTicks: priceInTicks.toString(),
    numBaseLots: Number(numBaseLots),
    minBaseLotsToFill: Number(minBaseLotsToFill),
    orderFlags,
    reduceOnly: true,
  };
}

export function deriveExpectedSwapAccounts({ signerPubkeyStr, marketPdaStr, marketDecoded }) {
  const programId = new PublicKey(PM_AMM_PROGRAM_ID);
  const signer = new PublicKey(signerPubkeyStr);
  const market = new PublicKey(marketPdaStr);
  const collateralMint = new PublicKey(marketDecoded.collateralMint || MUSDC_MINT);
  const yesMint = new PublicKey(marketDecoded.yesMint);
  const noMint = new PublicKey(marketDecoded.noMint);
  const vault = new PublicKey(marketDecoded.vault);
  const authority = new PublicKey(marketDecoded.authority);
  const dao = new PublicKey(PROTOCOL_DAO);

  const userCollateral = getAssociatedTokenAddressSync(collateralMint, signer, false);
  const userYes = getAssociatedTokenAddressSync(yesMint, signer, false);
  const userNo = getAssociatedTokenAddressSync(noMint, signer, false);
  const daoUsdc = getAssociatedTokenAddressSync(collateralMint, dao, true);
  const isCreator = authority.equals(signer);
  const creatorUsdc = isCreator ? programId : getAssociatedTokenAddressSync(collateralMint, authority, true);

  return {
    signer: signer.toBase58(),
    market: market.toBase58(),
    collateralMint: collateralMint.toBase58(),
    yesMint: yesMint.toBase58(),
    noMint: noMint.toBase58(),
    vault: vault.toBase58(),
    authority: authority.toBase58(),
    userCollateral: userCollateral.toBase58(),
    userYes: userYes.toBase58(),
    userNo: userNo.toBase58(),
    daoUsdc: daoUsdc.toBase58(),
    creatorUsdc: creatorUsdc.toBase58(),
    isCreator,
    tokenProgram: TOKEN_PROGRAM_ID_STR,
  };
}

function encodeU64LE(n) {
  const bn = BigInt(n);
  if (bn < 0n || bn > 0xffffffffffffffffn) throw new Error(`u64 out of range: ${n}`);
  const buf = new Uint8Array(8);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, Number(bn & 0xffffffffn), true);
  dv.setUint32(4, Number((bn >> 32n) & 0xffffffffn), true);
  return buf;
}

/**
 * Build an unsigned Solana Devnet Legacy Transaction for `GV1FMGHR::swap`,
 * complete with ComputeBudget (1.4M CU) and idempotent ATA creation.
 */
export function buildUnsignedSwapTx({
  signerPubkeyStr,
  marketPdaStr,
  marketDecoded,
  direction,
  amountInRaw,
  minOutputRaw,
  recentBlockhash,
}) {
  const dirByte = SWAP_DIR_INDEX[direction];
  if (dirByte === undefined) throw new Error(`Invalid direction: ${direction}`);
  const amtIn = BigInt(amountInRaw);
  const minOut = BigInt(minOutputRaw);
  if (amtIn <= 0n) throw new Error("amountInRaw must be > 0");
  if (minOut < 0n) throw new Error("minOutputRaw must be >= 0");

  const programId = new PublicKey(PM_AMM_PROGRAM_ID);
  const signer = new PublicKey(signerPubkeyStr);
  const market = new PublicKey(marketPdaStr);
  const collateralMint = new PublicKey(marketDecoded.collateralMint || MUSDC_MINT);
  const yesMint = new PublicKey(marketDecoded.yesMint);
  const noMint = new PublicKey(marketDecoded.noMint);
  const vault = new PublicKey(marketDecoded.vault);
  const authority = new PublicKey(marketDecoded.authority);
  const dao = new PublicKey(PROTOCOL_DAO);

  const userCollateral = getAssociatedTokenAddressSync(collateralMint, signer, false);
  const userYes = getAssociatedTokenAddressSync(yesMint, signer, false);
  const userNo = getAssociatedTokenAddressSync(noMint, signer, false);
  const daoUsdc = getAssociatedTokenAddressSync(collateralMint, dao, true);
  const isCreator = authority.equals(signer);
  const creatorUsdc = isCreator ? programId : getAssociatedTokenAddressSync(collateralMint, authority, true);

  const ixs = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    createAssociatedTokenAccountIdempotentInstruction(signer, userCollateral, signer, collateralMint),
    createAssociatedTokenAccountIdempotentInstruction(signer, userYes, signer, yesMint),
    createAssociatedTokenAccountIdempotentInstruction(signer, userNo, signer, noMint),
    createAssociatedTokenAccountIdempotentInstruction(signer, daoUsdc, dao, collateralMint),
  ];
  if (!isCreator) {
    ixs.push(createAssociatedTokenAccountIdempotentInstruction(signer, creatorUsdc, authority, collateralMint));
  }

  const data = new Uint8Array(8 + 1 + 8 + 8);
  data.set(SWAP_DISCRIMINATOR, 0);
  data[8] = dirByte;
  data.set(encodeU64LE(amtIn), 9);
  data.set(encodeU64LE(minOut), 17);

  ixs.push(
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: signer, isSigner: true, isWritable: true },
        { pubkey: market, isSigner: false, isWritable: true },
        { pubkey: collateralMint, isSigner: false, isWritable: false },
        { pubkey: yesMint, isSigner: false, isWritable: true },
        { pubkey: noMint, isSigner: false, isWritable: true },
        { pubkey: vault, isSigner: false, isWritable: true },
        { pubkey: userCollateral, isSigner: false, isWritable: true },
        { pubkey: userYes, isSigner: false, isWritable: true },
        { pubkey: userNo, isSigner: false, isWritable: true },
        { pubkey: daoUsdc, isSigner: false, isWritable: true },
        { pubkey: creatorUsdc, isSigner: false, isWritable: !isCreator },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      ],
      data,
    }),
  );

  const tx = new Transaction({ feePayer: signer, recentBlockhash });
  tx.add(...ixs);
  const messageBytes = tx.serializeMessage();
  return {
    messageBytes,
    messageBase64: btoa(String.fromCharCode(...messageBytes)),
    accounts: {
      signer: signer.toBase58(),
      market: market.toBase58(),
      collateralMint: collateralMint.toBase58(),
      yesMint: yesMint.toBase58(),
      noMint: noMint.toBase58(),
      vault: vault.toBase58(),
      userCollateral: userCollateral.toBase58(),
      userYes: userYes.toBase58(),
      userNo: userNo.toBase58(),
      daoUsdc: daoUsdc.toBase58(),
      creatorUsdc: isCreator ? null : creatorUsdc.toBase58(),
    },
  };
}

function buildPmAmmSwapLegIxs({ signer, marketPdaStr, marketDecoded, direction, amountInRaw, minOutputRaw, seenAtas }) {
  const dirByte = SWAP_DIR_INDEX[direction];
  if (dirByte !== 0 && dirByte !== 1) throw new Error(`Only buy cover directions (usdcToYes/usdcToNo) allowed, got ${direction}`);
  const amtIn = BigInt(amountInRaw);
  const minOut = BigInt(minOutputRaw);
  if (amtIn < 10_000n || amtIn > 200_000_000n) throw new Error(`Leg amountInRaw out of bounds: ${amtIn}`);
  if (minOut <= 0n) throw new Error(`Leg minOutputRaw must be positive: ${minOut}`);

  const programId = new PublicKey(PM_AMM_PROGRAM_ID);
  const market = new PublicKey(marketPdaStr);
  const collateralMint = new PublicKey(marketDecoded.collateralMint || MAINNET_USDC_MINT);
  const yesMint = new PublicKey(marketDecoded.yesMint);
  const noMint = new PublicKey(marketDecoded.noMint);
  const vault = new PublicKey(marketDecoded.vault);
  const authority = new PublicKey(marketDecoded.authority);
  const dao = new PublicKey(PROTOCOL_DAO);

  const userCollateral = getAssociatedTokenAddressSync(collateralMint, signer, false);
  const userYes = getAssociatedTokenAddressSync(yesMint, signer, false);
  const userNo = getAssociatedTokenAddressSync(noMint, signer, false);
  const daoUsdc = getAssociatedTokenAddressSync(collateralMint, dao, true);
  const isCreator = authority.equals(signer);
  const creatorUsdc = isCreator ? programId : getAssociatedTokenAddressSync(collateralMint, authority, true);

  const ataIxs = [];
  const addAtaOnce = (ata, owner, mint) => {
    const key = `${ata.toBase58()}|${owner.toBase58()}|${mint.toBase58()}`;
    if (seenAtas.has(key)) return;
    seenAtas.add(key);
    ataIxs.push(createAssociatedTokenAccountIdempotentInstruction(signer, ata, owner, mint));
  };
  addAtaOnce(userCollateral, signer, collateralMint);
  addAtaOnce(userYes, signer, yesMint);
  addAtaOnce(userNo, signer, noMint);
  addAtaOnce(daoUsdc, dao, collateralMint);
  if (!isCreator) addAtaOnce(creatorUsdc, authority, collateralMint);

  const data = new Uint8Array(25);
  data.set(SWAP_DISCRIMINATOR, 0);
  data[8] = dirByte;
  data.set(encodeU64LE(amtIn), 9);
  data.set(encodeU64LE(minOut), 17);

  const swapIx = new TransactionInstruction({
    programId,
    keys: [
      { pubkey: signer, isSigner: true, isWritable: true },
      { pubkey: market, isSigner: false, isWritable: true },
      { pubkey: collateralMint, isSigner: false, isWritable: false },
      { pubkey: yesMint, isSigner: false, isWritable: true },
      { pubkey: noMint, isSigner: false, isWritable: true },
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: userCollateral, isSigner: false, isWritable: true },
      { pubkey: userYes, isSigner: false, isWritable: true },
      { pubkey: userNo, isSigner: false, isWritable: true },
      { pubkey: daoUsdc, isSigner: false, isWritable: true },
      { pubkey: creatorUsdc, isSigner: false, isWritable: !isCreator },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data,
  });

  return {
    ataIxs,
    swapIx,
    accounts: {
      signer: signer.toBase58(),
      market: market.toBase58(),
      collateralMint: collateralMint.toBase58(),
      yesMint: yesMint.toBase58(),
      noMint: noMint.toBase58(),
      vault: vault.toBase58(),
      userCollateral: userCollateral.toBase58(),
      userYes: userYes.toBase58(),
      userNo: userNo.toBase58(),
      daoUsdc: daoUsdc.toBase58(),
      creatorUsdc: isCreator ? null : creatorUsdc.toBase58(),
    },
  };
}

/**
 * Module A: Build a single atomic Legacy Solana Mainnet transaction composing:
 *  - Leg 1: Phoenix Perpetuals `PlaceMarketOrder` (IOC, ReduceOnly=128, minBaseLotsToFill=numBaseLots, bounded priceInTicks)
 *  - Leg 2: PREDICT `pm-AMM` `swap` (`usdcToYes` or `usdcToNo`)
 * Zero ALTs needed; fits inside 1,232 wire bytes and 1,400,000 CU.
 */
export function buildUnsignedAtomicBlendTx({
  signerPubkeyStr,
  subaccountIndex = 0,
  phoenixExchange,
  phoenixSymbol = "SOL",
  phoenixSide,
  numBaseLots,
  priceInTicks,
  marketPdaStr,
  marketDecoded,
  direction,
  amountInRaw,
  minOutputRaw,
  recentBlockhash,
}) {
  const mktInfo = phoenixExchange?.marketsBySymbol?.[phoenixSymbol];
  if (!mktInfo) throw new Error(`Missing Phoenix exchange metadata for ${phoenixSymbol}`);
  if (!phoenixExchange?.globalConfig || !phoenixExchange?.perpAssetMap) {
    throw new Error("Incomplete Phoenix exchange keys");
  }
  const signer = new PublicKey(signerPubkeyStr);
  const phxProg = new PublicKey(PHOENIX_PERPS_PROGRAM_ID);
  const phxLog = new PublicKey(PHOENIX_LOG_AUTHORITY);
  const phxGlobal = new PublicKey(phoenixExchange.globalConfig);
  const traderPdaStr = derivePhoenixTraderPda(signerPubkeyStr, 0, subaccountIndex);
  const traderPda = new PublicKey(traderPdaStr);

  const phxData = encodePhoenixPlaceMarketOrderIoc({
    side: phoenixSide,
    priceInTicks,
    numBaseLots,
    minBaseLotsToFill: numBaseLots,
    orderFlags: PHOENIX_ORDER_FLAG_REDUCE_ONLY,
  });

  const phxIx = new TransactionInstruction({
    programId: phxProg,
    keys: [
      { pubkey: phxProg, isSigner: false, isWritable: false },
      { pubkey: phxLog, isSigner: false, isWritable: false },
      { pubkey: phxGlobal, isSigner: false, isWritable: true },
      { pubkey: signer, isSigner: true, isWritable: false },
      { pubkey: traderPda, isSigner: false, isWritable: true },
      { pubkey: new PublicKey(phoenixExchange.perpAssetMap), isSigner: false, isWritable: true },
      ...phoenixExchange.globalTraderIndex.map((k) => ({ pubkey: new PublicKey(k), isSigner: false, isWritable: true })),
      ...phoenixExchange.activeTraderBuffer.map((k) => ({ pubkey: new PublicKey(k), isSigner: false, isWritable: true })),
      { pubkey: new PublicKey(mktInfo.marketPubkey), isSigner: false, isWritable: true },
      { pubkey: new PublicKey(mktInfo.splinePubkey), isSigner: false, isWritable: true },
    ],
    data: phxData,
  });

  const seenAtas = new Set();
  const swapLeg = buildPmAmmSwapLegIxs({
    signer,
    marketPdaStr,
    marketDecoded,
    direction,
    amountInRaw,
    minOutputRaw,
    seenAtas,
  });

  const tx = new Transaction({ feePayer: signer, recentBlockhash });
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }), phxIx, ...swapLeg.ataIxs, swapLeg.swapIx);
  const messageBytes = tx.serializeMessage();
  const wireBytesLength = 1 + 64 + messageBytes.length;
  if (wireBytesLength > MAX_SOLANA_LEGACY_WIRE_BYTES) {
    throw new Error(`Atomic Blend wire transaction too large: ${wireBytesLength} > ${MAX_SOLANA_LEGACY_WIRE_BYTES} bytes`);
  }

  return {
    txKind: "ATOMIC_PHOENIX_BLEND",
    wireBytesLength,
    messageBytes,
    messageBase64: btoa(String.fromCharCode(...messageBytes)),
    phoenix: {
      programId: PHOENIX_PERPS_PROGRAM_ID,
      symbol: phoenixSymbol,
      side: phoenixSide,
      sideLabel: phoenixSide === 0 ? "BID" : "ASK",
      numBaseLots: Number(numBaseLots),
      minBaseLotsToFill: Number(numBaseLots),
      priceInTicks: BigInt(priceInTicks).toString(),
      orderFlags: PHOENIX_ORDER_FLAG_REDUCE_ONLY,
      reduceOnly: true,
      subaccountIndex,
      traderPda: traderPdaStr,
      marketPubkey: mktInfo.marketPubkey,
      splinePubkey: mktInfo.splinePubkey,
    },
    accounts: swapLeg.accounts,
  };
}

/**
 * Module B: Build a single atomic Legacy Solana Mainnet transaction executing TWO distinct
 * PREDICT `pm-AMM` swaps (e.g., `$65 NO` + `$60 NO`) with deduplicated idempotent ATA creates.
 * Proven empirically at ~940-1,058 bytes and ~1.25-1.32M CU (strictly optimal under 1,232B / 1.4M CU).
 */
export function buildUnsignedTwoStrikeBundleTx({ signerPubkeyStr, legs, recentBlockhash }) {
  if (!Array.isArray(legs) || legs.length !== 2) {
    throw new Error("Two-strike atomic bundle requires exactly 2 distinct legs");
  }
  if (legs[0].marketPdaStr === legs[1].marketPdaStr) {
    throw new Error("Two-strike atomic bundle legs must target 2 distinct PREDICT pools");
  }
  const totalIn = BigInt(legs[0].amountInRaw) + BigInt(legs[1].amountInRaw);
  if (totalIn < 10_000n || totalIn > 200_000_000n) {
    throw new Error(`Two-strike total spend out of bounds [10000, 200000000]: ${totalIn}`);
  }
  const signer = new PublicKey(signerPubkeyStr);
  const seenAtas = new Set();
  const builtLegs = legs.map((leg) =>
    buildPmAmmSwapLegIxs({
      signer,
      marketPdaStr: leg.marketPdaStr,
      marketDecoded: leg.marketDecoded,
      direction: leg.direction,
      amountInRaw: leg.amountInRaw,
      minOutputRaw: leg.minOutputRaw,
      seenAtas,
    }),
  );

  const tx = new Transaction({ feePayer: signer, recentBlockhash });
  tx.add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    ...builtLegs[0].ataIxs,
    ...builtLegs[1].ataIxs,
    builtLegs[0].swapIx,
    builtLegs[1].swapIx,
  );
  const messageBytes = tx.serializeMessage();
  const wireBytesLength = 1 + 64 + messageBytes.length;
  if (wireBytesLength > MAX_SOLANA_LEGACY_WIRE_BYTES) {
    throw new Error(`Two-strike bundle wire transaction too large: ${wireBytesLength} > ${MAX_SOLANA_LEGACY_WIRE_BYTES} bytes`);
  }

  return {
    txKind: "TWO_STRIKE_BUNDLE",
    wireBytesLength,
    totalAmountInRaw: totalIn.toString(),
    messageBytes,
    messageBase64: btoa(String.fromCharCode(...messageBytes)),
    legs: builtLegs.map((b, i) => ({
      marketPda: legs[i].marketPdaStr,
      direction: legs[i].direction,
      amountInRaw: String(legs[i].amountInRaw),
      minOutputRaw: String(legs[i].minOutputRaw),
      accounts: b.accounts,
    })),
  };
}

/**
 * Module C: Build a standalone permissionless `GV1FMGHR::accrue` transaction for live Mainnet
 * dry-run verification of dynamic `pm-AMM` `dC_t` time-decay accrual (never accepted by relay).
 */
export function buildUnsignedAccrueTx({ signerPubkeyStr, marketPdaStr, recentBlockhash }) {
  const signer = new PublicKey(signerPubkeyStr);
  const market = new PublicKey(marketPdaStr);
  const tx = new Transaction({ feePayer: signer, recentBlockhash });
  tx.add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    new TransactionInstruction({
      programId: new PublicKey(PM_AMM_PROGRAM_ID),
      keys: [{ pubkey: market, isSigner: false, isWritable: true }],
      data: new Uint8Array(PM_AMM_ACCRUE_DISC),
    }),
  );
  const messageBytes = tx.serializeMessage();
  return {
    txKind: "PM_AMM_ACCRUE_PROBE",
    wireBytesLength: 1 + 64 + messageBytes.length,
    messageBytes,
    messageBase64: btoa(String.fromCharCode(...messageBytes)),
  };
}

/**
 * Build and sign an atomic Devnet practice top-up TX (optional micro-SOL + optional test mUSDC)
 * from ClearLine's dedicated Devnet Practice Reserve (`DEVNET_GAS_FUNDER_SECRET`).
 */
export function buildSignedPracticeFaucetTx({
  funderSecretArray,
  recipientPubkeyStr,
  lamports = 0,
  musdcRaw = 0n,
  recentBlockhash,
}) {
  const funder = Keypair.fromSecretKey(Uint8Array.from(funderSecretArray));
  const recipient = new PublicKey(recipientPubkeyStr);
  const mint = new PublicKey(MUSDC_MINT);
  const tx = new Transaction({ feePayer: funder.publicKey, recentBlockhash });

  if (lamports > 0) {
    tx.add(
      SystemProgram.transfer({
        fromPubkey: funder.publicKey,
        toPubkey: recipient,
        lamports,
      }),
    );
  }
  const amtMusdc = BigInt(musdcRaw || 0);
  if (amtMusdc > 0n) {
    const srcAta = getAssociatedTokenAddressSync(mint, funder.publicKey);
    const dstAta = getAssociatedTokenAddressSync(mint, recipient);
    tx.add(
      createAssociatedTokenAccountIdempotentInstruction(funder.publicKey, dstAta, recipient, mint),
      createTransferInstruction(srcAta, dstAta, funder.publicKey, amtMusdc),
    );
  }
  if (tx.instructions.length === 0) throw new Error("No transfer instructions to build");
  tx.sign(funder);
  const raw = tx.serialize();
  return {
    funderPubkey: funder.publicKey.toBase58(),
    rawBase64: btoa(String.fromCharCode(...raw)),
  };
}

export function buildSignedGasDripTx({ funderSecretArray, recipientPubkeyStr, lamports, recentBlockhash }) {
  return buildSignedPracticeFaucetTx({
    funderSecretArray,
    recipientPubkeyStr,
    lamports,
    musdcRaw: 0n,
    recentBlockhash,
  });
}

function readCompactU16(bytes, pos) {
  let val = 0;
  let shift = 0;
  let count = 0;
  while (true) {
    if (pos >= bytes.length || count >= 3) throw new Error("Truncated or invalid compact-u16");
    const b = bytes[pos++];
    val |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7;
    count++;
  }
  return [val, pos];
}

/**
 * Pure-JS Legacy Message verifier supporting 3 tightly bounded ClearLine transaction shapes:
 *  1. SINGLE_SWAP (Devnet & Mainnet): 1x GV1FMGHR::swap
 *  2. TWO_STRIKE_BUNDLE (Mainnet only, opt-in): 2x distinct GV1FMGHR::swap legs (<= 200 USDC total)
 *  3. ATOMIC_PHOENIX_BLEND (Mainnet only, opt-in): 1x Phoenix PlaceMarketOrder (IOC, ReduceOnly=128,
 *     minBaseLotsToFill=numBaseLots, bounded priceInTicks) strictly BEFORE 1x GV1FMGHR::swap.
 */
export function verifyClearLineMessageBytes(messageBytes, expected = {}) {
  const bytes = messageBytes instanceof Uint8Array ? messageBytes : new Uint8Array(messageBytes);
  if (bytes.length < 36) throw new Error("Transaction message too short");
  const wireBytesLength = 1 + 64 + bytes.length;
  if (wireBytesLength > MAX_SOLANA_LEGACY_WIRE_BYTES) {
    throw new Error(`Wire transaction exceeds Solana 1232-byte limit: ${wireBytesLength} bytes`);
  }

  const allowTwoStrikeBundle = Boolean(expected.allowTwoStrikeBundle);
  const allowAtomicPhoenixBlend = Boolean(expected.allowAtomicPhoenixBlend);
  const allowedPrograms = allowAtomicPhoenixBlend ? ALLOWLISTED_MAINNET_BUNDLE_PROGRAMS : ALLOWLISTED_SWAP_PROGRAMS;

  let pos = 0;
  const numReqSigs = bytes[pos++];
  if ((numReqSigs & 0x80) !== 0) throw new Error("Versioned v0 transactions not supported by swap verifier");
  const roSigned = bytes[pos++];
  const roUnsigned = bytes[pos++];
  if (numReqSigs !== 1) throw new Error(`Expected 1 required signer, got ${numReqSigs}`);
  if (roSigned !== 0) throw new Error(`Fee payer must be writable signer (roSigned must be 0, got ${roSigned})`);

  let numKeys;
  [numKeys, pos] = readCompactU16(bytes, pos);
  if (roUnsigned > numKeys - numReqSigs) {
    throw new Error(`Invalid readonly-unsigned count ${roUnsigned} for ${numKeys} keys`);
  }
  const writableUnsignedEnd = numKeys - roUnsigned;
  const isWritableIndex = (idx) => idx === 0 || (idx >= numReqSigs && idx < writableUnsignedEnd);
  if (pos + numKeys * 32 + 32 > bytes.length) throw new Error("Truncated account keys or blockhash");
  const keys = [];
  const rawKeys = [];
  for (let i = 0; i < numKeys; i++) {
    const slice = bytes.subarray(pos, pos + 32);
    rawKeys.push(slice);
    keys.push(encodeBase58(slice));
    pos += 32;
  }
  if (expected.signer && keys[0] !== expected.signer) {
    throw new Error(`Fee payer mismatch: got ${keys[0]}, expected ${expected.signer}`);
  }
  pos += 32; // recentBlockhash

  let numIxs;
  [numIxs, pos] = readCompactU16(bytes, pos);
  const maxIxs = allowTwoStrikeBundle ? 10 : allowAtomicPhoenixBlend ? 8 : 7;
  if (numIxs < 1 || numIxs > maxIxs) {
    throw new Error(`Unexpected instruction count: ${numIxs} (expected 1..${maxIxs})`);
  }

  const swaps = [];
  let phoenixFound = null;
  let phoenixCount = 0;
  let computeBudgetCount = 0;
  const ataInstructions = [];
  const maxAtas = allowTwoStrikeBundle ? 7 : 5;

  for (let i = 0; i < numIxs; i++) {
    if (pos >= bytes.length) throw new Error("Truncated instruction header");
    const progIdx = bytes[pos++];
    if (progIdx >= keys.length) throw new Error("Instruction program index out of bounds");
    const programId = keys[progIdx];
    if (!allowedPrograms.has(programId)) {
      throw new Error(`Disallowed program in swap tx: ${programId}`);
    }
    let acctLen;
    [acctLen, pos] = readCompactU16(bytes, pos);
    if (pos + acctLen > bytes.length) throw new Error("Truncated instruction accounts");
    const acctIndices = Array.from(bytes.subarray(pos, pos + acctLen));
    for (const idx of acctIndices) {
      if (idx >= keys.length) throw new Error("Instruction account index out of bounds");
    }
    pos += acctLen;
    let dataLen;
    [dataLen, pos] = readCompactU16(bytes, pos);
    if (pos + dataLen > bytes.length) throw new Error("Truncated instruction data");
    const data = bytes.subarray(pos, pos + dataLen);
    pos += dataLen;

    if (programId === COMPUTE_BUDGET_PROGRAM_ID_STR) {
      computeBudgetCount++;
      if (computeBudgetCount > 1) throw new Error("Multiple ComputeBudget instructions not allowed");
      if (acctIndices.length !== 0) throw new Error("ComputeBudget instruction must have 0 accounts");
      if (data.length !== 5 || data[0] !== 2) {
        throw new Error("Only ComputeBudget SetComputeUnitLimit (tag 2) is allowed");
      }
      const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
      const units = dv.getUint32(1, true);
      if (units === 0 || units > 1_400_000) throw new Error(`Invalid compute unit limit: ${units}`);
    } else if (programId === ATA_PROGRAM_ID_STR) {
      if (ataInstructions.length >= maxAtas) throw new Error("Too many ATA instructions in swap tx");
      if (data.length !== 1 || data[0] !== 1) {
        throw new Error("Only ATA CreateIdempotent ([1]) is allowed");
      }
      if (acctIndices.length !== 6 || acctIndices[0] !== 0) {
        throw new Error("ATA instruction must have 6 accounts with fee payer at index 0");
      }
      if (!isWritableIndex(acctIndices[1])) {
        throw new Error("ATA instruction target account must be writable");
      }
      if (keys[acctIndices[4]] !== SYSTEM_PROGRAM_ID_STR || keys[acctIndices[5]] !== TOKEN_PROGRAM_ID_STR) {
        throw new Error("ATA instruction has invalid System/Token program accounts");
      }
      const ataAddr = keys[acctIndices[1]];
      const ataOwner = keys[acctIndices[2]];
      const ataMint = keys[acctIndices[3]];
      const canonicalAta = getCanonicalAtaAddress(ataMint, ataOwner, true);
      if (ataAddr !== canonicalAta) {
        throw new Error(`Non-canonical ATA address ${ataAddr} (expected ${canonicalAta})`);
      }
      if (expected.allowedAtaOwners && !expected.allowedAtaOwners.includes(ataOwner)) {
        throw new Error(`Unexpected ATA owner in swap tx: ${ataOwner}`);
      }
      if (expected.allowedAtaMints && !expected.allowedAtaMints.includes(ataMint)) {
        throw new Error(`Unexpected ATA mint in swap tx: ${ataMint}`);
      }
      ataInstructions.push({ ataAddr, ataOwner, ataMint });
    } else if (programId === PHOENIX_PERPS_PROGRAM_ID) {
      phoenixCount++;
      if (!allowAtomicPhoenixBlend) {
        throw new Error("Phoenix instruction not allowed in this transaction mode");
      }
      if (phoenixCount > 1) throw new Error("Multiple Phoenix instructions not allowed");
      const ex = expected.phoenixExchange;
      const sym = expected.phoenixSymbol || "SOL";
      const mktInfo = ex?.marketsBySymbol?.[sym];
      if (!ex || !mktInfo) {
        throw new Error(`Missing verified Phoenix exchange metadata for ${sym} (fail-closed)`);
      }
      const decodedPhx = decodePhoenixPlaceMarketOrderIoc(data);
      const expectedAccLen = 6 + ex.globalTraderIndex.length + ex.activeTraderBuffer.length + 2;
      if (acctIndices.length !== expectedAccLen) {
        throw new Error(`Unexpected Phoenix account count: ${acctIndices.length} (expected ${expectedAccLen})`);
      }
      const phxAccs = acctIndices.map((idx) => keys[idx]);
      if (phxAccs[0] !== PHOENIX_PERPS_PROGRAM_ID) throw new Error("Phoenix account[0] must be Phoenix program");
      if (isWritableIndex(acctIndices[0])) throw new Error("Phoenix account[0] (program) must be readonly");
      if (phxAccs[1] !== PHOENIX_LOG_AUTHORITY) throw new Error("Phoenix account[1] must be log authority");
      if (isWritableIndex(acctIndices[1])) throw new Error("Phoenix account[1] (logAuthority) must be readonly");
      if (phxAccs[2] !== ex.globalConfig) throw new Error("Phoenix account[2] mismatch (globalConfig)");
      if (!isWritableIndex(acctIndices[2])) throw new Error("Phoenix globalConfig must be writable");
      if (acctIndices[3] !== 0) throw new Error("Phoenix trader signer account must be fee payer (index 0)");
      const traderPdaAddr = phxAccs[4];
      if (!isWritableIndex(acctIndices[4])) throw new Error("Phoenix traderAccount PDA must be writable");

      // Bind traderAccount PDA strictly to fee payer + valid subaccountIndex
      let matchedSub = null;
      if (expected.subaccountIndex != null) {
        const expPda = derivePhoenixTraderPda(keys[0], 0, Number(expected.subaccountIndex));
        if (traderPdaAddr !== expPda) {
          throw new Error(`Phoenix traderAccount mismatch: got ${traderPdaAddr}, expected ${expPda}`);
        }
        matchedSub = Number(expected.subaccountIndex);
      } else {
        for (let sub = 0; sub < 32; sub++) {
          if (derivePhoenixTraderPda(keys[0], 0, sub) === traderPdaAddr) {
            matchedSub = sub;
            break;
          }
        }
        if (matchedSub === null) {
          throw new Error(`Phoenix traderAccount ${traderPdaAddr} does not derive from signer ${keys[0]} (sub 0..31)`);
        }
      }

      if (phxAccs[5] !== ex.perpAssetMap) throw new Error("Phoenix account[5] mismatch (perpAssetMap)");
      if (!isWritableIndex(acctIndices[5])) throw new Error("Phoenix perpAssetMap must be writable");
      let cursor = 6;
      for (const expGti of ex.globalTraderIndex) {
        if (phxAccs[cursor] !== expGti || !isWritableIndex(acctIndices[cursor])) {
          throw new Error(`Phoenix globalTraderIndex account mismatch at index ${cursor}`);
        }
        cursor++;
      }
      for (const expAtb of ex.activeTraderBuffer) {
        if (phxAccs[cursor] !== expAtb || !isWritableIndex(acctIndices[cursor])) {
          throw new Error(`Phoenix activeTraderBuffer account mismatch at index ${cursor}`);
        }
        cursor++;
      }
      if (phxAccs[cursor] !== mktInfo.marketPubkey || !isWritableIndex(acctIndices[cursor])) {
        throw new Error(`Phoenix orderbook mismatch: got ${phxAccs[cursor]}, expected ${mktInfo.marketPubkey}`);
      }
      cursor++;
      if (phxAccs[cursor] !== mktInfo.splinePubkey || !isWritableIndex(acctIndices[cursor])) {
        throw new Error(`Phoenix splineCollection mismatch: got ${phxAccs[cursor]}, expected ${mktInfo.splinePubkey}`);
      }

      if (expected.phoenixSide != null && decodedPhx.side !== Number(expected.phoenixSide)) {
        throw new Error(`Phoenix side mismatch: got ${decodedPhx.side}, expected ${expected.phoenixSide}`);
      }
      if (expected.phoenixNumBaseLots != null && decodedPhx.numBaseLots !== Number(expected.phoenixNumBaseLots)) {
        throw new Error(`Phoenix numBaseLots mismatch: got ${decodedPhx.numBaseLots}, expected ${expected.phoenixNumBaseLots}`);
      }
      if (expected.phoenixPriceBounds) {
        const ticksBig = BigInt(decodedPhx.priceInTicks);
        if (expected.phoenixPriceBounds.minTicks != null && ticksBig < BigInt(expected.phoenixPriceBounds.minTicks)) {
          throw new Error(`Phoenix priceInTicks ${ticksBig} below allowed floor ${expected.phoenixPriceBounds.minTicks}`);
        }
        if (expected.phoenixPriceBounds.maxTicks != null && ticksBig > BigInt(expected.phoenixPriceBounds.maxTicks)) {
          throw new Error(`Phoenix priceInTicks ${ticksBig} above allowed ceiling ${expected.phoenixPriceBounds.maxTicks}`);
        }
      }

      phoenixFound = {
        ixOrder: i,
        programId,
        symbol: sym,
        traderPda: traderPdaAddr,
        subaccountIndex: matchedSub,
        marketPubkey: mktInfo.marketPubkey,
        splinePubkey: mktInfo.splinePubkey,
        ...decodedPhx,
      };
    } else if (programId === PM_AMM_PROGRAM_ID) {
      const maxSwaps = allowTwoStrikeBundle ? 2 : 1;
      if (swaps.length >= maxSwaps) throw new Error("Multiple pm-AMM instructions not allowed");
      if (data.length !== 25) throw new Error(`Unexpected pm-AMM ix data length: ${data.length}`);
      if (acctIndices.length !== 12) throw new Error(`Unexpected pm-AMM swap account count: ${acctIndices.length} (expected 12)`);
      for (let d = 0; d < 8; d++) {
        if (data[d] !== SWAP_DISCRIMINATOR[d]) throw new Error("pm-AMM instruction is not swap");
      }
      if (acctIndices[0] !== 0) throw new Error("Swap signer account must be fee payer (index 0)");
      const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
      const dirByte = data[8];
      if (dirByte !== 0 && dirByte !== 1) {
        throw new Error(`Disallowed swap direction byte: ${dirByte} (only 0=usdcToYes, 1=usdcToNo allowed)`);
      }
      const amountInRaw = BigInt(dv.getUint32(9, true)) | (BigInt(dv.getUint32(13, true)) << 32n);
      const minOutputRaw = BigInt(dv.getUint32(17, true)) | (BigInt(dv.getUint32(21, true)) << 32n);
      if (amountInRaw < 10_000n || amountInRaw > 200_000_000n) {
        throw new Error(`Swap amountInRaw out of bounds [10000, 200000000]: ${amountInRaw}`);
      }
      if (minOutputRaw <= 0n) {
        throw new Error(`Swap minOutputRaw must be positive, got ${minOutputRaw}`);
      }
      const swapAccounts = {
        signer: keys[acctIndices[0]],
        market: keys[acctIndices[1]],
        collateralMint: keys[acctIndices[2]],
        yesMint: keys[acctIndices[3]],
        noMint: keys[acctIndices[4]],
        vault: keys[acctIndices[5]],
        userCollateral: keys[acctIndices[6]],
        userYes: keys[acctIndices[7]],
        userNo: keys[acctIndices[8]],
        daoUsdc: keys[acctIndices[9]],
        creatorUsdc: keys[acctIndices[10]],
        tokenProgram: keys[acctIndices[11]],
      };
      if (swapAccounts.tokenProgram !== TOKEN_PROGRAM_ID_STR) {
        throw new Error(`Invalid token program in swap ix: ${swapAccounts.tokenProgram}`);
      }
      const mustWrite = [0, 1, 3, 4, 5, 6, 7, 8, 9];
      for (const slot of mustWrite) {
        if (!isWritableIndex(acctIndices[slot])) {
          throw new Error(`Swap account index ${slot} must be writable in message header`);
        }
      }
      const creatorIsProgramPlaceholder = swapAccounts.creatorUsdc === PM_AMM_PROGRAM_ID;
      if (!creatorIsProgramPlaceholder && !isWritableIndex(acctIndices[10])) {
        throw new Error("Swap creatorUsdc ATA must be writable for non-creator signer");
      }
      if (creatorIsProgramPlaceholder && isWritableIndex(acctIndices[10])) {
        throw new Error("Swap creatorUsdc program placeholder must be readonly for creator signer");
      }
      if (isWritableIndex(acctIndices[2])) throw new Error("Swap collateralMint account must be readonly");
      if (isWritableIndex(acctIndices[11])) throw new Error("Swap tokenProgram account must be readonly");

      swaps.push({
        ixOrder: i,
        programId,
        signer: swapAccounts.signer,
        market: swapAccounts.market,
        collateralMint: swapAccounts.collateralMint,
        dirByte,
        amountInRaw: amountInRaw.toString(),
        minOutputRaw: minOutputRaw.toString(),
        accounts: swapAccounts,
      });
    }
  }

  if (pos !== bytes.length) throw new Error("Trailing unexpected bytes in transaction message");
  if (swaps.length === 0) throw new Error("Expected at least 1 GV1FMGHR::swap instruction");
  if (phoenixFound && swaps.length !== 1) {
    throw new Error("Atomic Phoenix Blend must pair 1 Phoenix trim with exactly 1 PREDICT swap");
  }
  if (phoenixFound && phoenixFound.ixOrder >= swaps[0].ixOrder) {
    throw new Error("Atomic Phoenix Blend requires Phoenix PlaceMarketOrder strictly before PREDICT swap");
  }
  if (swaps.length === 2 && swaps[0].market === swaps[1].market) {
    throw new Error("Two-strike atomic bundle must target 2 distinct PREDICT markets");
  }

  let totalAmountInRaw = 0n;
  const allowedAtasUnion = new Set();
  let verifiedMetadataCount = 0;

  for (const s of swaps) {
    totalAmountInRaw += BigInt(s.amountInRaw);
    const expUserCol = getCanonicalAtaAddress(s.accounts.collateralMint, s.signer, false);
    const expUserYes = getCanonicalAtaAddress(s.accounts.yesMint, s.signer, false);
    const expUserNo = getCanonicalAtaAddress(s.accounts.noMint, s.signer, false);
    const expDaoUsdc = getCanonicalAtaAddress(s.accounts.collateralMint, PROTOCOL_DAO, true);
    if (s.accounts.userCollateral !== expUserCol) throw new Error("Swap userCollateral is not signer canonical ATA");
    if (s.accounts.userYes !== expUserYes) throw new Error("Swap userYes is not signer canonical ATA");
    if (s.accounts.userNo !== expUserNo) throw new Error("Swap userNo is not signer canonical ATA");
    if (s.accounts.daoUsdc !== expDaoUsdc) throw new Error("Swap daoUsdc is not protocol DAO canonical ATA");

    if (expected.allowedMarkets && !expected.allowedMarkets.includes(s.market)) {
      throw new Error(`Market not allowlisted for cluster: ${s.market}`);
    }
    if (expected.collateralMint && s.collateralMint !== expected.collateralMint) {
      throw new Error(`Collateral mint mismatch: got ${s.collateralMint}, expected ${expected.collateralMint}`);
    }

    const marketDecoded =
      (swaps.length === 1 && expected.marketDecoded) ||
      (expected.marketMap instanceof Map ? expected.marketMap.get(s.market) : expected.marketMap?.[s.market]) ||
      null;
    if (expected.requireMarketMetadata && !marketDecoded) {
      throw new Error(`Missing verified on-chain market metadata for pool: ${s.market}`);
    }
    if (marketDecoded) {
      verifiedMetadataCount++;
      const exp = deriveExpectedSwapAccounts({
        signerPubkeyStr: s.signer,
        marketPdaStr: s.market,
        marketDecoded,
      });
      const metaChecks = [
        ["collateralMint", exp.collateralMint],
        ["yesMint", exp.yesMint],
        ["noMint", exp.noMint],
        ["vault", exp.vault],
        ["userCollateral", exp.userCollateral],
        ["userYes", exp.userYes],
        ["userNo", exp.userNo],
        ["daoUsdc", exp.daoUsdc],
        ["creatorUsdc", exp.creatorUsdc],
        ["tokenProgram", exp.tokenProgram],
      ];
      for (const [field, expAddr] of metaChecks) {
        if (s.accounts[field] !== expAddr) {
          throw new Error(`Swap account '${field}' mismatch: got ${s.accounts[field]}, expected ${expAddr}`);
        }
      }
      allowedAtasUnion.add(`${exp.userCollateral}|${exp.signer}|${exp.collateralMint}`);
      allowedAtasUnion.add(`${exp.userYes}|${exp.signer}|${exp.yesMint}`);
      allowedAtasUnion.add(`${exp.userNo}|${exp.signer}|${exp.noMint}`);
      allowedAtasUnion.add(`${exp.daoUsdc}|${PROTOCOL_DAO}|${exp.collateralMint}`);
      if (!exp.isCreator) {
        allowedAtasUnion.add(`${exp.creatorUsdc}|${exp.authority}|${exp.collateralMint}`);
      }
    }
  }

  if (totalAmountInRaw > 200_000_000n) {
    throw new Error(`Total swap spend across legs exceeds 200 USDC cap: ${totalAmountInRaw}`);
  }
  if (verifiedMetadataCount === swaps.length && swaps.length > 0) {
    for (const ata of ataInstructions) {
      const tuple = `${ata.ataAddr}|${ata.ataOwner}|${ata.ataMint}`;
      if (!allowedAtasUnion.has(tuple)) {
        throw new Error(`ATA instruction targets non-allowlisted account/owner/mint: ${ata.ataAddr}`);
      }
    }
  }

  const primary = swaps[0];
  if (swaps.length === 1) {
    if (expected.market && primary.market !== expected.market) {
      throw new Error(`Market mismatch: got ${primary.market}, expected ${expected.market}`);
    }
    if (expected.dirByte != null && primary.dirByte !== Number(expected.dirByte)) {
      throw new Error(`Direction mismatch: got ${primary.dirByte}, expected ${expected.dirByte}`);
    }
    if (expected.amountInRaw != null && primary.amountInRaw !== String(expected.amountInRaw)) {
      throw new Error(`amountIn mismatch: got ${primary.amountInRaw}, expected ${expected.amountInRaw}`);
    }
    if (expected.minOutputRaw != null && primary.minOutputRaw !== String(expected.minOutputRaw)) {
      throw new Error(`minOutput mismatch: got ${primary.minOutputRaw}, expected ${expected.minOutputRaw}`);
    }
  }

  const txKind = phoenixFound ? "ATOMIC_PHOENIX_BLEND" : swaps.length === 2 ? "TWO_STRIKE_BUNDLE" : "SINGLE_SWAP";
  const result = {
    txKind,
    wireBytesLength,
    programId: primary.programId,
    signer: primary.signer,
    market: primary.market,
    collateralMint: primary.collateralMint,
    dirByte: primary.dirByte,
    amountInRaw: primary.amountInRaw,
    minOutputRaw: primary.minOutputRaw,
    totalAmountInRaw: totalAmountInRaw.toString(),
    accounts: primary.accounts,
    swaps,
    phoenix: phoenixFound,
  };
  Object.defineProperty(result, "signerRawBytes", { value: rawKeys[0], enumerable: false });
  return result;
}

/**
 * Backward-compatible single-swap Legacy Message verifier.
 */
export function verifySwapMessageBytes(messageBytes, expected = {}) {
  return verifyClearLineMessageBytes(messageBytes, {
    ...expected,
    allowTwoStrikeBundle: false,
    allowAtomicPhoenixBlend: false,
  });
}

/**
 * Parse a serialized base64 Solana Legacy wire transaction and verify all instructions,
 * canonical ATAs, Phoenix ReduceOnly IOC bounds (Mainnet atomic blend), and on-chain market metas.
 */
export function verifyWireTransactionForRelay(
  base64WireTx,
  {
    cluster = "devnet",
    allowedMarkets = null,
    marketMap = null,
    phoenixExchange = null,
    phoenixPriceBounds = null,
    requireNonZeroSig = false,
    requireMarketMetadata = false,
    allowMainnetBundles = cluster === "mainnet-beta",
  } = {},
) {
  let wire;
  try {
    wire = decodeBase64(base64WireTx);
  } catch {
    throw new Error("Invalid base64 transaction payload");
  }
  if (wire.length < 1 + 64 + 36) throw new Error("Serialized wire transaction too short");
  if (wire.length > MAX_SOLANA_LEGACY_WIRE_BYTES) {
    throw new Error(`Wire transaction exceeds 1232 bytes (${wire.length})`);
  }
  const [sigCount, posAfterCount] = readCompactU16(wire, 0);
  if (sigCount !== 1) throw new Error(`Expected exactly 1 signature on wire tx, got ${sigCount}`);
  const sigStart = posAfterCount;
  const msgStart = sigStart + 64;
  if (msgStart >= wire.length) throw new Error("Wire transaction missing message bytes");
  const signatureBytes = wire.subarray(sigStart, msgStart);
  if (requireNonZeroSig && !signatureBytes.some((b) => b !== 0)) {
    throw new Error("Transaction signature is empty (all zeros)");
  }
  const messageBytes = wire.subarray(msgStart);
  const expectedMint = cluster === "mainnet-beta" ? MAINNET_USDC_MINT : MUSDC_MINT;
  const verified = verifyClearLineMessageBytes(messageBytes, {
    collateralMint: expectedMint,
    allowedMarkets,
    marketMap,
    requireMarketMetadata,
    allowTwoStrikeBundle: cluster === "mainnet-beta" && allowMainnetBundles,
    allowAtomicPhoenixBlend: cluster === "mainnet-beta" && allowMainnetBundles && Boolean(phoenixExchange),
    phoenixExchange: cluster === "mainnet-beta" ? phoenixExchange : null,
    phoenixPriceBounds: cluster === "mainnet-beta" ? phoenixPriceBounds : null,
  });
  const out = {
    ...verified,
    signatureBytes,
    messageBytes,
  };
  Object.defineProperty(out, "signerRawBytes", { value: verified.signerRawBytes, enumerable: false });
  return out;
}

/**
 * Full cryptographic + structural verification for signed wire transactions relayed via
 * `/api/rpc/devnet` or `/api/rpc/mainnet`.
 */
export async function verifySignedWireTransactionForRelay(base64WireTx, opts = {}) {
  const verified = verifyWireTransactionForRelay(base64WireTx, {
    ...opts,
    requireNonZeroSig: true,
    requireMarketMetadata: opts.requireMarketMetadata !== false,
  });
  const pubKey = await crypto.subtle.importKey(
    "raw",
    verified.signerRawBytes,
    { name: "Ed25519" },
    false,
    ["verify"],
  );
  const sigValid = await crypto.subtle.verify(
    "Ed25519",
    pubKey,
    verified.signatureBytes,
    verified.messageBytes,
  );
  if (!sigValid) {
    throw new Error("Invalid Ed25519 signature on serialized wire transaction");
  }
  return verified;
}

/**
 * Decode Phoenix Eternal `PlaceMarketOrder` `Program return:` 64-byte MatchingEngineResponse
 * to extract exact filled base lots (`u64[24..32]`) and filled quote atoms (`u64[32..40]`).
 */
export function decodePhoenixProgramReturn(logs, baseLotsDecimals = 2) {
  const prefix = `Program return: ${PHOENIX_PERPS_PROGRAM_ID} `;
  const line = (Array.isArray(logs) ? logs : []).find((l) => typeof l === "string" && l.startsWith(prefix));
  if (!line) return null;
  try {
    const b64 = line.slice(prefix.length).trim();
    const buf = decodeBase64(b64);
    if (buf.length < 40) return null;
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const readU64 = (off) => BigInt(dv.getUint32(off, true)) | (BigInt(dv.getUint32(off + 4, true)) << 32n);
    const filledBaseLots = Number(readU64(24));
    const filledQuoteAtoms = Number(readU64(32));
    const filledBaseUi = filledBaseLots / 10 ** baseLotsDecimals;
    const filledQuoteUsd = filledQuoteAtoms / 1e6;
    const avgFillPriceUsd = filledBaseUi > 0 ? Math.round((filledQuoteUsd / filledBaseUi) * 1e6) / 1e6 : null;
    return {
      found: true,
      filledBaseLots,
      filledBaseUi,
      filledQuoteAtoms,
      filledQuoteUsd: Math.round(filledQuoteUsd * 1e6) / 1e6,
      avgFillPriceUsd,
    };
  } catch {
    return null;
  }
}

/**
 * Decode SPL Token account balance (`u64` at byte offset 64) from base64 RPC account data.
 */
export function decodeSplTokenAmount(base64AccountData, decimals = 6) {
  if (!base64AccountData || typeof base64AccountData !== "string") return null;
  try {
    const buf = decodeBase64(base64AccountData);
    if (buf.length < 72) return null;
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const raw = BigInt(dv.getUint32(64, true)) | (BigInt(dv.getUint32(68, true)) << 32n);
    return {
      raw: raw.toString(),
      rawBigInt: raw,
      ui: Number(raw) / 10 ** decimals,
    };
  } catch {
    return null;
  }
}

/**
 * Strictly validate Solana JSON-RPC `simulateTransaction` response schema against
 * the official Solana RPC spec and check expected program invocation/success counts.
 */
export function parseSimulateRpcResult(simRes, programIdOrOpts = PM_AMM_PROGRAM_ID) {
  const opts =
    typeof programIdOrOpts === "string"
      ? { programId: programIdOrOpts, expectedPmAmmSuccessCount: 1, expectPhoenixSuccess: false }
      : {
          programId: programIdOrOpts?.programId || PM_AMM_PROGRAM_ID,
          expectedPmAmmSuccessCount: programIdOrOpts?.expectedPmAmmSuccessCount ?? 1,
          expectPhoenixSuccess: Boolean(programIdOrOpts?.expectPhoenixSuccess),
          baseLotsDecimals: programIdOrOpts?.baseLotsDecimals ?? 2,
        };

  if (!simRes || typeof simRes !== "object" || Array.isArray(simRes)) {
    throw new Error("Malformed RPC simulateTransaction response (not an object)");
  }
  const slot = simRes?.context?.slot;
  const val = simRes?.value;
  if (!Number.isInteger(slot) || slot <= 0) {
    throw new Error("Malformed RPC simulateTransaction response (invalid context.slot)");
  }
  if (!val || typeof val !== "object" || Array.isArray(val)) {
    throw new Error("Malformed RPC simulateTransaction response (missing value object)");
  }
  if (!("err" in val) || !("logs" in val) || !("unitsConsumed" in val)) {
    throw new Error("Malformed RPC simulateTransaction response (missing required err/logs/unitsConsumed fields)");
  }
  const errVal = val.err;
  const validErr =
    errVal === null ||
    (typeof errVal === "string" && errVal.length > 0) ||
    (typeof errVal === "object" && !Array.isArray(errVal) && Object.keys(errVal).length > 0);
  if (!validErr) {
    throw new Error("Malformed RPC simulateTransaction response (invalid err type)");
  }
  const logsVal = val.logs;
  const validLogs =
    (logsVal === null && errVal !== null) ||
    (Array.isArray(logsVal) && logsVal.every((l) => typeof l === "string"));
  if (!validLogs) {
    throw new Error("Malformed RPC simulateTransaction response (invalid logs field)");
  }
  const cuVal = val.unitsConsumed;
  const validCu =
    (cuVal === null && errVal !== null) ||
    (Number.isInteger(cuVal) && cuVal >= 0);
  if (!validCu) {
    throw new Error("Malformed RPC simulateTransaction response (invalid unitsConsumed field)");
  }

  const logs = Array.isArray(logsVal) ? logsVal : [];
  const pmAmmInvokeCount = logs.filter((l) => l.includes(`Program ${opts.programId} invoke [1]`)).length;
  const pmAmmSuccessCount = logs.filter((l) => l.includes(`Program ${opts.programId} success`)).length;
  const pmAmmInvoked = logs.some((l) => l.includes(`Program ${opts.programId} invoke`));
  const pmAmmSucceeded = pmAmmSuccessCount >= opts.expectedPmAmmSuccessCount;

  const phoenixInvoked = logs.some((l) => l.includes(`Program ${PHOENIX_PERPS_PROGRAM_ID} invoke [1]`));
  const phoenixSucceeded = logs.some(
    (l) => l.includes(`Program ${PHOENIX_PERPS_PROGRAM_ID} success`) && logs.some((x) => x.includes(`Program return: ${PHOENIX_PERPS_PROGRAM_ID}`)),
  );
  const phoenixReturn = decodePhoenixProgramReturn(logs, opts.baseLotsDecimals);

  const simulationPassed =
    errVal === null &&
    typeof cuVal === "number" &&
    cuVal > 0 &&
    pmAmmSucceeded &&
    (!opts.expectPhoenixSuccess || (phoenixSucceeded && phoenixReturn !== null && phoenixReturn.filledBaseLots > 0));

  return {
    slot,
    err: errVal,
    logs: logs.slice(-50),
    logsWasNull: logsVal === null,
    unitsConsumed: cuVal,
    accounts: Array.isArray(val.accounts) ? val.accounts : null,
    pmAmmInvoked,
    pmAmmInvokeCount,
    pmAmmSuccessCount,
    pmAmmSucceeded,
    phoenixInvoked,
    phoenixSucceeded,
    phoenixReturn,
    simulationPassed,
  };
}
