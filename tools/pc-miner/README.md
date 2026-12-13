# TalonHive PC miner (feasibility test)

Runs the Hub's patched Bee Engine SDK (`www/vendor/bee-sdk-6.0.0-ng`) in Node.js on a PC: desktop CPU, a steady
network and no screen-off freezes. It answers one question: do rounds and proofs get through more often from a PC?

**Taps:** in manual mode every Enter press in its window is one tap (at most 200 a minute). In **auto mode** (`--auto`,
and the `.exe`'s default) each round gets its 70 taps as soon as it starts and the miner computes them back to back, so
the round is submitted as early as possible in the epoch (reward follows the tap count, about 4.7 blocks per tap up to
about 330; tap spacing no longer matters). The per-round cap drops if the PC finishes fewer; 12,000 taps a day (the network's limit) (the
day's count is saved in `taps.json`, so restarting doesn't reset it).

```bash
node tools/pc-miner/pc-miner.mjs --selftest   # load the engine, measure hashing speed, exit (no wallet)
node tools/pc-miner/pc-miner.mjs              # connect wallet, allow mining, mine (mainnet, real NACKL); Enter = tap
node tools/pc-miner/pc-miner.mjs --auto       # the same, with automatic taps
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

## Windows .exe

`exe/build-exe.ps1` builds `exe/dist/TalonHive-PC-Miner.exe` with Node's single executable application feature: the
launcher (`exe/launcher.cjs`), the miner and the patched Bee Engine SDK go into one exe that runs in **auto mode**
(`--manual` for Enter taps). On first run it unpacks them to `%APPDATA%\TalonHive\pc-miner\app-<hash>\`, checked by
SHA-256 on every start. The build needs Node 24 and fetches `postject` (the Node.js project's injector) with npx. The
exe is unsigned, so Windows SmartScreen asks once ("More info", then "Run anyway"). The SDK patches are AGPL: their
source is in `tools/bee-sdk/`.

## Rewards

An epoch is 1,000 blocks (about 5.5 min). Its reward is only sent when the miner contract is called again at least 2
epochs later, and the reward pool forgets an epoch about 33 min (6,000 blocks) after it (Miner.sol and
MobileVerifiersContractGameRoot.sol in ackinacki/ackinacki). So after every accepted round the miner sends `getReward`
itself at +12 and +20 min (retried every minute until +30 min) and logs `>>> REWARDS CLAIMED`. Ctrl+C while a claim is
pending stops new rounds but waits for the claim; Ctrl+C again quits anyway (and may forfeit that round's reward).
