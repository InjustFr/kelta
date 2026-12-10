import { afterEach, describe, expect, it, vi } from 'vitest';

import type { KeysSettings } from '$lib/gen';
import { ACTIONS } from '$lib/gen/actions';
import { setLinuxSuper } from '$lib/ui/keymap.svelte';

import {
  effectiveBindings,
  HINT_TABLE,
  KeyManager,
  type KeyContext,
  type KeyManagerOptions,
} from './manager';

const GLOBAL: KeyContext = { terminal: false, kind: null, textInput: false, overlay: false, page: false };
const TERMINAL: KeyContext = { terminal: true, kind: 'shell', textInput: false, overlay: false, page: false };
const PAGE: KeyContext = { ...GLOBAL, page: true };

function keys(over: Partial<KeysSettings> = {}): KeysSettings {
  return {
    prefix: 'ctrl+shift+space',
    prefix_timeout_ms: 1000,
    prefix_hint_ms: 0,
    bindings: {},
    prefix_bindings: {},
    list_keys: true,
    hints: true,
    linux_terminal: 'terminal_first',
    linux_modifier: 'ctrl_shift',
    ...over,
  };
}

function setup(
  over: Omit<Partial<KeyManagerOptions>, 'keys'> & { ctx?: KeyContext; keys?: KeysSettings } = {},
) {
  const { ctx: initialCtx, keys: keysOverride, ...options } = over;
  const calls: { id: string; args?: Record<string, unknown> }[] = [];
  let ctx = initialCtx ?? GLOBAL;
  const manager = new KeyManager({
    platform: 'linux',
    keys: () => keysOverride ?? keys(),
    dispatch: (id, args) => void calls.push({ id, args }),
    hasAction: () => true,
    context: () => ctx,
    ...options,
  });
  return {
    manager,
    calls,
    setCtx: (c: KeyContext) => (ctx = c),
    ids: () => calls.map((c) => c.id),
  };
}

function press(init: KeyboardEventInit & { code: string; key: string }): KeyboardEvent {
  return new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
}

const ctrlShift = (code: string, key: string): KeyboardEvent =>
  press({ code, key, ctrlKey: true, shiftKey: true });
const ctrl = (code: string, key: string): KeyboardEvent => press({ code, key, ctrlKey: true });

afterEach(() => {
  vi.useRealTimers();
  setLinuxSuper(false);
});

describe('direct chords (Linux)', () => {
  it('dispatches and consumes a default chord', () => {
    const { manager, ids } = setup();
    const e = ctrlShift('KeyK', 'K');
    expect(manager.handleKeyDown(e)).toBe('consumed');
    expect(e.defaultPrevented).toBe(true);
    expect(ids()).toEqual(['palette.open']);
  });

  it('Ctrl+Shift+R refreshes, Ctrl+Alt+Shift+R opens Pull requests (#763)', () => {
    const { manager, ids } = setup();
    manager.handleKeyDown(ctrlShift('KeyR', 'R'));
    manager.handleKeyDown(press({ code: 'KeyR', key: 'R', ctrlKey: true, altKey: true, shiftKey: true }));
    expect(ids()).toEqual(['tickets.refresh', 'reviews.open']);
  });

  it('matches digits on the physical key', () => {
    const { manager, ids } = setup();
    manager.handleKeyDown(ctrlShift('Digit2', '@'));
    manager.handleKeyDown(ctrlShift('Digit0', ')'));
    manager.handleKeyDown(ctrlShift('PageDown', 'PageDown'));
    expect(ids()).toEqual(['project.goto.2', 'overview.open', 'project.next']);
  });

  it('honours overrides and unbinding', () => {
    const k = keys({ bindings: { 'palette.open': ['ctrl+shift+y'], 'project.switcher': [] } });
    const { manager, ids } = setup({ keys: k });
    expect(manager.handleKeyDown(ctrlShift('KeyK', 'K'))).toBe('pass');
    expect(manager.handleKeyDown(ctrlShift('KeyP', 'P'))).toBe('pass');
    expect(manager.handleKeyDown(ctrlShift('KeyY', 'Y'))).toBe('consumed');
    expect(ids()).toEqual(['palette.open']);
  });

  it('supports plugin command bindings from keys.bindings', () => {
    const { manager, calls } = setup({
      keys: keys({ bindings: { 'plugin.command.acme/deploy': ['ctrl+shift+9'] } }),
    });
    // 9 is project.goto.9 by default: first binding wins, so use another key.
    const { manager: m2, calls: c2 } = setup({
      keys: keys({ bindings: { 'plugin.command.acme/deploy': ['ctrl+shift+f9'] } }),
    });
    m2.handleKeyDown(ctrlShift('F9', 'F9'));
    expect(c2.map((c) => c.id)).toEqual(['plugin.command.acme/deploy']);
    manager.handleKeyDown(ctrlShift('Digit9', '('));
    expect(calls[0]?.id).toBe('project.goto.9');
  });

  it('does not consume chords of actions without a handler', () => {
    const { manager, calls } = setup({ hasAction: (id) => id !== 'tickets.open' });
    expect(
      manager.handleKeyDown(press({ code: 'KeyB', key: 'B', ctrlKey: true, altKey: true, shiftKey: true })),
    ).toBe('pass');
    expect(calls).toEqual([]);
  });

  it('passes extra (tool) bindings with their args', () => {
    const { manager, calls } = setup({
      extraBindings: () => [{ action: 'tools.open', chords: ['mod+g'], args: { tool_id: 'lazygit' } }],
    });
    manager.handleKeyDown(ctrl('KeyG', 'g'));
    expect(calls).toEqual([{ id: 'tools.open', args: { tool_id: 'lazygit' } }]);
  });
});

