import type { WorkItemId } from '$lib/gen';

export const workUi = $state<{ menu: WorkItemId | null }>({ menu: null });

export const ACTIONS_EVENT = 'kelta:actions';

export function onActions(el: HTMLElement, open: () => boolean): { destroy: () => void } {
  return onActionsOf(ACTIONS_EVENT, el, open);
}

export const REFRESH_EVENT = 'kelta:refresh';

export function onRefresh(el: HTMLElement, refresh: () => void): { destroy: () => void } {
  return onActionsOf(REFRESH_EVENT, el, () => (refresh(), true));
}

export const STOP_EVENT = 'kelta:stop';

export function onStop(el: HTMLElement, stop: () => boolean): { destroy: () => void } {
  return onActionsOf(STOP_EVENT, el, stop);
}

function onActionsOf(name: string, el: HTMLElement, open: () => boolean): { destroy: () => void } {
  const on = (e: Event): void => {
    if (!open()) return;
    e.preventDefault();
    e.stopPropagation();
  };
  el.addEventListener(name, on);
  return { destroy: () => el.removeEventListener(name, on) };
}

export function askFocused(name: string): boolean {
  const ask = new Event(name, { bubbles: true, cancelable: true });
  document.activeElement?.dispatchEvent(ask);
  return ask.defaultPrevented;
}
