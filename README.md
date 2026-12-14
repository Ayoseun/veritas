# Alethia — Optimistic Oracle & Bonded Truth Layer

**Alethia** is a native, bond-backed Optimistic Oracle for Gno.land (`gnoland-1`). Any user or protocol can assert a factual claim by locking a `ugnot` bond. If no challenger disputes the claim within the liveness window, it settles as canonical on-chain truth. If disputed with a matching bond, an arbiter panel resolves the dispute and awards both bonds to the truthful party.

Alethia also ships with **Alethia Markets** (`gno.land/r/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia_market`), a composable binary prediction market realm that imports Alethia directly to demonstrate trustless cross-realm settlement.

---

## Architecture

| Module | Path | Role |
|---|---|---|
| Pure Package | `gno.land/p/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia` | Shared `Assertion` & `Status` types, claim/liveness validation, `FormatUgnot` & `OutcomeBadge` helpers |
| Core Oracle Realm | `gno.land/r/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia` | Bond custody, `AssertTruth`, `DisputeAssertion`, `SettleAssertion`, `ResolveDispute`, `GetTruth(id)`, and `gnoweb` `Render()` dashboard |
| Consumer Demo Realm | `gno.land/r/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia_market` | Binary prediction market (`CreateMarket`, `BetYes`, `BetNo`, `LinkAssertion`, `FinalizeMarket`, `ClaimPayout`) settled via `alethia.GetTruth()` |
| Web App (`web/`) | React + TypeScript + Vite | Polymarket-style prediction markets UI, live Optimistic Truth Feed, Interactive Bond Simulator, and Adena Wallet / `gnokey` execution |

---

## Truth Lifecycle

```
AssertTruth(claim, livenessBlocks) + bond (ugnot)
        │
        ▼
   [ StatusOpen ] ──(no dispute & height >= ExpiryHeight)──▶ SettleAssertion(id) ──▶ Outcome = true (bond returned)
        │
        └──(DisputeAssertion(id) + matching bond before ExpiryHeight)
                │
                ▼
         [ StatusDisputed ] ──▶ ResolveDispute(id, outcome) ──▶ Winner receives 2x bond
```

---

## Composable Integration (For Other Realms)

Any Gno realm can import `gno.land/r/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia` and query finalized truth in one line:

```go
import "gno.land/r/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia"

settled, outcome := alethia.GetTruth(assertionID)
if settled && outcome {
    // Execute settlement logic
}
```

---

## Local Development & Testing

```bash
# Run all unit & cross-realm integration tests
export GNOROOT="$HOME/.gno/gno-src"
gno test -v ./...

# Run local node + gnoweb hot-reload UI
gnodev -root-dir "$HOME/.gno/gno-src" ./p/alethia ./r/alethia ./r/alethia_market

# Run the Alethia Web App (connects live to Onyx Testnet / Mainnet + Adena Wallet)
cd web && npm install && npm run dev
```

---

## Deploying to Gno.land Testnet & Mainnet

> Replace `ayoseun` in each `gnomod.toml` and import path if deploying under a different Gno namespace, and replace `<KEY_NAME>` with your `gnokey` key.

### 1. Deploy Packages in Order (Pure Package -> Oracle -> Market)

```bash
# Testnet (replace <TESTNET_RPC> and <TESTNET_CHAIN_ID> from docs.gno.land/resources/gnoland-networks)
gnokey maketx addpkg --pkgpath "gno.land/p/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia" --pkgdir "./p/alethia" --gas-fee 1000000ugnot --gas-wanted 5000000 --chainid <TESTNET_CHAIN_ID> --remote <TESTNET_RPC> <KEY_NAME>
gnokey maketx addpkg --pkgpath "gno.land/r/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia" --pkgdir "./r/alethia" --gas-fee 1000000ugnot --gas-wanted 5000000 --chainid <TESTNET_CHAIN_ID> --remote <TESTNET_RPC> <KEY_NAME>
gnokey maketx addpkg --pkgpath "gno.land/r/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia_market" --pkgdir "./r/alethia_market" --gas-fee 1000000ugnot --gas-wanted 5000000 --chainid <TESTNET_CHAIN_ID> --remote <TESTNET_RPC> <KEY_NAME>
```

For **Mainnet (`gnoland-1`)**, use the exact same deployer key with `--chainid gnoland-1 --remote https://rpc.gno.land:443`.

### 2. Example On-Chain Transactions

```bash
# Propose an assertion with a 1 GNOT bond and 100-block liveness window
gnokey maketx call --pkgpath "gno.land/r/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia" --func "AssertTruth" --args "Gno mainnet launched" --args "100" --send "1000000ugnot" --gas-fee 1000000ugnot --gas-wanted 3000000 --chainid <CHAIN_ID> --remote <RPC> <KEY_NAME>

# Settle an undisputed assertion after liveness expires
gnokey maketx call --pkgpath "gno.land/r/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia" --func "SettleAssertion" --args "1" --gas-fee 1000000ugnot --gas-wanted 3000000 --chainid <CHAIN_ID> --remote <RPC> <KEY_NAME>
```