describe('terminal passthrough', () => {
  const letters = 'abcdefghijklmnopqrstuvwxyz'.split('');

  it('never consumes Alt, Ctrl+Alt+letter, Super, Shift+Tab, Ctrl+Space, Ctrl+\\ (plain Ctrl+letter in terminals)', () => {
    for (const ctx of [GLOBAL, TERMINAL]) {
      const { manager, calls, setCtx } = setup({ ctx });
      setCtx(ctx);
      const events: KeyboardEvent[] = [];
      for (const l of letters) {
        const code = `Key${l.toUpperCase()}`;
        if (ctx.terminal) events.push(press({ code, key: l, ctrlKey: true }));
        events.push(press({ code, key: l, altKey: true }));
        events.push(press({ code, key: l, altKey: true, shiftKey: true }));
        events.push(press({ code, key: l, ctrlKey: true, altKey: true }));
        events.push(press({ code, key: l, metaKey: true }));
      }
      events.push(press({ code: 'Tab', key: 'Tab', shiftKey: true }));
      events.push(press({ code: 'Space', key: ' ', ctrlKey: true }));
      events.push(press({ code: 'Backslash', key: '\\', ctrlKey: true }));
      events.push(press({ code: 'KeyA', key: 'a' }));
      events.push(press({ code: 'Enter', key: 'Enter' }));
      events.push(press({ code: 'Enter', key: 'Enter', shiftKey: true }));
      for (const e of events) {
        // Ctrl+R / Ctrl+F reach the PTY inside terminals; outside they are webview defaults.
        const result = manager.handleKeyDown(e);
        const isWebviewDefault =
          !ctx.terminal && e.ctrlKey && !e.altKey && (e.code === 'KeyR' || e.code === 'KeyF');
        if (!isWebviewDefault) {
          expect(result, `${e.code} c${+e.ctrlKey}a${+e.altKey}s${+e.shiftKey}m${+e.metaKey}`).toBe('pass');
          expect(e.defaultPrevented).toBe(false);
        }
      }
      expect(calls).toEqual([]);
    }
  });

  it('ctrl_shift: plain Ctrl reaches a terminal, Ctrl+Shift runs Kelta', () => {
    const { manager, ids, setCtx } = setup();
    expect(manager.handleKeyDown(ctrl('KeyK', 'k'))).toBe('pass');
    setCtx(TERMINAL);
    for (const [code, key] of [
      ['KeyD', 'd'],
      ['KeyJ', 'j'],
      ['KeyB', 'b'],
      ['Digit1', '1'],
    ]) {
      const e = ctrl(code, key);
      expect(manager.handleKeyDown(e), code).toBe('pass');
      expect(e.defaultPrevented, code).toBe(false);
    }
    expect(manager.handleKeyDown(ctrlShift('KeyD', 'D'))).toBe('consumed');
    expect(manager.handleKeyDown(ctrlShift('KeyK', 'K'))).toBe('consumed');
    expect(ids()).toEqual(['pane.split_right', 'palette.open']);
  });

  it('gives override and tool Ctrl+letter chords a Ctrl+Shift twin that fires in a terminal', () => {
    const { manager, ids } = setup({
      ctx: TERMINAL,
      keys: keys({ bindings: { 'palette.open': ['mod+u'] } }),
      extraBindings: () => [{ action: 'tools.open', chords: ['mod+g'], args: { tool_id: 'lazygit' } }],
    });
    expect(manager.handleKeyDown(ctrl('KeyG', 'g'))).toBe('pass');
    expect(manager.handleKeyDown(ctrlShift('KeyG', 'G'))).toBe('consumed');
    expect(manager.handleKeyDown(ctrlShift('KeyU', 'U'))).toBe('consumed');
    expect(ids()).toEqual(['tools.open', 'palette.open']);
  });

  it('keys.linux_terminal = "kelta_first" runs Ctrl+letter in terminals, Ctrl+C stays SIGINT', () => {
    const { manager, ids } = setup({
      ctx: TERMINAL,
      keys: keys({ linux_terminal: 'kelta_first', bindings: { 'pane.split_right': ['ctrl+d'] } }),
    });
    expect(manager.handleKeyDown(ctrl('KeyD', 'd'))).toBe('consumed');
    expect(manager.handleKeyDown(ctrl('KeyC', 'c'))).toBe('pass');
    expect(manager.handleKeyDown(ctrl('KeyV', 'v'))).toBe('pass');
    expect(ids()).toEqual(['pane.split_right']);
    // macOS is unaffected: Cmd chords never reach the PTY.
    const mac = setup({ platform: 'macos', ctx: TERMINAL });
    expect(mac.manager.handleKeyDown(press({ code: 'KeyD', key: 'd', metaKey: true }))).toBe('consumed');
  });

  it('keeps Ctrl+R and Ctrl+F for the shell inside a terminal', () => {
    const { manager } = setup({ ctx: TERMINAL });
    const r = press({ code: 'KeyR', key: 'r', ctrlKey: true });
    const f = press({ code: 'KeyF', key: 'f', ctrlKey: true });
    expect(manager.handleKeyDown(r)).toBe('pass');
    expect(manager.handleKeyDown(f)).toBe('pass');
    expect(r.defaultPrevented || f.defaultPrevented).toBe(false);
  });

  it('disables webview reload/zoom/find outside terminals', () => {
    const { manager } = setup();
    for (const init of [
      { code: 'F5', key: 'F5' },
      { code: 'KeyR', key: 'r', ctrlKey: true },
      { code: 'KeyF', key: 'f', ctrlKey: true },
      { code: 'Equal', key: '+', ctrlKey: true },
      { code: 'Minus', key: '-', ctrlKey: true },
      { code: 'Digit0', key: '0', ctrlKey: true },
    ]) {
      const e = press(init);
      expect(manager.handleKeyDown(e), init.code).toBe('consumed');
      expect(e.defaultPrevented).toBe(true);
    }
  });

  it('disables webview defaults on macOS even inside terminals', () => {
    const { manager } = setup({ platform: 'macos', ctx: TERMINAL });
    const e = press({ code: 'KeyR', key: 'r', metaKey: true });
    expect(manager.handleKeyDown(e)).toBe('consumed');
    // ...while Ctrl+R still reaches the PTY.
    expect(manager.handleKeyDown(press({ code: 'KeyR', key: 'r', ctrlKey: true }))).toBe('pass');
  });

  it('ignores IME composition', () => {
    const { manager, calls } = setup();
    const e = new KeyboardEvent('keydown', {
      code: 'KeyK',
      key: 'K',
      ctrlKey: true,
      shiftKey: true,
      isComposing: true,
    });
    expect(manager.handleKeyDown(e)).toBe('pass');
    expect(calls).toEqual([]);
  });
});

