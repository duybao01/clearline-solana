import test from "node:test";
import assert from "node:assert/strict";
import { Keypair, SystemProgram, Transaction } from "@solana/web3.js";
import {
  buildUnsignedSwapTx,
  parseSimulateRpcResult,
  verifySignedWireTransactionForRelay,
  verifySwapMessageBytes,
  verifyWireTransactionForRelay,
} from "../src/solana-tx.mjs";
import { MAINNET_SOL_LADDER_POOLS, MAINNET_USDC_MINT, MUSDC_MINT, PM_AMM_PROGRAM_ID, PROTOCOL_DAO, encodeBase58, isValidSolanaPubkey } from "../src/pm-amm-core.mjs";
import { renderDeskPage } from "../src/ui.mjs";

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
  const mnMarketDecoded = { ...marketDecoded, collateralMint: MAINNET_USDC_MINT, noMint: MUSDC_MINT };
  const mnBuilt = buildUnsignedSwapTx({
    signerPubkeyStr: signer,
    marketPdaStr: mnMarketPda,
    marketDecoded: mnMarketDecoded,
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

  // Round-2 P0 regression: full 12-account marketMap verification catches forged vault/yesMint/authority
  const mnMap = new Map([[mnMarketPda, mnMarketDecoded]]);
  const fullOk = verifyWireTransactionForRelay(mnWireB64, { cluster: "mainnet-beta", allowedMarkets: [mnMarketPda], marketMap: mnMap });
  assert.equal(fullOk.accounts.vault, marketDecoded.vault);

  const wrongVaultMap = new Map([[mnMarketPda, { ...mnMarketDecoded, vault: authority }]]);
  assert.throws(
    () => verifyWireTransactionForRelay(mnWireB64, { cluster: "mainnet-beta", allowedMarkets: [mnMarketPda], marketMap: wrongVaultMap }),
    /Swap account 'vault' mismatch/,
  );

  // Disallowed direction (yesToUsdc = 2) rejected by verifier
  const sellBuilt = buildUnsignedSwapTx({
    signerPubkeyStr: signer,
    marketPdaStr: marketPda,
    marketDecoded,
    direction: "yesToUsdc",
    amountInRaw: 2_000_000,
    minOutputRaw: 500_000,
    recentBlockhash,
  });
  assert.throws(() => verifySwapMessageBytes(sellBuilt.messageBytes, { signer }), /Disallowed swap direction byte/);
});

