import test from "node:test";
import assert from "node:assert/strict";
import { buildUnsignedSwapTx, verifySwapMessageBytes } from "../src/solana-tx.mjs";
import { MUSDC_MINT, PM_AMM_PROGRAM_ID, PROTOCOL_DAO } from "../src/pm-amm-core.mjs";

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
});
