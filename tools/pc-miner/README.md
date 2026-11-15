# TalonHive PC miner (feasibility test)

Runs the Hub's patched Bee Engine SDK (`www/vendor/bee-sdk-6.0.0-ng`) in Node.js on a PC: desktop CPU, a steady
network and no screen-off freezes. It answers one question: do rounds and proofs get through more often from a PC?

**Taps come from you:** every Enter press in its window is one tap, with the Hub's limits (200 a minute, 30 a
round, 10,000 a day). It never makes taps on its own. We haven't found an official GOSH rule on automated taps
(other miners offer them), so it stays manual until GOSH says what is allowed.

```bash
node tools/pc-miner/pc-miner.mjs --selftest   # load the engine, measure hashing speed, exit (no wallet)
node tools/pc-miner/pc-miner.mjs              # connect wallet, allow mining, mine (mainnet, real NACKL)
node tools/pc-miner/pc-miner.mjs --forget     # delete this PC's saved connection and Mining Keys
```

- Wallet steps open a local page with a QR code (qrcodejs from cdnjs, as on the Swap site) and print the link;
  approve in the Acki Nacki Wallet on your phone.
- Allowing mining gives the PC its own Mining Keys. They **replace the phone's keys** for TalonHive (one key per
  app per miner), so the phone needs "Allow mining" again afterwards.
- Saved only on this PC: `%APPDATA%\TalonHive\pc-miner\state.json` (connection and Mining Keys; never share it)
  and `mining.log` (no keys or secrets; safe to share).
- Node needs three small stand-ins because the SDK was built for browsers (`window`, `self`, a `Window` class);
  Node 24 already has `fetch`, timers and `crypto`.
