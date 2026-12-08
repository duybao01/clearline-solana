import test from "node:test";
import assert from "node:assert/strict";
import { Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import {
  PHOENIX_GLOBAL_CONFIG,
  PHOENIX_LOG_AUTHORITY,
  PHOENIX_ORDER_FLAG_REDUCE_ONLY,
  PHOENIX_PERPS_PROGRAM_ID,
  buildUnsignedAtomicBlendTx,
  buildUnsignedSwapTx,
  buildUnsignedTwoStrikeBundleTx,
  decodePhoenixPlaceMarketOrderIoc,
  decodePhoenixProgramReturn,
  derivePhoenixTraderPda,
  encodePhoenixPlaceMarketOrderIoc,
  parseSimulateRpcResult,
  phoenixTicksToUsd,
  priceUsdToPhoenixTicks,
  verifyClearLineMessageBytes,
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

const MOCK_PHOENIX_EXCHANGE = {
  globalConfig: PHOENIX_GLOBAL_CONFIG,
  perpAssetMap: "2nHGAaEw3D5dd4hVueaUNoygkQFmoeKqRQWnSPqSMFUC",
  globalTraderIndex: ["HCrPXLByGqRh2szQi3gj7oRdRVBNi1gccAyn4CQCT3HK"],
  activeTraderBuffer: ["2U32rSzzrQS3eVmGHsnbw5kcqKF3wQXpHGd3hMq5YJok"],
  marketsBySymbol: {
    SOL: {
      symbol: "SOL",
      marketPubkey: "71Si24E4uc3oCaPbPZTozC1ptSNNqygjjebxSmErSsC2",
      splinePubkey: "EVhkquLbfm5rDRXtZu9FoyDSXX5mYq2EYU6yD8zfKEqM",
      tickSize: 100,
      baseLotsDecimals: 2,
    },
  },
};

test("V2 Module A/D: exact Phoenix integer tick rounding, ReduceOnly IOC codec, and Atomic Blend relay security", async () => {
  // 1. Exact integer tick rounding (Bid=floor, Ask=ceil matching Ellipsis-Labs/rise-public units.ts)
  assert.equal(priceUsdToPhoenixTicks("60.349", { tickSize: 100, baseLotsDecimals: 2, side: 0 }), 6034n);
  assert.equal(priceUsdToPhoenixTicks("60.341", { tickSize: 100, baseLotsDecimals: 2, side: 1 }), 6035n);
  assert.equal(phoenixTicksToUsd(6035n, { tickSize: 100, baseLotsDecimals: 2 }), 60.35);
  assert.throws(() => priceUsdToPhoenixTicks("0.0001", { tickSize: 100, baseLotsDecimals: 2, side: 0 }), /0 Phoenix ticks/);

  // 2. Codec rejects non-ReduceOnly or partial-fill IOC
  assert.throws(
    () => encodePhoenixPlaceMarketOrderIoc({ side: 1, priceInTicks: 5900n, numBaseLots: 10, minBaseLotsToFill: 10, orderFlags: 0 }),
    /ReduceOnly/i,
  );
  assert.throws(
    () => encodePhoenixPlaceMarketOrderIoc({ side: 1, priceInTicks: 5900n, numBaseLots: 10, minBaseLotsToFill: 5, orderFlags: 128 }),
    /minBaseLotsToFill === numBaseLots/i,
  );
  const validIoc = encodePhoenixPlaceMarketOrderIoc({ side: 1, priceInTicks: 5917n, numBaseLots: 10, minBaseLotsToFill: 10, orderFlags: PHOENIX_ORDER_FLAG_REDUCE_ONLY });
  assert.equal(validIoc.length, 65);
  const decIoc = decodePhoenixPlaceMarketOrderIoc(validIoc);
  assert.equal(decIoc.reduceOnly, true);
  assert.equal(decIoc.numBaseLots, 10);
  assert.equal(decIoc.priceInTicks, "5917");

  // 3. Build + cryptographically sign Atomic Blend TX and verify full relay acceptance & tampering blocks
  const kp = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const signer = encodeBase58(pubRaw);
  const marketPda = MAINNET_SOL_LADDER_POOLS[3].marketPda;
  const mktDec = {
    authority: "5tiDSgjjgi5nWKmxRbE5Rej138KD6RpNPhf2MQmgUH9N",
    collateralMint: MAINNET_USDC_MINT,
    yesMint: "So11111111111111111111111111111111111111112",
    noMint: MUSDC_MINT,
    vault: PROTOCOL_DAO,
  };
  const marketMap = new Map([[marketPda, mktDec]]);
  const built = buildUnsignedAtomicBlendTx({
    signerPubkeyStr: signer,
    subaccountIndex: 0,
    phoenixExchange: MOCK_PHOENIX_EXCHANGE,
    phoenixSymbol: "SOL",
    phoenixSide: 1,
    numBaseLots: 10,
    priceInTicks: 5917n,
    marketPdaStr: marketPda,
    marketDecoded: mktDec,
    direction: "usdcToNo",
    amountInRaw: 2_000_000,
    minOutputRaw: 2_400_000,
    recentBlockhash: "11111111111111111111111111111111",
  });
  assert.equal(built.txKind, "ATOMIC_PHOENIX_BLEND");
  assert.ok(built.wireBytesLength <= 1232, `wire bytes ${built.wireBytesLength} must be <= 1232`);
  assert.equal(built.phoenix.traderPda, derivePhoenixTraderPda(signer, 0, 0));

  const sig = new Uint8Array(await crypto.subtle.sign("Ed25519", kp.privateKey, built.messageBytes));
  const wire = new Uint8Array(1 + 64 + built.messageBytes.length);
  wire[0] = 1;
  wire.set(sig, 1);
  wire.set(built.messageBytes, 65);
  const wireB64 = Buffer.from(wire).toString("base64");

  const relayOk = await verifySignedWireTransactionForRelay(wireB64, {
    cluster: "mainnet-beta",
    allowedMarkets: [marketPda],
    marketMap,
    phoenixExchange: MOCK_PHOENIX_EXCHANGE,
    phoenixPriceBounds: { minTicks: "4500", maxTicks: "7500" },
    requireMarketMetadata: true,
    allowMainnetBundles: true,
  });
  assert.equal(relayOk.txKind, "ATOMIC_PHOENIX_BLEND");
  assert.equal(relayOk.phoenix.reduceOnly, true);
  assert.equal(relayOk.phoenix.numBaseLots, 10);

  // 4. Relay MUST reject out-of-bounds price ticks (e.g. fault-injection 999999999)
  await assert.rejects(
    () =>
      verifySignedWireTransactionForRelay(wireB64, {
        cluster: "mainnet-beta",
        allowedMarkets: [marketPda],
        marketMap,
        phoenixExchange: MOCK_PHOENIX_EXCHANGE,
        phoenixPriceBounds: { minTicks: "7000", maxTicks: "8000" },
        requireMarketMetadata: true,
        allowMainnetBundles: true,
      }),
    /below allowed floor/i,
  );

  // 5. Relay MUST reject tampered non-ReduceOnly flag (orderFlags: 128 -> 0) even with valid Ed25519 signature!
  const msgTampered = new Uint8Array(built.messageBytes);
  // Find PHOENIX_PLACE_MARKET_ORDER_DISC inside messageBytes and zero out orderFlags at +63
  let discOffset = -1;
  for (let i = 0; i <= msgTampered.length - 65; i++) {
    if (msgTampered[i] === 90 && msgTampered[i + 1] === 118 && msgTampered[i + 2] === 192 && msgTampered[i + 3] === 252) {
      discOffset = i;
      break;
    }
  }
  assert.ok(discOffset > 0);
  assert.equal(msgTampered[discOffset + 63], 128);
  msgTampered[discOffset + 63] = 0; // Strip ReduceOnly!
  const sigTamp = new Uint8Array(await crypto.subtle.sign("Ed25519", kp.privateKey, msgTampered));
  const wireTamp = new Uint8Array(1 + 64 + msgTampered.length);
  wireTamp[0] = 1;
  wireTamp.set(sigTamp, 1);
  wireTamp.set(msgTampered, 65);
  await assert.rejects(
    () =>
      verifySignedWireTransactionForRelay(Buffer.from(wireTamp).toString("base64"), {
        cluster: "mainnet-beta",
        allowedMarkets: [marketPda],
        marketMap,
        phoenixExchange: MOCK_PHOENIX_EXCHANGE,
        requireMarketMetadata: true,
        allowMainnetBundles: true,
      }),
    /ReduceOnly \(128\)/i,
  );

  // 6. Devnet relay MUST reject Phoenix instructions completely
  await assert.rejects(
    () =>
      verifySignedWireTransactionForRelay(wireB64, {
        cluster: "devnet",
        allowedMarkets: [marketPda],
        marketMap,
        requireMarketMetadata: true,
      }),
    /Unexpected instruction count|Disallowed program/i,
  );

  // 7. Decode real Phoenix Program return struct
  const ret = decodePhoenixProgramReturn([
    `Program return: ${PHOENIX_PERPS_PROGRAM_ID} AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACgAAAAAAAABlJVwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==`,
  ]);
  assert.equal(ret.filledBaseLots, 10);
  assert.equal(ret.filledQuoteUsd, 6.038885);
});

test("V2 Module B + Browser V2 Verifier: Atomic 2-Strike Bundle fits 1232B, deduplicates ATAs, and rejects tampering", async () => {
  const kp = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const signer = encodeBase58(pubRaw);
  const pdaA = MAINNET_SOL_LADDER_POOLS[3].marketPda;
  const pdaB = MAINNET_SOL_LADDER_POOLS[2].marketPda;
  const decA = {
    authority: "5tiDSgjjgi5nWKmxRbE5Rej138KD6RpNPhf2MQmgUH9N",
    collateralMint: MAINNET_USDC_MINT,
    yesMint: "So11111111111111111111111111111111111111112",
    noMint: MUSDC_MINT,
    vault: PROTOCOL_DAO,
  };
  const decB = {
    authority: "5tiDSgjjgi5nWKmxRbE5Rej138KD6RpNPhf2MQmgUH9N",
    collateralMint: MAINNET_USDC_MINT,
    yesMint: PHOENIX_GLOBAL_CONFIG,
    noMint: PHOENIX_LOG_AUTHORITY,
    vault: MOCK_PHOENIX_EXCHANGE.perpAssetMap,
  };
  const marketMap = new Map([
    [pdaA, decA],
    [pdaB, decB],
  ]);

  const bundle = buildUnsignedTwoStrikeBundleTx({
    signerPubkeyStr: signer,
    legs: [
      { marketPdaStr: pdaA, marketDecoded: decA, direction: "usdcToNo", amountInRaw: 2_000_000, minOutputRaw: 2_400_000 },
      { marketPdaStr: pdaB, marketDecoded: decB, direction: "usdcToNo", amountInRaw: 2_000_000, minOutputRaw: 3_100_000 },
    ],
    recentBlockhash: "11111111111111111111111111111111",
  });
  assert.equal(bundle.txKind, "TWO_STRIKE_BUNDLE");
  assert.ok(bundle.wireBytesLength <= 1232, `2-strike wire ${bundle.wireBytesLength} > 1232`);

  const verified = verifyClearLineMessageBytes(bundle.messageBytes, {
    signer,
    collateralMint: MAINNET_USDC_MINT,
    allowedMarkets: [pdaA, pdaB],
    marketMap,
    requireMarketMetadata: true,
    allowTwoStrikeBundle: true,
  });
  assert.equal(verified.txKind, "TWO_STRIKE_BUNDLE");
  assert.equal(verified.swaps.length, 2);
  assert.equal(verified.totalAmountInRaw, "4000000");

  // Duplicate pool leg MUST throw
  assert.throws(
    () =>
      buildUnsignedTwoStrikeBundleTx({
        signerPubkeyStr: signer,
        legs: [
          { marketPdaStr: pdaA, marketDecoded: decA, direction: "usdcToNo", amountInRaw: 2_000_000, minOutputRaw: 2_400_000 },
          { marketPdaStr: pdaA, marketDecoded: decA, direction: "usdcToNo", amountInRaw: 2_000_000, minOutputRaw: 2_400_000 },
        ],
        recentBlockhash: "11111111111111111111111111111111",
      }),
    /2 distinct PREDICT pools/i,
  );

  // Extract rendered browser verifyV2BundleMessageLocal and verify BOTH 2-strike & Atomic Blend directly!
  const html = renderDeskPage(
    {
      programId: PM_AMM_PROGRAM_ID,
      collateralMint: MUSDC_MINT,
      mainnetCollateralMint: MAINNET_USDC_MINT,
      commitSha: "test",
      sampleWallets: [],
    },
    { error: "init" },
    {},
    [
      { marketPda: pdaA, ...decA },
      { marketPda: pdaB, ...decB },
    ],
  );
  const m = html.match(/<script[^>]*>([\s\S]*?)<\/script>/);
  const src = m[1];
  const fnSrc = src.slice(0, src.indexOf("const $ = (id) =>"));
  const { verifyV2BundleMessageLocal } = new Function(`${fnSrc}; return { verifyV2BundleMessageLocal };`)();

  const browserTwoStrike = verifyV2BundleMessageLocal(bundle.messageBytes, {
    kind: "TWO_STRIKE_BUNDLE",
    signer,
    legs: [
      { marketPda: pdaA, dirByte: 1, amountInRaw: 2_000_000, minOutputRaw: 2_400_000 },
      { marketPda: pdaB, dirByte: 1, amountInRaw: 2_000_000, minOutputRaw: 3_100_000 },
    ],
  });
  assert.equal(browserTwoStrike.swaps.length, 2);

  // Tampered minOutputRaw MUST throw in browser verifier
  assert.throws(
    () =>
      verifyV2BundleMessageLocal(bundle.messageBytes, {
        kind: "TWO_STRIKE_BUNDLE",
        signer,
        legs: [
          { marketPda: pdaA, dirByte: 1, amountInRaw: 2_000_000, minOutputRaw: 9_999_999 },
          { marketPda: pdaB, dirByte: 1, amountInRaw: 2_000_000, minOutputRaw: 3_100_000 },
        ],
      }),
    /minOutputRaw mismatch/i,
  );

  // Browser verifier MUST check all 10 Phoenix accounts & locally approved tick floor on Atomic Blend
  const blend = buildUnsignedAtomicBlendTx({
    signerPubkeyStr: signer,
    subaccountIndex: 0,
    phoenixExchange: MOCK_PHOENIX_EXCHANGE,
    phoenixSymbol: "SOL",
    phoenixSide: 1,
    numBaseLots: 10,
    priceInTicks: 5917n,
    marketPdaStr: pdaA,
    marketDecoded: decA,
    direction: "usdcToNo",
    amountInRaw: 2_000_000,
    minOutputRaw: 2_400_000,
    recentBlockhash: "11111111111111111111111111111111",
  });
  const okBlend = verifyV2BundleMessageLocal(blend.messageBytes, {
    kind: "ATOMIC_PHOENIX_BLEND",
    signer,
    phoenixExchange: MOCK_PHOENIX_EXCHANGE,
    phoenixTraderPda: blend.phoenix.traderPda,
    phoenixSide: 1,
    trimBaseLots: 10,
    phoenixPriceInTicks: "5917",
    minApprovedTicks: "5900",
    legs: [{ marketPda: pdaA, dirByte: 1, amountInRaw: 2_000_000, minOutputRaw: 2_400_000 }],
  });
  assert.equal(okBlend.phoenix.traderPda, blend.phoenix.traderPda);
  assert.throws(
    () =>
      verifyV2BundleMessageLocal(blend.messageBytes, {
        kind: "ATOMIC_PHOENIX_BLEND",
        signer,
        phoenixExchange: MOCK_PHOENIX_EXCHANGE,
        phoenixTraderPda: blend.phoenix.traderPda,
        phoenixSide: 1,
        trimBaseLots: 10,
        phoenixPriceInTicks: "5917",
        minApprovedTicks: "6000", // weaker than locally approved floor!
        legs: [{ marketPda: pdaA, dirByte: 1, amountInRaw: 2_000_000, minOutputRaw: 2_400_000 }],
      }),
    /weaker than locally approved floor/i,
  );
  assert.throws(
    () =>
      verifyV2BundleMessageLocal(blend.messageBytes, {
        kind: "ATOMIC_PHOENIX_BLEND",
        signer,
        phoenixExchange: MOCK_PHOENIX_EXCHANGE,
        phoenixTraderPda: pdaB, // wrong trader PDA!
        phoenixSide: 1,
        trimBaseLots: 10,
        legs: [{ marketPda: pdaA, dirByte: 1, amountInRaw: 2_000_000, minOutputRaw: 2_400_000 }],
      }),
    /traderPda account mismatch/i,
  );

  // Codex Audit Round 2/3 P0/P1 regressions: served browser helpers & static DOM-ID integrity!
  const idsInHtml = new Set([...html.matchAll(/id="([^"]+)"/g)].map((x) => x[1]));
  const dynamicIds = new Set([...src.matchAll(/id="([^"]+)"/g)].map((x) => x[1]));
  const domRefs = [...src.matchAll(/\$\("([^"]+)"\)/g)].map((x) => x[1]);
  const missingDomIds = [...new Set(domRefs)].filter((id) => !idsInHtml.has(id) && !dynamicIds.has(id));
  assert.deepEqual(missingDomIds, [], `Rendered UI script references missing DOM IDs: ${JSON.stringify(missingDomIds)}`);

  const helperStart = src.indexOf("function computeLocalAtomicLimitPrice(");
  const helperEnd = src.indexOf("async function runAtomicBlendAction(", helperStart);
  assert.ok(helperStart > 0 && helperEnd > helperStart, "localPriceUsdToTicks & computeLocalAtomicLimitPrice must exist in served HTML");
  const { computeLocalAtomicLimitPrice, localPriceUsdToTicks, computePreparedAtomicBlendWorstLoss } = new Function(
    `const MAINNET_POOLS = ${JSON.stringify([
      { marketPda: pdaA, strikeUsd: 65, ...decA },
      { marketPda: pdaB, strikeUsd: 60, ...decB },
    ])}; ${src.slice(helperStart, helperEnd)}; return { computeLocalAtomicLimitPrice, localPriceUsdToTicks, computePreparedAtomicBlendWorstLoss };`,
  )();
  assert.equal(computeLocalAtomicLimitPrice(100, 1, 10), 99.9);
  assert.equal(computeLocalAtomicLimitPrice(100, 0, 10), 100.1);
  assert.equal(localPriceUsdToTicks(48.176, 100, 2, 1), 4818n);
  assert.equal(localPriceUsdToTicks(48.176, 100, 2, 0), 4817n);
  assert.equal(localPriceUsdToTicks(65, 100, 2, 1), priceUsdToPhoenixTicks(65, { tickSize: 100, baseLotsDecimals: 2, side: 1 }));
  assert.equal(localPriceUsdToTicks(123.456789, 100, 2, 0), priceUsdToPhoenixTicks(123.456789, { tickSize: 100, baseLotsDecimals: 2, side: 0 }));

  // Verify served computePreparedAtomicBlendWorstLoss catches over-cap Atomic Blend from real message bytes
  const mockPayload = {
    selectedMarket: { comparison: "gt" },
    decision: {
      trader: { side: "LONG", qtyBase: 0.83, baseLotsDecimals: 2, baseTakerFee: 0.00035 },
      baseline: { S0: 60 },
      constraints: { fundingAssumptionUsd: 0 },
      sharedLadderBounds: {
        favPrice: 70.1,
        farAdversePrice: 46,
        exactBoundaryPoints: [
          { price: 46, limitSide: 0 },
          { price: 60, limitSide: 0 },
          { price: 65, limitSide: 0 },
          { price: 65, limitSide: 1 },
          { price: 70.1, limitSide: 0 },
        ],
      },
    },
  };
  const blendWorstLoss = computePreparedAtomicBlendWorstLoss(okBlend, mockPayload, { tickSize: 100, baseLotsDecimals: 2 });
  assert.ok(blendWorstLoss > 5, `Prepared Atomic Blend conservative worst loss (${blendWorstLoss}) must reflect real tail loss > $5`);

  // Codex Audit Round 2 P1 regression: browser verifier MUST fail closed when phoenixExchange metadata is missing
  assert.throws(
    () =>
      verifyV2BundleMessageLocal(blend.messageBytes, {
        kind: "ATOMIC_PHOENIX_BLEND",
        signer,
        phoenixExchange: null,
        phoenixTraderPda: blend.phoenix.traderPda,
        phoenixSide: 1,
        trimBaseLots: 10,
        legs: [{ marketPda: pdaA, dirByte: 1, amountInRaw: 2_000_000, minOutputRaw: 2_400_000 }],
      }),
    /Missing trusted Phoenix exchange metadata/i,
  );

  // Codex Audit Round 2 P1 regression: browser verifier MUST verify PREDICT tokenProgram identity (keys[aIdx[11]] === TOKEN_PROG_ID)
  const swapMsgBytes = new Uint8Array(bundle.messageBytes);
  // Swap the TOKEN_PROGRAM_ID key inside the serialized Legacy message with SYSTEM_PROGRAM_ID (32 zero bytes)
  const tokenProgBytes = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA").toBytes();
  let tokOff = -1;
  for (let i = 0; i <= swapMsgBytes.length - 32; i++) {
    let ok = true;
    for (let j = 0; j < 32; j++) {
      if (swapMsgBytes[i + j] !== tokenProgBytes[j]) {
        ok = false;
        break;
      }
    }
    if (ok) {
      tokOff = i;
      break;
    }
  }
  assert.ok(tokOff > 0, "must locate TOKEN_PROGRAM_ID in serialized 2-strike message");
  // Test direct swap tokenProgram check by building a 1-swap message whose tokenProgram key is replaced with a different readonly pubkey
  const spoofMsg = new Uint8Array(swapMsgBytes);
  spoofMsg.set(new PublicKey("11111111111111111111111111111111").toBytes(), tokOff);
  assert.throws(
    () =>
      verifyV2BundleMessageLocal(spoofMsg, {
        kind: "TWO_STRIKE_BUNDLE",
        signer,
        legs: [
          { marketPda: pdaA, dirByte: 1, amountInRaw: 2_000_000, minOutputRaw: 2_400_000 },
          { marketPda: pdaB, dirByte: 1, amountInRaw: 2_000_000, minOutputRaw: 3_100_000 },
        ],
      }),
    /Invalid ATA programs|Swap tokenProgram account must equal SPL Token Program/i,
  );
});

test("Codex Audit Round 2 P1/P2 regressions: worker /api/rpc/mainnet fails closed on Phoenix outage & /api/swap/simulate marks missing pre-state PARTIAL", async () => {
  const { default: worker } = await import("../src/worker.mjs");
  const kp = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const signer = encodeBase58(new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey)));
  const pdaA = MAINNET_SOL_LADDER_POOLS[3].marketPda;
  const decA = {
    authority: "5tiDSgjjgi5nWKmxRbE5Rej138KD6RpNPhf2MQmgUH9N",
    collateralMint: MAINNET_USDC_MINT,
    yesMint: "So11111111111111111111111111111111111111112",
    noMint: MUSDC_MINT,
    vault: PROTOCOL_DAO,
  };
  const blend = buildUnsignedAtomicBlendTx({
    signerPubkeyStr: signer,
    subaccountIndex: 0,
    phoenixExchange: MOCK_PHOENIX_EXCHANGE,
    phoenixSymbol: "SOL",
    phoenixSide: 1,
    numBaseLots: 10,
    priceInTicks: 5917n,
    marketPdaStr: pdaA,
    marketDecoded: decA,
    direction: "usdcToNo",
    amountInRaw: 2_000_000,
    minOutputRaw: 2_400_000,
    recentBlockhash: "11111111111111111111111111111111",
  });
  const sig = new Uint8Array(await crypto.subtle.sign("Ed25519", kp.privateKey, blend.messageBytes));
  const wire = new Uint8Array(1 + 64 + blend.messageBytes.length);
  wire[0] = 1;
  wire.set(sig, 1);
  wire.set(blend.messageBytes, 65);
  const wireB64 = Buffer.from(wire).toString("base64");

  // Encode a valid 443-byte mock Market account matching decA so cluster market metadata decodes cleanly
  const mktRaw = new Uint8Array(443);
  mktRaw.set([219, 190, 213, 55, 0, 227, 198, 154], 0);
  mktRaw.set(new PublicKey(decA.authority).toBytes(), 8);
  mktRaw.set(new PublicKey(decA.collateralMint).toBytes(), 48);
  mktRaw.set(new PublicKey(decA.yesMint).toBytes(), 80);
  mktRaw.set(new PublicKey(decA.noMint).toBytes(), 112);
  mktRaw.set(new PublicKey(decA.vault).toBytes(), 144);
  const mktB64 = Buffer.from(mktRaw).toString("base64");

  const origFetch = globalThis.fetch;
  let sendTxHitUpstream = false;
  let rpcGetMultiShouldFail = false;
  let orderbookMode = "outage503";
  try {
    globalThis.fetch = async (url, init) => {
      const u = String(url);
      if (u.includes("perp-api.phoenix.trade") && u.includes("orderbook")) {
        if (orderbookMode === "outage503") {
          return new Response("Service Unavailable", { status: 503 });
        }
        if (orderbookMode === "emptyBook") {
          return new Response(JSON.stringify({ slot: 2, bids: [], asks: [] }), { status: 200, headers: { "content-type": "application/json" } });
        }
        return new Response(JSON.stringify({ slot: 3, bids: [[60.0, 10]], asks: [[60.04, 10]] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (u.includes("perp-api.phoenix.trade") && u.includes("exchange")) {
        return new Response(JSON.stringify({
          slot: 1,
          keys: {
            globalConfig: MOCK_PHOENIX_EXCHANGE.globalConfig,
            perpAssetMap: MOCK_PHOENIX_EXCHANGE.perpAssetMap,
            globalTraderIndex: MOCK_PHOENIX_EXCHANGE.globalTraderIndex,
            activeTraderBuffer: MOCK_PHOENIX_EXCHANGE.activeTraderBuffer,
          },
          markets: [{ symbol: "SOL", marketPubkey: MOCK_PHOENIX_EXCHANGE.marketsBySymbol.SOL.marketPubkey, splinePubkey: MOCK_PHOENIX_EXCHANGE.marketsBySymbol.SOL.splinePubkey, tickSize: 100, baseLotsDecimals: 2 }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (body.method === "sendTransaction") {
        sendTxHitUpstream = true;
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "SHOULD_NEVER_BROADCAST" }), { status: 200 });
      }
      if (body.method === "getSlot") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: 999 }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (body.method === "getBlockTime") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: 1796706000 }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (body.method === "getMultipleAccounts") {
        const addrs = body.params?.[0] || [];
        if (rpcGetMultiShouldFail && addrs.length <= 3) {
          return new Response("RPC pre-state down", { status: 503 });
        }
        return new Response(JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: {
            context: { slot: 999 },
            value: addrs.map((a) =>
              a === pdaA ? { owner: PM_AMM_PROGRAM_ID, data: [mktB64, "base64"] } : null,
            ),
          },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (body.method === "simulateTransaction") {
        // Return a clean passing simulateTransaction with 2 dummy SPL token accounts (amount=0)
        const splAcc = new Uint8Array(165);
        const splB64 = Buffer.from(splAcc).toString("base64");
        return new Response(JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: {
            context: { slot: 1000 },
            value: {
              err: null,
              unitsConsumed: 500000,
              logs: [
                `Program ${PM_AMM_PROGRAM_ID} invoke [1]`,
                `Program ${PM_AMM_PROGRAM_ID} success`,
              ],
              accounts: [{ data: [splB64, "base64"] }, { data: [splB64, "base64"] }],
            },
          },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response("Not Found", { status: 404 });
    };

    const mockEnv = {
      SOLANA_MAINNET_FALLBACK_RPC: "https://mock-mainnet.invalid",
      SOLANA_DEVNET_FALLBACK_RPC: "https://mock-devnet.invalid",
      PHOENIX_API_BASE: "https://perp-api.phoenix.trade",
    };

    // 1a. /api/rpc/mainnet MUST fail closed (HTTP 403) when Phoenix live orderbook returns HTTP 503!
    const relayRes = await worker.fetch(
      new Request("https://clearline.test/api/rpc/mainnet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: [wireB64, { encoding: "base64" }] }),
      }),
      mockEnv,
    );
    const relayJson = await relayRes.json();
    assert.equal(relayRes.status, 403, `Expected 403 on Phoenix outage, got ${relayRes.status}: ${JSON.stringify(relayJson)}`);
    assert.match(relayJson.error?.message || "", /Phoenix API HTTP 503|failing closed/i);
    assert.equal(sendTxHitUpstream, false, "Upstream sendTransaction MUST NEVER be called when Phoenix is down!");

    // 1b. Signed OOB price ticks (999999999), non-ReduceOnly, and partial-fill IOC MUST ALL be blocked with HTTP 403 by live relay!
    orderbookMode = "live60";
    const signWire = async (msgBytes) => {
      const s = new Uint8Array(await crypto.subtle.sign("Ed25519", kp.privateKey, msgBytes));
      const w = new Uint8Array(1 + 64 + msgBytes.length);
      w[0] = 1;
      w.set(s, 1);
      w.set(msgBytes, 65);
      return Buffer.from(w).toString("base64");
    };
    const oobBlend = buildUnsignedAtomicBlendTx({
      signerPubkeyStr: signer,
      subaccountIndex: 0,
      phoenixExchange: MOCK_PHOENIX_EXCHANGE,
      phoenixSymbol: "SOL",
      phoenixSide: 1,
      numBaseLots: 10,
      priceInTicks: 999999999n,
      marketPdaStr: pdaA,
      marketDecoded: decA,
      direction: "usdcToNo",
      amountInRaw: 2_000_000,
      minOutputRaw: 2_400_000,
      recentBlockhash: "11111111111111111111111111111111",
    });
    const oobRelayRes = await worker.fetch(
      new Request("https://clearline.test/api/rpc/mainnet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: [await signWire(oobBlend.messageBytes), { encoding: "base64" }] }),
      }),
      mockEnv,
    );
    const oobRelayJson = await oobRelayRes.json();
    assert.equal(oobRelayRes.status, 403);
    assert.match(oobRelayJson.error?.message || "", /above allowed ceiling|below allowed floor/i);

    let phxOff = -1;
    for (let i = 0; i <= blend.messageBytes.length - 65; i++) {
      if (blend.messageBytes[i] === 90 && blend.messageBytes[i + 1] === 118 && blend.messageBytes[i + 2] === 192 && blend.messageBytes[i + 3] === 252) {
        phxOff = i;
        break;
      }
    }
    assert.ok(phxOff > 0);
    const noRedMsg = new Uint8Array(blend.messageBytes);
    noRedMsg[phxOff + 63] = 0;
    const noRedRes = await worker.fetch(
      new Request("https://clearline.test/api/rpc/mainnet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: [await signWire(noRedMsg), { encoding: "base64" }] }),
      }),
      mockEnv,
    );
    assert.equal(noRedRes.status, 403);
    const partMsg = new Uint8Array(blend.messageBytes);
    partMsg[phxOff + 28] = 1;
    const partRes = await worker.fetch(
      new Request("https://clearline.test/api/rpc/mainnet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: [await signWire(partMsg), { encoding: "base64" }] }),
      }),
      mockEnv,
    );
    assert.equal(partRes.status, 403);
    assert.equal(sendTxHitUpstream, false);

    // 2. /api/swap/simulate MUST mark PARTIAL_PRE_STATE_UNAVAILABLE and usdcDeltaUi=null when pre-state getMultipleAccounts fails!
    const swapOnly = buildUnsignedSwapTx({
      signerPubkeyStr: signer,
      marketPdaStr: pdaA,
      marketDecoded: decA,
      direction: "usdcToNo",
      amountInRaw: 2_000_000,
      minOutputRaw: 2_400_000,
      recentBlockhash: "11111111111111111111111111111111",
    });
    rpcGetMultiShouldFail = true;
    const simRes = await worker.fetch(
      new Request("https://clearline.test/api/swap/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cluster: "mainnet-beta", messageBase64: swapOnly.messageBase64 }),
      }),
      mockEnv,
    );
    const simJson = await simRes.json();
    assert.equal(simRes.status, 200);
    assert.equal(simJson.postStateDiff.stateObservationMode, "PARTIAL_PRE_STATE_UNAVAILABLE");
    assert.equal(simJson.postStateDiff.preStateComplete, false);
    assert.equal(simJson.postStateDiff.preStateSlot, null);
    assert.equal(simJson.postStateDiff.simSlot, 1000);
    assert.equal(simJson.postStateDiff.usdcDeltaUi, null);
    assert.equal(simJson.postStateDiff.legs[0].sharesDeltaUi, null);

    // 3. /api/swap/simulate MUST distinguish cross-slot (preStateSlot=999 vs simSlot=1000) from same-slot!
    rpcGetMultiShouldFail = false;
    const simCrossRes = await worker.fetch(
      new Request("https://clearline.test/api/swap/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cluster: "mainnet-beta", messageBase64: swapOnly.messageBase64 }),
      }),
      mockEnv,
    );
    const simCrossJson = await simCrossRes.json();
    assert.equal(simCrossRes.status, 200);
    assert.equal(simCrossJson.postStateDiff.stateObservationMode, "MEASURED_CROSS_SLOT_SIM_AND_RETURN");
    assert.equal(simCrossJson.postStateDiff.exactSlotMatch, false);
    assert.equal(simCrossJson.postStateDiff.preStateSlot, 999);
    assert.equal(simCrossJson.postStateDiff.simSlot, 1000);
    assert.equal(simCrossJson.postStateDiff.slotDelta, 1);

    // 4. proof-data.mjs disclosures MUST stay in exact parity with proof/submission.json (including Mainnet RPC disclosure!)
    const fsMod = await import("node:fs");
    const pathMod = await import("node:path");
    const { PROOF_MANIFEST } = await import("../src/proof-data.mjs");
    const diskManifest = JSON.parse(
      fsMod.readFileSync(pathMod.resolve(import.meta.dirname, "..", "proof", "submission.json"), "utf8"),
    );
    assert.deepEqual(PROOF_MANIFEST.disclosures, diskManifest.disclosures);
    assert.match(PROOF_MANIFEST.disclosures.costBudget, /Mainnet RPC/i);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Chaos & Longevity regression: strict JSON schemas, 413 cap, safe-int sub, pre-I/O strike 400, RPC -32005 failover, honest 0-SOL faucet, and 21/21 /proof receipts", async () => {
  const worker = (await import("../src/worker.mjs")).default;
  const { renderProofPage } = await import("../src/ui.mjs");
  const { PROOF_MANIFEST } = await import("../src/proof-data.mjs");
  const { MARKET_DISCRIMINATOR } = await import("../src/pm-amm-core.mjs");

  const origFetch = globalThis.fetch;
  let primaryRpcHits = 0;
  let secondaryRpcHits = 0;
  let phoenixHits = 0;

  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith("https://perp-api.phoenix.trade/")) {
      phoenixHits++;
      return new Response(JSON.stringify({ error: "rate limited" }), {
        status: 429,
        headers: { "content-type": "application/json" },
      });
    }
    if (u === "https://predict-devnet-faucet.test/faucet") {
      return new Response(JSON.stringify({ ok: true, amount: 1000 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (u === "https://rpc-primary.test") {
      primaryRpcHits++;
      const body = JSON.parse(String(init.body || "{}"));
      if (body.method === "getBalance") {
        // Unhealthy HTTP 200 JSON-RPC node-behind error MUST fail over!
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32005, message: "Node is behind by 412 slots" } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      // Malformed empty HTTP 200 JSON envelope MUST also fail over!
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (u === "https://rpc-secondary.test") {
      secondaryRpcHits++;
      const body = JSON.parse(String(init.body || "{}"));
      if (body.method === "getBalance") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { context: { slot: 500 }, value: 0 } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (body.method === "getAccountInfo") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { context: { slot: 500 }, value: null } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (body.method === "getSlot") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: 500 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
    }
    return new Response("not found", { status: 404 });
  };

  const mockEnv = {
    HELIUS_DEVNET_RPC: "https://rpc-primary.test",
    SOLANA_DEVNET_FALLBACK_RPC: "https://rpc-secondary.test",
    HELIUS_MAINNET_RPC: "https://rpc-primary.test",
    SOLANA_MAINNET_FALLBACK_RPC: "https://rpc-secondary.test",
    PREDICT_FAUCET_URL: "https://predict-devnet-faucet.test/faucet",
  };

  try {
    // 1. Strict JSON schema validation across POST routes (zero type-coercion / 500s!)
    const badPosts = [
      ["/api/swap/prepare", { cluster: "devnet", signer: "88aazbFmMSdiX7c7gVp4SUiBPdcgBynaX2kZJLgd6LxS", marketKey: "practice", direction: "usdcToYes", amountInUsdc: true, slippageBps: 100 }],
      ["/api/swap/prepare", { cluster: "devnet", signer: "88aazbFmMSdiX7c7gVp4SUiBPdcgBynaX2kZJLgd6LxS", marketKey: "practice", direction: "usdcToYes", amountInUsdc: [2], slippageBps: 100 }],
      ["/api/swap/prepare", { cluster: null, signer: "88aazbFmMSdiX7c7gVp4SUiBPdcgBynaX2kZJLgd6LxS", marketKey: "practice", direction: "usdcToYes", amountInUsdc: 2, slippageBps: 100 }],
      ["/api/swap/prepare", { cluster: "devnet", signer: { toString: null }, marketKey: "practice", direction: "usdcToYes", amountInUsdc: 2, slippageBps: 100 }],
      ["/api/faucet", { wallet: { toString: null } }],
      ["/api/faucet", []],
      ["/api/atomic-blend/prepare", { signer: "88aazbFmMSdiX7c7gVp4SUiBPdcgBynaX2kZJLgd6LxS", trimBaseLots: true }],
      ["/api/two-strike/prepare", { signer: "88aazbFmMSdiX7c7gVp4SUiBPdcgBynaX2kZJLgd6LxS", legs: "invalid" }],
      ["/api/pm-amm/accrue-probe", { marketKey: 12345 }],
      ["/api/swap/simulate", { cluster: null, messageBase64: "AAAA" }],
    ];
    for (const [route, payload] of badPosts) {
      const r = await worker.fetch(
        new Request("https://clearline.test" + route, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        }),
        mockEnv,
      );
      assert.equal(r.status, 400, `Expected HTTP 400 for ${route} payload ${JSON.stringify(payload)}, got ${r.status}`);
    }

    // 2. Oversized POST body (>16KB) -> HTTP 413
    const bigRes = await worker.fetch(
      new Request("https://clearline.test/api/swap/prepare", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pad: "x".repeat(20_000) }),
      }),
      mockEnv,
    );
    assert.equal(bigRes.status, 413);

    // 3. Safe-integer subaccount overflow -> HTTP 400 (NOT 500)
    const bigSubRes = await worker.fetch(
      new Request("https://clearline.test/api/decision?asset=SOL&sub=999999999999999999999999"),
      mockEnv,
    );
    assert.equal(bigSubRes.status, 400);

    // 4. Pre-I/O strike validation returns 400 WITHOUT touching Phoenix (zero 429 leakage!)
    phoenixHits = 0;
    const badStrikeAvgo = await worker.fetch(
      new Request("https://clearline.test/api/decision?asset=AVGO&strike=350"),
      mockEnv,
    );
    assert.equal(badStrikeAvgo.status, 400);
    assert.equal(phoenixHits, 0, "Strike 400 must fail before any Phoenix network I/O");

    const badStrikeSol = await worker.fetch(
      new Request("https://clearline.test/api/decision?asset=SOL&strike=999"),
      mockEnv,
    );
    assert.equal(badStrikeSol.status, 400);
    assert.equal(phoenixHits, 0);

    // 5. Faucet honesty + RPC unhealthy-200 (-32005 & {}) failover to secondary RPC!
    primaryRpcHits = 0;
    secondaryRpcHits = 0;
    const faucetRes = await worker.fetch(
      new Request("https://clearline.test/api/faucet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: "88aazbFmMSdiX7c7gVp4SUiBPdcgBynaX2kZJLgd6LxS" }),
      }),
      mockEnv,
    );
    const faucetJson = await faucetRes.json();
    assert.equal(faucetRes.status, 200);
    assert.ok(primaryRpcHits >= 2, "Primary RPC should be tried first");
    assert.ok(secondaryRpcHits >= 2, "Unhealthy HTTP 200 (-32005 & {}) must fail over to secondary RPC");
    assert.equal(faucetJson.readyForSwap, false, "0-SOL burner must NEVER report readyForSwap=true");
    assert.equal(faucetJson.gasStatus, "UNAVAILABLE_ZERO_SOL");
    assert.equal(faucetJson.gasDrip.reason, "gas_reserve_unconfigured_zero_sol");

    // 6. /proof HTML completeness (#17, #18, #19): all 21 receipt sigs present, zero inline onclick clipboard, Controller State PDA linked, 0-byte Authority PDA not linked as Solscan account
    const proofHtml = renderProofPage(PROOF_MANIFEST, { devnetSlot: 1, markets: {} }, { mainnetSlot: 1, pools: [] });
    assert.doesNotMatch(proofHtml, /onclick="navigator\.clipboard/);
    assert.match(proofHtml, /data-copy-sig="/);
    assert.match(proofHtml, /getMultipleAccounts<\/span> on every request/);
    assert.ok(proofHtml.includes(PROOF_MANIFEST.timelockController.lockedMarket.controllerStatePda));
    assert.ok(!proofHtml.includes(`solscan.io/account/${PROOF_MANIFEST.timelockController.lockedMarket.marketAuthorityPda}`));
    const requiredSigs = [
      PROOF_MANIFEST.markets.avgoEarnings.createSignature,
      PROOF_MANIFEST.markets.avgoPractice.createSignature,
      PROOF_MANIFEST.shortLifecycle.market.createSignature,
      PROOF_MANIFEST.shortLifecycle.receipts.allowedSwap.signature,
      PROOF_MANIFEST.shortLifecycle.receipts.rejected6007Swap.signature,
      PROOF_MANIFEST.shortLifecycle.receipts.qaOppositeCoverageSwap.signature,
      PROOF_MANIFEST.shortLifecycle.receipts.resolveMarket.signature,
      PROOF_MANIFEST.shortLifecycle.receipts.claimWinnings.signature,
      PROOF_MANIFEST.browserE2e.receipts.reserveFunding.signature,
      PROOF_MANIFEST.browserE2e.receipts.livePracticeSwap.signature,
      PROOF_MANIFEST.browserE2e.receipts.liveBrowser6007.signature,
      PROOF_MANIFEST.browserE2e.receipts.freshZeroSolBurnerSwap.fundingSignature,
      PROOF_MANIFEST.browserE2e.receipts.freshZeroSolBurnerSwap.signature,
      PROOF_MANIFEST.timelockController.deploySignature,
      ...PROOF_MANIFEST.timelockController.receipts.map((r) => r.signature),
    ];
    assert.equal(requiredSigs.length, 21);
    for (const s of requiredSigs) {
      assert.ok(proofHtml.includes(s), `/proof missing receipt signature ${s}`);
    }

    // 7. Rendered Desk inline <script> MUST parse cleanly with zero syntax errors
    const deskHtml = renderDeskPage(PROOF_MANIFEST, {}, {}, MAINNET_SOL_LADDER_POOLS);
    const scriptMatch = deskHtml.match(/<script type="module">([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch);
    // Validate full script syntax (strip nothing — wrap in async function so syntax/escapes are checked by V8!)
    assert.doesNotThrow(() => new Function(`return async function() { ${scriptMatch[1]} };`));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Codex Re-Audit Round 2 regressions: UTF-8 413 cap, pre-metadata malformed tx 0-I/O reject, RPC error:{} failover, and ttl=0 Phoenix coalescing", async () => {
  const worker = (await import("../src/worker.mjs")).default;
  const { fetchPhoenixTrader } = await import("../src/phoenix.mjs");

  const origFetch = globalThis.fetch;
  let primaryHits = 0;
  let secondaryHits = 0;
  let phoenixCalls = 0;
  let anyRpcCalls = 0;

  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith("https://perp-api.phoenix.trade/")) {
      phoenixCalls++;
      await new Promise((r) => setTimeout(r, 25));
      return new Response(JSON.stringify({ authority: "coalesce-test", slot: 123, snapshot: { subaccounts: [] } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    anyRpcCalls++;
    if (u === "https://rpc-empty-err.test") {
      primaryHits++;
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: {} }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (u === "https://rpc-ok.test") {
      secondaryHits++;
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { context: { slot: 999 }, value: 0 } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("not found", { status: 404 });
  };

  const mockEnv = {
    HELIUS_DEVNET_RPC: "https://rpc-empty-err.test",
    SOLANA_DEVNET_FALLBACK_RPC: "https://rpc-ok.test",
    HELIUS_MAINNET_RPC: "https://rpc-empty-err.test",
    SOLANA_MAINNET_FALLBACK_RPC: "https://rpc-ok.test",
  };

  try {
    // 1. UTF-8 multi-byte oversize body (>16,384 UTF-8 bytes even though UTF-16 length < 16,384!) -> HTTP 413
    const utf8Over16k = JSON.stringify({ pad: "€".repeat(6000) });
    assert.ok(utf8Over16k.length < 16_384, "UTF-16 length is under 16KB");
    assert.ok(Buffer.byteLength(utf8Over16k, "utf8") > 16_384, "UTF-8 byte length exceeds 16KB");
    const r413Swap = await worker.fetch(
      new Request("https://clearline.test/api/swap/prepare", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: utf8Over16k,
      }),
      mockEnv,
    );
    assert.equal(r413Swap.status, 413);

    const utf8Over12k = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getBalance", params: ["€".repeat(4500)] });
    assert.ok(utf8Over12k.length < 12_288);
    assert.ok(Buffer.byteLength(utf8Over12k, "utf8") > 12_288);
    const r413Rpc = await worker.fetch(
      new Request("https://clearline.test/api/rpc/devnet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: utf8Over12k,
      }),
      mockEnv,
    );
    assert.equal(r413Rpc.status, 413);

    // 1b. Chunked raw-wire UTF-8 BOM body at 16,387 bytes (swap) and 12,291 bytes (rpc) MUST return 413 (BOM cannot bypass maxBytes!)
    const bom = new Uint8Array([0xef, 0xbb, 0xbf]);
    const swapAscii16384 = Buffer.from(`{"pad":"${"a".repeat(16_384 - 10)}"}`, "utf8");
    assert.equal(swapAscii16384.byteLength, 16_384);
    const bomSwapBody = new Uint8Array(bom.length + swapAscii16384.length);
    bomSwapBody.set(bom, 0);
    bomSwapBody.set(swapAscii16384, 3);
    assert.equal(bomSwapBody.byteLength, 16_387);
    const r413BomSwap = await worker.fetch(
      new Request("https://clearline.test/api/swap/prepare", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: bomSwapBody,
      }),
      mockEnv,
    );
    assert.equal(r413BomSwap.status, 413);

    const rpcAscii12288 = Buffer.from(`{"jsonrpc":"2.0","id":1,"method":"getBalance","params":["${"a".repeat(12_288 - 60)}"]}`, "utf8");
    assert.equal(rpcAscii12288.byteLength, 12_288);
    const bomRpcBody = new Uint8Array(bom.length + rpcAscii12288.length);
    bomRpcBody.set(bom, 0);
    bomRpcBody.set(rpcAscii12288, 3);
    assert.equal(bomRpcBody.byteLength, 12_291);
    const r413BomRpc = await worker.fetch(
      new Request("https://clearline.test/api/rpc/devnet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: bomRpcBody,
      }),
      mockEnv,
    );
    assert.equal(r413BomRpc.status, 413);

    // 2. Malformed Legacy message structure (AND readonly fee-payer header msg[0]=1,msg[1]=1!) MUST fail BEFORE any RPC/Phoenix metadata I/O!
    anyRpcCalls = 0;
    phoenixCalls = 0;
    const fakeMalformedMsg = new Uint8Array(40);
    fakeMalformedMsg[0] = 1; // numRequiredSignatures = 1
    fakeMalformedMsg[3] = 5; // claims 5 keys (needs 160 bytes) but buffer is only 40 bytes!
    const badSim = await worker.fetch(
      new Request("https://clearline.test/api/swap/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cluster: "mainnet-beta", messageBase64: Buffer.from(fakeMalformedMsg).toString("base64") }),
      }),
      mockEnv,
    );
    assert.equal(badSim.status, 400);
    assert.equal(anyRpcCalls, 0, "Malformed Legacy message must fail before RPC I/O");
    assert.equal(phoenixCalls, 0, "Malformed Legacy message must fail before Phoenix I/O");

    // Valid length & framing EXCEPT numReadonlySignedAccounts=1 (readonly fee payer!) -> MUST reject 400 with ZERO RPC/Phoenix calls!
    const roFeePayerMsg = new Uint8Array(3 + 1 + 64 + 32 + 1 + 4);
    roFeePayerMsg[0] = 1; // 1 signer
    roFeePayerMsg[1] = 1; // INVALID: readonly fee payer!
    roFeePayerMsg[2] = 1;
    roFeePayerMsg[3] = 2; // 2 account keys (64 bytes)
    roFeePayerMsg[3 + 1 + 64 + 32] = 1; // 1 instruction
    roFeePayerMsg[3 + 1 + 64 + 32 + 1] = 1; // progIdx = 1
    const badRoSim = await worker.fetch(
      new Request("https://clearline.test/api/swap/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cluster: "mainnet-beta", messageBase64: Buffer.from(roFeePayerMsg).toString("base64") }),
      }),
      mockEnv,
    );
    assert.equal(badRoSim.status, 400);
    assert.equal(anyRpcCalls, 0, "Readonly fee-payer header must reject before RPC I/O");
    assert.equal(phoenixCalls, 0, "Readonly fee-payer header must reject before Phoenix I/O");

    const fakeMalformedWire = new Uint8Array(1 + 64 + fakeMalformedMsg.length);
    fakeMalformedWire[0] = 1;
    fakeMalformedWire.set(fakeMalformedMsg, 65);
    const badRelay = await worker.fetch(
      new Request("https://clearline.test/api/rpc/mainnet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: [Buffer.from(fakeMalformedWire).toString("base64")] }),
      }),
      mockEnv,
    );
    assert.equal(badRelay.status, 403);
    assert.equal(anyRpcCalls, 0, "Malformed wire TX must fail before RPC I/O");

    // 3. Empty JSON-RPC error:{} MUST fail over from primary to secondary!
    primaryHits = 0;
    secondaryHits = 0;
    const balRes = await worker.fetch(
      new Request("https://clearline.test/api/rpc/devnet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getBalance", params: ["88aazbFmMSdiX7c7gVp4SUiBPdcgBynaX2kZJLgd6LxS"] }),
      }),
      mockEnv,
    );
    const balJson = await balRes.json();
    assert.equal(balRes.status, 200);
    assert.equal(primaryHits, 1);
    assert.equal(secondaryHits, 1);
    assert.equal(balJson.result.value, 0);

    // 4. Three concurrent ttlSec=0 fresh Phoenix reads coalesce into 1 upstream HTTP call!
    phoenixCalls = 0;
    const results = await Promise.all([
      fetchPhoenixTrader("96GLv8FHdDH1UbkkqBwwqMi3j5duydiRZLr9WkmTPDEZ", 0),
      fetchPhoenixTrader("96GLv8FHdDH1UbkkqBwwqMi3j5duydiRZLr9WkmTPDEZ", 0),
      fetchPhoenixTrader("96GLv8FHdDH1UbkkqBwwqMi3j5duydiRZLr9WkmTPDEZ", 0),
    ]);
    assert.equal(results.length, 3);
    assert.equal(phoenixCalls, 1, "3 concurrent ttl=0 Phoenix reads must coalesce into 1 upstream fetch");
  } finally {
    globalThis.fetch = origFetch;
  }
});
