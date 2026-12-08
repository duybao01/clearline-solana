/**
 * Complete Steps 3-5 on already-locked Gate 2 Controller market Fmm3ehUqdv9jrHEGrhxpQT4UdyS6AdQoKYVzFsPLgitX:
 *  - [3/5] Direct human EOA call to GV1FMGHR::resolve_market -> native Custom(6008) Unauthorized
 *  - [4/5] After resolve_after_ts: resolve_locked_market with wrong candle_open_ms -> Custom(6103) WrongCandleWindow
 *  - [5/5] After committed Phoenix 1m isFinal=true candle: valid resolve_locked_market -> CPI resolve_market + QA claimWinnings (+mUSDC)
 */

const fs = require("node:fs");
const path = require("node:path");
const {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  TransactionInstruction,
} = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { PmAmmClient } = require("@pm-amm/sdk");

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

const MARKET_PDA = new PublicKey("Fmm3ehUqdv9jrHEGrhxpQT4UdyS6AdQoKYVzFsPLgitX");
const CONTROLLER_STATE_PDA = new PublicKey("3UX5iSFAVdtEMP8YKZ6ynP346Uu1tivzgjRgdbjSz5Jb");
const MARKET_AUTHORITY_PDA = new PublicKey("3iK1G5tPwTxVQJHfzap4iUWcTHQbf11HZrFhKeA77vEp");
const SIG_CREATE = "29xYyyZZp7CkcQMYofoZF3JosUjTNXmKfxzerM2bqq3wzkxpLSnBaPfCTr7EmrobrStUbQ7TSywWYVvUwDEao8Rx";
const SIG_DEPOSIT = "3MhAxVpnKEarAZSSJF1qsZTmt8ouBYUJYLHqVQkDEykxpUUwvAoDbba15uEeFMEWM1T7rGzdsTGrF4LrW8CMXv3C";
const SIG_SWAP_YES = "2YtuBz77BqLpM4MWQpf9cMronS3jaPUo5VHCUZgkvmxvruG4GomYSG2jyKhAqFvWPAkYVAN5jud653CkqS5pTtAC";
const SIG_SWAP_NO = "FjtJHwS1mGfFxqLC7qmva5GXzpufnvFu4EKKLfQC4KFP457P84hJexNJ8LEDFvrH7ZBpVimBsvNLWzpjCXg6TH5";
const SIG_6102 = "2VwfGQXadKmWDiD7C3u45EP9itCE4dT5jAMYCR4nvrpvSi8UMhsGZRaZhzH6Kvhk8pB8Ag1PGqwzUbECq684Cb8i";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const loadKp = (p) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));

function u64LE(n) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n), 0); return b; }
function i64LE(n) { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n), 0); return b; }

