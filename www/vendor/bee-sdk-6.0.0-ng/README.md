# Bee Engine SDK 6.0.0 + community patches (built by TalonHive Hub)

This is GOSH's Bee Engine SDK v6.0.0 (github.com/gosh-sh/bee-engine, commit 015bc46) with seven community patches
that make mining work on a busy mainnet: a refused round summary or proof is resent (the same signed message)
until it is delivered, messages live 240 s and an expired, unanswered summary or proof is signed again and sent on
(late root / late proof; a summary only once the chain shows the old one never landed), the go-ahead is read from
the chain if its event is missing, the next round is mined while one is delivered (premine), and a tap's nonce can
be supplied from outside the engine (GPU assist, re-checked by the engine).

- How it was built, and the patches: `tools/bee-sdk/` in this repository (the Corresponding Source, with
  credits to goblingames and NeoRider, and TalonHive's review)
- Built by: `.github/workflows/bee-sdk.yml`, run 48991302066, published as pre-release `bee-sdk-6.0.0-ng.3`;
  see `BUILDINFO.txt`. Build `ng.2` (an earlier run of the same commit) produced byte-identical files.
- Checksums: `SHA256SUMS.txt` (bee_sdk.js, bee_sdk_bg.wasm), verified when vendored on 2026-12-12
- Licence: GNU AGPL-3.0 (`LICENSE.md`, `NOTICE.md`), like the Hub itself
