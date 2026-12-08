/**
 * Transfer 300 Devnet test mUSDC from internal QA wallet (.qa-keypair.json)
 * to our dedicated Worker Devnet Practice Reserve (.gas-keypair.json)
 * so Incognito judges can still execute live Devnet swaps even when
 * PREDICT's public faucet hits its 24h global 429 cap. ($0, Devnet test tokens only.)
 */

const fs = require("node:fs");
const path = require("node:path");
const { Connection, Keypair, PublicKey, Transaction, sendAndConfirmTransaction } = require("@solana/web3.js");
const {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} = require("@solana/spl-token");

const ROOT = path.resolve(__dirname, "..");
const env = {};
for (const ln of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/)) {
  const m = ln.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].trim();
}

const RPC_URL = env.HELIUS_DEVNET_RPC || "https://api.devnet.solana.com";
const MUSDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");

function loadKp(p) {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
}

async function main() {
  const qa = loadKp(path.join(ROOT, ".qa-keypair.json"));
  const reserve = loadKp(path.join(ROOT, ".gas-keypair.json"));
  const connection = new Connection(RPC_URL, "confirmed");

  const srcAta = getAssociatedTokenAddressSync(MUSDC_MINT, qa.publicKey);
  const dstAta = getAssociatedTokenAddressSync(MUSDC_MINT, reserve.publicKey);

  const tx = new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(qa.publicKey, dstAta, reserve.publicKey, MUSDC_MINT),
    createTransferInstruction(srcAta, dstAta, qa.publicKey, 300_000_000n), // 300 mUSDC Devnet test tokens
  );
  const sig = await sendAndConfirmTransaction(connection, tx, [qa], { commitment: "confirmed" });
  const bal = await connection.getTokenAccountBalance(dstAta, "confirmed");
  console.log("Funded Worker Devnet Practice Reserve with 300 mUSDC:", {
    reserve: reserve.publicKey.toBase58(),
    reserveAta: dstAta.toBase58(),
    balanceUi: bal.value.uiAmountString,
    signature: sig,
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
