#!/usr/bin/env node
// TalonHive PC miner (feasibility test). Runs the Hub's patched Bee Engine SDK (www/vendor/bee-sdk-6.0.0-ng)
// in Node.js on a PC, without a browser: no screen-off freezes, desktop CPU and network.
//
// Taps: in manual mode every Enter press is one tap (at most 200 a minute); in auto mode (--auto, the .exe's default)
// each round gets its 70 taps when it starts and the miner computes them back to back. Both keep 70 a round and
// 12,000 a day (the day's count is kept in taps.json, so restarting doesn't reset it).
//
//   cd talonhive-hub
//   node tools/pc-miner/pc-miner.mjs            mainnet (real NACKL), manual: Enter = one tap
//   node tools/pc-miner/pc-miner.mjs --auto     mainnet, automatic taps
//   node tools/pc-miner/pc-miner.mjs --forget   delete this PC's saved connection and Mining Keys
//   node tools/pc-miner/pc-miner.mjs --selftest load the engine and measure this PC's hashing speed, then exit
//
// Your wallet connection and this PC's Mining Keys are saved only on this PC, in
// %APPDATA%\TalonHive\pc-miner (Windows) or ~/.talonhive-pc-miner. TalonHive never sees your seed phrase.
// The Mining Keys can only mine and can be revoked in your Acki Nacki Wallet at any time.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, appendFileSync, chmodSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { homedir } from "node:os";
import { exec } from "node:child_process";

// ---- the SDK expects a browser: Node has fetch, timers and crypto on its global object ----
globalThis.window = globalThis;
globalThis.self = globalThis;
globalThis.Window = class Window { static [Symbol.hasInstance](x) { return x === globalThis; } };

const HERE = dirname(fileURLToPath(import.meta.url));
const SDK_DIR = process.env.TALONHIVE_SDK_DIR || join(HERE, "..", "..", "www", "vendor", "bee-sdk-6.0.0-ng");
const EXE = process.env.TALONHIVE_EXE === "1";            // running as TalonHive-PC-Miner.exe (set by its launcher)
const AUTO = !process.argv.includes("--manual") && (process.argv.includes("--auto") || EXE);
// Reward per round follows its tap count (about 4.7 blocks per tap, cap near 330: 70 taps; mainnet 2026-11-16:
// 46 taps -> mining_dur 216). ONE TAP AT A TIME: the engine builds a time proof only in loops where no tap is
// waiting, and drops a round whose time proof is empty without sending anything (bee-engine worker.rs). Handing a
// round all 70 taps at once kept it busy for the whole round: every round was dropped (mainnet 2026-12-13). So the
// next tap goes in only after the previous one is computed, at most one every 1.714 s (as Nackl Digger's Classic).
const TAP_EVERY_MS = 1714;
const APP = "0x0000000000000000000000000000000000000000000000000000000000000037";   // TalonHive Hub (GOSH)
// Two public endpoints, Cloudflare's first (Nackl Digger, which works on mainnet, uses both). On 2026-12-13 every
// submit through mainnet.ackinacki.org alone was refused with QUEUE_OVERFLOW / INTERNAL_ERROR.
const EP = ["https://mainnet-cf.ackinacki.org", "https://mainnet.ackinacki.org"];
const CLIENT = { network: { endpoints: EP } };
const SESSION_MS = 125000;                                // a round: 70 taps x 1.714 s = 120 s, plus a margin
const MAX_TAPS_PER_MIN = 200, BURST = 30, MAX_TAPS_PER_ROUND = 70, DAILY_CAP = 12000;   // the network's daily limit

const DATA = process.platform === "win32" && process.env.APPDATA
  ? join(process.env.APPDATA, "TalonHive", "pc-miner") : join(homedir(), ".talonhive-pc-miner");
