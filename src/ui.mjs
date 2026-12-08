/**
 * ClearLine Web UI Renderer (Zero external CDN deps, fast edge SSR + interactive client JS).
 * Renders:
 *   - `/`      : Dual-Mode Decision & Execution Desk
 *                  Mode 1: SOL Mainnet 5-Strike Live USDC Ladder (Phoenix Mainnet x PREDICT Mainnet EPjFWdd5…)
 *                  Mode 2: AVGO Q4 Earnings Catalyst + Zero-Wallet Devnet WebCrypto Ed25519 Burner
 *   - `/proof` : Live RPC-Verified Proof (Mainnet 5-Strike SOL + Devnet AVGO + 2-PDA Timelock Controller)
 *   - `404`    : Styled HTML 404 fallback for browser navigation
 */

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function solscanTx(sig, cluster = "devnet") {
  const qs = cluster === "mainnet-beta" ? "" : "?cluster=devnet";
  return `https://solscan.io/tx/${encodeURIComponent(sig)}${qs}`;
}

function solscanAddr(addr, cluster = "devnet") {
  const qs = cluster === "mainnet-beta" ? "" : "?cluster=devnet";
  return `https://solscan.io/account/${encodeURIComponent(addr)}${qs}`;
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
.wrap { max-width: 1280px; margin: 0 auto; padding: 18px 20px 60px; }
header.top {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
  gap: 12px; padding-bottom: 14px; border-bottom: 1px solid var(--border); margin-bottom: 16px;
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
.mode-bar {
  display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 16px;
  padding: 10px 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--panel);
  align-items: center; justify-content: space-between;
}
.mode-tabs { display: flex; flex-wrap: wrap; gap: 8px; }
.mode-btn {
  padding: 9px 14px; border-radius: 9px; border: 1px solid var(--border);
  background: var(--panel2); color: var(--text); font-size: 12.5px; font-weight: 700;
  cursor: pointer; display: inline-flex; align-items: center; gap: 8px;
}
.mode-btn.active-main { background: rgba(16,185,129,0.18); border-color: #10b981; color: #6ee7b7; }
.mode-btn.active-dev { background: rgba(245,158,11,0.18); border-color: #f59e0b; color: #fde68a; }
nav.tabs { display: flex; gap: 8px; flex-wrap: wrap; }
nav.tabs a, .btn {
  display: inline-flex; align-items: center; gap: 6px; padding: 7px 13px; border-radius: 8px;
  border: 1px solid var(--border); background: var(--panel2); color: var(--text);
  font-size: 12.5px; font-weight: 600; cursor: pointer; text-decoration: none;
}
nav.tabs a.active, .btn.primary {
  background: var(--accent); color: #04130e; border-color: #34d399;
}
.btn.blue { background: rgba(56,189,248,0.16); color: #7dd3fc; border-color: rgba(56,189,248,0.5); }
.btn.warn { background: var(--amber-dim); color: #fbbf24; border-color: rgba(245,158,11,0.5); }
.btn.danger { background: var(--red-dim); color: #fca5a5; border-color: rgba(239,68,68,0.5); }
.btn.ghost { background: transparent; color: var(--muted); }
.btn.tiny { padding: 3px 7px; font-size: 11px; border-radius: 6px; }
.btn:disabled { opacity: 0.4; cursor: not-allowed; }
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
.kpi-row { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 10px; }
.kpi {
  background: var(--panel2); border: 1px solid var(--border); border-radius: 9px;
  padding: 8px 11px; min-width: 130px; flex: 1;
}
.kpi .k { font-size: 10.5px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
.kpi .v { font-size: 13px; font-weight: 700; font-family: var(--mono); margin-top: 2px; overflow-wrap: anywhere; }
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
th, td { text-align: left; padding: 8px 8px; border-bottom: 1px solid var(--border); }
th { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; background: rgba(255,255,255,0.02); }
table.compact { font-size: 11.5px; }
table.compact th, table.compact td { padding: 6px 5px; white-space: nowrap; }
tr.highlight-pin { background: rgba(239,68,68,0.08); }
tr.highlight-touch { background: rgba(245,158,11,0.08); }
tr.highlight-best { background: rgba(16,185,129,0.10); }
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

export function renderNotFoundPage(pathname) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <link rel="icon" href="/favicon.ico" type="image/svg+xml" />
  <title>404 — ClearLine</title>
  <style>${SHARED_CSS}</style>
</head>
<body>
  <div class="wrap" style="max-width:680px;padding-top:60px;">
    <section class="card">
      <span class="badge fail">HTTP 404</span>
      <h1 style="margin:10px 0 8px;">Route Not Found</h1>
      <p class="muted">The path <span class="mono">${esc(pathname)}</span> does not exist on ClearLine.</p>
      <div style="display:flex;gap:10px;margin-top:16px;">
        <a class="btn primary" href="/">Back to Decision Desk</a>
        <a class="btn" href="/proof">View Proof &amp; Receipts</a>
      </div>
    </section>
  </div>
</body>
</html>`;
}

export function renderDeskPage(manifest, initialPayload, liveDevnetMarkets, liveMainnetPools) {
  const safeInitial = JSON.stringify(initialPayload || {}).replace(/</g, "\\u003c");
  const safeDevnetMarkets = JSON.stringify(liveDevnetMarkets || {}).replace(/</g, "\\u003c");
  const safeMainnetPools = JSON.stringify(liveMainnetPools || []).replace(/</g, "\\u003c");
  const safeManifest = JSON.stringify({
    programId: manifest.programId,
    collateralMint: manifest.collateralMint,
    mainnetCollateralMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    commitSha: manifest.commitSha,
    repoUrl: manifest.repoUrl,
    sampleWallets: manifest.sampleWallets,
  }).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <link rel="icon" href="/favicon.ico" type="image/svg+xml" />
  <title>ClearLine — Dual-Mode Pre-Trade Catalyst Decision &amp; PREDICT pm-AMM Execution</title>
  <style>${SHARED_CSS}</style>
</head>
<body>
  <div class="wrap">
    <header class="top">
      <div class="brand">
        <div class="logo">CL</div>
        <div>
          <h1>ClearLine <span class="muted" style="font-weight:400;font-size:13px;">Pre-Trade Catalyst Decision &amp; Execution Desk</span></h1>
          <div class="sub">Phoenix Perpetuals Mainnet (Read-Only) × PREDICT <span class="mono">pm-AMM</span> (<span class="mono">GV1FMGHR…</span>) · Unified Baseline Mark <span class="mono">S0</span></div>
        </div>
      </div>
      <div class="pills">
        <span class="pill green" id="headerClusterPill">Mainnet USD × Mainnet USDC</span>
        <nav class="tabs">
          <a href="/" class="active">Decision Desk</a>
          <a href="/proof">Proof &amp; Receipts</a>
          <a href="/api/proof.json" target="_blank">proof.json</a>
        </nav>
      </div>
    </header>

    <!-- DUAL-MODE SWITCHER -->
    <div class="mode-bar">
      <div class="mode-tabs">
        <button class="mode-btn" id="btnModeSol" type="button">
          <span>Mode 1: SOL Mainnet 5-Strike Ladder</span>
          <span class="badge pass">REAL USDC (EPjFWdd5…)</span>
        </button>
        <button class="mode-btn" id="btnModeAvgo" type="button">
          <span>Mode 2: AVGO Earnings (Dec 9 AMC)</span>
          <span class="badge warn">DEVNET ZERO-WALLET BURNER</span>
        </button>
      </div>
      <div class="xs muted" id="modeHint">Live Phoenix Mainnet SOL Perp × 5 Live PREDICT Mainnet USDC Pools ($50–$70, Dec 15)</div>
    </div>

    <!-- ROW 1: LIVE PHOENIX POSITION & RISK CONSTRAINTS -->
    <section class="card">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px;">
        <h2 style="margin:0;" id="sec1Title">1. Live Phoenix Mainnet Position &amp; Risk Limits</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn ghost" id="btnCopyUrl" type="button">Copy Shareable Case URL</button>
          <button class="btn ghost" id="btnDownloadJson" type="button">Download Case JSON</button>
        </div>
      </div>
      <div id="copyFallbackWrap" style="display:none;margin-bottom:10px;"></div>

      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;" id="presetWallets"></div>

      <div class="form-row">
        <div class="field" style="flex:2;min-width:250px;">
          <label>Phoenix Trader Wallet (Mainnet Read-Only)</label>
          <input id="inWallet" type="text" placeholder="Solana pubkey on Phoenix..." />
        </div>
        <div class="field" style="width:86px;">
          <label>Subacct</label>
          <input id="inSub" type="text" placeholder="auto" />
        </div>
        <div class="field" style="width:130px;">
          <label>Max Loss ($ grid)</label>
          <input id="inMaxLoss" type="number" step="0.01" min="0.01" />
        </div>
        <div class="field" style="width:120px;">
          <label>Min Exposure (%)</label>
          <input id="inMinExp" type="number" step="0.5" min="0" max="100" value="60" />
        </div>
        <div class="field" style="width:105px;">
          <label>Slippage (bps)</label>
          <input id="inSlippage" type="number" step="25" min="10" max="2000" value="100" />
        </div>
        <div class="field" style="width:190px;">
          <label id="inMarketLabel">Mainnet Strike Pool</label>
          <select id="inMarket"></select>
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
          <select id="inStressSide" class="xs"><option value="LONG">LONG</option><option value="SHORT">SHORT</option></select>
          <input id="inStressQty" type="number" value="0.5" min="0.01" max="500" step="0.1" style="width:76px;padding:4px 6px;font-size:12px;" />
          <span class="xs muted" id="stressAssetLabel">SOL</span>
        </span>
      </div>

      <div id="positionModeBanner" style="margin-top:10px;"></div>
      <div class="kpi-row" id="positionKpis"></div>
      <div class="xs muted mono" id="snapshotMeta" style="margin-top:8px;"></div>
    </section>

    <!-- ROW 2: VERDICT & 4-WAY STRATEGY COMPARISON -->
    <div id="verdictContainer"></div>
    <div class="grid-4" id="strategyCards" style="margin-bottom:16px;"></div>

    <!-- ROW 2B: MAINNET 5-STRIKE SOL LADDER COMPARISON (SOL MODE ONLY) -->
    <section class="card" id="ladderSection" style="display:none;border-color:rgba(16,185,129,0.4);">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
        <h2 style="margin:0;">1B. Live Solana Mainnet 5-Strike SOL Ladder (<span class="mono">EPjFWdd5… USDC</span> · Dec 15 20:00 UTC)</h2>
        <span class="badge pass" id="ladderHeaderBadge">OPTIMAL STRIKE AUTO-SELECTED</span>
      </div>
      <div class="xs muted" style="margin-bottom:10px;">
        All 5 official PREDICT Mainnet pools batch-read via <span class="mono">getMultipleAccounts</span>. ClearLine picks the single best strike under your risk limits and shows exactly why the other 4 pools were rejected or ranked lower (live Mainnet vault depth impact vs Pin-Risk Cliff).
      </div>
      <div style="overflow-x:auto;">
        <table>
          <thead>
            <tr>
              <th>Strike (&gt; Rule)</th>
              <th>Pool PDA</th>
              <th>Spot YES / NO</th>
              <th>Vault / L_eff</th>
              <th>Verdict</th>
              <th>Decision Diagnosis (Selected vs Rejected)</th>
              <th>Inspect</th>
            </tr>
          </thead>
          <tbody id="ladderTbody"></tbody>
        </table>
      </div>
      <div class="notice warn xs" style="margin-top:10px;margin-bottom:0;" id="ladderSettlementDisclosure"></div>
    </section>

    <!-- ROW 3: PIN-RISK CLIFF SVG CHART + 6-SCENARIO TABLE -->
    <section class="card" id="scenariosSection">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
        <h2 style="margin:0;">2. Pin-Risk Cliff &amp; Unified Baseline-Mark (<span class="mono">S0</span>) Scenario P&amp;L</h2>
        <span class="xs muted" id="scenarioUnitLabel"></span>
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
              <th id="thCoverCol">Cover (Perp + USDC)</th>
              <th id="thBlendCol">Blend (Perp + USDC)</th>
            </tr>
          </thead>
          <tbody id="scenarioTbody"></tbody>
        </table>
      </div>
      <div class="notice warn" style="margin-top:12px;margin-bottom:0;" id="disclosuresBox"></div>
    </section>

    <!-- ROW 4: PM-AMM 3-SIZE CURVE + CLUSTER-ISOLATED EXECUTION PANEL -->
    <div class="grid-2">
      <section class="card">
        <h2 id="sec3Title">3. Live PREDICT <span class="mono">pm-AMM</span> Execution Curve</h2>
        <div class="xs muted" style="margin-bottom:10px;">
          Accrual-aware <span class="mono">quoteSwap</span> (<span class="mono">L_eff = L_0·√(T−t)</span>, 2% USDC fee included).
          Official helper returns <span class="mono">avgPrice = out/in</span>; ClearLine reports all-in <span class="mono">price/share = in/out</span> and on-chain cap <span class="mono">in/min_output</span> enforced by <span class="mono">SlippageExceeded (6007)</span>.
        </div>
        <div style="overflow-x:auto;">
          <table class="compact">
            <thead>
              <tr>
                <th id="thSpendCol">Spend</th>
                <th>Out</th>
                <th>Min Out</th>
                <th>Px/Sh</th>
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

      <section class="card" id="execCard" style="border-color:rgba(16,185,129,0.45);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
          <h2 style="margin:0;" id="execCardTitle">4. Live Execution</h2>
          <span class="badge pass" id="execClusterBadge">MAINNET USDC</span>
        </div>
        <div id="earningsClosedBanner"></div>
        <div class="xs muted" id="execSubtitle" style="margin-bottom:10px;"></div>

        <!-- MAINNET WALLET BAR (SOL MODE) -->
        <div id="mainnetWalletPanel" style="display:none;">
          <div class="kpi-row" style="margin-top:0;margin-bottom:10px;">
            <div class="kpi">
              <div class="k">Connected Mainnet Wallet</div>
              <div class="v small" id="mnWalletPub">Not connected (Dry-run ready)</div>
            </div>
            <div class="kpi">
              <div class="k">Mainnet SOL</div>
              <div class="v" id="mnWalletSol">—</div>
            </div>
            <div class="kpi">
              <div class="k">Spendable USDC (ATA)</div>
              <div class="v" id="mnWalletUsdc">—</div>
            </div>
          </div>
          <div id="mnBalanceNote" style="margin-bottom:8px;"></div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
            <button class="btn primary" id="btnConnectWallet" type="button">Connect Phantom / Solflare (Mainnet)</button>
            <button class="btn ghost" id="btnRefreshMnBal" type="button" style="display:none;">Refresh Mainnet Balances</button>
            <button class="btn ghost" id="btnSwitchToDevnetSandbox" type="button">No Mainnet USDC? Try Free Devnet Burner →</button>
          </div>
        </div>

        <!-- DEVNET BURNER BAR (AVGO MODE) -->
        <div id="devnetBurnerPanel" style="display:none;">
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
            <button class="btn primary" id="btnFundBurner" type="button">1. Fund Devnet Burner (mUSDC + Micro-SOL)</button>
            <button class="btn ghost" id="btnRefreshBal" type="button">Refresh Balances</button>
            <button class="btn ghost" id="btnNewBurner" type="button">New Burner</button>
          </div>
        </div>

        <div id="execSyncBanner"></div>

        <div class="form-row">
          <div class="field" style="flex:1;min-width:170px;">
            <label id="execMarketLabel">Execution Market</label>
            <select id="execMarket"></select>
          </div>
          <div class="field" style="width:112px;">
            <label>Direction</label>
            <select id="execDir">
              <option value="usdcToYes">Buy YES</option>
              <option value="usdcToNo">Buy NO</option>
            </select>
          </div>
          <div class="field" style="width:108px;">
            <label id="execSpendLabel">Spend (USDC)</label>
            <input id="execSpend" type="number" step="0.01" min="0.01" max="200" value="0.5" />
          </div>
          <div class="field" style="width:92px;">
            <label>Slip (bps)</label>
            <input id="execSlip" type="number" step="25" min="10" max="2000" value="100" />
          </div>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;">
          <button class="btn primary" id="btnPrepareNormal" type="button">2. Preview &amp; Verify Pre-Sign Card</button>
          <button class="btn warn" id="btnPrepare6007" type="button">Test On-Chain 6007 Rejection</button>
        </div>

        <div id="preSignCardWrap" style="display:none;"></div>
        <div id="execReceiptWrap" style="margin-top:10px;"></div>
        <div class="log-box" id="execLog">Ready. All quotes &amp; transaction bytes are verified locally against exact cluster mint &amp; pool PDA before signing.</div>
      </section>
    </div>
  </div>

  <script type="module">
    const INITIAL_PAYLOAD = ${safeInitial};
    let DEVNET_MARKETS = ${safeDevnetMarkets};
    let MAINNET_POOLS = ${safeMainnetPools};
    const MANIFEST = ${safeManifest};

    const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    const B58_MAP = (() => {
      const m = new Int16Array(128).fill(-1);
      for (let i = 0; i < B58.length; i++) m[B58.charCodeAt(i)] = i;
      return m;
    })();
    const PM_AMM_ID = MANIFEST.programId;
    const SYSTEM_PROG_ID = "11111111111111111111111111111111";
    const TOKEN_PROG_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
    const ATA_PROG_ID = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
    const COMPUTE_PROG_ID = "ComputeBudget111111111111111111111111111111";
    const PROTOCOL_DAO_ID = "4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph";
    const SWAP_DISC = [248, 198, 158, 145, 225, 117, 135, 200];
    const ALLOW_PROGS = new Set([COMPUTE_PROG_ID, ATA_PROG_ID, PM_AMM_ID]);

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

    function decodeBase58(str) {
      if (typeof str !== "string" || !str.length) throw new Error("Invalid base58");
      let zeros = 0;
      while (zeros < str.length && str[zeros] === "1") zeros++;
      if (zeros === str.length) return new Uint8Array(zeros);
      const bytes = [];
      for (let i = zeros; i < str.length; i++) {
        const c = str.charCodeAt(i);
        const val = c < 128 ? B58_MAP[c] : -1;
        if (val < 0) throw new Error("Invalid base58 char");
        let carry = val;
        for (let j = 0; j < bytes.length; j++) {
          carry += bytes[j] * 58;
          bytes[j] = carry & 0xff;
          carry >>= 8;
        }
        while (carry > 0) { bytes.push(carry & 0xff); carry >>= 8; }
      }
      const out = new Uint8Array(zeros + bytes.length);
      for (let i = 0; i < bytes.length; i++) out[zeros + i] = bytes[bytes.length - 1 - i];
      return out;
    }

    function isValidSolanaPubkey(str) {
      if (typeof str !== "string" || str.length < 32 || str.length > 44) return false;
      try {
        const raw = decodeBase58(str);
        return raw.length === 32 && encodeBase58(raw) === str;
      } catch {
        return false;
      }
    }

    function bytesEqual(a, b) {
      if (!a || !b || a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
      return true;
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
      let val = 0, shift = 0, cnt = 0;
      while (true) {
        if (pos >= bytes.length || cnt >= 3) throw new Error("Truncated compact-u16");
        const b = bytes[pos++];
        val |= (b & 0x7f) << shift;
        if ((b & 0x80) === 0) break;
        shift += 7;
        cnt++;
      }
      return [val, pos];
    }

    function escHtml(s) {
      return String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    }

    // Independent local raw-byte Solana Legacy Message verifier (ZERO trust in prepare response accounts:
    // checks writable/readonly header flags, requires ATA CreateIdempotent ixs for all canonical ATAs before swap,
    // and binds all 12 swap accounts directly against trusted local market metadata + ATA instructions!)
    function verifySwapMessageLocal(messageBytes, expected) {
      if (!(messageBytes instanceof Uint8Array) || messageBytes.length < 36) throw new Error("Transaction message too short");
      let pos = 0;
      const reqSigs = messageBytes[pos++];
      if ((reqSigs & 0x80) !== 0) throw new Error("Versioned v0 transactions not supported");
      const roSigned = messageBytes[pos++];
      const roUnsigned = messageBytes[pos++];
      if (reqSigs !== 1) throw new Error("Expected 1 signer");
      if (roSigned !== 0) throw new Error("Fee payer must be writable signer");
      let nKeys;
      [nKeys, pos] = readCompactU16(messageBytes, pos);
      if (roUnsigned > nKeys - reqSigs) throw new Error("Invalid readonly-unsigned count in header");
      const writableUnsignedEnd = nKeys - roUnsigned;
      const isWritableIndex = (idx) => idx === 0 || (idx >= reqSigs && idx < writableUnsignedEnd);
      if (pos + nKeys * 32 + 32 > messageBytes.length) throw new Error("Truncated account keys or blockhash");
      const keys = [];
      for (let i = 0; i < nKeys; i++) {
        keys.push(encodeBase58(messageBytes.subarray(pos, pos + 32)));
        pos += 32;
      }
      if (keys[0] !== expected.signer) throw new Error("Fee payer mismatch in tx message");
      pos += 32; // blockhash
      let nIxs;
      [nIxs, pos] = readCompactU16(messageBytes, pos);
      if (nIxs < 1 || nIxs > 7) throw new Error("Unexpected instruction count: " + nIxs);
      let found = null;
      let swapCount = 0;
      let cbCount = 0;
      let ataCount = 0;
      const verifiedAtaByOwnerMint = new Map();
      for (let i = 0; i < nIxs; i++) {
        const progIdx = messageBytes[pos++];
        if (progIdx >= keys.length) throw new Error("Program index out of bounds");
        const prog = keys[progIdx];
        if (!ALLOW_PROGS.has(prog)) throw new Error("Blocked non-allowlisted program: " + prog);
        let aLen, dLen;
        [aLen, pos] = readCompactU16(messageBytes, pos);
        if (pos + aLen > messageBytes.length) throw new Error("Truncated ix accounts");
        const aIdx = Array.from(messageBytes.subarray(pos, pos + aLen));
        for (const idx of aIdx) if (idx >= keys.length) throw new Error("Account index out of bounds");
        pos += aLen;
        [dLen, pos] = readCompactU16(messageBytes, pos);
        if (pos + dLen > messageBytes.length) throw new Error("Truncated ix data");
        const data = messageBytes.subarray(pos, pos + dLen);
        pos += dLen;
        if (prog === COMPUTE_PROG_ID) {
          cbCount++;
          if (cbCount > 1 || aIdx.length !== 0 || data.length !== 5 || data[0] !== 2) throw new Error("Unexpected ComputeBudget ix");
          const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
          const units = dv.getUint32(1, true);
          if (units === 0 || units > 1400000) throw new Error("ComputeBudget units out of range");
        } else if (prog === ATA_PROG_ID) {
          if (swapCount > 0) throw new Error("ATA instructions must precede pm-AMM swap");
          ataCount++;
          if (ataCount > 5 || data.length !== 1 || data[0] !== 1 || aIdx.length !== 6 || aIdx[0] !== 0) throw new Error("Unexpected ATA instruction");
          if (!isWritableIndex(aIdx[1])) throw new Error("ATA target account must be writable");
          if (keys[aIdx[4]] !== SYSTEM_PROG_ID || keys[aIdx[5]] !== TOKEN_PROG_ID) throw new Error("Invalid ATA System/Token program");
          const ataAddr = keys[aIdx[1]];
          const ataOwner = keys[aIdx[2]];
          const ataMint = keys[aIdx[3]];
          if (expected.allowedAtaOwners && !expected.allowedAtaOwners.includes(ataOwner)) {
            throw new Error("Blocked ATA creation for unexpected owner: " + ataOwner);
          }
          if (expected.allowedAtaMints && !expected.allowedAtaMints.includes(ataMint)) {
            throw new Error("Blocked ATA creation for unexpected mint: " + ataMint);
          }
          verifiedAtaByOwnerMint.set(ataOwner + "|" + ataMint, ataAddr);
        } else if (prog === PM_AMM_ID) {
          swapCount++;
          if (swapCount > 1) throw new Error("Multiple pm-AMM instructions blocked");
          if (data.length !== 25 || aIdx.length !== 12 || aIdx[0] !== 0) throw new Error("Invalid pm-AMM ix shape");
          for (let k = 0; k < 8; k++) if (data[k] !== SWAP_DISC[k]) throw new Error("Not pm-AMM swap disc");
          const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
          const dirByte = data[8];
          if (dirByte !== 0 && dirByte !== 1) throw new Error("Disallowed swap direction byte");
          const amt = BigInt(dv.getUint32(9, true)) | (BigInt(dv.getUint32(13, true)) << 32n);
          const minO = BigInt(dv.getUint32(17, true)) | (BigInt(dv.getUint32(21, true)) << 32n);
          if (amt < 10000n || amt > 200000000n) throw new Error("Swap amount out of bounds");
          const accts = {
            signer: keys[aIdx[0]],
            market: keys[aIdx[1]],
            collateralMint: keys[aIdx[2]],
            yesMint: keys[aIdx[3]],
            noMint: keys[aIdx[4]],
            vault: keys[aIdx[5]],
            userCollateral: keys[aIdx[6]],
            userYes: keys[aIdx[7]],
            userNo: keys[aIdx[8]],
            daoUsdc: keys[aIdx[9]],
            creatorUsdc: keys[aIdx[10]],
            tokenProgram: keys[aIdx[11]],
          };
          if (accts.tokenProgram !== TOKEN_PROG_ID) throw new Error("Invalid swap tokenProgram");
          for (const slot of [0, 1, 3, 4, 5, 6, 7, 8, 9]) {
            if (!isWritableIndex(aIdx[slot])) throw new Error("Swap account slot " + slot + " must be writable");
          }
          const creatorPlaceholder = accts.creatorUsdc === PM_AMM_ID;
          if (!creatorPlaceholder && !isWritableIndex(aIdx[10])) throw new Error("creatorUsdc must be writable");
          if (creatorPlaceholder && isWritableIndex(aIdx[10])) throw new Error("creatorUsdc placeholder must be readonly");
          if (isWritableIndex(aIdx[2]) || isWritableIndex(aIdx[11])) throw new Error("collateralMint and tokenProgram must be readonly");
          found = { market: accts.market, collateralMint: accts.collateralMint, dirByte, amountInRaw: amt.toString(), minOutputRaw: minO.toString(), accounts: accts };
        }
      }
      if (pos !== messageBytes.length) throw new Error("Trailing unexpected bytes in tx message");
      if (!found || swapCount !== 1) throw new Error("Expected exactly 1 GV1FMGHR::swap instruction");
      if (found.market !== expected.market) throw new Error("Market PDA mismatch vs local selection");
      if (found.collateralMint !== expected.collateralMint) throw new Error("Collateral mint mismatch");
      if (!expected.yesMint || found.accounts.yesMint !== expected.yesMint) throw new Error("YES mint mismatch in swap ix");
      if (!expected.noMint || found.accounts.noMint !== expected.noMint) throw new Error("NO mint mismatch in swap ix");
      if (!expected.vault || found.accounts.vault !== expected.vault) throw new Error("Vault account mismatch in swap ix");
      if (!expected.authority) throw new Error("Missing trusted pool authority");

      // Bind every swap ATA account directly to the ATokenGPvbd::CreateIdempotent instructions in the SAME tx
      // (Solana's ATA program enforces canonical PDA derivation on-chain before GV1FMGHR::swap runs — zero trust in prepare JSON!)
      const reqUserCol = verifiedAtaByOwnerMint.get(expected.signer + "|" + expected.collateralMint);
      const reqUserYes = verifiedAtaByOwnerMint.get(expected.signer + "|" + expected.yesMint);
      const reqUserNo = verifiedAtaByOwnerMint.get(expected.signer + "|" + expected.noMint);
      const reqDaoUsdc = verifiedAtaByOwnerMint.get(PROTOCOL_DAO_ID + "|" + expected.collateralMint);
      if (!reqUserCol || found.accounts.userCollateral !== reqUserCol) throw new Error("userCollateral not bound to canonical ATA ix");
      if (!reqUserYes || found.accounts.userYes !== reqUserYes) throw new Error("userYes not bound to canonical ATA ix");
      if (!reqUserNo || found.accounts.userNo !== reqUserNo) throw new Error("userNo not bound to canonical ATA ix");
      if (!reqDaoUsdc || found.accounts.daoUsdc !== reqDaoUsdc) throw new Error("daoUsdc not bound to canonical ATA ix");
      if (expected.signer === expected.authority) {
        if (found.accounts.creatorUsdc !== PM_AMM_ID) throw new Error("creatorUsdc must be PM_AMM_ID when signer is authority");
      } else {
        const reqCreatorUsdc = verifiedAtaByOwnerMint.get(expected.authority + "|" + expected.collateralMint);
        if (!reqCreatorUsdc || found.accounts.creatorUsdc !== reqCreatorUsdc) throw new Error("creatorUsdc not bound to canonical authority ATA ix");
      }

      if (found.dirByte !== expected.dirByte) throw new Error("Direction mismatch vs local selection");
      if (found.amountInRaw !== String(expected.amountInRaw)) throw new Error("amountInRaw mismatch vs local input");
      if (BigInt(found.minOutputRaw) <= 0n) throw new Error("minOutputRaw must be positive");
      if (found.minOutputRaw !== String(expected.minOutputRaw)) throw new Error("minOutputRaw mismatch");
      return found;
    }

    // Post-sign verification: ensures wallet returned an exact valid signature over the EXACT approved messageBytes
    async function verifySignedWireLocal(wireBytes, expectedMsgBytes, expectedSignerPubkey) {
      if (!(wireBytes instanceof Uint8Array) || wireBytes.length < 1 + 64 + 36) {
        throw new Error("Signed wire transaction is malformed or truncated");
      }
      const [sigCount, posAfter] = readCompactU16(wireBytes, 0);
      if (sigCount !== 1) throw new Error("Expected 1 signature on signed wire tx, got " + sigCount);
      const sigBytes = wireBytes.subarray(posAfter, posAfter + 64);
      const signedMsg = wireBytes.subarray(posAfter + 64);
      if (!sigBytes.some((b) => b !== 0)) throw new Error("Wallet returned an empty (all-zero) signature");
      if (!bytesEqual(signedMsg, expectedMsgBytes)) {
        throw new Error("BLOCKED: Wallet altered transaction message bytes during signing!");
      }
      if (crypto?.subtle?.importKey && crypto?.subtle?.verify) {
        const pubBytes = decodeBase58(expectedSignerPubkey);
        if (pubBytes.length !== 32) throw new Error("Invalid 32-byte signer public key");
        const pubKey = await crypto.subtle.importKey("raw", pubBytes, { name: "Ed25519" }, false, ["verify"]);
        const valid = await crypto.subtle.verify("Ed25519", pubKey, sigBytes, signedMsg);
        if (!valid) throw new Error("BLOCKED: Cryptographic Ed25519 signature verification failed!");
      }
      return true;
    }

    // Legacy Transaction-compatible shim for injected Phantom/Solflare fallback (NO .version property!)
    function buildLegacyTxShim(msgBytes, signerPubkeyStr, blockhashStr) {
      const pkBytes = decodeBase58(signerPubkeyStr);
      const feePayerObj = {
        toBase58: () => signerPubkeyStr,
        toString: () => signerPubkeyStr,
        toBytes: () => new Uint8Array(pkBytes),
        toBuffer: () => new Uint8Array(pkBytes),
        equals: (other) => {
          const s = typeof other?.toBase58 === "function" ? other.toBase58() : String(other || "");
          return s === signerPubkeyStr;
        },
      };
      const tx = {
        feePayer: feePayerObj,
        recentBlockhash: blockhashStr,
        signatures: [{ publicKey: feePayerObj, signature: null }],
        serializeMessage() {
          return new Uint8Array(msgBytes);
        },
        compileMessage() {
          return { serialize: () => new Uint8Array(msgBytes) };
        },
        addSignature(pubkey, sig) {
          const sigArr = new Uint8Array(sig);
          if (sigArr.length !== 64) throw new Error("Invalid 64-byte signature");
          const pkStr = typeof pubkey?.toBase58 === "function" ? pubkey.toBase58() : String(pubkey || "");
          if (pkStr && pkStr !== signerPubkeyStr) throw new Error("Unexpected signer pubkey in addSignature");
          tx.signatures[0].signature = sigArr;
        },
        serialize(cfg = {}) {
          const s0 = tx.signatures?.[0];
          const rawSig = s0 instanceof Uint8Array ? s0 : (s0?.signature ? new Uint8Array(s0.signature) : null);
          if (!rawSig || rawSig.length !== 64) {
            if (cfg && cfg.requireAllSignatures === false) {
              const out = new Uint8Array(1 + 64 + msgBytes.length);
              out[0] = 1;
              out.set(msgBytes, 65);
              return out;
            }
            throw new Error("Transaction is missing required signature");
          }
          const out = new Uint8Array(1 + 64 + msgBytes.length);
          out[0] = 1;
          out.set(rawSig, 1);
          out.set(msgBytes, 65);
          return out;
        },
      };
      return tx;
    }

    const $ = (id) => document.getElementById(id);
    const fmtUsd = (n, d = 4) => (n == null || !Number.isFinite(Number(n))) ? "—" : (Number(n) < 0 ? "-$" + Math.abs(Number(n)).toFixed(d) : "$" + Number(n).toFixed(d));
    const fmtSigned = (n, d = 4) => (n == null || !Number.isFinite(Number(n))) ? "—" : (Number(n) >= 0 ? "+$" + Number(n).toFixed(d) : "-$" + Math.abs(Number(n)).toFixed(d));
    const logExec = (msg) => {
      const el = $("execLog");
      const ts = new Date().toISOString().slice(11, 19);
      el.textContent = "[" + ts + "] " + msg + "\\n" + el.textContent;
    };

    let currentAsset = (INITIAL_PAYLOAD?.asset === "AVGO" || new URLSearchParams(location.search).get("asset")?.toUpperCase() === "AVGO" || ["earnings","practice"].includes(new URLSearchParams(location.search).get("market"))) ? "AVGO" : "SOL";
    let currentData = INITIAL_PAYLOAD?.error ? null : INITIAL_PAYLOAD;
    let currentFundingUsd = Number(new URLSearchParams(location.search).get("funding") || INITIAL_PAYLOAD?.decision?.constraints?.fundingAssumptionUsd || 0) || 0;
    let lastEvaluatedQueryString = INITIAL_PAYLOAD?.error ? null : (location.search.replace(/^\\?/, "") || null);
    let evalRequestSeq = 0;
    let evalAbortController = null;
    let execFormVersion = 0;
    let prepareSeq = 0;
    let simulateSeq = 0;
    let inFlightPrepareCount = 0;
    let lastReceiptWasSimulation = false;
    let quoteIdCounter = 0;
    let isExecutingSwap = false;
    let burner = null;
    let connectedMainnetWallet = null; // { kind, wallet?, account?, provider?, pubkey, name, cleanup? }
    let pendingPrepared = null;

    function currentCluster() {
      return currentAsset === "SOL" ? "mainnet-beta" : "devnet";
    }

    async function ensureClusterMarketsLoaded(asset) {
      const needDevnet = asset === "AVGO" && (!DEVNET_MARKETS || !DEVNET_MARKETS.practice);
      const needMainnet = asset === "SOL" && (!Array.isArray(MAINNET_POOLS) || MAINNET_POOLS.length === 0);
      if (!needDevnet && !needMainnet) return;
      try {
        const r = await fetch("/api/markets");
        if (!r.ok) return;
        const j = await r.json();
        if (j?.markets && Object.keys(j.markets).length) DEVNET_MARKETS = j.markets;
        if (Array.isArray(j?.mainnetSolLadder?.pools) && j.mainnetSolLadder.pools.length) {
          MAINNET_POOLS = j.mainnetSolLadder.pools;
        }
      } catch {}
    }

    function clearPendingQuote(reason = null) {
      simulateSeq++;
      if (pendingPrepared) {
        pendingPrepared = null;
        $("preSignCardWrap").style.display = "none";
        $("preSignCardWrap").innerHTML = "";
        if (reason) logExec("Cleared pending quote: " + reason);
      }
    }

    function bumpExecForm(reason = null) {
      execFormVersion++;
      prepareSeq++;
      simulateSeq++;
      clearPendingQuote(reason);
      if (lastReceiptWasSimulation && $("execReceiptWrap")) {
        $("execReceiptWrap").innerHTML = "";
        lastReceiptWasSimulation = false;
      }
      if ($("btnPrepareNormal")) $("btnPrepareNormal").disabled = false;
      if ($("btnPrepare6007")) $("btnPrepare6007").disabled = false;
    }

    // Single shared predicate so Manual Override banner and Quote-Drift signing lock can NEVER disagree
    function isMatchingRecommendedExecOrder(data, cluster, selectedExecVal, direction, amountInUsdc, slippageBps) {
      const rec = data?.decision?.recommendedStrategy;
      if (!rec || !(rec.coverSpendMusdc > 0)) return false;
      const v = data?.decision?.verdict;
      if (v !== "COVER" && v !== "TRIM_AND_COVER_BLEND") return false;
      const recExecVal = cluster === "mainnet-beta"
        ? (data?.executionMarket?.marketPda || data?.selectedMarket?.marketPda)
        : (data?.earningsClosedRedirect ? "practice" : (data?.executionMarket?.key || data?.selectedMarket?.key));
      if (!recExecVal || selectedExecVal !== recExecVal) return false;
      if (direction !== data?.decision?.baseline?.coverDirection) return false;
      const recSlip = Number(data?.decision?.constraints?.slippageBps ?? slippageBps);
      if (Number(slippageBps) !== recSlip) return false;
      const recSpend = Number(Math.min(200, Math.max(0.01, Number(rec.coverSpendMusdc))).toFixed(4));
      return Math.abs(Number(amountInUsdc) - recSpend) <= 1e-6;
    }

    function setExportEnabled(enabled) {
      $("btnDownloadJson").disabled = !enabled;
      $("btnCopyUrl").disabled = !enabled;
    }

    function renderErrorState(message, meta = {}) {
      currentData = null;
      lastEvaluatedQueryString = null;
      setExportEnabled(false);
      bumpExecForm("evaluation error");
      $("positionModeBanner").innerHTML = "";
      $("positionKpis").innerHTML = "";
      $("snapshotMeta").textContent = "";
      $("strategyCards").innerHTML = "";
      $("ladderSection").style.display = "none";
      $("scenariosSection").style.display = "none";
      $("pinRiskChartWrap").innerHTML = "";
      $("scenarioTbody").innerHTML = "";
      $("curveTbody").innerHTML = '<tr><td colspan="7" class="muted">Cleared — fix evaluation error above to load live curve.</td></tr>';
      $("poolStatsLine").textContent = "";
      $("execSyncBanner").innerHTML = "";
      $("earningsClosedBanner").innerHTML = "";
      const retryNote = meta.retryAfterSeconds ? " · Retry after ~" + escHtml(meta.retryAfterSeconds) + "s" : "";
      const ageNote = meta.lastSnapshotAgeSeconds != null ? " · Previous snapshot age: " + escHtml(meta.lastSnapshotAgeSeconds) + "s (cleared to prevent stale export)" : "";
      const statusBadge = meta.status ? '<span class="badge fail">HTTP ' + escHtml(meta.status) + '</span> ' : '<span class="badge fail">ERROR</span> ';
      $("verdictContainer").innerHTML =
        '<div class="verdict-box none">'
        + '<div>' + statusBadge + '<strong>Evaluation Halted (Export Locked)</strong></div>'
        + '<div class="small" style="margin-top:6px;">' + escHtml(message) + retryNote + ageNote + '</div>'
        + '</div>';
    }

    function populateMarketDropdowns() {
      const inMkt = $("inMarket");
      const execMkt = $("execMarket");
      if (currentAsset === "SOL") {
        $("btnModeSol").className = "mode-btn active-main";
        $("btnModeAvgo").className = "mode-btn";
        $("headerClusterPill").className = "pill green";
        $("headerClusterPill").textContent = "Mainnet USD × Mainnet USDC";
        $("modeHint").textContent = "Live Phoenix Mainnet SOL Perp × 5 Live PREDICT Mainnet USDC Pools ($50–$70, Dec 15)";
        $("inMarketLabel").textContent = "Mainnet SOL Strike Pool";
        $("stressAssetLabel").textContent = "SOL";
        $("inStressQty").min = "0.01";
        $("inStressQty").step = "0.01";
        $("thCoverCol").textContent = "Cover (Perp + USDC)";
        $("thBlendCol").textContent = "Blend (Perp + USDC)";
        $("thSpendCol").textContent = "Spend (USDC)";
        $("sec3Title").innerHTML = '3. Live PREDICT <span class="mono">pm-AMM</span> Curve (Mainnet USDC)';
        $("execCardTitle").textContent = "4. Live Solana Mainnet Execution";
        $("execClusterBadge").className = "badge pass";
        $("execClusterBadge").textContent = "REAL MAINNET USDC";
        $("execSubtitle").innerHTML = 'Connect Phantom/Solflare to sign a real <span class="mono">EPjFWdd5… USDC</span> swap on PREDICT Mainnet (verified locally byte-for-byte before &amp; after signing), OR run a zero-wallet Mainnet RPC dry-run simulation (<span class="mono">sigVerify=false</span>).';
        $("mainnetWalletPanel").style.display = "block";
        $("devnetBurnerPanel").style.display = "none";
        $("execMarketLabel").textContent = "Mainnet SOL Pool (Dec 15)";
        $("execSpendLabel").textContent = "Spend (USDC)";
        $("execSpend").value = "0.5";
        $("btnPrepare6007").style.display = "none";

        inMkt.innerHTML = '<option value="auto">Auto Best Strike ($50–$70)</option>' +
          (MAINNET_POOLS || []).map((p) => '<option value="' + escHtml(p.key) + '">SOL &gt; $' + escHtml(p.strikeUsd) + ' (Dec 15 · ' + escHtml((p.spotPriceYes ?? 0).toFixed(2)) + ' YES)</option>').join("");
        execMkt.innerHTML = (MAINNET_POOLS || []).map((p) => {
          const vTxt = p.vaultUsdcUi != null ? (p.vaultUsdcUi + " USDC vault") : "vault n/a";
          return '<option value="' + escHtml(p.marketPda) + '">SOL &gt; $' + escHtml(p.strikeUsd) + ' (Dec 15 · ' + escHtml(vTxt) + ')</option>';
        }).join("");
      } else {
        $("btnModeSol").className = "mode-btn";
        $("btnModeAvgo").className = "mode-btn active-dev";
        $("headerClusterPill").className = "pill amber";
        $("headerClusterPill").textContent = "Mainnet Perp × Devnet mUSDC";
        $("modeHint").textContent = "Live Phoenix Mainnet AVGO Perp × Zero-Wallet Devnet WebCrypto Ed25519 Burner (Earnings + Practice)";
        $("inMarketLabel").textContent = "Quote Pool (Devnet)";
        $("stressAssetLabel").textContent = "AVGO";
        $("inStressQty").min = "0.001";
        $("inStressQty").step = "0.01";
        $("thCoverCol").textContent = "Cover (Perp + mUSDC)";
        $("thBlendCol").textContent = "Blend (Perp + mUSDC)";
        $("thSpendCol").textContent = "Spend (mUSDC)";
        $("sec3Title").innerHTML = '3. Live PREDICT <span class="mono">pm-AMM</span> Curve (Devnet mUSDC)';
        $("execCardTitle").textContent = "4. Live Solana Devnet Burner Execution";
        $("execClusterBadge").className = "badge warn";
        $("execClusterBadge").textContent = "DEVNET mUSDC ONLY";
        $("execSubtitle").innerHTML = 'Zero wallet extension needed. Browser generates a local WebCrypto <span class="mono">Ed25519</span> Devnet burner, verifies raw <span class="mono">GV1FMGHR::swap</span> bytes locally before &amp; after signing, and broadcasts directly to Solana Devnet.';
        $("mainnetWalletPanel").style.display = "none";
        $("devnetBurnerPanel").style.display = "block";
        $("execMarketLabel").textContent = "Execution Market (Devnet)";
        $("execSpendLabel").textContent = "Spend (mUSDC)";
        $("execSpend").value = "2";
        $("btnPrepare6007").style.display = "inline-flex";

        inMkt.innerHTML = '<option value="earnings">AVGO Earnings (Dec 9 AMC)</option><option value="practice">AVGO Practice (Open to Dec 20)</option>';
        execMkt.innerHTML = '<option value="practice">AVGO Practice Market (Open past Dec 15)</option><option value="earnings">AVGO Earnings Market (Cutoff Dec 9 AMC)</option>';
      }
    }

    function normalizeMarketSelectValue(rawMarket, rawStrike, asset) {
      if (asset === "SOL") {
        if (rawMarket && rawMarket !== "auto") {
          const hit = (MAINNET_POOLS || []).find((p) => p.key === rawMarket || p.marketPda === rawMarket);
          if (hit) return hit.key;
        }
        if (rawStrike != null && String(rawStrike).trim() !== "") {
          const kNum = Number(rawStrike);
          const hit = (MAINNET_POOLS || []).find((p) => p.strikeUsd === kNum);
          if (hit) return hit.key;
        }
        return "auto";
      }
      if (rawMarket === "practice" || rawMarket === "earnings") return rawMarket;
      return "earnings";
    }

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
      const wallet = sp.get("wallet") || data?.snapshots?.phoenixTrader?.wallet || "";
      $("inWallet").value = wallet;
      $("inSub").value = sp.get("sub") || "";
      if (data?.decision?.constraints?.maxAcceptableLossUsd != null) {
        $("inMaxLoss").value = data.decision.constraints.maxAcceptableLossUsd;
      } else if (sp.get("maxLoss")) {
        $("inMaxLoss").value = sp.get("maxLoss");
      }
      if (data?.decision?.constraints?.minExposureRatio != null) {
        $("inMinExp").value = String(Number((data.decision.constraints.minExposureRatio * 100).toFixed(4)));
      } else if (sp.get("minExp")) {
        const me = Number(sp.get("minExp"));
        if (Number.isFinite(me)) $("inMinExp").value = String(Number((me * 100).toFixed(4)));
      }
      if (data?.decision?.constraints?.slippageBps != null) {
        $("inSlippage").value = data.decision.constraints.slippageBps;
      } else if (sp.get("slippageBps")) {
        $("inSlippage").value = sp.get("slippageBps");
      }
      if (data?.decision?.constraints?.fundingAssumptionUsd != null) {
        currentFundingUsd = Number(data.decision.constraints.fundingAssumptionUsd) || 0;
      } else if (sp.get("funding")) {
        const f = Number(sp.get("funding"));
        if (Number.isFinite(f)) currentFundingUsd = f;
      }
      $("inMarket").value = normalizeMarketSelectValue(sp.get("market"), sp.get("strike"), currentAsset);
      if (sp.get("stressMode") === "1" || data?.positionMode === "HYPOTHETICAL_SIZE_STRESS_TEST") {
        $("chkStress").checked = true;
        $("stressInputs").style.display = "inline-flex";
        const resolvedSide = data?.decision?.trader?.side;
        if (resolvedSide === "LONG" || resolvedSide === "SHORT") {
          $("inStressSide").value = resolvedSide;
        } else if (sp.get("stressSide")) {
          $("inStressSide").value = sp.get("stressSide").toUpperCase();
        } else {
          $("inStressSide").value = currentAsset === "SOL" ? "LONG" : "SHORT";
        }
        const resolvedQty = data?.decision?.trader?.qtyBase;
        if (resolvedQty != null && resolvedQty > 0) {
          $("inStressQty").value = String(resolvedQty);
        } else if (sp.get("stressQty")) {
          $("inStressQty").value = sp.get("stressQty");
        }
      }
    }

    function buildQueryParams({ allowAutoWallet = false } = {}) {
      const sp = new URLSearchParams();
      sp.set("asset", currentAsset);
      const w = $("inWallet").value.trim();
      if (w) {
        if (!isValidSolanaPubkey(w)) throw new Error("Invalid Solana wallet address (must decode to 32 bytes).");
        sp.set("wallet", w);
      } else if (!allowAutoWallet) {
        throw new Error("Phoenix Trader Wallet cannot be empty. Enter a Solana pubkey or click a preset trader.");
      }

      const sub = $("inSub").value.trim();
      if (sub !== "") {
        if (!/^\\d+$/.test(sub)) throw new Error("Subaccount must be a non-negative integer.");
        sp.set("sub", sub);
      }
      const maxLossRaw = $("inMaxLoss").value.trim();
      if (maxLossRaw !== "") {
        const ml = Number(maxLossRaw);
        if (!Number.isFinite(ml) || ml < 0.01) throw new Error("Max Loss must be a finite number >= $0.01.");
        sp.set("maxLoss", String(ml));
      }
      const minExpRaw = $("inMinExp").value.trim();
      const minExpPct = minExpRaw === "" ? 60 : Number(minExpRaw);
      if (!Number.isFinite(minExpPct) || minExpPct < 0 || minExpPct > 100) {
        throw new Error("Min Exposure (%) must be between 0 and 100.");
      }
      sp.set("minExp", String(Number((minExpPct / 100).toFixed(6))));

      const slipRaw = $("inSlippage").value.trim();
      const slipVal = slipRaw === "" ? 100 : Number(slipRaw);
      if (!Number.isFinite(slipVal) || !Number.isInteger(slipVal) || slipVal < 10 || slipVal > 2000) {
        throw new Error("Slippage (bps) must be an integer between 10 and 2000.");
      }
      sp.set("slippageBps", String(slipVal));

      const mktVal = normalizeMarketSelectValue($("inMarket").value, null, currentAsset);
      $("inMarket").value = mktVal;
      sp.set("market", mktVal);

      if (Number.isFinite(currentFundingUsd) && currentFundingUsd !== 0) {
        sp.set("funding", String(currentFundingUsd));
      }

      if ($("chkStress").checked) {
        const minLot = currentAsset === "SOL" ? 0.01 : 0.001;
        const sq = Number($("inStressQty").value);
        if (!Number.isFinite(sq) || sq < minLot || sq > 500) {
          throw new Error("Stress Test Qty for " + currentAsset + " must be between " + minLot + " (1 lot) and 500.");
        }
        sp.set("stressMode", "1");
        sp.set("stressSide", $("inStressSide").value);
        sp.set("stressQty", String(sq));
      }
      return sp;
    }

    async function runEvaluate({ allowAutoWallet = false } = {}) {
      const reqId = ++evalRequestSeq;
      if (evalAbortController) {
        try { evalAbortController.abort(); } catch {}
      }
      const controller = new AbortController();
      evalAbortController = controller;
      const requestedAsset = currentAsset;

      const btn = $("btnEvaluate");
      btn.disabled = true;
      btn.textContent = "Loading Live...";
      $("copyFallbackWrap").style.display = "none";
      try {
        const sp = buildQueryParams({ allowAutoWallet });
        const qs = sp.toString();
        history.replaceState(null, "", "/?" + qs);
        const res = await fetch("/api/decision?" + qs, { signal: controller.signal });
        if (reqId !== evalRequestSeq || requestedAsset !== currentAsset) return;
        const data = await res.json().catch(() => ({ error: "Invalid JSON response (HTTP " + res.status + ")" }));
        if (reqId !== evalRequestSeq || requestedAsset !== currentAsset) return;
        if (!res.ok || data.error) {
          renderErrorState(data.error || ("HTTP " + res.status), {
            status: res.status,
            retryAfterSeconds: data.retryAfterSeconds,
            lastSnapshotAgeSeconds: data.lastSnapshotAgeSeconds,
          });
          return;
        }
        currentData = data;
        if (data?.snapshots?.phoenixTrader?.wallet && !$("inWallet").value.trim()) {
          $("inWallet").value = data.snapshots.phoenixTrader.wallet;
          sp.set("wallet", data.snapshots.phoenixTrader.wallet);
        }
        if (data?.decision?.constraints?.maxAcceptableLossUsd != null) {
          $("inMaxLoss").value = data.decision.constraints.maxAcceptableLossUsd;
          sp.set("maxLoss", String(data.decision.constraints.maxAcceptableLossUsd));
        }
        if (data?.decision?.constraints?.minExposureRatio != null) {
          $("inMinExp").value = String(Number((data.decision.constraints.minExposureRatio * 100).toFixed(4)));
        }
        if (data?.decision?.constraints?.slippageBps != null) {
          $("inSlippage").value = data.decision.constraints.slippageBps;
        }
        if (data?.positionMode === "HYPOTHETICAL_SIZE_STRESS_TEST" && data?.decision?.trader) {
          if (data.decision.trader.side === "LONG" || data.decision.trader.side === "SHORT") {
            $("inStressSide").value = data.decision.trader.side;
            sp.set("stressSide", data.decision.trader.side);
          }
          if (data.decision.trader.qtyBase > 0) {
            $("inStressQty").value = String(data.decision.trader.qtyBase);
            sp.set("stressQty", String(data.decision.trader.qtyBase));
          }
        }
        if (data?.cluster === "mainnet-beta" && Array.isArray(data.mainnetSolLadder) && data.mainnetSolLadder.length) {
          MAINNET_POOLS = data.mainnetSolLadder;
        }
        lastEvaluatedQueryString = sp.toString();
        history.replaceState(null, "", "/?" + lastEvaluatedQueryString);
        renderAll(data);
      } catch (err) {
        if (err?.name === "AbortError" || reqId !== evalRequestSeq) return;
        renderErrorState(String(err?.message || err));
      } finally {
        if (reqId === evalRequestSeq) {
          btn.disabled = false;
          btn.textContent = "Re-Evaluate Live";
        }
      }
    }

    function renderSvgChart(dec) {
      if (!dec || dec.status !== "OK") return "";
      const pts = dec.scenarios.filter((s) => s.id !== "touch_and_revert").sort((a, b) => a.price - b.price);
      const W = 980, H = 260, PL = 68, PR = 26, PT = 28, PB = 40;
      const minX = pts[0].price, maxX = pts[pts.length - 1].price;
      const allVals = [];
      const unitLbl = dec.coverUnit || "USDC";
      const strats = [
        { key: "hold", label: "Hold", color: "#94a3b8", dash: "4 3", obj: dec.strategies.hold },
        { key: "trim", label: "Trim L2", color: "#38bdf8", dash: "", obj: dec.strategies.trim },
        { key: "cover", label: "Cover (" + unitLbl + ")", color: "#a78bfa", dash: "", obj: dec.strategies.cover },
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
      const pad = Math.max(0.04, (maxY - minY) * 0.16);
      minY -= pad; maxY += pad;

      const sx = (p) => PL + ((p - minX) / Math.max(maxX - minX, 0.01)) * (W - PL - PR);
      const sy = (v) => PT + ((maxY - v) / Math.max(maxY - minY, 0.001)) * (H - PT - PB);

      const zeroY = sy(0);
      const limitY = sy(maxLossNeg);
      const strikeX = sx(dec.baseline.strike);
      const labelOnLeft = strikeX > W * 0.65;

      let lines = "";
      for (const st of strats) {
        const rows = (st.obj?.scenarios || []).filter((r) => r.id !== "touch_and_revert").sort((a, b) => a.price - b.price);
        const d = rows.map((r, i) => (i === 0 ? "M" : "L") + sx(r.price).toFixed(1) + "," + sy(r.combinedPnl).toFixed(1)).join(" ");
        lines += '<path d="' + d + '" fill="none" stroke="' + st.color + '" stroke-width="' + (st.key === "blend" ? 2.8 : 2) + '" stroke-dasharray="' + st.dash + '" />';
        for (const r of rows) {
          lines += '<circle cx="' + sx(r.price).toFixed(1) + '" cy="' + sy(r.combinedPnl).toFixed(1) + '" r="' + (r.id === "pin_risk" ? 4.5 : 3) + '" fill="' + (r.id === "pin_risk" ? "#ef4444" : st.color) + '" />';
        }
      }

      const legend = strats.map((st, i) => '<g transform="translate(' + (PL + i * 165) + ',14)"><line x1="0" y1="0" x2="18" y2="0" stroke="' + st.color + '" stroke-width="2.5" stroke-dasharray="' + st.dash + '"/><text x="24" y="4" fill="#cbd5e1" font-size="11" font-family="monospace">' + escHtml(st.label) + '</text></g>').join("");

      let lastTickX = -999;
      const xTicks = pts.map((p) => {
        const x = sx(p.price);
        const stagger = (x - lastTickX) < 62;
        if (!stagger) lastTickX = x;
        const y = stagger ? (H - 4) : (H - 17);
        return '<text x="' + x.toFixed(1) + '" y="' + y + '" text-anchor="middle" fill="' + (p.id === "pin_risk" ? "#f87171" : "#8ea1c2") + '" font-size="10.5" font-family="monospace">$' + p.price.toFixed(2) + '</text>';
      }).join("");

      const maxLossTag = "MAX LOSS -$" + dec.constraints.maxAcceptableLossUsd.toFixed(4);
      const maxLossLegend =
        '<g transform="translate(' + (W - PR - 172) + ',14)">'
        + '<line x1="0" y1="0" x2="18" y2="0" stroke="#f59e0b" stroke-width="2" stroke-dasharray="5 3"/>'
        + '<text x="24" y="4" fill="#fbbf24" font-size="10.5" font-family="monospace">' + escHtml(maxLossTag) + '</text>'
        + '</g>';

      return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;display:block;background:#080f1d;border:1px solid #1e2d4a;border-radius:10px;">'
        + legend
        + maxLossLegend
        + '<line x1="' + PL + '" y1="' + zeroY.toFixed(1) + '" x2="' + (W - PR) + '" y2="' + zeroY.toFixed(1) + '" stroke="#334155" stroke-width="1"/>'
        + '<line x1="' + PL + '" y1="' + limitY.toFixed(1) + '" x2="' + (W - PR) + '" y2="' + limitY.toFixed(1) + '" stroke="#f59e0b" stroke-width="1.3" stroke-dasharray="5 4"/>'
        + '<line x1="' + strikeX.toFixed(1) + '" y1="' + PT + '" x2="' + strikeX.toFixed(1) + '" y2="' + (H - PB) + '" stroke="#ef4444" stroke-width="1.3" stroke-dasharray="4 3"/>'
        + '<text x="' + (labelOnLeft ? (strikeX - 6) : (strikeX + 6)).toFixed(1) + '" y="' + (PT + 14) + '" text-anchor="' + (labelOnLeft ? "end" : "start") + '" fill="#f87171" font-size="10.5" font-family="monospace">STRIKE $' + dec.baseline.strike.toFixed(2) + ' (PIN CLIFF)</text>'
        + lines
        + '<text x="8" y="' + (zeroY + 3).toFixed(1) + '" fill="#64748b" font-size="10" font-family="monospace">$0</text>'
        + '<text x="8" y="' + (PT + 10) + '" fill="#34d399" font-size="10" font-family="monospace">+' + maxY.toFixed(2) + '</text>'
        + '<text x="8" y="' + (H - PB) + '" fill="#f87171" font-size="10" font-family="monospace">' + minY.toFixed(2) + '</text>'
        + xTicks
        + '</svg>';
    }

    function renderAll(data) {
      if (!data || data.error) {
        renderErrorState(data?.error || "Failed to load live decision", data || {});
        return;
      }
      setExportEnabled(true);
      const dec = data.decision;
      const tr = dec?.trader;
      const sym = data.asset || dec?.symbol || "SOL";
      const unitLbl = dec?.coverUnit || (data.cluster === "mainnet-beta" ? "USDC" : "mUSDC");

      $("positionModeBanner").innerHTML = data.positionMode === "HYPOTHETICAL_SIZE_STRESS_TEST"
        ? '<div class="notice warn"><strong>HYPOTHETICAL SIZE STRESS TEST:</strong> ' + escHtml(data.positionModeLabel) + '</div>'
        : '<div class="notice ok"><strong>LIVE PHOENIX WALLET MODE:</strong> ' + escHtml(data.positionModeLabel) + (data.autoPickedWallet ? ' (auto-selected active trader)' : '') + '</div>';

      const liqText = tr?.activePosition?.liquidationPriceUsd != null
        ? "$" + Number(tr.activePosition.liquidationPriceUsd).toFixed(2) + " (Phoenix)"
        : "Unknown (" + (tr?.activePosition?.liquidationStatus || "cross-margin") + ")";

      const mkt = data.selectedMarket;
      const strikeNum = dec?.baseline?.strike ?? dec?.strike ?? mkt?.strikeUsd ?? 325;
      const compRule = (dec?.baseline?.comparison || mkt?.comparison || "gte") === "gt" ? ">" : ">=";
      const catalystLabel = mkt?.endIso
        ? "$" + strikeNum + " (" + compRule + " · " + mkt.endIso.slice(0, 10) + " UTC)"
        : "$" + strikeNum;

      const qtyDisp = tr?.qtyBase ?? tr?.qtyAvgo ?? 0;
      $("positionKpis").innerHTML = [
        ["Side & Size", tr?.side === "FLAT" ? "FLAT (0 " + sym + ")" : (tr?.side + " " + qtyDisp + " " + sym + " (" + tr?.basePositionLots + " lots)")],
        ["Baseline Mark S0", dec?.baseline?.S0 != null ? ("$" + dec.baseline.S0.toFixed(2)) : (dec?.S0 != null ? "$" + dec.S0.toFixed(2) : "—")],
        ["Entry (Display)", tr?.activePosition?.entryPriceUsd != null ? "$" + tr.activePosition.entryPriceUsd.toFixed(2) : "—"],
        ["Liquidation", liqText],
        ["Subaccount", tr?.subaccountIndex != null ? "#" + tr.subaccountIndex : "—"],
        ["Strike / Cutoff", catalystLabel],
      ].map(([k, v]) => '<div class="kpi"><div class="k">' + escHtml(k) + '</div><div class="v">' + escHtml(v) + '</div></div>').join("");

      const sn = data.snapshots || {};
      const pmSlotStr = data.cluster === "mainnet-beta"
        ? "Mainnet pm-AMM slot " + (sn.mainnetPmAmm?.slot ?? "—") + " (age " + (sn.mainnetPmAmm?.ageSeconds ?? 0) + "s)"
        : "Devnet pm-AMM slot " + (sn.devnetPmAmm?.slot ?? "—");
      $("snapshotMeta").textContent =
        "Phoenix " + sym + " L2 slot " + (sn.phoenixOrderbook?.slot ?? "—") + " (age " + (sn.phoenixOrderbook?.ageSeconds ?? 0) + "s, bid $" + sn.phoenixOrderbook?.topBid + " / ask $" + sn.phoenixOrderbook?.topAsk + ")"
        + " · Trader slot " + (sn.phoenixTrader?.slot ?? "—")
        + " · " + pmSlotStr
        + " · Captured " + (data.capturedAt || "");

      if (data.earningsClosedRedirect) {
        $("earningsClosedBanner").innerHTML = '<div class="notice warn"><strong>AVGO Earnings Market is past trading cutoff.</strong> Execution automatically targets the always-open <strong>AVGO Practice Market (Open to Dec 20)</strong> so you can sign a brand-new Devnet swap right now.</div>';
        $("execMarket").value = "practice";
      } else {
        $("earningsClosedBanner").innerHTML = "";
      }

      // Sync recommended market, direction, slippageBps, AND recommended cover spend into Section 4!
      function syncExecutionFormFromDecision() {
        let changed = false;
        if (dec?.baseline?.coverDirection && $("execDir").value !== dec.baseline.coverDirection) {
          $("execDir").value = dec.baseline.coverDirection;
          changed = true;
        }
        if (dec?.constraints?.slippageBps != null && Number($("execSlip").value) !== Number(dec.constraints.slippageBps)) {
          $("execSlip").value = String(dec.constraints.slippageBps);
          changed = true;
        }
        const targetExecVal = data.cluster === "mainnet-beta"
          ? (data.executionMarket?.marketPda || data.selectedMarket?.marketPda)
          : (data.earningsClosedRedirect ? "practice" : (data.executionMarket?.key || "practice"));
        if (targetExecVal && $("execMarket").value !== targetExecVal) {
          $("execMarket").value = targetExecVal;
          changed = true;
        }

        const rec = dec?.recommendedStrategy;
        const isCoverOrBlend = dec?.status === "OK" && (dec?.verdict === "COVER" || dec?.verdict === "TRIM_AND_COVER_BLEND") && rec?.coverSpendMusdc > 0;
        if (isCoverOrBlend) {
          const recSpend = Number(rec.coverSpendMusdc);
          const clampedSpend = Number(Math.min(200, Math.max(0.01, recSpend)).toFixed(4));
          if (Math.abs(Number($("execSpend").value) - clampedSpend) > 1e-6) {
            $("execSpend").value = String(clampedSpend);
            changed = true;
          }
          const clampNote = recSpend < 0.01
            ? '<div class="xs warn-txt" style="margin-top:4px;">Note: Recommended cover spend ($' + escHtml(recSpend.toFixed(4)) + ') is below $0.01 minimum order; clamped to $0.01 — inspect Pre-Sign Card carefully.</div>'
            : "";
          if (dec.verdict === "TRIM_AND_COVER_BLEND") {
            $("execSyncBanner").innerHTML =
              '<div class="notice warn">'
              + '<strong>2-LEG BLEND — PHOENIX TRIM STILL REQUIRED:</strong> Section 4 executes ONLY the PREDICT Cover leg ('
              + '<strong>' + escHtml(clampedSpend.toFixed(4)) + ' ' + escHtml(unitLbl) + ' → min ' + escHtml(rec.coverMinOutputShares.toFixed(4)) + ' ' + escHtml(rec.coverSide) + '</strong>).'
              + ' You MUST also trim <strong>' + escHtml(rec.trimQty) + ' ' + escHtml(sym) + ' (' + escHtml(rec.trimLots || "—") + ' lots)</strong> on Phoenix Perpetuals L2 (est. VWAP ' + escHtml(fmtUsd(rec.trimVwap, 2)) + ', fee ' + escHtml(fmtUsd(rec.trimFeeUsd)) + ') to stay within your ' + escHtml(fmtUsd(dec.constraints.maxAcceptableLossUsd)) + ' max-loss bound.'
              + clampNote + '</div>';
          } else {
            $("execSyncBanner").innerHTML =
              '<div class="notice ok">'
              + '<strong>Synced to Recommended COVER:</strong> '
              + escHtml(clampedSpend.toFixed(4)) + ' ' + escHtml(unitLbl) + ' → min ' + escHtml(rec.coverMinOutputShares.toFixed(4)) + ' ' + escHtml(rec.coverSide)
              + ' on ' + escHtml(data.executionMarket?.name || data.selectedMarket?.name || "pool")
              + clampNote + '</div>';
          }
        } else {
          $("execSyncBanner").innerHTML =
            '<div class="notice xs">'
            + '<strong>Manual Quote Mode:</strong> Current verdict is <span class="mono">' + escHtml(dec?.verdict || "NONE") + '</span> (no PREDICT Cover leg required). You can still preview or dry-run a custom size below.'
            + '</div>';
        }
        if (changed) bumpExecForm("synced execution form to live decision");
      }
      syncExecutionFormFromDecision();

      // Render 5-Strike SOL Mainnet Ladder Table when in SOL mode
      if (data.cluster === "mainnet-beta" && Array.isArray(dec?.ladderComparison) && dec.ladderComparison.length) {
        $("ladderSection").style.display = "block";
        const hdrBadge = $("ladderHeaderBadge");
        if (dec.autoBestStrikeUsd != null) {
          hdrBadge.className = "badge pass";
          hdrBadge.textContent = "OPTIMAL HEDGE STRIKE: $" + dec.autoBestStrikeUsd;
        } else {
          hdrBadge.className = "badge info";
          hdrBadge.textContent = "NO HEDGE STRIKE REQUIRED (" + (dec.verdict || "NONE") + ")";
        }
        $("ladderTbody").innerHTML = dec.ladderComparison.map((row) => {
          const rowCls = row.selected ? "highlight-best" : "";
          const badge = !row.tradable
            ? '<span class="badge fail">CLOSED</span>'
            : row.autoBest
              ? '<span class="badge pass">BEST STRIKE</span>'
              : row.selected
                ? '<span class="badge info">INSPECTING</span>'
                : row.coverEligible || row.blendEligible
                  ? '<span class="badge info">ELIGIBLE</span>'
                  : '<span class="badge fail">REJECTED</span>';
          return '<tr class="' + rowCls + '">'
            + '<td class="mono"><strong>&gt; $' + escHtml(row.strikeUsd) + '</strong> ' + badge + '</td>'
            + '<td class="mono xs"><a href="https://solscan.io/account/' + encodeURIComponent(row.marketPda) + '" target="_blank">' + escHtml(row.marketPda.slice(0, 6) + "…" + row.marketPda.slice(-4)) + '</a></td>'
            + '<td class="mono xs">YES $' + escHtml((row.spotPriceYes ?? 0).toFixed(2)) + ' / NO $' + escHtml((row.spotPriceNo ?? 0).toFixed(2)) + '</td>'
            + '<td class="mono xs">' + escHtml(row.vaultUsdcUi != null ? row.vaultUsdcUi : "—") + ' USDC · L=' + escHtml(row.lEffUi ?? "—") + '</td>'
            + '<td class="mono xs"><strong>' + escHtml(row.verdict || "—") + '</strong></td>'
            + '<td class="xs">' + escHtml(row.reason || "") + '</td>'
            + '<td><button type="button" class="btn ghost tiny" data-pick-strike="' + escHtml(row.key) + '">Select</button></td>'
            + '</tr>';
        }).join("");
        $("ladderTbody").querySelectorAll("[data-pick-strike]").forEach((btn) => {
          btn.onclick = () => {
            $("inMarket").value = btn.getAttribute("data-pick-strike");
            $("inMaxLoss").value = "";
            runEvaluate();
          };
        });
        $("ladderSettlementDisclosure").innerHTML =
          '<strong>Mainnet Settlement &amp; Basis Disclosure:</strong> '
          + escHtml(data.selectedMarket?.settlementNote || "PREDICT Mainnet pools are settled off-chain by PREDICT authority 5tiDSgjj… without an integrated on-chain oracle.");
      } else {
        $("ladderSection").style.display = "none";
      }

      // Handle NO_ACTIVE_POSITION cleanly with 1-click Stress Test CTA
      if (!dec || dec.status !== "OK") {
        $("verdictContainer").innerHTML =
          '<div class="verdict-box stop">'
          + '<span class="badge warn">' + escHtml(dec?.status || "STOPPED") + '</span>'
          + '<h2 style="margin:6px 0 4px;">' + escHtml(dec?.verdict || "NO_RECOMMENDATION") + '</h2>'
          + '<div class="small">' + escHtml(dec?.reason || "No active position found.") + '</div>'
          + '<div style="margin-top:10px;"><button type="button" class="btn warn" id="btnQuickStress">Run Hypothetical Size Stress Test on Live L2 + Live Pool</button></div>'
          + '</div>';
        $("btnQuickStress").onclick = () => {
          $("chkStress").checked = true;
          $("stressInputs").style.display = "inline-flex";
          $("inStressQty").value = currentAsset === "SOL" ? "0.5" : "10";
          $("inMaxLoss").value = "";
          runEvaluate();
        };
        $("strategyCards").innerHTML = "";
        $("scenariosSection").style.display = "none";
        renderCurve(data.executionMarket || data.selectedMarket, "usdcToYes", unitLbl);
        return;
      }

      $("scenariosSection").style.display = "block";
      $("scenarioUnitLabel").textContent = data.cluster === "mainnet-beta"
        ? "100% Live Solana Mainnet USD + Mainnet USDC (EPjFWdd5…)"
        : "Perp Mainnet USD + Devnet mUSDC (1:1 practice model, NOT Mainnet cash hedge)";

      const vClass = dec.verdict === "NO_ELIGIBLE_STRATEGY" ? "none" : "";
      $("verdictContainer").innerHTML =
        '<div class="verdict-box ' + vClass + '">'
        + '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">'
        + '<div><span class="badge ' + (dec.verdict === "NO_ELIGIBLE_STRATEGY" ? "fail" : "pass") + '">VERDICT: ' + escHtml(dec.verdict) + '</span>'
        + (dec.blendHasMeasurableAdvantage ? ' <span class="badge info">DISCRETE BLEND BEATS PURE CHOICES (' + escHtml(dec.blendTestedCount) + ' tested)</span>' : '')
        + '</div>'
        + '<div class="xs mono muted">Max Loss &lt;= ' + escHtml(fmtUsd(dec.constraints.maxAcceptableLossUsd)) + ' (grid-bounded) · Min Exposure &gt;= ' + escHtml((dec.constraints.minExposureRatio * 100).toFixed(0)) + '%</div>'
        + '</div>'
        + '<div style="margin-top:8px;font-size:14px;font-weight:600;">' + escHtml(dec.verdictSummary) + '</div>'
        + '</div>';

      const cards = [
        { title: "Hold (100% Open)", s: dec.strategies.hold, isWinner: dec.verdict === "HOLD" },
        { title: "Trim via Phoenix L2 (+3.5 bps)", s: dec.strategies.trim, isWinner: dec.verdict === "TRIM" },
        { title: "Cover via PREDICT pm-AMM (" + unitLbl + ")", s: dec.strategies.cover, isWinner: dec.verdict === "COVER" },
        { title: "Trim + Cover Blend (Discrete)", s: dec.strategies.blend, isWinner: dec.verdict === "TRIM_AND_COVER_BLEND", isBlend: true },
      ];
      $("strategyCards").innerHTML = cards.map((c) => {
        if (!c.s) {
          return '<div class="strat-card ineligible"><div style="display:flex;justify-content:space-between;"><strong>' + escHtml(c.title) + '</strong><span class="badge fail">NONE</span></div><div class="xs muted">No discrete (Trim lots × Cover quote) combination satisfied both constraints.</div></div>';
        }
        const st = c.s;
        const cls = c.isWinner ? "winner" : (!st.eligible ? "ineligible" : "");
        const badge = c.isWinner ? '<span class="badge pass">RECOMMENDED</span>' : (st.eligible ? '<span class="badge info">ELIGIBLE</span>' : '<span class="badge fail">INELIGIBLE</span>');
        const extra = [];
        if (st.trimQty > 0) extra.push("Trim: " + st.trimQty + " " + sym + " @ VWAP " + fmtUsd(st.trimVwap, 2) + " (fee " + fmtUsd(st.trimFeeUsd) + ")");
        if (st.coverSpendMusdc > 0) extra.push("Cover: " + st.coverSpendMusdc.toFixed(4) + " " + unitLbl + " → min " + st.coverMinOutputShares.toFixed(4) + " " + st.coverSide + " (cap " + (st.coverMaxPricePerShare || 0).toFixed(4) + ")");
        return '<div class="strat-card ' + cls + '">'
          + '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;"><strong style="font-size:13px;">' + escHtml(c.title) + '</strong>' + badge + '</div>'
          + '<div class="mono xs">'
          + '<div>Worst Grid Loss: <strong class="' + (st.passesMaxLoss ? "pos" : "neg") + '">' + escHtml(fmtUsd(st.worstCaseLossUsd)) + '</strong> <span class="muted">(' + escHtml(st.worstScenarioId) + ')</span></div>'
          + '<div>Exposure Kept: <strong class="' + (st.passesMinExposure ? "pos" : "neg") + '">' + escHtml((st.remainingExposureRatio * 100).toFixed(1)) + '%</strong> (' + escHtml(st.remainingQty) + ' ' + escHtml(sym) + ')</div>'
          + '<div>Favorable P&amp;L: <strong class="pos">' + escHtml(fmtSigned(st.favorablePnl)) + '</strong></div>'
          + '<div>Pin-Risk P&amp;L: <strong class="' + (st.pinRiskPnl >= 0 ? "pos" : "neg") + '">' + escHtml(fmtSigned(st.pinRiskPnl)) + '</strong></div>'
          + '<div>Immediate Cost: <strong>' + escHtml(fmtUsd(st.immediateCostUsd)) + '</strong></div>'
          + (extra.length ? '<div class="muted" style="margin-top:4px;">' + extra.map(escHtml).join("<br/>") + '</div>' : '')
          + '</div>'
          + (st.blockingReason ? '<div class="xs neg" style="border-top:1px solid var(--border);padding-top:6px;">Blocked: ' + escHtml(st.blockingReason) + '</div>' : '')
          + (c.isBlend && !dec.blendHasMeasurableAdvantage && st.eligible ? '<div class="xs muted" style="border-top:1px solid var(--border);padding-top:6px;">Pure choice already meets constraints with no measurable Blend advantage.</div>' : '')
          + '</div>';
      }).join("");

      $("pinRiskChartWrap").innerHTML = renderSvgChart(dec);

      const hRows = dec.strategies.hold.scenarios;
      const tRows = dec.strategies.trim.scenarios;
      const cRows = dec.strategies.cover.scenarios;
      const bRows = dec.strategies.blend?.scenarios || [];
      $("scenarioTbody").innerHTML = hRows.map((hr, idx) => {
        const trR = tRows[idx], cr = cRows[idx], br = bRows[idx];
        const rowCls = hr.id === "pin_risk" ? "highlight-pin" : (hr.id === "touch_and_revert" ? "highlight-touch" : "");
        const fmtCell = (r) => !r ? "—" : '<span class="' + (r.combinedPnl >= 0 ? "pos" : "neg") + '">' + escHtml(fmtSigned(r.combinedPnl)) + '</span>'
          + (r.coverNetMusdc !== 0 ? '<div class="xs muted">perp ' + escHtml(fmtSigned(r.perpNetUsd, 3)) + ' / ' + escHtml(unitLbl) + ' ' + escHtml(fmtSigned(r.coverNetMusdc, 3)) + '</div>' : '');
        return '<tr class="' + rowCls + '">'
          + '<td><strong>' + escHtml(hr.label) + '</strong>' + (hr.intradayTouchPrice ? '<div class="xs warn-txt">Intraday touch $' + escHtml(hr.intradayTouchPrice.toFixed(2)) + ' → settles $' + escHtml(hr.price.toFixed(2)) + '</div>' : '') + '</td>'
          + '<td class="mono">$' + escHtml(hr.price.toFixed(2)) + '</td>'
          + '<td>' + (hr.coverTriggers ? '<span class="badge pass">YES ($1/sh)</span>' : '<span class="badge fail">$0 PAYOUT</span>') + '</td>'
          + '<td class="mono">' + fmtCell(hr) + '</td>'
          + '<td class="mono">' + fmtCell(trR) + '</td>'
          + '<td class="mono">' + fmtCell(cr) + '</td>'
          + '<td class="mono">' + fmtCell(br) + '</td>'
          + '</tr>';
      }).join("");

      const d = dec.disclosures || {};
      $("disclosuresBox").innerHTML =
        "<strong>Honest Risk &amp; Unit Disclosures:</strong> "
        + escHtml(d.unitModel) + " · " + escHtml(d.scenarioBoundNote) + " · " + escHtml(d.liquidationNote) + " · " + escHtml(d.feeNote);

      renderCurve(data.selectedMarket || data.executionMarket, dec.baseline.coverDirection, unitLbl);
    }

    function renderCurve(mkt, dir, unitLbl = "USDC") {
      const curve = dir === "usdcToNo" ? mkt?.curveNo : mkt?.curveYes;
      const tbody = $("curveTbody");
      if (!curve || !curve.tradable) {
        tbody.innerHTML = '<tr><td colspan="7" class="warn-txt">Market unavailable for live quote (' + escHtml(curve?.reason || mkt?.liveStatus || "closed") + ').</td></tr>';
        $("poolStatsLine").textContent = "";
        return;
      }
      tbody.innerHTML = curve.quotes.map((q) =>
        '<tr class="mono">'
        + '<td>' + escHtml(q.amountInUi.toFixed(2)) + '</td>'
        + '<td>' + escHtml(q.outUi.toFixed(3)) + '</td>'
        + '<td>' + escHtml(q.minOutputUi.toFixed(3)) + '</td>'
        + '<td>$' + escHtml((q.pricePerShare ?? 0).toFixed(4)) + '</td>'
        + '<td>$' + escHtml((q.maxPricePerShare ?? 0).toFixed(4)) + '</td>'
        + '<td>' + escHtml(q.feeUi.toFixed(4)) + '</td>'
        + '<td>' + escHtml(q.priceImpactBps != null ? q.priceImpactBps + ' bps' : '—') + '</td>'
        + '</tr>'
      ).join("");
      const vaultTxt = mkt.vaultUsdcUi != null ? " · Vault " + mkt.vaultUsdcUi + " " + unitLbl : "";
      $("poolStatsLine").textContent =
        "Pool: " + mkt.name + " (" + mkt.marketPda.slice(0, 8) + "…) · YES $" + mkt.spotPriceYes.toFixed(4)
        + " / NO $" + mkt.spotPriceNo.toFixed(4) + " · L_eff " + mkt.lEffUi + vaultTxt + " · " + Math.round(mkt.secondsLeft / 3600) + "h left";
    }

    // ---- RPC HELPERS (CLUSTER-ISOLATED) ----
    async function rpcCluster(cluster, method, params) {
      const endpoint = cluster === "mainnet-beta" ? "/api/rpc/mainnet" : "/api/rpc/devnet";
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      const j = await r.json();
      if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
      return j.result;
    }

    // ---- MAINNET WALLET CONNECTION (WALLET STANDARD SPEC + PHANTOM / SOLFLARE INJECTED) ----
    const registeredStandardWallets = new Set();
    function supportsSolanaMainnetLegacy(wallet) {
      if (!wallet?.features?.["standard:connect"] || !wallet?.features?.["solana:signTransaction"]) return false;
      if (Array.isArray(wallet.chains) && wallet.chains.length > 0 && !wallet.chains.includes("solana:mainnet")) return false;
      const versions = wallet.features["solana:signTransaction"]?.supportedTransactionVersions;
      if (Array.isArray(versions) && versions.length > 0 && !versions.includes("legacy")) return false;
      return true;
    }

    function pickStandardSolanaAccount(accounts, wallet = null) {
      const list = Array.isArray(accounts) ? accounts : [];
      const walletHasMainnet = Array.isArray(wallet?.chains) && wallet.chains.includes("solana:mainnet");
      return (
        list.find((a) => {
          if (!isValidSolanaPubkey(a?.address || "")) return false;
          const acctHasChains = Array.isArray(a.chains) && a.chains.length > 0;
          if (acctHasChains) {
            if (!a.chains.includes("solana:mainnet")) return false;
          } else if (!walletHasMainnet) {
            return false;
          }
          if (Array.isArray(a.features) && a.features.length > 0 && !a.features.includes("solana:signTransaction")) {
            return false;
          }
          return true;
        }) || null
      );
    }

    function initWalletStandardDiscovery() {
      const register = (...wallets) => {
        const added = [];
        for (const w of wallets) {
          if (w && typeof w === "object" && !registeredStandardWallets.has(w)) {
            registeredStandardWallets.add(w);
            added.push(w);
          }
        }
        return () => {
          for (const w of added) registeredStandardWallets.delete(w);
        };
      };
      window.addEventListener("wallet-standard:register-wallet", (ev) => {
        if (typeof ev?.detail === "function") ev.detail({ register });
      });
      window.dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: { register } }));
    }
    initWalletStandardDiscovery();

    function detectBrowserSolanaWallet() {
      const compatible = [...registeredStandardWallets].filter(supportsSolanaMainnetLegacy);
      if (compatible.length > 0) {
        const preferred = compatible.find((w) => /phantom|solflare|backpack/i.test(w.name || "")) || compatible[0];
        return { kind: "standard", wallet: preferred, name: preferred.name || "Standard Wallet" };
      }
      if (window.phantom?.solana?.isPhantom) return { kind: "injected", provider: window.phantom.solana, name: "Phantom" };
      if (window.solflare?.isSolflare) return { kind: "injected", provider: window.solflare, name: "Solflare" };
      if (window.solana?.isPhantom || window.solana?.signTransaction) return { kind: "injected", provider: window.solana, name: "Solana Wallet" };
      return null;
    }

    function detachMainnetWalletListeners() {
      if (typeof connectedMainnetWallet?.cleanup === "function") {
        try { connectedMainnetWallet.cleanup(); } catch {}
      }
    }

    function updateMainnetWalletUiDisconnected(reason) {
      detachMainnetWalletListeners();
      connectedMainnetWallet = null;
      bumpExecForm(reason || "Mainnet wallet disconnected");
      $("mnWalletPub").textContent = "Not connected (Dry-run ready)";
      $("mnWalletPub").title = "";
      $("mnWalletSol").textContent = "—";
      $("mnWalletUsdc").textContent = "—";
      $("mnBalanceNote").innerHTML = "";
      $("btnRefreshMnBal").style.display = "none";
    }

    async function connectMainnetWallet() {
      const found = detectBrowserSolanaWallet();
      if (!found) {
        logExec("No Wallet Standard / Phantom / Solflare extension detected. You can run a Mainnet RPC dry-run simulation ($0) or switch to the zero-wallet Devnet Burner.");
        $("execReceiptWrap").innerHTML = '<div class="notice warn"><strong>No Wallet Extension Found:</strong> Install Phantom, Solflare, or Backpack to sign Mainnet USDC swaps, OR click <strong>2. Preview &amp; Verify</strong> to run a live Mainnet RPC simulation (<span class="mono">sigVerify=false</span>), OR switch to <strong>Mode 2 (AVGO Devnet Burner)</strong>.</div>';
        return;
      }
      try {
        detachMainnetWalletListeners();
        bumpExecForm("connecting Mainnet wallet");
        let pk = "";
        let account = null;
        let cleanup = null;
        if (found.kind === "standard") {
          const res = await found.wallet.features["standard:connect"].connect();
          account = pickStandardSolanaAccount(res?.accounts || found.wallet.accounts || [], found.wallet);
          pk = account?.address || "";
          if (!isValidSolanaPubkey(pk)) throw new Error("Wallet Standard connect did not return a solana:mainnet account with solana:signTransaction capability");
          if (found.wallet.features?.["standard:events"]?.on) {
            cleanup = found.wallet.features["standard:events"].on("change", (props) => {
              const nextAcc = pickStandardSolanaAccount(props?.accounts ?? found.wallet.accounts ?? [], found.wallet);
              if (!nextAcc) {
                logExec(found.name + " disconnected or switched to a non-mainnet account via Wallet Standard event.");
                updateMainnetWalletUiDisconnected("wallet disconnected or non-mainnet account");
                return;
              }
              if (nextAcc.address !== connectedMainnetWallet?.pubkey) {
                bumpExecForm("wallet account switched to " + nextAcc.address.slice(0, 8) + "…");
                connectedMainnetWallet = { ...connectedMainnetWallet, account: nextAcc, pubkey: nextAcc.address };
                $("mnWalletPub").textContent = nextAcc.address.slice(0, 8) + "…" + nextAcc.address.slice(-6) + " (" + found.name + ")";
                $("mnWalletPub").title = nextAcc.address;
                refreshMainnetBalances();
              }
            });
          }
          connectedMainnetWallet = { kind: "standard", wallet: found.wallet, account, pubkey: pk, name: found.name, cleanup };
        } else {
          const resp = await found.provider.connect();
          pk = resp?.publicKey?.toBase58 ? resp.publicKey.toBase58() : String(resp?.publicKey || found.provider.publicKey || "");
          if (!isValidSolanaPubkey(pk)) throw new Error("Wallet did not return a valid 32-byte Solana public key");
          const onAccChanged = (nextPkObj) => {
            const nextPk = nextPkObj?.toBase58 ? nextPkObj.toBase58() : (nextPkObj ? String(nextPkObj) : "");
            if (!isValidSolanaPubkey(nextPk)) {
              updateMainnetWalletUiDisconnected("injected wallet disconnected");
              return;
            }
            if (nextPk !== connectedMainnetWallet?.pubkey) {
              bumpExecForm("injected wallet account switched to " + nextPk.slice(0, 8) + "…");
              connectedMainnetWallet = { ...connectedMainnetWallet, pubkey: nextPk };
              $("mnWalletPub").textContent = nextPk.slice(0, 8) + "…" + nextPk.slice(-6) + " (" + found.name + ")";
              $("mnWalletPub").title = nextPk;
              refreshMainnetBalances();
            }
          };
          const onDisc = () => updateMainnetWalletUiDisconnected("injected wallet disconnected");
          found.provider.on?.("accountChanged", onAccChanged);
          found.provider.on?.("disconnect", onDisc);
          cleanup = () => {
            found.provider.off?.("accountChanged", onAccChanged);
            found.provider.off?.("disconnect", onDisc);
            found.provider.removeListener?.("accountChanged", onAccChanged);
            found.provider.removeListener?.("disconnect", onDisc);
          };
          connectedMainnetWallet = { kind: "injected", provider: found.provider, pubkey: pk, name: found.name, cleanup };
        }
        $("mnWalletPub").textContent = pk.slice(0, 8) + "…" + pk.slice(-6) + " (" + found.name + ")";
        $("mnWalletPub").title = pk;
        $("btnRefreshMnBal").style.display = "inline-flex";
        logExec("Connected " + found.name + " Mainnet wallet (" + found.kind + "): " + pk);
        await refreshMainnetBalances();
      } catch (err) {
        logExec("Wallet connect cancelled/failed: " + (err?.message || err));
      }
    }

    async function refreshMainnetBalances() {
      if (!connectedMainnetWallet) return;
      const pk = connectedMainnetWallet.pubkey;
      try {
        const r = await fetch("/api/wallet/balances?cluster=mainnet-beta&wallet=" + encodeURIComponent(pk));
        const j = await r.json();
        if (!r.ok || !j.ok) throw new Error(j.error || ("HTTP " + r.status));
        if (connectedMainnetWallet?.pubkey !== pk) return;
        $("mnWalletSol").textContent = Number(j.solUi || 0).toFixed(5) + " SOL";
        $("mnWalletUsdc").textContent = Number(j.ataUsdcUi || 0).toFixed(4) + " USDC";
        const notes = [];
        if (Number(j.nonAtaUsdcUi || 0) > 0) {
          notes.push("+" + Number(j.nonAtaUsdcUi).toFixed(2) + " USDC is in non-ATA token account(s) and NOT spendable by pm-AMM swap (canonical ATA only: " + escHtml(String(j.canonicalAta || "").slice(0, 8)) + "…).");
        }
        if (Number(j.solUi || 0) < Number(j.minRecommendedSolUi || 0.006)) {
          notes.push("Low SOL (" + Number(j.solUi || 0).toFixed(5) + "): first swap needs ~0.005 SOL for tx fee + YES/NO ATA rent.");
        }
        $("mnBalanceNote").innerHTML = notes.length
          ? '<div class="notice warn xs" style="margin-bottom:0;">' + notes.join(" ") + '</div>'
          : "";
      } catch (err) {
        logExec("Mainnet balance refresh error: " + (err?.message || err));
      }
    }

    // ---- WEBCRYPTO ED25519 DEVNET BURNER ----
    async function loadOrCreateBurner(forceNew = false) {
      const KEY = "clearline_devnet_burner_jwk_v1";
      if (forceNew) bumpExecForm("generated new burner keypair");
      if (!forceNew && localStorage.getItem(KEY)) {
        try {
          const saved = JSON.parse(localStorage.getItem(KEY));
          const privKey = await crypto.subtle.importKey("jwk", saved.privJwk, { name: "Ed25519" }, true, ["sign"]);
          const pubBytes = b64ToBytes(saved.pubB64);
          burner = { privKey, pubBytes, pubkey: encodeBase58(pubBytes) };
          $("burnerPub").textContent = burner.pubkey.slice(0, 8) + "…" + burner.pubkey.slice(-6);
          $("burnerPub").title = burner.pubkey;
          return burner;
        } catch {}
      }
      const kp = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
      const privJwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
      const pubBytes = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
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
          rpcCluster("devnet", "getBalance", [burner.pubkey, { commitment: "confirmed" }]),
          rpcCluster("devnet", "getTokenAccountsByOwner", [burner.pubkey, { mint: MANIFEST.collateralMint }, { encoding: "jsonParsed", commitment: "confirmed" }]),
        ]);
        $("burnerSol").textContent = (Number(bal?.value || 0) / 1e9).toFixed(5) + " SOL";
        const musdcRaw = (toks?.value || []).reduce((a, t) => a + Number(t.account?.data?.parsed?.info?.tokenAmount?.amount || 0), 0);
        $("burnerMusdc").textContent = (musdcRaw / 1e6).toFixed(2);
      } catch (err) {
        logExec("Balance refresh error: " + (err?.message || err));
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
          logExec("Faucet returned HTTP " + r.status + ": " + (j.error || "failed"));
          $("execReceiptWrap").innerHTML = '<div class="notice warn"><strong>Faucet Notice (HTTP ' + escHtml(r.status) + '):</strong> ' + escHtml(j.error || "Rate-limited") + ' — Retry shortly or view verified receipts on <a href="/proof">/proof</a>.</div>';
          return;
        }
        const srcNote = j.source === "clearline_devnet_practice_reserve"
          ? " (ClearLine Devnet Practice Reserve — upstream PREDICT faucet hit 24h cap)"
          : j.source === "already_funded"
            ? " (Burner already funded on Devnet; 0 new tokens sent)"
            : " (PREDICT Devnet Faucet)";
        const statusStr = j.gasDrip?.sent ? " [" + (j.gasDrip.status || "sent") + "]" : "";
        logExec("Faucet OK" + srcNote + ": +" + j.musdc.amount + " mUSDC" + (j.gasDrip?.sol ? " +" + j.gasDrip.sol + " SOL" : "") + statusStr);
        $("execReceiptWrap").innerHTML = '<div class="notice ok"><strong>Devnet Burner Funded' + escHtml(srcNote) + ':</strong> '
          + (j.musdc.amount > 0 ? '+' + escHtml(j.musdc.amount) + ' mUSDC' : 'Existing ' + escHtml(j.musdc.existingBalanceUi ?? 0) + ' mUSDC ready')
          + (j.gasDrip?.sent && j.gasDrip.sol > 0 ? ' + ' + escHtml(j.gasDrip.sol) + ' SOL' : '')
          + escHtml(statusStr) + '. Click Preview &amp; Verify next.</div>';
        setTimeout(refreshBalances, 2000);
      } catch (err) {
        logExec("Faucet error: " + (err?.message || err));
      } finally {
        btn.disabled = false;
        btn.textContent = "1. Fund Devnet Burner (mUSDC + Micro-SOL)";
      }
    }

    function renderTxVerificationLinks(sig, cluster) {
      const qs = cluster === "mainnet-beta" ? "" : "?cluster=devnet";
      const rpcUrl = cluster === "mainnet-beta" ? "https://api.mainnet-beta.solana.com" : "https://api.devnet.solana.com";
      const url = "https://solscan.io/tx/" + encodeURIComponent(sig) + qs;
      return '<a href="' + url + '" target="_blank" class="mono">' + escHtml(sig.slice(0, 16)) + '…</a> '
        + '<button type="button" class="btn ghost tiny" data-copy-sig="' + escHtml(sig) + '">Copy TX</button> '
        + '<span class="xs muted mono">RPC: getTransaction("' + escHtml(sig.slice(0, 10)) + '…") @ ' + escHtml(rpcUrl.replace("https://", "")) + '</span>';
    }

    function wireCopySigButtons(container) {
      container.querySelectorAll("[data-copy-sig]").forEach((btn) => {
        btn.onclick = async () => {
          const val = btn.getAttribute("data-copy-sig");
          try {
            await navigator.clipboard.writeText(val);
            btn.textContent = "Copied ✓";
            setTimeout(() => (btn.textContent = "Copy TX"), 1500);
          } catch {
            btn.textContent = "Copy manually";
            logExec("TX Signature: " + val);
          }
        };
      });
    }

    async function prepareSwap(mode) {
      const cluster = currentCluster();
      await ensureClusterMarketsLoaded(currentAsset);
      if (cluster === "devnet" && !burner) await loadOrCreateBurner();

      // Strict client-side validation matching server [0.01, 200] & integer [10, 2000]
      const amountInUsdc = Number($("execSpend").value);
      const slippageBps = Number($("execSlip").value);
      if (!Number.isFinite(amountInUsdc) || amountInUsdc < 0.01 || amountInUsdc > 200) {
        $("execReceiptWrap").innerHTML = '<div class="notice err">Spend must be a finite number between 0.01 and 200.</div>';
        return;
      }
      if (!Number.isFinite(slippageBps) || !Number.isInteger(slippageBps) || slippageBps < 10 || slippageBps > 2000) {
        $("execReceiptWrap").innerHTML = '<div class="notice err">Slippage (bps) must be an integer between 10 and 2000.</div>';
        return;
      }

      clearPendingQuote();
      const myPrepareSeq = ++prepareSeq;
      const myFormVersion = execFormVersion;
      const myCluster = cluster;
      $("execReceiptWrap").innerHTML = "";
      const bNorm = $("btnPrepareNormal");
      const b6007 = $("btnPrepare6007");
      inFlightPrepareCount++;
      bNorm.disabled = true;
      b6007.disabled = true;

      const selectedExecVal = $("execMarket").value;
      const direction = $("execDir").value;
      const isMainnetDryRunOnly = cluster === "mainnet-beta" && !connectedMainnetWallet;

      try {
        let activeSigner;
        let dryRunPayerNote = "";
        if (cluster === "mainnet-beta") {
          if (connectedMainnetWallet?.pubkey) {
            activeSigner = connectedMainnetWallet.pubkey;
          } else {
            // Strict funded public Mainnet ATA lookup — fail closed (zero silent fallback to underfunded signer!)
            let drRes;
            let drJson = {};
            try {
              drRes = await fetch("/api/swap/dry-run-payer?minUsdc=" + encodeURIComponent(String(amountInUsdc)));
              drJson = await drRes.json().catch(() => ({}));
            } catch (err) {
              throw new Error("Unable to fetch public dry-run payer (" + (err?.message || err) + "). Connect Phantom/Solflare or retry.");
            }
            if (myPrepareSeq !== prepareSeq || myFormVersion !== execFormVersion || myCluster !== currentCluster()) {
              logExec("Discarded stale prepare after dry-run payer lookup (form/wallet/mode changed).");
              return;
            }
            if (!drRes.ok || !drJson.ok || !isValidSolanaPubkey(drJson.payer)) {
              const errMsg = drJson.error || ("No public dry-run ATA holds >= " + amountInUsdc + " USDC (HTTP " + drRes.status + "). Connect a funded Mainnet wallet or lower dry-run spend.");
              logExec("Dry-run prepare halted: " + errMsg);
              $("execReceiptWrap").innerHTML = '<div class="notice warn">' + escHtml(errMsg) + '</div>';
              return;
            }
            activeSigner = drJson.payer;
            dryRunPayerNote = " (public dry-run ATA: " + Number(drJson.ataUsdcUi).toFixed(2) + " USDC, sigVerify=false)";
          }
        } else {
          activeSigner = burner.pubkey;
        }

        if (myPrepareSeq !== prepareSeq || myFormVersion !== execFormVersion || myCluster !== currentCluster()) {
          logExec("Discarded stale prepare before request (form/wallet/mode changed).");
          return;
        }

        const payload = cluster === "mainnet-beta"
          ? { cluster, signer: activeSigner, marketPda: selectedExecVal, direction, amountInUsdc, slippageBps, mode: "normal" }
          : { cluster, signer: activeSigner, marketKey: selectedExecVal, direction, amountInUsdc, slippageBps, mode };

        logExec("Preparing fresh " + cluster + " " + mode + " GV1FMGHR::swap (" + direction + ", " + amountInUsdc + ")...");
        const r = await fetch("/api/swap/prepare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const j = await r.json();

        // Discard stale response if user edited form, switched wallet/mode, or triggered another Preview while in-flight!
        const walletChanged = myCluster === "mainnet-beta"
          ? (!isMainnetDryRunOnly && connectedMainnetWallet?.pubkey !== activeSigner) || (isMainnetDryRunOnly && Boolean(connectedMainnetWallet))
          : burner?.pubkey !== activeSigner;
        if (myPrepareSeq !== prepareSeq || myFormVersion !== execFormVersion || myCluster !== currentCluster() || walletChanged) {
          logExec("Discarded stale prepare response (form/wallet/mode changed while in-flight).");
          return;
        }

        if (!r.ok || !j.ok) {
          logExec("Prepare blocked: " + (j.error || ("HTTP " + r.status)));
          $("execReceiptWrap").innerHTML = '<div class="notice err">' + escHtml(j.error || "Prepare failed") + '</div>';
          return;
        }

        const msgBytes = b64ToBytes(j.messageBase64);
        const localMkt = cluster === "mainnet-beta"
          ? (MAINNET_POOLS || []).find((p) => p.marketPda === selectedExecVal)
          : DEVNET_MARKETS?.[selectedExecVal];
        if (!localMkt?.marketPda) throw new Error("Unknown local market selection: " + selectedExecVal);

        const expectedMint = cluster === "mainnet-beta" ? MANIFEST.mainnetCollateralMint : MANIFEST.collateralMint;
        const expectedDirByte = direction === "usdcToNo" ? 1 : 0;
        const expectedAmountRaw = Math.round(amountInUsdc * 1e6);
        const quotedOutRaw = Math.floor(Number(j.quote?.outRaw || 0));
        if (quotedOutRaw <= 0) throw new Error("Invalid quote outRaw");
        const localExpectedMinOut = mode === "test_6007"
          ? quotedOutRaw * 2
          : Math.floor((quotedOutRaw * (10000 - slippageBps)) / 10000);
        const allowedAtaOwners = [activeSigner, PROTOCOL_DAO_ID, localMkt.authority].filter(Boolean);
        const allowedAtaMints = [expectedMint, localMkt.yesMint, localMkt.noMint].filter(Boolean);

        // Independently verify all 12 accounts, writable/readonly header flags, and ATA ix bindings against trusted localMkt ONLY (zero trust in j.accounts!)
        const verified = verifySwapMessageLocal(msgBytes, {
          signer: activeSigner,
          market: localMkt.marketPda,
          collateralMint: expectedMint,
          yesMint: localMkt.yesMint,
          noMint: localMkt.noMint,
          vault: localMkt.vault,
          authority: localMkt.authority,
          dirByte: expectedDirByte,
          amountInRaw: expectedAmountRaw,
          minOutputRaw: localExpectedMinOut,
          allowedAtaOwners,
          allowedAtaMints,
          mode,
        });

        pendingPrepared = {
          id: ++quoteIdCounter,
          formVersion: myFormVersion,
          cluster,
          signerPubkey: activeSigner,
          data: j,
          msgBytes,
          blockhash: j.blockhash || "",
          preparedAtMs: Date.now(),
          mode,
        };
        const c = j.preSignCard;
        const unitLbl = c.unitLabel || (cluster === "mainnet-beta" ? "USDC" : "mUSDC");

        // Lock recommended signing ONLY when the exact recommended order tuple matches (shared with Manual Override check!)
        let driftNotice = "";
        let quoteDriftedBelowRec = false;
        const rec = currentData?.decision?.recommendedStrategy;
        const matchesRecOrder =
          mode === "normal" &&
          isMatchingRecommendedExecOrder(currentData, cluster, selectedExecVal, direction, amountInUsdc, slippageBps);
        if (matchesRecOrder) {
          const freshMinOutUi = localExpectedMinOut / 1e6;
          if (freshMinOutUi + 1e-6 < rec.coverMinOutputShares) {
            quoteDriftedBelowRec = true;
            driftNotice =
              '<div class="notice warn xs" style="margin-top:8px;margin-bottom:4px;">'
              + '<strong>Quote Drift — Signing Locked:</strong> Fresh live minOut (' + escHtml(freshMinOutUi.toFixed(4))
              + ' shares) is below evaluated recommendation (' + escHtml(rec.coverMinOutputShares.toFixed(4))
              + '). Re-evaluate live to confirm max-loss still holds before signing. '
              + '<button type="button" class="btn warn tiny" id="btnReEvalFromCard">Re-Evaluate Live Now</button></div>';
          }
        }

        let actionButtons = "";
        if (cluster === "mainnet-beta") {
          actionButtons =
            '<button class="btn blue" id="btnSimulateSwap" type="button">Run Mainnet RPC Simulation (sigVerify=false, $0)</button>'
            + (isMainnetDryRunOnly
              ? '<button class="btn primary" id="btnConnectFromCard" type="button">Connect Phantom / Solflare to Sign Live</button>'
              : '<button class="btn primary" id="btnConfirmSign" type="button"' + (quoteDriftedBelowRec ? ' disabled title="Quote drifted below decision minOut — Re-Evaluate first"' : '') + '>Confirm &amp; Sign Live Mainnet USDC Swap</button>');
        } else {
          actionButtons =
            '<button class="btn ' + (mode === "test_6007" ? "warn" : "primary") + '" id="btnConfirmSign" type="button"' + (quoteDriftedBelowRec ? ' disabled title="Quote drifted below decision minOut — Re-Evaluate first"' : '') + '>'
            + escHtml(mode === "test_6007" ? "Confirm & Broadcast 6007 Test (skipPreflight)" : "Confirm & Sign Devnet Swap")
            + '</button>';
        }

        $("preSignCardWrap").style.display = "block";
        $("preSignCardWrap").innerHTML =
          '<div class="presign-box">'
          + '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;"><strong>PRE-SIGN VERIFICATION CARD (' + escHtml(cluster === "mainnet-beta" ? "SOLANA MAINNET USDC" : (mode === "test_6007" ? "DELIBERATE 6007 TEST" : "DEVNET SWAP")) + ')</strong><span class="badge pass">✓ ALL 12 ACCOUNTS VERIFIED</span></div>'
          + '<div class="presign-grid">'
          + '<div>Cluster: <strong>' + escHtml(c.cluster) + '</strong></div>'
          + '<div>Program: <strong>' + escHtml(c.programId.slice(0, 10)) + '…</strong></div>'
          + '<div>Market: <strong>' + escHtml(c.marketName) + '</strong></div>'
          + '<div>Market PDA: <strong>' + escHtml(localMkt.marketPda.slice(0, 10)) + '…</strong></div>'
          + '<div>Collateral Mint: <strong>' + escHtml(expectedMint.slice(0, 10)) + '… (' + escHtml(unitLbl) + ')</strong></div>'
          + '<div>Signer: <strong>' + escHtml(activeSigner.slice(0, 10)) + '…' + escHtml(dryRunPayerNote) + '</strong></div>'
          + '<div>Max Spend: <strong>' + escHtml((expectedAmountRaw / 1e6).toFixed(4)) + ' ' + escHtml(unitLbl) + '</strong></div>'
          + '<div>Expected Out: <strong>' + escHtml((quotedOutRaw / 1e6).toFixed(4)) + ' ' + escHtml(c.tokenSide) + '</strong></div>'
          + '<div>Min Out (6007 Cap): <strong class="' + (mode === "test_6007" ? "warn-txt" : "pos") + '">' + escHtml((localExpectedMinOut / 1e6).toFixed(4)) + ' ' + escHtml(c.tokenSide) + '</strong></div>'
          + '<div>Price/Share · Cap: <strong>$' + escHtml((c.pricePerShare ?? 0).toFixed(4)) + ' · $' + escHtml((localExpectedMinOut > 0 ? expectedAmountRaw / localExpectedMinOut : 0).toFixed(4)) + '</strong></div>'
          + '</div>'
          + driftNotice
          + '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;">'
          + actionButtons
          + '<button class="btn danger" id="btnCancelSign" type="button">Cancel / Discard Quote</button>'
          + '</div></div>';

        if ($("btnConfirmSign")) $("btnConfirmSign").onclick = () => executePreparedSwap();
        if ($("btnSimulateSwap")) $("btnSimulateSwap").onclick = () => simulatePreparedSwap();
        if ($("btnConnectFromCard")) $("btnConnectFromCard").onclick = () => connectMainnetWallet();
        if ($("btnReEvalFromCard")) $("btnReEvalFromCard").onclick = () => { bumpExecForm("re-evaluating after quote drift"); runEvaluate(); };
        $("btnCancelSign").onclick = () => {
          bumpExecForm();
          logExec("User cancelled signing. Quote discarded; 0 transactions sent.");
          $("execReceiptWrap").innerHTML = '<div class="notice">Cancelled cleanly before signing. Zero transactions broadcast.</div>';
        };
        logExec("Local 12-account message check PASSED (" + cluster + "): market=" + verified.market.slice(0, 8) + "… mint=" + verified.collateralMint.slice(0, 8) + "… amt=" + verified.amountInRaw + " minOut=" + verified.minOutputRaw);
      } catch (err) {
        if (myPrepareSeq === prepareSeq) {
          logExec("Local verification/prepare error: " + (err?.message || err));
          $("execReceiptWrap").innerHTML = '<div class="notice err">' + escHtml(err?.message || err) + '</div>';
        }
      } finally {
        inFlightPrepareCount = Math.max(0, inFlightPrepareCount - 1);
        if (inFlightPrepareCount === 0 || myPrepareSeq === prepareSeq) {
          bNorm.disabled = false;
          b6007.disabled = false;
        }
      }
    }

    async function simulatePreparedSwap() {
      if (!pendingPrepared) return;
      const snap = { ...pendingPrepared };
      const mySimSeq = ++simulateSeq;
      const snapId = snap.id;
      const snapFormVer = snap.formVersion;
      const btn = $("btnSimulateSwap");
      if (btn) {
        btn.disabled = true;
        btn.textContent = "Simulating on Mainnet RPC...";
      }
      try {
        const r = await fetch("/api/swap/simulate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cluster: snap.cluster, messageBase64: snap.data.messageBase64 }),
        });
        const j = await r.json();
        // Discard stale simulation result if user changed form or prepared a newer quote while in-flight!
        if (mySimSeq !== simulateSeq || snapFormVer !== execFormVersion || !pendingPrepared || pendingPrepared.id !== snapId) {
          logExec("Discarded stale simulation response (quote changed while simulating).");
          return;
        }
        if (!r.ok || !j.ok) throw new Error(j.error || ("HTTP " + r.status));
        const passed = j.simulationPassed === true;
        const lastLog = Array.isArray(j.logs) && j.logs.length ? j.logs[j.logs.length - 1] : "no program logs";
        logExec("Mainnet simulateTransaction (SIMULATION_ONLY): passed=" + passed + " slot=" + j.slot + " CU=" + j.unitsConsumed + " pmAmmSuccess=" + j.pmAmmSucceeded + " err=" + JSON.stringify(j.err));
        lastReceiptWasSimulation = true;
        $("execReceiptWrap").innerHTML =
          '<div class="notice ' + (passed ? "ok" : "warn") + '">'
          + '<strong>Mainnet RPC Dry-Run Simulation — ' + (passed ? 'GV1FMGHR::swap PASSED' : 'DID NOT COMPLETE SWAP') + ' (SIMULATION_ONLY, NOT signed):</strong><br/>'
          + '<span class="mono xs">Slot ' + escHtml(j.slot) + ' · CU ' + escHtml(j.unitsConsumed ?? "null") + ' · pmAmmInvoked=' + escHtml(j.pmAmmInvoked) + ' · pmAmmSucceeded=' + escHtml(j.pmAmmSucceeded) + ' · err=' + escHtml(JSON.stringify(j.err)) + '</span>'
          + '<div class="mono xs muted" style="margin-top:4px;">Last log: ' + escHtml(lastLog) + '</div>'
          + (!passed ? '<div class="xs" style="margin-top:4px;">Note: Swap simulation requires SOL for fee/ATA rent and USDC inside the signer&apos;s canonical ATA (not a non-ATA collateral account). Connect Phantom/Solflare with SOL + ATA USDC to sign live.</div>' : '')
          + '</div>';
      } catch (err) {
        if (mySimSeq === simulateSeq && pendingPrepared?.id === snapId) {
          logExec("Simulation error: " + (err?.message || err));
          $("execReceiptWrap").innerHTML = '<div class="notice err">Simulation error: ' + escHtml(err?.message || err) + '</div>';
        }
      } finally {
        const curBtn = $("btnSimulateSwap");
        if (curBtn && pendingPrepared?.id === snapId) {
          curBtn.disabled = false;
          curBtn.textContent = "Run Mainnet RPC Simulation (sigVerify=false, $0)";
        }
      }
    }

    async function executePreparedSwap() {
      if (isExecutingSwap || !pendingPrepared) return;
      // Capture an immutable snapshot of quote, formVersion, and signer before any await!
      const snap = {
        id: pendingPrepared.id,
        formVersion: pendingPrepared.formVersion,
        cluster: pendingPrepared.cluster,
        signerPubkey: pendingPrepared.signerPubkey,
        mode: pendingPrepared.mode,
        preparedAtMs: pendingPrepared.preparedAtMs,
        blockhash: pendingPrepared.blockhash,
        msgBytes: new Uint8Array(pendingPrepared.msgBytes),
        mainnetWallet: connectedMainnetWallet ? { ...connectedMainnetWallet } : null,
        devnetBurner: burner ? { ...burner } : null,
      };

      const checkSnapStillValid = () => {
        if (snap.cluster !== currentCluster()) return "cluster changed";
        if (snap.formVersion !== execFormVersion) return "execution form modified";
        if (!pendingPrepared || pendingPrepared.id !== snap.id) return "quote superseded or cancelled";
        const curSigner = snap.cluster === "mainnet-beta" ? connectedMainnetWallet?.pubkey : burner?.pubkey;
        if (!curSigner || curSigner !== snap.signerPubkey) return "active wallet changed";
        const ageSec = (Date.now() - snap.preparedAtMs) / 1000;
        if (ageSec > 45) return "quote expired (" + ageSec.toFixed(0) + "s old)";
        return null;
      };

      const preErr = checkSnapStillValid();
      if (preErr) {
        clearPendingQuote(preErr);
        $("execReceiptWrap").innerHTML = '<div class="notice warn">Signing halted (' + escHtml(preErr) + '). Please click Preview &amp; Verify again.</div>';
        return;
      }

      isExecutingSwap = true;
      const btn = $("btnConfirmSign");
      const origLabel = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Signing & Verifying...";
      try {
        let wireBytes;
        if (snap.cluster === "mainnet-beta") {
          if (!snap.mainnetWallet) throw new Error("No Mainnet wallet connected");
          if (snap.mainnetWallet.kind === "standard") {
            const unsignedWire = new Uint8Array(1 + 64 + snap.msgBytes.length);
            unsignedWire[0] = 1;
            unsignedWire.set(snap.msgBytes, 65);
            const [signedOut] = await snap.mainnetWallet.wallet.features["solana:signTransaction"].signTransaction({
              transaction: unsignedWire,
              account: snap.mainnetWallet.account,
              chain: "solana:mainnet",
            });
            if (!signedOut?.signedTransaction) throw new Error("Wallet Standard did not return signedTransaction bytes");
            wireBytes = new Uint8Array(signedOut.signedTransaction);
          } else {
            const legacyTx = buildLegacyTxShim(snap.msgBytes, snap.signerPubkey, snap.blockhash);
            const signedObj = await snap.mainnetWallet.provider.signTransaction(legacyTx);
            if (signedObj instanceof Uint8Array) {
              wireBytes = new Uint8Array(signedObj);
            } else if (typeof signedObj?.serialize === "function") {
              wireBytes = new Uint8Array(signedObj.serialize());
            } else if (signedObj?.signatures?.[0] instanceof Uint8Array && signedObj.signatures[0].length === 64) {
              wireBytes = new Uint8Array(1 + 64 + snap.msgBytes.length);
              wireBytes[0] = 1;
              wireBytes.set(signedObj.signatures[0], 1);
              wireBytes.set(snap.msgBytes, 65);
            } else {
              throw new Error("Injected wallet returned unrecognized signed transaction format");
            }
          }
        } else {
          if (!snap.devnetBurner) throw new Error("Devnet burner missing");
          const sigBuf = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, snap.devnetBurner.privKey, snap.msgBytes));
          wireBytes = new Uint8Array(1 + 64 + snap.msgBytes.length);
          wireBytes[0] = 1;
          wireBytes.set(sigBuf, 1);
          wireBytes.set(snap.msgBytes, 65);
        }

        // Re-check state AFTER await sign, verify signed bytes + Ed25519 signature, AND re-check AGAIN immediately before sendTransaction!
        const postSignErr = checkSnapStillValid();
        if (postSignErr) {
          throw new Error("Broadcast aborted after signing because " + postSignErr + ". Zero transactions sent.");
        }
        await verifySignedWireLocal(wireBytes, snap.msgBytes, snap.signerPubkey);
        const preBroadcastErr = checkSnapStillValid();
        if (preBroadcastErr) {
          throw new Error("Broadcast aborted after signature verification because " + preBroadcastErr + ". Zero transactions sent.");
        }

        btn.textContent = "Broadcasting...";
        const skipPreflight = snap.cluster === "devnet" && snap.mode === "test_6007";
        logExec("Signed & post-sign verified locally (" + snap.cluster + "). Broadcasting via verified relay...");
        const txSig = await rpcCluster(snap.cluster, "sendTransaction", [bytesToB64(wireBytes), { encoding: "base64", skipPreflight, preflightCommitment: "confirmed" }]);
        logExec("Broadcast TX: " + txSig + " — polling confirmation...");

        let txInfo = null;
        for (let i = 0; i < 25; i++) {
          await new Promise((r) => setTimeout(r, 1200));
          const st = await rpcCluster(snap.cluster, "getSignatureStatuses", [[txSig], { searchTransactionHistory: true }]);
          const status = st?.value?.[0];
          if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) {
            txInfo = await rpcCluster(snap.cluster, "getTransaction", [txSig, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
            break;
          }
        }

        const linkHtml = renderTxVerificationLinks(txSig, snap.cluster);
        const expectedMint = snap.cluster === "mainnet-beta" ? MANIFEST.mainnetCollateralMint : MANIFEST.collateralMint;
        const unitLbl = snap.cluster === "mainnet-beta" ? "USDC" : "mUSDC";
        lastReceiptWasSimulation = false;

        if (!txInfo || !txInfo.meta) {
          logExec("UNCONFIRMED / PENDING: RPC did not return confirmed metadata within 30s for " + txSig);
          $("execReceiptWrap").innerHTML = '<div class="notice warn"><strong>Unconfirmed / Pending Receipt:</strong> ' + linkHtml + '<br/><span class="mono xs">Verify status on RPC before retrying.</span></div>';
        } else if (snap.mode === "test_6007") {
          const errStr = JSON.stringify(txInfo.meta.err);
          const customCode = Array.isArray(txInfo.meta.err?.InstructionError) ? txInfo.meta.err.InstructionError[1]?.Custom : null;
          const ok6007 = customCode === 6007;
          const pre = {}, post = {};
          for (const b of txInfo.meta.preTokenBalances || []) if (b.owner === snap.signerPubkey) pre[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
          for (const b of txInfo.meta.postTokenBalances || []) if (b.owner === snap.signerPubkey) post[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
          const zeroDelta = [...new Set([...Object.keys(pre), ...Object.keys(post)])].every((m) => (post[m] ?? 0n) === (pre[m] ?? 0n));
          logExec("On-chain 6007 test confirmed: err=" + errStr + " zeroDelta=" + zeroDelta);
          $("execReceiptWrap").innerHTML = '<div class="notice ' + (ok6007 && zeroDelta ? "ok" : "warn") + '"><strong>' + (ok6007 && zeroDelta ? "On-Chain 6007 Rejection Verified:" : "Unexpected 6007 Outcome:") + '</strong> ' + linkHtml + '<br/><span class="mono xs">Slot ' + escHtml(txInfo.slot) + ' · meta.err = ' + escHtml(errStr) + ' · zeroTokenDelta=' + escHtml(zeroDelta) + '</span></div>';
        } else if (txInfo.meta.err) {
          logExec("TX failed on-chain: " + JSON.stringify(txInfo.meta.err));
          $("execReceiptWrap").innerHTML = '<div class="notice err">Transaction failed on-chain: ' + linkHtml + ' · ' + escHtml(JSON.stringify(txInfo.meta.err)) + '</div>';
        } else {
          const pre = {}, post = {};
          for (const b of txInfo.meta.preTokenBalances || []) if (b.owner === snap.signerPubkey) pre[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
          for (const b of txInfo.meta.postTokenBalances || []) if (b.owner === snap.signerPubkey) post[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
          const nonZeroMints = [...new Set([...Object.keys(pre), ...Object.keys(post)])].filter((m) => (post[m] ?? 0n) !== (pre[m] ?? 0n));
          const deltas = nonZeroMints.map((m) => {
            const d = Number((post[m] ?? 0n) - (pre[m] ?? 0n)) / 1e6;
            const lbl = m === expectedMint ? unitLbl : "Outcome Shares";
            return (d >= 0 ? "+" : "") + d.toFixed(6) + " " + lbl;
          }).join(" · ");
          logExec("CONFIRMED " + snap.cluster + " Swap! TX=" + txSig + " · Slot=" + txInfo.slot + " · Deltas: " + (deltas || "none"));
          $("execReceiptWrap").innerHTML = '<div class="notice ' + (nonZeroMints.length > 0 ? "ok" : "warn") + '"><strong>CONFIRMED Live ' + escHtml(snap.cluster === "mainnet-beta" ? "Mainnet USDC" : "Devnet") + ' Swap!</strong> ' + linkHtml + '<br/><span class="mono xs">Slot ' + escHtml(txInfo.slot) + ' · Actual On-Chain Delta: ' + escHtml(deltas || "no non-zero delta parsed") + '</span></div>';
        }
        wireCopySigButtons($("execReceiptWrap"));
        if (pendingPrepared && pendingPrepared.id === snap.id) clearPendingQuote();
        if (snap.cluster === "mainnet-beta") refreshMainnetBalances();
        else refreshBalances();
      } catch (err) {
        logExec("Broadcast error: " + (err?.message || err));
        $("execReceiptWrap").innerHTML = '<div class="notice err">Broadcast error: ' + escHtml(err?.message || err) + '</div>';
      } finally {
        isExecutingSwap = false;
        if (btn) {
          btn.disabled = false;
          btn.textContent = origLabel;
        }
      }
    }

    async function switchMode(asset) {
      if (currentAsset === asset) return;
      currentAsset = asset;
      currentFundingUsd = 0;
      bumpExecForm("switched mode to " + asset);
      $("execReceiptWrap").innerHTML = "";
      $("inMaxLoss").value = "";
      $("chkStress").checked = false;
      $("stressInputs").style.display = "none";
      await ensureClusterMarketsLoaded(asset);
      if (currentAsset !== asset) return;
      populateMarketDropdowns();
      if (asset === "AVGO") loadOrCreateBurner().then(refreshBalances);
      runEvaluate({ allowAutoWallet: true });
    }

    // ---- INIT & BINDINGS ----
    populateMarketDropdowns();
    initPresetWallets();
    syncInputsFromUrlOrData(INITIAL_PAYLOAD);
    if (INITIAL_PAYLOAD?.error) {
      renderErrorState(INITIAL_PAYLOAD.error, INITIAL_PAYLOAD);
    } else {
      try { lastEvaluatedQueryString = buildQueryParams({ allowAutoWallet: true }).toString(); } catch {}
      renderAll(INITIAL_PAYLOAD);
    }
    if (currentAsset === "AVGO") loadOrCreateBurner().then(refreshBalances);

    $("btnModeSol").onclick = () => switchMode("SOL");
    $("btnModeAvgo").onclick = () => switchMode("AVGO");
    $("btnSwitchToDevnetSandbox").onclick = () => switchMode("AVGO");
    $("btnEvaluate").onclick = () => runEvaluate();
    $("inMarket").onchange = () => { $("inMaxLoss").value = ""; runEvaluate(); };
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

    // Snapshot-locked truthful Clipboard copy (exports exact query that produced currentData)
    $("btnCopyUrl").onclick = async () => {
      if (!currentData || !lastEvaluatedQueryString) return;
      const u = location.origin + "/?" + lastEvaluatedQueryString;
      try {
        if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
        await navigator.clipboard.writeText(u);
        $("btnCopyUrl").textContent = "Copied URL ✓";
        setTimeout(() => ($("btnCopyUrl").textContent = "Copy Shareable Case URL"), 1800);
      } catch {
        $("copyFallbackWrap").style.display = "block";
        $("copyFallbackWrap").innerHTML = '<div class="notice warn xs">Clipboard permission blocked — copy URL manually: <input type="text" readonly value="' + escHtml(u) + '" style="width:100%;margin-top:4px;font-size:11.5px;" onclick="this.select()" /></div>';
      }
    };

    $("btnDownloadJson").onclick = () => {
      if (!currentData) return;
      const blob = new Blob([JSON.stringify(currentData, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "clearline-" + (currentData.asset || "avgo").toLowerCase() + "-decision.json";
      a.click();
    };

    // Auto-invalidate pending quote AND in-flight prepare/simulate requests whenever execution form inputs change!
    ["execMarket", "execDir", "execSpend", "execSlip"].forEach((id) => {
      const onExecEdit = () => {
        bumpExecForm("execution form modified (" + id + ")");
        const rec = currentData?.decision?.recommendedStrategy;
        if (rec?.coverSpendMusdc > 0 && (currentData?.decision?.verdict === "COVER" || currentData?.decision?.verdict === "TRIM_AND_COVER_BLEND")) {
          const recSpend = Number(Math.min(200, Math.max(0.01, Number(rec.coverSpendMusdc))).toFixed(4));
          const stillMatches = isMatchingRecommendedExecOrder(
            currentData,
            currentCluster(),
            $("execMarket").value,
            $("execDir").value,
            Number($("execSpend").value),
            Number($("execSlip").value),
          );
          if (!stillMatches) {
            $("execSyncBanner").innerHTML =
              '<div class="notice warn xs"><strong>Manual Override:</strong> Form inputs differ from recommended '
              + escHtml(currentData.decision.verdict) + ' (' + escHtml(recSpend.toFixed(4)) + ' ' + escHtml(currentData.decision.coverUnit || "USDC") + '). '
              + '<button type="button" class="btn ghost tiny" id="btnResetExecRec">Reset to Recommended</button></div>';
            if ($("btnResetExecRec")) $("btnResetExecRec").onclick = () => renderAll(currentData);
          }
        }
      };
      $(id).addEventListener("change", onExecEdit);
      $(id).addEventListener("input", onExecEdit);
    });

    $("btnConnectWallet").onclick = connectMainnetWallet;
    $("btnRefreshMnBal").onclick = refreshMainnetBalances;
    $("btnFundBurner").onclick = fundBurner;
    $("btnRefreshBal").onclick = refreshBalances;
    $("btnNewBurner").onclick = () => loadOrCreateBurner(true).then(refreshBalances);
    $("btnPrepareNormal").onclick = () => prepareSwap("normal");
    $("btnPrepare6007").onclick = () => prepareSwap("test_6007");
  </script>
</body>
</html>`;
}

export function renderProofPage(manifest, liveCheck, liveMainnetCheck = null) {
  const mkts = liveCheck?.markets || {};
  const mnPools = liveMainnetCheck?.pools || [];
  const lc = manifest.shortLifecycle;
  const ctrl = manifest.timelockController;

  const mainnetRows = mnPools
    .map(
      (m) => `
      <tr>
        <td><strong>SOL &gt; $${esc(m.strikeUsd)}</strong><div class="xs muted">${esc(m.name)}</div></td>
        <td class="mono xs"><a href="${solscanAddr(m.marketPda, "mainnet-beta")}" target="_blank">${esc(shortAddr(m.marketPda))}</a></td>
        <td><span class="badge ${m.tradable ? "pass" : "warn"}">${esc(m.liveStatus)}</span></td>
        <td class="mono xs">${esc(m.authorityType || "PREDICT Mainnet Resolver")}<div class="muted">${esc(shortAddr(m.authority))}</div></td>
        <td class="mono xs nowrap">YES $${(m.spotPriceYes ?? 0).toFixed(4)} / NO $${(m.spotPriceNo ?? 0).toFixed(4)}<div class="muted">L_eff ${m.lEffUi ?? 0} · Vault ${m.vaultUsdcUi ?? "—"} USDC</div></td>
        <td class="mono xs nowrap">${esc(m.endIso)}</td>
      </tr>`,
    )
    .join("");

  const marketRows = Object.values(mkts)
    .map(
      (m) => `
      <tr>
        <td><strong>${esc(m.role)}</strong><div class="xs muted">${esc(m.name)}</div></td>
        <td class="mono xs"><a href="${solscanAddr(m.marketPda)}" target="_blank">${esc(shortAddr(m.marketPda))}</a></td>
        <td><span class="badge ${m.tradable ? "pass" : m.resolved ? "info" : "warn"}">${esc(m.liveStatus)}</span></td>
        <td class="mono xs">${esc(m.authorityType || "EOA")}<div class="muted">${esc(shortAddr(m.authority))}</div></td>
        <td class="mono xs nowrap">${esc(m.endIso)}<div class="muted">${m.secondsLeft > 0 ? Math.round(m.secondsLeft / 3600) + "h left" : "closed"}</div></td>
        <td class="mono xs nowrap">YES $${(m.spotPriceYes ?? 0).toFixed(4)}<div class="muted">L_eff ${m.lEffUi ?? 0}</div></td>
        <td class="mono xs nowrap">${m.createSignature ? `<a href="${solscanTx(m.createSignature)}" target="_blank">${esc(shortAddr(m.createSignature))}</a>` : "—"}</td>
      </tr>`,
    )
    .join("");

  const receiptRows = [];
  if (manifest.markets?.avgoEarnings?.createSignature) {
    receiptRows.push({
      step: "Create & Seed AVGO Earnings Market (200 mUSDC)",
      label: "deployer_seed",
      signer: manifest.markets.avgoEarnings.authority,
      sig: manifest.markets.avgoEarnings.createSignature,
      proof: `PDA ${shortAddr(manifest.markets.avgoEarnings.marketPda)} · Cutoff Dec 9 20:55 UTC (EOA pre-Gate-2)`,
    });
  }
  if (manifest.markets?.avgoPractice?.createSignature) {
    receiptRows.push({
      step: "Create & Seed AVGO Practice Market (350 mUSDC)",
      label: "deployer_seed",
      signer: manifest.markets.avgoPractice.authority,
      sig: manifest.markets.avgoPractice.createSignature,
      proof: `PDA ${shortAddr(manifest.markets.avgoPractice.marketPda)} · Open past Dec 15 judging (EOA pre-Gate-2)`,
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
    if (b.freshZeroSolBurnerSwap) {
      const f = b.freshZeroSolBurnerSwap;
      const side = f.outcomeSide || (f.direction === "usdcToYes" ? "YES" : "NO");
      receiptRows.push({
        step: `Fresh 0-SOL Browser Burner — 0.007 SOL Top-Up + Live Swap (2 mUSDC → ${side})`,
        label: f.label,
        signer: f.signer,
        sig: f.signature,
        proof: `Slot ${f.slot} · 0→7,000,000 lamports funding (${shortAddr(f.fundingSignature)}) · Actual −2.000000 mUSDC / +${f.actualOutUi ?? f.actualNoOutUi} ${side}`,
      });
    }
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
  <link rel="icon" href="/favicon.ico" type="image/svg+xml" />
  <title>ClearLine — Live Mainnet &amp; Devnet RPC Proof &amp; Receipts</title>
  <style>${SHARED_CSS}</style>
</head>
<body>
  <div class="wrap">
    <header class="top">
      <div class="brand">
        <div class="logo">CL</div>
        <div>
          <h1>ClearLine — Proof &amp; Independent Verification</h1>
          <div class="sub">Live Solana Mainnet 5-Strike SOL Ladder + Devnet AVGO &amp; 2-PDA Timelock Controller Receipts</div>
        </div>
      </div>
      <nav class="tabs">
        <a href="/">Decision Desk</a>
        <a href="/proof" class="active">Proof &amp; Receipts</a>
        <a href="/api/proof.json" target="_blank">Download proof.json</a>
        <a href="${esc(manifest.repoUrl)}" target="_blank">GitHub Repo</a>
      </nav>
    </header>

    <section class="card">
      <h2>Deployment &amp; Program Identity</h2>
      <div class="kpi-row">
        <div class="kpi"><div class="k">Mode 1 (Mainnet)</div><div class="v xs">SOL 5-Strike · USDC</div></div>
        <div class="kpi"><div class="k">Mode 2 (Devnet)</div><div class="v xs">AVGO + 2-PDA Controller</div></div>
        <div class="kpi"><div class="k">PREDICT Program</div><div class="v xs"><a href="${solscanAddr(manifest.programId, "mainnet-beta")}" target="_blank">${esc(shortAddr(manifest.programId))}</a></div></div>
        <div class="kpi"><div class="k">Mainnet RPC Slot</div><div class="v">${esc(liveMainnetCheck?.mainnetSlot ?? "—")}</div></div>
        <div class="kpi"><div class="k">Devnet RPC Slot</div><div class="v">${esc(liveCheck?.devnetSlot ?? "—")}</div></div>
        <div class="kpi"><div class="k">Live Build SHA</div><div class="v xs">${esc((manifest.buildCommitSha || manifest.commitSha || "").slice(0, 12) || "uncommitted")}</div></div>
        <div class="kpi"><div class="k">Proof Captured SHA</div><div class="v xs">${esc((manifest.proofCapturedCommit || manifest.commitSha || "").slice(0, 12) || "uncommitted")}</div></div>
      </div>
    </section>

    <section class="card" style="border-color:rgba(16,185,129,0.45);">
      <h2>Mode 1 — Live Solana Mainnet 5-Strike SOL Ladder (<span class="mono">EPjFWdd5… USDC</span>)</h2>
      <div class="xs muted" style="margin-bottom:10px;">
        Read directly from Solana Mainnet RPC via <span class="mono">getMultipleAccounts</span> on every request. Zero founder seed capital spent: ClearLine routes into PREDICT's official pre-seeded Mainnet SOL Dec 15 pools and discloses exact resolver authority &amp; basis risk.
      </div>
      <div style="overflow-x:auto;">
        <table>
          <thead>
            <tr><th>Strike &amp; Name</th><th>Mainnet Pool PDA</th><th>Live Status</th><th>Authority &amp; Settlement</th><th>Spot / Vault / L_eff</th><th>Cutoff (UTC)</th></tr>
          </thead>
          <tbody>${mainnetRows || '<tr><td colspan="6" class="muted">Mainnet RPC temporarily unavailable.</td></tr>'}</tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <h2>Mode 2 — Live Devnet RPC-Checked Market Roles &amp; Authorities</h2>
      <div class="xs muted" style="margin-bottom:10px;">
        Explicitly distinguishes Pre-Gate-2 EOA markets (<span class="mono">34juMm…</span>) from the Gate 2 2-PDA Timelock Controller locked market (<span class="mono">3iK1G5…</span>).
      </div>
      <div style="overflow-x:auto;">
        <table>
          <thead>
            <tr><th>Role &amp; Name</th><th>Market PDA</th><th>Live Status</th><th>Authority Model</th><th>Trading Cutoff (UTC)</th><th>Spot / L_eff</th><th>Create TX</th></tr>
          </thead>
          <tbody>${marketRows || '<tr><td colspan="7" class="muted">No markets configured yet.</td></tr>'}</tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <h2>Verified Solana Devnet Transaction Receipts</h2>
      <div class="xs muted" style="margin-bottom:10px;">
        Internal QA / deployer seed transactions are explicitly separated from external user runs. Because Solscan may rate-limit automated requests, every signature also has a copy button for direct RPC verification via <span class="mono">getTransaction</span>.
      </div>
      <div style="overflow-x:auto;">
        <table>
          <thead>
            <tr><th>Step</th><th>Label</th><th>Signer</th><th>Solscan Devnet TX &amp; Copy</th><th>Verified On-Chain Proof</th></tr>
          </thead>
          <tbody>
            ${receiptRows
              .map(
                (r) => `
              <tr>
                <td><strong>${esc(r.step)}</strong></td>
                <td><span class="badge ${r.label.includes("6007") ? "warn" : "info"}">${esc(r.label)}</span></td>
                <td class="mono xs nowrap"><a href="${solscanAddr(r.signer)}" target="_blank">${esc(shortAddr(r.signer))}</a></td>
                <td class="mono xs nowrap"><a href="${solscanTx(r.sig)}" target="_blank">${esc(shortAddr(r.sig))}</a> <button type="button" class="btn ghost tiny" onclick="navigator.clipboard?.writeText('${esc(r.sig)}').then(()=>{this.textContent='✓'}).catch(()=>{})">Copy</button></td>
                <td class="mono xs">${esc(r.proof)}</td>
              </tr>`,
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <h2>AVGO Earnings Resolution Contract (Deterministic Candle Spec)</h2>
      <pre class="log-box" style="max-height:320px;">${esc(JSON.stringify(earningsRule || {}, null, 2))}</pre>
    </section>

    ${
      ctrl?.programId
        ? `
    <section class="card" style="border-color:rgba(16,185,129,0.45);">
      <h2>Gate 2 — On-Chain 2-PDA Timelock &amp; Exact-Candle Controller (<span class="mono">clearline_timelock</span>)</h2>
      <div class="kpi-row" style="margin-bottom:10px;">
        <div class="kpi"><div class="k">Controller Program ID</div><div class="v xs"><a href="${solscanAddr(ctrl.programId)}" target="_blank">${esc(shortAddr(ctrl.programId))}</a></div></div>
        <div class="kpi"><div class="k">Locked Market PDA</div><div class="v xs"><a href="${solscanAddr(ctrl.lockedMarket.marketPda)}" target="_blank">${esc(shortAddr(ctrl.lockedMarket.marketPda))}</a></div></div>
        <div class="kpi"><div class="k">0-Byte Authority PDA</div><div class="v xs"><a href="${solscanAddr(ctrl.lockedMarket.marketAuthorityPda)}" target="_blank">${esc(shortAddr(ctrl.lockedMarket.marketAuthorityPda))}</a></div></div>
        <div class="kpi"><div class="k">Timelock Gap</div><div class="v">${esc(ctrl.lockedMarket.gapSeconds)}s</div></div>
        <div class="kpi"><div class="k">Measured Init Rent</div><div class="v">${esc((ctrl.lockedMarket.measuredInitNetLamports / 1e9).toFixed(5))} SOL</div></div>
      </div>
      <div class="notice ok small" style="margin-bottom:0;">
        <strong>Trust &amp; Upgrade Authority Disclosure:</strong> ${esc(ctrl.upgradeAuthorityDisclosure)}
      </div>
    </section>
    `
        : ""
    }

    <section class="card">
      <h2>Honest Disclosures &amp; Verification Command</h2>
      <div class="notice">
        <div class="small"><strong>Cost &amp; Data Integrity:</strong> ${esc(manifest.disclosures?.costBudget)}</div>
        <div class="small" style="margin-top:4px;"><strong>Units:</strong> Mode 1 (SOL Mainnet Ladder) uses live Mainnet USD &amp; live Mainnet USDC (<span class="mono">EPjFWdd5…</span>); Mode 2 (AVGO Devnet) uses Mainnet read-only perp USD &amp; Devnet test <span class="mono">mUSDC</span>.</div>
        <div class="small" style="margin-top:4px;"><strong>QA Labeling:</strong> ${esc(manifest.disclosures?.internalQaVsExternal)}</div>
        <div class="small" style="margin-top:4px;"><strong>Liquidation &amp; Settlement Boundary:</strong> ${esc(manifest.disclosures?.liquidationBoundary)} PREDICT Mainnet SOL pools are settled off-chain by authority <span class="mono">5tiDSgjj…</span> without an integrated on-chain oracle.</div>
      </div>
      <div class="mono xs" style="background:#050911;padding:10px;border-radius:8px;border:1px solid var(--border);">
        npm run verify:submission -- --url "${esc(manifest.deploymentUrl)}" --manifest proof/submission.json
      </div>
    </section>
  </div>
</body>
</html>`;
}
