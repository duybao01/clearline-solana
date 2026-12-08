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
  --bg: #090A0C;
  --panel: #101216;
  --panel2: #161920;
  --inset: #0C0E12;
  --border: #232730;
  --border-strong: #323846;
  --text: #EEF0F4;
  --muted: #8A93A6;
  --accent: #71D6AF;
  --accent-dim: rgba(113, 214, 175, 0.11);
  --blue: #93B8E8;
  --blue-dim: rgba(147, 184, 232, 0.11);
  --amber: #E5B76B;
  --amber-dim: rgba(229, 183, 107, 0.11);
  --red: #F17D70;
  --red-dim: rgba(241, 125, 112, 0.11);
  --purple: #C4B5E0;
  --mono: ui-monospace, "Cascadia Mono", SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  --sans: system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}
* { box-sizing: border-box; }
html, body {
  max-width: 100%;
  overflow-x: hidden;
}
body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font-family: var(--sans);
  font-variant-numeric: tabular-nums;
  line-height: 1.43;
  font-size: 14px;
  -webkit-font-smoothing: antialiased;
}
a { color: var(--blue); text-decoration: none; }
a:hover { text-decoration: underline; }
.wrap { max-width: 1240px; width: 100%; margin: 0 auto; padding: 16px 20px 56px; overflow-x: hidden; }
header.top {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
  gap: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--border); margin-bottom: 14px;
}
.brand { display: flex; align-items: center; gap: 11px; min-width: 0; }
.logo {
  width: 32px; height: 32px; border-radius: 4px; flex: 0 0 32px;
  background: var(--panel2); border: 1px solid var(--border-strong); border-left: 3px solid var(--accent);
  display: grid; place-items: center; font-weight: 800; color: var(--text);
  font-family: var(--mono); font-size: 13px; letter-spacing: 0.04em;
}
.brand h1 { margin: 0; font-size: 17px; font-weight: 700; letter-spacing: -0.015em; }
.brand .sub { font-size: 12px; color: var(--muted); }
.pills { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.pill {
  font-size: 11px; padding: 3px 8px; border-radius: 2px; border: 1px solid var(--border);
  background: var(--panel); color: var(--muted); font-family: var(--mono); letter-spacing: 0.02em;
}
.pill.green { border-color: rgba(113,214,175,0.42); color: var(--accent); background: var(--accent-dim); }
.pill.amber { border-color: rgba(229,183,107,0.42); color: var(--amber); background: var(--amber-dim); }
.pill.red { border-color: rgba(241,125,112,0.42); color: var(--red); background: var(--red-dim); }
.mode-bar {
  display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 14px;
  padding: 8px 10px; border-radius: 4px; border: 1px solid var(--border); background: var(--panel);
  align-items: center; justify-content: space-between;
}
.mode-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.mode-btn {
  padding: 7px 12px; border-radius: 4px; border: 1px solid var(--border);
  background: var(--inset); color: var(--muted); font-size: 12.5px; font-weight: 600;
  cursor: pointer; display: inline-flex; align-items: center; gap: 8px; transition: border-color 120ms ease, color 120ms ease;
}
.mode-btn:hover { color: var(--text); border-color: var(--border-strong); }
.mode-btn.active-main { background: var(--accent-dim); border-color: var(--accent); color: var(--text); }
.mode-btn.active-dev { background: var(--amber-dim); border-color: var(--amber); color: var(--text); }
nav.tabs { display: flex; gap: 6px; flex-wrap: wrap; }
nav.tabs a, .btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 7px 12px; border-radius: 4px;
  border: 1px solid var(--border); background: var(--panel2); color: var(--text);
  font-size: 12.5px; font-weight: 600; cursor: pointer; text-decoration: none;
  transition: border-color 120ms ease, background 120ms ease;
}
nav.tabs a:hover, .btn:hover:not(:disabled) { border-color: var(--border-strong); text-decoration: none; }
nav.tabs a.active, .btn.primary {
  background: var(--accent); color: #06140F; border-color: var(--accent); font-weight: 700;
}
.btn.blue { background: var(--blue-dim); color: var(--blue); border-color: rgba(147,184,232,0.45); }
.btn.warn { background: var(--amber-dim); color: var(--amber); border-color: rgba(229,183,107,0.45); }
.btn.danger { background: var(--red-dim); color: var(--red); border-color: rgba(241,125,112,0.45); }
.btn.ghost { background: transparent; color: var(--muted); }
.btn.ghost:hover:not(:disabled) { color: var(--text); background: var(--panel2); }
.btn.tiny { padding: 3px 7px; font-size: 11px; border-radius: 2px; }
.btn:disabled { opacity: 0.4; cursor: not-allowed; }
.hero-split {
  display: grid; grid-template-columns: minmax(0, 1.48fr) minmax(0, 1fr);
  gap: 16px; align-items: start; margin-bottom: 16px;
}
.hero-split.single { grid-template-columns: minmax(0, 1fr); }
.hero-left { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.hero-right { min-width: 0; }
@media (max-width: 1079px) { .hero-split { grid-template-columns: minmax(0, 1fr); } }
.card {
  background: var(--panel); border: 1px solid var(--border); border-radius: 4px;
  padding: 14px 16px; margin-bottom: 16px; min-width: 0; overflow-x: hidden;
}
.hero-split .card { margin-bottom: 0; }
.card h2, .card h3 {
  margin: 0 0 10px; font-size: 13.5px; font-weight: 700; letter-spacing: 0.01em; color: var(--text);
}
.section-kicker {
  font-size: 11px; font-family: var(--mono); text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted);
}
.sub-pane { padding-top: 12px; margin-top: 12px; border-top: 1px solid var(--border); min-width: 0; }
.sub-pane.first { padding-top: 0; margin-top: 0; border-top: none; }
.grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.grid-2 > *, .grid-3 > *, .grid-4 > * { min-width: 0; }
.nowrap { white-space: nowrap; }
.grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 960px) { .grid-4, .grid-3, .grid-2 { grid-template-columns: 1fr; } }
.mono { font-family: var(--mono); font-variant-numeric: tabular-nums; }
.muted { color: var(--muted); }
.small { font-size: 12.5px; }
.xs { font-size: 11.5px; }
.pos { color: var(--accent); }
.neg { color: var(--red); }
.warn-txt { color: var(--amber); }
.accent-readout { color: var(--blue); }
.kpi-row { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 10px; }
.kpi {
  background: var(--inset); border: 1px solid var(--border); border-radius: 4px;
  padding: 7px 10px; min-width: 0; flex: 1 1 130px; max-width: 100%;
}
.kpi .k { font-size: 10.5px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.08em; font-family: var(--mono); }
.kpi .v { font-size: 13px; font-weight: 700; font-family: var(--mono); margin-top: 3px; overflow-wrap: anywhere; }
.telemetry-strip {
  display: grid; grid-template-columns: repeat(6, minmax(0, 1fr));
  border: 1px solid var(--border); border-radius: 4px; background: var(--panel);
  margin-bottom: 16px; overflow: hidden;
}
.telemetry-cell {
  padding: 8px 12px; min-height: 52px; border-right: 1px solid var(--border);
  display: flex; flex-direction: column; justify-content: center; min-width: 0;
}
.telemetry-cell:last-child { border-right: none; }
.telemetry-cell .k { font-size: 10px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.08em; font-family: var(--mono); }
.telemetry-cell .v { font-size: 12.5px; font-weight: 700; font-family: var(--mono); margin-top: 2px; overflow-wrap: anywhere; }
@media (max-width: 960px) {
  .telemetry-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .telemetry-cell { border-bottom: 1px solid var(--border); }
  .telemetry-cell:nth-child(2n) { border-right: none; }
}
input, select {
  background: var(--inset); color: var(--text); border: 1px solid var(--border);
  border-radius: 4px; padding: 7px 9px; font-size: 13px; font-family: var(--mono);
  max-width: 100%;
}
input:focus, select:focus { outline: 1px solid var(--accent); border-color: var(--accent); }
.form-row { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; max-width: 100%; }
.field { display: flex; flex-direction: column; gap: 4px; min-width: 0; max-width: 100%; }
.field label { font-size: 11px; color: var(--muted); font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; font-family: var(--mono); }
@media (max-width: 640px) {
  .wrap { padding: 12px 12px 48px; }
  .presign-grid { grid-template-columns: 1fr; }
  .form-row .field { width: 100% !important; min-width: 0 !important; flex: 1 1 100% !important; }
  .mode-btn, nav.tabs a, .btn:not(.tiny) { min-height: 44px; }
}
.verdict-box {
  border-radius: 4px; padding: 14px 16px; border: 1px solid var(--border);
  border-left: 3px solid var(--accent); background: var(--panel);
  margin-bottom: 0;
}
.verdict-box.none { border-left-color: var(--red); border-color: rgba(241,125,112,0.38); }
.verdict-box.stop { border-left-color: var(--amber); border-color: rgba(229,183,107,0.38); }
.verdict-headline {
  margin: 8px 0 6px; font-size: 28px; line-height: 1.15; font-weight: 800;
  letter-spacing: -0.02em; font-family: var(--mono); color: var(--text);
}
@media (max-width: 640px) { .verdict-headline { font-size: 22px; } }
.strat-card {
  background: var(--panel); border: 1px solid var(--border); border-radius: 4px; padding: 12px 14px;
  display: flex; flex-direction: column; gap: 8px;
}
.strat-card.winner { border-color: var(--accent); border-top: 2px solid var(--accent); background: #12171A; }
.strat-card.ineligible { opacity: 0.84; border-color: rgba(241,125,112,0.3); }
.badge {
  display: inline-block; font-size: 10.5px; font-weight: 700; padding: 2px 6px; border-radius: 2px;
  font-family: var(--mono); text-transform: uppercase; letter-spacing: 0.04em;
}
.badge.pass { background: var(--accent-dim); color: var(--accent); border: 1px solid rgba(113,214,175,0.38); }
.badge.fail { background: var(--red-dim); color: var(--red); border: 1px solid rgba(241,125,112,0.38); }
.badge.info { background: var(--blue-dim); color: var(--blue); border: 1px solid rgba(147,184,232,0.35); }
.badge.warn { background: var(--amber-dim); color: var(--amber); border: 1px solid rgba(229,183,107,0.38); }
.chart-legend {
  display: flex; flex-wrap: wrap; gap: 10px 16px; margin-top: 8px; padding-top: 8px;
  border-top: 1px solid var(--border); font-family: var(--mono); font-size: 11px; color: var(--muted);
}
.chart-legend-item { display: inline-flex; align-items: center; gap: 6px; }
.chart-swatch { display: inline-block; width: 16px; height: 2px; }
.cliff-strip {
  display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: center;
  padding: 6px 10px; margin-bottom: 8px; border-radius: 4px;
  background: var(--inset); border: 1px solid var(--border); font-family: var(--mono); font-size: 11.5px;
}
.cliff-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 5px; vertical-align: middle; }
.cliff-dot.open { background: var(--bg); border: 1.8px solid var(--amber); }
.cliff-dot.closed { background: var(--accent); border: 1px solid var(--accent); }
.table-scroll-hint { display: none; font-family: var(--mono); font-size: 11px; color: var(--muted); margin-bottom: 6px; }
@media (max-width: 768px) { .table-scroll-hint { display: block; } }
table { width: 100%; border-collapse: collapse; font-size: 12.5px; font-variant-numeric: tabular-nums; }
th, td { text-align: left; padding: 8px 8px; border-bottom: 1px solid var(--border); }
tbody tr { min-height: 40px; }
th { color: var(--muted); font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.07em; font-family: var(--mono); background: var(--inset); }
table.compact { font-size: 11.5px; }
table.compact th, table.compact td { padding: 6px 5px; white-space: nowrap; }
tr.highlight-pin { background: rgba(241,125,112,0.08); }
tr.highlight-touch { background: rgba(229,183,107,0.08); }
tr.highlight-best { background: rgba(113,214,175,0.08); }
.notice {
  border-radius: 4px; padding: 9px 11px; font-size: 12.5px; border: 1px solid var(--border);
  border-left: 2px solid var(--blue); background: var(--inset); margin-bottom: 10px;
}
.notice.warn { border-left-color: var(--amber); border-color: rgba(229,183,107,0.35); color: #F2D7A4; }
.notice.err { border-left-color: var(--red); border-color: rgba(241,125,112,0.38); color: #F9B8B0; }
.notice.ok { border-left-color: var(--accent); border-color: rgba(113,214,175,0.38); color: #BCEAD8; }
.presign-box {
  background: var(--inset); border: 1px solid var(--border-strong); border-left: 3px solid var(--blue); border-radius: 4px;
  padding: 11px 12px; margin-top: 10px; font-family: var(--mono); font-size: 12px;
}
.presign-grid { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 6px 12px; margin: 8px 0; }
.log-box {
  background: var(--inset); border: 1px solid var(--border); border-radius: 4px;
  padding: 10px; font-family: var(--mono); font-size: 11.5px; max-height: 220px;
  overflow-y: auto; white-space: pre-wrap; margin-top: 10px; color: #C5CDD9;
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
    <div id="liveTxStatusBar"></div>

    <!-- ABOVE-THE-FOLD HERO: 60:40 VERDICT + PIN-RISK CLIFF (LEFT) | ATOMIC EXECUTION HUB (RIGHT) -->
    <div class="hero-split" id="heroSplit">
      <div class="hero-left">
        <div id="verdictContainer"></div>
        <section class="card" id="pinRiskChartCard">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
            <h2 style="margin:0;">Pin-Risk Cliff &amp; Unified Baseline Mark (<span class="mono">S0</span>)</h2>
            <span class="xs mono muted" id="cliffUnitTag"></span>
          </div>
          <div id="pinRiskChartWrap" style="overflow-x:auto;"></div>
        </section>
      </div>

      <!-- RIGHT: V2 SOLANA-ONLY ATOMIC COMPOSABILITY HUB (SOL MAINNET MODE ONLY) -->
      <div class="hero-right">
        <section class="card" id="v2AtomicSection" style="display:none;border-color:rgba(113,214,175,0.35);">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
            <h2 style="margin:0;">Solana Atomic Execution Hub <span class="xs mono muted">(&lt;=1,232B · &lt;=1.4M CU)</span></h2>
            <span class="badge pass">BOTH LEGS COMMIT TOGETHER</span>
          </div>

          <!-- TOP PANE: ATOMIC CROSS-PROTOCOL BLEND (PHOENIX PERP + PREDICT PM-AMM) -->
          <div class="sub-pane first">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:5px;flex-wrap:wrap;">
              <strong style="font-size:13px;">Atomic Cross-Protocol Blend (Phoenix Trim + PREDICT Cover)</strong>
              <span class="badge info">1 LEGACY TX · ZERO ALT</span>
            </div>
            <div class="xs muted" style="margin-bottom:7px;">
              Composes <span class="mono">EtrnLzgb…::PlaceMarketOrder</span> (<strong>ReduceOnly=128</strong>, IOC, <span class="mono">minFill=orderLots</span>) before <span class="mono">GV1FMGHR::swap</span>. Either both legs commit or SVM reverts both.
            </div>
            <div class="xs mono muted" id="atomicPlanMeta" style="margin-bottom:8px;color:var(--text);"></div>
            <div class="form-row" style="margin-bottom:8px;">
              <div class="field" style="width:72px;">
                <label>Trim Lots</label>
                <input id="inAtomicLots" type="number" min="1" max="100000" step="1" value="10" />
              </div>
              <div class="field" style="flex:1;min-width:155px;">
                <label>PREDICT Pool</label>
                <select id="inAtomicPool"></select>
              </div>
              <div class="field" style="width:82px;">
                <label>Cover USDC</label>
                <input id="inAtomicSpend" type="number" min="0.01" max="200" step="0.25" value="2" />
              </div>
              <div class="field" style="width:72px;">
                <label>Slip bps</label>
                <input id="inAtomicSlip" type="number" min="10" max="2000" step="50" value="200" />
              </div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">
              <button class="btn primary xs" id="btnSimAtomicPass" type="button">Simulate Atomic Blend (1 TX, $0)</button>
              <button class="btn warn xs" id="btnSimAtomic24578" type="button">Abort #1: 24578</button>
              <button class="btn danger xs" id="btnSimAtomic6007" type="button">Rollback #2: 6007</button>
              <button class="btn blue xs" id="btnSignAtomicBlend" type="button" style="display:none;">Sign Live Atomic Blend</button>
            </div>
            <div id="atomicSimResult"></div>
          </div>

          <!-- BOTTOM PANE: ATOMIC 2-STRIKE CONVEX LADDER (2x PREDICT IN 1 TX) -->
          <div class="sub-pane">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:5px;flex-wrap:wrap;">
              <strong style="font-size:13px;">Atomic 2-Strike Convex Ladder (2× PREDICT Swaps)</strong>
              <span class="badge info" id="twoStrikeBadge">SEARCHING 10 PAIRS</span>
            </div>
            <div class="xs" id="twoStrikeSummary" style="margin-bottom:6px;"></div>
            <div class="xs mono muted" id="twoStrikeLegsMeta" style="margin-bottom:8px;"></div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">
              <button class="btn primary xs" id="btnSimTwoStrike" type="button">Simulate 2-Strike Bundle (1 TX, $0)</button>
              <button class="btn blue xs" id="btnSignTwoStrike" type="button" style="display:none;">Sign Live 2-Strike Bundle</button>
            </div>
            <div id="twoStrikeSimResult"></div>
          </div>
        </section>
      </div>
    </div>

    <!-- ROW 2: LIVE PHOENIX POSITION & RISK CONSTRAINTS -->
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

    <!-- ROW 3: 4-WAY STRATEGY COMPARISON -->
    <div class="grid-4" id="strategyCards" style="margin-bottom:16px;"></div>

    <!-- ROW 3B: MAINNET 5-STRIKE SOL LADDER COMPARISON (SOL MODE ONLY) -->
    <section class="card" id="ladderSection" style="display:none;border-color:rgba(113,214,175,0.32);">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
        <h2 style="margin:0;" id="ladderSectionTitle">1B. Live Solana Mainnet 5-Strike SOL Ladder (<span class="mono">EPjFWdd5… USDC</span> · Dec 15 20:00 UTC)</h2>
        <span class="badge pass" id="ladderHeaderBadge">OPTIMAL STRIKE AUTO-SELECTED</span>
      </div>
      <div id="continuityBanner"></div>
      <div class="xs muted" id="ladderSectionSubtitle" style="margin-bottom:10px;">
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

    <!-- ROW 4: 6-SCENARIO P&L TABLE -->
    <section class="card" id="scenariosSection">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
        <h2 style="margin:0;">2. Unified Baseline-Mark (<span class="mono">S0</span>) 6-Scenario P&amp;L Matrix</h2>
        <span class="xs mono muted" id="scenarioUnitLabel"></span>
      </div>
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
        <div id="quantEdgeSection" style="display:none;margin-top:14px;border-top:1px solid var(--border);padding-top:12px;">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;">
            <strong style="font-size:13px;">3B. Live Quantitative &ldquo;Why <span class="mono">pm-AMM</span>?&rdquo; &amp; 5-Strike Implied Distribution</strong>
            <span class="badge pass" id="coherenceBadge">COHERENT</span>
          </div>
          <div class="xs muted" style="margin-bottom:6px;" id="quantEdgeMethod"></div>
          <div id="impliedBinsWrap" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;"></div>
          <div style="overflow-x:auto;">
            <table class="compact">
              <thead>
                <tr>
                  <th>Strike</th>
                  <th>p_YES</th>
                  <th>L_eff / TVL</th>
                  <th>$5 pm-AMM</th>
                  <th>$5 CPMM</th>
                  <th>pm-AMM Edge</th>
                </tr>
              </thead>
              <tbody id="quantEdgeTbody"></tbody>
            </table>
          </div>
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:10px;">
            <button class="btn ghost xs" id="btnRunAccrueProbe" type="button">Run Live Mainnet pm-AMM Accrue Probe (dC_t)</button>
            <span class="xs muted">Proves Paradigm time-decay liquidity accrual directly on Mainnet RPC</span>
          </div>
          <div id="accrueProbeResult" style="margin-top:8px;"></div>
        </div>
      </section>

      <section class="card" id="execCard" style="border-color:rgba(113,214,175,0.35);">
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

    const PHOENIX_PROG_ID = "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih";
    const PHOENIX_LOG_ID = "GdxfTLSsdSY37G6fZoYtdGDSfgFnbT2EmRpuePZxWShS";
    const PHOENIX_DISC = [90, 118, 192, 252, 192, 99, 39, 145];
    const ALLOW_PROGS_ATOMIC = new Set([COMPUTE_PROG_ID, ATA_PROG_ID, PM_AMM_ID, PHOENIX_PROG_ID]);

    // Independent local raw-byte verifier for V2 Atomic Cross-Protocol Blend & Atomic 2-Strike Bundle
    function verifyV2BundleMessageLocal(messageBytes, expected) {
      if (!(messageBytes instanceof Uint8Array) || messageBytes.length < 36) throw new Error("Transaction message too short");
      if (1 + 64 + messageBytes.length > 1232) throw new Error("Wire tx exceeds 1232-byte Solana limit");
      let pos = 0;
      const reqSigs = messageBytes[pos++];
      if ((reqSigs & 0x80) !== 0) throw new Error("Versioned v0 not supported");
      const roSigned = messageBytes[pos++];
      const roUnsigned = messageBytes[pos++];
      if (reqSigs !== 1 || roSigned !== 0) throw new Error("Invalid signer header");
      let nKeys;
      [nKeys, pos] = readCompactU16(messageBytes, pos);
      if (roUnsigned > nKeys - reqSigs) throw new Error("Invalid readonly-unsigned count");
      const writableUnsignedEnd = nKeys - roUnsigned;
      const isWritableIndex = (idx) => idx === 0 || (idx >= reqSigs && idx < writableUnsignedEnd);
      if (pos + nKeys * 32 + 32 > messageBytes.length) throw new Error("Truncated keys/blockhash");
      const keys = [];
      for (let i = 0; i < nKeys; i++) {
        keys.push(encodeBase58(messageBytes.subarray(pos, pos + 32)));
        pos += 32;
      }
      if (keys[0] !== expected.signer) throw new Error("Fee payer mismatch");
      pos += 32;
      let nIxs;
      [nIxs, pos] = readCompactU16(messageBytes, pos);
      if (nIxs < 2 || nIxs > 10) throw new Error("Unexpected bundle ix count: " + nIxs);
      const allowProgs = expected.kind === "ATOMIC_PHOENIX_BLEND" ? ALLOW_PROGS_ATOMIC : ALLOW_PROGS;
      const swaps = [];
      let phoenix = null;
      const verifiedAtaByOwnerMint = new Map();
      for (let i = 0; i < nIxs; i++) {
        const progIdx = messageBytes[pos++];
        const prog = keys[progIdx];
        if (!allowProgs.has(prog)) throw new Error("Blocked program in bundle: " + prog);
        let aLen, dLen;
        [aLen, pos] = readCompactU16(messageBytes, pos);
        const aIdx = Array.from(messageBytes.subarray(pos, pos + aLen));
        pos += aLen;
        [dLen, pos] = readCompactU16(messageBytes, pos);
        const data = messageBytes.subarray(pos, pos + dLen);
        pos += dLen;
        if (prog === COMPUTE_PROG_ID) {
          if (aIdx.length !== 0 || data.length !== 5 || data[0] !== 2) throw new Error("Invalid ComputeBudget ix");
        } else if (prog === ATA_PROG_ID) {
          if (swaps.length > 0) throw new Error("ATA creates must precede pm-AMM swaps");
          if (data.length !== 1 || data[0] !== 1 || aIdx.length !== 6 || aIdx[0] !== 0 || !isWritableIndex(aIdx[1])) {
            throw new Error("Invalid ATA CreateIdempotent ix");
          }
          if (keys[aIdx[4]] !== SYSTEM_PROG_ID || keys[aIdx[5]] !== TOKEN_PROG_ID) throw new Error("Invalid ATA programs");
          verifiedAtaByOwnerMint.set(keys[aIdx[2]] + "|" + keys[aIdx[3]], keys[aIdx[1]]);
        } else if (prog === PHOENIX_PROG_ID) {
          if (phoenix) throw new Error("Multiple Phoenix instructions blocked");
          if (data.length !== 65) throw new Error("Invalid Phoenix IOC data length: " + data.length);
          for (let k = 0; k < 8; k++) if (data[k] !== PHOENIX_DISC[k]) throw new Error("Phoenix ix is not place_market_order");
          if (data[8] !== 2) throw new Error("Phoenix ix must be ImmediateOrCancel (2)");
          const side = data[9];
          if (data[10] !== 1) throw new Error("Phoenix IOC must include bounded Option::Some(priceInTicks)");
          const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
          const r64 = (off) => BigInt(dv.getUint32(off, true)) | (BigInt(dv.getUint32(off + 4, true)) << 32n);
          const priceInTicks = r64(11);
          const numBaseLots = r64(19);
          const minBaseLots = r64(28);
          const orderFlags = data[63];
          if (orderFlags !== 128) throw new Error("BLOCKED: Phoenix orderFlags must be ReduceOnly (128), got " + orderFlags);
          if (minBaseLots !== numBaseLots || numBaseLots <= 0n) throw new Error("BLOCKED: Phoenix minBaseLotsToFill must equal numBaseLots");
          if (priceInTicks <= 0n) throw new Error("BLOCKED: Phoenix priceInTicks must be > 0");
          if (keys[aIdx[0]] !== PHOENIX_PROG_ID || isWritableIndex(aIdx[0])) throw new Error("Phoenix account[0] (program) must be readonly");
          if (keys[aIdx[1]] !== PHOENIX_LOG_ID || isWritableIndex(aIdx[1])) throw new Error("Phoenix account[1] (logAuthority) must be readonly");
          if (aIdx[3] !== 0) throw new Error("Phoenix trader signer account must be fee payer (index 0)");
          if (!isWritableIndex(aIdx[2]) || !isWritableIndex(aIdx[4]) || !isWritableIndex(aIdx[5])) {
            throw new Error("Phoenix globalConfig, traderPda, and perpAssetMap must be writable");
          }
          const phxEx = expected.phoenixExchange;
          const solMeta = phxEx?.marketsBySymbol?.SOL;
          if (!phxEx || !solMeta || !expected.phoenixTraderPda) {
            throw new Error("BLOCKED: Missing trusted Phoenix exchange metadata or traderPda — failing closed");
          }
          const expLen = 6 + phxEx.globalTraderIndex.length + phxEx.activeTraderBuffer.length + 2;
          if (aIdx.length !== expLen) throw new Error("Phoenix account count mismatch: " + aIdx.length + " vs " + expLen);
          if (keys[aIdx[2]] !== phxEx.globalConfig) throw new Error("Phoenix globalConfig account mismatch");
          if (keys[aIdx[4]] !== expected.phoenixTraderPda) throw new Error("Phoenix traderPda account mismatch");
          if (keys[aIdx[5]] !== phxEx.perpAssetMap) throw new Error("Phoenix perpAssetMap account mismatch");
          let cur = 6;
          for (const gti of phxEx.globalTraderIndex) {
            if (keys[aIdx[cur]] !== gti || !isWritableIndex(aIdx[cur])) throw new Error("Phoenix globalTraderIndex mismatch");
            cur++;
          }
          for (const atb of phxEx.activeTraderBuffer) {
            if (keys[aIdx[cur]] !== atb || !isWritableIndex(aIdx[cur])) throw new Error("Phoenix activeTraderBuffer mismatch");
            cur++;
          }
          if (keys[aIdx[cur]] !== solMeta.marketPubkey || !isWritableIndex(aIdx[cur])) throw new Error("Phoenix SOL orderbook mismatch");
          cur++;
          if (keys[aIdx[cur]] !== solMeta.splinePubkey || !isWritableIndex(aIdx[cur])) throw new Error("Phoenix SOL spline mismatch");
          if (expected.phoenixSide != null && side !== Number(expected.phoenixSide)) throw new Error("Phoenix side mismatch");
          if (expected.trimBaseLots != null && Number(numBaseLots) !== Number(expected.trimBaseLots)) throw new Error("Phoenix trimBaseLots mismatch");
          if (expected.phoenixPriceInTicks != null && priceInTicks.toString() !== String(expected.phoenixPriceInTicks)) throw new Error("Phoenix priceInTicks mismatch");
          if (expected.minApprovedTicks != null && priceInTicks < BigInt(expected.minApprovedTicks)) {
            throw new Error("BLOCKED: Phoenix Ask limit ticks (" + priceInTicks + ") weaker than locally approved floor (" + expected.minApprovedTicks + ")");
          }
          if (expected.maxApprovedTicks != null && priceInTicks > BigInt(expected.maxApprovedTicks)) {
            throw new Error("BLOCKED: Phoenix Bid limit ticks (" + priceInTicks + ") weaker than locally approved ceiling (" + expected.maxApprovedTicks + ")");
          }
          phoenix = { ixOrder: i, side, priceInTicks: priceInTicks.toString(), numBaseLots: Number(numBaseLots), traderPda: keys[aIdx[4]], reduceOnly: true };
        } else if (prog === PM_AMM_ID) {
          if (data.length !== 25 || aIdx.length !== 12 || aIdx[0] !== 0) throw new Error("Invalid pm-AMM swap ix");
          for (let k = 0; k < 8; k++) if (data[k] !== SWAP_DISC[k]) throw new Error("Not pm-AMM swap");
          const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
          const dirByte = data[8];
          const amt = BigInt(dv.getUint32(9, true)) | (BigInt(dv.getUint32(13, true)) << 32n);
          const minO = BigInt(dv.getUint32(17, true)) | (BigInt(dv.getUint32(21, true)) << 32n);
          if (dirByte !== 0 && dirByte !== 1) throw new Error("Disallowed swap direction");
          if (amt < 10000n || amt > 200000000n || minO <= 0n) throw new Error("Swap bounds invalid");
          for (const slot of [0, 1, 3, 4, 5, 6, 7, 8, 9]) if (!isWritableIndex(aIdx[slot])) throw new Error("Swap slot must be writable");
          if (isWritableIndex(aIdx[2]) || isWritableIndex(aIdx[11])) throw new Error("Mint/tokenProgram must be readonly");
          if (keys[aIdx[11]] !== TOKEN_PROG_ID) throw new Error("Swap tokenProgram account must equal SPL Token Program");
          swaps.push({
            ixOrder: i,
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
            dirByte,
            amountInRaw: amt.toString(),
            minOutputRaw: minO.toString(),
          });
        }
      }
      if (pos !== messageBytes.length) throw new Error("Trailing unexpected bytes");
      if (expected.kind === "ATOMIC_PHOENIX_BLEND") {
        if (!phoenix || swaps.length !== 1) throw new Error("Expected 1 Phoenix ix + 1 PREDICT swap");
        if (phoenix.ixOrder >= swaps[0].ixOrder) throw new Error("Phoenix trim must precede PREDICT swap");
      } else if (expected.kind === "TWO_STRIKE_BUNDLE") {
        if (phoenix || swaps.length !== 2) throw new Error("Expected exactly 2 PREDICT swaps");
        if (swaps[0].market === swaps[1].market) throw new Error("2-strike bundle must target 2 distinct pools");
        if (BigInt(swaps[0].amountInRaw) + BigInt(swaps[1].amountInRaw) > 200000000n) throw new Error("Total 2-strike spend > 200 USDC");
      }
      // Bind every swap leg to trusted local Mainnet pool metadata + CreateIdempotent ATAs
      for (let i = 0; i < swaps.length; i++) {
        const s = swaps[i];
        const expLeg = expected.legs[i];
        const mkt = (MAINNET_POOLS || []).find((p) => p.marketPda === expLeg.marketPda);
        if (!mkt) throw new Error("Unknown trusted Mainnet pool: " + expLeg.marketPda);
        if (s.market !== mkt.marketPda || s.collateralMint !== MANIFEST.mainnetCollateralMint || s.yesMint !== mkt.yesMint || s.noMint !== mkt.noMint || s.vault !== mkt.vault) {
          throw new Error("Swap leg " + (i + 1) + " pool accounts mismatch trusted Mainnet metadata");
        }
        if (s.userCollateral !== verifiedAtaByOwnerMint.get(expected.signer + "|" + MANIFEST.mainnetCollateralMint)) throw new Error("userCollateral ATA mismatch");
        if (s.userYes !== verifiedAtaByOwnerMint.get(expected.signer + "|" + mkt.yesMint)) throw new Error("userYes ATA mismatch");
        if (s.userNo !== verifiedAtaByOwnerMint.get(expected.signer + "|" + mkt.noMint)) throw new Error("userNo ATA mismatch");
        if (s.daoUsdc !== verifiedAtaByOwnerMint.get(PROTOCOL_DAO_ID + "|" + MANIFEST.mainnetCollateralMint)) throw new Error("daoUsdc ATA mismatch");
        if (expected.signer !== mkt.authority && s.creatorUsdc !== verifiedAtaByOwnerMint.get(mkt.authority + "|" + MANIFEST.mainnetCollateralMint)) {
          throw new Error("creatorUsdc ATA mismatch");
        }
        if (s.dirByte !== expLeg.dirByte || s.amountInRaw !== String(expLeg.amountInRaw)) throw new Error("Swap leg " + (i + 1) + " order params mismatch");
        if (expLeg.minOutputRaw != null && s.minOutputRaw !== String(expLeg.minOutputRaw)) throw new Error("Swap leg " + (i + 1) + " minOutputRaw mismatch");
      }
      return { phoenix, swaps, wireBytesLength: 1 + 64 + messageBytes.length };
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
    let walletSource = new URLSearchParams(location.search).get("wallet") ? "url" : "auto";
    let marketExplicitlyChosen = Boolean(new URLSearchParams(location.search).get("market") || new URLSearchParams(location.search).get("strike"));
    let lastEvaluatedQueryString = INITIAL_PAYLOAD?.error ? null : (location.search.replace(/^\\?/, "") || null);
    let evalRequestSeq = 0;
    let evalAbortController = null;
    let execFormVersion = 0;
    let prepareSeq = 0;
    let simulateSeq = 0;
    let atomicSimSeq = 0;
    let twoStrikeSimSeq = 0;
    let accrueSeq = 0;
    let burnerSeq = 0;
    let burnerInFlight = null;
    let burnerStorageMode = "localStorage";
    let burnerConfirmedSolLamports = null;
    let burnerConfirmedMusdcRaw = null;
    let inFlightPrepareCount = 0;
    let lastReceiptWasSimulation = false;
    let quoteIdCounter = 0;
    let isExecutingSwap = false;
    let burner = null;
    let connectedMainnetWallet = null; // { kind, wallet?, account?, provider?, pubkey, name, cleanup? }
    let pendingPrepared = null;

    function cancelInProgressV2Cards(reason) {
      let hadAtomic = false;
      let hadTwoStrike = false;
      const aEl = $("atomicSimResult");
      if (aEl && aEl.querySelector('[data-in-progress="1"]')) {
        hadAtomic = true;
        aEl.innerHTML = '<div class="notice warn xs" style="margin-bottom:0;">Cancelled — ' + escHtml(reason || "inputs changed") + '. Click Simulate to run again.</div>';
      }
      const tEl = $("twoStrikeSimResult");
      if (tEl && tEl.querySelector('[data-in-progress="1"]')) {
        hadTwoStrike = true;
        tEl.innerHTML = '<div class="notice warn xs" style="margin-bottom:0;">Cancelled — ' + escHtml(reason || "inputs changed") + '. Click Simulate to run again.</div>';
      }
      // Always restore V2 simulation buttons when an in-flight run is canceled so they NEVER stay stuck disabled (#13)
      if (hadAtomic) {
        const apAvail = Boolean(currentData?.decision?.atomicBlendPlan?.available);
        if ($("btnSimAtomicPass")) $("btnSimAtomicPass").disabled = !apAvail;
        if ($("btnSimAtomic24578")) $("btnSimAtomic24578").disabled = !apAvail;
        if ($("btnSimAtomic6007")) $("btnSimAtomic6007").disabled = !apAvail;
      }
      if (hadTwoStrike) {
        const tsAvail = Boolean(currentData?.decision?.twoStrikeLadder?.available && currentData?.decision?.twoStrikeLadder?.bestCandidate);
        if ($("btnSimTwoStrike")) $("btnSimTwoStrike").disabled = !tsAvail;
      }
      if (hadAtomic || hadTwoStrike) {
        updateV2SignButtons();
      }
    }

    function fmtShortCutoff(endIso) {
      if (!endIso) return "Dec 15";
      const s = String(endIso);
      if (s.includes("-12-31")) return "Dec 31";
      if (s.includes("-12-15")) return "Dec 15";
      if (s.includes("-12-20")) return "Dec 20";
      if (s.includes("-12-09")) return "Dec 9";
      return s.slice(5, 10);
    }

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
      $("v2AtomicSection").style.display = "none";
      if ($("heroSplit")) $("heroSplit").classList.add("single");
      $("quantEdgeSection").style.display = "none";
      $("atomicSimResult").innerHTML = "";
      $("twoStrikeSimResult").innerHTML = "";
      $("accrueProbeResult").innerHTML = "";
      $("scenariosSection").style.display = "none";
      if ($("pinRiskChartCard")) $("pinRiskChartCard").style.display = "none";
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

    function populateMarketDropdowns({ resetDefaults = false } = {}) {
      const inMkt = $("inMarket");
      const execMkt = $("execMarket");
      const prevInVal = inMkt.value;
      const prevExecVal = execMkt.value;
      if (currentAsset === "SOL") {
        const pools = Array.isArray(MAINNET_POOLS) ? MAINNET_POOLS : [];
        const isContinuityOnly = pools.length === 1 && pools[0]?.key === "sol_67_dec31";
        $("btnModeSol").className = "mode-btn active-main";
        $("btnModeAvgo").className = "mode-btn";
        $("headerClusterPill").className = "pill green";
        $("headerClusterPill").textContent = "Mainnet USD × Mainnet USDC";
        $("modeHint").textContent = isContinuityOnly
          ? "Live Phoenix Mainnet SOL Perp × Official PREDICT Mainnet USDC Continuity Pool (SOL > $67, Dec 31)"
          : "Live Phoenix Mainnet SOL Perp × 5 Live PREDICT Mainnet USDC Pools ($50–$70, Dec 15)";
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
        $("execMarketLabel").textContent = isContinuityOnly ? "Mainnet SOL Pool (Dec 31)" : "Mainnet SOL Pool (Dec 15)";
        $("execSpendLabel").textContent = "Spend (USDC)";
        if (resetDefaults) $("execSpend").value = "0.5";
        $("btnPrepare6007").style.display = "none";

        const autoLabel = isContinuityOnly
          ? "Auto Active Strike (SOL > $67 · Dec 31)"
          : "Auto Best Strike ($50–$70)";
        inMkt.innerHTML = '<option value="auto">' + escHtml(autoLabel) + '</option>' +
          pools.map((p) => '<option value="' + escHtml(p.key) + '">SOL &gt; $' + escHtml(p.strikeUsd) + ' (' + escHtml(fmtShortCutoff(p.endIso)) + ' · ' + escHtml((p.spotPriceYes ?? 0).toFixed(2)) + ' YES)</option>').join("");
        execMkt.innerHTML = pools.map((p) => {
          const vTxt = p.vaultUsdcUi != null ? (p.vaultUsdcUi + " USDC vault") : "vault n/a";
          return '<option value="' + escHtml(p.marketPda) + '">SOL &gt; $' + escHtml(p.strikeUsd) + ' (' + escHtml(fmtShortCutoff(p.endIso)) + ' · ' + escHtml(vTxt) + ')</option>';
        }).join("");
        if ($("inAtomicPool")) {
          $("inAtomicPool").innerHTML = pools.map((p) => '<option value="' + escHtml(p.marketPda) + '">SOL &gt; $' + escHtml(p.strikeUsd) + ' (' + escHtml(fmtShortCutoff(p.endIso)) + ')</option>').join("");
        }
        if (!resetDefaults && prevInVal && [...inMkt.options].some((o) => o.value === prevInVal)) inMkt.value = prevInVal;
        if (!resetDefaults && prevExecVal && [...execMkt.options].some((o) => o.value === prevExecVal)) execMkt.value = prevExecVal;
      } else {
        const earningsClosed = DEVNET_MARKETS?.earnings && DEVNET_MARKETS.earnings.tradable === false;
        $("btnModeSol").className = "mode-btn";
        $("btnModeAvgo").className = "mode-btn active-dev";
        $("headerClusterPill").className = "pill amber";
        $("headerClusterPill").textContent = "Mainnet Perp × Devnet mUSDC";
        $("modeHint").textContent = earningsClosed
          ? "Live Phoenix Mainnet AVGO Perp × Open Devnet Practice Market (Earnings Dec 9 closed; zero-wallet burner)"
          : "Live Phoenix Mainnet AVGO Perp × Zero-Wallet Devnet WebCrypto Ed25519 Burner (Earnings + Practice)";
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
        if (resetDefaults) $("execSpend").value = "2";
        $("btnPrepare6007").style.display = "inline-flex";

        const earningsOpt = '<option value="earnings">' + (earningsClosed ? 'AVGO Earnings (Closed Dec 9 AMC · Historical)' : 'AVGO Earnings (Dec 9 AMC)') + '</option>';
        const practiceOpt = '<option value="practice">AVGO Practice (Open to Dec 20)</option>';
        inMkt.innerHTML = earningsClosed ? (practiceOpt + earningsOpt) : (earningsOpt + practiceOpt);
        execMkt.innerHTML = '<option value="practice">AVGO Practice Market (Open past Dec 15)</option><option value="earnings">AVGO Earnings Market (Cutoff Dec 9 AMC)</option>';
        if (!resetDefaults && prevInVal && [...inMkt.options].some((o) => o.value === prevInVal)) inMkt.value = prevInVal;
        if (!resetDefaults && prevExecVal && [...execMkt.options].some((o) => o.value === prevExecVal)) execMkt.value = prevExecVal;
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
      if (DEVNET_MARKETS?.earnings && DEVNET_MARKETS.earnings.tradable === false) return "practice";
      return "earnings";
    }

    function initPresetWallets() {
      const wrap = $("presetWallets");
      wrap.innerHTML = "";
      const autoBtn = document.createElement("button");
      autoBtn.type = "button";
      autoBtn.id = "btnAutoPickTrader";
      autoBtn.className = "btn blue xs";
      autoBtn.textContent = "Auto-Pick Live " + currentAsset + " Trader";
      autoBtn.onclick = () => {
        walletSource = "auto";
        $("inWallet").value = "";
        $("inSub").value = "";
        $("chkStress").checked = false;
        $("stressInputs").style.display = "none";
        $("inMaxLoss").value = "";
        runEvaluate({ allowAutoWallet: true });
      };
      wrap.appendChild(autoBtn);

      const presets = [
        { label: "SOL + USDC Atomic Trader (96GLv8FH…)", address: "96GLv8FHdDH1UbkkqBwwqMi3j5duydiRZLr9WkmTPDEZ" },
        ...(MANIFEST.sampleWallets || []),
      ];
      for (const w of presets) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn ghost xs";
        b.textContent = w.label;
        b.onclick = () => {
          walletSource = "preset";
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
      walletSource = sp.get("wallet") ? "url" : "auto";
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
      const resolvedRawMkt = sp.get("market") || (currentAsset === "AVGO" ? data?.selectedMarketKey : null);
      $("inMarket").value = normalizeMarketSelectValue(resolvedRawMkt, sp.get("strike"), currentAsset);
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

    function buildQueryParams({ allowAutoWallet = false, omitMarket = false } = {}) {
      const sp = new URLSearchParams();
      sp.set("asset", currentAsset);
      const w = $("inWallet").value.trim();
      if (w) {
        if (!isValidSolanaPubkey(w)) throw new Error("Invalid Solana wallet address (must decode to 32 bytes).");
        sp.set("wallet", w);
      } else if (!allowAutoWallet) {
        throw new Error("Phoenix Trader Wallet cannot be empty. Enter a Solana pubkey or click Auto-Pick Live Trader.");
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

      if (!omitMarket && (marketExplicitlyChosen || (currentAsset === "SOL" && normalizeMarketSelectValue($("inMarket").value, null, currentAsset) !== "auto"))) {
        const mktVal = normalizeMarketSelectValue($("inMarket").value, null, currentAsset);
        $("inMarket").value = mktVal;
        sp.set("market", mktVal);
      }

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

    async function runEvaluate({ allowAutoWallet = false, omitMarket = false } = {}) {
      const reqId = ++evalRequestSeq;
      atomicSimSeq++;
      twoStrikeSimSeq++;
      cancelInProgressV2Cards("re-evaluating live decision");
      bumpExecForm("re-evaluating live decision");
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
        const sp = buildQueryParams({ allowAutoWallet, omitMarket });
        const qs = sp.toString();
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
        // Build reproducible shareable query (exact wallet + market) separately from clean browser URL
        // so implicit auto-wallet or implicit market=earnings is NEVER pinned into location.search across reload/rollover (#3, #4)!
        const shareSp = new URLSearchParams(sp.toString());
        const browserSp = new URLSearchParams(sp.toString());
        if (data?.snapshots?.phoenixTrader?.wallet && !$("inWallet").value.trim()) {
          $("inWallet").value = data.snapshots.phoenixTrader.wallet;
          walletSource = "auto";
          shareSp.set("wallet", data.snapshots.phoenixTrader.wallet);
          browserSp.delete("wallet");
        } else if (walletSource === "auto") {
          browserSp.delete("wallet");
        }
        if (data?.cluster === "mainnet-beta" && Array.isArray(data.mainnetSolLadder) && data.mainnetSolLadder.length) {
          MAINNET_POOLS = data.mainnetSolLadder;
          populateMarketDropdowns();
        }
        if (data?.asset === "AVGO" && data?.selectedMarketKey) {
          $("inMarket").value = data.selectedMarketKey;
          shareSp.set("market", data.selectedMarketKey);
          if (!marketExplicitlyChosen) browserSp.delete("market");
        }
        if (data?.decision?.constraints?.maxAcceptableLossUsd != null) {
          $("inMaxLoss").value = data.decision.constraints.maxAcceptableLossUsd;
          shareSp.set("maxLoss", String(data.decision.constraints.maxAcceptableLossUsd));
          browserSp.set("maxLoss", String(data.decision.constraints.maxAcceptableLossUsd));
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
            shareSp.set("stressSide", data.decision.trader.side);
            browserSp.set("stressSide", data.decision.trader.side);
          }
          if (data.decision.trader.qtyBase > 0) {
            $("inStressQty").value = String(data.decision.trader.qtyBase);
            shareSp.set("stressQty", String(data.decision.trader.qtyBase));
            browserSp.set("stressQty", String(data.decision.trader.qtyBase));
          }
        }
        lastEvaluatedQueryString = shareSp.toString();
        history.replaceState(null, "", "/?" + browserSp.toString());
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
      const isCompact = typeof window !== "undefined" && window.innerWidth <= 640;
      const W = isCompact ? 340 : 720;
      const H = isCompact ? 208 : 244;
      const PL = isCompact ? 50 : 62;
      const PR = isCompact ? 32 : 38;
      const PT = 22;
      const PB = isCompact ? 34 : 36;
      const minX = pts[0].price, maxX = pts[pts.length - 1].price;
      const allVals = [];
      const unitLbl = dec.coverUnit || "USDC";
      const strats = [
        { key: "hold", label: "Hold", color: "#8A93A6", dash: "4 3", obj: dec.strategies.hold },
        { key: "trim", label: "Trim L2", color: "#93B8E8", dash: "", obj: dec.strategies.trim },
        { key: "cover", label: "Cover (" + unitLbl + ")", color: "#C4B5E0", dash: "", obj: dec.strategies.cover },
      ];
      if (dec.strategies.blend) {
        strats.push({ key: "blend", label: "Trim + Cover Blend", color: "#71D6AF", dash: "", obj: dec.strategies.blend });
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
      const strikePrice = dec.baseline.strike;
      const strikeX = sx(strikePrice);
      const pinPt = pts.find((p) => p.id === "pin_risk");
      const trigPt = pts.find((p) => p.id === "payout_boundary");
      const rawComp = dec.baseline.comparison || "gte";
      const yesRule = rawComp === "gt" ? ">" : ">=";
      const coverSide = dec.baseline.coverSide || (dec.baseline.coverDirection === "usdcToYes" ? "YES" : "NO");
      const activePayRule = coverSide === "YES"
        ? (rawComp === "gt" ? ">" : ">=")
        : (rawComp === "gt" ? "<=" : "<");

      // Four horizontal gridlines + Y labels
      let gridSvg = "";
      for (let gi = 0; gi < 4; gi++) {
        const frac = gi / 3;
        const val = maxY - frac * (maxY - minY);
        const y = sy(val);
        gridSvg += '<line x1="' + PL + '" y1="' + y.toFixed(1) + '" x2="' + (W - PR) + '" y2="' + y.toFixed(1) + '" stroke="#1C2028" stroke-width="1"/>';
        gridSvg += '<text x="' + (PL - 6) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="end" fill="#8A93A6" font-size="11" font-family="ui-monospace,Consolas,monospace">'
          + (val >= 0 ? "+" : "") + val.toFixed(2) + '</text>';
      }

      // Shaded brass danger band across the pin-to-payout interval (12% opacity; min 8px visual band if subpixel)
      let pinBandSvg = "";
      if (pinPt) {
        const pinX = sx(pinPt.price);
        const endX = trigPt ? sx(trigPt.price) : strikeX;
        const x0 = Math.min(pinX, endX);
        const rawW = Math.abs(endX - pinX);
        const bandX = rawW < 8 ? (strikeX - 4) : x0;
        const bandW = Math.max(8, rawW);
        pinBandSvg = '<rect x="' + bandX.toFixed(1) + '" y="' + PT + '" width="' + bandW.toFixed(1) + '" height="' + (H - PT - PB) + '" fill="rgba(229,183,107,0.12)"/>';
      }

      // Plot curves + exact open (pin_risk) & closed (payout_boundary) boundary marks
      let lines = "";
      for (const st of strats) {
        const rows = (st.obj?.scenarios || []).filter((r) => r.id !== "touch_and_revert").sort((a, b) => a.price - b.price);
        const d = rows.map((r, i) => (i === 0 ? "M" : "L") + sx(r.price).toFixed(1) + "," + sy(r.combinedPnl).toFixed(1)).join(" ");
        lines += '<path d="' + d + '" fill="none" stroke="' + st.color + '" stroke-width="' + (st.key === "blend" ? 2.5 : 1.75) + '" stroke-dasharray="' + st.dash + '"/>';
        for (const r of rows) {
          const cx = sx(r.price).toFixed(1);
          const cy = sy(r.combinedPnl).toFixed(1);
          if (r.id === "pin_risk") {
            // Open circle at the exact $0-payout cliff boundary
            lines += '<circle cx="' + cx + '" cy="' + cy + '" r="4.2" fill="#090A0C" stroke="#E5B76B" stroke-width="1.8"/>';
          } else if (r.id === "payout_boundary") {
            // Closed circle at the exact 1-tick boundary where active cover pays $1/share
            lines += '<circle cx="' + cx + '" cy="' + cy + '" r="4.0" fill="' + st.color + '" stroke="#090A0C" stroke-width="1.3"/>';
          } else {
            lines += '<circle cx="' + cx + '" cy="' + cy + '" r="2.6" fill="' + st.color + '"/>';
          }
        }
      }

      // 2-Point Cliff Callout Strip above SVG (visible on desktop AND 390px mobile, zero curve overlap!)
      let cliffStripHtml = "";
      if (pinPt && trigPt) {
        const coverStrat = dec.strategies.cover?.scenarios || [];
        const pinCov = coverStrat.find((r) => r.id === "pin_risk");
        const payCov = coverStrat.find((r) => r.id === "payout_boundary");
        const pinCostStr = pinCov ? (" (" + (pinCov.coverNetMusdc >= 0 ? "+" : "") + "$" + pinCov.coverNetMusdc.toFixed(2) + " net)") : "";
        const payNetStr = payCov ? (" (" + (payCov.coverNetMusdc >= 0 ? "+" : "") + "$" + payCov.coverNetMusdc.toFixed(2) + " net)") : "";
        cliffStripHtml =
          '<div class="cliff-strip">'
          + '<span style="color:var(--amber);"><span class="cliff-dot open"></span>PIN $' + pinPt.price.toFixed(2) + ' → $0 cover' + escHtml(pinCostStr) + '</span>'
          + '<span style="color:var(--accent);"><span class="cliff-dot closed"></span>' + escHtml(coverSide) + ' PAYS ' + escHtml(activePayRule) + ' $' + strikePrice.toFixed(2) + ' ($' + trigPt.price.toFixed(2) + ' → $1/sh' + escHtml(payNetStr) + ')</span>'
          + '</div>';
      }

      // Collision-free X ticks: skip subpixel duplicate cliff tick on the axis (both exact cliff prices are shown in cliffStripHtml above)
      const minAxisGap = isCompact ? 56 : 64;
      const tickItems = [];
      for (const p of pts) {
        const x = sx(p.price);
        if (tickItems.length > 0) {
          const prev = tickItems[tickItems.length - 1];
          if (Math.abs(x - prev.x) < 18) {
            // Keep the exact strike/boundary label cleanly without overlapping subpixel pairs like $60.00/$60.01
            if (p.id === "pin_risk" || Math.abs(p.price - strikePrice) < 1e-6) {
              prev.p = p;
              prev.x = x;
            }
            continue;
          }
        }
        tickItems.push({ p, x });
      }
      let lastRow1X = -999;
      let lastRow2X = -999;
      const xTicks = tickItems.map(({ p, x }) => {
        let y = H - 18;
        if (x - lastRow1X < minAxisGap) {
          if (x - lastRow2X < minAxisGap) return "";
          y = H - 4;
          lastRow2X = x;
        } else {
          lastRow1X = x;
        }
        const clampedX = Math.max(PL + 16, Math.min(W - PR - 14, x));
        return '<text x="' + clampedX.toFixed(1) + '" y="' + y + '" text-anchor="middle" fill="' + (p.id === "pin_risk" || p.id === "payout_boundary" ? "#E5B76B" : "#8A93A6") + '" font-size="11" font-family="ui-monospace,Consolas,monospace">$' + p.price.toFixed(2) + '</text>';
      }).join("");

      const strikeAlignLeft = strikeX > W * 0.62;
      const maxLossTag = "Max Loss -$" + dec.constraints.maxAcceptableLossUsd.toFixed(2);
      const legendHtml =
        '<div class="chart-legend">'
        + strats.map((st) => '<span class="chart-legend-item"><span class="chart-swatch" style="background:' + st.color + ';' + (st.dash ? 'border-top:2px dashed ' + st.color + ';background:transparent;height:0;' : '') + '"></span>' + escHtml(st.label) + '</span>').join("")
        + '<span class="chart-legend-item" style="color:var(--amber);"><span class="chart-swatch" style="border-top:2px dashed #E5B76B;background:transparent;height:0;"></span>' + escHtml(maxLossTag) + '</span>'
        + '<span class="chart-legend-item" style="color:var(--muted);">○ Pin ($0 cover) · ● ' + escHtml(coverSide) + ' Payout (' + escHtml(activePayRule) + ' $' + strikePrice.toFixed(2) + ')</span>'
        + '</div>';

      return cliffStripHtml
        + '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;display:block;background:#0C0E12;border:1px solid #232730;border-radius:4px;">'
        + gridSvg
        + pinBandSvg
        + '<line x1="' + PL + '" y1="' + zeroY.toFixed(1) + '" x2="' + (W - PR) + '" y2="' + zeroY.toFixed(1) + '" stroke="#3A4150" stroke-width="1.2"/>'
        + '<line x1="' + PL + '" y1="' + limitY.toFixed(1) + '" x2="' + (W - PR) + '" y2="' + limitY.toFixed(1) + '" stroke="#E5B76B" stroke-width="1.3" stroke-dasharray="5 4"/>'
        + '<line x1="' + strikeX.toFixed(1) + '" y1="' + PT + '" x2="' + strikeX.toFixed(1) + '" y2="' + (H - PB) + '" stroke="#F17D70" stroke-width="1.3" stroke-dasharray="4 3"/>'
        + '<text x="' + (strikeAlignLeft ? (strikeX - 6) : (strikeX + 6)).toFixed(1) + '" y="' + (PT + 11) + '" text-anchor="' + (strikeAlignLeft ? "end" : "start") + '" fill="#F17D70" font-size="11" font-family="ui-monospace,Consolas,monospace">STRIKE ' + escHtml(yesRule) + ' $' + strikePrice.toFixed(2) + ' (' + escHtml(coverSide) + ' ' + escHtml(activePayRule) + ')</text>'
        + lines
        + xTicks
        + '</svg>'
        + legendHtml;
    }

    let resizeChartTimer = null;
    if (typeof window !== "undefined") {
      window.addEventListener("resize", () => {
        clearTimeout(resizeChartTimer);
        resizeChartTimer = setTimeout(() => {
          if (currentData?.decision?.status === "OK" && $("pinRiskChartWrap")) {
            $("pinRiskChartWrap").innerHTML = renderSvgChart(currentData.decision);
          }
        }, 160);
      });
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

      if (data.autoSwitchedToPractice) {
        $("earningsClosedBanner").innerHTML = '<div class="notice warn"><strong>AVGO Earnings Market closed past Dec 9 20:55 UTC.</strong> Both the Quote Desk and Execution Desk automatically switched to the open <strong>AVGO Practice Market (Open to Dec 20)</strong> so live quotes and swaps remain 100% aligned.</div>';
        $("execMarket").value = "practice";
      } else if (data.earningsClosedRedirect) {
        $("earningsClosedBanner").innerHTML = '<div class="notice warn"><strong>Viewing Historical AVGO Earnings Market (past Dec 9 cutoff).</strong> Execution automatically targets the always-open <strong>AVGO Practice Market (Open to Dec 20)</strong> so you can sign a brand-new Devnet swap right now.</div>';
        $("execMarket").value = "practice";
      } else {
        $("earningsClosedBanner").innerHTML = "";
      }

      // Shared helper so both renderAll() and onExecEdit() can cleanly restore the synced banner (#14)
      function renderExecSyncBanner(payloadData) {
        const dObj = payloadData?.decision;
        const sSym = payloadData?.asset || dObj?.symbol || "SOL";
        const uLbl = dObj?.coverUnit || (payloadData?.cluster === "mainnet-beta" ? "USDC" : "mUSDC");
        const recObj = dObj?.recommendedStrategy;
        const coverOrBlend = dObj?.status === "OK" && (dObj?.verdict === "COVER" || dObj?.verdict === "TRIM_AND_COVER_BLEND") && recObj?.coverSpendMusdc > 0;
        if (coverOrBlend) {
          const rSpend = Number(recObj.coverSpendMusdc);
          const cSpend = Number(Math.min(200, Math.max(0.01, rSpend)).toFixed(4));
          const cNote = rSpend < 0.01
            ? '<div class="xs warn-txt" style="margin-top:4px;">Note: Recommended cover spend ($' + escHtml(rSpend.toFixed(4)) + ') is below $0.01 minimum order; clamped to $0.01 — inspect Pre-Sign Card carefully.</div>'
            : "";
          if (dObj.verdict === "TRIM_AND_COVER_BLEND") {
            $("execSyncBanner").innerHTML =
              payloadData.cluster === "mainnet-beta"
                ? '<div class="notice ok">'
                  + '<strong>2-LEG ATOMIC BLEND AVAILABLE IN SECTION 1C:</strong> Execute BOTH Phoenix Reduce-Only IOC Trim ('
                  + '<strong>' + escHtml(recObj.trimQty) + ' ' + escHtml(sSym) + ' / ' + escHtml(recObj.trimLots || "—") + ' lots</strong>) AND PREDICT Cover ('
                  + '<strong>' + escHtml(cSpend.toFixed(4)) + ' USDC → min ' + escHtml(recObj.coverMinOutputShares.toFixed(4)) + ' ' + escHtml(recObj.coverSide) + '</strong>) atomically in 1 Legacy TX above, or preview the PREDICT leg alone below.'
                  + cNote + '</div>'
                : '<div class="notice warn">'
                  + '<strong>2-LEG BLEND — PHOENIX TRIM STILL REQUIRED (Devnet Sandbox):</strong> Section 4 executes ONLY the PREDICT Devnet Cover leg ('
                  + '<strong>' + escHtml(cSpend.toFixed(4)) + ' ' + escHtml(uLbl) + ' → min ' + escHtml(recObj.coverMinOutputShares.toFixed(4)) + ' ' + escHtml(recObj.coverSide) + '</strong>).'
                  + ' You MUST also trim <strong>' + escHtml(recObj.trimQty) + ' ' + escHtml(sSym) + ' (' + escHtml(recObj.trimLots || "—") + ' lots)</strong> on Phoenix Perpetuals L2 (est. VWAP ' + escHtml(fmtUsd(recObj.trimVwap, 2)) + ', fee ' + escHtml(fmtUsd(recObj.trimFeeUsd)) + ') to stay within your ' + escHtml(fmtUsd(dObj.constraints.maxAcceptableLossUsd)) + ' max-loss bound.'
                  + cNote + '</div>';
          } else {
            $("execSyncBanner").innerHTML =
              '<div class="notice ok">'
              + '<strong>Synced to Recommended COVER:</strong> '
              + escHtml(cSpend.toFixed(4)) + ' ' + escHtml(uLbl) + ' → min ' + escHtml(recObj.coverMinOutputShares.toFixed(4)) + ' ' + escHtml(recObj.coverSide)
              + ' on ' + escHtml(payloadData.executionMarket?.name || payloadData.selectedMarket?.name || "pool")
              + cNote + '</div>';
          }
        } else {
          $("execSyncBanner").innerHTML =
            '<div class="notice xs">'
            + '<strong>Manual Quote Mode:</strong> Current verdict is <span class="mono">' + escHtml(dObj?.verdict || "NONE") + '</span> (no PREDICT Cover leg required). You can still preview or dry-run a custom size below.'
            + '</div>';
        }
      }
      window.__clearlineRenderExecSyncBanner = renderExecSyncBanner;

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
        }
        renderExecSyncBanner(data);
        if (changed) bumpExecForm("synced execution form to live decision");
      }
      syncExecutionFormFromDecision();

      // Render SOL Mainnet Ladder Table (5-strike Dec 15 or Dec 31 continuity pool)
      if (data.cluster === "mainnet-beta" && Array.isArray(dec?.ladderComparison) && dec.ladderComparison.length) {
        $("ladderSection").style.display = "block";
        const isCont = Boolean(data.continuityFallbackActive);
        if ($("ladderSectionTitle")) {
          $("ladderSectionTitle").innerHTML = isCont
            ? '1B. Live Solana Mainnet SOL Continuity Pool (<span class="mono">EPjFWdd5… USDC</span> · Dec 31 16:00 UTC)'
            : '1B. Live Solana Mainnet 5-Strike SOL Ladder (<span class="mono">EPjFWdd5… USDC</span> · Dec 15 20:00 UTC)';
        }
        if ($("continuityBanner")) {
          $("continuityBanner").innerHTML = isCont && data.continuityNotice
            ? '<div class="notice warn xs" style="margin-bottom:8px;"><strong>Post-Dec-15 Continuity Active:</strong> ' + escHtml(data.continuityNotice) + '</div>'
            : "";
        }
        if ($("ladderSectionSubtitle")) {
          $("ladderSectionSubtitle").innerHTML = isCont
            ? 'Official PREDICT Mainnet Dec 31 continuity pool read live via <span class="mono">getMultipleAccounts</span> after the 5-strike Dec 15 ladder expired.'
            : 'All 5 official PREDICT Mainnet pools batch-read via <span class="mono">getMultipleAccounts</span>. ClearLine picks the single best strike under your risk limits and shows exactly why the other 4 pools were rejected or ranked lower (live Mainnet vault depth impact vs Pin-Risk Cliff).';
        }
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
            marketExplicitlyChosen = true;
            $("inMarket").value = btn.getAttribute("data-pick-strike");
            $("inMaxLoss").value = "";
            runEvaluate();
          };
        });
        $("ladderSettlementDisclosure").innerHTML =
          '<strong>Mainnet Settlement &amp; Basis Disclosure:</strong> '
          + escHtml(data.selectedMarket?.settlementNote || "PREDICT Mainnet pools are settled off-chain by PREDICT authority 5tiDSgjj… without an integrated on-chain oracle.");

        // Render Section 1C (V2 Atomic Cross-Protocol Blend + Atomic 2-Strike Convex Ladder)
        const ap = dec.atomicBlendPlan;
        const ts = dec.twoStrikeLadder;
        if (ap?.available || ts?.available) {
          $("v2AtomicSection").style.display = "block";
          if ($("heroSplit")) $("heroSplit").classList.remove("single");
          if (ap?.available) {
            $("atomicPlanMeta").textContent =
              "Live Position: " + ap.positionSide + " " + ap.currentQtyBase + " SOL (" + ap.currentBaseLots + " lots, sub #" + ap.subaccountIndex + ")"
              + " → Leg 1: " + ap.phoenixSideLabel + " " + ap.trimBaseLots + " lots (post: " + ap.postTrimBaseLots + " lots, ref $" + (ap.refBookPriceUsd ?? 0).toFixed(2) + ")"
              + " + Leg 2: $" + ap.coverStrikeUsd + " " + (ap.coverDirection === "usdcToYes" ? "YES" : "NO");
            $("inAtomicLots").value = String(ap.trimBaseLots);
            $("inAtomicLots").max = String(ap.currentBaseLots);
            if ($("inAtomicPool") && ap.coverMarketPda) $("inAtomicPool").value = ap.coverMarketPda;
            $("inAtomicSpend").value = String(ap.coverSpendUsdc);
            $("inAtomicSlip").value = String(Math.max(10, Math.min(2000, Number(ap.slippageBps || 200))));
            $("btnSimAtomicPass").disabled = false;
            $("btnSimAtomic24578").disabled = false;
            $("btnSimAtomic6007").disabled = false;
          } else {
            $("atomicPlanMeta").textContent = ap?.reason || "Select an active Phoenix SOL trader (e.g., 96GLv8FH…) to build an Atomic Blend TX.";
            $("btnSimAtomicPass").disabled = true;
            $("btnSimAtomic24578").disabled = true;
            $("btnSimAtomic6007").disabled = true;
          }
          if (ts?.available && ts.bestCandidate) {
            const bc = ts.bestCandidate;
            const eq = ts.equalBudgetComparison;
            $("twoStrikeBadge").className = ts.recommended ? "badge pass" : "badge info";
            $("twoStrikeBadge").textContent = ts.recommended ? "2-STRIKE BEATS SINGLE" : "SINGLE-STRIKE BENCHMARK";
            let eqLine = "";
            if (eq) {
              eqLine = '<div class="mono xs accent-readout" style="margin-top:4px;">Equal-$' + escHtml(eq.budgetUsdc.toFixed(2))
                + ' comparison: Single $' + escHtml(eq.singleStrikeUsd) + ' worst loss ' + escHtml(fmtUsd(eq.singleWorstCaseLossUsd))
                + ' vs 2-Strike (' + escHtml(eq.twoStrikePair) + ') ' + escHtml(fmtUsd(eq.twoStrikeWorstCaseLossUsd))
                + ' (' + (eq.worstLossImprovementUsd >= 0 ? 'saves $' + escHtml(eq.worstLossImprovementUsd.toFixed(4)) : 'single ahead by $' + escHtml(Math.abs(eq.worstLossImprovementUsd).toFixed(4))) + ').</div>';
            }
            $("twoStrikeSummary").innerHTML = escHtml(ts.reason || "") + eqLine;
            $("twoStrikeLegsMeta").textContent =
              "Searched " + ts.pairsTested + " pairs (" + ts.candidatesTested + " splits) · Best pair: "
              + bc.legs.map((l) => "$" + l.strikeUsd + " " + bc.coverSide + " ($" + l.spendUsdc.toFixed(2) + " → min " + l.minOutputShares.toFixed(3) + " sh)").join(" + ")
              + " · Total $" + bc.totalSpendUsdc.toFixed(2) + " → min " + bc.totalMinOutputShares.toFixed(3) + " sh · " + ts.svmConstraintNote;
            $("btnSimTwoStrike").disabled = false;
          } else {
            $("twoStrikeBadge").className = "badge warn";
            $("twoStrikeBadge").textContent = "UNAVAILABLE";
            $("twoStrikeSummary").textContent = ts?.reason || "No active SOL position for 2-strike search.";
            $("twoStrikeLegsMeta").textContent = "";
            $("btnSimTwoStrike").disabled = true;
          }
          updateV2SignButtons();
        } else {
          $("v2AtomicSection").style.display = "none";
          if ($("heroSplit")) $("heroSplit").classList.add("single");
        }

        // Render Section 3B (Module C: Live Quantitative "Why pm-AMM?" & 5-Strike Implied Distribution)
        const qe = dec.pmAmmQuantEdge;
        if (qe && Array.isArray(qe.poolComparisons) && qe.poolComparisons.length) {
          $("quantEdgeSection").style.display = "block";
          const cohStr = String(qe.coherenceStatus || "");
          if (cohStr.startsWith("NO_ACTIVE_POOLS")) {
            $("coherenceBadge").className = "badge fail";
            $("coherenceBadge").textContent = "NO ACTIVE POOLS";
          } else if (cohStr.startsWith("PARTIAL_LADDER") || qe.activePoolCount === 1) {
            $("coherenceBadge").className = "badge warn";
            $("coherenceBadge").textContent = qe.activePoolCount === 1 ? "SINGLE-POOL CONTINUITY" : "PARTIAL LADDER";
          } else if (qe.monotonicityViolation) {
            $("coherenceBadge").className = "badge fail";
            $("coherenceBadge").textContent = "MONOTONICITY VIOLATION";
          } else {
            $("coherenceBadge").className = "badge pass";
            $("coherenceBadge").textContent = "COHERENT (MONOTONIC)";
          }
          $("quantEdgeMethod").textContent = qe.methodology || "";
          $("impliedBinsWrap").innerHTML = (qe.impliedDistributionBins || []).map((b) =>
            '<span class="pill ' + (b.monotonicityViolationFlag ? 'amber' : '') + '" style="font-size:11px;padding:4px 8px;">'
            + '<span class="mono">' + escHtml(b.label) + ':</span> <strong>' + escHtml(Number(b.probPct).toFixed(1)) + '%</strong></span>'
          ).join("");
          $("quantEdgeTbody").innerHTML = qe.poolComparisons.map((p) =>
            '<tr class="mono">'
            + '<td><strong>&gt; $' + escHtml(p.strikeUsd) + '</strong></td>'
            + '<td>$' + escHtml(p.spotPriceYes.toFixed(3)) + '</td>'
            + '<td>$' + escHtml(p.lEffUsdc.toFixed(2)) + ' / $' + escHtml(p.gaussianTvlUsdc.toFixed(2)) + '</td>'
            + '<td>' + escHtml(p.pmAmmOutShares.toFixed(3)) + ' sh</td>'
            + '<td>' + escHtml(p.cpmmOutShares.toFixed(3)) + ' sh</td>'
            + '<td class="' + (p.pmVsCpmmEdgePct >= 0 ? 'pos' : 'warn-txt') + '">' + (p.pmVsCpmmEdgePct >= 0 ? '+' : '') + escHtml(p.pmVsCpmmEdgePct.toFixed(2)) + '%</td>'
            + '</tr>'
          ).join("");
        } else {
          $("quantEdgeSection").style.display = "none";
        }
      } else {
        $("ladderSection").style.display = "none";
        $("v2AtomicSection").style.display = "none";
        if ($("heroSplit")) $("heroSplit").classList.add("single");
        $("quantEdgeSection").style.display = "none";
      }

      // Handle NO_ACTIVE_POSITION cleanly with 1-click Auto-Pick Live Trader + Stress Test CTAs
      if (!dec || dec.status !== "OK") {
        $("verdictContainer").innerHTML =
          '<div class="verdict-box stop">'
          + '<span class="badge warn">' + escHtml(dec?.status || "STOPPED") + '</span>'
          + '<div class="verdict-headline">' + escHtml(dec?.verdict || "NO_RECOMMENDATION") + '</div>'
          + '<div class="small">' + escHtml(dec?.reason || "No active position found.") + '</div>'
          + '<div style="margin-top:10px;display:flex;flex-wrap:wrap;gap:8px;">'
          + '<button type="button" class="btn primary" id="btnAutoPickFromStop">Auto-Pick Live ' + escHtml(sym) + ' Trader</button>'
          + '<button type="button" class="btn warn" id="btnQuickStress">Run Hypothetical Size Stress Test on Live L2 + Live Pool</button>'
          + '</div>'
          + '</div>';
        $("btnAutoPickFromStop").onclick = () => {
          walletSource = "auto";
          $("inWallet").value = "";
          $("inSub").value = "";
          $("chkStress").checked = false;
          $("stressInputs").style.display = "none";
          $("inMaxLoss").value = "";
          runEvaluate({ allowAutoWallet: true });
        };
        $("btnQuickStress").onclick = () => {
          $("chkStress").checked = true;
          $("stressInputs").style.display = "inline-flex";
          $("inStressQty").value = currentAsset === "SOL" ? "0.5" : "10";
          $("inMaxLoss").value = "";
          runEvaluate();
        };
        $("strategyCards").innerHTML = "";
        $("scenariosSection").style.display = "none";
        if ($("pinRiskChartCard")) $("pinRiskChartCard").style.display = "none";
        $("pinRiskChartWrap").innerHTML = "";
        renderCurve(data.executionMarket || data.selectedMarket, "usdcToYes", unitLbl);
        return;
      }

      $("scenariosSection").style.display = "block";
      if ($("pinRiskChartCard")) $("pinRiskChartCard").style.display = "block";
      const unitMetaText = data.cluster === "mainnet-beta"
        ? "MAINNET USD + MAINNET USDC (EPjFWdd5…)"
        : "PERP MAINNET USD + DEVNET mUSDC (1:1 PRACTICE)";
      $("scenarioUnitLabel").textContent = unitMetaText;
      if ($("cliffUnitTag")) $("cliffUnitTag").textContent = unitMetaText;

      const vClass = dec.verdict === "NO_ELIGIBLE_STRATEGY" ? "none" : "";
      const activeFunding = Number(dec?.constraints?.fundingAssumptionUsd || 0);
      const fundingBannerHtml = activeFunding !== 0
        ? '<div class="notice warn xs" style="margin-top:8px;margin-bottom:0;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">'
          + '<span><strong>Active Funding Assumption:</strong> ' + escHtml(fmtSigned(-activeFunding, 2)) + ' (funding=' + escHtml(activeFunding) + ' USD deducted across all strategies via URL query).</span>'
          + '<button type="button" class="btn warn tiny" id="btnResetFunding">Reset Funding to $0</button>'
          + '</div>'
        : "";
      $("verdictContainer").innerHTML =
        '<div class="verdict-box ' + vClass + '">'
        + '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">'
        + '<div><span class="badge ' + (dec.verdict === "NO_ELIGIBLE_STRATEGY" ? "fail" : "pass") + '">' + escHtml(data.cluster === "mainnet-beta" ? "MAINNET DECISION" : "DEVNET SANDBOX DECISION") + '</span>'
        + (dec.blendHasMeasurableAdvantage ? ' <span class="badge info">DISCRETE BLEND BEATS PURE (' + escHtml(dec.blendTestedCount) + ' TESTED)</span>' : '')
        + (activeFunding !== 0 ? ' <span class="badge warn">FUNDING ' + escHtml(fmtUsd(activeFunding, 2)) + '</span>' : '')
        + '</div>'
        + '<div class="xs mono muted">Max Loss &lt;= ' + escHtml(fmtUsd(dec.constraints.maxAcceptableLossUsd)) + ' · Min Exposure &gt;= ' + escHtml((dec.constraints.minExposureRatio * 100).toFixed(0)) + '%</div>'
        + '</div>'
        + '<div class="verdict-headline">' + escHtml(dec.verdict) + '</div>'
        + '<div class="small" style="color:var(--text);">' + escHtml(dec.verdictSummary) + '</div>'
        + fundingBannerHtml
        + '</div>';
      if ($("btnResetFunding")) {
        $("btnResetFunding").onclick = () => {
          currentFundingUsd = 0;
          runEvaluate();
        };
      }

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
      atomicSimSeq++;
      twoStrikeSimSeq++;
      cancelInProgressV2Cards(reason || "Mainnet wallet disconnected");
      bumpExecForm(reason || "Mainnet wallet disconnected");
      $("mnWalletPub").textContent = "Not connected (Dry-run ready)";
      $("mnWalletPub").title = "";
      $("mnWalletSol").textContent = "—";
      $("mnWalletUsdc").textContent = "—";
      $("mnBalanceNote").innerHTML = "";
      $("btnRefreshMnBal").style.display = "none";
      updateV2SignButtons();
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
                atomicSimSeq++;
                twoStrikeSimSeq++;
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
              atomicSimSeq++;
              twoStrikeSimSeq++;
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
        updateV2SignButtons();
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
      if (!window.crypto?.subtle) {
        logExec("Browser WebCrypto Ed25519 unavailable in this context (requires HTTPS or localhost).");
        $("burnerPub").textContent = "WebCrypto unavailable";
        $("execReceiptWrap").innerHTML = '<div class="notice warn"><strong>WebCrypto Unavailable:</strong> Browser Ed25519 key generation requires HTTPS or localhost.</div>';
        return null;
      }
      // If a rotation or initial load is already in-flight and this is a non-forced call, join it so
      // an auto-import can NEVER read stale pre-rotation localStorage and overwrite a newer burner (#15)!
      if (!forceNew && burnerInFlight) {
        return await burnerInFlight;
      }
      let preStoredRaw = null;
      try {
        preStoredRaw = localStorage.getItem(KEY);
        burnerStorageMode = "localStorage";
      } catch {
        burnerStorageMode = "session";
      }
      if (!forceNew && burner) {
        let storageChanged = false;
        if (preStoredRaw) {
          try {
            const parsedStored = JSON.parse(preStoredRaw);
            const storedPub = parsedStored?.pubB64 ? encodeBase58(b64ToBytes(parsedStored.pubB64)) : null;
            if (storedPub && storedPub !== burner.pubkey) storageChanged = true;
          } catch {}
        }
        if (!storageChanged) return burner;
        // Another tab rotated the Devnet burner in localStorage -> clear stale cached balance/quote and re-import!
        burnerConfirmedSolLamports = null;
        burnerConfirmedMusdcRaw = null;
        $("burnerSol").textContent = "—";
        $("burnerMusdc").textContent = "—";
        bumpExecForm("burner rotated in another tab");
      }
      const mySeq = ++burnerSeq;
      if (forceNew) {
        burnerConfirmedSolLamports = null;
        burnerConfirmedMusdcRaw = null;
        $("burnerSol").textContent = "—";
        $("burnerMusdc").textContent = "—";
        bumpExecForm("generated new burner keypair");
      }
      const task = (async () => {
        const importLatestStored = async (initialRaw) => {
          let curRaw = initialRaw;
          while (curRaw) {
            let saved, pubBytes, pubkey, privKey;
            try {
              saved = JSON.parse(curRaw);
              if (!saved || typeof saved !== "object" || typeof saved.pubB64 !== "string" || !saved.privJwk) return null;
              pubBytes = b64ToBytes(saved.pubB64);
              if (!(pubBytes instanceof Uint8Array) || pubBytes.length !== 32) return null;
              pubkey = encodeBase58(pubBytes);
              privKey = await crypto.subtle.importKey("jwk", saved.privJwk, { name: "Ed25519" }, true, ["sign"]);
            } catch {
              return null;
            }
            if (mySeq !== burnerSeq) return burner;
            let latestRaw = null;
            try { latestRaw = localStorage.getItem(KEY); } catch {}
            if (latestRaw && latestRaw !== curRaw) {
              curRaw = latestRaw;
              continue;
            }
            burner = { privKey, pubBytes, pubkey };
            $("burnerPub").textContent = burner.pubkey.slice(0, 8) + "…" + burner.pubkey.slice(-6) + (burnerStorageMode === "session" ? " (session)" : "");
            $("burnerPub").title = burner.pubkey;
            return burner;
          }
          return null;
        };

        if (!forceNew && preStoredRaw) {
          const imported = await importLatestStored(preStoredRaw);
          if (mySeq !== burnerSeq || imported) return burner;
        }
        try {
          const kp = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
          if (mySeq !== burnerSeq) return burner;
          const privJwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
          if (mySeq !== burnerSeq) return burner;
          const pubBytes = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
          if (mySeq !== burnerSeq) return burner;
          if (!forceNew) {
            // If another tab persisted a valid burner while this tab was generating an initial key, converge to it instead of overwriting!
            let racedRaw = null;
            try { racedRaw = localStorage.getItem(KEY); } catch {}
            if (racedRaw) {
              const adopted = await importLatestStored(racedRaw);
              if (mySeq !== burnerSeq || adopted) return burner;
            }
          }
          try {
            localStorage.setItem(KEY, JSON.stringify({ privJwk, pubB64: bytesToB64(pubBytes) }));
            burnerStorageMode = "localStorage";
          } catch {
            burnerStorageMode = "session";
          }
          burner = { privKey: kp.privateKey, pubBytes, pubkey: encodeBase58(pubBytes) };
          $("burnerPub").textContent = burner.pubkey.slice(0, 8) + "…" + burner.pubkey.slice(-6) + (burnerStorageMode === "session" ? " (session)" : "");
          $("burnerPub").title = burner.pubkey;
          logExec("Generated local WebCrypto Ed25519 Devnet burner (" + burnerStorageMode + "): " + burner.pubkey);
          return burner;
        } catch (err) {
          if (mySeq !== burnerSeq) return burner;
          logExec("WebCrypto Ed25519 burner generation failed: " + (err?.message || err));
          $("burnerPub").textContent = "Ed25519 unsupported";
          $("execReceiptWrap").innerHTML = '<div class="notice warn"><strong>Browser Ed25519 Unsupported:</strong> ' + escHtml(err?.message || err) + '</div>';
          return null;
        }
      })();
      burnerInFlight = task;
      try {
        return await task;
      } finally {
        if (burnerInFlight === task) burnerInFlight = null;
      }
    }

    async function refreshBalances() {
      await loadOrCreateBurner(false);
      if (!burner) return;
      const mySeq = burnerSeq;
      const targetPub = burner.pubkey;
      try {
        const [bal, toks] = await Promise.all([
          rpcCluster("devnet", "getBalance", [targetPub, { commitment: "confirmed" }]),
          rpcCluster("devnet", "getTokenAccountsByOwner", [targetPub, { mint: MANIFEST.collateralMint }, { encoding: "jsonParsed", commitment: "confirmed" }]),
        ]);
        if (mySeq !== burnerSeq || burner?.pubkey !== targetPub) return;
        const lamports = Number(bal?.value || 0);
        const musdcRaw = (toks?.value || []).reduce((a, t) => a + Number(t.account?.data?.parsed?.info?.tokenAmount?.amount || 0), 0);
        burnerConfirmedSolLamports = Number.isFinite(lamports) ? lamports : null;
        burnerConfirmedMusdcRaw = Number.isFinite(musdcRaw) ? musdcRaw : null;
        $("burnerSol").textContent = (lamports / 1e9).toFixed(5) + " SOL";
        $("burnerMusdc").textContent = (musdcRaw / 1e6).toFixed(2);
      } catch (err) {
        if (mySeq === burnerSeq) logExec("Balance refresh error: " + (err?.message || err));
      }
    }

    async function fundBurner() {
      if (!burner) await loadOrCreateBurner();
      if (!burner) return;
      const mySeq = burnerSeq;
      const targetPub = burner.pubkey;
      const btn = $("btnFundBurner");
      btn.disabled = true;
      btn.textContent = "Funding Devnet Burner...";
      try {
        logExec("Requesting Devnet mUSDC faucet + micro-SOL gas check for " + targetPub + "...");
        const r = await fetch("/api/faucet", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ wallet: targetPub }),
        });
        const j = await r.json();
        if (mySeq !== burnerSeq || burner?.pubkey !== targetPub) return;
        if (!r.ok || !j.ok) {
          logExec("Faucet returned HTTP " + r.status + ": " + (j.error || "failed"));
          $("execReceiptWrap").innerHTML = '<div class="notice warn"><strong>Faucet Notice (HTTP ' + escHtml(r.status) + '):</strong> ' + escHtml(j.error || "Rate-limited") + ' — Retry shortly or view verified receipts on <a href="/proof">/proof</a>.</div>';
          return;
        }
        if (Number.isFinite(Number(j.confirmedSolLamports))) {
          burnerConfirmedSolLamports = Number(j.confirmedSolLamports);
          $("burnerSol").textContent = (burnerConfirmedSolLamports / 1e9).toFixed(5) + " SOL";
        }
        if (Number.isFinite(Number(j.canonicalMusdcUi))) {
          burnerConfirmedMusdcRaw = Math.round(Number(j.canonicalMusdcUi) * 1e6);
          $("burnerMusdc").textContent = Number(j.canonicalMusdcUi).toFixed(2);
        }
        const srcNote = j.source === "clearline_devnet_practice_reserve"
          ? " (ClearLine Devnet Practice Reserve — upstream PREDICT faucet hit 24h cap)"
          : j.source === "already_funded"
            ? " (Burner balances checked on Devnet; 0 new tokens sent)"
            : " (PREDICT Devnet Faucet)";
        const statusStr = j.gasDrip?.sent ? " [" + (j.gasDrip.status || "sent") + "]" : "";
        logExec("Faucet response" + srcNote + ": gasStatus=" + (j.gasStatus || "unknown") + " readyForSwap=" + Boolean(j.readyForSwap) + " +" + (j.musdc?.amount ?? 0) + " mUSDC" + (j.gasDrip?.sol ? " +" + j.gasDrip.sol + " SOL" : "") + statusStr);

        if (j.readyForSwap === true) {
          $("execReceiptWrap").innerHTML = '<div class="notice ok"><strong>Devnet Burner Ready for Swap' + escHtml(srcNote) + ':</strong> '
            + (j.musdc.amount > 0 ? '+' + escHtml(j.musdc.amount) + ' mUSDC' : 'Canonical ATA ' + escHtml(Number(j.canonicalMusdcUi ?? j.musdc.existingBalanceUi ?? 0).toFixed(2)) + ' mUSDC')
            + (j.gasDrip?.sent && j.gasDrip.sol > 0 ? ' + ' + escHtml(j.gasDrip.sol) + ' SOL' : ' · ' + escHtml(((burnerConfirmedSolLamports || 0) / 1e9).toFixed(5)) + ' SOL confirmed')
            + escHtml(statusStr) + '. Click 2. Preview &amp; Verify next.</div>';
        } else if (j.gasStatus === "BROADCAST_PENDING") {
          const dripLink = j.gasDrip?.signature ? (' ' + renderTxVerificationLinks(j.gasDrip.signature, "devnet")) : "";
          $("execReceiptWrap").innerHTML = '<div class="notice warn"><strong>Devnet Funding Broadcast Pending Confirmation:</strong> Micro-SOL/mUSDC transfer was accepted by Devnet RPC but has not yet reached <span class="mono">confirmed</span> status.' + dripLink + '<br/><span class="xs">Wait ~5 seconds and click <strong>Refresh Balances</strong> before signing.</span></div>';
          wireCopySigButtons($("execReceiptWrap"));
        } else {
          const gasReason = j.gasDrip?.reason || "gas_reserve_unavailable";
          $("execReceiptWrap").innerHTML = '<div class="notice warn"><strong>Burner Not Yet Swap-Ready (' + escHtml(j.gasStatus || "UNAVAILABLE_ZERO_SOL") + '):</strong> Confirmed SOL is <strong>'
            + escHtml(((burnerConfirmedSolLamports || 0) / 1e9).toFixed(5)) + ' SOL</strong> (need &gt;= 0.0045 SOL for ATA rent + tx fee; reason: <span class="mono">' + escHtml(gasReason) + '</span>). '
            + (j.gasDrip?.retryAfterSeconds ? 'Retry after ~' + escHtml(j.gasDrip.retryAfterSeconds) + 's, ' : '')
            + 'click Refresh Balances, or inspect verified Devnet receipts on <a href="/proof">/proof</a>.</div>';
        }
        setTimeout(() => {
          if (mySeq === burnerSeq && burner?.pubkey === targetPub) refreshBalances();
        }, 2500);
      } catch (err) {
        if (mySeq === burnerSeq) logExec("Faucet error: " + (err?.message || err));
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
      if (cluster === "devnet" && !burner) return;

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
            const dp = freshMinOutUi.toFixed(4) === rec.coverMinOutputShares.toFixed(4) ? 6 : 4;
            driftNotice =
              '<div class="notice warn xs" style="margin-top:8px;margin-bottom:4px;">'
              + '<strong>Quote Drift — Signing Locked:</strong> Fresh live minOut (' + escHtml(freshMinOutUi.toFixed(dp))
              + ' shares) is below evaluated recommendation (' + escHtml(rec.coverMinOutputShares.toFixed(dp))
              + '). Re-evaluate live to confirm max-loss still holds before signing. '
              + '<button type="button" class="btn warn tiny" id="btnReEvalFromCard">Re-Evaluate Live Now</button></div>';
          }
        }

        // For Devnet burner swaps, verify confirmed SOL gas BEFORE enabling Confirm & Sign (fail-closed if unknown! #6, #10)
        let devnetGasNotice = "";
        let devnetZeroSolBlocked = false;
        if (cluster === "devnet") {
          if (burnerConfirmedSolLamports === null) {
            await refreshBalances();
            if (myPrepareSeq !== prepareSeq || myFormVersion !== execFormVersion || myCluster !== currentCluster() || burner?.pubkey !== activeSigner) {
              logExec("Discarded stale prepare after Devnet balance check (form/wallet/mode changed).");
              return;
            }
          }
          const minNeededLamports = mode === "test_6007" ? 10000 : 4500000;
          if (burnerConfirmedSolLamports === null) {
            devnetZeroSolBlocked = true;
            devnetGasNotice =
              '<div class="notice warn xs" style="margin-top:8px;margin-bottom:4px;">'
              + '<strong>Devnet Gas Unverified (Fail-Closed):</strong> Unable to confirm burner SOL balance on Devnet RPC. Click <strong>Refresh Balances</strong> (or <strong>1. Fund Devnet Burner</strong>) then Preview again before signing.</div>';
          } else if (burnerConfirmedSolLamports < minNeededLamports) {
            devnetZeroSolBlocked = true;
            devnetGasNotice =
              '<div class="notice warn xs" style="margin-top:8px;margin-bottom:4px;">'
              + '<strong>Devnet Gas Required:</strong> Burner has <strong>' + escHtml((burnerConfirmedSolLamports / 1e9).toFixed(5))
              + ' SOL</strong> confirmed (need &gt;= ' + escHtml((minNeededLamports / 1e9).toFixed(4))
              + ' SOL for ATA rent + tx fee). Click <strong>1. Fund Devnet Burner</strong> or <strong>Refresh Balances</strong>, then Preview again.</div>';
          }
        }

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
          matchesRecOrder,
        };
        const c = j.preSignCard;
        const unitLbl = c.unitLabel || (cluster === "mainnet-beta" ? "USDC" : "mUSDC");

        let actionButtons = "";
        if (cluster === "mainnet-beta") {
          actionButtons =
            '<button class="btn blue" id="btnSimulateSwap" type="button">Run Mainnet RPC Simulation (sigVerify=false, $0)</button>'
            + (isMainnetDryRunOnly
              ? '<button class="btn primary" id="btnConnectFromCard" type="button">Connect Phantom / Solflare to Sign Live</button>'
              : '<button class="btn primary" id="btnConfirmSign" type="button"' + (quoteDriftedBelowRec ? ' disabled title="Quote drifted below decision minOut — Re-Evaluate first"' : '') + '>Confirm &amp; Sign Live Mainnet USDC Swap</button>');
        } else {
          const disableDevBtn = quoteDriftedBelowRec || devnetZeroSolBlocked;
          const disableTitle = devnetZeroSolBlocked
            ? "Burner needs confirmed Devnet SOL for ATA rent + tx fee — Fund Devnet Burner first"
            : quoteDriftedBelowRec
              ? "Quote drifted below decision minOut — Re-Evaluate first"
              : "";
          actionButtons =
            '<button class="btn ' + (mode === "test_6007" ? "warn" : "primary") + '" id="btnConfirmSign" type="button"' + (disableDevBtn ? (' disabled title="' + escHtml(disableTitle) + '"') : '') + '>'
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
          + devnetGasNotice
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
        const diff = j.postStateDiff;
        const diffLine = diff
          ? '<div class="mono xs accent-readout" style="margin-top:4px;">Before/After State Diff: USDC ' + escHtml(Number(diff.usdcBeforeUi).toFixed(4)) + ' → ' + escHtml(Number(diff.usdcAfterUi).toFixed(4)) + ' (' + (diff.usdcDeltaUi >= 0 ? '+' : '') + escHtml(Number(diff.usdcDeltaUi).toFixed(6)) + ' USDC)'
            + (Array.isArray(diff.legs) && diff.legs.length ? ' · ' + diff.legs.map((l) => l.side + ' ' + (l.sharesDeltaUi >= 0 ? '+' : '') + Number(l.sharesDeltaUi).toFixed(6) + ' sh').join(' · ') : '')
            + '</div>'
          : "";
        logExec("Mainnet simulateTransaction (SIMULATION_ONLY): passed=" + passed + " slot=" + j.slot + " CU=" + j.unitsConsumed + " pmAmmSuccess=" + j.pmAmmSucceeded + " err=" + JSON.stringify(j.err));
        lastReceiptWasSimulation = true;
        $("execReceiptWrap").innerHTML =
          '<div class="notice ' + (passed ? "ok" : "warn") + '">'
          + '<strong>Mainnet RPC Dry-Run Simulation — ' + (passed ? 'GV1FMGHR::swap PASSED' : 'DID NOT COMPLETE SWAP') + ' (SIMULATION_ONLY, NOT signed):</strong><br/>'
          + '<span class="mono xs">Slot ' + escHtml(j.slot) + ' · Wire ' + escHtml(j.wireBytesLength ?? "—") + '/1232 B · CU ' + escHtml(j.unitsConsumed ?? "null") + ' · pmAmmInvoked=' + escHtml(j.pmAmmInvoked) + ' · pmAmmSucceeded=' + escHtml(j.pmAmmSucceeded) + ' · err=' + escHtml(JSON.stringify(j.err)) + '</span>'
          + diffLine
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

    async function confirmAndRenderTx({ txSig, cluster, containerEl, label, mode = "normal", signerPubkey = null }) {
      const linkHtml = renderTxVerificationLinks(txSig, cluster);
      const expectedMint = cluster === "mainnet-beta" ? MANIFEST.mainnetCollateralMint : MANIFEST.collateralMint;
      const unitLbl = cluster === "mainnet-beta" ? "USDC" : "mUSDC";
      const startCluster = cluster;
      let txBarSlotEl = null;
      const paintReceipt = (html, { allowDismiss = false } = {}) => {
        if (containerEl && currentCluster() === startCluster) {
          containerEl.innerHTML = html;
          wireCopySigButtons(containerEl);
        }
        const bar = $("liveTxStatusBar");
        if (bar) {
          // Each broadcast TX gets its own independent child slot inside #liveTxStatusBar so overlapping polls
          // completing in ANY order NEVER erase each other's Solscan receipt links (#11)!
          if (!txBarSlotEl || !txBarSlotEl.parentNode) {
            txBarSlotEl = document.createElement("div");
            txBarSlotEl.setAttribute("data-tx-slot", txSig);
            if (bar.firstChild) bar.insertBefore(txBarSlotEl, bar.firstChild);
            else bar.appendChild(txBarSlotEl);
          }
          txBarSlotEl.innerHTML = allowDismiss && html.endsWith("</div>")
            ? html.slice(0, -6) + ' <button type="button" class="btn ghost tiny" data-dismiss-tx="1" style="margin-left:6px;">Dismiss</button></div>'
            : html;
          wireCopySigButtons(txBarSlotEl);
          const disBtn = txBarSlotEl.querySelector('[data-dismiss-tx="1"]');
          if (disBtn) disBtn.onclick = () => { if (txBarSlotEl?.parentNode) txBarSlotEl.parentNode.removeChild(txBarSlotEl); };
        }
      };
      lastReceiptWasSimulation = false;
      logExec(label + " broadcast accepted by relay: " + txSig + " — polling confirmation...");
      // Immediately render accepted receipt link in BOTH local container AND persistent #liveTxStatusBar
      // so neither transient RPC errors NOR mode switching during polling can EVER lose txSig (#11)
      paintReceipt(
        '<div class="notice ok xs" style="margin-bottom:10px;"><strong>' + escHtml(label) + ' Accepted by Relay — Confirming on-chain…</strong> '
        + linkHtml + '</div>',
      );

      let confirmedStatus = null;
      let txInfo = null;
      for (let i = 0; i < 25; i++) {
        await new Promise((r) => setTimeout(r, 1200));
        let st = null;
        try {
          st = await rpcCluster(cluster, "getSignatureStatuses", [[txSig], { searchTransactionHistory: true }]);
        } catch {
          continue;
        }
        const status = st?.value?.[0];
        if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) {
          confirmedStatus = status;
          for (let g = 0; g < 4; g++) {
            try {
              txInfo = await rpcCluster(cluster, "getTransaction", [txSig, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
              if (txInfo && txInfo.meta) break;
            } catch {}
            await new Promise((r) => setTimeout(r, 1000));
          }
          break;
        }
      }

      if (!confirmedStatus) {
        logExec("PENDING CONFIRMATION: RPC did not report confirmed within 30s for " + txSig);
        paintReceipt('<div class="notice warn xs" style="margin-bottom:10px;"><strong>Broadcast Accepted — Pending Confirmation:</strong> ' + linkHtml + '<br/><span class="mono xs">Verify status on RPC/Solscan before retrying.</span></div>', { allowDismiss: true });
      } else if (!txInfo || !txInfo.meta) {
        if (confirmedStatus.err) {
          logExec(label + " confirmed with on-chain error (metadata indexing pending): " + JSON.stringify(confirmedStatus.err));
          paintReceipt('<div class="notice err xs" style="margin-bottom:10px;"><strong>' + escHtml(label) + ' Failed On-Chain:</strong> ' + linkHtml + ' · ' + escHtml(JSON.stringify(confirmedStatus.err)) + '</div>', { allowDismiss: true });
        } else {
          logExec(label + " CONFIRMED on-chain (slot " + (confirmedStatus.slot ?? "?") + "; full tx metadata indexing pending): " + txSig);
          paintReceipt('<div class="notice ok xs" style="margin-bottom:10px;"><strong>CONFIRMED On-Chain (' + escHtml(label) + '):</strong> ' + linkHtml + '<br/><span class="mono xs">Slot ' + escHtml(confirmedStatus.slot ?? "—") + ' · Status: ' + escHtml(confirmedStatus.confirmationStatus) + ' (full balance metadata indexing pending on RPC).</span></div>', { allowDismiss: true });
        }
      } else if (mode === "test_6007") {
        const errStr = JSON.stringify(txInfo.meta.err);
        const customCode = Array.isArray(txInfo.meta.err?.InstructionError) ? txInfo.meta.err.InstructionError[1]?.Custom : null;
        const ok6007 = customCode === 6007;
        const pre = {}, post = {};
        if (signerPubkey) {
          for (const b of txInfo.meta.preTokenBalances || []) if (b.owner === signerPubkey) pre[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
          for (const b of txInfo.meta.postTokenBalances || []) if (b.owner === signerPubkey) post[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
        }
        const zeroDelta = [...new Set([...Object.keys(pre), ...Object.keys(post)])].every((m) => (post[m] ?? 0n) === (pre[m] ?? 0n));
        logExec("On-chain 6007 test confirmed: err=" + errStr + " zeroDelta=" + zeroDelta);
        paintReceipt('<div class="notice ' + (ok6007 && zeroDelta ? "ok" : "warn") + ' xs" style="margin-bottom:10px;"><strong>' + (ok6007 && zeroDelta ? "On-Chain 6007 Rejection Verified:" : "Unexpected 6007 Outcome:") + '</strong> ' + linkHtml + '<br/><span class="mono xs">Slot ' + escHtml(txInfo.slot) + ' · meta.err = ' + escHtml(errStr) + ' · zeroTokenDelta=' + escHtml(zeroDelta) + '</span></div>', { allowDismiss: true });
      } else if (txInfo.meta.err) {
        logExec(label + " failed on-chain: " + JSON.stringify(txInfo.meta.err));
        paintReceipt('<div class="notice err xs" style="margin-bottom:10px;"><strong>' + escHtml(label) + ' Failed On-Chain:</strong> ' + linkHtml + ' · ' + escHtml(JSON.stringify(txInfo.meta.err)) + '</div>', { allowDismiss: true });
      } else {
        const pre = {}, post = {};
        if (signerPubkey) {
          for (const b of txInfo.meta.preTokenBalances || []) if (b.owner === signerPubkey) pre[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
          for (const b of txInfo.meta.postTokenBalances || []) if (b.owner === signerPubkey) post[b.mint] = BigInt(b.uiTokenAmount?.amount || "0");
        }
        const nonZeroMints = [...new Set([...Object.keys(pre), ...Object.keys(post)])].filter((m) => (post[m] ?? 0n) !== (pre[m] ?? 0n));
        const deltas = nonZeroMints.map((m) => {
          const d = Number((post[m] ?? 0n) - (pre[m] ?? 0n)) / 1e6;
          const lbl = m === expectedMint ? unitLbl : "Outcome Shares";
          return (d >= 0 ? "+" : "") + d.toFixed(6) + " " + lbl;
        }).join(" · ");
        logExec("CONFIRMED " + label + " (" + cluster + ")! TX=" + txSig + " · Slot=" + txInfo.slot + " · Deltas: " + (deltas || "none"));
        paintReceipt('<div class="notice ' + (nonZeroMints.length > 0 || !signerPubkey ? "ok" : "warn") + ' xs" style="margin-bottom:10px;"><strong>CONFIRMED Live ' + escHtml(label) + '!</strong> ' + linkHtml + '<br/><span class="mono xs">Slot ' + escHtml(txInfo.slot) + ' · Actual On-Chain Delta: ' + escHtml(deltas || "confirmed on-chain") + '</span></div>', { allowDismiss: true });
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
        matchesRecOrder: Boolean(pendingPrepared.matchesRecOrder),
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
        if (snap.matchesRecOrder) {
          try { assertEvaluatedRiskFormFresh({ checkTopSlippage: true }); } catch (e) { return e?.message || "risk inputs modified"; }
        }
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
      let broadcastSig = null;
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
        broadcastSig = await rpcCluster(snap.cluster, "sendTransaction", [bytesToB64(wireBytes), { encoding: "base64", skipPreflight, preflightCommitment: "confirmed" }]);
        if (pendingPrepared && pendingPrepared.id === snap.id) clearPendingQuote();
        await confirmAndRenderTx({
          txSig: broadcastSig,
          cluster: snap.cluster,
          containerEl: $("execReceiptWrap"),
          label: snap.cluster === "mainnet-beta" ? "Mainnet USDC Swap" : (snap.mode === "test_6007" ? "Devnet 6007 Test" : "Devnet Swap"),
          mode: snap.mode,
          signerPubkey: snap.signerPubkey,
        });
        if (snap.cluster === "mainnet-beta") refreshMainnetBalances();
        else refreshBalances();
      } catch (err) {
        if (broadcastSig) {
          logExec("Post-broadcast poll notice for " + broadcastSig + ": " + (err?.message || err));
          $("execReceiptWrap").innerHTML = '<div class="notice warn xs"><strong>Broadcast Accepted (Poll Interrupted):</strong> ' + renderTxVerificationLinks(broadcastSig, snap.cluster) + '</div>';
          wireCopySigButtons($("execReceiptWrap"));
        } else {
          logExec("Broadcast error: " + (err?.message || err));
          $("execReceiptWrap").innerHTML = '<div class="notice err">Broadcast error: ' + escHtml(err?.message || err) + '</div>';
        }
      } finally {
        isExecutingSwap = false;
        if (btn) {
          btn.disabled = false;
          btn.textContent = origLabel;
        }
      }
    }

    function assertEvaluatedRiskFormFresh({ checkTopSlippage = false } = {}) {
      const c = currentData?.decision?.constraints;
      if (!c) throw new Error("No evaluated risk constraints — click Re-Evaluate Live before signing.");
      if ($("chkStress")?.checked || currentData?.positionMode !== "LIVE_PHOENIX_WALLET") {
        throw new Error("Live signing disabled in What-If Stress Test mode.");
      }
      const evalWallet = currentData?.snapshots?.phoenixTrader?.wallet || "";
      const visWallet = ($("inWallet")?.value || "").trim();
      if (visWallet && visWallet !== evalWallet) {
        throw new Error("Visible wallet input differs from evaluated Phoenix trader — click Re-Evaluate Live before signing.");
      }
      const evalSub = currentData?.decision?.trader?.subaccountIndex;
      const visSub = ($("inSub")?.value || "").trim();
      if (visSub !== "" && String(evalSub ?? "") !== visSub) {
        throw new Error("Visible subaccount differs from evaluated subaccount — click Re-Evaluate Live before signing.");
      }
      const evalMaxLoss = Number(c.maxAcceptableLossUsd);
      const visMaxRaw = ($("inMaxLoss")?.value || "").trim();
      const visMax = visMaxRaw === "" ? NaN : Number(visMaxRaw);
      if (!Number.isFinite(visMax) || !Number.isFinite(evalMaxLoss) || Math.abs(visMax - evalMaxLoss) > 1e-4) {
        throw new Error(
          "Visible Max Loss (" + (visMaxRaw ? "$" + visMaxRaw : "empty") + ") differs from evaluated cap ($"
          + (Number.isFinite(evalMaxLoss) ? evalMaxLoss.toFixed(4) : "?") + ") — click Re-Evaluate Live before signing."
        );
      }
      const evalMinExpPct = Number((Number(c.minExposureRatio ?? 0) * 100).toFixed(4));
      const visMinRaw = ($("inMinExp")?.value || "").trim();
      const visMin = visMinRaw === "" ? NaN : Number(visMinRaw);
      if (!Number.isFinite(visMin) || Math.abs(visMin - evalMinExpPct) > 1e-4) {
        throw new Error(
          "Visible Min Exposure (" + (visMinRaw ? visMinRaw + "%" : "empty") + ") differs from evaluated ("
          + evalMinExpPct + "%) — click Re-Evaluate Live before signing."
        );
      }
      if (checkTopSlippage) {
        const evalSlip = Number(c.slippageBps ?? 100);
        const visSlipRaw = ($("inSlippage")?.value || "").trim();
        const visSlip = visSlipRaw === "" ? NaN : Number(visSlipRaw);
        if (!Number.isFinite(visSlip) || visSlip !== evalSlip) {
          throw new Error(
            "Visible Slippage (" + (visSlipRaw ? visSlipRaw + " bps" : "empty") + ") differs from evaluated ("
            + evalSlip + " bps) — click Re-Evaluate Live before signing."
          );
        }
      }
    }

    function updateV2SignButtons() {
      const hasWallet = Boolean(connectedMainnetWallet?.pubkey);
      const isLiveWalletMode = currentAsset === "SOL" && currentData?.positionMode === "LIVE_PHOENIX_WALLET";
      const apAvail = Boolean(currentData?.decision?.atomicBlendPlan?.available);
      const apEligible = Boolean(currentData?.decision?.atomicBlendPlan?.eligible);
      const tsEligible = Boolean(currentData?.decision?.twoStrikeLadder?.bestCandidate?.eligible);
      let abFormFresh = true;
      let abFormErr = "";
      try { assertEvaluatedRiskFormFresh({ checkTopSlippage: true }); } catch (e) { abFormFresh = false; abFormErr = e?.message || "Re-evaluate first"; }
      let tsFormFresh = true;
      let tsFormErr = "";
      try { assertEvaluatedRiskFormFresh({ checkTopSlippage: true }); } catch (e) { tsFormFresh = false; tsFormErr = e?.message || "Re-evaluate first"; }
      const btnAb = $("btnSignAtomicBlend");
      if (btnAb) {
        btnAb.style.display = hasWallet ? "inline-flex" : "none";
        btnAb.disabled = !(hasWallet && isLiveWalletMode && apAvail && apEligible && abFormFresh);
        btnAb.title = !isLiveWalletMode
          ? "Live signing disabled in What-If Stress Test mode"
          : !apAvail
            ? "No active live Phoenix SOL position"
            : !apEligible
              ? "Live signing blocked: Atomic Blend exceeds maxAcceptableLossUsd cap"
              : !abFormFresh
                ? abFormErr
                : "";
      }
      const btnTs = $("btnSignTwoStrike");
      if (btnTs) {
        btnTs.style.display = hasWallet ? "inline-flex" : "none";
        btnTs.disabled = !(hasWallet && isLiveWalletMode && tsEligible && tsFormFresh);
        btnTs.title = !isLiveWalletMode
          ? "Live signing disabled in What-If Stress Test mode"
          : !tsEligible
            ? "Live signing blocked: 2-strike candidate exceeds maxAcceptableLossUsd cap"
            : !tsFormFresh
              ? tsFormErr
              : "";
      }
    }

    async function signAndBroadcastMainnetBundle(msgBytes, blockhash, label, guardCheck) {
      if (!connectedMainnetWallet?.pubkey) throw new Error("Connect Phantom / Solflare (Mainnet) first to sign live.");
      const w = { ...connectedMainnetWallet };
      if (typeof guardCheck === "function") guardCheck(w.pubkey);
      const unsignedWire = new Uint8Array(1 + 64 + msgBytes.length);
      unsignedWire[0] = 1;
      unsignedWire.set(msgBytes, 65);
      let wireBytes;
      if (w.kind === "standard") {
        const res = await w.wallet.features["solana:signTransaction"].signTransaction({
          transaction: unsignedWire,
          account: w.account,
          chain: "solana:mainnet",
        });
        const first = Array.isArray(res) ? res[0] : res;
        wireBytes = first?.signedTransaction ? new Uint8Array(first.signedTransaction) : null;
        if (!wireBytes) throw new Error("Wallet Standard did not return signedTransaction bytes");
      } else {
        const txShim = buildLegacyTxShim(msgBytes, w.pubkey, blockhash);
        const signed = await w.provider.signTransaction(txShim);
        wireBytes = typeof signed?.serialize === "function" ? new Uint8Array(signed.serialize()) : null;
        if (!wireBytes) throw new Error("Injected wallet did not return serializable signed Legacy transaction");
      }
      // Recheck captured wallet/mode/form state IMMEDIATELY after wallet approval
      if (typeof guardCheck === "function") guardCheck(w.pubkey);
      await verifySignedWireLocal(wireBytes, msgBytes, w.pubkey);
      // Recheck AGAIN immediately after async Ed25519 verification before relaying!
      if (typeof guardCheck === "function") guardCheck(w.pubkey);
      logExec(label + ": post-sign Ed25519 verified locally. Broadcasting via /api/rpc/mainnet...");
      return await rpcCluster("mainnet-beta", "sendTransaction", [bytesToB64(wireBytes), { encoding: "base64", skipPreflight: false, preflightCommitment: "confirmed" }]);
    }

    function computeLocalAtomicLimitPrice(refPrice, phoenixSide, slippageBps) {
      const ref = Number(refPrice);
      if (!Number.isFinite(ref) || ref <= 0) return null;
      const slipFrac = Math.max(0.001, Math.min(0.20, Number(slippageBps || 100) / 10000));
      return Math.round((phoenixSide === 1 ? ref * (1 - slipFrac) : ref * (1 + slipFrac)) * 1e6) / 1e6;
    }

    function localPriceUsdToTicks(priceUsd, tickSize, baseLotsDecimals, side) {
      const str = Number(priceUsd).toFixed(8);
      const m = /^(\\d+)(?:\\.(\\d+))?$/.exec(str);
      if (!m) throw new Error("Invalid local limit price");
      const scale = 10n ** BigInt((m[2] || "").length);
      const num = BigInt(m[1] + (m[2] || ""));
      let scaledNum = num * 1000000n;
      let denom = scale * BigInt(tickSize);
      const decScale = 10n ** BigInt(Math.abs(baseLotsDecimals));
      if (baseLotsDecimals >= 0) denom *= decScale;
      else scaledNum *= decScale;
      return side === 0 ? scaledNum / denom : (scaledNum + denom - 1n) / denom;
    }

    function computePreparedAtomicBlendWorstLoss(localVerified, payload, solMeta) {
      const decision = payload?.decision;
      const tr = decision?.trader;
      const base = decision?.baseline;
      const bounds = decision?.sharedLadderBounds;
      const phx = localVerified?.phoenix;
      const sw = localVerified?.swaps?.[0];
      if (!tr || !base || !bounds || !phx || !sw) return null;
      const mkt = (MAINNET_POOLS || []).find((p) => p.marketPda === sw.market);
      if (!mkt || !Number.isFinite(Number(mkt.strikeUsd))) return null;
      const S0 = Number(base.S0);
      const qtyBase = Number(tr.qtyBase);
      const side = tr.side;
      const sign = side === "LONG" ? 1 : -1;
      const decs = Number(solMeta?.baseLotsDecimals ?? tr.baseLotsDecimals ?? 2);
      const tickSize = Number(solMeta?.tickSize ?? 100);
      const trimQty = Number(phx.numBaseLots) / (10 ** decs);
      if (!Number.isFinite(trimQty) || trimQty <= 0 || trimQty > qtyBase + 1e-9) return null;
      const remQty = Math.max(0, qtyBase - trimQty);
      // Conservative fill price: worst allowed Phoenix IOC limit price from verified message ticks!
      const limitFillPriceUsd = (Number(phx.priceInTicks) * tickSize * (10 ** decs)) / 1e6;
      const takerFeeRate = Number(tr.baseTakerFee ?? 0.00035);
      const trimRealizedVsS0 = sign * trimQty * (limitFillPriceUsd - S0);
      const trimFeeUsd = trimQty * limitFillPriceUsd * takerFeeRate;
      const fundingUsd = Number(decision?.constraints?.fundingAssumptionUsd || 0);
      const spendUi = Number(sw.amountInRaw) / 1e6;
      const minOutUi = Number(sw.minOutputRaw) / 1e6;
      const strikeUsd = Number(mkt.strikeUsd);
      const comparison = payload?.selectedMarket?.comparison || "gt";
      const coverSide = side === "LONG" ? "NO" : "YES";
      const pts = Array.isArray(bounds.exactBoundaryPoints) && bounds.exactBoundaryPoints.length
        ? bounds.exactBoundaryPoints
        : (bounds.unionPrices || [S0, bounds.favPrice, bounds.farAdversePrice]).flatMap((p) => [{ price: p, limitSide: 0 }, { price: p, limitSide: comparison === "gt" ? 1 : -1 }]);
      let minPnl = Infinity;
      for (const pt of pts) {
        const p = Number(pt.price);
        const ls = Number(pt.limitSide || 0);
        const perpOpen = sign * remQty * (p - S0);
        const yesWins = comparison === "gt" ? (p > strikeUsd || (p === strikeUsd && ls > 0)) : (p > strikeUsd || (p === strikeUsd && ls >= 0));
        const pay = (coverSide === "YES" ? yesWins : !yesWins) ? minOutUi : 0;
        const pnl = trimRealizedVsS0 + perpOpen - trimFeeUsd - fundingUsd - spendUi + pay;
        if (pnl < minPnl) minPnl = pnl;
      }
      return Math.max(0, -minPnl);
    }

    async function runAtomicBlendAction({ fault = "none", signLive = false } = {}) {
      const mySeq = ++atomicSimSeq;
      const outEl = $("atomicSimResult");
      const ap = currentData?.decision?.atomicBlendPlan;
      if (!ap?.available) {
        outEl.innerHTML = '<div class="notice warn xs">No active Phoenix SOL position to build an Atomic Blend TX.</div>';
        return;
      }
      const origLotsStr = $("inAtomicLots").value;
      const origPoolStr = $("inAtomicPool").value;
      const origSpendStr = $("inAtomicSpend").value;
      const origSlipStr = $("inAtomicSlip").value;
      const origTopSlipStr = $("inSlippage").value;
      const origMaxLossStr = $("inMaxLoss").value;
      const origMinExpStr = $("inMinExp").value;
      const trimBaseLots = Number(origLotsStr);
      const marketPda = origPoolStr;
      const amountInUsdc = Number(origSpendStr);
      const slippageBps = Number(origSlipStr);
      if (!Number.isInteger(trimBaseLots) || trimBaseLots < 1 || trimBaseLots > 100000) {
        outEl.innerHTML = '<div class="notice err xs">Trim Lots must be a positive integer.</div>';
        return;
      }
      if (!Number.isFinite(amountInUsdc) || amountInUsdc < 0.01 || amountInUsdc > 200) {
        outEl.innerHTML = '<div class="notice err xs">Cover USDC must be between 0.01 and 200.</div>';
        return;
      }
      if (!Number.isInteger(slippageBps) || slippageBps < 10 || slippageBps > 2000) {
        outEl.innerHTML = '<div class="notice err xs">Slippage must be an integer in [10, 2000] bps.</div>';
        return;
      }

      const btns = [$("btnSimAtomicPass"), $("btnSimAtomic24578"), $("btnSimAtomic6007"), $("btnSignAtomicBlend")].filter(Boolean);
      btns.forEach((b) => (b.disabled = true));
      outEl.innerHTML = '<div class="notice xs" data-in-progress="1">Preparing &amp; verifying single-TX Atomic Blend on live Mainnet RPC…</div>';
      try {
        if (currentData?.positionMode !== "LIVE_PHOENIX_WALLET") {
          throw new Error("Turn off What-If Stress Test to run Atomic Blend against a REAL on-chain Phoenix position.");
        }
        if (signLive) {
          assertEvaluatedRiskFormFresh({ checkTopSlippage: true });
        }
        const evalWallet = currentData?.snapshots?.phoenixTrader?.wallet || "";
        const signer = signLive ? connectedMainnetWallet?.pubkey : evalWallet;
        if (!isValidSolanaPubkey(signer)) throw new Error("Missing valid evaluated Phoenix trader wallet.");
        if (signLive && signer !== evalWallet) {
          outEl.innerHTML =
            '<div class="notice warn xs" style="margin-bottom:0;">'
            + '<strong>Wallet Mismatch — Live Signing Blocked:</strong> Connected wallet <span class="mono">' + escHtml(signer.slice(0, 8)) + '…</span> does not match evaluated Phoenix trader <span class="mono">' + escHtml(evalWallet.slice(0, 8)) + '…</span>. Evaluate your connected wallet&apos;s real Phoenix position first: '
            + '<button type="button" class="btn primary tiny" id="btnEvalConnectedWallet" style="margin-top:4px;">Evaluate Connected Wallet</button>'
            + '</div>';
          if ($("btnEvalConnectedWallet")) {
            $("btnEvalConnectedWallet").onclick = () => {
              $("inWallet").value = signer;
              $("inSub").value = "";
              $("chkStress").checked = false;
              $("stressInputs").style.display = "none";
              $("inMaxLoss").value = "";
              runEvaluate();
            };
          }
          return;
        }
        let signerNote = "";
        if (!signLive) {
          // Strict same-wallet invariant: NEVER silently substitute a different trader with a different side/position!
          const balRes = await fetch("/api/wallet/balances?cluster=mainnet-beta&wallet=" + encodeURIComponent(signer)).then((r) => r.json()).catch(() => null);
          if (mySeq !== atomicSimSeq) return;
          if (!balRes?.ok || Number(balRes.ataUsdcUi || 0) < amountInUsdc || Number(balRes.solUi || 0) < 0.006) {
            outEl.innerHTML =
              '<div class="notice warn xs" style="margin-bottom:0;">'
              + '<strong>Same-Wallet Dry-Run Prerequisite:</strong> Wallet <span class="mono">' + escHtml(signer.slice(0, 8)) + '…</span> holds '
              + escHtml(Number(balRes?.ataUsdcUi || 0).toFixed(4)) + ' canonical-ATA USDC (need &gt;= ' + escHtml(amountInUsdc.toFixed(2)) + ' USDC + 0.006 SOL). '
              + 'Connect Phantom/Solflare, OR switch to live public SOL+USDC trader <span class="mono">96GLv8FH…</span> (holds real LONG 0.83 SOL + canonical-ATA USDC): '
              + '<button type="button" class="btn primary tiny" id="btnSwitchToAtomicTrader" style="margin-top:4px;">Load Same-Wallet Trader 96GLv8FH…</button>'
              + '</div>';
            if ($("btnSwitchToAtomicTrader")) {
              $("btnSwitchToAtomicTrader").onclick = () => {
                $("inWallet").value = "96GLv8FHdDH1UbkkqBwwqMi3j5duydiRZLr9WkmTPDEZ";
                $("inSub").value = "";
                $("chkStress").checked = false;
                $("stressInputs").style.display = "none";
                $("inMaxLoss").value = "";
                runEvaluate();
              };
            }
            return;
          }
          signerNote = " (same-wallet dry-run · " + Number(balRes.ataUsdcUi).toFixed(2) + " canonical ATA USDC)";
        }

        const approvedLimitPriceUsd = computeLocalAtomicLimitPrice(ap.refBookPriceUsd, ap.phoenixSide, slippageBps);
        if (!approvedLimitPriceUsd) throw new Error("Missing live Phoenix reference book price for limit bound.");
        const phxEx = currentData?.snapshots?.phoenixExchange || null;
        const solMeta = phxEx?.marketsBySymbol?.SOL || { tickSize: 100, baseLotsDecimals: 2 };
        const approvedLimitTicks = localPriceUsdToTicks(approvedLimitPriceUsd, solMeta.tickSize, solMeta.baseLotsDecimals, ap.phoenixSide);

        const prepRes = await fetch("/api/atomic-blend/prepare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            signer,
            subaccountIndex: ap.subaccountIndex ?? 0,
            marketPda,
            direction: ap.coverDirection,
            amountInUsdc,
            slippageBps,
            trimBaseLots,
            phoenixSide: ap.phoenixSide,
            limitPriceUsd: approvedLimitPriceUsd,
            simulationFault: signLive ? "none" : fault,
          }),
        });
        const prep = await prepRes.json();
        if (mySeq !== atomicSimSeq) return;
        if (!prepRes.ok || !prep.ok) throw new Error(prep.error || ("Prepare failed HTTP " + prepRes.status));

        const msgBytes = b64ToBytes(prep.messageBase64);
        const expectedDirByte = ap.coverDirection === "usdcToNo" ? 1 : 0;
        const checkBounds = (signLive || fault === "none")
          ? (ap.phoenixSide === 1 ? { minApprovedTicks: approvedLimitTicks.toString() } : { maxApprovedTicks: approvedLimitTicks.toString() })
          : {};
        const localVerified = verifyV2BundleMessageLocal(msgBytes, {
          kind: "ATOMIC_PHOENIX_BLEND",
          signer,
          phoenixExchange: phxEx,
          phoenixTraderPda: prep.phoenix?.traderPda,
          phoenixSide: ap.phoenixSide,
          trimBaseLots,
          phoenixPriceInTicks: prep.phoenix?.priceInTicks,
          ...checkBounds,
          legs: [{ marketPda, dirByte: expectedDirByte, amountInRaw: Math.round(amountInUsdc * 1e6), minOutputRaw: prep.quote?.effectiveMinOutputRaw }],
        });

        if (signLive) {
          const tr = currentData?.decision?.trader;
          const livePre = prep.preState;
          if (
            !tr
            || !livePre
            || livePre.traderSide == null
            || livePre.traderBaseLots == null
            || livePre.traderSide !== tr.side
            || Number(livePre.traderBaseLots) !== Number(tr.basePositionLots)
          ) {
            throw new Error(
              "Live Atomic Blend signing BLOCKED: live Phoenix position ("
              + (livePre?.traderSide ?? "unavailable") + " " + (livePre?.traderBaseLots ?? "?")
              + " lots) differs from evaluated position ("
              + (tr?.side ?? "?") + " " + (tr?.basePositionLots ?? "?")
              + " lots). Re-evaluate before signing."
            );
          }
          const minExpRatio = Number(currentData?.decision?.constraints?.minExposureRatio ?? 0);
          const totalAbsLots = Math.abs(Number(tr.basePositionLots));
          const remExpRatio = totalAbsLots > 0 ? Math.max(0, (totalAbsLots - trimBaseLots) / totalAbsLots) : 0;
          if (remExpRatio < minExpRatio - 1e-9) {
            throw new Error(
              "Live Atomic Blend signing BLOCKED: trimming " + trimBaseLots + "/" + totalAbsLots
              + " lots leaves " + (remExpRatio * 100).toFixed(1) + "% exposure < minExposureRatio ("
              + (minExpRatio * 100).toFixed(1) + "%)."
            );
          }
          const evaluatedMaxLoss = Number(currentData?.decision?.constraints?.maxAcceptableLossUsd);
          const freshWorstLoss = computePreparedAtomicBlendWorstLoss(localVerified, currentData, solMeta);
          if (freshWorstLoss == null || !Number.isFinite(evaluatedMaxLoss) || freshWorstLoss > evaluatedMaxLoss + 1e-9) {
            throw new Error(
              "Live Atomic Blend signing BLOCKED: conservative prepared worst-case loss ($"
              + (freshWorstLoss != null ? freshWorstLoss.toFixed(4) : "?")
              + " at Phoenix IOC limit + PREDICT minOutput) exceeds maxAcceptableLossUsd ($"
              + (Number.isFinite(evaluatedMaxLoss) ? evaluatedMaxLoss.toFixed(4) : "?")
              + "). Tighten Slip (bps) or adjust Trim Lots / Max Loss."
            );
          }
          const guardCheck = (expectedSigner) => {
            if (mySeq !== atomicSimSeq) throw new Error("Broadcast aborted: Atomic Blend state changed while signing.");
            if (currentAsset !== "SOL") throw new Error("Broadcast aborted: switched away from SOL Mainnet mode.");
            if (connectedMainnetWallet?.pubkey !== expectedSigner) throw new Error("Broadcast aborted: wallet disconnected or switched.");
            if (currentData?.positionMode !== "LIVE_PHOENIX_WALLET" || currentData?.snapshots?.phoenixTrader?.wallet !== expectedSigner) {
              throw new Error("Broadcast aborted: evaluated Phoenix wallet changed.");
            }
            if (
              $("inAtomicLots").value !== origLotsStr
              || $("inAtomicPool").value !== origPoolStr
              || $("inAtomicSpend").value !== origSpendStr
              || $("inAtomicSlip").value !== origSlipStr
              || $("inSlippage").value !== origTopSlipStr
              || $("inMaxLoss").value !== origMaxLossStr
              || $("inMinExp").value !== origMinExpStr
            ) {
              throw new Error("Broadcast aborted: Atomic Blend inputs or risk constraints were edited/cleared while signing.");
            }
          };
          const sig = await signAndBroadcastMainnetBundle(msgBytes, prep.blockhash, "Atomic Blend", guardCheck);
          await confirmAndRenderTx({
            txSig: sig,
            cluster: "mainnet-beta",
            containerEl: outEl,
            label: "Atomic Blend",
            signerPubkey: signer,
          });
          refreshMainnetBalances();
          return;
        }

        const simRes = await fetch("/api/swap/simulate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cluster: "mainnet-beta", messageBase64: prep.messageBase64 }),
        });
        const sim = await simRes.json();
        if (mySeq !== atomicSimSeq) return;
        if (!simRes.ok || !sim.ok) throw new Error(sim.error || ("Simulate failed HTTP " + simRes.status));

        const d = sim.postStateDiff || {};
        const phx = d.phoenix || {};
        const leg0 = d.legs?.[0];
        const rb = sim.rollbackProof;
        const okExpectedRollback = fault !== "none" && Boolean(rb);
        const boxCls = sim.simulationPassed || okExpectedRollback ? "ok" : "warn";
        const headline = sim.simulationPassed
          ? "ATOMIC 2-LEG BLEND PASSED (1 Legacy TX · BOTH Phoenix & PREDICT Succeeded)"
          : okExpectedRollback
            ? "BIDIRECTIONAL ATOMIC ROLLBACK VERIFIED (" + rb.direction + ")"
            : "ATOMIC SIMULATION RETURNED ERROR";
        const diffSourceTag = d.stateObservationMode === "SVM_TX_REVERTED_INFERRED_UNCHANGED"
          ? "SVM-reverted (RPC accounts: null → state unchanged)"
          : d.stateObservationMode === "PARTIAL_PRE_STATE_UNAVAILABLE"
            ? "Partial pre-state RPC unavailable (deltas omitted where unmeasured)"
            : d.stateObservationMode === "MEASURED_SAME_SLOT_SIM_AND_RETURN"
              ? "Measured same-slot (slot " + d.simSlot + ", sim accounts & Phoenix return)"
              : "Measured across slots (rpcPre " + (d.preStateSlot ?? "?") + (d.phoenixPreSlot != null ? (", phxPre " + d.phoenixPreSlot) : "") + " → sim " + (d.simSlot ?? "?") + ", sim accounts & Phoenix return)";
        const fmtMaybeDelta = (v) => v == null ? "N/A" : ((Number(v) >= 0 ? "+" : "") + Number(v).toFixed(6));

        logExec("V2 Atomic Blend [" + fault + "]: wire=" + localVerified.wireBytesLength + "B CU=" + sim.unitsConsumed + " err=" + JSON.stringify(sim.err) + " phxLots=" + phx.beforeBaseLots + "->" + phx.afterBaseLots + " usdc=" + d.usdcDeltaUi);
        outEl.innerHTML =
          '<div class="notice ' + boxCls + ' xs" style="margin-bottom:0;">'
          + '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">'
          + '<strong>' + escHtml(headline) + '</strong>'
          + '<span class="badge pass">✓ LOCAL 10-ACCT PHOENIX + 12-ACCT PREDICT VERIFIED</span>'
          + '</div>'
          + '<div class="mono" style="margin-top:4px;">Slot ' + escHtml(sim.slot) + ' · Wire ' + escHtml(localVerified.wireBytesLength) + '/1232 B · CU ' + escHtml(sim.unitsConsumed ?? "null") + '/1,400,000 · err=' + escHtml(JSON.stringify(sim.err)) + escHtml(signerNote) + '</div>'
          + '<div class="mono accent-readout" style="margin-top:4px;">'
          + 'State Mode: ' + escHtml(diffSourceTag) + '<br/>'
          + 'Leg 1 (Phoenix ' + escHtml(phx.side || "") + '): Lots <strong>' + escHtml(phx.beforeBaseLots ?? "—") + ' → ' + escHtml(phx.afterBaseLots ?? "—") + '</strong>'
          + (sim.simulationPassed ? (' · Filled ' + escHtml(phx.effectiveFilledBaseLots) + ' lots ($' + escHtml(Number(phx.filledQuoteUsd || 0).toFixed(4)) + ' @ $' + escHtml(Number(phx.avgFillPriceUsd || 0).toFixed(2)) + ')') : (' · Reverted by SVM (' + escHtml(phx.filledBaseLotsInLog || 0) + ' pre-revert lots undone)'))
          + '<br/>Leg 2 (PREDICT): Canonical USDC <strong>' + escHtml(fmtMaybeDelta(d.usdcDeltaUi)) + '</strong> · '
          + escHtml(leg0?.side || "OUT") + ' Shares <strong>' + escHtml(fmtMaybeDelta(leg0?.sharesDeltaUi)) + '</strong>'
          + '</div>'
          + (rb ? '<div style="margin-top:4px;"><strong>Rollback Proof:</strong> ' + escHtml(rb.summary) + '</div>' : '')
          + '</div>';
      } catch (err) {
        if (mySeq === atomicSimSeq) {
          logExec("V2 Atomic Blend error: " + (err?.message || err));
          outEl.innerHTML = '<div class="notice err xs" style="margin-bottom:0;">' + escHtml(err?.message || err) + '</div>';
        }
      } finally {
        if (mySeq === atomicSimSeq) {
          btns.forEach((b) => (b.disabled = false));
          updateV2SignButtons();
        }
      }
    }

    function computePreparedTwoStrikeWorstLoss(verifiedSwaps, payload) {
      const decision = payload?.decision;
      const tr = decision?.trader;
      const base = decision?.baseline;
      const bounds = decision?.sharedLadderBounds;
      if (!tr || !base || !bounds || !Array.isArray(verifiedSwaps) || verifiedSwaps.length !== 2) return null;
      const S0 = Number(base.S0);
      const qtyBase = Number(tr.qtyBase);
      const side = tr.side;
      const fundingUsd = Number(decision?.constraints?.fundingAssumptionUsd || 0);
      const comparison = payload?.selectedMarket?.comparison || "gt";
      const coverSide = side === "LONG" ? "NO" : "YES";
      const pts = Array.isArray(bounds.exactBoundaryPoints) && bounds.exactBoundaryPoints.length
        ? bounds.exactBoundaryPoints
        : (bounds.unionPrices || [S0, bounds.favPrice, bounds.farAdversePrice]).flatMap((p) => [{ price: p, limitSide: 0 }, { price: p, limitSide: comparison === "gt" ? 1 : -1 }]);
      const legData = verifiedSwaps.map((sw) => {
        const mkt = (MAINNET_POOLS || []).find((p) => p.marketPda === sw.market);
        if (!mkt || !Number.isFinite(Number(mkt.strikeUsd))) return null;
        return {
          strikeUsd: Number(mkt.strikeUsd),
          spendUi: Number(sw.amountInRaw) / 1e6,
          minOutUi: Number(sw.minOutputRaw) / 1e6,
        };
      });
      if (legData.some((x) => !x)) return null;
      const totalSpend = legData[0].spendUi + legData[1].spendUi;
      let minPnl = Infinity;
      for (const pt of pts) {
        const p = Number(pt.price);
        const ls = Number(pt.limitSide || 0);
        const perp = side === "LONG" ? (p - S0) * qtyBase : (S0 - p) * qtyBase;
        let pay = 0;
        for (const l of legData) {
          const yesWins = comparison === "gt" ? (p > l.strikeUsd || (p === l.strikeUsd && ls > 0)) : (p > l.strikeUsd || (p === l.strikeUsd && ls >= 0));
          const wins = coverSide === "YES" ? yesWins : !yesWins;
          if (wins) pay += l.minOutUi;
        }
        const pnl = perp - fundingUsd - totalSpend + pay;
        if (pnl < minPnl) minPnl = pnl;
      }
      return Math.max(0, -minPnl);
    }

    async function runTwoStrikeAction({ signLive = false, scaledBudgetUsdc = null } = {}) {
      const mySeq = ++twoStrikeSimSeq;
      const outEl = $("twoStrikeSimResult");
      const ts = currentData?.decision?.twoStrikeLadder;
      if (!ts?.available || !ts.bestCandidate?.legs || ts.bestCandidate.legs.length !== 2) {
        outEl.innerHTML = '<div class="notice warn xs">No 2-strike candidate available for current wallet.</div>';
        return;
      }
      const rawLegs = ts.bestCandidate.legs;
      const rawTotal = Number(ts.bestCandidate.totalSpendUsdc || 0);
      const scaleFactor = scaledBudgetUsdc && rawTotal > 0 ? scaledBudgetUsdc / rawTotal : 1;
      const legs = rawLegs.map((l) => ({
        ...l,
        spendUsdc: Math.max(0.05, Math.round(l.spendUsdc * scaleFactor * 1e4) / 1e4),
      }));
      const totalSpend = Math.round((legs[0].spendUsdc + legs[1].spendUsdc) * 1e4) / 1e4;
      const origSlipStr = $("inSlippage").value;
      const origMaxLossStr = $("inMaxLoss").value;
      const origMinExpStr = $("inMinExp").value;
      const slippageBps = Number(currentData?.decision?.constraints?.slippageBps || 200);
      const evaluatedMaxLoss = Number(currentData?.decision?.constraints?.maxAcceptableLossUsd);
      const evalWallet = currentData?.snapshots?.phoenixTrader?.wallet || "";
      const btns = [$("btnSimTwoStrike"), $("btnSignTwoStrike")].filter(Boolean);
      btns.forEach((b) => (b.disabled = true));
      outEl.innerHTML = '<div class="notice xs" data-in-progress="1">Preparing &amp; verifying 2-Strike Atomic Bundle (2× PREDICT swaps in 1 Legacy TX)…</div>';
      try {
        if (signLive) {
          assertEvaluatedRiskFormFresh({ checkTopSlippage: true });
          if (currentAsset !== "SOL" || currentData?.positionMode !== "LIVE_PHOENIX_WALLET") {
            throw new Error("Live 2-Strike signing is disabled in What-If Stress Test mode. Evaluate a real on-chain Phoenix SOL wallet first.");
          }
          if (!ts.bestCandidate.eligible) {
            throw new Error(
              "Live 2-Strike signing BLOCKED: modeled worst-case loss ($"
              + Number(ts.bestCandidate.worstCaseLossUsd || 0).toFixed(4)
              + ") exceeds maxAcceptableLossUsd ($"
              + (Number.isFinite(evaluatedMaxLoss) ? evaluatedMaxLoss.toFixed(4) : "?")
              + ")."
            );
          }
          if (!connectedMainnetWallet?.pubkey) throw new Error("Connect Phantom / Solflare (Mainnet) first to sign live.");
          if (connectedMainnetWallet.pubkey !== evalWallet) {
            outEl.innerHTML =
              '<div class="notice warn xs" style="margin-bottom:0;">'
              + '<strong>Wallet Mismatch — Live Signing Blocked:</strong> Connected wallet <span class="mono">' + escHtml(connectedMainnetWallet.pubkey.slice(0, 8)) + '…</span> does not match evaluated Phoenix trader <span class="mono">' + escHtml(evalWallet.slice(0, 8)) + '…</span>. Evaluate your connected wallet first: '
              + '<button type="button" class="btn primary tiny" id="btnEvalConnectedWalletTs" style="margin-top:4px;">Evaluate Connected Wallet</button>'
              + '</div>';
            if ($("btnEvalConnectedWalletTs")) {
              $("btnEvalConnectedWalletTs").onclick = () => {
                $("inWallet").value = connectedMainnetWallet.pubkey;
                $("inSub").value = "";
                $("chkStress").checked = false;
                $("stressInputs").style.display = "none";
                $("inMaxLoss").value = "";
                runEvaluate();
              };
            }
            return;
          }
        }
        let signer = signLive ? connectedMainnetWallet?.pubkey : null;
        let dryNote = scaledBudgetUsdc ? " (explicit $" + totalSpend.toFixed(2) + " dry-run size)" : "";
        if (!signLive) {
          const drRes = await fetch("/api/swap/dry-run-payer?minUsdc=" + encodeURIComponent(String(Math.max(0.05, totalSpend))));
          const dr = await drRes.json().catch(() => ({}));
          if (mySeq !== twoStrikeSimSeq) return;
          if (!drRes.ok || !dr?.ok || !isValidSolanaPubkey(dr.payer)) {
            outEl.innerHTML =
              '<div class="notice warn xs" style="margin-bottom:0;">'
              + escHtml(dr?.error || ("No public dry-run ATA holds >= $" + totalSpend.toFixed(2) + " USDC."))
              + ' <button type="button" class="btn primary tiny" id="btnSimTwoStrikeScaled" style="margin-top:4px;">Dry-Run Same 2-Strike Split at $4.00</button>'
              + '</div>';
            if ($("btnSimTwoStrikeScaled")) {
              $("btnSimTwoStrikeScaled").onclick = () => runTwoStrikeAction({ signLive: false, scaledBudgetUsdc: 4 });
            }
            return;
          }
          signer = dr.payer;
          dryNote += " (public dry-run ATA " + signer.slice(0, 8) + "… · " + Number(dr.ataUsdcUi).toFixed(2) + " USDC)";
        }
        const prepRes = await fetch("/api/two-strike/prepare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            signer,
            slippageBps,
            legs: legs.map((l) => ({ marketPda: l.marketPda, direction: l.direction, amountInUsdc: l.spendUsdc })),
          }),
        });
        const prep = await prepRes.json();
        if (mySeq !== twoStrikeSimSeq) return;
        if (!prepRes.ok || !prep.ok) throw new Error(prep.error || ("2-strike prepare HTTP " + prepRes.status));

        const msgBytes = b64ToBytes(prep.messageBase64);
        const localVerified = verifyV2BundleMessageLocal(msgBytes, {
          kind: "TWO_STRIKE_BUNDLE",
          signer,
          legs: legs.map((l, i) => ({
            marketPda: l.marketPda,
            dirByte: l.direction === "usdcToNo" ? 1 : 0,
            amountInRaw: Math.round(l.spendUsdc * 1e6),
            minOutputRaw: prep.legs?.[i]?.minOutputRaw,
          })),
        });

        if (signLive) {
          // Live uncached Phoenix position parity check BEFORE wallet prompt (#10)
          const tr = currentData?.decision?.trader;
          const subQs = tr?.subaccountIndex != null ? ("&sub=" + encodeURIComponent(String(tr.subaccountIndex))) : "";
          const liveTrRes = await fetch("/api/phoenix/trader-live?symbol=SOL&wallet=" + encodeURIComponent(signer) + subQs);
          const liveTr = await liveTrRes.json().catch(() => ({}));
          if (mySeq !== twoStrikeSimSeq) return;
          if (
            !liveTrRes.ok
            || !liveTr?.ok
            || !tr
            || liveTr.side !== tr.side
            || Number(liveTr.basePositionLots) !== Number(tr.basePositionLots)
          ) {
            throw new Error(
              "Live 2-Strike signing BLOCKED: live Phoenix position ("
              + (liveTr?.side ?? "unavailable") + " " + (liveTr?.basePositionLots ?? "?")
              + " lots) differs from evaluated position ("
              + (tr?.side ?? "?") + " " + (tr?.basePositionLots ?? "?")
              + " lots). Re-evaluate before signing."
            );
          }
          // Recalculate exact worst-case loss from verified Solana message bytes (actual amountInRaw & minOutputRaw) before signing!
          const freshWorstLoss = computePreparedTwoStrikeWorstLoss(localVerified.swaps, currentData);
          if (freshWorstLoss == null || !Number.isFinite(evaluatedMaxLoss) || freshWorstLoss > evaluatedMaxLoss + 1e-9) {
            throw new Error(
              "Live 2-Strike signing BLOCKED: fresh prepared pm-AMM quotes yield worst-case loss $"
              + (freshWorstLoss != null ? freshWorstLoss.toFixed(4) : "?")
              + " > maxAcceptableLossUsd $"
              + (Number.isFinite(evaluatedMaxLoss) ? evaluatedMaxLoss.toFixed(4) : "?")
              + ". Re-evaluate before signing."
            );
          }
          // Live SVM preflight check BEFORE wallet prompt so high-CU (1.4M) pairs never waste user gas!
          const preSimRes = await fetch("/api/swap/simulate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ cluster: "mainnet-beta", messageBase64: prep.messageBase64 }),
          });
          const preSim = await preSimRes.json().catch(() => ({}));
          if (mySeq !== twoStrikeSimSeq) return;
          if (!preSimRes.ok || preSim?.ok !== true || preSim?.simulationPassed !== true || preSim?.err !== null) {
            throw new Error(
              "Live 2-Strike signing BLOCKED: live SVM preflight failed before signing (CU="
              + (preSim?.unitsConsumed ?? "?") + "/1,400,000, err=" + JSON.stringify(preSim?.err ?? preSim?.error ?? "unknown") + ")."
            );
          }
          const guardCheck = (expectedSigner) => {
            if (mySeq !== twoStrikeSimSeq) throw new Error("Broadcast aborted: 2-Strike state changed while signing.");
            if (currentAsset !== "SOL") throw new Error("Broadcast aborted: switched away from SOL Mainnet mode.");
            if (connectedMainnetWallet?.pubkey !== expectedSigner) throw new Error("Broadcast aborted: wallet disconnected or switched.");
            if (currentData?.positionMode !== "LIVE_PHOENIX_WALLET" || currentData?.snapshots?.phoenixTrader?.wallet !== expectedSigner) {
              throw new Error("Broadcast aborted: evaluated Phoenix wallet or stress mode changed while signing.");
            }
            if (
              $("inSlippage").value !== origSlipStr
              || $("inMaxLoss").value !== origMaxLossStr
              || $("inMinExp").value !== origMinExpStr
            ) {
              throw new Error("Broadcast aborted: decision constraints (maxLoss/minExp/slippage) were edited or cleared while signing.");
            }
          };
          const sig = await signAndBroadcastMainnetBundle(msgBytes, prep.blockhash, "2-Strike Bundle", guardCheck);
          await confirmAndRenderTx({
            txSig: sig,
            cluster: "mainnet-beta",
            containerEl: outEl,
            label: "2-Strike Bundle",
            signerPubkey: signer,
          });
          refreshMainnetBalances();
          return;
        }

        const simRes = await fetch("/api/swap/simulate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cluster: "mainnet-beta", messageBase64: prep.messageBase64 }),
        });
        const sim = await simRes.json();
        if (mySeq !== twoStrikeSimSeq) return;
        if (!simRes.ok || !sim.ok) throw new Error(sim.error || ("2-strike simulate HTTP " + simRes.status));

        const d = sim.postStateDiff || {};
        const fmtMaybeDelta = (v) => v == null ? "N/A" : ((Number(v) >= 0 ? "+" : "") + Number(v).toFixed(6));
        const legLines = (d.legs || []).map((ld, idx) =>
          "Leg " + (idx + 1) + " ($" + legs[idx].strikeUsd + " " + ld.side + "): " + fmtMaybeDelta(ld.sharesDeltaUi) + " sh (min " + Number(ld.minOutputExpectedUi || 0).toFixed(4) + ")"
        ).join(" · ");
        logExec("V2 2-Strike Bundle: passed=" + sim.simulationPassed + " wire=" + localVerified.wireBytesLength + "B CU=" + sim.unitsConsumed + " pmSucc=" + sim.pmAmmSuccessCount + " usdc=" + d.usdcDeltaUi);
        outEl.innerHTML =
          '<div class="notice ' + (sim.simulationPassed ? "ok" : "warn") + ' xs" style="margin-bottom:0;">'
          + '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">'
          + '<strong>' + (sim.simulationPassed ? 'ATOMIC 2-STRIKE BUNDLE PASSED (2× GV1FMGHR::swap in 1 TX)' : '2-STRIKE SIMULATION FAILED') + '</strong>'
          + '<span class="badge pass">✓ 24 SWAP ACCOUNTS VERIFIED</span>'
          + '</div>'
          + '<div class="mono" style="margin-top:4px;">Slot ' + escHtml(sim.slot) + ' · Wire ' + escHtml(localVerified.wireBytesLength) + '/1232 B · CU ' + escHtml(sim.unitsConsumed ?? "null") + '/1,400,000 · pmAmmSuccessCount=' + escHtml(sim.pmAmmSuccessCount) + ' · err=' + escHtml(JSON.stringify(sim.err)) + escHtml(dryNote) + '</div>'
          + '<div class="mono accent-readout" style="margin-top:4px;">USDC Delta: <strong>' + escHtml(fmtMaybeDelta(d.usdcDeltaUi)) + '</strong> · ' + escHtml(legLines) + '</div>'
          + '</div>';
      } catch (err) {
        if (mySeq === twoStrikeSimSeq) {
          logExec("V2 2-Strike error: " + (err?.message || err));
          outEl.innerHTML = '<div class="notice err xs" style="margin-bottom:0;">' + escHtml(err?.message || err) + '</div>';
        }
      } finally {
        if (mySeq === twoStrikeSimSeq) {
          btns.forEach((b) => (b.disabled = false));
          updateV2SignButtons();
        }
      }
    }

    async function runAccrueProbe() {
      const mySeq = ++accrueSeq;
      const btn = $("btnRunAccrueProbe");
      const outEl = $("accrueProbeResult");
      const activePools = (MAINNET_POOLS || []).filter((p) => p.tradable !== false);
      const preferred = activePools.find((p) => p.key === "sol_55") || activePools[0] || (MAINNET_POOLS || [])[0] || null;
      const targetKey = preferred?.key || "sol_55";
      const targetStrike = preferred?.strikeUsd ?? 55;
      btn.disabled = true;
      outEl.innerHTML = '<div class="notice xs">Simulating permissionless GV1FMGHR::accrue on SOL &gt; $' + escHtml(targetStrike) + ' Mainnet pool…</div>';
      try {
        const r = await fetch("/api/pm-amm/accrue-probe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ marketKey: targetKey }),
        });
        const j = await r.json();
        if (mySeq !== accrueSeq) return;
        if (!r.ok || !j.ok) throw new Error(j.error || ("Accrue probe HTTP " + r.status));
        const dl = j.accrualDelta || {};
        outEl.innerHTML =
          '<div class="notice ' + (j.simulationPassed && j.accrualObserved ? "ok" : "warn") + ' xs" style="margin-bottom:0;">'
          + '<strong>Live Mainnet <span class="mono">GV1FMGHR::accrue</span> (dC_t Time-Decay Proof · SIMULATION_ONLY):</strong><br/>'
          + '<span class="mono">Pool SOL &gt; $' + escHtml(j.strikeUsd) + ' · Mode ' + escHtml(j.slotObservationMode || "—") + ' · PreSlot ' + escHtml(j.beforeSlot ?? "—") + ' → SimSlot ' + escHtml(j.simSlot ?? j.slot) + ' · CU ' + escHtml(j.unitsConsumed) + ' · err=' + escHtml(JSON.stringify(j.err))
          + ' · Elapsed ' + escHtml(dl.elapsedSeconds ?? "—") + 's · YES distributed ' + escHtml(j.before?.totalYesDistributed) + ' → ' + escHtml(j.after?.totalYesDistributed)
          + ' (+' + escHtml(dl.yesDistributedDeltaRaw ?? "0") + ') · NO distributed ' + escHtml(j.before?.totalNoDistributed) + ' → ' + escHtml(j.after?.totalNoDistributed)
          + ' (+' + escHtml(dl.noDistributedDeltaRaw ?? "0") + ')</span></div>';
      } catch (err) {
        if (mySeq === accrueSeq) {
          outEl.innerHTML = '<div class="notice err xs" style="margin-bottom:0;">' + escHtml(err?.message || err) + '</div>';
        }
      } finally {
        if (mySeq === accrueSeq) btn.disabled = false;
      }
    }

    async function switchMode(asset) {
      if (currentAsset === asset) return;
      currentAsset = asset;
      currentFundingUsd = 0;
      marketExplicitlyChosen = false;
      atomicSimSeq++;
      twoStrikeSimSeq++;
      accrueSeq++;
      if ($("atomicSimResult")) $("atomicSimResult").innerHTML = "";
      if ($("twoStrikeSimResult")) $("twoStrikeSimResult").innerHTML = "";
      if ($("accrueProbeResult")) $("accrueProbeResult").innerHTML = "";
      // Immediately clear previous cluster/asset results so stale SOL cards never flash under Devnet header (and vice versa)
      if ($("v2AtomicSection")) $("v2AtomicSection").style.display = "none";
      if ($("heroSplit")) $("heroSplit").classList.add("single");
      if ($("ladderSection")) $("ladderSection").style.display = "none";
      if ($("quantEdgeSection")) $("quantEdgeSection").style.display = "none";
      if ($("pinRiskChartCard")) $("pinRiskChartCard").style.display = "none";
      if ($("scenariosSection")) $("scenariosSection").style.display = "none";
      if ($("strategyCards")) $("strategyCards").innerHTML = "";
      if ($("verdictContainer")) {
        $("verdictContainer").innerHTML =
          '<div class="verdict-box"><span class="badge info">LOADING ' + escHtml(asset) + ' LIVE SNAPSHOT</span>'
          + '<div class="verdict-headline" style="font-size:20px;">Fetching Phoenix ' + escHtml(asset) + ' &amp; PREDICT pools…</div></div>';
      }
      bumpExecForm("switched mode to " + asset);
      $("execReceiptWrap").innerHTML = "";
      $("inSub").value = "";
      if (walletSource !== "user") {
        $("inWallet").value = "";
        walletSource = "auto";
      }
      $("inMaxLoss").value = "";
      $("chkStress").checked = false;
      $("stressInputs").style.display = "none";
      await ensureClusterMarketsLoaded(asset);
      if (currentAsset !== asset) return;
      populateMarketDropdowns({ resetDefaults: true });
      initPresetWallets();
      if (asset === "AVGO") loadOrCreateBurner().then(refreshBalances).catch((e) => logExec("Burner init error: " + (e?.message || e)));
      runEvaluate({ allowAutoWallet: true, omitMarket: true });
    }

    // ---- INIT & BINDINGS ----
    populateMarketDropdowns({ resetDefaults: true });
    initPresetWallets();
    syncInputsFromUrlOrData(INITIAL_PAYLOAD);
    if (INITIAL_PAYLOAD?.error) {
      renderErrorState(INITIAL_PAYLOAD.error, INITIAL_PAYLOAD);
    } else {
      try { lastEvaluatedQueryString = buildQueryParams({ allowAutoWallet: true }).toString(); } catch {}
      renderAll(INITIAL_PAYLOAD);
    }
    if (currentAsset === "AVGO") loadOrCreateBurner().then(refreshBalances).catch((e) => logExec("Burner init error: " + (e?.message || e)));

    $("btnModeSol").onclick = () => switchMode("SOL");
    $("btnModeAvgo").onclick = () => switchMode("AVGO");
    $("btnSwitchToDevnetSandbox").onclick = () => switchMode("AVGO");
    $("btnEvaluate").onclick = () => runEvaluate();
    $("inMarket").onchange = () => { marketExplicitlyChosen = true; $("inMaxLoss").value = ""; runEvaluate(); };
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

    ["inWallet", "inSub", "inMaxLoss", "inMinExp", "inSlippage", "inStressSide", "inStressQty"].forEach((id) => {
      const onRiskEdit = () => {
        if (id === "inWallet") walletSource = "user";
        // Cancel any in-flight evaluation so a slow response can NEVER overwrite the user's edited risk input or URL!
        evalRequestSeq++;
        if (evalAbortController) {
          try { evalAbortController.abort(); } catch {}
          evalAbortController = null;
        }
        if ($("btnEvaluate")) {
          $("btnEvaluate").disabled = false;
          $("btnEvaluate").textContent = "Re-Evaluate Live";
        }
        atomicSimSeq++;
        twoStrikeSimSeq++;
        cancelInProgressV2Cards("risk inputs edited");
        bumpExecForm("risk inputs modified (" + id + ")");
        updateV2SignButtons();
      };
      if ($(id)) {
        $(id).addEventListener("input", onRiskEdit);
        $(id).addEventListener("change", onRiskEdit);
      }
    });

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
          } else if (typeof window.__clearlineRenderExecSyncBanner === "function") {
            window.__clearlineRenderExecSyncBanner(currentData);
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
    $("btnNewBurner").onclick = () => loadOrCreateBurner(true).then(refreshBalances).catch((e) => logExec("Burner error: " + (e?.message || e)));
    $("btnPrepareNormal").onclick = () => prepareSwap("normal");
    $("btnPrepare6007").onclick = () => prepareSwap("test_6007");
    if ($("btnSimAtomicPass")) $("btnSimAtomicPass").onclick = () => runAtomicBlendAction({ fault: "none", signLive: false });
    if ($("btnSimAtomic24578")) $("btnSimAtomic24578").onclick = () => runAtomicBlendAction({ fault: "phoenix_ioc_abort_24578", signLive: false });
    if ($("btnSimAtomic6007")) $("btnSimAtomic6007").onclick = () => runAtomicBlendAction({ fault: "predict_slippage_6007", signLive: false });
    if ($("btnSignAtomicBlend")) $("btnSignAtomicBlend").onclick = () => runAtomicBlendAction({ fault: "none", signLive: true });
    if ($("btnSimTwoStrike")) $("btnSimTwoStrike").onclick = () => runTwoStrikeAction({ signLive: false });
    if ($("btnSignTwoStrike")) $("btnSignTwoStrike").onclick = () => runTwoStrikeAction({ signLive: true });
    if ($("btnRunAccrueProbe")) $("btnRunAccrueProbe").onclick = runAccrueProbe;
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
  if (lc?.market?.createSignature) {
    receiptRows.push({
      step: "Create & Seed Short Lifecycle Market (100 mUSDC)",
      label: "deployer_seed",
      signer: lc.market.authority,
      sig: lc.market.createSignature,
      proof: `PDA ${shortAddr(lc.market.marketPda)} · 1m Phoenix candle lifecycle verification market`,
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
  const reserveFunderPubkey = manifest.markets?.wallets?.workerGasDripFunder || manifest.browserE2e?.burnerPubkey || "";
  if (manifest.browserE2e?.receipts) {
    const b = manifest.browserE2e.receipts;
    if (b.reserveFunding?.signature) {
      receiptRows.push({
        step: "Clean Browser Burner — Practice Reserve Funding (0.004 SOL + 15 mUSDC)",
        label: b.reserveFunding.label,
        signer: reserveFunderPubkey,
        sig: b.reserveFunding.signature,
        proof: `Funded burner ${shortAddr(manifest.browserE2e.burnerPubkey)} with +${b.reserveFunding.amountSol} SOL + ${b.reserveFunding.amountMusdc} mUSDC (upstream faucet 429 fallback)`,
      });
    }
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
      if (f.fundingSignature) {
        receiptRows.push({
          step: "Fresh 0-SOL Browser Burner — Micro-SOL + mUSDC Reserve Funding",
          label: "clearline_devnet_practice_reserve_faucet",
          signer: reserveFunderPubkey,
          sig: f.fundingSignature,
          proof: `Slot ${f.fundingSlot} · Recipient ${shortAddr(f.signer)} · ${f.fundingPreLamports} → ${f.fundingPostLamports} lamports + 15 mUSDC`,
        });
      }
      receiptRows.push({
        step: `Fresh 0-SOL Browser Burner — Live Swap (2 mUSDC → ${side})`,
        label: f.label,
        signer: f.signer,
        sig: f.signature,
        proof: `Slot ${f.slot} · Funded 0→7,000,000 lamports (${shortAddr(f.fundingSignature)}) · Actual −2.000000 mUSDC / +${f.actualOutUi ?? f.actualNoOutUi} ${side}`,
      });
    }
  }
  if (ctrl?.deploySignature) {
    receiptRows.push({
      step: "Gate 2 Timelock Controller — BPF Program Deploy (clearline_timelock)",
      label: "controller_program_deploy",
      signer: ctrl.upgradeAuthority,
      sig: ctrl.deploySignature,
      proof: `Program ${shortAddr(ctrl.programId)} · ProgramData ${shortAddr(ctrl.programDataPda)}`,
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

    <div class="telemetry-strip">
      <div class="telemetry-cell"><div class="k">Mainnet RPC Slot</div><div class="v">${esc(liveMainnetCheck?.mainnetSlot ?? "—")}</div></div>
      <div class="telemetry-cell"><div class="k">Devnet RPC Slot</div><div class="v">${esc(liveCheck?.devnetSlot ?? "—")}</div></div>
      <div class="telemetry-cell"><div class="k">Live Build SHA</div><div class="v">${esc((manifest.buildCommitSha || manifest.commitSha || "").slice(0, 12) || "uncommitted")}</div></div>
      <div class="telemetry-cell"><div class="k">Proof Captured SHA</div><div class="v">${esc((manifest.proofCapturedCommit || manifest.commitSha || "").slice(0, 12) || "uncommitted")}</div></div>
      <div class="telemetry-cell"><div class="k">PREDICT pm-AMM</div><div class="v"><a href="${solscanAddr(manifest.programId, "mainnet-beta")}" target="_blank">${esc(shortAddr(manifest.programId))}</a></div></div>
      <div class="telemetry-cell"><div class="k">2-PDA Controller</div><div class="v">${ctrl?.programId ? `<a href="${solscanAddr(ctrl.programId)}" target="_blank">${esc(shortAddr(ctrl.programId))}</a>` : "—"}</div></div>
    </div>

    <section class="card" style="border-color:rgba(113,214,175,0.35);">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
        <h2 style="margin:0;">Mode 1 — Solana Mainnet ${liveMainnetCheck?.continuityFallbackActive ? "SOL Dec 31 Continuity Pool" : "5-Strike SOL Ladder"} (<span class="mono">EPjFWdd5… USDC</span>)</h2>
        ${mnPools.length > 0 ? '<span class="badge pass">LIVE MAINNET RPC · SIMULATION ONLY FOR DRY-RUNS</span>' : '<span class="badge fail">MAINNET RPC UNAVAILABLE</span>'}
      </div>
      <div class="xs muted" style="margin-bottom:10px;">
        Pool state on <span class="mono">/proof</span> is read directly from Solana Mainnet RPC via <span class="mono">getMultipleAccounts</span> on every request (live dry-run <span class="mono">simulateTransaction</span> proofs execute on the <a href="/">Decision Desk</a> and in <span class="mono">npm run verify:submission</span>). Zero new founder Mainnet pool seeding spent: ClearLine routes into PREDICT&apos;s official pre-seeded Mainnet SOL pools (Dec 15 ladder + official Dec 31 continuity fallback) and discloses exact resolver authority &amp; basis risk.
      </div>
      ${liveMainnetCheck?.continuityFallbackActive && liveMainnetCheck?.continuityNotice ? `<div class="notice warn xs" style="margin-bottom:10px;"><strong>Continuity Mode Active:</strong> ${esc(liveMainnetCheck.continuityNotice)}</div>` : ""}
      <div class="table-scroll-hint">Scroll table horizontally to inspect full ledger →</div>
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
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
        <h2 style="margin:0;">Mode 2 — Solana Devnet Market Roles &amp; Authorities</h2>
        <span class="badge warn">DEVNET mUSDC SANDBOX</span>
      </div>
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
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
        <h2 style="margin:0;">Verified Solana Devnet Ledger (${receiptRows.length} Receipts)</h2>
        <span class="badge info">CONFIRMED · INTERNAL QA &amp; CONTROLLER PROOFS</span>
      </div>
      <div class="xs muted" style="margin-bottom:10px;">
        Internal QA / deployer seed transactions are explicitly separated from external user runs. Because Solscan may rate-limit automated requests, every signature also has a copy button for direct RPC verification via <span class="mono">getTransaction</span>.
      </div>
      <div class="table-scroll-hint">Scroll table horizontally to inspect full ledger →</div>
      <div style="overflow-x:auto;">
        <table>
          <thead>
            <tr><th>Check</th><th>Status &amp; Label</th><th>Signer</th><th>Receipt (Solscan + Copy)</th><th>Verified Evidence</th></tr>
          </thead>
          <tbody>
            ${receiptRows
              .map((r) => {
                const isReject = r.label.includes("6007") || r.step.includes("6102") || r.step.includes("6008") || r.step.includes("6103");
                const statusTag = isReject
                  ? '<span class="badge warn">EXPECTED REJECTION</span>'
                  : r.label.includes("controller")
                    ? '<span class="badge pass">CONFIRMED · CONTROLLER</span>'
                    : r.label.includes("seed")
                      ? '<span class="badge info">CONFIRMED · DEPLOYER SEED</span>'
                      : '<span class="badge pass">CONFIRMED · INTERNAL QA</span>';
                return `
              <tr>
                <td><strong>${esc(r.step)}</strong></td>
                <td>${statusTag}<div class="mono xs muted" style="margin-top:2px;">${esc(r.label)}</div></td>
                <td class="mono xs nowrap"><a href="${solscanAddr(r.signer)}" target="_blank">${esc(shortAddr(r.signer))}</a></td>
                <td class="mono xs nowrap"><a href="${solscanTx(r.sig)}" target="_blank">${esc(shortAddr(r.sig))}</a> <button type="button" class="btn ghost tiny" data-copy-sig="${esc(r.sig)}">Copy</button></td>
                <td class="mono xs">${esc(r.proof)}</td>
              </tr>`;
              })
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
    <section class="card" style="border-color:rgba(113,214,175,0.35);">
      <h2>Gate 2 — On-Chain 2-PDA Timelock &amp; Exact-Candle Controller (<span class="mono">clearline_timelock</span>)</h2>
      <div class="kpi-row" style="margin-bottom:10px;">
        <div class="kpi"><div class="k">Controller Program ID</div><div class="v xs"><a href="${solscanAddr(ctrl.programId)}" target="_blank">${esc(shortAddr(ctrl.programId))}</a></div></div>
        <div class="kpi"><div class="k">Controller State PDA</div><div class="v xs"><a href="${solscanAddr(ctrl.lockedMarket.controllerStatePda)}" target="_blank">${esc(shortAddr(ctrl.lockedMarket.controllerStatePda))}</a></div></div>
        <div class="kpi"><div class="k">Locked Market PDA</div><div class="v xs"><a href="${solscanAddr(ctrl.lockedMarket.marketPda)}" target="_blank">${esc(shortAddr(ctrl.lockedMarket.marketPda))}</a></div></div>
        <div class="kpi"><div class="k">0-Byte Authority PDA (CPI Signer)</div><div class="v xs">${esc(shortAddr(ctrl.lockedMarket.marketAuthorityPda))}<div class="muted" style="font-weight:400;">Unallocated PDA · <a href="${solscanTx(ctrl.lockedMarket.createSignature)}" target="_blank">Create TX</a></div></div></div>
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
        <div class="small" style="margin-top:4px;"><strong>QA Labeling &amp; Traction:</strong> ${esc(manifest.disclosures?.internalQaVsExternal)} External user traction is currently unverified / not claimed.</div>
        <div class="small" style="margin-top:4px;"><strong>Liquidation &amp; Settlement Boundary:</strong> ${esc(manifest.disclosures?.liquidationBoundary)} PREDICT Mainnet SOL pools are settled off-chain by authority <span class="mono">5tiDSgjj…</span> without an integrated on-chain oracle.</div>
      </div>
      <div class="mono xs" style="background:var(--inset);padding:10px;border-radius:4px;border:1px solid var(--border);overflow-x:auto;">
        npm run verify:submission -- --url "${esc(manifest.deploymentUrl)}" --manifest proof/submission.json
      </div>
    </section>
  </div>
  <script>
    document.addEventListener("click", (ev) => {
      const btn = ev.target && ev.target.closest ? ev.target.closest("[data-copy-sig]") : null;
      if (!btn) return;
      const sig = btn.getAttribute("data-copy-sig");
      if (!sig) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(sig).then(() => {
          btn.textContent = "✓";
          setTimeout(() => { btn.textContent = "Copy"; }, 1400);
        }).catch(() => {});
      }
    });
  </script>
</body>
</html>`;
}