mkdirSync(DATA, { recursive: true });
const STATE = join(DATA, "state.json");     // connection + Mining Keys (secret): stays on this PC
const LOG = join(DATA, "mining.log");       // no keys, no secrets: safe to share
const TAPS = join(DATA, "taps.json");       // today's tap count (UTC day), so the daily cap survives restarts
const today = () => new Date().toISOString().slice(0, 10);
const loadTaps = () => { try { const t = JSON.parse(readFileSync(TAPS, "utf8")); return t.day === today() ? t.taps : 0; } catch { return 0; } };
const saveTaps = (n) => { try { writeFileSync(TAPS, JSON.stringify({ day: today(), taps: n })); } catch { /* best effort */ } };

// ---- output ----
const stamp = () => new Date().toISOString().slice(11, 19);
function log(line, show = true) {
  const text = `${stamp()} ${line}`;
  appendFileSync(LOG, text + "\n");
  if (show) process.stdout.write(`\r\x1b[K${text}\n`);
  status();
}
let statusText = "";
function status(text) {
  if (text !== undefined) statusText = text;
  if (statusText) process.stdout.write(`\r\x1b[K${statusText}`);
}

// ---- saved state (never printed) ----
const load = () => { try { return JSON.parse(readFileSync(STATE, "utf8")); } catch { return {}; } };
function save(s) {
  writeFileSync(STATE, JSON.stringify(s, null, 2));
  try { chmodSync(STATE, 0o600); } catch { /* Windows: the user profile folder is already private */ }
}

