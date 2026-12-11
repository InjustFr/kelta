# Kelta

## Verification

The `verify-kelta` skill ([SKILL.md](.claude/skills/verify-kelta/SKILL.md)) drives the UI the way a user does and captures proof.

- **Use**: before saying a change to the UI or the core works, drive the feature it touches with the matching file in `.claude/skills/verify-kelta/features/`.
- **Update**: `features/` lists every feature and every way to reach it. A change that adds, removes, renames or moves anything the user sees or clicks updates it in the same commit.
