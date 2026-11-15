// Net %: how well mining gets through to Acki Nacki from this device. Three rolling success rates; the score is the
// LOWEST, because each can look fine while another is the real bottleneck (e.g. reads answer perfectly while the
// block producer turns most submissions away):
//   submits  (5 min):  send attempts the node took (accepted, or already had it), out of every attempt incl. retries.
//                      The rest: queue full (QUEUE_OVERFLOW), 429, other node errors, timeouts, expired.
//   reads    (5 min):  requests to Acki Nacki nodes that got a proper answer instead of a 5xx or no answer.
//   sessions (15 min): mining rounds that reached submitting and were then confirmed (session_accepted).
// Counts only, in memory: nothing here is stored or sent anywhere.
const WINDOW = { submits: 5 * 60e3, reads: 5 * 60e3, sessions: 15 * 60e3 };
const ev = { submits: [], reads: [], sessions: [] };      // { t, ok }
const pending = new Map();                                // session worker_id -> started at
let last = null;                                          // last score computed from fresh submits

const push = (kind, ok) => { ev[kind].push({ t: Date.now(), ok }); if (ev[kind].length > 2000) ev[kind].shift(); };

export function recordSubmit(outcome) { push("submits", outcome === "accepted" || outcome === "duplicate"); }
export function recordRead(ok) { push("reads", ok); }
export function sessionSubmitting(id) { if (id) pending.set(String(id), Date.now()); }
export function sessionResult(id, ok) {
  id = String(id ?? "");
  if (pending.has(id)) { pending.delete(id); push("sessions", ok); }
  else if (id) push("sessions", ok);           // a result we didn't see start (page reloaded mid-round): still counts
}
/** A round that ended (finished/removed) without a confirmation counts as not confirmed. */
export function sessionEnded(id) { id = String(id ?? ""); if (pending.has(id)) { pending.delete(id); push("sessions", false); } }

function rate(kind, now) {
  const recent = ev[kind].filter((e) => now - e.t <= WINDOW[kind]);
  if (!recent.length) return { pct: null, n: 0 };
  return { pct: Math.round((100 * recent.filter((e) => e.ok).length) / recent.length), n: recent.length };
}

/** { pct, approx, color, parts } — pct null when nothing has been measured yet. */
export function netScore() {
  const now = Date.now();
  const parts = { submits: rate("submits", now), reads: rate("reads", now), sessions: rate("sessions", now) };
  const known = Object.values(parts).filter((p) => p.pct !== null).map((p) => p.pct);
  let pct = known.length ? Math.min(...known) : null, approx = false;
  if (parts.submits.n) last = pct;
  else if (last !== null) { pct = last; approx = true; }   // nothing submitted lately (waiting for a round): last value
  const color = pct === null ? "none" : pct >= 90 ? "good" : pct >= 60 ? "fair" : "poor";
  return { pct, approx, color, parts };
}

// Node reads: wrap fetch once and count answers from Acki Nacki hosts. Message sends are left to send_attempt
// (the SDK classifies those exactly); everything else to those hosts is a read.
let installed = false;
export function installFetchProbe(isNode = (u) => /(^|\.)ackinacki\.org$/.test(u.hostname)) {
  if (installed || typeof globalThis.fetch !== "function") return;
  installed = true;
  const orig = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input, init) => {
    let url = null;
    try { url = new URL(typeof input === "string" ? input : input.url, globalThis.location?.href); } catch { /* not a URL */ }
    const body = typeof init?.body === "string" ? init.body : "";
    const isSend = url && (/\/messages\b/.test(url.pathname) || /mutation|postRequests|sendMessage/i.test(body));
    const watch = url && isNode(url) && !isSend;
    try {
      const r = await orig(input, init);
      if (watch) recordRead(r.status < 500);
      return r;
    } catch (e) {
      if (watch) recordRead(false);   // network error or timeout (the SDK's timeouts arrive as aborts)
      throw e;
    }
  };
}
