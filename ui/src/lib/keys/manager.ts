import type { KeysSettings } from '$lib/gen';
import { ACTIONS, type ActionContext } from '$lib/gen/actions';
import { msg } from '$lib/i18n/index.svelte';
import { currentPlatform } from '$lib/ui/format';
import { macKeymap } from '$lib/ui/keymap.svelte';

import {
  chordFromEvent,
  chordToString,
  isReservedChord,
  matchChord,
  parseChord,
  type Chord,
  type Platform,
} from './chords';

const ESCAPE_TWICE_MS = 400;

export interface KeyContext {
  terminal: boolean;
  kind: string | null;
  textInput: boolean;
  overlay: boolean;
  page: boolean;
}

export type KeyResult = 'consumed' | 'pass';

export interface ExtraBinding {
  action: string;
  chords: readonly string[];
  args?: Record<string, unknown>;
}

export interface KeyManagerOptions {
  platform?: Platform;
  keys?: () => KeysSettings | null;
  dispatch?: (id: string, args?: Record<string, unknown>) => unknown;
  hasAction?: (id: string) => boolean;
  context?: (event: KeyboardEvent) => KeyContext;
  extraBindings?: () => readonly ExtraBinding[];
  readClipboard?: () => Promise<string>;
  overlayAllows?: (actionId: string) => boolean;
  onError?: (err: unknown, actionId: string) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

interface Binding {
  action: string;
  context: ActionContext;
  args?: Record<string, unknown>;
}

interface Compiled {
  chords: Map<string, Binding>;
  prefix: Chord | null;
  prefixText: string;
  timeoutMs: number;
  hintMs: number;
  prefixKeys: Map<string, Binding>;
}

export type HintGroup = 'goto' | 'work' | 'panes' | 'tools';

export interface PrefixHint {
  key: string;
  action: string;
  label: string;
  chord?: true;
}

const DEFAULT_PREFIX = 'ctrl+shift+space';
const DEFAULT_TIMEOUT_MS = 1000;
const DEFAULT_HINT_MS = 400;
const KEY_LIST: Binding = { action: 'settings.open', context: 'global', args: { section: 'keys' } };
const HINT_GROUPS: readonly HintGroup[] = ['goto', 'work', 'panes', 'tools'];

export const HINT_TABLE: Record<HintGroup, readonly { actions: readonly string[]; label: string }[]> = {
  goto: [
    { actions: ['overview.open'], label: msg('Home') },
    { actions: ['attention.next'], label: msg('Next that needs you') },
    { actions: ['tickets.open'], label: msg('Tickets') },
    { actions: ['reviews.open'], label: msg('Pull requests') },
    { actions: ['palette.open'], label: msg('Find work') },
    { actions: Array.from({ length: 9 }, (_, i) => `project.goto.${i + 1}`), label: msg('Terminal 1–9') },
  ],
  work: [
    { actions: ['work.next'], label: msg('Next step') },
    { actions: ['work.go_claude'], label: msg('Claude pane') },
    { actions: ['work.review_delta'], label: msg('Changes since you looked') },
  ],
  panes: [
    { actions: ['pane.split_right'], label: msg('Split right') },
    { actions: ['pane.split_down'], label: msg('Split down') },
    { actions: ['pane.zoom'], label: msg('Zoom pane') },
    { actions: ['pane.close'], label: msg('Close pane') },
  ],
  tools: [{ actions: ['settings.open'], label: msg('Settings') }],
};

const ARROW_PREFIX_KEYS: Record<string, string> = {
  'pane.focus_left': 'ArrowLeft',
  'pane.focus_down': 'ArrowDown',
  'pane.focus_up': 'ArrowUp',
  'pane.focus_right': 'ArrowRight',
};
const OVERLAY_ACTIONS = new Set(['palette.open', 'project.switcher']);
/** Text-field edit chords WebKitGTK does not bind (#541), per `keys.linux_modifier`. */
const FIELD_COMMANDS: Record<'ctrl_shift' | 'super', Record<string, string>> = {
  ctrl_shift: { 'ctrl+shift+c': 'copy', 'ctrl+shift+x': 'cut', 'ctrl+shift+v': 'paste' },
  super: {
    'meta+a': 'selectAll',
    'meta+c': 'copy',
    'meta+x': 'cut',
    'meta+v': 'paste',
    'meta+z': 'undo',
    'shift+meta+z': 'redo',
  },
};
const BARE_MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'OS']);