describe('context-dependent actions', () => {
  it('terminal.* only fire inside terminals, work.start anywhere but text fields (#441)', () => {
    const { manager, ids, setCtx } = setup();
    const copy = (): KeyboardEvent => ctrlShift('KeyC', 'C');
    expect(manager.handleKeyDown(copy())).toBe('pass');
    setCtx(TERMINAL);
    expect(manager.handleKeyDown(copy())).toBe('consumed');
    const start = (): KeyboardEvent => press({ code: 'Enter', key: 'Enter', ctrlKey: true, shiftKey: true });
    expect(manager.handleKeyDown(start())).toBe('consumed'); // terminal: the work tab's next step
    setCtx(GLOBAL);
    expect(manager.handleKeyDown(start())).toBe('consumed');
    setCtx({ ...GLOBAL, textInput: true });
    expect(manager.handleKeyDown(start())).toBe('pass');
    expect(ids()).toEqual(['terminal.copy', 'work.start', 'work.start']);
  });

  it('⌘. stops outside terminals and reaches a focused terminal (#654)', () => {
    const { manager, ids, setCtx } = setup();
    const stop = (): KeyboardEvent => ctrlShift('Period', '>');
    expect(manager.handleKeyDown(stop())).toBe('consumed');
    setCtx(TERMINAL);
    expect(manager.handleKeyDown(stop())).toBe('pass');
    expect(ids()).toEqual(['session.stop']);
    const mac = setup({ platform: 'macos', ctx: TERMINAL });
    expect(mac.manager.handleKeyDown(press({ code: 'Period', key: '.', metaKey: true }))).toBe('pass');
    expect(mac.ids()).toEqual([]);
  });

  it('the prefix twin of ⌘. stops from a terminal too (#654)', () => {
    const { manager, ids } = setup({ ctx: TERMINAL });
    manager.handleKeyDown(ctrlShift('Space', ' '));
    expect(manager.handleKeyDown(press({ code: 'KeyQ', key: 'q' }))).toBe('consumed');
    expect(ids()).toEqual(['session.stop']);
  });

  it('a held ⌘. does not repeat the stop', () => {
    const { manager, ids } = setup();
    const stop = (repeat: boolean): KeyboardEvent =>
      press({ code: 'Period', key: '>', ctrlKey: true, shiftKey: true, repeat });
    manager.handleKeyDown(stop(false));
    expect(manager.handleKeyDown(stop(true))).toBe('consumed');
    expect(ids()).toEqual(['session.stop']);
  });

  it('editor.send_selection only fires in editor sessions', () => {
    const { manager, ids, setCtx } = setup({ ctx: TERMINAL });
    expect(manager.handleKeyDown(ctrlShift('KeyL', 'L'))).toBe('pass');
    setCtx({ terminal: true, kind: 'editor', textInput: false, overlay: false, page: false });
    expect(manager.handleKeyDown(ctrlShift('KeyL', 'L'))).toBe('consumed');
    expect(ids()).toEqual(['editor.send_selection']);
  });

  it('only palette and switcher toggles work while an overlay is open', () => {
    const { manager, ids } = setup({ ctx: { ...GLOBAL, overlay: true } });
    expect(manager.handleKeyDown(ctrlShift('KeyT', 'T'))).toBe('pass');
    expect(manager.handleKeyDown(ctrlShift('KeyK', 'K'))).toBe('consumed');
    expect(manager.handleKeyDown(ctrlShift('KeyP', 'P'))).toBe('consumed');
    expect(ids()).toEqual(['palette.open', 'project.switcher']);
  });

  it('overlayAllows lets its actions through an open overlay (#659)', () => {
    const { manager, ids } = setup({
      ctx: { ...GLOBAL, overlay: true },
      overlayAllows: (id) => id.startsWith('project.goto.'),
    });
    expect(manager.handleKeyDown(ctrlShift('Digit1', '!'))).toBe('consumed');
    expect(manager.handleKeyDown(ctrlShift('KeyT', 'T'))).toBe('pass');
    expect(ids()).toEqual(['project.goto.1']);
  });

  it('macOS uses Cmd chords', () => {
    const { manager, ids } = setup({ platform: 'macos' });
    expect(manager.handleKeyDown(press({ code: 'KeyK', key: 'k', metaKey: true }))).toBe('consumed');
    expect(manager.handleKeyDown(press({ code: 'KeyK', key: 'k', ctrlKey: true, shiftKey: true }))).toBe(
      'pass',
    );
    expect(
      manager.handleKeyDown(press({ code: 'ArrowLeft', key: 'ArrowLeft', metaKey: true, altKey: true })),
    ).toBe('consumed');
    expect(ids()).toEqual(['palette.open', 'pane.focus_left']);
  });
});

