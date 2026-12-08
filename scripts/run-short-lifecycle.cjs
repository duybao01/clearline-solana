/**
 * Step 2B: Full End-to-End Short Lifecycle Proof on Solana Devnet (`GV1FMGHR...`):
 *  1. Create & seed short market (`end_ts > Clock.now + 300s`, buffer +340s) with fixed future 1m candle rule.
 *  2. Execute allowed swap from dedicated internal QA wallet -> verify exact pre/post mUSDC & YES deltas.
 *  3. Execute on-chain rejected swap (`SlippageExceeded 6007`, skipPreflight:true) -> verify Custom(6007) & 0 token delta.
 *  4. Execute internal QA opposite-side swap (`usdcToNo`) -> labeled internal QA coverage so positive mUSDC claim is guaranteed for real future outcome.
 *  5. Wait past `end_ts` + committed Phoenix `/v1/candles_v2/AVGO` 1m bar (`time === expectedCandleOpenMs && isFinal === true`).
 *  6. Call `resolveMarket` using real `markClose >= strike` -> call `claimWinnings` from QA wallet -> assert strictly positive `mUSDC` delta (`post > pre`).
 *
 * Saves complete verified receipts to `proof/lifecycle.json`.
 */

const fs = require("node:fs");
const path = require("node:path");
const {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  Transaction,
} = require("@solana/web3.js");
const {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} = require("@solana/spl-token");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { CU, PROTOCOL_DAO, PmAmmClient } = require("@pm-amm/sdk");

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

