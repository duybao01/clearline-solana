/**
 * ClearLine Web UI Renderer (Zero external CDN deps, fast edge SSR + interactive client JS).
 * Renders:
 *   - `/`      : AVGO Catalyst Decision & Execution Desk + SVG Pin-Risk Cliff + 1-Click Devnet Burner
 *   - `/proof` : Live RPC-Verified Proof, Market Roles, Resolution Contract & TX Receipts
 */

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function solscanTx(sig) {
  return `https://solscan.io/tx/${encodeURIComponent(sig)}?cluster=devnet`;
}

function solscanAddr(addr) {
  return `https://solscan.io/account/${encodeURIComponent(addr)}?cluster=devnet`;
}

function shortAddr(s) {
  if (!s || s.length < 12) return s || "—";
  return `${s.slice(0, 6)}…${s.slice(-4)}`;
}

const SHARED_CSS = `
:root {
  --bg: #070b14;
  --panel: #0e1526;
  --panel2: #121c33;
  --border: #1e2d4a;
  --text: #e6edf7;
  --muted: #8ea1c2;
  --accent: #10b981;
  --accent-dim: rgba(16, 185, 129, 0.14);
  --blue: #38bdf8;
  --amber: #f59e0b;
  --amber-dim: rgba(245, 158, 11, 0.14);
  --red: #ef4444;
  --red-dim: rgba(239, 68, 68, 0.14);
  --purple: #a78bfa;
  --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  --sans: system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: radial-gradient(circle at top right, #0f1d38 0%, var(--bg) 52%);
  color: var(--text);
  font-family: var(--sans);
  line-height: 1.48;
  font-size: 14px;
}
a { color: var(--blue); text-decoration: none; }
a:hover { text-decoration: underline; }
.wrap { max-width: 1260px; margin: 0 auto; padding: 18px 20px 60px; }
header.top {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
  gap: 12px; padding-bottom: 16px; border-bottom: 1px solid var(--border); margin-bottom: 18px;
}
.brand { display: flex; align-items: center; gap: 10px; }
.logo {
  width: 34px; height: 34px; border-radius: 9px;
  background: linear-gradient(135deg, #10b981, #0284c7);
  display: grid; place-items: center; font-weight: 800; color: #04101c; font-size: 15px;
}
.brand h1 { margin: 0; font-size: 18px; letter-spacing: -0.01em; }
.brand .sub { font-size: 12px; color: var(--muted); }
.pills { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.pill {
  font-size: 11px; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--border);
  background: var(--panel); color: var(--muted); font-family: var(--mono);
}
.pill.green { border-color: rgba(16,185,129,0.45); color: #34d399; background: var(--accent-dim); }
.pill.amber { border-color: rgba(245,158,11,0.45); color: #fbbf24; background: var(--amber-dim); }
.pill.red { border-color: rgba(239,68,68,0.45); color: #f87171; background: var(--red-dim); }
nav.tabs { display: flex; gap: 8px; flex-wrap: wrap; }
nav.tabs a, .btn {
  display: inline-flex; align-items: center; gap: 6px; padding: 7px 13px; border-radius: 8px;
  border: 1px solid var(--border); background: var(--panel2); color: var(--text);
  font-size: 12.5px; font-weight: 600; cursor: pointer; text-decoration: none;
}
nav.tabs a.active, .btn.primary {
  background: var(--accent); color: #04130e; border-color: #34d399;
}
.btn.warn { background: var(--amber-dim); color: #fbbf24; border-color: rgba(245,158,11,0.5); }
.btn.danger { background: var(--red-dim); color: #fca5a5; border-color: rgba(239,68,68,0.5); }
.btn.ghost { background: transparent; color: var(--muted); }
.btn:disabled { opacity: 0.45; cursor: not-allowed; }
.card {
  background: var(--panel); border: 1px solid var(--border); border-radius: 12px;
  padding: 16px; margin-bottom: 16px; min-width: 0; overflow-x: hidden;
}
.card h2, .card h3 { margin: 0 0 10px; font-size: 15px; letter-spacing: -0.01em; }
.grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.grid-2 > *, .grid-3 > *, .grid-4 > * { min-width: 0; }
.nowrap { white-space: nowrap; }
.grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 960px) { .grid-4, .grid-3, .grid-2 { grid-template-columns: 1fr; } }
.mono { font-family: var(--mono); }
.muted { color: var(--muted); }
.small { font-size: 12px; }
.xs { font-size: 11px; }
.pos { color: #34d399; }
.neg { color: #f87171; }
.warn-txt { color: #fbbf24; }
.kpi-row { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 10px; }
.kpi {
  background: var(--panel2); border: 1px solid var(--border); border-radius: 9px;
  padding: 8px 12px; min-width: 125px; flex: 1;
}
.kpi .k { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
.kpi .v { font-size: 13.5px; font-weight: 700; font-family: var(--mono); margin-top: 2px; word-break: break-word; }
input, select {
  background: #080f1d; color: var(--text); border: 1px solid var(--border);
  border-radius: 7px; padding: 7px 10px; font-size: 13px; font-family: var(--mono);
}
input:focus, select:focus { outline: 1px solid var(--blue); border-color: var(--blue); }
.form-row { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; }
.field { display: flex; flex-direction: column; gap: 4px; }
.field label { font-size: 11.5px; color: var(--muted); font-weight: 600; }
.verdict-box {
  border-radius: 12px; padding: 16px 18px; border: 1px solid var(--border);
  background: linear-gradient(135deg, rgba(16,185,129,0.12), rgba(14,21,38,0.95));
  margin-bottom: 16px;
}
.verdict-box.none { background: linear-gradient(135deg, rgba(239,68,68,0.14), rgba(14,21,38,0.95)); border-color: rgba(239,68,68,0.45); }
.verdict-box.stop { background: linear-gradient(135deg, rgba(245,158,11,0.15), rgba(14,21,38,0.95)); border-color: rgba(245,158,11,0.45); }
.strat-card {
  background: var(--panel2); border: 1px solid var(--border); border-radius: 10px; padding: 14px;
  display: flex; flex-direction: column; gap: 8px;
}
.strat-card.winner { border-color: #10b981; box-shadow: 0 0 0 1px rgba(16,185,129,0.4); }
.strat-card.ineligible { opacity: 0.86; border-color: rgba(239,68,68,0.35); }
.badge {
  display: inline-block; font-size: 10.5px; font-weight: 700; padding: 2px 7px; border-radius: 5px;
  font-family: var(--mono); text-transform: uppercase;
}
.badge.pass { background: var(--accent-dim); color: #34d399; border: 1px solid rgba(16,185,129,0.4); }
.badge.fail { background: var(--red-dim); color: #fca5a5; border: 1px solid rgba(239,68,68,0.4); }
.badge.info { background: rgba(56,189,248,0.14); color: #7dd3fc; border: 1px solid rgba(56,189,248,0.35); }
.badge.warn { background: var(--amber-dim); color: #fbbf24; border: 1px solid rgba(245,158,11,0.4); }
table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
th, td { text-align: left; padding: 8px 9px; border-bottom: 1px solid var(--border); }
th { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; background: rgba(255,255,255,0.02); }
tr.highlight-pin { background: rgba(239,68,68,0.08); }
tr.highlight-touch { background: rgba(245,158,11,0.08); }
.notice {
  border-radius: 9px; padding: 10px 12px; font-size: 12.5px; border: 1px solid var(--border);
  background: rgba(56,189,248,0.08); margin-bottom: 12px;
}
.notice.warn { background: var(--amber-dim); border-color: rgba(245,158,11,0.4); color: #fde68a; }
.notice.err { background: var(--red-dim); border-color: rgba(239,68,68,0.45); color: #fecaca; }
.notice.ok { background: var(--accent-dim); border-color: rgba(16,185,129,0.45); color: #a7f3d0; }
.presign-box {
  background: #060c18; border: 1px solid rgba(56,189,248,0.45); border-radius: 10px;
  padding: 12px; margin-top: 10px; font-family: var(--mono); font-size: 12px;
}
.presign-grid { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 6px 12px; margin: 8px 0; }
.log-box {
  background: #050911; border: 1px solid var(--border); border-radius: 8px;
  padding: 10px; font-family: var(--mono); font-size: 11.5px; max-height: 220px;
  overflow-y: auto; white-space: pre-wrap; margin-top: 10px; color: #cbd5e1;
}
`;