describe('prefix state machine', () => {
  const prefix = (): KeyboardEvent => ctrlShift('Space', ' ');
  const next = (key: string, init: Partial<KeyboardEventInit> = {}): KeyboardEvent =>
    press({ code: key.length === 1 ? `Key${key.toUpperCase()}` : key, key, ...init });

  it('arms on the prefix chord and runs the next key', () => {
    const { manager, ids } = setup();
    const states: boolean[] = [];
    manager.onPrefixChange((a) => states.push(a));
    expect(manager.handleKeyDown(prefix())).toBe('consumed');
    expect(manager.prefixArmed).toBe(true);
    expect(manager.handleKeyDown(next('p'))).toBe('consumed');
    expect(manager.prefixArmed).toBe(false);
    expect(ids()).toEqual(['project.switcher']);
    expect(states).toEqual([true, false]);
  });

  it('resolves characters, uppercase and arrows', () => {
    const { manager, ids } = setup();
    const seq: [string, KeyboardEventInit][] = [
      [':', { code: 'Semicolon' }],
      ['%', { code: 'Digit5', shiftKey: true }],
      ['"', { code: 'Quote', shiftKey: true }],
      ['(', { code: 'Digit9', shiftKey: true }],
      [')', { code: 'Digit0', shiftKey: true }],
      ['N', { code: 'KeyN', shiftKey: true }],
      ['n', { code: 'KeyN' }],
      ['ArrowLeft', { code: 'ArrowLeft' }],
      ['h', { code: 'KeyH' }],
      ['3', { code: 'Digit3' }],
      ['0', { code: 'Digit0' }],
    ];
    for (const [key, init] of seq) {
      manager.handleKeyDown(prefix());
      manager.handleKeyDown(press({ key, code: 'KeyX', ...init }));
    }
    expect(ids()).toEqual([
      'palette.open',
      'pane.split_right',
      'pane.split_down',
      'project.prev',
      'project.next',
      'tab.prev',
      'tab.next',
      'pane.focus_left',
      'pane.focus_left',
      'project.goto.3',
      'overview.open',
    ]);
  });

  it('tolerates Shift being held from the prefix chord', () => {
    const { manager, ids } = setup();
    manager.handleKeyDown(prefix());
    manager.handleKeyDown(press({ code: 'KeyX', key: 'X', ctrlKey: true, shiftKey: true }));
    expect(ids()).toEqual(['pane.close']);
  });

  it('Shift held from the prefix chord still reaches p (project switcher), not an uppercase work key', () => {
    const { manager, ids } = setup();
    manager.handleKeyDown(prefix());
    manager.handleKeyDown(press({ code: 'KeyP', key: 'P', ctrlKey: true, shiftKey: true }));
    expect(ids()).toEqual(['project.switcher']);
  });

  it('runs the work keys after the prefix (Enter is the next step)', () => {
    const { manager, ids } = setup();
    for (const key of ['Enter', 'g', 'v']) {
      manager.handleKeyDown(prefix());
      manager.handleKeyDown(press({ code: key === 'Enter' ? key : `Key${key.toUpperCase()}`, key }));
    }
    expect(ids()).toEqual(['work.next', 'work.go_claude', 'work.review_delta']);
  });

  it('times out after prefix_timeout_ms', () => {
    vi.useFakeTimers();
    const { manager, ids } = setup({
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    });
    manager.handleKeyDown(prefix());
    vi.advanceTimersByTime(999);
    expect(manager.prefixArmed).toBe(true);
    vi.advanceTimersByTime(2);
    expect(manager.prefixArmed).toBe(false);
    // The key after the timeout is an ordinary key again.
    expect(manager.handleKeyDown(next('p'))).toBe('pass');
    expect(ids()).toEqual([]);
  });

  it('uses keys.prefix_timeout_ms and holds no timer once disarmed', () => {
    vi.useFakeTimers();
    const { manager } = setup({
      keys: keys({ prefix_timeout_ms: 300 }),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    });
    manager.handleKeyDown(prefix());
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(301);
    expect(manager.prefixArmed).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    manager.handleKeyDown(prefix());
    manager.handleKeyDown(next('p'));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels on Escape, on the prefix itself and swallows unknown keys', () => {
    const { manager, ids } = setup();
    manager.handleKeyDown(prefix());
    expect(manager.handleKeyDown(press({ code: 'Escape', key: 'Escape' }))).toBe('consumed');
    expect(manager.prefixArmed).toBe(false);

    manager.handleKeyDown(prefix());
    expect(manager.handleKeyDown(prefix())).toBe('consumed');
    expect(manager.prefixArmed).toBe(false);

    manager.handleKeyDown(prefix());
    expect(manager.handleKeyDown(next('y'))).toBe('consumed');
    expect(manager.prefixArmed).toBe(false);
    expect(ids()).toEqual([]);
  });

  it('keeps waiting through bare modifier presses', () => {
    const { manager, ids } = setup();
    manager.handleKeyDown(prefix());
    manager.handleKeyDown(press({ code: 'ShiftLeft', key: 'Shift', shiftKey: true }));
    expect(manager.prefixArmed).toBe(true);
    manager.handleKeyDown(next('t'));
    expect(ids()).toEqual(['tickets.open']);
  });

  it('is disabled with prefix = "off" and honours custom prefix and prefix_bindings', () => {
    const off = setup({ keys: keys({ prefix: 'off' }) });
    expect(off.manager.handleKeyDown(prefix())).toBe('pass');
    expect(off.manager.prefixArmed).toBe(false);

    const custom = setup({
      platform: 'linux',
      keys: keys({ prefix: 'ctrl+shift+b', prefix_bindings: { 'palette.open': ';' } }),
    });
    expect(custom.manager.handleKeyDown(prefix())).toBe('pass');
    custom.manager.handleKeyDown(ctrlShift('KeyB', 'B'));
    expect(custom.manager.prefixArmed).toBe(true);
    custom.manager.handleKeyDown(press({ code: 'Semicolon', key: ';' }));
    expect(custom.ids()).toEqual(['palette.open']);
  });

  it('respects action contexts after the prefix', () => {
    const { manager, ids, setCtx } = setup();
    manager.handleKeyDown(prefix());
    manager.handleKeyDown(next('['));
    expect(ids()).toEqual([]);
    setCtx(TERMINAL);
    manager.handleKeyDown(prefix());
    manager.handleKeyDown(press({ code: 'BracketLeft', key: '[' }));
    expect(ids()).toEqual(['terminal.copy']);
  });

  it('refresh() disarms and recompiles', () => {
    let current = keys();
    const calls: string[] = [];
    const m = new KeyManager({
      platform: 'linux',
      keys: () => current,
      dispatch: (id) => void calls.push(id),
      hasAction: () => true,
      context: () => GLOBAL,
    });
    m.handleKeyDown(prefix());
    expect(m.prefixArmed).toBe(true);
    current = keys({ bindings: { 'palette.open': ['ctrl+shift+y'] } });
    m.refresh();
    expect(m.prefixArmed).toBe(false);
    expect(m.handleKeyDown(ctrlShift('KeyY', 'Y'))).toBe('consumed');
    expect(calls).toEqual(['palette.open']);
  });
});

