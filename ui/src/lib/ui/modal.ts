const FOCUSABLE = 'button, input, textarea, select, [tabindex="0"]';
const MAIN = [
  '[autofocus]',
  'input:not(:disabled), textarea:not(:disabled), select:not(:disabled)',
  'footer .k-button.primary:not(:disabled)',
];

const focusLost = (): boolean => document.activeElement === null || document.activeElement === document.body;

function holdersOf(el: Element | null): HTMLElement[] {
  const holders: HTMLElement[] = [];
  for (let p = el?.parentElement; p; p = p.parentElement) if (p.hasAttribute('tabindex')) holders.push(p);
  return holders;
}

const focusFirst = (holders: HTMLElement[]): void =>
  holders.find((h) => h.isConnected)?.focus({ preventScroll: true });

export function keepFocus(el: HTMLElement): () => void {
  let held: HTMLElement | null = null;
  let holders: HTMLElement[] = [];
  const hold = (e: FocusEvent): void => {
    const target = e.target as HTMLElement;
    held = target.closest('[data-terminal]') ? null : target;
    holders = holdersOf(held);
  };
  const observer = new MutationObserver(() => {
    if (!held || (held.isConnected && !held.matches(':disabled'))) return;
    if (focusLost() || document.activeElement === held) focusFirst(holders);
  });
  document.addEventListener('focusin', hold);
  observer.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled'] });
  return () => {
    observer.disconnect();
    document.removeEventListener('focusin', hold);
  };
}

export function returnFocus(el: HTMLElement): () => void {
  const previous = document.activeElement;
  const holders = holdersOf(previous);
  return () => {
    if (!focusLost() && !el.contains(document.activeElement)) return;
    if (!(previous instanceof HTMLElement)) return;
    if (previous.isConnected && !previous.matches(':disabled')) previous.focus();
    else focusFirst(holders);
  };
}

export function focusModal(el: HTMLElement): () => void {
  const giveBack = returnFocus(el);
  const letGo = keepFocus(el);
  const main = MAIN.map((s) => el.querySelector<HTMLElement>(s)).find((x) => x !== null);
  (main ?? el).focus();
  return () => {
    letGo();
    giveBack();
  };
}

export function modalKeydown(e: KeyboardEvent, el: HTMLElement | undefined, onclose: () => void): void {
  if (e.key === 'Escape') {
    e.stopPropagation();
    onclose();
    return;
  }
  if (!el) return;
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.defaultPrevented) {
    const primary = el.querySelector<HTMLButtonElement>('footer .k-button.primary:not(:disabled)');
    if (primary) {
      e.preventDefault();
      e.stopPropagation();
      primary.click();
    }
    return;
  }
  if (e.key !== 'Tab') return;
  const focusables = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (f) => !f.hasAttribute('disabled'),
  );
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (!first || !last) return;
  if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}