export function renderDeskPage(manifest, initialPayload, liveMarkets) {
  const safeInitial = JSON.stringify(initialPayload || {}).replace(/</g, "\\u003c");
  const safeMarkets = JSON.stringify(liveMarkets || {}).replace(/</g, "\\u003c");
  const safeManifest = JSON.stringify({
    programId: manifest.programId,
    collateralMint: manifest.collateralMint,
    commitSha: manifest.commitSha,
    repoUrl: manifest.repoUrl,
    sampleWallets: manifest.sampleWallets,
  }).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>ClearLine — AVGO Pre-Trade Catalyst Decision & PREDICT pm-AMM Execution</title>
  <style>${SHARED_CSS}</style>
</head>
<body>
  <div class="wrap">
    <header class="top">
      <div class="brand">
        <div class="logo">CL</div>
        <div>
          <h1>ClearLine <span class="muted" style="font-weight:400;font-size:13px;">AVGO Catalyst Decision & Execution Desk</span></h1>
          <div class="sub">Phoenix Perpetuals Mainnet (Read-Only) × PREDICT pm-AMM Devnet (<span class="mono">GV1FMGHR…</span>) · Same Baseline Mark <span class="mono">S0</span></div>
        </div>
      </div>
      <div class="pills">
        <span class="pill green">Phoenix Mainnet Read-Only</span>
        <span class="pill amber">PREDICT Devnet mUSDC Practice</span>
        <nav class="tabs">
          <a href="/" class="active">Decision Desk</a>
          <a href="/proof">Proof & Receipts</a>
          <a href="/api/proof.json" target="_blank">proof.json</a>
        </nav>
      </div>
    </header>

    <!-- ROW 1: LIVE PHOENIX POSITION & RISK CONSTRAINTS -->
    <section class="card">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px;">
        <h2 style="margin:0;">1. Live Phoenix Mainnet Position & Risk Limits</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn ghost" id="btnCopyUrl" type="button">Copy Shareable Case URL</button>
          <button class="btn ghost" id="btnDownloadJson" type="button">Download Case JSON</button>
        </div>
      </div>

      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;" id="presetWallets"></div>

      <div class="form-row">
        <div class="field" style="flex:2;min-width:260px;">
          <label>Phoenix Trader Wallet (Mainnet Read-Only)</label>
          <input id="inWallet" type="text" placeholder="Solana pubkey on Phoenix..." />
        </div>
        <div class="field" style="width:92px;">
          <label>Subacct</label>
          <input id="inSub" type="text" placeholder="auto" />
        </div>
        <div class="field" style="width:135px;">
          <label>Max Loss ($ grid)</label>
          <input id="inMaxLoss" type="number" step="0.01" min="0.01" />
        </div>
        <div class="field" style="width:125px;">
          <label>Min Exposure (%)</label>
          <input id="inMinExp" type="number" step="5" min="0" max="100" value="60" />
        </div>
        <div class="field" style="width:105px;">
          <label>Slippage (bps)</label>
          <input id="inSlippage" type="number" step="25" min="10" max="2000" value="100" />
        </div>
        <div class="field" style="width:165px;">
          <label>Quote Pool (Devnet)</label>
          <select id="inMarket">
            <option value="earnings">AVGO Earnings (Dec 9 AMC)</option>
            <option value="practice">AVGO Practice (Open to Dec 20)</option>
          </select>
        </div>
        <button class="btn primary" id="btnEvaluate" type="button">Re-Evaluate Live</button>
      </div>

      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:10px;">
        <span class="xs muted">Quick Constraint Presets (watch verdict flip):</span>
        <button class="btn ghost xs" type="button" id="presetLoose">Loose Limit → Hold</button>
        <button class="btn ghost xs" type="button" id="presetBlend">Tight + Pin-Risk → Blend / Trim</button>
        <button class="btn ghost xs" type="button" id="presetUltra">Ultra-Tight → None Eligible</button>
        <label class="xs muted" style="display:inline-flex;align-items:center;gap:5px;margin-left:auto;cursor:pointer;">
          <input type="checkbox" id="chkStress" /> What-If Size Stress Test (hypothetical qty on live L2 + live pool)
        </label>
        <span id="stressInputs" style="display:none;gap:6px;align-items:center;">
          <select id="inStressSide" class="xs"><option value="SHORT">SHORT</option><option value="LONG">LONG</option></select>
          <input id="inStressQty" type="number" value="10" min="0.1" max="500" step="1" style="width:76px;padding:4px 6px;font-size:12px;" />
          <span class="xs muted">AVGO</span>
        </span>
      </div>

      <div id="positionModeBanner" style="margin-top:10px;"></div>
      <div class="kpi-row" id="positionKpis"></div>
      <div class="xs muted mono" id="snapshotMeta" style="margin-top:8px;"></div>
    </section>

    <!-- ROW 2: VERDICT & 4-WAY STRATEGY COMPARISON -->
    <div id="verdictContainer"></div>
    <div class="grid-4" id="strategyCards" style="margin-bottom:16px;"></div>

    <!-- ROW 3: PIN-RISK CLIFF SVG CHART + 6-SCENARIO TABLE -->
    <section class="card" id="scenariosSection">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
        <h2 style="margin:0;">2. Pin-Risk Cliff & Unified Baseline-Mark (<span class="mono">S0</span>) Scenario P&L</h2>
        <span class="xs muted" id="scenarioUnitLabel">Perp USD + Devnet mUSDC (1:1 practice model, NOT Mainnet cash hedge)</span>
      </div>
      <div id="pinRiskChartWrap" style="margin-bottom:14px;overflow-x:auto;"></div>
      <div style="overflow-x:auto;">
        <table id="scenarioTable">
          <thead>
            <tr>
              <th>Scenario</th>
              <th>Settle Price</th>
              <th>Cover Triggers?</th>
              <th>Hold (USD)</th>
              <th>Trim (USD)</th>
              <th>Cover (Perp + mUSDC)</th>
              <th>Blend (Perp + mUSDC)</th>
            </tr>
          </thead>
          <tbody id="scenarioTbody"></tbody>
        </table>
      </div>
      <div class="notice warn" style="margin-top:12px;margin-bottom:0;" id="disclosuresBox"></div>
    </section>

    <!-- ROW 4: PM-AMM 3-SIZE CURVE + 1-CLICK DEVNET BURNER EXECUTION -->
    <div class="grid-2">
      <section class="card">
        <h2>3. Live PREDICT <span class="mono">pm-AMM</span> Execution Curve (Devnet)</h2>
        <div class="xs muted" style="margin-bottom:10px;">
          Accrual-aware <span class="mono">quoteSwap</span> (<span class="mono">L_eff = L_0·√(T−t)</span>, 2% USDC fee included).
          Official helper returns <span class="mono">avgPrice = out/in</span> (shares/mUSDC); ClearLine reports all-in <span class="mono">price/share = in/out</span> and on-chain cap <span class="mono">in/min_output</span> enforced by <span class="mono">SlippageExceeded (6007)</span>.
        </div>
        <div style="overflow-x:auto;">
          <table>
            <thead>
              <tr>
                <th>Spend (mUSDC)</th>
                <th>Out Shares</th>
                <th>Min Out (6007 Cap)</th>
                <th>Price / Share</th>
                <th>Max Cap</th>
                <th>2% Fee</th>
                <th>Impact</th>
              </tr>
            </thead>
            <tbody id="curveTbody"></tbody>
          </table>
        </div>
        <div class="xs mono muted" id="poolStatsLine" style="margin-top:10px;"></div>
      </section>

      <section class="card" style="border-color:rgba(16,185,129,0.45);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
          <h2 style="margin:0;">4. Live Solana Devnet Burner Execution</h2>
          <span class="badge warn">DEVNET mUSDC ONLY</span>
        </div>
        <div id="earningsClosedBanner"></div>
        <div class="xs muted" style="margin-bottom:10px;">
          Zero wallet extension needed. Browser generates a local WebCrypto <span class="mono">Ed25519</span> Devnet burner keypair, inspects raw <span class="mono">GV1FMGHR::swap</span> message bytes locally before signing, and broadcasts directly to Solana Devnet.
        </div>

        <div class="kpi-row" style="margin-top:0;margin-bottom:10px;">
          <div class="kpi">
            <div class="k">Burner Pubkey (Devnet)</div>
            <div class="v small" id="burnerPub">—</div>
          </div>
          <div class="kpi">
            <div class="k">Devnet SOL</div>
            <div class="v" id="burnerSol">—</div>
          </div>
          <div class="kpi">
            <div class="k">Devnet mUSDC</div>
            <div class="v" id="burnerMusdc">—</div>
          </div>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
          <button class="btn primary" id="btnFundBurner" type="button">1. Fund Burner (1,000 mUSDC + Micro-SOL)</button>
          <button class="btn ghost" id="btnRefreshBal" type="button">Refresh Balances</button>
          <button class="btn ghost" id="btnNewBurner" type="button">New Burner</button>
        </div>

        <div class="form-row">
          <div class="field" style="flex:1;min-width:170px;">
            <label>Execution Market (Devnet)</label>
            <select id="execMarket">
              <option value="practice">AVGO Practice Market (Open past Dec 15)</option>
              <option value="earnings">AVGO Earnings Market (Cutoff Dec 9 AMC)</option>
            </select>
          </div>
          <div class="field" style="width:118px;">
            <label>Direction</label>
            <select id="execDir">
              <option value="usdcToYes">Buy YES</option>
              <option value="usdcToNo">Buy NO</option>
            </select>
          </div>
          <div class="field" style="width:100px;">
            <label>Spend (mUSDC)</label>
            <input id="execSpend" type="number" step="0.5" min="0.1" max="100" value="2" />
          </div>
          <div class="field" style="width:90px;">
            <label>Slip (bps)</label>
            <input id="execSlip" type="number" step="25" min="10" max="2000" value="100" />
          </div>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;">
          <button class="btn primary" id="btnPrepareNormal" type="button">2. Preview & Verify Pre-Sign Card</button>
          <button class="btn warn" id="btnPrepare6007" type="button">Test On-Chain 6007 Rejection</button>
        </div>

        <div id="preSignCardWrap" style="display:none;"></div>
        <div id="execReceiptWrap" style="margin-top:10px;"></div>
        <div class="log-box" id="execLog">Ready. Click "Fund Burner" then "Preview & Verify Pre-Sign Card" to execute a real Solana Devnet GV1FMGHR::swap.</div>
      </section>
    </div>
  </div>

  <script type="module">
    const INITIAL_PAYLOAD = ${safeInitial};
    const LIVE_MARKETS = ${safeMarkets};
    const MANIFEST = ${safeManifest};

    const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    const PM_AMM_ID = MANIFEST.programId;
    const SWAP_DISC = [248, 198, 158, 145, 225, 117, 135, 200];
    const ALLOW_PROGS = new Set([
      "ComputeBudget111111111111111111111111111111",
      "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
      PM_AMM_ID,
    ]);

    function encodeBase58(bytes) {
      let zeros = 0;
      while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
      if (zeros === bytes.length) return "1".repeat(zeros);
      const digits = [0];
      for (let i = zeros; i < bytes.length; i++) {
        let carry = bytes[i];
        for (let j = 0; j < digits.length; j++) {
          carry += digits[j] << 8;
          digits[j] = carry % 58;
          carry = (carry / 58) | 0;
        }
        while (carry > 0) { digits.push(carry % 58); carry = (carry / 58) | 0; }
      }
      let out = "1".repeat(zeros);
      for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]];
      return out;
    }

    function b64ToBytes(b64) {
      const bin = atob(b64);
      const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return u;
    }

    function bytesToB64(bytes) {
      let s = "";
      for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
      return btoa(s);
    }

    function readCompactU16(bytes, pos) {
      let val = 0, shift = 0;
      while (true) {
        const b = bytes[pos++];
        val |= (b & 0x7f) << shift;
        if ((b & 0x80) === 0) break;
        shift += 7;
      }
      return [val, pos];
    }

    function escHtml(s) {
      return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    // Client-side local verifier of raw Solana Legacy Message bytes BEFORE Ed25519 signing
    function verifySwapMessageLocal(messageBytes, expected) {
      let pos = 0;
      const reqSigs = messageBytes[pos++];
      pos += 2;
      if (reqSigs !== 1) throw new Error("Expected 1 signer");
      let nKeys;
      [nKeys, pos] = readCompactU16(messageBytes, pos);
      const keys = [];
      for (let i = 0; i < nKeys; i++) {
        keys.push(encodeBase58(messageBytes.subarray(pos, pos + 32)));
        pos += 32;
      }
      if (keys[0] !== expected.signer) throw new Error("Fee payer mismatch in tx message");
      pos += 32; // blockhash
      let nIxs;
      [nIxs, pos] = readCompactU16(messageBytes, pos);
      let found = null;
      let swapCount = 0;
      for (let i = 0; i < nIxs; i++) {
        const prog = keys[messageBytes[pos++]];
        if (!ALLOW_PROGS.has(prog)) throw new Error("Blocked non-allowlisted program: " + prog);
        let aLen, dLen;
        [aLen, pos] = readCompactU16(messageBytes, pos);
        const aIdx = Array.from(messageBytes.subarray(pos, pos + aLen));
        pos += aLen;
        [dLen, pos] = readCompactU16(messageBytes, pos);
        const data = messageBytes.subarray(pos, pos + dLen);
        pos += dLen;
        if (prog === "ComputeBudget111111111111111111111111111111") {
          if (data.length !== 5 || data[0] !== 2) throw new Error("Unexpected ComputeBudget ix");
          const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
          const units = dv.getUint32(1, true);
          if (units === 0 || units > 1400000) throw new Error("ComputeBudget units out of range");
        } else if (prog === "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL") {
          if (data.length !== 1 || data[0] !== 1 || aIdx.length < 4 || aIdx[0] !== 0) throw new Error("Unexpected ATA instruction");
          const ataOwner = keys[aIdx[2]];
          const ataMint = keys[aIdx[3]];
          if (expected.allowedAtaOwners && !expected.allowedAtaOwners.includes(ataOwner)) {
            throw new Error("Blocked ATA creation for unexpected owner: " + ataOwner);
          }
          if (expected.allowedAtaMints && !expected.allowedAtaMints.includes(ataMint)) {
            throw new Error("Blocked ATA creation for unexpected mint: " + ataMint);
          }
        } else if (prog === PM_AMM_ID) {
          swapCount++;
          if (swapCount > 1) throw new Error("Multiple pm-AMM instructions blocked");
          if (data.length !== 25 || aIdx[0] !== 0) throw new Error("Invalid pm-AMM ix shape");
          for (let k = 0; k < 8; k++) if (data[k] !== SWAP_DISC[k]) throw new Error("Not pm-AMM swap disc");
          const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
          const amt = BigInt(dv.getUint32(9, true)) | (BigInt(dv.getUint32(13, true)) << 32n);
          const minO = BigInt(dv.getUint32(17, true)) | (BigInt(dv.getUint32(21, true)) << 32n);
          found = { market: keys[aIdx[1]], collateralMint: keys[aIdx[2]], dirByte: data[8], amountInRaw: amt.toString(), minOutputRaw: minO.toString() };
        }
      }
      if (!found || swapCount !== 1) throw new Error("Expected exactly 1 GV1FMGHR::swap instruction");
      if (found.market !== expected.market) throw new Error("Market PDA mismatch vs local selection");
      if (found.collateralMint !== expected.collateralMint) throw new Error("Collateral mint mismatch");
      if (found.dirByte !== expected.dirByte) throw new Error("Direction mismatch vs local selection");
      if (found.amountInRaw !== String(expected.amountInRaw)) throw new Error("amountInRaw mismatch vs local input");
      if (expected.mode === "normal" && BigInt(found.minOutputRaw) <= 0n) throw new Error("minOutputRaw must be positive");
      if (found.minOutputRaw !== String(expected.minOutputRaw)) throw new Error("minOutputRaw mismatch");
      return found;
    }

    let currentData = INITIAL_PAYLOAD;
    let burner = null;
    let pendingPrepared = null;

    const $ = (id) => document.getElementById(id);
    const fmtUsd = (n, d = 4) => (n == null || !Number.isFinite(Number(n))) ? "—" : (Number(n) < 0 ? "-$" + Math.abs(Number(n)).toFixed(d) : "$" + Number(n).toFixed(d));
    const fmtSigned = (n, d = 4) => (n == null || !Number.isFinite(Number(n))) ? "—" : (Number(n) >= 0 ? "+$" + Number(n).toFixed(d) : "-$" + Math.abs(Number(n)).toFixed(d));
    const logExec = (msg) => {
      const el = $("execLog");
      const ts = new Date().toISOString().slice(11, 19);
      el.textContent = "[" + ts + "] " + msg + "\\n" + el.textContent;
    };

    // Preset wallet buttons
    function initPresetWallets() {
      const wrap = $("presetWallets");
      wrap.innerHTML = "";
      for (const w of MANIFEST.sampleWallets || []) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn ghost xs";
        b.textContent = w.label;
        b.onclick = () => {
          $("inWallet").value = w.address;
          $("inSub").value = "";
          $("chkStress").checked = false;
          $("stressInputs").style.display = "none";
          $("inMaxLoss").value = "";
          runEvaluate();
        };
        wrap.appendChild(b);
      }
    }

    function syncInputsFromUrlOrData(data) {
      const sp = new URLSearchParams(location.search);
      const wallet = sp.get("wallet") || data?.snapshots?.phoenixTrader?.wallet || "DuyJffWSmNtaauW2UDiULLUeT1J57UQWphUoZCwvvDdm";
      $("inWallet").value = wallet;
      $("inSub").value = sp.get("sub") || "";
      if (data?.decision?.constraints?.maxAcceptableLossUsd != null) {
        $("inMaxLoss").value = data.decision.constraints.maxAcceptableLossUsd;
      }
      if (data?.decision?.constraints?.minExposureRatio != null) {
        $("inMinExp").value = Math.round(data.decision.constraints.minExposureRatio * 100);
      }
      if (sp.get("slippageBps")) $("inSlippage").value = sp.get("slippageBps");
      if (sp.get("market")) $("inMarket").value = sp.get("market");
      if (sp.get("stressMode") === "1") {
        $("chkStress").checked = true;
        $("stressInputs").style.display = "inline-flex";
        if (sp.get("stressQty")) $("inStressQty").value = sp.get("stressQty");
        if (sp.get("stressSide")) $("inStressSide").value = sp.get("stressSide");
      }
    }

    function buildQueryParams() {
      const sp = new URLSearchParams();
      sp.set("wallet", $("inWallet").value.trim());
      if ($("inSub").value.trim() !== "") sp.set("sub", $("inSub").value.trim());
      if ($("inMaxLoss").value !== "") sp.set("maxLoss", $("inMaxLoss").value);
      sp.set("minExp", String(Math.max(0, Math.min(100, Number($("inMinExp").value || 60))) / 100));
      sp.set("slippageBps", String(Number($("inSlippage").value || 100)));
      sp.set("market", $("inMarket").value);
      if ($("chkStress").checked) {
        sp.set("stressMode", "1");
        sp.set("stressSide", $("inStressSide").value);
        sp.set("stressQty", $("inStressQty").value || "10");
      }
      return sp;
    }

    async function runEvaluate() {
      const btn = $("btnEvaluate");
      btn.disabled = true;
      btn.textContent = "Loading Live...";
      try {
        const sp = buildQueryParams();
        history.replaceState(null, "", "/?" + sp.toString());
        const res = await fetch("/api/decision?" + sp.toString());
        const data = await res.json();
        if (!res.ok || data.error) throw new Error(data.error || ("HTTP " + res.status));
        currentData = data;
        if (data?.decision?.constraints?.maxAcceptableLossUsd != null) {
          $("inMaxLoss").value = data.decision.constraints.maxAcceptableLossUsd;
        }
        renderAll(data);
      } catch (err) {
        $("verdictContainer").innerHTML = '<div class="notice err">Failed to load live decision: ' + String(err.message || err) + '</div>';
      } finally {
        btn.disabled = false;
        btn.textContent = "Re-Evaluate Live";
      }
    }

    function renderSvgChart(dec) {
      if (!dec || dec.status !== "OK") return "";
      const pts = dec.scenarios.filter((s) => s.id !== "touch_and_revert").sort((a, b) => a.price - b.price);
      const W = 820, H = 250, PL = 64, PR = 24, PT = 22, PB = 38;
      const minX = pts[0].price, maxX = pts[pts.length - 1].price;
      const allVals = [];
      const strats = [
        { key: "hold", label: "Hold", color: "#94a3b8", dash: "4 3", obj: dec.strategies.hold },
        { key: "trim", label: "Trim L2", color: "#38bdf8", dash: "", obj: dec.strategies.trim },
        { key: "cover", label: "Cover (mUSDC)", color: "#a78bfa", dash: "", obj: dec.strategies.cover },
      ];
      if (dec.strategies.blend) {
        strats.push({ key: "blend", label: "Trim + Cover Blend", color: "#10b981", dash: "", obj: dec.strategies.blend });
      }
      for (const s of strats) {
        for (const r of (s.obj?.scenarios || [])) if (r.id !== "touch_and_revert") allVals.push(r.combinedPnl);
      }
      const maxLossNeg = -dec.constraints.maxAcceptableLossUsd;
      allVals.push(0, maxLossNeg);
      let minY = Math.min(...allVals), maxY = Math.max(...allVals);
      const pad = Math.max(0.05, (maxY - minY) * 0.14);
      minY -= pad; maxY += pad;

      const sx = (p) => PL + ((p - minX) / Math.max(maxX - minX, 0.01)) * (W - PL - PR);
      const sy = (v) => PT + ((maxY - v) / Math.max(maxY - minY, 0.001)) * (H - PT - PB);

      const zeroY = sy(0);
      const limitY = sy(maxLossNeg);
      const strikeX = sx(dec.baseline.strike);
      const pinSc = pts.find((p) => p.id === "pin_risk");
      const pinX = pinSc ? sx(pinSc.price) : strikeX;

      let lines = "";
      for (const st of strats) {
        const rows = (st.obj?.scenarios || []).filter((r) => r.id !== "touch_and_revert").sort((a, b) => a.price - b.price);
        const d = rows.map((r, i) => (i === 0 ? "M" : "L") + sx(r.price).toFixed(1) + "," + sy(r.combinedPnl).toFixed(1)).join(" ");
        lines += '<path d="' + d + '" fill="none" stroke="' + st.color + '" stroke-width="' + (st.key === "blend" ? 2.8 : 2) + '" stroke-dasharray="' + st.dash + '" />';
        for (const r of rows) {
          lines += '<circle cx="' + sx(r.price).toFixed(1) + '" cy="' + sy(r.combinedPnl).toFixed(1) + '" r="' + (r.id === "pin_risk" ? 4.5 : 3) + '" fill="' + (r.id === "pin_risk" ? "#ef4444" : st.color) + '" />';
        }
      }

      const legend = strats.map((st, i) => '<g transform="translate(' + (PL + i * 155) + ',12)"><line x1="0" y1="0" x2="18" y2="0" stroke="' + st.color + '" stroke-width="2.5" stroke-dasharray="' + st.dash + '"/><text x="24" y="4" fill="#cbd5e1" font-size="11" font-family="monospace">' + st.label + '</text></g>').join("");

      let lastTickX = -999;
      const xTicks = pts.map((p, idx) => {
        const x = sx(p.price);
        const stagger = (x - lastTickX) < 54;
        if (!stagger) lastTickX = x;
        const y = stagger ? (H - 3) : (H - 15);
        return '<text x="' + x.toFixed(1) + '" y="' + y + '" text-anchor="middle" fill="' + (p.id === "pin_risk" ? "#f87171" : "#8ea1c2") + '" font-size="10" font-family="monospace">$' + p.price.toFixed(2) + '</text>';
      }).join("");

      return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;max-width:860px;background:#080f1d;border:1px solid #1e2d4a;border-radius:10px;">'
        + legend
        + '<line x1="' + PL + '" y1="' + zeroY.toFixed(1) + '" x2="' + (W - PR) + '" y2="' + zeroY.toFixed(1) + '" stroke="#334155" stroke-width="1"/>'
        + '<line x1="' + PL + '" y1="' + limitY.toFixed(1) + '" x2="' + (W - PR) + '" y2="' + limitY.toFixed(1) + '" stroke="#f59e0b" stroke-width="1.3" stroke-dasharray="5 4"/>'
        + '<text x="' + (W - PR - 4) + '" y="' + (limitY - 5).toFixed(1) + '" text-anchor="end" fill="#fbbf24" font-size="10.5" font-family="monospace">MAX LOSS -$' + dec.constraints.maxAcceptableLossUsd.toFixed(4) + '</text>'
        + '<line x1="' + strikeX.toFixed(1) + '" y1="' + PT + '" x2="' + strikeX.toFixed(1) + '" y2="' + (H - PB) + '" stroke="#ef4444" stroke-width="1.3" stroke-dasharray="4 3"/>'
        + '<text x="' + (strikeX + 5).toFixed(1) + '" y="' + (PT + 16) + '" fill="#f87171" font-size="10.5" font-family="monospace">STRIKE $' + dec.baseline.strike.toFixed(2) + ' (PIN CLIFF)</text>'
        + lines
        + '<text x="8" y="' + (zeroY + 3).toFixed(1) + '" fill="#64748b" font-size="10" font-family="monospace">$0</text>'
        + '<text x="8" y="' + (PT + 10) + '" fill="#34d399" font-size="10" font-family="monospace">+' + maxY.toFixed(2) + '</text>'
        + '<text x="8" y="' + (H - PB) + '" fill="#f87171" font-size="10" font-family="monospace">' + minY.toFixed(2) + '</text>'
        + xTicks
        + '</svg>';
    }

    function renderAll(data) {
      if (!data || data.error) return;
      const dec = data.decision;
      const tr = dec?.trader;

      // Mode Banner
      $("positionModeBanner").innerHTML = data.positionMode === "HYPOTHETICAL_SIZE_STRESS_TEST"
        ? '<div class="notice warn"><strong>HYPOTHETICAL SIZE STRESS TEST:</strong> ' + data.positionModeLabel + '</div>'
        : '<div class="notice ok"><strong>LIVE PHOENIX WALLET MODE:</strong> ' + data.positionModeLabel + '</div>';

      // Position KPIs
      const liqText = tr?.activePosition?.liquidationPriceUsd != null
        ? "$" + Number(tr.activePosition.liquidationPriceUsd).toFixed(2) + " (Phoenix)"
        : "Unknown (" + (tr?.activePosition?.liquidationStatus || "cross-margin") + ")";
      $("positionKpis").innerHTML = [
        ["Side & Size", tr?.side === "FLAT" ? "FLAT (0 AVGO)" : (tr?.side + " " + tr?.qtyAvgo + " AVGO (" + tr?.basePositionLots + " lots)")],
        ["Baseline Mark S0", dec?.baseline?.S0 != null ? ("$" + dec.baseline.S0.toFixed(2)) : (dec?.S0 != null ? "$" + dec.S0.toFixed(2) : "—")],
        ["Entry (Display)", tr?.activePosition?.entryPriceUsd != null ? "$" + tr.activePosition.entryPriceUsd.toFixed(2) : "—"],
        ["Liquidation", liqText],
        ["Subaccount", tr?.subaccountIndex != null ? "#" + tr.subaccountIndex : "—"],
        ["Strike / Catalyst", "$" + (dec?.baseline?.strike ?? dec?.strike ?? 325) + " (Dec 9 AMC)"],
      ].map(([k, v]) => '<div class="kpi"><div class="k">' + k + '</div><div class="v">' + v + '</div></div>').join("");

      const sn = data.snapshots || {};
      $("snapshotMeta").textContent =
        "Phoenix L2 slot " + (sn.phoenixOrderbook?.slot ?? "—") + " (age " + (sn.phoenixOrderbook?.ageSeconds ?? 0) + "s, bid $" + sn.phoenixOrderbook?.topBid + " / ask $" + sn.phoenixOrderbook?.topAsk + ")"
        + " · Trader slot " + (sn.phoenixTrader?.slot ?? "—")
        + " · Devnet pm-AMM slot " + (sn.devnetPmAmm?.slot ?? "—")
        + " · Captured " + (data.capturedAt || "");

      // Earnings closed banner
      if (data.earningsClosedRedirect) {
        $("earningsClosedBanner").innerHTML = '<div class="notice warn"><strong>AVGO Earnings Market is past trading cutoff.</strong> Execution automatically targets the always-open <strong>AVGO Practice Market (Open to Dec 20)</strong> so you can sign a brand-new Devnet swap right now.</div>';
        $("execMarket").value = "practice";
      } else {
        $("earningsClosedBanner").innerHTML = "";
      }

      // Sync recommended direction into burner panel
      if (dec?.baseline?.coverDirection) {
        $("execDir").value = dec.baseline.coverDirection;
      }

      // Handle NO_ACTIVE_POSITION cleanly
      if (!dec || dec.status !== "OK") {
        $("verdictContainer").innerHTML = '<div class="verdict-box stop"><span class="badge warn">' + (dec?.status || "STOPPED") + '</span><h2 style="margin:6px 0 4px;">' + (dec?.verdict || "NO_RECOMMENDATION") + '</h2><div class="small">' + (dec?.reason || "No active AVGO position found.") + '</div></div>';
        $("strategyCards").innerHTML = "";
        $("scenariosSection").style.display = "none";
        renderCurve(data.executionMarket || data.selectedMarket, "usdcToYes");
        return;
      }

      $("scenariosSection").style.display = "block";
      const vClass = dec.verdict === "NO_ELIGIBLE_STRATEGY" ? "none" : "";
      $("verdictContainer").innerHTML =
        '<div class="verdict-box ' + vClass + '">'
        + '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">'
        + '<div><span class="badge ' + (dec.verdict === "NO_ELIGIBLE_STRATEGY" ? "fail" : "pass") + '">VERDICT: ' + dec.verdict + '</span>'
        + (dec.blendHasMeasurableAdvantage ? ' <span class="badge info">DISCRETE BLEND BEATS PURE CHOICES (' + dec.blendTestedCount + ' tested)</span>' : '')
        + '</div>'
        + '<div class="xs mono muted">Max Loss <= ' + fmtUsd(dec.constraints.maxAcceptableLossUsd) + ' (grid-bounded) · Min Exposure >= ' + (dec.constraints.minExposureRatio * 100).toFixed(0) + '%</div>'
        + '</div>'
        + '<div style="margin-top:8px;font-size:14px;font-weight:600;">' + dec.verdictSummary + '</div>'
        + '</div>';

      // Strategy cards
      const cards = [
        { title: "Hold (100% Open)", s: dec.strategies.hold, isWinner: dec.verdict === "HOLD" },
        { title: "Trim via Phoenix L2 (+3.5 bps)", s: dec.strategies.trim, isWinner: dec.verdict === "TRIM" },
        { title: "Cover via PREDICT pm-AMM (mUSDC)", s: dec.strategies.cover, isWinner: dec.verdict === "COVER" },
        { title: "Trim + Cover Blend (Discrete)", s: dec.strategies.blend, isWinner: dec.verdict === "TRIM_AND_COVER_BLEND", isBlend: true },
      ];
      $("strategyCards").innerHTML = cards.map((c) => {
        if (!c.s) {
          return '<div class="strat-card ineligible"><div style="display:flex;justify-content:space-between;"><strong>' + c.title + '</strong><span class="badge fail">NONE</span></div><div class="xs muted">No discrete (Trim lots × Devnet Cover quote) combination satisfied both constraints.</div></div>';
        }
        const st = c.s;
        const cls = c.isWinner ? "winner" : (!st.eligible ? "ineligible" : "");
        const badge = c.isWinner ? '<span class="badge pass">RECOMMENDED</span>' : (st.eligible ? '<span class="badge info">ELIGIBLE</span>' : '<span class="badge fail">INELIGIBLE</span>');
        const extra = [];
        if (st.trimQty > 0) extra.push("Trim: " + st.trimQty + " AVGO @ VWAP " + fmtUsd(st.trimVwap, 2) + " (fee " + fmtUsd(st.trimFeeUsd) + ")");
        if (st.coverSpendMusdc > 0) extra.push("Cover: " + st.coverSpendMusdc.toFixed(4) + " mUSDC → min " + st.coverMinOutputShares.toFixed(4) + " " + st.coverSide + " (cap " + (st.coverMaxPricePerShare || 0).toFixed(4) + ")");
        return '<div class="strat-card ' + cls + '">'
          + '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;"><strong style="font-size:13px;">' + c.title + '</strong>' + badge + '</div>'
          + '<div class="mono xs">'
          + '<div>Worst Grid Loss: <strong class="' + (st.passesMaxLoss ? "pos" : "neg") + '">' + fmtUsd(st.worstCaseLossUsd) + '</strong> <span class="muted">(' + st.worstScenarioId + ')</span></div>'
          + '<div>Exposure Kept: <strong class="' + (st.passesMinExposure ? "pos" : "neg") + '">' + (st.remainingExposureRatio * 100).toFixed(1) + '%</strong> (' + st.remainingQty + ' AVGO)</div>'
          + '<div>Favorable P&L: <strong class="pos">' + fmtSigned(st.favorablePnl) + '</strong></div>'
          + '<div>Pin-Risk P&L: <strong class="' + (st.pinRiskPnl >= 0 ? "pos" : "neg") + '">' + fmtSigned(st.pinRiskPnl) + '</strong></div>'
          + '<div>Immediate Cost: <strong>' + fmtUsd(st.immediateCostUsd) + '</strong></div>'
          + (extra.length ? '<div class="muted" style="margin-top:4px;">' + extra.join("<br/>") + '</div>' : '')
          + '</div>'
          + (st.blockingReason ? '<div class="xs neg" style="border-top:1px solid var(--border);padding-top:6px;">Blocked: ' + st.blockingReason + '</div>' : '')
          + (c.isBlend && !dec.blendHasMeasurableAdvantage && st.eligible ? '<div class="xs muted" style="border-top:1px solid var(--border);padding-top:6px;">Pure choice already meets constraints with no measurable Blend advantage.</div>' : '')
          + '</div>';
      }).join("");

      // SVG Chart
      $("pinRiskChartWrap").innerHTML = renderSvgChart(dec);

      // 6-Scenario Table
      const hRows = dec.strategies.hold.scenarios;
      const tRows = dec.strategies.trim.scenarios;
      const cRows = dec.strategies.cover.scenarios;
      const bRows = dec.strategies.blend?.scenarios || [];
      $("scenarioTbody").innerHTML = hRows.map((hr, idx) => {
        const trR = tRows[idx], cr = cRows[idx], br = bRows[idx];
        const rowCls = hr.id === "pin_risk" ? "highlight-pin" : (hr.id === "touch_and_revert" ? "highlight-touch" : "");
        const fmtCell = (r) => !r ? "—" : '<span class="' + (r.combinedPnl >= 0 ? "pos" : "neg") + '">' + fmtSigned(r.combinedPnl) + '</span>'
          + (r.coverNetMusdc !== 0 ? '<div class="xs muted">perp ' + fmtSigned(r.perpNetUsd, 3) + ' / mUSDC ' + fmtSigned(r.coverNetMusdc, 3) + '</div>' : '');
        return '<tr class="' + rowCls + '">'
          + '<td><strong>' + hr.label + '</strong>' + (hr.intradayTouchPrice ? '<div class="xs warn-txt">Intraday spike $' + hr.intradayTouchPrice.toFixed(2) + ' → settles $' + hr.price.toFixed(2) + '</div>' : '') + '</td>'
          + '<td class="mono">$' + hr.price.toFixed(2) + '</td>'
          + '<td>' + (hr.coverTriggers ? '<span class="badge pass">YES ($1/sh)</span>' : '<span class="badge fail">$0 PAYOUT</span>') + '</td>'
          + '<td class="mono">' + fmtCell(hr) + '</td>'
          + '<td class="mono">' + fmtCell(trR) + '</td>'
          + '<td class="mono">' + fmtCell(cr) + '</td>'
          + '<td class="mono">' + fmtCell(br) + '</td>'
          + '</tr>';
      }).join("");

      const d = dec.disclosures || {};
      $("disclosuresBox").innerHTML =
        "<strong>Honest Risk & Unit Disclosures:</strong> "
        + d.unitModel + " · " + d.scenarioBoundNote + " · " + d.liquidationNote + " · " + d.feeNote;

      renderCurve(data.selectedMarket || data.executionMarket, dec.baseline.coverDirection);
    }

    function renderCurve(mkt, dir) {
      const curve = dir === "usdcToNo" ? mkt?.curveNo : mkt?.curveYes;
      const tbody = $("curveTbody");
      if (!curve || !curve.tradable) {
        tbody.innerHTML = '<tr><td colspan="7" class="warn-txt">Market unavailable for live quote (' + (curve?.reason || mkt?.liveStatus || "closed") + '). Switch to AVGO Practice Market.</td></tr>';
        $("poolStatsLine").textContent = "";
        return;
      }
      tbody.innerHTML = curve.quotes.map((q) =>
        '<tr class="mono">'
        + '<td>' + q.amountInUi.toFixed(2) + '</td>'
        + '<td>' + q.outUi.toFixed(4) + '</td>'
        + '<td>' + q.minOutputUi.toFixed(4) + '</td>'
        + '<td>$' + (q.pricePerShare ?? 0).toFixed(4) + '</td>'
        + '<td>$' + (q.maxPricePerShare ?? 0).toFixed(4) + '</td>'
        + '<td>' + q.feeUi.toFixed(4) + '</td>'
        + '<td>' + (q.priceImpactBps != null ? q.priceImpactBps + ' bps' : '—') + '</td>'
        + '</tr>'
      ).join("");
      $("poolStatsLine").textContent =
        "Pool: " + mkt.name + " (" + mkt.marketPda.slice(0, 8) + "…) · YES $" + mkt.spotPriceYes.toFixed(4)
        + " / NO $" + mkt.spotPriceNo.toFixed(4) + " · L_eff " + mkt.lEffUi + " · Time left " + Math.round(mkt.secondsLeft / 3600) + "h";
    }

    // ---- WEBCRYPTO ED25519 DEVNET BURNER WALLET ----
    async function rpcDevnet(method, params) {
      const r = await fetch("/api/rpc/devnet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      const j = await r.json();
      if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
      return j.result;
    }

    async function loadOrCreateBurner(forceNew = false) {
      const KEY = "clearline_devnet_burner_jwk_v1";
      let privKey, pubKey, pubBytes;
      if (!forceNew && localStorage.getItem(KEY)) {
        try {
          const saved = JSON.parse(localStorage.getItem(KEY));
          privKey = await crypto.subtle.importKey("jwk", saved.privJwk, { name: "Ed25519" }, true, ["sign"]);
          pubBytes = b64ToBytes(saved.pubB64);
          burner = { privKey, pubBytes, pubkey: encodeBase58(pubBytes) };
          $("burnerPub").textContent = burner.pubkey.slice(0, 8) + "…" + burner.pubkey.slice(-6);
          $("burnerPub").title = burner.pubkey;
          return burner;
        } catch {}
      }
      const kp = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
      const privJwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
      pubBytes = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
      localStorage.setItem(KEY, JSON.stringify({ privJwk, pubB64: bytesToB64(pubBytes) }));
      burner = { privKey: kp.privateKey, pubBytes, pubkey: encodeBase58(pubBytes) };
      $("burnerPub").textContent = burner.pubkey.slice(0, 8) + "…" + burner.pubkey.slice(-6);
      $("burnerPub").title = burner.pubkey;
      logExec("Generated local WebCrypto Ed25519 Devnet burner: " + burner.pubkey);
      return burner;
    }

    async function refreshBalances() {
      if (!burner) await loadOrCreateBurner();
      try {
        const [bal, toks] = await Promise.all([
          rpcDevnet("getBalance", [burner.pubkey, { commitment: "confirmed" }]),
          rpcDevnet("getTokenAccountsByOwner", [burner.pubkey, { mint: MANIFEST.collateralMint }, { encoding: "jsonParsed", commitment: "confirmed" }]),
        ]);
        const sol = (Number(bal?.value || 0) / 1e9).toFixed(5);
        const musdcRaw = (toks?.value || []).reduce((a, t) => a + Number(t.account?.data?.parsed?.info?.tokenAmount?.amount || 0), 0);
        $("burnerSol").textContent = sol + " SOL";
        $("burnerMusdc").textContent = (musdcRaw / 1e6).toFixed(2);
      } catch (err) {
        logExec("Balance refresh error: " + (err.message || err));
      }
    }

    async function fundBurner() {
      if (!burner) await loadOrCreateBurner();
      const btn = $("btnFundBurner");
      btn.disabled = true;
      btn.textContent = "Funding Devnet Burner...";
      try {
        logExec("Requesting Devnet mUSDC faucet + micro-SOL gas check for " + burner.pubkey + "...");
        const r = await fetch("/api/faucet", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ wallet: burner.pubkey }),
        });
        const j = await r.json();
        if (!r.ok || !j.ok) {
          logExec("Faucet returned HTTP " + r.status + ": " + (j.error || "failed") + (j.retryAfterSeconds ? " (retry in " + j.retryAfterSeconds + "s)" : ""));
          $("execReceiptWrap").innerHTML = '<div class="notice warn"><strong>Faucet Notice (HTTP ' + escHtml(r.status) + '):</strong> ' + escHtml(j.error || "Rate-limited") + ' — You can retry shortly or inspect verified historical receipts on <a href="/proof">/proof</a>.</div>';
          return;
        }
        const srcNote = j.source === "clearline_devnet_practice_reserve"
          ? " (ClearLine Devnet Practice Reserve — upstream PREDICT faucet hit 24h cap)"
          : j.source === "already_funded"
            ? " (Burner already funded on Devnet; 0 new tokens sent)"
            : " (PREDICT Devnet Faucet)";
        logExec("Faucet OK" + srcNote + ": +" + j.musdc.amount + " mUSDC (sig: " + (j.musdc.signature || "none") + "). Reserve/Gas: " + JSON.stringify(j.gasDrip));
        $("execReceiptWrap").innerHTML = '<div class="notice ok"><strong>Burner Status on Solana Devnet' + escHtml(srcNote) + ':</strong> '
          + (j.musdc.amount > 0 ? '+' + escHtml(j.musdc.amount) + ' mUSDC' : 'Existing ' + escHtml(j.musdc.existingBalanceUi ?? 0) + ' mUSDC ready')
          + (j.gasDrip?.sent && j.gasDrip.sol > 0 ? ' + ' + escHtml(j.gasDrip.sol) + ' SOL micro-gas' : '')
          + '. Wait ~2s for finality, then click Preview & Verify.</div>';
        setTimeout(refreshBalances, 2500);
      } catch (err) {
        logExec("Faucet error: " + (err.message || err));
      } finally {
        btn.disabled = false;
        btn.textContent = "1. Fund Burner (1,000 mUSDC + Micro-SOL)";
      }
    }

    async function prepareSwap(mode) {
      if (!burner) await loadOrCreateBurner();
      pendingPrepared = null;
      $("preSignCardWrap").style.display = "none";
      const marketKey = $("execMarket").value;
      const direction = $("execDir").value;
      const amountInUsdc = Number($("execSpend").value || 2);
      const slippageBps = Number($("execSlip").value || 100);
      logExec("Preparing fresh " + mode + " GV1FMGHR::swap (" + direction + ", " + amountInUsdc + " mUSDC on " + marketKey + ")...");
      try {
        const r = await fetch("/api/swap/prepare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ signer: burner.pubkey, marketKey, direction, amountInUsdc, slippageBps, mode }),
        });
        const j = await r.json();
        if (!r.ok || !j.ok) {
          logExec("Prepare blocked: " + (j.error || ("HTTP " + r.status)));
          $("execReceiptWrap").innerHTML = '<div class="notice err">' + escHtml(j.error || "Prepare failed") + '</div>';
          return;
        }
        const msgBytes = b64ToBytes(j.messageBase64);
        const localMkt = LIVE_MARKETS?.[marketKey];
        if (!localMkt?.marketPda) throw new Error("Unknown local market selection: " + marketKey);
        const expectedMarketPda = localMkt.marketPda;
        const expectedDirByte = direction === "usdcToNo" ? 1 : 0;
        const expectedAmountRaw = Math.round(amountInUsdc * 1e6);
        const quotedOutRaw = Math.floor(Number(j.quote?.outRaw || 0));
        if (quotedOutRaw <= 0) throw new Error("Invalid quote outRaw");
        const localExpectedMinOut = mode === "test_6007"
          ? quotedOutRaw * 2
          : Math.floor((quotedOutRaw * (10000 - slippageBps)) / 10000);
        const allowedAtaOwners = [burner.pubkey, "4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph", localMkt.authority].filter(Boolean);
        const allowedAtaMints = [MANIFEST.collateralMint, localMkt.yesMint, localMkt.noMint].filter(Boolean);
        const verified = verifySwapMessageLocal(msgBytes, {
          signer: burner.pubkey,
          market: expectedMarketPda,
          collateralMint: MANIFEST.collateralMint,
          dirByte: expectedDirByte,
          amountInRaw: expectedAmountRaw,
          minOutputRaw: localExpectedMinOut,
          allowedAtaOwners,
          allowedAtaMints,
          mode,
        });
        pendingPrepared = { data: j, msgBytes, preparedAtMs: Date.now(), mode };
        const c = j.preSignCard;
        $("preSignCardWrap").style.display = "block";
        $("preSignCardWrap").innerHTML =
          '<div class="presign-box">'
          + '<div style="display:flex;justify-content:space-between;align-items:center;"><strong>PRE-SIGN VERIFICATION CARD (' + escHtml(mode === "test_6007" ? "DELIBERATE 6007 REJECTION TEST" : "LIVE DEVNET SWAP") + ')</strong><span class="badge pass">✓ LOCAL BYTES VERIFIED</span></div>'
          + '<div class="presign-grid">'
          + '<div>Cluster: <strong>' + escHtml(c.cluster) + '</strong></div>'
          + '<div>Program: <strong>' + escHtml(c.programId.slice(0, 10)) + '…</strong></div>'
          + '<div>Market: <strong>' + escHtml(c.marketName) + '</strong></div>'
          + '<div>Market PDA: <strong>' + escHtml(expectedMarketPda.slice(0, 10)) + '…</strong></div>'
          + '<div>Direction: <strong>' + escHtml(direction) + ' (' + escHtml(c.tokenSide) + ')</strong></div>'
          + '<div>Max Spend: <strong>' + escHtml((expectedAmountRaw / 1e6).toFixed(4)) + ' mUSDC</strong></div>'
          + '<div>Expected Out: <strong>' + escHtml((quotedOutRaw / 1e6).toFixed(4)) + ' ' + escHtml(c.tokenSide) + '</strong></div>'
          + '<div>Min Out (6007 Cap): <strong class="' + (mode === "test_6007" ? "warn-txt" : "pos") + '">' + escHtml((localExpectedMinOut / 1e6).toFixed(4)) + ' ' + escHtml(c.tokenSide) + '</strong></div>'
          + '<div>Price/Share: <strong>$' + escHtml((c.pricePerShare ?? 0).toFixed(4)) + '</strong></div>'
          + '<div>Max Cap: <strong>$' + escHtml((localExpectedMinOut > 0 ? expectedAmountRaw / localExpectedMinOut : 0).toFixed(4)) + '</strong></div>'
          + '</div>'
          + '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;">'
          + '<button class="btn ' + (mode === "test_6007" ? "warn" : "primary") + '" id="btnConfirmSign" type="button">' + escHtml(mode === "test_6007" ? "Confirm & Broadcast 6007 Test (skipPreflight)" : "Confirm & Sign Devnet Swap") + '</button>'
          + '<button class="btn danger" id="btnCancelSign" type="button">Cancel / Discard Quote</button>'
          + '</div></div>';

        $("btnConfirmSign").onclick = () => executePreparedSwap();
        $("btnCancelSign").onclick = () => {
          pendingPrepared = null;
          $("preSignCardWrap").style.display = "none";
          logExec("User cancelled signing. Quote discarded; 0 transactions sent.");
          $("execReceiptWrap").innerHTML = '<div class="notice">Cancelled cleanly before signing. Zero Devnet transactions broadcast.</div>';
        };
        logExec("Local message byte check PASSED: market=" + verified.market.slice(0, 8) + "… amountIn=" + verified.amountInRaw + " minOut=" + verified.minOutputRaw);
      } catch (err) {
        logExec("Local verification/prepare error: " + (err.message || err));
        $("execReceiptWrap").innerHTML = '<div class="notice err">' + (err.message || err) + '</div>';
      }
    }

    async function executePreparedSwap() {
      if (!pendingPrepared || !burner) return;
      const ageSec = (Date.now() - pendingPrepared.preparedAtMs) / 1000;
      if (ageSec > 45) {
        logExec("Quote expired (" + ageSec.toFixed(0) + "s > 45s TTL). Re-prepare for fresh blockhash & accrual.");
        $("execReceiptWrap").innerHTML = '<div class="notice warn">Quote expired (' + ageSec.toFixed(0) + 's old). Click Preview & Verify again for a fresh quote & blockhash.</div>';
        return;
      }
      const btn = $("btnConfirmSign");
      const origLabel = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Signing & Broadcasting...";
      try {
        const sigBuf = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, burner.privKey, pendingPrepared.msgBytes));
        const wire = new Uint8Array(1 + 64 + pendingPrepared.msgBytes.length);
        wire[0] = 1; // 1 signature
        wire.set(sigBuf, 1);
        wire.set(pendingPrepared.msgBytes, 65);
        const skipPreflight = pendingPrepared.mode === "test_6007";
        logExec("Signed locally with WebCrypto Ed25519. Broadcasting to Solana Devnet (skipPreflight=" + skipPreflight + ")...");
        const txSig = await rpcDevnet("sendTransaction", [bytesToB64(wire), { encoding: "base64", skipPreflight, preflightCommitment: "confirmed" }]);
        logExec("Broadcast TX: " + txSig + " — polling confirmation...");

        let txInfo = null;
        for (let i = 0; i < 25; i++) {
          await new Promise((r) => setTimeout(r, 1200));
          const st = await rpcDevnet("getSignatureStatuses", [[txSig], { searchTransactionHistory: true }]);
          const status = st?.value?.[0];
          if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) {
            txInfo = await rpcDevnet("getTransaction", [txSig, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
            break;
          }
        }
        const link = '<a href="https://solscan.io/tx/' + encodeURIComponent(txSig) + '?cluster=devnet" target="_blank" class="mono">' + escHtml(txSig.slice(0, 16)) + '…</a>';
        if (!txInfo || !txInfo.meta) {
          logExec("UNCONFIRMED / PENDING: RPC did not return confirmed transaction metadata within 30s for " + txSig);
          $("execReceiptWrap").innerHTML = '<div class="notice warn"><strong>Unconfirmed / Pending Receipt:</strong> ' + link + '<br/><span class="mono xs">Confirmed transaction metadata was not returned within 30s. Check Solscan before retrying.</span></div>';
        } else if (pendingPrepared.mode === "test_6007") {
          const errStr = JSON.stringify(txInfo.meta.err);
          const customCode = Array.isArray(txInfo.meta.err?.InstructionError) ? txInfo.meta.err.InstructionError[1]?.Custom : null;
          const ok6007 = customCode === 6007;
          const pre = {}, post = {};
          for (const b of txInfo.meta.preTokenBalances || []) if (b.owner === burner.pubkey) pre[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
          for (const b of txInfo.meta.postTokenBalances || []) if (b.owner === burner.pubkey) post[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
          const zeroDelta = [...new Set([...Object.keys(pre), ...Object.keys(post)])].every((m) => (post[m] ?? 0n) === (pre[m] ?? 0n));
          logExec("On-chain 6007 test confirmed: err=" + errStr + " zeroDelta=" + zeroDelta);
          $("execReceiptWrap").innerHTML = '<div class="notice ' + (ok6007 && zeroDelta ? "ok" : "warn") + '"><strong>' + (ok6007 && zeroDelta ? "On-Chain 6007 Rejection Verified:" : "Unexpected 6007 Test Outcome:") + '</strong> ' + link + '<br/><span class="mono xs">Slot ' + escHtml(txInfo.slot) + ' · meta.err = ' + escHtml(errStr) + ' · zeroTokenDelta=' + escHtml(zeroDelta) + '</span></div>';
        } else if (txInfo.meta.err) {
          logExec("TX failed on-chain: " + JSON.stringify(txInfo.meta.err));
          $("execReceiptWrap").innerHTML = '<div class="notice err">Transaction failed on-chain: ' + link + ' · ' + escHtml(JSON.stringify(txInfo.meta.err)) + '</div>';
        } else {
          // Compute exact token delta for burner
          const pre = {}, post = {};
          for (const b of txInfo.meta.preTokenBalances || []) if (b.owner === burner.pubkey) pre[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
          for (const b of txInfo.meta.postTokenBalances || []) if (b.owner === burner.pubkey) post[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
          const nonZeroMints = [...new Set([...Object.keys(pre), ...Object.keys(post)])].filter((m) => (post[m] ?? 0n) !== (pre[m] ?? 0n));
          const deltas = nonZeroMints.map((m) => {
            const d = Number((post[m] ?? 0n) - (pre[m] ?? 0n)) / 1e6;
            const lbl = m === MANIFEST.collateralMint ? "mUSDC" : "Outcome Shares";
            return (d >= 0 ? "+" : "") + d.toFixed(6) + " " + lbl;
          }).join(" · ");
          logExec("CONFIRMED Devnet Swap! TX=" + txSig + " · Slot=" + txInfo.slot + " · Deltas: " + (deltas || "none"));
          $("execReceiptWrap").innerHTML = '<div class="notice ' + (nonZeroMints.length > 0 ? "ok" : "warn") + '"><strong>' + (nonZeroMints.length > 0 ? "CONFIRMED Live Devnet Swap!" : "Confirmed (verify token deltas on Solscan):") + '</strong> ' + link + '<br/><span class="mono xs">Slot ' + escHtml(txInfo.slot) + ' · Actual On-Chain Delta: ' + escHtml(deltas || "no non-zero delta parsed") + '</span></div>';
        }
        $("preSignCardWrap").style.display = "none";
        pendingPrepared = null;
        refreshBalances();
      } catch (err) {
        logExec("Broadcast error: " + (err.message || err));
        $("execReceiptWrap").innerHTML = '<div class="notice err">Broadcast error: ' + escHtml(err.message || err) + '</div>';
      } finally {
        btn.disabled = false;
        btn.textContent = origLabel;
      }
    }

    // Event bindings
    initPresetWallets();
    syncInputsFromUrlOrData(currentData);
    renderAll(currentData);
    loadOrCreateBurner().then(refreshBalances);

    $("btnEvaluate").onclick = () => runEvaluate();
    $("chkStress").onchange = () => {
      $("stressInputs").style.display = $("chkStress").checked ? "inline-flex" : "none";
      $("inMaxLoss").value = "";
      runEvaluate();
    };
    $("presetLoose").onclick = () => {
      const h = currentData?.decision?.strategies?.hold?.worstCaseLossUsd || 1;
      $("inMaxLoss").value = (h * 1.5).toFixed(4);
      $("inMinExp").value = "50";
      runEvaluate();
    };
    $("presetBlend").onclick = () => {
      const h = currentData?.decision?.strategies?.hold?.worstCaseLossUsd || 0.45;
      $("inMaxLoss").value = (h * 0.51).toFixed(4);
      $("inMinExp").value = "60";
      runEvaluate();
    };
    $("presetUltra").onclick = () => {
      const h = currentData?.decision?.strategies?.hold?.worstCaseLossUsd || 0.45;
      $("inMaxLoss").value = Math.max(0.01, h * 0.1).toFixed(4);
      $("inMinExp").value = "80";
      runEvaluate();
    };
    $("btnCopyUrl").onclick = async () => {
      const u = location.origin + "/?" + buildQueryParams().toString();
      await navigator.clipboard?.writeText(u).catch(() => {});
      $("btnCopyUrl").textContent = "Copied URL ✓";
      setTimeout(() => ($("btnCopyUrl").textContent = "Copy Shareable Case URL"), 1800);
    };
    $("btnDownloadJson").onclick = () => {
      const blob = new Blob([JSON.stringify(currentData, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "clearline-avgo-decision.json";
      a.click();
    };
    $("btnFundBurner").onclick = fundBurner;
    $("btnRefreshBal").onclick = refreshBalances;
    $("btnNewBurner").onclick = () => loadOrCreateBurner(true).then(refreshBalances);
    $("btnPrepareNormal").onclick = () => prepareSwap("normal");
    $("btnPrepare6007").onclick = () => prepareSwap("test_6007");
  </script>
</body>
</html>`;
}

export function renderProofPage(manifest, liveCheck) {
  const mkts = liveCheck?.markets || {};
  const lc = manifest.shortLifecycle;
  const ctrl = manifest.timelockController;

  const marketRows = Object.values(mkts)
    .map((m) => `
      <tr>
        <td><strong>${esc(m.role)}</strong><div class="xs muted">${esc(m.name)}</div></td>
        <td class="mono xs"><a href="${solscanAddr(m.marketPda)}" target="_blank">${esc(shortAddr(m.marketPda))}</a></td>
        <td><span class="badge ${m.tradable ? "pass" : m.resolved ? "info" : "warn"}">${esc(m.liveStatus)}</span></td>
        <td class="mono xs nowrap">${esc(m.endIso)}<div class="muted">${m.secondsLeft > 0 ? Math.round(m.secondsLeft / 3600) + "h left" : "closed"}</div></td>
        <td class="mono xs nowrap">YES $${(m.spotPriceYes ?? 0).toFixed(4)}<div class="muted">L_eff ${m.lEffUi ?? 0}</div></td>
        <td class="mono xs nowrap">${m.createSignature ? `<a href="${solscanTx(m.createSignature)}" target="_blank">${esc(shortAddr(m.createSignature))}</a>` : "—"}</td>
      </tr>
    `)
    .join("");

  const receiptRows = [];
  if (manifest.markets?.avgoEarnings?.createSignature) {
    receiptRows.push({
      step: "Create & Seed AVGO Earnings Market (200 mUSDC)",
      label: "deployer_seed",
      signer: manifest.markets.avgoEarnings.authority,
      sig: manifest.markets.avgoEarnings.createSignature,
      proof: `PDA ${shortAddr(manifest.markets.avgoEarnings.marketPda)} · Cutoff Dec 9 20:55 UTC (Pending)`,
    });
  }
  if (manifest.markets?.avgoPractice?.createSignature) {
    receiptRows.push({
      step: "Create & Seed AVGO Practice Market (350 mUSDC)",
      label: "deployer_seed",
      signer: manifest.markets.avgoPractice.authority,
      sig: manifest.markets.avgoPractice.createSignature,
      proof: `PDA ${shortAddr(manifest.markets.avgoPractice.marketPda)} · Open past Dec 15 judging (Dec 20 UTC)`,
    });
  }
  if (lc?.receipts) {
    const r = lc.receipts;
    receiptRows.push({
      step: "Short Lifecycle — Allowed Swap (5 mUSDC → YES)",
      label: r.allowedSwap.label,
      signer: r.allowedSwap.signer,
      sig: r.allowedSwap.signature,
      proof: `Slot ${r.allowedSwap.slot} · Actual YES +${(Number(r.allowedSwap.actualOutRaw) / 1e6).toFixed(6)} >= minOut ${(Number(r.allowedSwap.minOutputRaw) / 1e6).toFixed(6)}`,
    });
    receiptRows.push({
      step: "Short Lifecycle — Native On-Chain 6007 Rejection",
      label: r.rejected6007Swap.label,
      signer: r.rejected6007Swap.signer,
      sig: r.rejected6007Swap.signature,
      proof: `Slot ${r.rejected6007Swap.slot} · meta.err=${JSON.stringify(r.rejected6007Swap.metaErr)} · allTokenDeltasZero=${r.rejected6007Swap.allTokenDeltasZero}`,
    });
    receiptRows.push({
      step: "Short Lifecycle — QA Opposite-Side Coverage (5 mUSDC → NO)",
      label: r.qaOppositeCoverageSwap.label,
      signer: r.qaOppositeCoverageSwap.signer,
      sig: r.qaOppositeCoverageSwap.signature,
      proof: `Slot ${r.qaOppositeCoverageSwap.slot} · Internal QA dual-side coverage prior to observation`,
    });
    receiptRows.push({
      step: "Short Lifecycle — Resolve from Committed Phoenix 1m Candle",
      label: r.resolveMarket.label,
      signer: r.resolveMarket.signer,
      sig: r.resolveMarket.signature,
      proof: `Slot ${r.resolveMarket.slot} · markClose=$${lc.resolutionRule.observedCandle?.markClose} (isFinal=${lc.resolutionRule.observedCandle?.isFinal}) → winner=${r.resolveMarket.winningSide.toUpperCase()}`,
    });
    receiptRows.push({
      step: "Short Lifecycle — Claim Winnings (+mUSDC Verified)",
      label: r.claimWinnings.label,
      signer: r.claimWinnings.signer,
      sig: r.claimWinnings.signature,
      proof: `Slot ${r.claimWinnings.slot} · Verified mUSDC Delta = +${Number(r.claimWinnings.musdcGainUi).toFixed(6)} mUSDC`,
    });
  }
  if (manifest.browserE2e?.receipts) {
    const b = manifest.browserE2e.receipts;
    receiptRows.push({
      step: "Clean Browser Burner — Practice Market Live Swap (2 mUSDC → NO)",
      label: b.livePracticeSwap.label,
      signer: b.livePracticeSwap.signer,
      sig: b.livePracticeSwap.signature,
      proof: `Slot ${b.livePracticeSwap.slot} · Local WebCrypto Ed25519 sign · Actual +${b.livePracticeSwap.actualNoOutUi} NO shares`,
    });
    receiptRows.push({
      step: "Clean Browser Burner — UI 6007 Rejection Test",
      label: b.liveBrowser6007.label,
      signer: b.liveBrowser6007.signer,
      sig: b.liveBrowser6007.signature,
      proof: `meta.err=${JSON.stringify(b.liveBrowser6007.metaErr)} · Token delta = 0`,
    });
  }
  if (ctrl?.receipts) {
    for (const item of ctrl.receipts) {
      receiptRows.push({
        step: `Gate 2 Timelock Controller — ${item.step}`,
        label: item.label || "controller_devnet_proof",
        signer: item.signer || "—",
        sig: item.signature,
        proof: item.proof || "",
      });
    }
  }

  const earningsRule = manifest.markets?.avgoEarnings?.resolutionContract;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>ClearLine — Live RPC Proof & On-Chain Receipts</title>
  <style>${SHARED_CSS}</style>
</head>
<body>
  <div class="wrap">
    <header class="top">
      <div class="brand">
        <div class="logo">CL</div>
        <div>
          <h1>ClearLine — Proof & Independent Verification</h1>
          <div class="sub">Live Solana Devnet RPC checks + Machine-readable receipts + Honest disclosures</div>
        </div>
      </div>
      <nav class="tabs">
        <a href="/">Decision Desk</a>
        <a href="/proof" class="active">Proof & Receipts</a>
        <a href="/api/proof.json" target="_blank">Download proof.json</a>
        <a href="${esc(manifest.repoUrl)}" target="_blank">GitHub Repo</a>
      </nav>
    </header>

    <section class="card">
      <h2>Deployment & Program Identity</h2>
      <div class="kpi-row">
        <div class="kpi"><div class="k">Cluster</div><div class="v">Solana Devnet</div></div>
        <div class="kpi"><div class="k">PREDICT Program</div><div class="v xs"><a href="${solscanAddr(manifest.programId)}" target="_blank">${esc(shortAddr(manifest.programId))}</a></div></div>
        <div class="kpi"><div class="k">mUSDC Mint</div><div class="v xs"><a href="${solscanAddr(manifest.collateralMint)}" target="_blank">${esc(shortAddr(manifest.collateralMint))}</a></div></div>
        <div class="kpi"><div class="k">Devnet RPC Slot</div><div class="v">${esc(liveCheck?.devnetSlot ?? "—")}</div></div>
        <div class="kpi"><div class="k">Git Commit SHA</div><div class="v xs">${esc((manifest.commitSha || "").slice(0, 12) || "uncommitted")}</div></div>
      </div>
    </section>

    <section class="card">
      <h2>Live RPC-Checked Market Roles (3+ Roles)</h2>
      <div class="xs muted" style="margin-bottom:10px;">
        Read directly from Solana Devnet RPC via <span class="mono">getMultipleAccounts</span> and decoded with <span class="mono">decodeMarketAccount</span> on every request.
      </div>
      <div style="overflow-x:auto;">
        <table>
          <thead>
            <tr><th>Role & Name</th><th>Market PDA</th><th>Live Status</th><th>Trading Cutoff (UTC)</th><th>Spot / L_eff</th><th>Create TX</th></tr>
          </thead>
          <tbody>${marketRows || '<tr><td colspan="6" class="muted">No markets configured yet.</td></tr>'}</tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <h2>Verified Solana Devnet Transaction Receipts</h2>
      <div class="xs muted" style="margin-bottom:10px;">
        Internal QA / deployer seed transactions are explicitly separated from external user tests. Every signature below links to Solscan Devnet and is checked by <span class="mono">npm run verify:submission</span>.
      </div>
      <div style="overflow-x:auto;">
        <table>
          <thead>
            <tr><th>Step</th><th>Label</th><th>Signer</th><th>Solscan Devnet TX</th><th>Verified On-Chain Proof</th></tr>
          </thead>
          <tbody>
            ${receiptRows.map((r) => `
              <tr>
                <td><strong>${esc(r.step)}</strong></td>
                <td><span class="badge ${r.label.includes("6007") ? "warn" : "info"}">${esc(r.label)}</span></td>
                <td class="mono xs nowrap"><a href="${solscanAddr(r.signer)}" target="_blank">${esc(shortAddr(r.signer))}</a></td>
                <td class="mono xs nowrap"><a href="${solscanTx(r.sig)}" target="_blank">${esc(shortAddr(r.sig))}</a></td>
                <td class="mono xs">${esc(r.proof)}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <h2>AVGO Earnings Resolution Contract (Deterministic Candle Spec)</h2>
      <pre class="log-box" style="max-height:320px;">${esc(JSON.stringify(earningsRule || {}, null, 2))}</pre>
    </section>

    ${ctrl?.programId ? `
    <section class="card" style="border-color:rgba(16,185,129,0.45);">
      <h2>Gate 2 — On-Chain 2-PDA Timelock & Exact-Candle Controller (<span class="mono">clearline_timelock</span>)</h2>
      <div class="kpi-row" style="margin-bottom:10px;">
        <div class="kpi"><div class="k">Controller Program ID</div><div class="v xs"><a href="${solscanAddr(ctrl.programId)}" target="_blank">${esc(shortAddr(ctrl.programId))}</a></div></div>
        <div class="kpi"><div class="k">Locked Market PDA</div><div class="v xs"><a href="${solscanAddr(ctrl.lockedMarket.marketPda)}" target="_blank">${esc(shortAddr(ctrl.lockedMarket.marketPda))}</a></div></div>
        <div class="kpi"><div class="k">0-Byte Authority PDA</div><div class="v xs"><a href="${solscanAddr(ctrl.lockedMarket.marketAuthorityPda)}" target="_blank">${esc(shortAddr(ctrl.lockedMarket.marketAuthorityPda))}</a></div></div>
        <div class="kpi"><div class="k">Timelock Gap</div><div class="v">${esc(ctrl.lockedMarket.gapSeconds)}s</div></div>
        <div class="kpi"><div class="k">Measured Init Rent</div><div class="v">${esc((ctrl.lockedMarket.measuredInitNetLamports / 1e9).toFixed(5))} SOL</div></div>
      </div>
      <div class="notice ok small" style="margin-bottom:0;">
        <strong>Trust & Upgrade Authority Disclosure:</strong> ${esc(ctrl.upgradeAuthorityDisclosure)}
      </div>
    </section>
    ` : ""}

    <section class="card">
      <h2>Honest Disclosures & Verification Command</h2>
      <div class="notice">
        <div class="small"><strong>Cost & Data Integrity:</strong> ${esc(manifest.disclosures?.costBudget)}</div>
        <div class="small" style="margin-top:4px;"><strong>Units:</strong> ${esc(manifest.disclosures?.unitSeparation)}</div>
        <div class="small" style="margin-top:4px;"><strong>QA Labeling:</strong> ${esc(manifest.disclosures?.internalQaVsExternal)}</div>
        <div class="small" style="margin-top:4px;"><strong>Liquidation Boundary:</strong> ${esc(manifest.disclosures?.liquidationBoundary)}</div>
      </div>
      <div class="mono xs" style="background:#050911;padding:10px;border-radius:8px;border:1px solid var(--border);">
        npm run verify:submission -- --url "${esc(manifest.deploymentUrl)}" --manifest proof/submission.json
      </div>
    </section>
  </div>
</body>
</html>`;
}
