// TalonHive PC miner, .exe launcher (Node single executable application). The miner and the Bee Engine SDK are
// embedded in the exe; on first run they are unpacked to %APPDATA%\TalonHive\pc-miner\app-<hash>\ (checked by
// SHA-256 every start, so a damaged or changed copy is replaced), then the miner runs from there in auto mode.
// Run outside an exe (plain `node launcher.cjs`) it reads the same files from the repository, for testing.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { createRequire } = require("node:module");

let sea = null;
try { sea = require("node:sea"); } catch { /* older Node: not an exe */ }
const inExe = !!(sea && sea.isSea());

const REPO = path.join(__dirname, "..", "..", "..");        // only used outside the exe
const FILES = {
  "pc-miner.mjs": path.join(REPO, "tools", "pc-miner", "pc-miner.mjs"),
  "sdk/bee_sdk.js": path.join(REPO, "www", "vendor", "bee-sdk-6.0.0-ng", "bee_sdk.js"),
  "sdk/bee_sdk_bg.wasm": path.join(REPO, "www", "vendor", "bee-sdk-6.0.0-ng", "bee_sdk_bg.wasm"),
  "sdk/LICENSE.md": path.join(REPO, "www", "vendor", "bee-sdk-6.0.0-ng", "LICENSE.md"),
  "sdk/NOTICE.md": path.join(REPO, "www", "vendor", "bee-sdk-6.0.0-ng", "NOTICE.md"),
};
const read = (name) => (inExe ? Buffer.from(sea.getAsset(name)) : fs.readFileSync(FILES[name]));

const blobs = Object.fromEntries(Object.keys(FILES).map((n) => [n, read(n)]));
const hash = crypto.createHash("sha256");
for (const [n, b] of Object.entries(blobs)) hash.update(n).update(b);
const id = hash.digest("hex").slice(0, 12);

const DATA = process.platform === "win32" && process.env.APPDATA
  ? path.join(process.env.APPDATA, "TalonHive", "pc-miner") : path.join(os.homedir(), ".talonhive-pc-miner");
const dir = path.join(DATA, `app-${id}`);
for (const [n, b] of Object.entries(blobs)) {
  const f = path.join(dir, n);
  const same = fs.existsSync(f) && crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex")
    === crypto.createHash("sha256").update(b).digest("hex");
  if (!same) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b); }
}
// Older unpacked versions are no longer needed.
for (const d of fs.existsSync(DATA) ? fs.readdirSync(DATA) : []) {
  if (/^app-[0-9a-f]{12}$/.test(d) && d !== `app-${id}`) fs.rmSync(path.join(DATA, d), { recursive: true, force: true });
}

process.env.TALONHIVE_SDK_DIR = path.join(dir, "sdk");
process.env.TALONHIVE_EXE = inExe ? "1" : (process.env.TALONHIVE_EXE || "");
process.title = "TalonHive PC Miner";
// Node loads an ES module through require() when it has no top-level await (pc-miner.mjs runs main() instead).
createRequire(path.join(dir, "launcher.cjs"))(path.join(dir, "pc-miner.mjs"));
