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

export const ALLOWLISTED_SWAP_PROGRAMS = new Set([
  "ComputeBudget111111111111111111111111111111",
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  PM_AMM_PROGRAM_ID,
]);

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
 * allowlisted programs and exact expected `GV1FMGHR::swap` parameters before signing.
 */
export function verifySwapMessageBytes(messageBytes, expected = {}) {
  const bytes = messageBytes instanceof Uint8Array ? messageBytes : new Uint8Array(messageBytes);
  if (bytes.length < 36) throw new Error("Transaction message too short");
  let pos = 0;
  const numReqSigs = bytes[pos++];
  if ((numReqSigs & 0x80) !== 0) throw new Error("Versioned v0 transactions not supported by swap verifier");
  pos += 2; // roSigned, roUnsigned
  if (numReqSigs !== 1) throw new Error(`Expected 1 required signer, got ${numReqSigs}`);

  let numKeys;
  [numKeys, pos] = readCompactU16(bytes, pos);
  if (pos + numKeys * 32 + 32 > bytes.length) throw new Error("Truncated account keys or blockhash");
  const keys = [];
  for (let i = 0; i < numKeys; i++) {
    keys.push(encodeBase58(bytes.subarray(pos, pos + 32)));
    pos += 32;
  }
  if (expected.signer && keys[0] !== expected.signer) {
    throw new Error(`Fee payer mismatch: got ${keys[0]}, expected ${expected.signer}`);
  }
  pos += 32; // recentBlockhash

  let numIxs;
  [numIxs, pos] = readCompactU16(bytes, pos);
  let swapFound = null;
  let swapCount = 0;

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
    pos += acctLen;
    let dataLen;
    [dataLen, pos] = readCompactU16(bytes, pos);
    if (pos + dataLen > bytes.length) throw new Error("Truncated instruction data");
    const data = bytes.subarray(pos, pos + dataLen);
    pos += dataLen;

    if (programId === "ComputeBudget111111111111111111111111111111") {
      if (data.length !== 5 || data[0] !== 2) {
        throw new Error("Only ComputeBudget SetComputeUnitLimit (tag 2) is allowed");
      }
      const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
      const units = dv.getUint32(1, true);
      if (units === 0 || units > 1_400_000) throw new Error(`Invalid compute unit limit: ${units}`);
    } else if (programId === "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL") {
      if (data.length !== 1 || data[0] !== 1) {
        throw new Error("Only ATA CreateIdempotent ([1]) is allowed");
      }
      if (acctIndices.length < 4 || acctIndices[0] !== 0) {
        throw new Error("ATA instruction payer must be fee payer (signer index 0)");
      }
      const ataOwner = keys[acctIndices[2]];
      const ataMint = keys[acctIndices[3]];
      if (expected.allowedAtaOwners && !expected.allowedAtaOwners.includes(ataOwner)) {
        throw new Error(`Unexpected ATA owner in swap tx: ${ataOwner}`);
      }
      if (expected.allowedAtaMints && !expected.allowedAtaMints.includes(ataMint)) {
        throw new Error(`Unexpected ATA mint in swap tx: ${ataMint}`);
      }
    } else if (programId === PM_AMM_PROGRAM_ID) {
      swapCount++;
      if (swapCount > 1) throw new Error("Multiple pm-AMM instructions not allowed");
      if (data.length !== 25) throw new Error(`Unexpected pm-AMM ix data length: ${data.length}`);
      if (acctIndices.length < 12) throw new Error(`Unexpected pm-AMM swap account count: ${acctIndices.length}`);
      for (let d = 0; d < 8; d++) {
        if (data[d] !== SWAP_DISCRIMINATOR[d]) throw new Error("pm-AMM instruction is not swap");
      }
      if (acctIndices[0] !== 0) throw new Error("Swap signer account must be fee payer (index 0)");
      const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
      const dirByte = data[8];
      const amountInRaw = BigInt(dv.getUint32(9, true)) | (BigInt(dv.getUint32(13, true)) << 32n);
      const minOutputRaw = BigInt(dv.getUint32(17, true)) | (BigInt(dv.getUint32(21, true)) << 32n);
      const marketKey = keys[acctIndices[1]];
      const collateralMintKey = keys[acctIndices[2]];
      swapFound = {
        programId,
        signer: keys[0],
        market: marketKey,
        collateralMint: collateralMintKey,
        dirByte,
        amountInRaw: amountInRaw.toString(),
        minOutputRaw: minOutputRaw.toString(),
      };
    }
  }

  if (pos !== bytes.length) throw new Error("Trailing unexpected bytes in transaction message");
  if (!swapFound || swapCount !== 1) throw new Error("Expected exactly 1 GV1FMGHR::swap instruction");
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
  return swapFound;
}

/**
 * Full-instruction verifier for serialized base64 Solana Legacy wire transactions
 * submitted to `/api/rpc/devnet` or `/api/rpc/mainnet` (`sendTransaction`).
 * Rejects any transaction containing non-allowlisted programs, arbitrary transfers,
 * wrong cluster collateral mint, or non-allowlisted markets.
 */
export function verifyWireTransactionForRelay(base64WireTx, { cluster = "devnet", allowedMarkets = null } = {}) {
  let wire;
  try {
    wire = decodeBase64(base64WireTx);
  } catch {
    throw new Error("Invalid base64 transaction payload");
  }
  if (wire.length < 1 + 64 + 36) throw new Error("Serialized wire transaction too short");
  const [sigCount, posAfterCount] = readCompactU16(wire, 0);
  if (sigCount !== 1) throw new Error(`Expected exactly 1 signature on wire tx, got ${sigCount}`);
  const msgStart = posAfterCount + sigCount * 64;
  if (msgStart >= wire.length) throw new Error("Wire transaction missing message bytes");
  const messageBytes = wire.subarray(msgStart);
  const expectedMint = cluster === "mainnet-beta" ? MAINNET_USDC_MINT : MUSDC_MINT;
  return verifySwapMessageBytes(messageBytes, {
    collateralMint: expectedMint,
    allowedMarkets,
  });
}