export function effectiveChords(
  actionId: string,
  keys: Pick<KeysSettings, 'bindings'> | null,
  platform: Platform = currentPlatform(),
): readonly string[] {
  const override = keys?.bindings?.[actionId];
  if (override) return override;
  const meta = ACTIONS.find((a) => a.id === actionId);
  return meta ? (macKeymap(platform) ? meta.mac : meta.linux) : [];
}

export function effectiveBindings(
  keys: Pick<KeysSettings, 'bindings'> | null,
  platform: Platform = currentPlatform(),
): Record<string, readonly string[]> {
  const out: Record<string, readonly string[]> = {};
  for (const a of ACTIONS) out[a.id] = effectiveChords(a.id, keys, platform);
  for (const [id, chords] of Object.entries(keys?.bindings ?? {})) if (!(id in out)) out[id] = chords;
  return out;
}

const OWN_KEYS = '[role="menu"], [role="dialog"], [role="listbox"]:not([data-page])';

export function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    (target as HTMLElement).isContentEditable === true
  );
}

export function contextFromEvent(event: KeyboardEvent): KeyContext {
  const target = event.target instanceof Element ? event.target : null;
  const host = target?.closest<HTMLElement>('[data-terminal]') ?? null;
  return {
    terminal: host !== null,
    kind: host?.dataset.kind ?? null,
    textInput: host === null && isEditable(target),
    overlay: typeof document !== 'undefined' && document.querySelector('[aria-modal="true"]') !== null,
    page:
      !!target?.closest('[data-page]') &&
      !target.closest(OWN_KEYS) &&
      !((event.key === 'Enter' || event.key === ' ') && !!target.closest('button:not([data-lane]), a[href]')),
  };
}

export function isListKey(event: KeyboardEvent, ctx: KeyContext): boolean {
  if (event.key.length !== 1 || event.key === ' ' || event.ctrlKey || event.metaKey || event.altKey)
    return false;
  if (ctx.terminal || ctx.textInput || ctx.overlay) return false;
  const target = event.target instanceof Element ? event.target : null;
  return !target?.closest(OWN_KEYS);
}

function contextAllows(context: ActionContext, ctx: KeyContext): boolean {
  switch (context) {
    case 'global':
      return true;
    case 'terminal':
      return ctx.terminal;
    case 'editor':
      return ctx.terminal && ctx.kind === 'editor';
    case 'no_text_field':
      return !ctx.textInput;
    case 'no_terminal':
      return !ctx.terminal;
    case 'page':
      return ctx.page && !ctx.textInput && !ctx.terminal;
    case 'external':
      return false;
  }
}

export class KeyManager {
  #opts: KeyManagerOptions;
  #platform: Platform;
  #compiled: Compiled | null = null;
  #armed = false;
  #hint = false;
  #armedCtx: KeyContext | null = null;
  #timer: unknown = null;
  #lastEscape = -Infinity;
  #listeners = new Set<(armed: boolean, hint: boolean) => void>();

  constructor(options: KeyManagerOptions = {}) {
    this.#opts = options;
    this.#platform = options.platform ?? currentPlatform();
  }

  get platform(): Platform {
    return this.#platform;
  }

  get prefixArmed(): boolean {
    return this.#armed;
  }

  get prefixHint(): boolean {
    return this.#hint;
  }

