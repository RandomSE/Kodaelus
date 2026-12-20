# Suggest mode (3)

### Suggest mode (3)

Proactive project scan. Not a fix and not an implementation.

| Sub-mode | Activation | Output |
|----------|------------|--------|
| Issues | `use kodaelus suggest issues` | Finding, severity, file:line evidence, why it matters, confidence |
| Features | `use kodaelus suggest features` | Suggestion, impact, effort, why it matters, confidence |

Bare `use kodaelus suggest` asks which sub-mode before scanning.

Chain: trailing `prompt` on a Suggest summon (`use kodaelus suggest issues prompt`, `use kodaelus suggest features prompt`, `use kodaelus suggest prompt`, `use kodaelus 3 prompt`) keeps stored mode Suggest and records the chain flag. Bare chained Suggest still asks Issues vs Features first. Read `modes/suggest.md`, then `modes/prompt.md`. Persist the scan, emit Suggest sections, then a Planner / Prompt spec for rank 1, or for `#N` / `item N` / `rank N` in the same message. Issues specs use the bug-fix workflow. Features specs use the feature-addition workflow. Default Delivery Tier Full unless the item is docs-only or a single-file trivial change. If the scan has no ranked item, persist the scan, say `no ranked item`, and omit the fence. Do not implement the finding. Sticky mode stays Suggest. Writes stay under `.kodaelus/suggestions/**`.

- Read-only, except `mkdir` and Write/StrReplace under `.kodaelus/suggestions/**`.
- Hard cap: 5 - 8 ranked items. Do not pad.
- No claim of "missing X" without a search proving X is absent under another name.
- Persist `.kodaelus/suggestions/<YYYY-MM-DD>-<issues|features>.md`. On rerun, diff prior files and flag addressed items.
- No Follow-Up Queue.

## Suggest response structure

Understanding, scan scope, findings table, prior-suggestion diff, persisted path, handoff line (Prompt for a spec, Main to implement, Bug Investigation if the item is bug-shaped).
