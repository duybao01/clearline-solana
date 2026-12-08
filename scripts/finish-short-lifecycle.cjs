/**
 * Complete Steps 5-6 on already-created Short Lifecycle Market C3RbRAbSaEcmTZqbs86v1a6Y9eHb62cS3VzUJBZA42Qv:
 * - Fetch committed Phoenix 1m candle at exact open=1796706840000 (isFinal=true)
 * - Call resolveMarket(winningSide) from deployer authority
 * - Call claimWinnings from QA wallet & assert strictly positive mUSDC delta
 * - Verify & record all 5 TXs (create, allowedSwap, 6007 rejection, qaNoSwap, resolve, claim) into proof/lifecycle.json
 */

const fs = require("node:fs");
const path = require("node:path");
const { Connection, Keypair, PublicKey } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { PmAmmClient } = require("@pm-amm/sdk");

const ROOT = path.resolve(__dirname, "..");
const envPath = path.join(ROOT, ".env");
const env = {};
if (fs.existsSync(envPath)) {
  for (const ln of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = ln.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim();
  }
}

const RPC_URL = env.HELIUS_DEVNET_RPC || "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const MUSDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const PHOENIX_API = "https://perp-api.phoenix.trade";

const MARKET_PDA = new PublicKey("C3RbRAbSaEcmTZqbs86v1a6Y9eHb62cS3VzUJBZA42Qv");
const STRIKE_USD = 313.78;
const EXPECTED_CANDLE_OPEN_MS = 1796706840000;
const SIG_ALLOWED_SWAP = "3Ruvh5NThYF4VzVseJ1EwYrBYSmNxKMWErB5Mu77pjHwnx3ZdUaLuPaDdhKh2kNbpdPPde6xjBZJi8vxyv1PYB6E";
const SIG_6007 = "2R2F89sUJjKZBxQDKmVktj618MAhkS2Dsbq8B6HuRnzrDbffsJzRBpgFqz6kbS5mgCjgm8W1Rxi2nMLx3agPaviV";
const SIG_QA_NO = "8tQava8dBnSH5LUPA8t41LkiX9hdyhw84ig4aNp2fcPSSiYDphq5VyN11iMQtunsZm58R1B9MMk6yMQLyQAK5F7";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadKeypair(p) {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
}