  onPrefixChange(listener: (armed: boolean, hint: boolean) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  prefixHints(onWork: boolean): { prefix: string; groups: { group: HintGroup; hints: PrefixHint[] }[] } {
    const compiled = this.#compile();
    const ctx = this.#armedCtx;
    const keyOf = (action: string): string | undefined => {
      for (const [key, b] of compiled.prefixKeys) {
        if (b.action !== action || key.startsWith('Arrow')) continue;
        if (!ctx || this.#runnable(b, ctx)) return key === 'Enter' ? '↵' : key;
      }
      return undefined;
    };
    const groups = HINT_GROUPS.filter((g) => g !== 'work' || onWork).map((group) => ({
      group,
      hints: HINT_TABLE[group].flatMap(({ actions, label }) => {
        const keys = actions.flatMap((a) => keyOf(a) ?? []);
        if (keys.length === 0) return [];
        const key = keys.length > 1 ? `${keys[0]}–${keys.at(-1)}` : keys[0]!;
        return [{ key, action: actions[0]!, label }];
      }),
    }));
    return { prefix: compiled.prefixText, groups: groups.filter((g) => g.hints.length > 0) };
  }

  refresh(): void {
    this.#compiled = null;
    this.#disarm();
  }

  start(target: EventTarget = window): () => void {
    const onKeyDown = (e: Event): void => {
      const event = e as KeyboardEvent;
      if (event.target instanceof Element && event.target.closest('[data-terminal], [data-key-capture]'))
        return;
      if (this.handleKeyDown(event) === 'pass' && this.#opts.keys?.()?.list_keys === false) {
        if (isListKey(event, this.#context(event))) event.stopPropagation();
      }
    };
    const onWheel = (e: Event): void => {
      const w = e as WheelEvent;
      if (w.ctrlKey || w.metaKey) w.preventDefault();
    };
    const onContextMenu = (e: Event): void => {
      const t = e.target instanceof Element ? e.target : null;
      if (t && (isEditable(t) || t.closest('.k-selectable'))) return;
      e.preventDefault();
    };
    target.addEventListener('keydown', onKeyDown, { capture: true });
    target.addEventListener('wheel', onWheel, { capture: true, passive: false });
    target.addEventListener('contextmenu', onContextMenu);
    return () => {
      target.removeEventListener('keydown', onKeyDown, { capture: true });
      target.removeEventListener('wheel', onWheel, { capture: true });
      target.removeEventListener('contextmenu', onContextMenu);
      this.#disarm();
    };
  }

  handleKeyDown(event: KeyboardEvent): KeyResult {
    if (event.type !== 'keydown' || event.isComposing || event.keyCode === 229) return 'pass';
    const compiled = this.#compile();

    if (this.#armed) return this.#handlePrefixKey(event, compiled);

    if (compiled.prefix && matchChord(compiled.prefix, event)) {
      this.#armedCtx = this.#context(event);
      this.#arm(compiled);
      return this.#consume(event);
    }

    if (this.#escapeTwice(event)) return this.#consume(event);
    if (this.#leaveField(event)) return this.#consume(event);

    const chord = chordFromEvent(event);
    if (!chord) return 'pass';
    const binding = compiled.chords.get(chordToString(chord));
    if (binding) {
      const ctx = this.#context(event);
      const off =
        binding.context === 'page' && this.#opts.keys?.()?.list_keys === false && isListKey(event, ctx);
      if (!off && this.#runnable(binding, ctx) && !this.#terminalKeeps(chord, ctx)) {
        if (
          event.repeat &&
          (binding.action === 'session.stop' ||
            binding.action === 'work.start' ||
            binding.action.startsWith('decision.choose.'))
        )
          return this.#consume(event);
        this.#run(binding);
        return this.#consume(event);
      }
    }
    if (this.#fieldEdit(event, chord)) return this.#consume(event);
    return this.#blockWebviewDefault(event, chord);
  }

  #context(event: KeyboardEvent): KeyContext {
    return (this.#opts.context ?? contextFromEvent)(event);
  }

  #escapeTwice(event: KeyboardEvent): boolean {
    const plain =
      event.key === 'Escape' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
    const ctx = plain ? this.#context(event) : null;
    const binding: Binding | null =
      ctx?.kind === 'tool' ? { action: 'tools.hide', context: 'terminal' } : null;
    const armed = binding !== null && this.#runnable(binding, ctx!);
    const now = Date.now();
    const twice = armed && now - this.#lastEscape <= ESCAPE_TWICE_MS;
    this.#lastEscape = armed && !twice ? now : -Infinity;
    if (!twice) return false;
    this.#run(binding!);
    return true;
  }

  #leaveField(event: KeyboardEvent): boolean {
    if (event.key !== 'Escape' || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
      return false;
    const ctx = this.#context(event);
    const page =
      ctx.textInput &&
      !ctx.overlay &&
      event.target instanceof Element &&
      !event.target.closest('[role="search"]')
        ? event.target.closest<HTMLElement>('[data-page]')
        : null;
    page?.focus({ preventScroll: true });
    return !!page;
  }

  #runnable(binding: Binding, ctx: KeyContext): boolean {
    if (ctx.overlay && !OVERLAY_ACTIONS.has(binding.action) && !this.#opts.overlayAllows?.(binding.action))
      return false;
    if (!contextAllows(binding.context, ctx)) return false;
    const has = this.#opts.hasAction;
    return has ? has(binding.action) : true;
  }

  #terminalKeeps(chord: Chord, ctx: KeyContext): boolean {
    return (
      ctx.terminal &&
      this.#platform === 'linux' &&
      this.#opts.keys?.()?.linux_terminal !== 'kelta_first' &&
      isReservedChord(chord, ['ctrl+<letter>'], 'linux')
    );
  }

  #fieldEdit(event: KeyboardEvent, chord: Chord): boolean {
    if (this.#platform !== 'linux' || !this.#context(event).textInput) return false;
    const command = FIELD_COMMANDS[macKeymap('linux') ? 'super' : 'ctrl_shift'][chordToString(chord)];
    if (!command) return false;
    if (command !== 'paste') {
      document.execCommand(command);
      return true;
    }
    const read = this.#opts.readClipboard;
    if (!read) return false;
    const field = event.target;
    read().then(
      (text) => {
        if (document.activeElement === field) document.execCommand('insertText', false, text);
      },
      (err: unknown) => this.#opts.onError?.(err, 'terminal.paste'),
    );
    return true;
  }

  #run(binding: Binding): void {
    const dispatch = this.#opts.dispatch;
    if (!dispatch) return;
    try {
      const result = dispatch(binding.action, binding.args);
      if (result instanceof Promise)
        result.catch((err: unknown) => this.#opts.onError?.(err, binding.action));
    } catch (err) {
      this.#opts.onError?.(err, binding.action);
    }
  }

  #consume(event: KeyboardEvent): KeyResult {
    event.preventDefault();
    event.stopPropagation();
    return 'consumed';
  }

  #handlePrefixKey(event: KeyboardEvent, compiled: Compiled): KeyResult {
    if (BARE_MODIFIER_KEYS.has(event.key)) return 'pass';
    const hint = this.#hint;
    this.#disarm();
    if (event.key === 'Escape' || (compiled.prefix && matchChord(compiled.prefix, event))) {
      return this.#consume(event);
    }
    const binding =
      this.#prefixBinding(event, compiled) ?? (hint && event.key === '?' ? KEY_LIST : undefined);
    if (binding) {
      const ctx = this.#context(event);
      if (this.#runnable(binding, ctx)) this.#run(binding);
    }
    return this.#consume(event);
  }

  #prefixBinding(event: KeyboardEvent, compiled: Compiled): Binding | undefined {
    const direct = compiled.prefixKeys.get(event.key);
    if (direct) return direct;
    if (event.shiftKey && /^[A-Z]$/.test(event.key)) {
      const lower = compiled.prefixKeys.get(event.key.toLowerCase());
      if (lower) return lower;
    }
    const digit = /^Digit([0-9])$/.exec(event.code);
    return digit ? compiled.prefixKeys.get(digit[1]!) : undefined;
  }

  #blockWebviewDefault(event: KeyboardEvent, chord: Chord): KeyResult {
    if (!isWebviewDefault(chord, this.#platform)) return 'pass';
    const ctx = this.#context(event);
    if (ctx.terminal && this.#platform === 'linux') return 'pass';
    return this.#consume(event);
  }

  #arm({ timeoutMs, hintMs }: Compiled): void {
    this.#clear();
    const set = this.#opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.#timer =
      hintMs > 0 && hintMs < timeoutMs
        ? set(() => {
            this.#timer = null;
            this.#setState(true, true);
          }, hintMs)
        : set(() => this.#disarm(), timeoutMs);
    this.#setState(true, false);
  }

  #disarm(): void {
    this.#clear();
    this.#setState(false, false);
  }

  #clear(): void {
    if (this.#timer !== null) {
      (this.#opts.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>)))(this.#timer);
      this.#timer = null;
    }
  }

  #setState(armed: boolean, hint: boolean): void {
    if (this.#armed === armed && this.#hint === hint) return;
    this.#armed = armed;
    this.#hint = hint;
    for (const l of [...this.#listeners]) l(armed, hint);
  }

  #compile(): Compiled {
    if (this.#compiled) return this.#compiled;
    const keys = this.#opts.keys?.() ?? null;
    const platform = this.#platform;
    const chords = new Map<string, Binding>();
    const twins: [Chord, Binding][] = [];
    const add = (text: string, binding: Binding, twin = true): void => {
      const chord = parseChord(text, platform);
      if (!chord) return;
      const key = chordToString(chord);
      if (!chords.has(key)) chords.set(key, binding);
      if (twin && !macKeymap(platform) && isReservedChord(chord, ['ctrl+<letter>'], 'linux'))
        twins.push([{ ...chord, shift: true }, binding]);
    };
    for (const meta of ACTIONS) {
      if (meta.context === 'external') continue;
      const overridden = !!keys?.bindings?.[meta.id];
      for (const text of effectiveChords(meta.id, keys, platform)) {
        add(text, { action: meta.id, context: meta.context }, overridden);
      }
    }
    for (const [id, list] of Object.entries(keys?.bindings ?? {})) {
      if (ACTIONS.some((a) => a.id === id)) continue;
      for (const text of list) add(text, { action: id, context: 'global' });
    }
    for (const extra of this.#opts.extraBindings?.() ?? []) {
      for (const text of extra.chords)
        add(text, { action: extra.action, context: 'global', args: extra.args });
    }
    for (const [chord, binding] of twins) {
      const key = chordToString(chord);
      if (!chords.has(key)) chords.set(key, binding);
    }

    const prefixText = keys?.prefix ?? DEFAULT_PREFIX;
    const prefix = prefixText === 'off' ? null : parseChord(prefixText, platform);
    const timeoutMs = Math.min(5000, Math.max(200, keys?.prefix_timeout_ms ?? DEFAULT_TIMEOUT_MS));
    const hintMs = Math.min(5000, Math.max(0, keys?.prefix_hint_ms ?? DEFAULT_HINT_MS));

    const prefixKeys = new Map<string, Binding>();
    for (const meta of ACTIONS) {
      if (meta.context === 'external') continue;
      const key = keys?.prefix_bindings?.[meta.id] ?? meta.prefix;
      const binding: Binding = {
        action: meta.id,
        context: meta.context === 'no_terminal' ? 'global' : meta.context,
      };
      if (key && !prefixKeys.has(key)) prefixKeys.set(key, binding);
      const arrow = ARROW_PREFIX_KEYS[meta.id];
      if (arrow) prefixKeys.set(arrow, binding);
    }
    for (const [id, key] of Object.entries(keys?.prefix_bindings ?? {})) {
      if (ACTIONS.some((a) => a.id === id)) continue;
      if (!prefixKeys.has(key)) prefixKeys.set(key, { action: id, context: 'global' });
    }

    this.#compiled = { chords, prefix, prefixText, timeoutMs, hintMs, prefixKeys };
    return this.#compiled;
  }
}

export function isWebviewDefault(chord: Chord, platform: Platform): boolean {
  const mod = platform === 'macos' ? chord.meta : chord.ctrl;
  if (chord.code === 'F5') return !chord.alt;
  if (!mod || chord.alt) return false;
  if (platform === 'linux' && chord.meta) return false;
  return (
    chord.code === 'KeyR' ||
    chord.code === 'KeyF' ||
    chord.code === 'Equal' ||
    chord.code === 'Minus' ||
    chord.code === 'Digit0' ||
    chord.code === 'NumpadAdd' ||
    chord.code === 'NumpadSubtract'
  );
}