describe('one key map (#661)', () => {
  const D = (n: number) => ({ code: `Digit${n}`, key: String(n) });
  const PLAIN: [string, KeyboardEventInit & { code: string; key: string }][] = [
    ['lane.reply', { code: 'KeyR', key: 'r' }],
    ['lane.diff', { code: 'KeyD', key: 'd' }],
    ['lane.approve', { code: 'KeyA', key: 'a' }],
    ['page.undo', { code: 'KeyU', key: 'u' }],
    ['page.new', { code: 'KeyN', key: 'n' }],
    ['decision.next', { code: 'Space', key: ' ' }],
    ['lane.next', { code: 'KeyJ', key: 'j' }],
    ['lane.next', { code: 'ArrowDown', key: 'ArrowDown' }],
    ['lane.prev', { code: 'KeyK', key: 'k' }],
    ['lane.prev', { code: 'ArrowUp', key: 'ArrowUp' }],
    ['lane.open', { code: 'Enter', key: 'Enter' }],
    ['page.leave', { code: 'Escape', key: 'Escape' }],
    ['page.terminal', { code: 'KeyT', key: 't' }],
    ['compare.prev', { code: 'ArrowLeft', key: 'ArrowLeft' }],
    ['compare.next', { code: 'ArrowRight', key: 'ArrowRight' }],
    ...Array.from({ length: 9 }, (_, i): [string, KeyboardEventInit & { code: string; key: string }] => [
      `decision.choose.${i + 1}`,
      D(i + 1),
    ]),
  ];

  it.each(['macos', 'linux'] as const)('%s: every page key runs its action on a page only', (platform) => {
    for (const [id, init] of PLAIN) {
      const page = setup({ platform, ctx: PAGE });
      expect(page.manager.handleKeyDown(press(init)), id).toBe('consumed');
      expect(page.ids()).toEqual([id]);
      for (const ctx of [GLOBAL, TERMINAL, { ...PAGE, textInput: true }]) {
        const other = setup({ platform, ctx });
        expect(other.manager.handleKeyDown(press(init)), `${id} outside a page`).toBe('pass');
        expect(other.ids()).toEqual([]);
      }
    }
  });

  it('a held digit chooses once', () => {
    const { manager, ids } = setup({ ctx: PAGE });
    manager.handleKeyDown(press({ ...D(2) }));
    expect(manager.handleKeyDown(press({ ...D(2), repeat: true }))).toBe('consumed');
    expect(ids()).toEqual(['decision.choose.2']);
  });

  it('linux with Super keeps the same plain keys', () => {
    setLinuxSuper(true);
    for (const [id, init] of PLAIN) {
      const { manager, ids } = setup({ platform: 'linux', ctx: PAGE });
      manager.handleKeyDown(press(init));
      expect(ids()).toEqual([id]);
    }
  });

  it('mod chords of the map: ⌘⌫ drop, ⌘K find work, ⌘0 home, ⌘1-9 terminals', () => {
    const want: [string, string, string][] = [
      ['lane.drop', 'Backspace', 'Backspace'],
      ['palette.open', 'KeyK', 'k'],
      ['overview.open', 'Digit0', '0'],
      ...Array.from({ length: 9 }, (_, i): [string, string, string] => [
        `project.goto.${i + 1}`,
        `Digit${i + 1}`,
        String(i + 1),
      ]),
    ];
    const kinds: [string, () => ReturnType<typeof setup>, (code: string, key: string) => KeyboardEvent][] = [
      [
        'macOS',
        () => setup({ platform: 'macos', ctx: PAGE }),
        (code, key) => press({ code, key, metaKey: true }),
      ],
      ['Linux ctrl+shift', () => setup({ ctx: PAGE }), ctrlShift],
      [
        'Linux super',
        () => {
          setLinuxSuper(true);
          return setup({ platform: 'linux', ctx: PAGE });
        },
        (code, key) => press({ code, key, metaKey: true }),
      ],
    ];
    for (const [name, make, ev] of kinds) {
      for (const [id, code, key] of want) {
        const { manager, ids } = make();
        expect(manager.handleKeyDown(ev(code, key)), `${name} ${id}`).toBe('consumed');
        expect(ids()).toEqual([id]);
      }
      setLinuxSuper(false);
    }
    const { manager, ids } = setup({ platform: 'macos' });
    expect(manager.handleKeyDown(press({ code: 'Backspace', key: 'Backspace', metaKey: true }))).toBe('pass');
    expect(ids()).toEqual([]);
  });

  it('keys.list_keys = false turns the plain page keys off, not ⌘⌫', () => {
    const k = keys({ list_keys: false });
    const { manager, ids } = setup({ ctx: PAGE, keys: k });
    expect(manager.handleKeyDown(press({ code: 'KeyR', key: 'r' }))).toBe('pass');
    expect(manager.handleKeyDown(ctrlShift('Backspace', 'Backspace'))).toBe('consumed');
    expect(ids()).toEqual(['lane.drop']);
  });

  it('keys.list_keys = false keeps arrows, Enter and Esc on the page', () => {
    const { manager, ids } = setup({ ctx: PAGE, keys: keys({ list_keys: false }) });
    for (const key of ['ArrowDown', 'ArrowUp', 'Enter', 'Escape']) {
      expect(manager.handleKeyDown(press({ code: key, key }))).toBe('consumed');
    }
    expect(ids()).toEqual(['lane.next', 'lane.prev', 'lane.open', 'page.leave']);
  });

  describe('in the DOM', () => {
    function page(inner: string) {
      document.body.innerHTML = `<section data-page tabindex="0">${inner}</section>`;
      const section = document.body.querySelector<HTMLElement>('section')!;
      const calls: string[] = [];
      const manager = new KeyManager({
        platform: 'linux',
        keys: () => keys(),
        dispatch: (id) => void calls.push(id),
        hasAction: () => true,
      });
      return { section, calls, stop: manager.start(window) };
    }

    it('Esc in a page text field focuses the page and keeps the draft; the next Esc is page.leave', () => {
      const { section, calls, stop } = page('<input value="draft" />');
      const input = section.querySelector('input')!;
      input.focus();
      input.dispatchEvent(press({ code: 'Escape', key: 'Escape' }));
      expect(document.activeElement).toBe(section);
      expect(input.value).toBe('draft');
      expect(calls).toEqual([]);
      section.dispatchEvent(press({ code: 'Escape', key: 'Escape' }));
      expect(calls).toEqual(['page.leave']);
      stop();
      document.body.innerHTML = '';
    });

    it("Enter on a plain button in a page stays the button's, on a [data-lane] row it is lane.open", () => {
      const { section, calls, stop } = page('<button id="b">x</button><button data-lane id="l">y</button>');
      const enter = () => press({ code: 'Enter', key: 'Enter' });
      const b = section.querySelector('#b')!;
      const l = section.querySelector('#l')!;
      b.dispatchEvent(enter());
      expect(calls).toEqual([]);
      l.dispatchEvent(enter());
      expect(calls).toEqual(['lane.open']);
      stop();
      document.body.innerHTML = '';
    });

    it('a listbox that is itself a page keeps its page keys; one without data-page inside it does not (#648, #701)', () => {
      const { section, calls, stop } = page(
        '<div role="listbox" tabindex="0" id="inner"></div><div role="listbox" data-page tabindex="0" id="lanes"></div>',
      );
      section.setAttribute('role', 'listbox');
      section.dispatchEvent(press({ code: 'KeyJ', key: 'j' }));
      expect(calls).toEqual(['lane.next']);
      section.querySelector('#inner')!.dispatchEvent(press({ code: 'KeyJ', key: 'j' }));
      expect(calls).toEqual(['lane.next']);
      section.querySelector('#lanes')!.dispatchEvent(press({ code: 'KeyJ', key: 'j' }));
      expect(calls).toEqual(['lane.next', 'lane.next']);
      stop();
      document.body.innerHTML = '';
    });
  });
});

