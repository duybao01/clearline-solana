import test from "node:test";
import assert from "node:assert/strict";
import { Keypair, SystemProgram, Transaction } from "@solana/web3.js";
import { buildUnsignedSwapTx, verifySwapMessageBytes, verifyWireTransactionForRelay } from "../src/solana-tx.mjs";
import { MAINNET_USDC_MINT, MUSDC_MINT, PM_AMM_PROGRAM_ID, PROTOCOL_DAO } from "../src/pm-amm-core.mjs";

test("buildUnsignedSwapTx produces verifiable GV1FMGHR::swap message bytes and catches tampering", () => {
  const signer = "88aazbFmMSdiX7c7gVp4SUiBPdcgBynaX2kZJLgd6LxS";
  const marketPda = "7pPVTjqVgWpzKXBUP2sRT8DFhgNxdWLrte1KqXS7yKkN";
  const authority = "34juMmNUMbMYKCsD4rQgKXLYsn3jQtowfCoLCLfwFeWs";
  const yesMint = "So11111111111111111111111111111111111111112";
  const noMint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const marketDecoded = {
    authority,
    collateralMint: MUSDC_MINT,
    yesMint,
    noMint,
    vault: "4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph",
  };
  const recentBlockhash = "11111111111111111111111111111111";

  const built = buildUnsignedSwapTx({
    signerPubkeyStr: signer,
    marketPdaStr: marketPda,
    marketDecoded,
    direction: "usdcToYes",
    amountInRaw: 2_000_000,
    minOutputRaw: 4_800_000,
    recentBlockhash,
  });

  const verified = verifySwapMessageBytes(built.messageBytes, {
    signer,
    market: marketPda,
    collateralMint: MUSDC_MINT,
    dirByte: 0,
    amountInRaw: 2_000_000,
    minOutputRaw: 4_800_000,
    allowedAtaOwners: [signer, PROTOCOL_DAO, authority],
    allowedAtaMints: [MUSDC_MINT, yesMint, noMint],
  });
  assert.equal(verified.programId, PM_AMM_PROGRAM_ID);
  assert.equal(verified.market, marketPda);
  assert.equal(verified.amountInRaw, "2000000");
  assert.equal(verified.minOutputRaw, "4800000");

  assert.throws(
    () =>
      verifySwapMessageBytes(built.messageBytes, {
        signer,
        market: marketPda,
        collateralMint: MUSDC_MINT,
        dirByte: 0,
        amountInRaw: 2_000_000,
        minOutputRaw: 4_999_999,
      }),
    /minOutput mismatch/,
  );

  assert.throws(
    () =>
      verifySwapMessageBytes(built.messageBytes, {
        signer,
        market: marketPda,
        collateralMint: MUSDC_MINT,
        dirByte: 1,
        amountInRaw: 2_000_000,
        minOutputRaw: 4_800_000,
      }),
    /Direction mismatch/,
  );

  assert.throws(
    () =>
      verifySwapMessageBytes(built.messageBytes, {
        signer,
        market: marketPda,
        collateralMint: MUSDC_MINT,
        dirByte: 0,
        amountInRaw: 2_000_000,
        minOutputRaw: 4_800_000,
        allowedAtaOwners: [signer],
      }),
    /Unexpected ATA owner/,
  );

  // Full-instruction wire relay verifier accepts valid signed swap and blocks cluster/program tampering
  const fakeWire = new Uint8Array(1 + 64 + built.messageBytes.length);
  fakeWire[0] = 1;
  fakeWire.set(built.messageBytes, 65);
  const fakeWireB64 = Buffer.from(fakeWire).toString("base64");
  const relayOk = verifyWireTransactionForRelay(fakeWireB64, { cluster: "devnet", allowedMarkets: [marketPda] });
  assert.equal(relayOk.market, marketPda);
  assert.throws(
    () => verifyWireTransactionForRelay(fakeWireB64, { cluster: "mainnet-beta", allowedMarkets: [marketPda] }),
    /Collateral mint mismatch/,
  );
  assert.throws(
    () => verifyWireTransactionForRelay(fakeWireB64, { cluster: "devnet", allowedMarkets: ["Fe21hkTBWpE7ZyYkYSUBNSJZ3N742Ny5i3QTwhs83zN8"] }),
    /Market not allowlisted/,
  );

  // Arbitrary SystemProgram transfer must be blocked by relay verifier
  const kp = Keypair.generate();
  const sysTx = new Transaction({ feePayer: kp.publicKey, recentBlockhash });
  sysTx.add(SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: kp.publicKey, lamports: 1000 }));
  sysTx.sign(kp);
  assert.throws(
    () => verifyWireTransactionForRelay(Buffer.from(sysTx.serialize()).toString("base64"), { cluster: "devnet" }),
    /Disallowed program/,
  );

  // Mainnet USDC swap build + relay check passes on mainnet-beta and fails on devnet
  const mnMarketPda = "BcAXYCYHEFfCDRkgSEXcSCvuD63bgMhgH9r1CC1fDgeq";
  const mnBuilt = buildUnsignedSwapTx({
    signerPubkeyStr: signer,
    marketPdaStr: mnMarketPda,
    marketDecoded: { ...marketDecoded, collateralMint: MAINNET_USDC_MINT },
    direction: "usdcToNo",
    amountInRaw: 500_000,
    minOutputRaw: 800_000,
    recentBlockhash,
  });
  const mnWire = new Uint8Array(1 + 64 + mnBuilt.messageBytes.length);
  mnWire[0] = 1;
  mnWire.set(mnBuilt.messageBytes, 65);
  const mnWireB64 = Buffer.from(mnWire).toString("base64");
  const mnRelay = verifyWireTransactionForRelay(mnWireB64, { cluster: "mainnet-beta", allowedMarkets: [mnMarketPda] });
  assert.equal(mnRelay.collateralMint, MAINNET_USDC_MINT);
  assert.throws(
    () => verifyWireTransactionForRelay(mnWireB64, { cluster: "devnet", allowedMarkets: [mnMarketPda] }),
    /Collateral mint mismatch/,
  );
});
