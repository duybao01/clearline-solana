/**
 * Gate 2 End-to-End Devnet Verification for `clearline-timelock` 2-PDA Controller:
 *  1. create_locked_market -> Market.authority == 0-byte market_authority PDA + deposit + QA swap
 *  2. During [end_ts < Clock.now < resolve_after_ts]: resolve_locked_market -> Custom(6102) ResolutionTooEarly
 *  3. After end_ts: direct human EOA call to GV1FMGHR::resolve_market -> native Custom(6008) Unauthorized
 *  4. After resolve_after_ts: resolve_locked_market with wrong candle_open_ms -> Custom(6103) WrongCandleWindow
 *  5. After resolve_after_ts + committed Phoenix 1m isFinal=true candle: valid resolve_locked_market -> CPI resolve_market + QA claimWinnings (+mUSDC)
 *
 * Writes full verified receipts + upgrade-authority disclosure to `proof/controller.json`.
 */

const fs = require("node:fs");
const path = require("node:path");
const {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SYSVAR_RENT_PUBKEY,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} = require("@solana/web3.js");
const {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} = require("@solana/spl-token");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const {
  CU,
  METAPLEX_PROGRAM_ID,
  PmAmmClient,
  deriveMarketPda,
  deriveMarketVault,
  deriveMetadataPda,
  deriveNoMint,
  deriveYesMint,
  randomU48,
} = require("@pm-amm/sdk");

const ROOT = path.resolve(__dirname, "..");
const env = {};
for (const ln of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/)) {
  const m = ln.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].trim();
}

const RPC_URL = env.HELIUS_DEVNET_RPC || "https://api.devnet.solana.com";
const PM_AMM_PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const MUSDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const PHOENIX_API = "https://perp-api.phoenix.trade";
const BPF_LOADER_UPGRADEABLE = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadKp(p) {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
}

function u64LE(n) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n), 0);
  return b;
}

function i64LE(n) {
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(BigInt(n), 0);
  return b;
}

function u32LE(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n, 0);
  return b;
}

function u16LE(n) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n, 0);
  return b;
}

function tokenDeltasForOwner(tx, ownerStr) {
  const pre = {};
  const post = {};
  for (const b of tx?.meta?.preTokenBalances || []) if (b.owner === ownerStr) pre[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
  for (const b of tx?.meta?.postTokenBalances || []) if (b.owner === ownerStr) post[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
  const out = {};
  for (const m of new Set([...Object.keys(pre), ...Object.keys(post)])) {
    const a = pre[m] ?? 0n;
    const b = post[m] ?? 0n;
    out[m] = { pre: a.toString(), post: b.toString(), delta: (b - a).toString() };
  }
  return out;
}

async function fetchConfirmedTx(connection, sig) {
  for (let i = 0; i < 25; i++) {
    const tx = await connection.getTransaction(sig, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    if (tx) return tx;
    await sleep(1200);
  }
  throw new Error(`Timed out fetching TX ${sig}`);
}

async function sendSignedTx(connection, ixs, signer, skipPreflight = false) {
  const bh = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: signer.publicKey, ...bh }).add(...ixs);
  tx.sign(signer);
  const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight, preflightCommitment: "confirmed" });
  await connection.confirmTransaction({ signature: sig, ...bh }, "confirmed");
  const info = await fetchConfirmedTx(connection, sig);
  return { sig, info };
}

async function getChainNowTs(connection) {
  const slot = await connection.getSlot("confirmed");
  const bt = await connection.getBlockTime(slot);
  return { slot, nowTs: bt || Math.floor(Date.now() / 1000) };
}

async function fetchFinalizedCandle(expectedOpenMs) {
  const url = `${PHOENIX_API}/v1/candles_v2/AVGO?timeframe=1m&from=${expectedOpenMs - 60_000}&to=${expectedOpenMs + 180_000}&includePartial=false`;
  const data = await (await fetch(url)).json();
  const bar = (data.bars || []).find((b) => Number(b.time) === expectedOpenMs && b.isFinal === true);
  return { url, bar: bar || null };
}

