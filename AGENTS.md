# Kodaelus

Kodaelus is a Cursor session policy that replaces ad-hoc prompt engineering with locked modes, action boundaries, and delivery formats. Prompt / Question / Suggest plan or inspect; Main / Lite / Prepare / Bug Investigation execute under those rules; hooks make the rules real. It is not a git automation tool, not a general Cursor replacement, and not optional ceremony.

Agent distribution -- not required inside consumer projects. Use is governed by [LICENSE](LICENSE) (no redistribution or sale).

## One-time setup

```bash
npm run install:global
```

## Use in any repo

- Pick subagent **kodaelus**, or ask to use Kodaelus.
- Modes: Main (0), Planner / Prompt (1), Bug Investigation (2), Suggest (3), Mode Lite (4), Question (5), Prepare (6), Ship (7).
- Chain Suggest into Planner / Prompt with a trailing `prompt`: `use kodaelus suggest issues prompt`, `use kodaelus suggest features prompt`, `use kodaelus suggest prompt`, or `use kodaelus 3 prompt`. Stored mode stays Suggest. The reply persists the scan, then writes a Prompt spec for rank 1 or a named rank.
- `use kodaelus bug` investigates, `bugfix` / `use kodaelus bugfix` implements in Main.
- Ship reports CI and may repair up to 3 product cycles after a red check (`ship ci continue` unlocks). It does not merge or force-push.
- Cloud agents in another repo do not see `~/.cursor`. From this checkout run `npm run install:project -- <path>` so that repo gets an alwaysApply rule and an `AGENTS.md` snippet. The first instruction is to Read `core.md`, then the active mode file. Work done without that read is invalid. Default project install is policy-only.
- Optional `npm run install:project -- <path> --hooks` copies hook scripts to `<path>/.cursor/hooks/` and merges `<path>/.cursor/hooks.json` with commands `node .cursor/hooks/<script>.mjs`. If global hooks are already installed, Cursor may load both sets. Copied hook sources stay under LICENSE (no redistribution). Session state uses `~/.cursor/kodaelus/` when that home can be created, otherwise `<project>/.kodaelus/`. Do not claim that Cursor cloud loads project hooks until a cloud run is observed to do so.

## Policy source

[`kodaelus/core.md`](kodaelus/core.md), [`kodaelus/policy-manifest.json`](kodaelus/policy-manifest.json), and [`kodaelus/modes/`](kodaelus/modes/) → copied to `~/.cursor/kodaelus/` on install. [`kodaelus/instructions.md`](kodaelus/instructions.md) is a redirect stub. Re-run `npm run install:global` after policy or hook changes so Suggest writes under `.kodaelus/suggestions/**` use the installed allowlist.

## SDK (CLI and programmatic API)

See [README.md](README.md#sdk-cli-and-programmatic-api).

## Tests

```bash
npm test                 # policy smoke + hook unit/integration tests (repo root)
cd sdk && npm test       # SDK runner + restore helper tests
```
