# Bee Engine SDK build (GOSH v6.0.0 + community patches)

TalonHive Hub mines with GOSH's Bee Engine SDK. On a busy mainnet the stock SDK loses rounds: a round summary
refused with "Message queue is full" is never resent, and messages expire after 40 s while they can wait
longer than that in the node's queue. These community patches fix that inside the SDK.

| Patch | Author | What it does |
|---|---|---|
| `0001-newgoblin-delivery-and-diagnostics.patch` | goblingames (NewGoblin) | Round summary (`setCommitData`) and proof (`acceptTap`) are signed once and the **same** message is resent until it is accepted, seen on chain, or a deadline passes (`DUPLICATE_MESSAGE` = already delivered); messages live 240 s; the go-ahead interval is read from the chain if its event is missing; leftover rounds are cancelled the same way; diagnostic callbacks. |
| `0002-newgoblin-premine.patch` | goblingames (NewGoblin) | While one round is being delivered, the next is mined and sent once the first is through. |
| `0003-newgoblin-premine-chain-wait.patch` | goblingames (NewGoblin) | Premine waits when the chain read is one seed rotation behind. |
| `0004-neorider-polling-difficulty-benchmark.patch` | NeoRider | Event polling every 2.5 s only while a round runs (else 10 s), 25 instead of 100 events; difficulty in `get_miner_data`; `benchmark_hashes`. |
| `0005-neorider-gpu-assist.patch` | NeoRider | `tap_params()` and `add_tap_nonce()`: a tap's nonce can be found outside the engine (e.g. a GPU); the engine re-checks every leaf and falls back to its own CPU search. No network code. |
| `0006-neorider-late-proof.patch` | NeoRider | **Late proof**: a proof that expires unanswered (240 s) is signed again with the same parameters and delivery goes on until the proof deadline (max. 3 renewals, `proof_renewed`), instead of giving up and cancelling the commit. |
| `0007-neorider-late-root.patch` | NeoRider | **Late root**: a round summary that expired unanswered is signed again only after the chain shows it never landed (seed still current), so two roots can never both execute (max. 3 renewals, `root_renewed`); root and proof deadlines may now be up to 900 s. |
| `0008-talonhive-parallel-send.patch` | TalonHive | **Parallel send**: with more than one endpoint, every delivery attempt sends the same signed message (same id) through each endpoint at once; the first answer that took it wins, and the node deduplicates the id. One endpoint: unchanged. |

Sources: patches 0001-0007 and `Cargo.lock` are copied unchanged from NeoRider's Nackl Digger
(github.com/NeoRider12/Nackl-Digger, folder `bee-engine/`, as of commit 869e43e7, 2026-12-09), which takes 0001–0003 and the `Cargo.lock` from
goblingames (github.com/andresCadavidT/goblingames, `source/bee-sdk-6.0.0-ng.3`). `SHA256SUMS.txt` records
each file; the build checks them.

## Review (TalonHive, 2026-12-13: patch 0008, our own)

0008 changes only how one attempt is sent: the BOC that 0001 signs once is sent through one sending context per
endpoint concurrently instead of through one context; the outcome classification, retries, deadlines and the
on-chain confirmation are unchanged. Sending the same message id twice is what 0001's resend already does, and the
node deduplicates it (`DUPLICATE_MESSAGE`), so a root or proof still executes at most once. The endpoints are the
ones the app passes to `Miner.new` (ours: mainnet-cf.ackinacki.org, mainnet.ackinacki.org); no new hosts.

## Review (TalonHive, 2026-12-10: patches 0004 update, 0005-0007)

0004 adds a read of the wallet level (`mbi_cur`). 0005 adds local functions only (`tap_params`, `add_tap_nonce`);
every nonce is re-verified by the engine. 0006 and 0007 re-sign the same `acceptTap` / `setCommitData` parameters
with a new expiry and deliver them through the same path as before; 0007 re-signs a root only after the chain shows
the expired one never landed (no double execution). No new hosts, network code or dependencies; `Cargo.lock`
unchanged. Why it matters: in Nov 2026 our proofs were abandoned after 240 s and none landed (mainnet log,
2026-11-16); late proof/root keep delivering up to the deadlines the app sets (root 480 s, proof 720 s).

## Review (TalonHive, 2026-11-07)

Read in full before use. Signatures go only to the user's own miner contract, for the same three functions as
the stock SDK (`setCommitData`, `acceptTap`, `cancelCommitData`), through GOSH's own `ackinacki-kit` v6.1.0
delivery API (`PreparedMessage::send_once`). No new hosts, network code or dependencies; the Mining Keys are
used only for signing and never appear in callbacks (the Hub writes callbacks into its support log). Every
`Cargo.lock` source is crates.io or a GOSH / TVM Labs / well-known cryptography repository.

## Build

`.github/workflows/bee-sdk.yml`: GOSH bee-engine tag `v6.0.0` (commit
`015bc466613e7b7c41f272dc16ba0cacbf0e4d93`, checked), the patches in file-name order, this `Cargo.lock`, then
GOSH's `scripts/build_wasm.sh sdk`. The result (`bee_sdk.js`, `bee_sdk_bg.wasm`, `BUILDINFO.txt`,
`SHA256SUMS.txt`) is published as a pre-release named `bee-sdk-6.0.0-ng.<run>` and vendored in
`www/vendor/bee-sdk-6.0.0-ng/`.

## Licence

Bee Engine © 2026 GOSH TECHNOLOGY LTD, GNU AGPL-3.0. Patches 0001–0003 by the author of goblingames, 0004
© 2026 NeoRider, under the same licence. This folder plus the upstream tag is the Corresponding Source of the
SDK the Hub ships; the Hub itself is AGPL-3.0 too.