describe('keys.list_keys', () => {
  function reached(
    listKeys: boolean,
    init: KeyboardEventInit & { code: string; key: string },
    role?: string,
  ) {
    const { manager } = setup({ keys: keys({ list_keys: listKeys }) });
    const host = document.createElement('div');
    if (role) host.setAttribute('role', role);
    const row = host.appendChild(document.createElement('div'));
    document.body.appendChild(host);
    const seen: string[] = [];
    row.addEventListener('keydown', (e) => seen.push(e.key));
    const stop = manager.start(window);
    row.dispatchEvent(press(init));
    stop();
    host.remove();
    return seen;
  }

  it('off: letters never reach a list, navigation keys and menus still do', () => {
    expect(reached(false, { code: 'KeyA', key: 'a' })).toEqual([]);
    expect(reached(false, { code: 'KeyP', key: 'P', shiftKey: true })).toEqual([]);
    expect(reached(false, { code: 'ArrowDown', key: 'ArrowDown' })).toEqual(['ArrowDown']);
    expect(reached(false, { code: 'Enter', key: 'Enter' })).toEqual(['Enter']);
    expect(reached(false, { code: 'Space', key: ' ' })).toEqual([' ']);
    expect(reached(false, { code: 'KeyA', key: 'a' }, 'menu')).toEqual(['a']);
  });

  it('on (default): letters reach the list', () => {
    expect(reached(true, { code: 'KeyA', key: 'a' })).toEqual(['a']);
  });
});