function tokenDeltasForOwner(tx, ownerStr) {
  const pre = {}, post = {};
  for (const b of tx?.meta?.preTokenBalances || []) if (b.owner === ownerStr) pre[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
  for (const b of tx?.meta?.postTokenBalances || []) if (b.owner === ownerStr) post[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
  const out = {};
  for (const m of new Set([...Object.keys(pre), ...Object.keys(post)])) {
    const a = pre[m] ?? 0n, b = post[m] ?? 0n;
    out[m] = { pre: a.toString(), post: b.toString(), delta: (b - a).toString() };
  }
  return out;
}

async function fetchConfirmedTx(connection, sig) {
  for (let i = 0; i < 25; i++) {
    const tx = await connection.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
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

function buildResolveLockedMarketIx({ controllerProgramId, resolver, markCloseE6, candleOpenMs }) {
  const data = Buffer.concat([Buffer.from([1]), u64LE(markCloseE6), i64LE(candleOpenMs)]);
  return new TransactionInstruction({
    programId: controllerProgramId,
    keys: [
      { pubkey: resolver, isSigner: true, isWritable: false },
      { pubkey: CONTROLLER_STATE_PDA, isSigner: false, isWritable: true },
      { pubkey: MARKET_AUTHORITY_PDA, isSigner: false, isWritable: false },
      { pubkey: MARKET_PDA, isSigner: false, isWritable: true },
      { pubkey: PM_AMM_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data,
  });
}

async function main() {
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

  // Decode ControllerState directly from Devnet RPC (exact immutable locked values!)
  const stAcct = await connection.getAccountInfo(CONTROLLER_STATE_PDA, "confirmed");
  const buf = stAcct.data;
  const tradingCutoffTs = Number(buf.readBigInt64LE(104));
  const resolveAfterTs = Number(buf.readBigInt64LE(112));
  const expectedCandleOpenMs = Number(buf.readBigInt64LE(120));
  const strikeE6 = Number(buf.readBigUInt64LE(128));
  const strikeUsd = strikeE6 / 1e6;
  console.log("Decoded on-chain ControllerState:", { tradingCutoffTs, resolveAfterTs, expectedCandleOpenMs, strikeUsd });

  // [3/5] Direct human EOA call to GV1FMGHR::resolve_market -> raw 9-byte ix [disc, 0(Yes)] -> MUST fail Custom(6008) Unauthorized
  console.log("[3/5] Testing direct human EOA bypass on GV1FMGHR::resolve_market...");
  const rawDirectIx = new TransactionInstruction({
    programId: PM_AMM_PROGRAM_ID,
    keys: [
      { pubkey: deployer.publicKey, isSigner: true, isWritable: false },
      { pubkey: MARKET_PDA, isSigner: false, isWritable: true },
    ],
    data: Buffer.from([155, 23, 80, 173, 46, 74, 23, 239, 0]),
  });
  const directRes = await sendSignedTx(connection, [rawDirectIx], deployer, true);
  const directErr = JSON.stringify(directRes.info.meta.err);
  if (!directErr.includes("6008")) throw new Error(`Expected Custom(6008) Unauthorized, got ${directErr}`);
  console.log("  [3/5] PASS Direct EOA Blocked (6008 Unauthorized):", directRes.sig, "err:", directErr);

  // Wait until Clock.now >= resolveAfterTs AND Phoenix 1m candle isFinal=true
  const waitMs = Math.max(0, (resolveAfterTs + 4) * 1000 - Date.now());
  if (waitMs > 0) {
    console.log(`[4/5] Waiting ${Math.ceil(waitMs / 1000)}s for resolveAfterTs (${new Date(resolveAfterTs * 1000).toISOString()})...`);
    await sleep(waitMs);
  }
  while (true) {
    const c = await getChainNowTs(connection);
    if (c.nowTs >= resolveAfterTs) break;
    await sleep(2000);
  }
  let candleRes = null;
  for (let i = 0; i < 20; i++) {
    const r = await fetchFinalizedCandle(expectedCandleOpenMs);
    if (r.bar) { candleRes = r; break; }
    await sleep(3000);
  }
  if (!candleRes?.bar) throw new Error(`Phoenix 1m candle open=${expectedCandleOpenMs} not final`);
  const markClose = Number(candleRes.bar.markClose);
  const markCloseE6 = Math.round(markClose * 1e6);
  const expectedWinner = markCloseE6 >= strikeE6 ? "yes" : "no";

  // [4/5] Wrong candle_open_ms -> MUST fail Custom(6103) WrongCandleWindow
  console.log("[4/5] Testing WrongCandleWindow (6103)...");
  const wrongIx = buildResolveLockedMarketIx({
    controllerProgramId,
    resolver: deployer.publicKey,
    markCloseE6,
    candleOpenMs: expectedCandleOpenMs - 60_000,
  });
  const wrongRes = await sendSignedTx(connection, [wrongIx], deployer, true);
  const wrongErr = JSON.stringify(wrongRes.info.meta.err);
  if (!wrongErr.includes("6103")) throw new Error(`Expected Custom(6103), got ${wrongErr}`);
  console.log("  [4/5] PASS WrongCandleWindow (6103):", wrongRes.sig, "err:", wrongErr);

  // [5/5] Valid resolve_locked_market -> CPI resolve_market + QA claimWinnings (+mUSDC)
  console.log("[5/5] Calling valid resolve_locked_market + QA claimWinnings...");
  const validIx = buildResolveLockedMarketIx({
    controllerProgramId,
    resolver: deployer.publicKey,
    markCloseE6,
    candleOpenMs: expectedCandleOpenMs,
  });
  const validRes = await sendSignedTx(connection, [validIx], deployer, false);
  if (validRes.info.meta.err) throw new Error(`Valid resolve failed: ${JSON.stringify(validRes.info.meta.err)}`);

  const mResolved = await deployerClient.fetchMarket(MARKET_PDA);
  const actualWinner = mResolved.winningSide === 1 ? "yes" : mResolved.winningSide === 2 ? "no" : "none";
  if (!mResolved.resolved || actualWinner !== expectedWinner) {
    throw new Error(`Unexpected resolved state: resolved=${mResolved.resolved}, winner=${actualWinner}, expected=${expectedWinner}`);
  }

  const claimSig = await qaClient.send.claimWinnings(MARKET_PDA);
  const claimTx = await fetchConfirmedTx(connection, claimSig);
  if (claimTx.meta.err) throw new Error(`claimWinnings failed: ${JSON.stringify(claimTx.meta.err)}`);
  const claimDeltas = tokenDeltasForOwner(claimTx, qa.publicKey.toBase58());
  const musdcGainRaw = BigInt(claimDeltas[MUSDC_MINT.toBase58()]?.delta || "0");
  if (musdcGainRaw <= 0n) throw new Error(`Expected positive mUSDC claim, got ${musdcGainRaw}`);
  console.log("  [5/5] PASS Valid CPI Resolve + Claim:", { resolveSig: validRes.sig, claimSig, winner: actualWinner, musdcGainUi: Number(musdcGainRaw) / 1e6 });

  const [createTx, tx6102] = await Promise.all([
    fetchConfirmedTx(connection, SIG_CREATE),
    fetchConfirmedTx(connection, SIG_6102),
  ]);
  const measuredInitLamports = createTx.meta.preBalances[0] - createTx.meta.postBalances[0];
  const [progDataPda] = PublicKey.findProgramAddressSync([controllerProgramId.toBuffer()], BPF_LOADER_UPGRADEABLE);

  const out = {
    completedAt: new Date().toISOString(),
    cluster: "devnet",
    programId: controllerProgramId.toBase58(),
    programDataPda: progDataPda.toBase58(),
    deploySignature: "2PaeWJGFTmvANx3K4JGeEk3Rco42vQTv3ZM17H4xwoAjRL35qb1GwCG6Uv2JPJLCmsZ4Epf1cTF5hLk3H8iDqGB",
    upgradeAuthority: deployer.publicKey.toBase58(),
    upgradeAuthorityDisclosure: "Devnet prototype upgrade authority is held by deployer pubkey 34juMm…FeWs; resolver reports Phoenix REST markClose off-chain, while timelock (resolve_after_ts > trading_cutoff_ts), exact candle open timestamp equality, authorized resolver, PDA market ownership, and deterministic strike comparison (mark_close_e6 >= strike_e6) are enforced on-chain by BPF bytecode.",
    pmAmmProgramId: PM_AMM_PROGRAM_ID.toBase58(),
    lockedMarket: {
      role: "gate2_timelock_controller_proof",
      name: `ClearLine Timelock Proof >= $${strikeUsd}`,
      marketId: Number(mResolved.marketId.toString()),
      marketPda: MARKET_PDA.toBase58(),
      controllerStatePda: CONTROLLER_STATE_PDA.toBase58(),
      marketAuthorityPda: MARKET_AUTHORITY_PDA.toBase58(),
      authority: MARKET_AUTHORITY_PDA.toBase58(),
      yesMint: mResolved.yesMint.toBase58(),
      noMint: mResolved.noMint.toBase58(),
      vault: mResolved.vault.toBase58(),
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
      createSignature: SIG_CREATE,
    },
    receipts: [
      {
        step: "1. create_locked_market (2-PDA init -> Market.authority == PDA)",
        label: "controller_create_locked_market",
        signer: deployer.publicKey.toBase58(),
        signature: SIG_CREATE,
        slot: createTx.slot,
        proof: `Market.authority=${MARKET_AUTHORITY_PDA.toBase58().slice(0, 10)}… (0-byte PDA), net rent=${measuredInitLamports} lamports`,
      },
      {
        step: "1b. Deposit 80 mUSDC & QA Swaps on PDA-Locked Market",
        label: "controller_internal_qa_swap",
        signer: qa.publicKey.toBase58(),
        signature: SIG_SWAP_YES,
        proof: `Deposit=${SIG_DEPOSIT.slice(0, 10)}…, QA YES=${SIG_SWAP_YES.slice(0, 10)}…, QA NO=${SIG_SWAP_NO.slice(0, 10)}…`,
      },
      {
        step: "2. Early Resolve Blocked inside [end_ts < now < resolve_after_ts]",
        label: "controller_6102_resolution_too_early",
        signer: deployer.publicKey.toBase58(),
        signature: SIG_6102,
        slot: tx6102.slot,
        metaErr: tx6102.meta.err,
        proof: `chain_now=1796712238 > end_ts=${tradingCutoffTs} but < resolve_after_ts=${resolveAfterTs} -> Custom(6102)`,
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
