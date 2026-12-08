/**
 * Step 2A: Create & seed Devnet AVGO Earnings Market (Pending until Dec 9 AMC)
 * and AVGO Practice Market (open past Dec 15 judging), plus provision
 * dedicated QA wallet (.qa-keypair.json) and Worker Gas Drip wallet (.gas-keypair.json).
 *
 * Uses CommonJS (.cjs) per PREDICT builder kit §6 (@anchor-lang/core CJS).
 */

const fs = require("node:fs");
const path = require("node:path");
const {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} = require("@solana/web3.js");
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
const PREDICT_FAUCET = "https://pm-amm-devnet.vercel.app/api/faucet";
const PHOENIX_API = "https://perp-api.phoenix.trade";

function loadOrCreateKeypair(filePath) {
  if (fs.existsSync(filePath)) {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(filePath, "utf8"))));
  }
  const kp = Keypair.generate();
  fs.writeFileSync(filePath, JSON.stringify(Array.from(kp.secretKey)));
  return kp;
}

async function getLiveAvgoMark() {
  const ob = await (await fetch(`${PHOENIX_API}/v1/view/orderbook/AVGO`)).json();
  const topBid = Number(ob.bids[0][0]);
  const topAsk = Number(ob.asks[0][0]);
  return { slot: ob.slot, mid: Number(((topBid + topAsk) / 2).toFixed(2)), topBid, topAsk };
}

async function ensureSol(connection, payer, targetPubkey, targetSol) {
  const bal = await connection.getBalance(targetPubkey, "confirmed");
  const targetLamports = Math.round(targetSol * LAMPORTS_PER_SOL);
  if (bal >= targetLamports) return { funded: false, balanceSol: bal / LAMPORTS_PER_SOL };
  const needed = targetLamports - bal;
  const tx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: payer.publicKey,
      toPubkey: targetPubkey,
      lamports: needed,
    }),
  );
  const sig = await sendAndConfirmTransaction(connection, tx, [payer], { commitment: "confirmed" });
  const post = await connection.getBalance(targetPubkey, "confirmed");
  return { funded: true, sig, balanceSol: post / LAMPORTS_PER_SOL };
}

async function requestFaucetMusdc(walletPubkey) {
  const res = await fetch(PREDICT_FAUCET, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ wallet: walletPubkey.toBase58() }),
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