describe('key capture boxes', () => {
  it('leaves a [data-key-capture] box its raw keys', () => {
    const { manager, ids } = setup();
    const box = document.body.appendChild(document.createElement('div'));
    box.setAttribute('data-key-capture', '');
    const stop = manager.start(window);
    const inBox = ctrlShift('KeyK', 'K');
    box.dispatchEvent(inBox);
    const outside = ctrlShift('KeyK', 'K');
    document.body.dispatchEvent(outside);
    stop();
    box.remove();
    expect(inBox.defaultPrevented).toBe(false);
    expect(ids()).toEqual(['palette.open']);
  });
});

describe('Esc Esc in a tool terminal (#412)', () => {
  const TOOL: KeyContext = { ...TERMINAL, kind: 'tool' };
  const esc = () => press({ code: 'Escape', key: 'Escape' });

  it('passes the first Esc to the program and hides the tool on the second', () => {
    const { manager, ids } = setup({ ctx: TOOL });
    expect(manager.handleKeyDown(esc())).toBe('pass');
    expect(manager.handleKeyDown(esc())).toBe('consumed');
    expect(ids()).toEqual(['tools.hide']);
    // A third Esc starts over.
    expect(manager.handleKeyDown(esc())).toBe('pass');
  });

  it('needs the two presses close together, with no key between, in a tool terminal', () => {
    vi.useFakeTimers();
    const { manager, ids, setCtx } = setup({ ctx: TOOL });
    manager.handleKeyDown(esc());
    vi.advanceTimersByTime(500);
    expect(manager.handleKeyDown(esc())).toBe('pass');
    manager.handleKeyDown(press({ code: 'KeyJ', key: 'j' }));
    expect(manager.handleKeyDown(esc())).toBe('pass');
    setCtx(TERMINAL);
    manager.handleKeyDown(esc());
    expect(manager.handleKeyDown(esc())).toBe('pass');
    expect(ids()).toEqual([]);
  });
});

