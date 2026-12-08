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

export const ALLOWLISTED_SWAP_PROGRAMS = new Set([
  COMPUTE_BUDGET_PROGRAM_ID_STR,
  ATA_PROGRAM_ID_STR,
  PM_AMM_PROGRAM_ID,
]);

export function getCanonicalAtaAddress(mintStr, ownerStr, allowOwnerOffCurve = false) {
  return getAssociatedTokenAddressSync(new PublicKey(mintStr), new PublicKey(ownerStr), allowOwnerOffCurve).toBase58();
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
 * Pure-JS Legacy Message verifier: ensures a transaction message contains ONLY
 * allowlisted programs, bounded instruction counts, canonical ATAs, and all 12
 * verified `GV1FMGHR::swap` account metas + quote bounds before signing or relaying.
 */
export function verifySwapMessageBytes(messageBytes, expected = {}) {
  const bytes = messageBytes instanceof Uint8Array ? messageBytes : new Uint8Array(messageBytes);
  if (bytes.length < 36) throw new Error("Transaction message too short");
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
  if (numIxs < 1 || numIxs > 7) {
    throw new Error(`Unexpected instruction count: ${numIxs} (expected 1..7)`);
  }

  let swapFound = null;
  let swapCount = 0;
  let computeBudgetCount = 0;
  const ataInstructions = [];

  for (let i = 0; i < numIxs; i++) {
    if (pos >= bytes.length) throw new Error("Truncated instruction header");
    const progIdx = bytes[pos++];
    if (progIdx >= keys.length) throw new Error("Instruction program index out of bounds");
    const programId = keys[progIdx];
    if (!ALLOWLISTED_SWAP_PROGRAMS.has(programId)) {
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
      if (ataInstructions.length >= 5) throw new Error("Too many ATA instructions in swap tx");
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
    } else if (programId === PM_AMM_PROGRAM_ID) {
      swapCount++;
      if (swapCount > 1) throw new Error("Multiple pm-AMM instructions not allowed");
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
      // Verify Legacy header writable/readonly flags on all 12 swap accounts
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
      swapFound = {
        programId,
        signer: swapAccounts.signer,
        market: swapAccounts.market,
        collateralMint: swapAccounts.collateralMint,
        dirByte,
        amountInRaw: amountInRaw.toString(),
        minOutputRaw: minOutputRaw.toString(),
        accounts: swapAccounts,
      };
      Object.defineProperty(swapFound, "signerRawBytes", { value: rawKeys[0], enumerable: false });
    }
  }

  if (pos !== bytes.length) throw new Error("Trailing unexpected bytes in transaction message");
  if (!swapFound || swapCount !== 1) throw new Error("Expected exactly 1 GV1FMGHR::swap instruction");

  // Always verify signer + DAO canonical ATAs even when full marketDecoded is omitted
  const expUserCol = getCanonicalAtaAddress(swapFound.accounts.collateralMint, swapFound.signer, false);
  const expUserYes = getCanonicalAtaAddress(swapFound.accounts.yesMint, swapFound.signer, false);
  const expUserNo = getCanonicalAtaAddress(swapFound.accounts.noMint, swapFound.signer, false);
  const expDaoUsdc = getCanonicalAtaAddress(swapFound.accounts.collateralMint, PROTOCOL_DAO, true);
  if (swapFound.accounts.userCollateral !== expUserCol) throw new Error("Swap userCollateral is not signer canonical ATA");
  if (swapFound.accounts.userYes !== expUserYes) throw new Error("Swap userYes is not signer canonical ATA");
  if (swapFound.accounts.userNo !== expUserNo) throw new Error("Swap userNo is not signer canonical ATA");
  if (swapFound.accounts.daoUsdc !== expDaoUsdc) throw new Error("Swap daoUsdc is not protocol DAO canonical ATA");

  if (expected.market && swapFound.market !== expected.market) {
    throw new Error(`Market mismatch: got ${swapFound.market}, expected ${expected.market}`);
  }
  if (expected.allowedMarkets && !expected.allowedMarkets.includes(swapFound.market)) {
    throw new Error(`Market not allowlisted for cluster: ${swapFound.market}`);
  }
  if (expected.collateralMint && swapFound.collateralMint !== expected.collateralMint) {
    throw new Error(`Collateral mint mismatch: got ${swapFound.collateralMint}, expected ${expected.collateralMint}`);
  }
  if (expected.dirByte != null && swapFound.dirByte !== Number(expected.dirByte)) {
    throw new Error(`Direction mismatch: got ${swapFound.dirByte}, expected ${expected.dirByte}`);
  }
  if (expected.amountInRaw != null && swapFound.amountInRaw !== String(expected.amountInRaw)) {
    throw new Error(`amountIn mismatch: got ${swapFound.amountInRaw}, expected ${expected.amountInRaw}`);
  }
  if (expected.minOutputRaw != null && swapFound.minOutputRaw !== String(expected.minOutputRaw)) {
    throw new Error(`minOutput mismatch: got ${swapFound.minOutputRaw}, expected ${expected.minOutputRaw}`);
  }

  // Full 12-account + exact ATA binding against decoded on-chain market metadata
  const marketDecoded =
    expected.marketDecoded ||
    (expected.marketMap instanceof Map
      ? expected.marketMap.get(swapFound.market)
      : expected.marketMap?.[swapFound.market]) ||
    null;

  if (expected.requireMarketMetadata && !marketDecoded) {
    throw new Error(`Missing verified on-chain market metadata for pool: ${swapFound.market}`);
  }

  if (marketDecoded) {
    const exp = deriveExpectedSwapAccounts({
      signerPubkeyStr: swapFound.signer,
      marketPdaStr: swapFound.market,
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
      if (swapFound.accounts[field] !== expAddr) {
        throw new Error(`Swap account '${field}' mismatch: got ${swapFound.accounts[field]}, expected ${expAddr}`);
      }
    }
    const allowedAtas = new Set([
      `${exp.userCollateral}|${exp.signer}|${exp.collateralMint}`,
      `${exp.userYes}|${exp.signer}|${exp.yesMint}`,
      `${exp.userNo}|${exp.signer}|${exp.noMint}`,
      `${exp.daoUsdc}|${PROTOCOL_DAO}|${exp.collateralMint}`,
    ]);
    if (!exp.isCreator) {
      allowedAtas.add(`${exp.creatorUsdc}|${exp.authority}|${exp.collateralMint}`);
    }
    for (const ata of ataInstructions) {
      const tuple = `${ata.ataAddr}|${ata.ataOwner}|${ata.ataMint}`;
      if (!allowedAtas.has(tuple)) {
        throw new Error(`ATA instruction targets non-allowlisted account/owner/mint: ${ata.ataAddr}`);
      }
    }
  }

  return swapFound;
}

/**
 * Parse a serialized base64 Solana Legacy wire transaction and verify all instructions,
 * canonical ATAs, and (when `marketMap` is passed) all 12 on-chain market account metas.
 */
export function verifyWireTransactionForRelay(
  base64WireTx,
  { cluster = "devnet", allowedMarkets = null, marketMap = null, requireNonZeroSig = false, requireMarketMetadata = false } = {},
) {
  let wire;
  try {
    wire = decodeBase64(base64WireTx);
  } catch {
    throw new Error("Invalid base64 transaction payload");
  }
  if (wire.length < 1 + 64 + 36) throw new Error("Serialized wire transaction too short");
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
  const verified = verifySwapMessageBytes(messageBytes, {
    collateralMint: expectedMint,
    allowedMarkets,
    marketMap,
    requireMarketMetadata,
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
 * `/api/rpc/devnet` or `/api/rpc/mainnet`: verifies all 12 accounts + writable/readonly header flags,
 * canonical ATAs, cluster mint, allowlisted market metadata (fail-closed), AND Ed25519 signature.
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
 * Strictly validate Solana JSON-RPC `simulateTransaction` response schema against
 * the official Solana RPC spec:
 * - `context.slot`: positive integer
 * - `value`: plain object with explicit `err`, `logs`, and `unitsConsumed` keys
 * - `err`: `null`, non-empty string, or non-empty plain object
 * - `logs`: `string[]`, or `null` ONLY when `err !== null` (valid on early RPC failure)
 * - `unitsConsumed`: non-negative integer, or `null` ONLY when `err !== null`
 */
export function parseSimulateRpcResult(simRes, programId = PM_AMM_PROGRAM_ID) {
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
  const pmAmmInvoked = logs.some((l) => l.includes(`Program ${programId} invoke`));
  const pmAmmSucceeded = logs.some((l) => l.includes(`Program ${programId} success`));
  const simulationPassed = errVal === null && typeof cuVal === "number" && cuVal > 0 && pmAmmSucceeded;

  return {
    slot,
    err: errVal,
    logs: logs.slice(-40),
    logsWasNull: logsVal === null,
    unitsConsumed: cuVal,
    pmAmmInvoked,
    pmAmmSucceeded,
    simulationPassed,
  };
}