async function fetchFinalizedCandle(expectedOpenMs) {
  const from = expectedOpenMs - 60_000;
  const to = expectedOpenMs + 180_000;
  const url = `${PHOENIX_API}/v1/candles_v2/AVGO?timeframe=1m&from=${from}&to=${to}&includePartial=false`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Phoenix candles_v2 HTTP ${res.status}`);
  const data = await res.json();
  const bar = (data.bars || []).find((b) => Number(b.time) === expectedOpenMs && b.isFinal === true);
  return { url, bar: bar || null, barsCount: (data.bars || []).length };
}

async function main() {
  const { marketState, quoteSwap } = await import("../src/pm-amm-core.mjs");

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

  // Get live AVGO mark as strike so real outcome is genuinely live and 50/50
  const ob = await (await fetch(`${PHOENIX_API}/v1/view/orderbook/AVGO`)).json();
  const strikeUsd = Number((((Number(ob.bids[0][0]) + Number(ob.asks[0][0])) / 2)).toFixed(2));

  // 1. Create short market: end_ts > Clock.now + 300s (buffer +340s)
  const durationSecs = 340;
  const name = `ClearLine AVGO 1m Proof >= $${strikeUsd}`;
  console.log("[1/6] Creating Short Lifecycle Market:", { name, durationSecs, strikeUsd });
  const created = await deployerClient.send.createMarket({
    name,
    durationSecs,
    initialPriceBps: 5000,
    depositUsdc: 100,
  });
  const marketPda = new PublicKey(created.marketPda);
  const marketAcct = await deployerClient.fetchMarket(marketPda);
  const endTs = marketAcct.endTs.toNumber();
  const yesMintStr = marketAcct.yesMint.toBase58();
  const noMintStr = marketAcct.noMint.toBase58();
  // Fixed future 1m candle strictly opening at or right after endTs (UTC minute boundary)
  const expectedCandleOpenMs = Math.ceil(endTs / 60) * 60 * 1000;
  const expectedCandleCloseMs = expectedCandleOpenMs + 60_000;

  console.log("  Market PDA:", marketPda.toBase58());
  console.log("  endTs:", endTs, new Date(endTs * 1000).toISOString());
  console.log("  expectedCandleOpenMs:", expectedCandleOpenMs, new Date(expectedCandleOpenMs).toISOString());

  // 2. Allowed swap (QA buys YES with 5 mUSDC) using accrual-aware quoteSwap + 1% slippage cap
  console.log("[2/6] Executing allowed QA swap (5 mUSDC -> YES)...");
  const slotNow = await connection.getSlot("confirmed");
  const blockTime = (await connection.getBlockTime(slotNow)) || Math.floor(Date.now() / 1000);
  const mBeforeSwap = await deployerClient.fetchMarket(marketPda);
  const qYes = quoteSwap(mBeforeSwap, "usdcToYes", 5_000_000, blockTime, 100);
  const swapYesSig = await qaClient.send.swap(marketPda, "usdcToYes", qYes.amountInRaw, qYes.minOutputRaw);
  const swapYesTx = await fetchConfirmedTx(connection, swapYesSig);
  const swapYesDeltas = tokenDeltasForOwner(swapYesTx, qa.publicKey.toBase58());
  const actualYesOut = BigInt(swapYesDeltas[yesMintStr]?.delta || "0");
  if (swapYesTx.meta.err) throw new Error(`Allowed swap failed: ${JSON.stringify(swapYesTx.meta.err)}`);
  if (actualYesOut < BigInt(qYes.minOutputRaw)) {
    throw new Error(`Actual YES out ${actualYesOut} < minOutput ${qYes.minOutputRaw}`);
  }
  console.log("  Allowed swap PASS:", swapYesSig, "YES delta:", actualYesOut.toString(), "quoted:", qYes.outRaw, "minOut:", qYes.minOutputRaw);

  // 3. On-chain SlippageExceeded (6007) rejection with skipPreflight: true
  console.log("[3/6] Executing deliberate on-chain 6007 SlippageExceeded rejection...");
  const mBefore6007 = await deployerClient.fetchMarket(marketPda);
  const now6007 = Math.floor(Date.now() / 1000);
  const q6007 = quoteSwap(mBefore6007, "usdcToYes", 5_000_000, now6007, 100);
  const impossibleMinOut = q6007.outRaw * 2; // strictly impossible -> native 6007 SlippageExceeded

  const preIxs = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: CU.HEAVY }),
    createAssociatedTokenAccountIdempotentInstruction(qa.publicKey, getAssociatedTokenAddressSync(MUSDC_MINT, PROTOCOL_DAO, true), PROTOCOL_DAO, MUSDC_MINT),
    createAssociatedTokenAccountIdempotentInstruction(qa.publicKey, getAssociatedTokenAddressSync(MUSDC_MINT, marketAcct.authority, true), marketAcct.authority, MUSDC_MINT),
  ];
  const badSwapIx = await qaClient.ix.swap({
    signer: qa.publicKey,
    market: marketPda,
    direction: "usdcToYes",
    amountIn: q6007.amountInRaw,
    minOutput: impossibleMinOut,
    creatorAuthority: marketAcct.authority,
    collateralMint: MUSDC_MINT,
  });
  const latestBh = await connection.getLatestBlockhash("confirmed");
  const badTx = new Transaction({ feePayer: qa.publicKey, ...latestBh }).add(...preIxs, badSwapIx);
  badTx.sign(qa);
  const sig6007 = await connection.sendRawTransaction(badTx.serialize(), { skipPreflight: true });
  await connection.confirmTransaction({ signature: sig6007, ...latestBh }, "confirmed");
  const tx6007 = await fetchConfirmedTx(connection, sig6007);
  const errStr6007 = JSON.stringify(tx6007.meta.err);
  const deltas6007 = tokenDeltasForOwner(tx6007, qa.publicKey.toBase58());
  const allZero6007 = Object.values(deltas6007).every((d) => d.delta === "0");
  if (!errStr6007.includes("6007")) {
    throw new Error(`Expected Custom 6007 on-chain error, got: ${errStr6007}`);
  }
  if (!allZero6007) {
    throw new Error(`Expected 0 token deltas on 6007 rejection, got: ${JSON.stringify(deltas6007)}`);
  }
  console.log("  On-chain 6007 PASS:", sig6007, "err:", errStr6007, "tokenDeltas=0");

  // 4. Internal QA opposite-side swap (5 mUSDC -> NO) so positive mUSDC claim is guaranteed on real outcome
  console.log("[4/6] Executing internal QA opposite-side coverage swap (5 mUSDC -> NO)...");
  const mBeforeNo = await deployerClient.fetchMarket(marketPda);
  const qNo = quoteSwap(mBeforeNo, "usdcToNo", 5_000_000, Math.floor(Date.now() / 1000), 100);
  const swapNoSig = await qaClient.send.swap(marketPda, "usdcToNo", qNo.amountInRaw, qNo.minOutputRaw);
  const swapNoTx = await fetchConfirmedTx(connection, swapNoSig);
  const swapNoDeltas = tokenDeltasForOwner(swapNoTx, qa.publicKey.toBase58());
  console.log("  Internal QA NO swap PASS:", swapNoSig, "NO delta:", swapNoDeltas[noMintStr]?.delta);

  // 5. Wait until past endTs AND committed Phoenix 1m candle isFinal === true
  const waitMs = Math.max(0, expectedCandleCloseMs + 8_000 - Date.now());
  console.log(`[5/6] Waiting ${Math.ceil(waitMs / 1000)}s for endTs & committed Phoenix 1m candle (${new Date(expectedCandleOpenMs).toISOString()})...`);
  if (waitMs > 0) await sleep(waitMs);

  let candleResult = null;
  for (let attempt = 1; attempt <= 24; attempt++) {
    const r = await fetchFinalizedCandle(expectedCandleOpenMs);
    if (r.bar) {
      candleResult = r;
      break;
    }
    console.log(`  Attempt ${attempt}: candle not yet final (bars=${r.barsCount}), sleeping 5s...`);
    await sleep(5000);
  }
  if (!candleResult?.bar) {
    throw new Error(`Committed Phoenix 1m candle for open=${expectedCandleOpenMs} never arrived as isFinal=true`);
  }
  // Ensure chain clock is strictly past endTs too
  while (true) {
    const s = await connection.getSlot("confirmed");
    const bt = await connection.getBlockTime(s);
    if (bt && bt > endTs) break;
    await sleep(2000);
  }

  const bar = candleResult.bar;
  const markClose = Number(bar.markClose);
  const winningSide = markClose >= strikeUsd ? "yes" : "no";
  console.log(`  Committed candle verified: open=${bar.time} markClose=${markClose} isFinal=${bar.isFinal} -> winningSide=${winningSide}`);

  // 6. Resolve Market & Claim Winnings -> assert positive mUSDC delta
  console.log("[6/6] Calling resolveMarket and claimWinnings...");
  const resolveSig = await deployerClient.send.resolveMarket(marketPda, winningSide);
  const resolveTx = await fetchConfirmedTx(connection, resolveSig);
  if (resolveTx.meta.err) throw new Error(`resolveMarket failed: ${JSON.stringify(resolveTx.meta.err)}`);

  const claimSig = await qaClient.send.claimWinnings(marketPda);
  const claimTx = await fetchConfirmedTx(connection, claimSig);
  if (claimTx.meta.err) throw new Error(`claimWinnings failed: ${JSON.stringify(claimTx.meta.err)}`);
  const claimDeltas = tokenDeltasForOwner(claimTx, qa.publicKey.toBase58());
  const musdcGainRaw = BigInt(claimDeltas[MUSDC_MINT.toBase58()]?.delta || "0");
  if (musdcGainRaw <= 0n) {
    throw new Error(`Expected positive mUSDC claim delta, got ${musdcGainRaw}`);
  }
  console.log("  Resolve PASS:", resolveSig);
  console.log("  Claim PASS:", claimSig, "mUSDC delta raw:", musdcGainRaw.toString(), `(+${Number(musdcGainRaw) / 1e6} mUSDC)`);

  const finalMarketAcct = await deployerClient.fetchMarket(marketPda);
  const finalState = marketState(finalMarketAcct, Math.floor(Date.now() / 1000));

  const proof = {
    completedAt: new Date().toISOString(),
    cluster: "devnet",
    programId: PROGRAM_ID.toBase58(),
    collateralMint: MUSDC_MINT.toBase58(),
    role: "short_lifecycle_proof",
    market: {
      name,
      marketId: created.marketId,
      marketPda: marketPda.toBase58(),
      authority: marketAcct.authority.toBase58(),
      yesMint: yesMintStr,
      noMint: noMintStr,
      vault: marketAcct.vault.toBase58(),
      startTs: marketAcct.startTs.toNumber(),
      endTs,
      endIso: new Date(endTs * 1000).toISOString(),
      seedDepositMusdc: 100,
      createSignature: created.signature,
    },
    resolutionRule: {
      underlying: "AVGO",
      strikeUsd,
      comparison: "YES iff markClose >= strikeUsd, else NO",
      timeframe: "1m",
      includePartial: false,
      requireIsFinal: true,
      expectedCandleOpenMs,
      expectedCandleOpenIso: new Date(expectedCandleOpenMs).toISOString(),
      expectedCandleCloseMs,
      candleEndpoint: candleResult.url,
      observedCandle: bar,
      winningSide,
      resolverAuthority: deployer.publicKey.toBase58(),
    },
    receipts: {
      allowedSwap: {
        label: "internal_qa_allowed_swap",
        signer: qa.publicKey.toBase58(),
        direction: "usdcToYes",
        amountInRaw: qYes.amountInRaw,
        quotedOutRaw: qYes.outRaw,
        minOutputRaw: qYes.minOutputRaw,
        actualOutRaw: actualYesOut.toString(),
        signature: swapYesSig,
        slot: swapYesTx.slot,
        tokenDeltas: swapYesDeltas,
      },
      rejected6007Swap: {
        label: "internal_qa_native_6007_rejection",
        signer: qa.publicKey.toBase58(),
        direction: "usdcToYes",
        amountInRaw: q6007.amountInRaw,
        quotedOutRaw: q6007.outRaw,
        impossibleMinOutputRaw: impossibleMinOut,
        signature: sig6007,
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
        amountInRaw: qNo.amountInRaw,
        minOutputRaw: qNo.minOutputRaw,
        signature: swapNoSig,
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
  console.log("Wrote proof/lifecycle.json successfully! ALL 6 STEPS PASSED.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