async function main() {
  const deployerPath = path.join(ROOT, ".devnet-keypair.json");
  const qaPath = path.join(ROOT, ".qa-keypair.json");
  const gasPath = path.join(ROOT, ".gas-keypair.json");
  const marketsProofPath = path.join(ROOT, "proof", "markets.json");

  if (!fs.existsSync(deployerPath)) throw new Error("Missing .devnet-keypair.json");
  const deployer = loadOrCreateKeypair(deployerPath);
  const qa = loadOrCreateKeypair(qaPath);
  const gasFunder = loadOrCreateKeypair(gasPath);

  const connection = new Connection(RPC_URL, "confirmed");
  const provider = new AnchorProvider(connection, new Wallet(deployer), {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, MUSDC_MINT);

  console.log("Deployer:", deployer.publicKey.toBase58());
  console.log("QA Wallet:", qa.publicKey.toBase58());
  console.log("Gas Drip Wallet:", gasFunder.publicKey.toBase58());

  // 1. Fund QA wallet (0.15 SOL + 1000 mUSDC faucet) and Gas Drip wallet (0.40 SOL)
  const qaSol = await ensureSol(connection, deployer, qa.publicKey, 0.15);
  const gasSol = await ensureSol(connection, deployer, gasFunder.publicKey, 0.40);
  const qaFaucet = await requestFaucetMusdc(qa.publicKey);
  console.log("QA SOL:", qaSol, "QA Faucet:", qaFaucet);
  console.log("Gas Drip SOL:", gasSol);

  const existing = fs.existsSync(marketsProofPath)
    ? JSON.parse(fs.readFileSync(marketsProofPath, "utf8"))
    : {};

  const liveAvgo = await getLiveAvgoMark();
  // Round strike to clean $5 step above live mark (e.g. $313.84 -> $325.00, +3.5%)
  const strikeUsd = Math.ceil((liveAvgo.mid * 1.03) / 5) * 5;
  const nowSec = Math.floor(Date.now() / 1000);

  // Market 1: AVGO Q4 FY26 Earnings (cutoff BEFORE Dec 9 AMC 21:00 UTC)
  const earningsCutoffIso = "2026-12-09T20:55:00Z";
  const earningsCutoffTs = Math.floor(Date.parse(earningsCutoffIso) / 1000);
  const earningsObsOpenIso = "2026-12-09T21:45:00Z";
  const earningsObsCloseIso = "2026-12-09T22:00:00Z";

  let earningsMarket = existing.avgoEarnings || null;
  if (!earningsMarket) {
    const durationSecs = Math.max(600, earningsCutoffTs - nowSec);
    const name = `AVGO Q4 Earnings markClose >= $${strikeUsd} (Dec 9 AMC)`;
    console.log("Creating AVGO Earnings Market:", { name, durationSecs, strikeUsd });
    const created = await client.send.createMarket({
      name,
      durationSecs,
      initialPriceBps: 3800,
      depositUsdc: 200,
    });
    const pda = new PublicKey(created.marketPda);
    const acct = await client.fetchMarket(pda);
    const txInfo = await connection.getTransaction(created.signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    earningsMarket = {
      role: "avgo_earnings_pending",
      name,
      marketId: created.marketId,
      marketPda: created.marketPda,
      authority: acct.authority.toBase58(),
      collateralMint: acct.collateralMint.toBase58(),
      yesMint: acct.yesMint.toBase58(),
      noMint: acct.noMint.toBase58(),
      vault: acct.vault.toBase58(),
      startTs: acct.startTs.toNumber(),
      endTs: acct.endTs.toNumber(),
      endIso: new Date(acct.endTs.toNumber() * 1000).toISOString(),
      initialPriceBps: acct.initialPriceBps,
      seedDepositMusdc: 200,
      createSignature: created.signature,
      createSlot: txInfo?.slot ?? null,
      createFeeAndRentLamports: txInfo?.meta ? txInfo.meta.preBalances[0] - txInfo.meta.postBalances[0] : null,
      resolutionContract: {
        underlying: "AVGO",
        strikeUsd,
        strikeE6: Math.round(strikeUsd * 1e6),
        comparison: "YES iff markClose >= strikeUsd, else NO",
        sourceEndpoint: "https://perp-api.phoenix.trade/v1/candles_v2/AVGO",
        timeframe: "15m",
        includePartial: false,
        requireIsFinal: true,
        priceField: "markClose",
        tradingCutoffIso: earningsCutoffIso,
        expectedCandleOpenIso: earningsObsOpenIso,
        expectedCandleOpenMs: Date.parse(earningsObsOpenIso),
        expectedCandleCloseIso: earningsObsCloseIso,
        expectedCandleCloseMs: Date.parse(earningsObsCloseIso),
        resolverAuthority: deployer.publicKey.toBase58(),
        missingCandlePolicy: "Remain Pending; never infer finality from wall-clock time.",
        statusAtCreation: "PENDING_FUTURE_EARNINGS_EVENT",
      },
      createdAtAvgoMid: liveAvgo,
    };
    console.log("Created AVGO Earnings Market:", earningsMarket.marketPda, "sig:", created.signature);
  }

  // Market 2: AVGO Practice Market (cutoff AFTER Dec 15 judging -> Dec 20 00:00 UTC)
  const practiceCutoffIso = "2026-12-20T00:00:00Z";
  const practiceCutoffTs = Math.floor(Date.parse(practiceCutoffIso) / 1000);

  let practiceMarket = existing.avgoPractice || null;
  if (!practiceMarket) {
    const durationSecs = Math.max(600, practiceCutoffTs - Math.floor(Date.now() / 1000));
    const name = `ClearLine AVGO >= $${strikeUsd} Practice (Open to Dec 20)`;
    console.log("Creating AVGO Practice Market:", { name, durationSecs, strikeUsd });
    const created = await client.send.createMarket({
      name,
      durationSecs,
      initialPriceBps: 3800,
      depositUsdc: 350,
    });
    const pda = new PublicKey(created.marketPda);
    const acct = await client.fetchMarket(pda);
    const txInfo = await connection.getTransaction(created.signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    practiceMarket = {
      role: "avgo_practice_open_past_judging",
      name,
      marketId: created.marketId,
      marketPda: created.marketPda,
      authority: acct.authority.toBase58(),
      collateralMint: acct.collateralMint.toBase58(),
      yesMint: acct.yesMint.toBase58(),
      noMint: acct.noMint.toBase58(),
      vault: acct.vault.toBase58(),
      startTs: acct.startTs.toNumber(),
      endTs: acct.endTs.toNumber(),
      endIso: new Date(acct.endTs.toNumber() * 1000).toISOString(),
      initialPriceBps: acct.initialPriceBps,
      seedDepositMusdc: 350,
      createSignature: created.signature,
      createSlot: txInfo?.slot ?? null,
      createFeeAndRentLamports: txInfo?.meta ? txInfo.meta.preBalances[0] - txInfo.meta.postBalances[0] : null,
      resolutionContract: {
        underlying: "AVGO",
        strikeUsd,
        strikeE6: Math.round(strikeUsd * 1e6),
        comparison: "YES iff markClose >= strikeUsd, else NO",
        sourceEndpoint: "https://perp-api.phoenix.trade/v1/candles_v2/AVGO",
        timeframe: "15m",
        includePartial: false,
        requireIsFinal: true,
        priceField: "markClose",
        tradingCutoffIso: practiceCutoffIso,
        resolverAuthority: deployer.publicKey.toBase58(),
        purpose: "Always-open Devnet mUSDC practice market so judges can execute a brand-new swap through Dec 15 judging even after Dec 9 AVGO earnings close.",
      },
      createdAtAvgoMid: liveAvgo,
    };
    console.log("Created AVGO Practice Market:", practiceMarket.marketPda, "sig:", created.signature);
  }

  const out = {
    updatedAt: new Date().toISOString(),
    cluster: "devnet",
    programId: PROGRAM_ID.toBase58(),
    collateralMint: MUSDC_MINT.toBase58(),
    wallets: {
      deployerAuthority: deployer.publicKey.toBase58(),
      qaInternalTrader: qa.publicKey.toBase58(),
      workerGasDripFunder: gasFunder.publicKey.toBase58(),
    },
    avgoEarnings: earningsMarket,
    avgoPractice: practiceMarket,
  };

  fs.writeFileSync(marketsProofPath, JSON.stringify(out, null, 2));
  console.log("Wrote proof/markets.json successfully.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