describe('which-key panel', () => {
  const prefix = (): KeyboardEvent => ctrlShift('Space', ' ');
  const key = (k: string, code = `Key${k.toUpperCase()}`): KeyboardEvent => press({ code, key: k });
  const timed = (over: Partial<KeysSettings> = {}, ctx?: KeyContext) =>
    setup({
      ctx,
      keys: keys({ prefix_hint_ms: 400, ...over }),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    });

  it('shows after the pause, keeps the prefix armed without a timer, and the next key runs', () => {
    vi.useFakeTimers();
    const { manager, ids } = timed();
    const states: [boolean, boolean][] = [];
    manager.onPrefixChange((a, h) => states.push([a, h]));
    manager.handleKeyDown(prefix());
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(399);
    expect(manager.prefixHint).toBe(false);
    vi.advanceTimersByTime(1);
    expect(manager.prefixHint).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(5000); // past prefix_timeout_ms: still armed
    expect(manager.prefixArmed).toBe(true);
    manager.handleKeyDown(key('p'));
    expect(ids()).toEqual(['project.switcher']);
    expect(states).toEqual([
      [true, false],
      [true, true],
      [false, false],
    ]);
  });

  it('never shows when the second key comes fast', () => {
    vi.useFakeTimers();
    const { manager, ids } = timed();
    const hints: boolean[] = [];
    manager.onPrefixChange((_, h) => hints.push(h));
    manager.handleKeyDown(prefix());
    vi.advanceTimersByTime(200);
    manager.handleKeyDown(key('t'));
    vi.advanceTimersByTime(5000);
    expect(hints).not.toContain(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(ids()).toEqual(['tickets.open']);
  });

  it('Esc closes it; ? in the panel opens the key list, ? typed fast is swallowed', () => {
    vi.useFakeTimers();
    const { manager, calls } = timed();
    manager.handleKeyDown(prefix());
    vi.advanceTimersByTime(400);
    expect(manager.handleKeyDown(press({ code: 'Escape', key: 'Escape' }))).toBe('consumed');
    expect(manager.prefixArmed).toBe(false);
    expect(manager.prefixHint).toBe(false);

    manager.handleKeyDown(prefix());
    manager.handleKeyDown(press({ code: 'Slash', key: '?', shiftKey: true }));
    expect(calls).toEqual([]);

    manager.handleKeyDown(prefix());
    vi.advanceTimersByTime(400);
    manager.handleKeyDown(press({ code: 'Slash', key: '?', shiftKey: true }));
    expect(calls).toEqual([{ id: 'settings.open', args: { section: 'keys' } }]);
  });

  it('is off with prefix_hint_ms = 0 or not below the timeout: the prefix times out', () => {
    vi.useFakeTimers();
    for (const prefix_hint_ms of [0, 1000]) {
      const { manager } = timed({ prefix_hint_ms });
      manager.handleKeyDown(prefix());
      vi.advanceTimersByTime(1001);
      expect(manager.prefixArmed).toBe(false);
      expect(manager.prefixHint).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it('lists the curated prefix keys by group, the work group only on a work tab', () => {
    const { manager } = timed();
    manager.handleKeyDown(prefix());
    const off = manager.prefixHints(false);
    expect(off.prefix).toBe('ctrl+shift+space');
    expect(off.groups.map((g) => g.group)).toEqual(['goto', 'panes', 'tools']);
    const goto = off.groups.find((g) => g.group === 'goto')!.hints;
    expect(goto).toContainEqual({ key: 't', action: 'tickets.open', label: 'Tickets' });
    expect(goto).toContainEqual({ key: '1–9', action: 'project.goto.1', label: 'Terminal 1–9' }); // one line
    const keys = off.groups.flatMap((g) => g.hints.map((h) => h.key));
    expect(keys).not.toContain('ArrowLeft');
    expect(keys).not.toContain('h'); // bound, not listed
    expect(keys).not.toContain('['); // terminal.copy

    const on = manager.prefixHints(true);
    expect(on.groups.map((g) => g.group)).toEqual(['goto', 'work', 'panes', 'tools']);
    expect(on.groups.find((g) => g.group === 'work')!.hints[0]).toEqual({
      key: '↵',
      action: 'work.next',
      label: 'Next step',
    });
  });

  it('curated groups: at most 6 lines, every action has a prefix key', () => {
    for (const [group, lines] of Object.entries(HINT_TABLE)) {
      expect(lines.length, group).toBeLessThanOrEqual(6);
      for (const id of lines.flatMap((l) => l.actions))
        expect(ACTIONS.find((a) => a.id === id)?.prefix, id).toBeTruthy();
    }
  });

  it('rebinds keep their place in the panel', () => {
    let current = keys({ prefix_hint_ms: 400 });
    const m = new KeyManager({
      platform: 'linux',
      keys: () => current,
      hasAction: () => true,
      context: () => TERMINAL,
    });
    m.handleKeyDown(prefix());
    const keysOf = (): string[] => m.prefixHints(false).groups.flatMap((g) => g.hints.map((h) => h.key));
    current = keys({ prefix_hint_ms: 400, prefix_bindings: { 'tickets.open': 'T' } });
    m.refresh();
    expect(keysOf()).toContain('T');
    expect(keysOf()).not.toContain('t');
  });
});

describe('keys.linux_modifier (#541)', () => {
  const meta = (code: string, key: string, shiftKey = false): KeyboardEvent =>
    press({ code, key, metaKey: true, shiftKey });

  it('super: Linux defaults are the Mac set, mod+t is Super+T, no Ctrl+Shift twins', () => {
    setLinuxSuper(true);
    expect(effectiveBindings(null, 'linux')).toEqual(effectiveBindings(null, 'macos'));
    const { manager, ids } = setup({ keys: keys({ bindings: { 'session.new': ['mod+t'] } }) });
    expect(manager.handleKeyDown(meta('KeyT', 't'))).toBe('consumed');
    expect(manager.handleKeyDown(ctrl('KeyT', 't'))).toBe('pass');
    expect(manager.handleKeyDown(ctrlShift('KeyT', 'T'))).toBe('pass');
    expect(manager.handleKeyDown(meta('KeyK', 'k'))).toBe('consumed');
    expect(manager.handleKeyDown(ctrlShift('KeyK', 'K'))).toBe('pass');
    expect(ids()).toEqual(['session.new', 'palette.open']);
  });

  it('both modes: plain Ctrl+letter passes in a terminal', () => {
    for (const on of [false, true]) {
      setLinuxSuper(on);
      const { manager } = setup({ ctx: TERMINAL });
      for (const l of 'abcdefghijklmnopqrstuvwxyz') {
        expect(manager.handleKeyDown(ctrl(`Key${l.toUpperCase()}`, l)), `${l} super=${on}`).toBe('pass');
      }
    }
  });

  it('text fields: Ctrl+Shift+C/X/V (ctrl_shift), Super edit keys (super)', async () => {
    // jsdom has no execCommand.
    const exec = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { value: exec, configurable: true });
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    const { manager } = setup({
      ctx: { ...GLOBAL, textInput: true },
      readClipboard: () => Promise.resolve('clip'),
    });
    input.addEventListener('keydown', (e) => manager.handleKeyDown(e));
    const fire = async (e: KeyboardEvent): Promise<void> => {
      input.dispatchEvent(e);
      await Promise.resolve();
    };
    try {
      await fire(ctrlShift('KeyC', 'C'));
      await fire(ctrlShift('KeyX', 'X'));
      await fire(ctrlShift('KeyV', 'V'));
      await fire(meta('KeyC', 'c')); // not a field key in this mode
      expect(exec.mock.calls).toEqual([['copy'], ['cut'], ['insertText', false, 'clip']]);
      exec.mockClear();
      setLinuxSuper(true);
      for (const [code, key, shift] of [
        ['KeyA', 'a', false],
        ['KeyC', 'c', false],
        ['KeyX', 'x', false],
        ['KeyZ', 'z', false],
        ['KeyZ', 'Z', true],
        ['KeyV', 'v', false],
      ] as const) {
        await fire(meta(code, key, shift));
      }
      expect(exec.mock.calls).toEqual([
        ['selectAll'],
        ['copy'],
        ['cut'],
        ['undo'],
        ['redo'],
        ['insertText', false, 'clip'],
      ]);
    } finally {
      Reflect.deleteProperty(document, 'execCommand');
      input.remove();
    }
  });
});
