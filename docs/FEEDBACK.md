# Release feedback

Notes from player reports and release checks for the odds and memo tools.

## Release drift gate

Run `node tools/check-release.mjs` before a release. It validates the feature allowlist, this
feedback map and the player-report ledger. Drift exits non-zero with stable `E_ALLOW_*`,
`E_FEEDBACK_*`, `E_REPORT_*` or `E_IO` codes.

## Allowlist policy

Every shipped feature named in the ledger must be listed in `tools/release-allowlist.json`
with a reason and owner. Temporary entries carry an expiry note and are removed when fixed.

## Player-report ledger

`test/player-reports/ledger.json` records known report signatures keyed by feature, roll
label and bug id. Open and allowlisted entries must name an allowed feature or carry an
explicit allow reason.

## Feature map

- `odds-card`: exact hit, crit, damage and KO odds for the active target.
- `duration-odds`: compact Duration Odds memo over the shared odds card and roll ledger.
- `roll-ledger`: named roll labels, bounded audit tail and per-fight counts.
- `hit-explain`: frozen combat trace labels used by the odds card.
