// Sentence case and no blue chrome (#649): blue lives only in the --line-azure and --line-cobalt project lines.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { oklab, parseHex } from '$lib/theme/hex';

// Terminal palettes, imported themes and the pre-#253 project swatches are terminal colours, not chrome.
const SKIP = /^lib\/(gen|terminal|theme)\/|\.test\.|(^|\/)mock\.ts$/;
const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.(svelte|css|ts)$/.test(f) && !SKIP.test(f))
  .map((f) => [f, readFileSync(join('src', f), 'utf8')] as const);

const blue = (hex: string) => {
  const [, a, b] = oklab(parseHex(hex)!);
  const h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return Math.hypot(a, b) >= 0.04 && h >= 220 && h <= 280;
};

describe('chrome', () => {
  it('never uppercases text', () =>
    expect(files.filter(([, s]) => /text-transform:\s*uppercase/.test(s)).map(([f]) => f)).toEqual([]));

  it('keeps the old colour names out of the tracker views (#665)', () => {
    const old =
      /--k-(accent|fg|bg|border|warn|danger|ok|info|ground|raised|sunken|float|line|ink|select|primary)\b/;
    expect(
      files
        .filter(([f, s]) => /^views\/(inbox|tickets|reviews|filters|work\/shared)\//.test(f) && old.test(s))
        .map(([f]) => f),
    ).toEqual([]);
  });

  it('mutes tracker rows with ink tokens, never opacity (#762)', () => {
    expect(
      files
        .filter(([f]) =>
          /^views\/(inbox\/InboxPane|tickets\/TicketRow|tickets\/TicketsPane|reviews\/ReviewsPane)\.svelte$/.test(
            f,
          ),
        )
        .flatMap(([f, s]) => (s.match(/opacity:\s*0?\.\d+/g) ?? []).map((m) => `${f} ${m}`)),
    ).toEqual([]);
  });

  it('paints amber only on Needs you and Your turn, the decision panel, the ship decision and the lit mark (#782, #820)', () => {
    expect(
      files
        .filter(([, s]) => /var\(--(signal|k-state-needs|k-sign-needs)/.test(s))
        .map(([f]) => f)
        .sort(),
    ).toEqual([
      'lib/ui/LineTrack.svelte',
      'lib/ui/Mark.svelte',
      'lib/ui/StateIcon.svelte',
      'shell/AppHeader.svelte',
      'shell/PaneHost.svelte',
      'shell/Sidebar.svelte',
      'styles/tokens.css',
      'views/home/DecisionPanel.svelte',
      'views/home/HomePane.svelte',
      'views/home/LaneRow.svelte',
      'views/session/SessionPage.svelte',
      'views/session/ShipPanel.svelte',
      'views/session/StripMap.svelte',
      'views/session/YourTurn.svelte',
      'views/terminal/TerminalPane.svelte',
    ]);
    expect(files.find(([f]) => f === 'shell/Sidebar.svelte')![1]).not.toMatch(
      /\.note\.warn\s*\{[^}]*--k-sign-needs/,
    );
    expect(files.find(([f]) => f === 'styles/tokens.css')![1]).not.toMatch(/--k-warn:\s*var\(--signal/);
  });

  it('has no blue hex outside the project lines and the terminal tokens', () => {
    const hits = files.flatMap(([f, s]) =>
      s
        .split('\n')
        .filter((l) => !/--line-(azure|cobalt)|--k-term-/.test(l))
        .flatMap((l) => (l.match(/#[0-9a-f]{6}\b/gi) ?? []).filter(blue).map((h) => `${f} ${h}`)),
    );
    expect(hits).toEqual([]);
  });

  it('paints project lines only as strokes of the line graphics (#650)', () => {
    const where = (re: RegExp) =>
      files
        .filter(([, s]) => re.test(s))
        .map(([f]) => f)
        .sort();
    // projectLine() is the one way from a project's colour to paint; tags and status colours keep resolveProjectColor.
    expect(where(/projectLine\(/)).toEqual([
      'lib/ui/LineSwatch.svelte',
      'lib/ui/LineTrack.svelte',
      'lib/ui/LineTrunk.svelte',
      'views/session/Compare.svelte',
      'views/session/StripMap.svelte',
    ]);
    expect(where(/resolveProjectColor\(/)).toEqual([
      'views/onboarding/ColorPicker.svelte',
      'views/settings/sections/Tags.svelte',
      'views/tags/TagChips.svelte',
      'views/tags/TagFilter.svelte',
      'views/tickets/StatusChip.svelte',
    ]);
    expect(where(/--project-color/)).toEqual([]);
    const painted = files.flatMap(([f, s]) =>
      s
        .split('\n')
        .filter(
          (l) =>
            /--line-(teal|azure|cobalt|violet|orchid|silver)/.test(l) && !/^\s*--line-[a-z]+:|stroke/.test(l),
        )
        .map((l) => `${f}: ${l.trim()}`),
    );
    expect(painted).toEqual([]);
  });
});