// ---- show a wallet link: printed, and as a QR code on a local page ----
function showLink(title, link) {
  const page = join(DATA, "wallet-link.html");
  writeFileSync(page, `<!doctype html><meta charset="utf-8"><title>${title}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:16px system-ui;background:#000;color:#eee;text-align:center;padding:24px}#q{display:inline-block;background:#fff;padding:16px;margin:16px}a{color:#fff;word-break:break-all;font-size:12px}</style>
<h2>${title}</h2><p>Scan with your phone's camera, then approve in the Acki Nacki Wallet.</p>
<div id="q"></div><p><a href="${link}">${link}</a></p>
<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"></script>
<script>new QRCode(document.getElementById("q"),{text:${JSON.stringify(link)},width:320,height:320,correctLevel:QRCode.CorrectLevel.L});</script>`);
  const open = process.platform === "win32" ? `start "" "${page}"` : process.platform === "darwin" ? `open "${page}"` : `xdg-open "${page}"`;
  exec(open, () => {});
  process.stdout.write(`\r\x1b[K\n${title}\n  A page with a QR code just opened: scan it with your phone and approve in the Acki Nacki Wallet.\n  Or send this link to your phone and tap it there:\n\n${link}\n\n`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The .exe runs in its own console window, which closes when the program ends: on errors, wait for Enter first.
function quit(code) {
  if (!EXE || code === 0) process.exit(code);
  process.stdout.write("\nPress Enter to close this window.");
  process.stdin.resume();
  process.stdin.once("data", () => process.exit(code));
}
// Some SDK errors (e.g. a 502 gateway page while reading the wallet profile) are thrown from the SDK's own
// background callbacks instead of rejecting the call's promise: Node reports them as uncaught exceptions and the
// call never settles. guarded() runs one SDK call, turns such an exception into that call's error, and gives up
// after a time limit, so retrying() can handle it like any other error.
let pendingReject = null;
function guarded(fn, ms = 90000) {
  return new Promise((resolve, reject) => {
    const fail = (e) => { clearTimeout(timer); if (pendingReject === fail) pendingReject = null; reject(e); };
    const timer = setTimeout(() => fail(new Error(`no answer within ${ms / 1000} s`)), ms);
    pendingReject = fail;
    Promise.resolve().then(fn).then((v) => { clearTimeout(timer); if (pendingReject === fail) pendingReject = null; resolve(v); }, fail);
  });
}
process.on("uncaughtException", (e) => {
  if (pendingReject) { pendingReject(e); return; }
  console.log(`\n\nStopped by an error: ${errText(e)}\nRun the same command again: it continues where it stopped.`);
  quit(1);
});
async function retrying(fn, { untilMs = 30000, everyMs = 2000, callMs = 90000 } = {}) {
  const deadline = Date.now() + untilMs;
  for (;;) {
    try { return await guarded(fn, callMs); } catch (e) { if (Date.now() + everyMs > deadline) throw e; await sleep(everyMs); }
  }
}
// Errors in one line: mainnet's gateway sometimes answers with a whole HTML error page (e.g. "502: Bad gateway").
function errText(e) {
  const t = String((e && e.message) || e);
  const title = /<title>([^<]*)<\/title>/i.exec(t);
  return (title ? t.slice(0, t.indexOf("<!DOCTYPE") >= 0 ? t.indexOf("<!DOCTYPE") : 200) + `[server error page: ${title[1].trim()}]` : t).slice(0, 600);
}
// Anything unexpected: say so in one line and how to continue (state is saved after every step).
process.on("unhandledRejection", (e) => {
  console.log(`\n\nStopped by an error: ${errText(e)}\nRun the same command again: it continues where it stopped.`);
  quit(1);
});

// ---- main ---- (a function, not top-level await, so the .exe launcher can load this file with require())
async function main() {
if (process.argv.includes("--forget")) {
  rmSync(STATE, { force: true });
  console.log("Forgot this PC's wallet connection and Mining Keys. (Revoke the keys in your wallet too if you like.)");
  process.exit(0);
}

console.log(`TalonHive PC miner (test) - mainnet, real NACKL. ${AUTO ? "AUTO mode: taps automatically during each round (up to 200 a minute, 30 a round, 12,000 a day)." : "Every Enter press is one tap."} Ctrl+C to stop.\n`);
const sdk = await import(pathToFileURL(join(SDK_DIR, "bee_sdk.js")).href);
await sdk.default({ module_or_path: readFileSync(join(SDK_DIR, "bee_sdk_bg.wasm")) });
log(`engine loaded: bee-sdk 6.0.0 + community patches (${SDK_DIR.split(/[\\/]/).slice(-1)[0]}), Node ${process.version}`);
if (process.argv.includes("--selftest")) {   // no wallet, no keys, no network: just the engine and this PC's speed
  const b = sdk.benchmark_hashes(12, 3000); const o = b instanceof Map ? Object.fromEntries(b) : b;
  log(`selftest: ${Math.round(Number(o.hashes_per_sec)).toLocaleString("en-US")} hashes/s on this PC; engine OK`);
  process.exit(0);
}
let st = load();

// 1. Connect the wallet
if (!st.conn) {
  const bc = new sdk.BeeConnect();
  const s = bc.create_shared_key_session(APP, 300, null);
  showLink("1 of 2: connect your Acki Nacki Wallet to TalonHive (PC)", String(s.deep_link));
  status("Waiting for you to approve in the wallet...");
  const hello = await retrying(() => bc.wait_wallet_hello(EP, s.session_id, s.description, s.client_dh_secret, s.created_at, 150, 2000), { untilMs: 330000, callMs: 320000 });
  st.conn = { walletName: hello.wallet_name, sessionId: s.session_id, description: s.description, sessionStateJson: hello.session_state_json };
  save(st);
  log(`wallet connected: ${hello.wallet_name}`);
}

// 2. Mining Keys for this PC
if (!st.keys || !st.keys.ready) {
  if (!st.keys) {
    process.stdout.write(`\r\x1b[K\nNOTE: allowing mining here gives THIS PC its own Mining Keys. They replace the phone's keys for TalonHive,\nso the phone will need "Allow mining" again later. Press Enter to continue, or Ctrl+C to stop.\n`);
    await new Promise((r) => process.stdin.once("data", r));
    // Reads the wallet's profile first (read-only), so it is retried through gateway errors; nothing is sent yet.
    const gen = await retrying(() => sdk.gen_mining_keys(APP), { untilMs: 180000, everyMs: 5000, callMs: 60000 });
    const bc = new sdk.BeeConnect();
    let req;
    try {   // sends: no retry (an identical resend can be refused as a duplicate)
      req = await guarded(() => bc.request_set_mining_keys(EP, st.conn.sessionId, st.conn.description, st.conn.sessionStateJson, APP, gen.public, 30, 1000), 120000);
    } catch (e) {
      console.log(`\n\nCouldn't ask your wallet to approve the Mining Keys: ${errText(e)}\nIf you terminated TalonHive in your wallet, run with --forget first. Otherwise run the same command again.`);
      return quit(1);
    }
    if (req.updated_session_state_json) st.conn.sessionStateJson = req.updated_session_state_json;
    st.keys = { walletName: st.conn.walletName, ownerPublic: gen.public, ownerSecret: gen.secret, minerAddress: null, ready: false };
    save(st);
    showLink("2 of 2: allow mining (TalonHive PC Mining Keys)", String(gen.deep_link));
  }
  st.keys.minerAddress = await retrying(() => sdk.get_miner_address_by_wallet_name({ client_config: CLIENT, wallet_name: st.keys.walletName }));
  save(st);
  status("Waiting for the Mining Keys to be confirmed on chain (approve them in the wallet)...");
  await retrying(() => sdk.ensure_mining_keys_propagated({ client_config: CLIENT, miner_address: st.keys.minerAddress, app_id: APP, expected_owner_public: st.keys.ownerPublic, max_attempts: 150, interval_ms: 2000 }), { untilMs: 330000, callMs: 320000 });
  st.keys.ready = true;
  save(st);
  log("Mining Keys confirmed on chain");
}

// 3. Mine
log(`miner ${st.keys.minerAddress} | wallet ${st.keys.walletName} | app ${APP}`);
let miner;
for (let attempt = 1; ; attempt++) {
  try {
    log(`Miner.new (attempt ${attempt}; clearing any leftover round can take up to a minute)`);
    status("");
    miner = await guarded(() => sdk.Miner.new(EP, APP, st.keys.minerAddress, st.keys.ownerPublic, st.keys.ownerSecret), 150000);
    break;
  } catch (e) {
    log(`Miner.new error ${errText(e)}`);
    if (attempt >= 6) { console.log("\nCouldn't start the miner. Try again in a few minutes."); return quit(1); }
    await sleep(/QUEUE_OVERFLOW|queue is full/i.test(errText(e)) ? 20000 : 30000);
  }
}
// Late root / late proof (SDK patches 0006/0007): an unanswered root or proof is re-signed after its 240 s expiry
// and delivery goes on, root up to 480 s and proof up to 720 s (as Nackl Digger, Dec 2026). In Nov our proofs were
// dropped at 238 s and none landed. A root is re-signed only once the chain shows the old one never landed.
miner.set_submit_policy(480000, 720000, 1500, 8000);
log("Miner.new ok | submit policy: round summary up to 480 s, proof up to 720 s (re-signed after expiry), resent every 1.5-8 s");

let computing = false, computingWorker = "", rootsLanding = false, roundSent = 0, roundDone = 0;
let accepted = 0, rejected = 0, tapsToday = loadTaps(), tokens = BURST, tokensAt = Date.now(), lastStatus = "";
// Taps this PC can finish in one round: every tap is a hard hash and unfinished ones are wasted. Starts at the
// round limit, then follows what was actually computed (as the Hub does on phones).
let tapCap = MAX_TAPS_PER_ROUND;
let roundStartedAt = 0;                   // when the computing round started: taps are scheduled from here
const sentThisRound = new Set();          // workers that reached submitting (a finished one that didn't was dropped)
const lastReason = new Map();             // worker -> why it ended early, when the engine said so
const delivering = new Set();             // workers whose root / proof is being delivered
// Rewards (Miner.sol / MobileVerifiersContractGameRoot.sol, ackinacki/ackinacki): an epoch is 1,000 blocks (about
// 5.5 min). Its reward is sent only when the miner contract is called again at least 2 epochs later (a later accepted
// round or getReward), and the reward pool forgets an epoch 6,000 blocks (about 33 min) after it. With rounds getting
// through only now and then, nothing may call the contract in that window (our first accepted round, 2026-12-13, was
// never paid). So after every accepted round: getReward at +12 min and again at +20 min, retried every minute until
// +30 min, never while a round is being delivered. A second getReward is harmless (nothing left to send).
let claims = [], claiming = false, stopping = false;
function scheduleClaim() {
  const now = Date.now();
  claims.push({ at: [now + 12 * 60e3, now + 20 * 60e3], until: now + 30 * 60e3, round: new Date(now).toISOString().slice(11, 19) });
  log(`reward claim scheduled for the round accepted at ${claims.at(-1).round} UTC (getReward at +12 and +20 min)`);
}
const refresh = () => status(`${lastStatus || "mining"} | rounds accepted ${accepted}, rejected ${rejected} | taps today ${tapsToday.toLocaleString("en-US")}/12,000 | ${AUTO ? `auto, up to ${tapCap}/round` : "Enter = tap"}`);

function onEvent(msg) {
  let p; try { p = JSON.parse(msg); } catch { log("callback " + msg); return; }
  if (p.action === "tap_computed") { roundDone++; return; }
  log("callback " + msg, false);
  const wid = String(p.data?.worker_id ?? "");
  if (p.action === "complexity_unknown") lastReason.set(wid, "the node didn't answer a read (e.g. 502 Bad Gateway)");
  if (p.action === "status_updated") {
    const s = p.data.status;
    if (s === "computing") { computing = true; computingWorker = wid; roundSent = 0; roundDone = 0; roundStartedAt = Date.now(); lastStatus = AUTO ? "round running: tapping automatically" : "round running: press Enter for each tap"; }
    if (s === "submitting" && wid === computingWorker) {
      log(`round done: ${roundSent} taps sent, ${roundDone} computed; sending it`);
      if (roundSent > roundDone) tapCap = Math.max(4, Math.min(MAX_TAPS_PER_ROUND, roundDone));   // unfinished taps are wasted
      else if (roundSent >= tapCap) tapCap = Math.min(MAX_TAPS_PER_ROUND, tapCap + 2);
    }
    if (s === "finished" && wid === computingWorker && !sentThisRound.has(wid)) {
      log(lastReason.has(wid) ? `round ended before sending: ${lastReason.get(wid)} - not counted`
        : "round dropped by the engine before sending (empty time or tap proof) - not counted");
    }
    if (s === "submitting") { sentThisRound.add(wid); delivering.add(wid); }
    if (s === "finished" || s === "removed") delivering.delete(wid);
    if (["submitting", "held", "finished", "removed"].includes(s) && wid === computingWorker) { computing = false; computingWorker = ""; lastStatus = "waiting for the next round"; }
  }
  if (p.action === "submit_session_root") { rootsLanding = !p.error; log(p.error ? `round summary not delivered: ${p.data?.message}` : "round summary ACCEPTED by the network"); }
  if (p.action === "interval_from_chain") log("go-ahead from the chain: sending the proof");
  if (p.action === "send_attempt" && p.data?.outcome !== "accepted") log(`resending ${p.data.kind} (try ${p.data.attempt}): ${p.data.node_code || p.data.error}`);
  if (p.action === "submit_session_proof") log(p.error ? `proof not delivered: ${p.data?.message}` : "proof delivered");
  if (p.action === "root_renewed") log(`round summary expired unanswered and never landed: re-signed (renewal ${p.data?.round}, ${Math.round((p.data?.left_ms || 0) / 1000)} s left)`);
  if (p.action === "proof_renewed") log(`proof expired unanswered: re-signed (renewal ${p.data?.round}, ${Math.round((p.data?.left_ms || 0) / 1000)} s left)`);
  if (p.action === "session_accepted") {
    accepted++;
    scheduleClaim();
    const v = p.data?.verifier || {}, d = p.data?.session || {};
    log(`>>> ROUND ACCEPTED: counts for rewards | mining_dur ${v.mining_dur ?? "?"} (cap ~330) | taps ${d.hard_count ?? "?"} | span ${d.ts_blocks ?? "?"} blocks <<<`);
  }
  if (p.action === "session_rejected") { rejected++; log("round rejected by the contract"); }
  if (p.action === "preflight_failed") log(`round not sent: ${String(p.data?.reason).slice(0, 120)}`);
  refresh();
}

setInterval(() => {
  if (computing || stopping) return;
  try {
    if (miner.can_start()) { miner.start(SESSION_MS, onEvent); computing = true; log("round starting"); }
    else if (rootsLanding && miner.can_premine()) { miner.premine(SESSION_MS, onEvent); computing = true; miner.release_submit(); log("premining the next round"); }
  } catch (e) { log("start error " + errText(e)); }
}, 1000);

// One tap, if every limit allows it: a round is computing, under this round's cap, the per-minute rate (token
// bucket: 200 a minute, bursts of up to 30) and today's 12,000.
let capLogged = false;
function tryTap() {
  const now = Date.now();
  tokens = Math.min(BURST, tokens + (now - tokensAt) * MAX_TAPS_PER_MIN / 60000); tokensAt = now;
  if (tapsToday >= DAILY_CAP) { if (!capLogged) { capLogged = true; log("today's 12,000 taps reached: mining resumes tomorrow (UTC)"); } return false; }
  if (!computing || roundSent >= (AUTO ? tapCap : MAX_TAPS_PER_ROUND) || (!AUTO && tokens < 1)) return false;
  try { miner.add_tap(roundSent + 1, 60); roundSent++; tapsToday++; if (!AUTO) tokens--; saveTaps(tapsToday); return true; }
  catch (e) { if (/No running workers/.test(errText(e))) { computing = false; computingWorker = ""; } else log("add_tap error " + errText(e)); return false; }
}
// Auto: one tap in flight at a time (the engine needs idle loops for the time proof), on a 1.714 s schedule from
// the round's start, up to this round's cap and today's 12,000.
if (AUTO) setInterval(() => {
  if (!computing || roundSent >= tapCap || roundSent > roundDone) return;
  const due = Math.floor((Date.now() - roundStartedAt) / TAP_EVERY_MS) + 1;
  if (roundSent < due && tryTap()) refresh();
}, 100);
// Manual: each Enter press is one tap attempt.
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  if (AUTO) return;
  const presses = (chunk.match(/\n/g) || []).length;
  for (let i = 0; i < presses; i++) tryTap();
  refresh();
});
setInterval(async () => {
  const now = Date.now();
  claims = claims.filter((c) => c.at.length && now <= c.until);
  if (stopping && !claims.length) finish();
  const c = claims.find((x) => x.at[0] <= now);
  if (!c || claiming || delivering.size) return;
  claiming = true;
  try {
    await guarded(() => miner.get_reward(), 120000);
    c.at.shift();
    log(`>>> REWARDS CLAIMED: getReward delivered for the round accepted at ${c.round} UTC <<<`);
  } catch (e) { log(`getReward not delivered (${errText(e).slice(0, 120)}); retrying in a minute`); }
  finally { claiming = false; }
}, 60000);

function finish() {
  console.log(`\n\nStopping. Today: ${tapsToday} taps, ${accepted} rounds accepted. Log: ${LOG}`);
  try { miner.stop(); } catch { /* not running */ }
  process.exit(0);
}
process.on("SIGINT", () => {
  const pending = claims.filter((c) => c.at.length && Date.now() <= c.until);
  if (stopping || !pending.length) finish();
  stopping = true;
  const left = Math.ceil((Math.max(...pending.map((c) => c.until)) - Date.now()) / 60000);
  log(`Not starting new rounds. Waiting up to ${left} min to claim the rewards of accepted rounds (they are lost if not claimed in time). Ctrl+C again to quit anyway.`);
});
refresh();
}
main();