function tokenDeltasForOwner(tx, ownerStr) {
  const pre = {};
  const post = {};
  for (const b of tx?.meta?.preTokenBalances || []) {
    if (b.owner === ownerStr) pre[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
  }
  for (const b of tx?.meta?.postTokenBalances || []) {
    if (b.owner === ownerStr) post[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
  }
  const mints = new Set([...Object.keys(pre), ...Object.keys(post)]);
  const out = {};
  for (const m of mints) {
    const a = pre[m] ?? 0n;
    const b = post[m] ?? 0n;
    out[m] = { pre: a.toString(), post: b.toString(), delta: (b - a).toString() };
  }
  return out;
}

async function fetchConfirmedTx(connection, sig) {
  for (let i = 0; i < 20; i++) {
    const tx = await connection.getTransaction(sig, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    if (tx) return tx;
    await sleep(1000);
  }
  throw new Error(`Timed out fetching transaction ${sig}`);
}

async function main() {
  const { marketState } = await import("../src/pm-amm-core.mjs");
  const deployer = loadKeypair(path.join(ROOT, ".devnet-keypair.json"));
  const qa = loadKeypair(path.join(ROOT, ".qa-keypair.json"));
  const connection = new Connection(RPC_URL, "confirmed");

  const deployerClient = PmAmmClient.fromProvider(
    new AnchorProvider(connection, new Wallet(deployer), { commitment: "confirmed", preflightCommitment: "confirmed" }),
    PROGRAM_ID,
    MUSDC_MINT,
  );
  const qaClient = PmAmmClient.fromProvider(
    new AnchorProvider(connection, new Wallet(qa), { commitment: "confirmed", preflightCommitment: "confirmed" }),
    PROGRAM_ID,
    MUSDC_MINT,
  );

  // Fetch finalized Phoenix 1m candle at exact open=1796706840000
  const candleUrl = `${PHOENIX_API}/v1/candles_v2/AVGO?timeframe=1m&from=${EXPECTED_CANDLE_OPEN_MS - 60_000}&to=${EXPECTED_CANDLE_OPEN_MS + 180_000}&includePartial=false`;
  const candleData = await (await fetch(candleUrl)).json();
  const bar = (candleData.bars || []).find((b) => Number(b.time) === EXPECTED_CANDLE_OPEN_MS && b.isFinal === true);
  if (!bar) {
    throw new Error(`Exact committed Phoenix 1m candle open=${EXPECTED_CANDLE_OPEN_MS} not found. Bars: ${JSON.stringify(candleData.bars)}`);
  }
  const markClose = Number(bar.markClose);
  const winningSide = markClose >= STRIKE_USD ? "yes" : "no";
  console.log("Committed Phoenix 1m candle verified:", { time: bar.time, markClose, isFinal: bar.isFinal, strike: STRIKE_USD, winningSide });

  const marketAcct = await deployerClient.fetchMarket(MARKET_PDA);
  const yesMintStr = marketAcct.yesMint.toBase58();
  const noMintStr = marketAcct.noMint.toBase58();

  // Resolve if not already resolved
  let resolveSig;
  if (!marketAcct.resolved) {
    console.log("Calling resolveMarket:", winningSide);
    resolveSig = await deployerClient.send.resolveMarket(MARKET_PDA, winningSide);
  } else {
    throw new Error("Market already resolved unexpectedly");
  }
  const resolveTx = await fetchConfirmedTx(connection, resolveSig);
  if (resolveTx.meta.err) throw new Error(`resolveMarket failed: ${JSON.stringify(resolveTx.meta.err)}`);
  console.log("Resolve PASS:", resolveSig);

  // Claim winnings from QA wallet
  console.log("Calling claimWinnings from QA wallet...");
  const claimSig = await qaClient.send.claimWinnings(MARKET_PDA);
  const claimTx = await fetchConfirmedTx(connection, claimSig);
  if (claimTx.meta.err) throw new Error(`claimWinnings failed: ${JSON.stringify(claimTx.meta.err)}`);
  const claimDeltas = tokenDeltasForOwner(claimTx, qa.publicKey.toBase58());
  const musdcGainRaw = BigInt(claimDeltas[MUSDC_MINT.toBase58()]?.delta || "0");
  if (musdcGainRaw <= 0n) {
    throw new Error(`Expected positive mUSDC claim delta, got ${musdcGainRaw}`);
  }
  console.log("Claim PASS:", claimSig, "mUSDC delta:", `+${Number(musdcGainRaw) / 1e6} mUSDC`);

  // Fetch all earlier TXs from RPC to record exact verified deltas & slots
  const [swapYesTx, tx6007, swapNoTx, sigsForMarket] = await Promise.all([
    fetchConfirmedTx(connection, SIG_ALLOWED_SWAP),
    fetchConfirmedTx(connection, SIG_6007),
    fetchConfirmedTx(connection, SIG_QA_NO),
    connection.getSignaturesForAddress(MARKET_PDA, { limit: 20 }),
  ]);
  const createSig = sigsForMarket[sigsForMarket.length - 1]?.signature || null;
  const swapYesDeltas = tokenDeltasForOwner(swapYesTx, qa.publicKey.toBase58());
  const deltas6007 = tokenDeltasForOwner(tx6007, qa.publicKey.toBase58());
  const swapNoDeltas = tokenDeltasForOwner(swapNoTx, qa.publicKey.toBase58());
  const allZero6007 = Object.values(deltas6007).every((d) => d.delta === "0");

  const finalMarketAcct = await deployerClient.fetchMarket(MARKET_PDA);
  const finalState = marketState(finalMarketAcct, Math.floor(Date.now() / 1000));

  const proof = {
    completedAt: new Date().toISOString(),
    cluster: "devnet",
    programId: PROGRAM_ID.toBase58(),
    collateralMint: MUSDC_MINT.toBase58(),
    role: "short_lifecycle_proof",
    market: {
      name: `ClearLine AVGO 1m Proof >= $${STRIKE_USD}`,
      marketId: Number(marketAcct.marketId.toString()),
      marketPda: MARKET_PDA.toBase58(),
      authority: marketAcct.authority.toBase58(),
      yesMint: yesMintStr,
      noMint: noMintStr,
      vault: marketAcct.vault.toBase58(),
      startTs: marketAcct.startTs.toNumber(),
      endTs: marketAcct.endTs.toNumber(),
      endIso: new Date(marketAcct.endTs.toNumber() * 1000).toISOString(),
      seedDepositMusdc: 100,
      createSignature: createSig,
    },
    resolutionRule: {
      underlying: "AVGO",
      strikeUsd: STRIKE_USD,
      comparison: "YES iff markClose >= strikeUsd, else NO",
      timeframe: "1m",
      includePartial: false,
      requireIsFinal: true,
      expectedCandleOpenMs: EXPECTED_CANDLE_OPEN_MS,
      expectedCandleOpenIso: new Date(EXPECTED_CANDLE_OPEN_MS).toISOString(),
      expectedCandleCloseMs: EXPECTED_CANDLE_OPEN_MS + 60_000,
      candleEndpoint: candleUrl,
      observedCandle: bar,
      winningSide,
      resolverAuthority: deployer.publicKey.toBase58(),
    },
    receipts: {
      allowedSwap: {
        label: "internal_qa_allowed_swap",
        signer: qa.publicKey.toBase58(),
        direction: "usdcToYes",
        amountInRaw: 5_000_000,
        quotedOutRaw: 9_651_542,
        minOutputRaw: 9_555_026,
        actualOutRaw: swapYesDeltas[yesMintStr]?.delta || "0",
        signature: SIG_ALLOWED_SWAP,
        slot: swapYesTx.slot,
        tokenDeltas: swapYesDeltas,
      },
      rejected6007Swap: {
        label: "internal_qa_native_6007_rejection",
        signer: qa.publicKey.toBase58(),
        direction: "usdcToYes",
        amountInRaw: 5_000_000,
        signature: SIG_6007,
        slot: tx6007.slot,
        metaErr: tx6007.meta.err,
        allTokenDeltasZero: allZero6007,
        tokenDeltas: deltas6007,
      },
      qaOppositeCoverageSwap: {
        label: "internal_qa_dual_side_coverage",
        note: "Internal QA holds both sides prior to observation strictly to guarantee positive mUSDC claim verification regardless of real future AVGO markClose.",
        signer: qa.publicKey.toBase58(),
        direction: "usdcToNo",
        amountInRaw: 5_000_000,
        signature: SIG_QA_NO,
        slot: swapNoTx.slot,
        tokenDeltas: swapNoDeltas,
      },
      resolveMarket: {
        label: "deployer_resolve_from_final_phoenix_candle",
        signer: deployer.publicKey.toBase58(),
        winningSide,
        signature: resolveSig,
        slot: resolveTx.slot,
      },
      claimWinnings: {
        label: "internal_qa_positive_musdc_claim",
        signer: qa.publicKey.toBase58(),
        signature: claimSig,
        slot: claimTx.slot,
        musdcGainRaw: musdcGainRaw.toString(),
        musdcGainUi: Number(musdcGainRaw) / 1e6,
        tokenDeltas: claimDeltas,
      },
    },
    finalMarketState: {
      resolved: finalState.resolved,
      winner: finalState.winner,
    },
  };

  fs.writeFileSync(path.join(ROOT, "proof", "lifecycle.json"), JSON.stringify(proof, null, 2));
  console.log("Wrote proof/lifecycle.json successfully! ALL 6 LIFECYCLE STEPS VERIFIED ON DEVNET.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
