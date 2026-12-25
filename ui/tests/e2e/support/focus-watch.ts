declare global {
  interface Window {
    __focusLost: (loss: string) => Promise<void>;
    __focusSettled?: (timeout: number) => Promise<void>;
  }
}

interface Focused {
  element: Element;
  description: string;
  popIn: Element | null;
  disabled: boolean;
}

interface Loss {
  description: string;
  what: string;
  url: string;
  age: number;
}

export function watchFocusInPage(): void {
  if (window.__focusSettled !== undefined) {
    return;
  }
  const QUIET_FRAMES = 6;
  const POP_IN = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
  const ROLES: Partial<Record<string, string>> = {
    a: 'link',
    button: 'button',
    textarea: 'textbox',
    input: 'textbox',
    checkbox: 'checkbox',
    radio: 'radio',
  };

  let last: Focused | null = null;
  let pending: Loss | null = null;
  let quiet = 0;
  const nextFrame = window.requestAnimationFrame.bind(window);
  const later = window.setTimeout.bind(window);
  const waiting: (() => void)[] = [];
  const sent: Promise<void>[] = [];

  const text = (node: Element | null): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();

  function describe(element: Element): string {
    const tag = element.localName;
    const role =
      element.getAttribute('role') ??
      ROLES[element instanceof HTMLInputElement ? element.type : tag] ??
      ROLES[tag];
    const labelledBy = (element.getAttribute('aria-labelledby') ?? '')
      .split(' ')
      .map((id) => text(document.getElementById(id)))
      .join(' ')
      .trim();
    const labels =
      element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
        ? [...(element.labels ?? [])]
        : [];
    const name = [
      element.getAttribute('aria-label'),
      labelledBy,
      labels.map(text).join(' ').trim(),
      tag === 'textarea' ? '' : text(element),
      element.getAttribute('title'),
      element.getAttribute('placeholder'),
    ].find((candidate) => candidate !== null && candidate !== '');
    return name ? `${role ?? tag} "${name.slice(0, 80)}"` : [tag, ...element.classList].join('.');
  }

  function report({ description, what, url }: Loss): void {
    pending = null;
    sent.push(window.__focusLost(`${description} ${what} on ${url}`));
  }

  function sample(): void {
    const active = document.activeElement;
    if (active !== null && active !== document.body && active !== document.documentElement) {
      pending = null;
      const disabled = active.matches(':disabled');
      if (last?.element !== active || !disabled) {
        last = { element: active, description: describe(active), popIn: active.closest(POP_IN), disabled };
      }
      return;
    }
    if (last === null) {
      return;
    }
    const { element, description, popIn, disabled } = last;
    last = null;
    let what: string | null = null;
    if (popIn?.isConnected === false) {
      what = 'lost it when its pop-in closed';
    } else if (!element.isConnected) {
      what = 'was removed';
    } else if (disabled || element.matches(':disabled')) {
      what = 'was disabled';
    }
    if (what !== null) {
      pending = { description, what, url: location.href, age: 0 };
    }
  }

  function landedOutOfSight({ target }: Event): void {
    if (!(target instanceof Element) || target.getAttribute('tabindex') !== '-1') {
      return;
    }
    const { width, height } = target.getBoundingClientRect();
    if (width > 1 && height > 1 && target.checkVisibility({ visibilityProperty: true })) {
      return;
    }
    sent.push(
      window.__focusLost(
        `${describe(target)} got focus while out of the Tab order and invisible on ${location.href}`,
      ),
    );
  }

  const animating = (): boolean =>
    document.querySelector('.k-spinner') !== null ||
    document
      .getAnimations()
      .some(
        (animation) =>
          animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime),
      );

  function tick(): void {
    sample();
    quiet = animating() ? 0 : quiet + 1;
    if (pending !== null) {
      pending.age += 1;
    }
    if (quiet >= QUIET_FRAMES) {
      if (pending !== null) {
        report(pending);
      }
      for (const resolve of waiting.splice(0)) {
        resolve();
      }
    }
    nextFrame(tick);
  }

  function leave(): void {
    last = null;
    pending = null;
  }

  function userActs(event: Event): void {
    if (!event.isTrusted) {
      return;
    }
    sample();
    if (pending !== null && pending.what !== 'was disabled' && pending.age >= 2 && !animating()) {
      report(pending);
    }
  }

  new MutationObserver(() => {
    quiet = 0;
    if (last?.element.matches(':disabled') === true) {
      last.disabled = true;
    }
    sample();
  }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  document.addEventListener('focusin', sample, true);
  document.addEventListener('focusin', landedOutOfSight, true);
  window.addEventListener('keydown', userActs, true);
  window.addEventListener('pointerdown', userActs, true);
  window.addEventListener('pagehide', leave);
  window.addEventListener('beforeunload', leave);
  nextFrame(tick);

  window.__focusSettled = async (timeout) => {
    quiet = 0;
    await new Promise<void>((resolve) => {
      const timer = later(() => {
        sample();
        if (pending !== null) {
          report(pending);
        }
        resolve();
      }, timeout);
      waiting.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    await Promise.all(sent.splice(0));
  };
}