function buildCreateLockedMarketIx({
  controllerProgramId,
  payer,
  resolver,
  controllerStatePda,
  marketAuthorityPda,
  marketPda,
  yesMint,
  noMint,
  vault,
  yesMetadata,
  noMetadata,
  marketId,
  tradingCutoffTs,
  resolveAfterTs,
  expectedCandleOpenMs,
  strikeE6,
  initialPriceBps,
  name,
}) {
  const nameBuf = Buffer.from(name, "utf8");
  const data = Buffer.concat([
    Buffer.from([0]), // IX_CREATE_LOCKED_MARKET
    u64LE(marketId),
    i64LE(tradingCutoffTs),
    i64LE(resolveAfterTs),
    i64LE(expectedCandleOpenMs),
    u64LE(strikeE6),
    u16LE(initialPriceBps),
    u32LE(nameBuf.length),
    nameBuf,
  ]);
  return new TransactionInstruction({
    programId: controllerProgramId,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: resolver, isSigner: false, isWritable: false },
      { pubkey: controllerStatePda, isSigner: false, isWritable: true },
      { pubkey: marketAuthorityPda, isSigner: false, isWritable: true },
      { pubkey: PM_AMM_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: marketPda, isSigner: false, isWritable: true },
      { pubkey: MUSDC_MINT, isSigner: false, isWritable: false },
      { pubkey: yesMint, isSigner: false, isWritable: true },
      { pubkey: noMint, isSigner: false, isWritable: true },
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: yesMetadata, isSigner: false, isWritable: true },
      { pubkey: noMetadata, isSigner: false, isWritable: true },
      { pubkey: METAPLEX_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
    ],
    data,
  });
}

