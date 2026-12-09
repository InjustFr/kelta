// Confirmation dialogs (destructive actions only, ARCHITECTURE §12.2). `confirms.ask()` resolves
// with the id of the chosen action, or null when dismissed. The shell renders the current request.

export interface ConfirmAction {
  id: string;
  label: string;
  variant?: 'primary' | 'secondary' | 'danger';
}

export interface ConfirmRequest {
  title: string;
  body: string;
  /** Extra lines (file names, session names…). */
  details?: string[];
  actions: ConfirmAction[];
  tone?: 'default' | 'danger';
  /** Label of a checkbox under the body ("Don't ask again"); read it with `askChecked`. */
  checkbox?: string;
}

export interface ConfirmAnswer {
  id: string | null;
  checked: boolean;
}

interface Pending extends ConfirmRequest {
  resolve: (answer: ConfirmAnswer) => void;
}

export class ConfirmStore {
  current = $state<Pending | null>(null);
  /** The current request's checkbox; every request starts unchecked. */
  checked = $state(false);
  #queue: Pending[] = [];

  async ask(request: ConfirmRequest): Promise<string | null> {
    return (await this.askChecked(request)).id;
  }

  askChecked(request: ConfirmRequest): Promise<ConfirmAnswer> {
    return new Promise((resolve) => {
      const pending: Pending = { ...request, resolve };
      if (this.current) this.#queue.push(pending);
      else this.current = pending;
    });
  }

  answer(id: string | null): void {
    const cur = this.current;
    if (!cur) return;
    const checked = this.checked;
    this.checked = false;
    this.current = this.#queue.shift() ?? null;
    cur.resolve({ id, checked });
  }
}

export const confirms = new ConfirmStore();

export interface PromptRequest {
  title: string;
  label: string;
  value?: string;
  confirmLabel?: string;
  /** `password` masks the input (passphrases). */
  type?: 'text' | 'password';
}

interface PendingPrompt extends PromptRequest {
  resolve: (value: string | null) => void;
}

/** Single-line text prompt (rename). WebKit blocks `window.prompt`, so the shell renders its own. */
export class PromptStore {
  current = $state<PendingPrompt | null>(null);

  ask(request: PromptRequest): Promise<string | null> {
    return new Promise((resolve) => {
      this.current?.resolve(null);
      this.current = { ...request, resolve };
    });
  }

  answer(value: string | null): void {
    const cur = this.current;
    if (!cur) return;
    this.current = null;
    cur.resolve(value);
  }
}

export const prompts = new PromptStore();

/** Inline confirm (#661), no modal: a destructive key arms the row or button `id`, which shows its question in place; the same key again confirms, Esc keeps. */
export class InlineConfirmStore {
  pending = $state<string | null>(null);

  /** True on the second press for the same id; the first press (or one on another id) arms it. */
  press(id: string): boolean {
    const again = this.pending === id;
    this.pending = again ? null : id;
    return again;
  }

  cancel(): void {
    this.pending = null;
  }
}

export const inlineConfirm = new InlineConfirmStore();
