const FOCUSABLE = 'button, input, textarea, select, [tabindex="0"]';
const MAIN = [
  '[autofocus]',
  'input:not(:disabled), textarea:not(:disabled), select:not(:disabled)',
  'footer .k-button.primary:not(:disabled)',
];

export function focusModal(el: HTMLElement): () => void {
  const previous = document.activeElement;
  const below = previous?.closest<HTMLElement>('[aria-modal="true"]');
  let held: HTMLElement | undefined;
  const hold = (e: FocusEvent): void => {
    const target = e.target as HTMLElement;
    held = target.closest('[aria-modal="true"]') === el ? target : undefined;
  };
  const observer = new MutationObserver(() => {
    if (!held || (held.isConnected && !held.matches(':disabled'))) return;
    const now = document.activeElement;
    if (now === null || now === document.body || now === held) el.focus();
  });
  document.addEventListener('focusin', hold);
  observer.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled'] });
  const main = MAIN.map((s) => el.querySelector<HTMLElement>(s)).find((x) => x !== null);
  (main ?? el).focus();
  return () => {
    observer.disconnect();
    document.removeEventListener('focusin', hold);
    const now = document.activeElement;
    const lost = now === null || now === document.body || el.contains(now);
    if (!lost || !(previous instanceof HTMLElement)) return;
    if (previous.isConnected && !previous.matches(':disabled')) previous.focus();
    else if (below?.isConnected) below.focus();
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
