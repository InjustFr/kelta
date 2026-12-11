# Kelta

## App map

[APP-MAP.md](APP-MAP.md) maps every screen, button, menu and dialog to the file it lives in.

- **Find**: when a request names a part of the UI, look it up there first (grep the word on screen, or read the section), then open the file it points to. Do not explore the codebase to find the spot.
- **Update**: a change that adds, removes, renames or moves anything the user sees or clicks (a screen, button, menu entry, dialog, setting, shortcut, on-screen label, `data-testid`, or the file it lives in) updates `APP-MAP.md` in the same commit. If the map turned out wrong or was missing what you looked for, fix that too.