test("Round-2 P0 regression: cryptographic verifySignedWireTransactionForRelay verifies real Ed25519 signature and rejects forged/zero sigs", async () => {
  const kp = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const signer = encodeBase58(pubRaw);
  const marketPda = "BcAXYCYHEFfCDRkgSEXcSCvuD63bgMhgH9r1CC1fDgeq";
  const marketDecoded = {
    authority: "5tiDSgjjgi5nWKmxRbE5Rej138KD6RpNPhf2MQmgUH9N",
    collateralMint: MAINNET_USDC_MINT,
    yesMint: "So11111111111111111111111111111111111111112",
    noMint: "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ",
    vault: "4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph",
  };
  const built = buildUnsignedSwapTx({
    signerPubkeyStr: signer,
    marketPdaStr: marketPda,
    marketDecoded,
    direction: "usdcToNo",
    amountInRaw: 500_000,
    minOutputRaw: 800_000,
    recentBlockhash: "11111111111111111111111111111111",
  });
  const sig = new Uint8Array(await crypto.subtle.sign("Ed25519", kp.privateKey, built.messageBytes));
  const wire = new Uint8Array(1 + 64 + built.messageBytes.length);
  wire[0] = 1;
  wire.set(sig, 1);
  wire.set(built.messageBytes, 65);
  const wireB64 = Buffer.from(wire).toString("base64");
  const marketMap = new Map([[marketPda, marketDecoded]]);

  const ok = await verifySignedWireTransactionForRelay(wireB64, {
    cluster: "mainnet-beta",
    allowedMarkets: [marketPda],
    marketMap,
  });
  assert.equal(ok.signer, signer);
  assert.equal(ok.market, marketPda);

  // Zeroed signature must reject
  const zeroWire = new Uint8Array(wire);
  zeroWire.fill(0, 1, 65);
  await assert.rejects(
    () => verifySignedWireTransactionForRelay(Buffer.from(zeroWire).toString("base64"), { cluster: "mainnet-beta", allowedMarkets: [marketPda], marketMap }),
    /signature is empty/i,
  );

  // 1-bit flipped signature must reject
  const badSigWire = new Uint8Array(wire);
  badSigWire[10] ^= 0x01;
  await assert.rejects(
    () => verifySignedWireTransactionForRelay(Buffer.from(badSigWire).toString("base64"), { cluster: "mainnet-beta", allowedMarkets: [marketPda], marketMap }),
    /Invalid Ed25519 signature/i,
  );

  // Round-3 regression: fail closed when marketMap metadata is omitted, reject downgraded readonly header flags, and reject 44-char base58 overflow pubkey
  await assert.rejects(
    () => verifySignedWireTransactionForRelay(wireB64, { cluster: "mainnet-beta", allowedMarkets: [marketPda], marketMap: new Map() }),
    /Missing verified on-chain market metadata/i,
  );
  const badHeaderMsg = new Uint8Array(built.messageBytes);
  badHeaderMsg[2] += 1; // downgrade last writable unsigned account to readonly
  assert.throws(
    () => verifySwapMessageBytes(badHeaderMsg, { signer, market: marketPda, collateralMint: MAINNET_USDC_MINT, marketDecoded }),
    /must be writable/i,
  );
  assert.equal(isValidSolanaPubkey("z".repeat(44)), false);
  assert.equal(isValidSolanaPubkey("1".repeat(32)), true);
  assert.equal(isValidSolanaPubkey(signer), true);
});

test("Round-2/3 P0 regression: rendered browser Legacy tx shim (no .version), independent ATA binding, & post-sign Ed25519 verifier", async () => {
  const html = renderDeskPage(
    {
      programId: PM_AMM_PROGRAM_ID,
      collateralMint: MUSDC_MINT,
      commitSha: "abc1234",
      repoUrl: "https://example.com",
      sampleWallets: [],
    },
    {},
    {},
    MAINNET_SOL_LADDER_POOLS,
  );
  const m = html.match(/<script type="module">([\s\S]*?)<\/script>/);
  assert.ok(m, "rendered desk page must contain inline module script");
  const src = m[1];
  const fnSrc = src.slice(0, src.indexOf("const $ = (id) =>"));
  const { buildLegacyTxShim, verifySignedWireLocal, verifySwapMessageLocal, decodeBase58, isValidSolanaPubkey: uiValidPk } = new Function(
    `${fnSrc}; return { buildLegacyTxShim, verifySignedWireLocal, verifySwapMessageLocal, decodeBase58, isValidSolanaPubkey };`,
  )();

  const kp = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const signer = encodeBase58(pubRaw);
  assert.deepEqual(decodeBase58(signer), pubRaw);
  assert.equal(uiValidPk("z".repeat(44)), false);
  assert.equal(uiValidPk(signer), true);

  const marketPda = MAINNET_SOL_LADDER_POOLS[2].marketPda;
  const mktDec = {
    authority: "5tiDSgjjgi5nWKmxRbE5Rej138KD6RpNPhf2MQmgUH9N",
    collateralMint: MAINNET_USDC_MINT,
    yesMint: "So11111111111111111111111111111111111111112",
    noMint: MUSDC_MINT,
    vault: PROTOCOL_DAO,
  };
  const built = buildUnsignedSwapTx({
    signerPubkeyStr: signer,
    marketPdaStr: marketPda,
    marketDecoded: mktDec,
    direction: "usdcToNo",
    amountInRaw: 500_000,
    minOutputRaw: 900_000,
    recentBlockhash: "11111111111111111111111111111111",
  });

  // Zero reliance on built.accounts from prepare response: verified strictly from trusted local mktDec + ATA ixs in message!
  const v = verifySwapMessageLocal(built.messageBytes, {
    signer,
    market: marketPda,
    collateralMint: MAINNET_USDC_MINT,
    yesMint: mktDec.yesMint,
    noMint: mktDec.noMint,
    vault: mktDec.vault,
    authority: mktDec.authority,
    dirByte: 1,
    amountInRaw: 500_000,
    minOutputRaw: 900_000,
    allowedAtaOwners: [signer, PROTOCOL_DAO, mktDec.authority],
    allowedAtaMints: [MAINNET_USDC_MINT, mktDec.yesMint, mktDec.noMint],
  });
  assert.equal(v.market, marketPda);

  // Mock injected Phantom/Solflare legacy signing flow
  const shim = buildLegacyTxShim(built.messageBytes, signer, "11111111111111111111111111111111");
  assert.equal("version" in shim, false);
  assert.throws(() => shim.serialize(), /missing required signature/i);
  const sig = new Uint8Array(await crypto.subtle.sign("Ed25519", kp.privateKey, shim.serializeMessage()));
  shim.addSignature(shim.feePayer, sig);
  const signedWire = shim.serialize();
  assert.equal(await verifySignedWireLocal(signedWire, built.messageBytes, signer), true);

  const tampered = new Uint8Array(signedWire);
  tampered[tampered.length - 1] ^= 0xff;
  await assert.rejects(() => verifySignedWireLocal(tampered, built.messageBytes, signer), /altered transaction message/i);
});