function buildResolveLockedMarketIx({
  controllerProgramId,
  resolver,
  controllerStatePda,
  marketAuthorityPda,
  marketPda,
  markCloseE6,
  candleOpenMs,
}) {
  const data = Buffer.concat([
    Buffer.from([1]), // IX_RESOLVE_LOCKED_MARKET
    u64LE(markCloseE6),
    i64LE(candleOpenMs),
  ]);
  return new TransactionInstruction({
    programId: controllerProgramId,
    keys: [
      { pubkey: resolver, isSigner: true, isWritable: false },
      { pubkey: controllerStatePda, isSigner: false, isWritable: true },
      { pubkey: marketAuthorityPda, isSigner: false, isWritable: false },
      { pubkey: marketPda, isSigner: false, isWritable: true },
      { pubkey: PM_AMM_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data,
  });
}

async function main() {
  const { quoteSwap } = await import("../src/pm-amm-core.mjs");
  const deployer = loadKp(path.join(ROOT, ".devnet-keypair.json"));
  const qa = loadKp(path.join(ROOT, ".qa-keypair.json"));
  const progKp = loadKp(path.join(ROOT, ".program-keypair.json"));
  const controllerProgramId = progKp.publicKey;

  const connection = new Connection(RPC_URL, "confirmed");
  const deployerClient = PmAmmClient.fromProvider(
    new AnchorProvider(connection, new Wallet(deployer), { commitment: "confirmed", preflightCommitment: "confirmed" }),
    PM_AMM_PROGRAM_ID,
    MUSDC_MINT,
  );
  const qaClient = PmAmmClient.fromProvider(
    new AnchorProvider(connection, new Wallet(qa), { commitment: "confirmed", preflightCommitment: "confirmed" }),
    PM_AMM_PROGRAM_ID,
    MUSDC_MINT,
  );

  // Verify controller program is actually deployed & executable on Devnet
  const progInfo = await connection.getAccountInfo(controllerProgramId, "confirmed");
  if (!progInfo || !progInfo.executable) {
    throw new Error(`Controller program ${controllerProgramId.toBase58()} is NOT deployed/executable on Devnet yet.`);
  }
  const [progDataPda] = PublicKey.findProgramAddressSync([controllerProgramId.toBuffer()], BPF_LOADER_UPGRADEABLE);
  console.log("Verified executable ClearLine Timelock Controller:", controllerProgramId.toBase58());

  // Live AVGO mark as strike
  const ob = await (await fetch(`${PHOENIX_API}/v1/view/orderbook/AVGO`)).json();
  const strikeUsd = Number(((Number(ob.bids[0][0]) + Number(ob.asks[0][0])) / 2).toFixed(2));
  const strikeE6 = Math.round(strikeUsd * 1e6);

  const chainStart = await getChainNowTs(connection);
  const tradingCutoffTs = chainStart.nowTs + 340; // > +300s MIN_DURATION_SECS
  const expectedCandleOpenMs = Math.ceil(tradingCutoffTs / 60) * 60 * 1000;
  const expectedCandleCloseTs = Math.floor((expectedCandleOpenMs + 60_000) / 1000);
  const resolveAfterTs = expectedCandleCloseTs + 25; // strictly > tradingCutoffTs + 85s!

  const marketId = randomU48();
  const marketPda = deriveMarketPda(PM_AMM_PROGRAM_ID, marketId);
  const yesMint = deriveYesMint(PM_AMM_PROGRAM_ID, marketPda);
  const noMint = deriveNoMint(PM_AMM_PROGRAM_ID, marketPda);
  const vault = deriveMarketVault(PM_AMM_PROGRAM_ID, marketPda);
  const yesMetadata = deriveMetadataPda(yesMint);
  const noMetadata = deriveMetadataPda(noMint);
  const [controllerStatePda] = PublicKey.findProgramAddressSync([Buffer.from("controller"), marketPda.toBuffer()], controllerProgramId);
  const [marketAuthorityPda] = PublicKey.findProgramAddressSync([Buffer.from("authority"), marketPda.toBuffer()], controllerProgramId);
  const authMusdcAta = getAssociatedTokenAddressSync(MUSDC_MINT, marketAuthorityPda, true);

  const name = `ClearLine Timelock Proof >= $${strikeUsd}`;
  console.log("[1/5] Creating 2-PDA Timelocked Market:", {
    marketPda: marketPda.toBase58(),
    controllerStatePda: controllerStatePda.toBase58(),
    marketAuthorityPda: marketAuthorityPda.toBase58(),
    tradingCutoffTs,
    resolveAfterTs,
    gapSeconds: resolveAfterTs - tradingCutoffTs,
    expectedCandleOpenIso: new Date(expectedCandleOpenMs).toISOString(),
  });

  const createIx = buildCreateLockedMarketIx({
    controllerProgramId,
    payer: deployer.publicKey,
    resolver: deployer.publicKey,
    controllerStatePda,
    marketAuthorityPda,
    marketPda,
    yesMint,
    noMint,
    vault,
    yesMetadata,
    noMetadata,
    marketId,
    tradingCutoffTs,
    resolveAfterTs,
    expectedCandleOpenMs,
    strikeE6,
    initialPriceBps: 5000,
    name,
  });

  const createRes = await sendSignedTx(
    connection,
    [
      ComputeBudgetProgram.setComputeUnitLimit({ units: CU.HEAVY }),
      createIx,
      createAssociatedTokenAccountIdempotentInstruction(deployer.publicKey, authMusdcAta, marketAuthorityPda, MUSDC_MINT),
    ],
    deployer,
    false,
  );
  if (createRes.info.meta.err) throw new Error(`create_locked_market failed: ${JSON.stringify(createRes.info.meta.err)}`);
  const measuredInitLamports = createRes.info.meta.preBalances[0] - createRes.info.meta.postBalances[0];

  const mAcct = await deployerClient.fetchMarket(marketPda);
  if (mAcct.authority.toBase58() !== marketAuthorityPda.toBase58()) {
    throw new Error(`Authority mismatch! Market.authority=${mAcct.authority.toBase58()} != PDA=${marketAuthorityPda.toBase58()}`);
  }
  console.log("  [1/5] PASS create_locked_market:", createRes.sig, "Market.authority === PDA! Net lamports:", measuredInitLamports);

  // Deposit liquidity (80 mUSDC) & execute QA swaps on both sides (labeled internal QA)
  const depositSig = await deployerClient.send.depositLiquidity(marketPda, 80);
  const mFresh = await deployerClient.fetchMarket(marketPda);
  const qYes = quoteSwap(mFresh, "usdcToYes", 5_000_000, Math.floor(Date.now() / 1000), 100);
  const swapYesSig = await qaClient.send.swap(marketPda, "usdcToYes", qYes.amountInRaw, qYes.minOutputRaw);
  const mFresh2 = await deployerClient.fetchMarket(marketPda);
  const qNo = quoteSwap(mFresh2, "usdcToNo", 5_000_000, Math.floor(Date.now() / 1000), 100);
  const swapNoSig = await qaClient.send.swap(marketPda, "usdcToNo", qNo.amountInRaw, qNo.minOutputRaw);
  console.log("  Seeded 80 mUSDC & QA swaps:", { depositSig, swapYesSig, swapNoSig });

  // Wait until strictly INSIDE [tradingCutoffTs < Clock.now < resolveAfterTs]
  const waitCutoffMs = Math.max(0, (tradingCutoffTs + 8) * 1000 - Date.now());
  console.log(`[2/5] Waiting ${Math.ceil(waitCutoffMs / 1000)}s until strictly inside [end_ts < now < resolve_after_ts]...`);
  if (waitCutoffMs > 0) await sleep(waitCutoffMs);
  while (true) {
    const c = await getChainNowTs(connection);
    if (c.nowTs > tradingCutoffTs) break;
    await sleep(2000);
  }

  // Proof 2: Early resolve attempt during [end_ts < Clock.now < resolve_after_ts] -> MUST FAIL with Custom(6102) ResolutionTooEarly!
  const chainMid = await getChainNowTs(connection);
  console.log("  Testing ResolutionTooEarly at chain_now=", chainMid.nowTs, "(end_ts=", tradingCutoffTs, ", resolve_after_ts=", resolveAfterTs, ")");
  const earlyIx = buildResolveLockedMarketIx({
    controllerProgramId,
    resolver: deployer.publicKey,
    controllerStatePda,
    marketAuthorityPda,
    marketPda,
    markCloseE6: strikeE6,
    candleOpenMs: expectedCandleOpenMs,
  });
  const earlyRes = await sendSignedTx(connection, [earlyIx], deployer, true);
  const earlyErr = JSON.stringify(earlyRes.info.meta.err);
  if (!earlyErr.includes("6102")) {
    throw new Error(`Expected Custom(6102) ResolutionTooEarly, got: ${earlyErr}`);
  }
  console.log("  [2/5] PASS ResolutionTooEarly (6102):", earlyRes.sig, "err:", earlyErr);

  // Proof 3: Direct human EOA call to GV1FMGHR::resolve_market -> MUST FAIL with native Custom(6008) Unauthorized!
  console.log("[3/5] Testing direct human EOA bypass on GV1FMGHR::resolve_market...");
  const directIx = new TransactionInstruction({
    programId: PM_AMM_PROGRAM_ID,
    keys: [
      { pubkey: deployer.publicKey, isSigner: true, isWritable: false },
      { pubkey: marketPda, isSigner: false, isWritable: true },
    ],
    data: Buffer.from([155, 23, 80, 173, 46, 74, 23, 239, 0]),
  });
  const directRes = await sendSignedTx(connection, [directIx], deployer, true);
  const directErr = JSON.stringify(directRes.info.meta.err);
  if (!directErr.includes("6008")) {
    throw new Error(`Expected native pm-AMM Custom(6008) Unauthorized, got: ${directErr}`);
  }
  console.log("  [3/5] PASS Direct EOA Blocked (6008 Unauthorized):", directRes.sig, "err:", directErr);

  // Wait until strictly AFTER resolveAfterTs AND committed Phoenix 1m candle isFinal=true
  const waitResolveMs = Math.max(0, (resolveAfterTs + 5) * 1000 - Date.now());
  console.log(`[4/5] Waiting ${Math.ceil(waitResolveMs / 1000)}s until Clock.now >= resolve_after_ts & Phoenix 1m candle isFinal=true...`);
  if (waitResolveMs > 0) await sleep(waitResolveMs);
  while (true) {
    const c = await getChainNowTs(connection);
    if (c.nowTs >= resolveAfterTs) break;
    await sleep(2000);
  }
  let candleRes = null;
  for (let i = 0; i < 20; i++) {
    const r = await fetchFinalizedCandle(expectedCandleOpenMs);
    if (r.bar) { candleRes = r; break; }
    await sleep(4000);
  }
  if (!candleRes?.bar) throw new Error(`Phoenix 1m candle open=${expectedCandleOpenMs} not final`);
  const markClose = Number(candleRes.bar.markClose);
  const markCloseE6 = Math.round(markClose * 1e6);
  const expectedWinner = markCloseE6 >= strikeE6 ? "yes" : "no";

  // Proof 4: Wrong candle_open_ms -> MUST FAIL with Custom(6103) WrongCandleWindow!
  console.log("  Testing WrongCandleWindow (6103) with wrong candle_open_ms...");
  const wrongCandleIx = buildResolveLockedMarketIx({
    controllerProgramId,
    resolver: deployer.publicKey,
    controllerStatePda,
    marketAuthorityPda,
    marketPda,
    markCloseE6,
    candleOpenMs: expectedCandleOpenMs - 60_000,
  });
  const wrongRes = await sendSignedTx(connection, [wrongCandleIx], deployer, true);
  const wrongErr = JSON.stringify(wrongRes.info.meta.err);
  if (!wrongErr.includes("6103")) {
    throw new Error(`Expected Custom(6103) WrongCandleWindow, got: ${wrongErr}`);
  }
  console.log("  [4/5] PASS WrongCandleWindow (6103):", wrongRes.sig, "err:", wrongErr);

  // Proof 5: Valid resolve_locked_market -> CPI resolve_market + QA claimWinnings (+mUSDC)
  console.log("[5/5] Calling valid resolve_locked_market + QA claimWinnings...");
  const validIx = buildResolveLockedMarketIx({
    controllerProgramId,
    resolver: deployer.publicKey,
    controllerStatePda,
    marketAuthorityPda,
    marketPda,
    markCloseE6,
    candleOpenMs: expectedCandleOpenMs,
  });
  const validRes = await sendSignedTx(connection, [validIx], deployer, false);
  if (validRes.info.meta.err) throw new Error(`Valid resolve_locked_market failed: ${JSON.stringify(validRes.info.meta.err)}`);

  const mResolved = await deployerClient.fetchMarket(marketPda);
  const actualWinner = mResolved.winningSide === 1 ? "yes" : mResolved.winningSide === 2 ? "no" : "none";
  if (!mResolved.resolved || actualWinner !== expectedWinner) {
    throw new Error(`Unexpected resolved state: resolved=${mResolved.resolved}, winner=${actualWinner}, expected=${expectedWinner}`);
  }

  const claimSig = await qaClient.send.claimWinnings(marketPda);
  const claimTx = await fetchConfirmedTx(connection, claimSig);
  if (claimTx.meta.err) throw new Error(`claimWinnings failed: ${JSON.stringify(claimTx.meta.err)}`);
  const claimDeltas = tokenDeltasForOwner(claimTx, qa.publicKey.toBase58());
  const musdcGainRaw = BigInt(claimDeltas[MUSDC_MINT.toBase58()]?.delta || "0");
  if (musdcGainRaw <= 0n) throw new Error(`Expected positive mUSDC claim, got ${musdcGainRaw}`);

  console.log("  [5/5] PASS Valid Resolve + Claim:", { resolveSig: validRes.sig, claimSig, winner: actualWinner, musdcGainUi: Number(musdcGainRaw) / 1e6 });

  const out = {
    completedAt: new Date().toISOString(),
    cluster: "devnet",
    programId: controllerProgramId.toBase58(),
    programDataPda: progDataPda.toBase58(),
    upgradeAuthority: deployer.publicKey.toBase58(),
    upgradeAuthorityDisclosure: "Devnet prototype upgrade authority is held by deployer pubkey 34juMm…FeWs; resolver still reports Phoenix REST markClose off-chain, while timing (resolve_after_ts > trading_cutoff_ts), exact candle open timestamp equality, authorized resolver, and deterministic strike comparison (mark_close_e6 >= strike_e6) are enforced on-chain by BPF bytecode.",
    pmAmmProgramId: PM_AMM_PROGRAM_ID.toBase58(),
    lockedMarket: {
      role: "gate2_timelock_controller_proof",
      name,
      marketId,
      marketPda: marketPda.toBase58(),
      controllerStatePda: controllerStatePda.toBase58(),
      marketAuthorityPda: marketAuthorityPda.toBase58(),
      authority: marketAuthorityPda.toBase58(),
      yesMint: yesMint.toBase58(),
      noMint: noMint.toBase58(),
      vault: vault.toBase58(),
      tradingCutoffTs,
      resolveAfterTs,
      gapSeconds: resolveAfterTs - tradingCutoffTs,
      expectedCandleOpenMs,
      expectedCandleOpenIso: new Date(expectedCandleOpenMs).toISOString(),
      strikeUsd,
      strikeE6,
      measuredInitNetLamports: measuredInitLamports,
      observedCandle: candleRes.bar,
      winningSide: actualWinner,
      createSignature: createRes.sig,
    },
    receipts: [
      {
        step: "1. create_locked_market (2-PDA init -> Market.authority == PDA)",
        label: "controller_create_locked_market",
        signer: deployer.publicKey.toBase58(),
        signature: createRes.sig,
        slot: createRes.info.slot,
        proof: `Market.authority=${marketAuthorityPda.toBase58().slice(0, 10)}… (0-byte PDA), net rent=${measuredInitLamports} lamports`,
      },
      {
        step: "1b. Deposit 80 mUSDC & QA Swap on PDA-Locked Market",
        label: "controller_internal_qa_swap",
        signer: qa.publicKey.toBase58(),
        signature: swapYesSig,
        proof: `Deposit=${depositSig.slice(0, 10)}…, QA YES=${swapYesSig.slice(0, 10)}…, QA NO=${swapNoSig.slice(0, 10)}…`,
      },
      {
        step: "2. Early Resolve Blocked inside [end_ts < now < resolve_after_ts]",
        label: "controller_6102_resolution_too_early",
        signer: deployer.publicKey.toBase58(),
        signature: earlyRes.sig,
        slot: earlyRes.info.slot,
        metaErr: earlyRes.info.meta.err,
        proof: `chain_now=${chainMid.nowTs} > end_ts=${tradingCutoffTs} but < resolve_after_ts=${resolveAfterTs} -> Custom(6102)`,
      },
      {
        step: "3. Direct Human EOA Bypass Blocked on GV1FMGHR::resolve_market",
        label: "controller_6008_direct_eoa_unauthorized",
        signer: deployer.publicKey.toBase58(),
        signature: directRes.sig,
        slot: directRes.info.slot,
        metaErr: directRes.info.meta.err,
        proof: `Direct EOA call rejected by pm-AMM native Custom(6008) Unauthorized (authority is PDA)`,
      },
      {
        step: "4. Wrong Candle Open Timestamp Blocked",
        label: "controller_6103_wrong_candle_window",
        signer: deployer.publicKey.toBase58(),
        signature: wrongRes.sig,
        slot: wrongRes.info.slot,
        metaErr: wrongRes.info.meta.err,
        proof: `candle_open_ms=${expectedCandleOpenMs - 60_000} != expected=${expectedCandleOpenMs} -> Custom(6103)`,
      },
      {
        step: "5. Valid resolve_locked_market (CPI -> GV1FMGHR::resolve_market)",
        label: "controller_valid_cpi_resolve",
        signer: deployer.publicKey.toBase58(),
        signature: validRes.sig,
        slot: validRes.info.slot,
        proof: `markClose=$${markClose} vs strike=$${strikeUsd} (isFinal=true) -> on-chain ${actualWinner.toUpperCase()}`,
      },
      {
        step: "5b. QA Claim Winnings (+mUSDC Verified)",
        label: "controller_internal_qa_positive_claim",
        signer: qa.publicKey.toBase58(),
        signature: claimSig,
        slot: claimTx.slot,
        musdcGainRaw: musdcGainRaw.toString(),
        musdcGainUi: Number(musdcGainRaw) / 1e6,
        proof: `Verified mUSDC delta = +${(Number(musdcGainRaw) / 1e6).toFixed(6)} mUSDC`,
      },
    ],
  };

  fs.writeFileSync(path.join(ROOT, "proof", "controller.json"), JSON.stringify(out, null, 2));
  console.log("Wrote proof/controller.json successfully! ALL 5 GATE 2 CONTROLLER PROOFS VERIFIED ON DEVNET.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