test("Round-4 P1 regression: parseSimulateRpcResult strictly validates slot, err, logs, and unitsConsumed", () => {
  // 1. Valid passing swap simulation
  const ok = parseSimulateRpcResult({
    context: { slot: 478965257 },
    value: {
      err: null,
      logs: [
        `Program ${PM_AMM_PROGRAM_ID} invoke [1]`,
        `Program ${PM_AMM_PROGRAM_ID} success`,
      ],
      unitsConsumed: 629736,
    },
  });
  assert.equal(ok.simulationPassed, true);
  assert.equal(ok.pmAmmSucceeded, true);
  assert.equal(ok.unitsConsumed, 629736);

  // 2. Valid early RPC failure (logs: null and unitsConsumed: null are valid when err !== null)
  const earlyErr = parseSimulateRpcResult({
    context: { slot: 478965257 },
    value: {
      err: "InvalidAccountForFee",
      logs: null,
      unitsConsumed: null,
    },
  });
  assert.equal(earlyErr.simulationPassed, false);
  assert.equal(earlyErr.err, "InvalidAccountForFee");
  assert.deepEqual(earlyErr.logs, []);
  assert.equal(earlyErr.unitsConsumed, null);

  // 3. Missing unitsConsumed key MUST throw (no silent coercion to 0!)
  assert.throws(
    () => parseSimulateRpcResult({ context: { slot: 100 }, value: { err: null, logs: [] } }),
    /missing required err\/logs\/unitsConsumed/i,
  );

  // 4. logs: null when err === null MUST throw
  assert.throws(
    () => parseSimulateRpcResult({ context: { slot: 100 }, value: { err: null, logs: null, unitsConsumed: 1000 } }),
    /invalid logs/i,
  );

  // 5. Invalid err types (empty object, array, boolean) MUST throw
  assert.throws(
    () => parseSimulateRpcResult({ context: { slot: 100 }, value: { err: {}, logs: [], unitsConsumed: 0 } }),
    /invalid err/i,
  );
  assert.throws(
    () => parseSimulateRpcResult({ context: { slot: 100 }, value: { err: [], logs: [], unitsConsumed: 0 } }),
    /invalid err/i,
  );
});
