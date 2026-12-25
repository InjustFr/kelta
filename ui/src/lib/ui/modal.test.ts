import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';

import Menu from './Menu.svelte';
import { focusModal, keepFocus, modalKeydown } from './modal';
import ModalHarness from './ModalHarness.test.svelte';

describe.each(['dialog', 'sheet'] as const)('%s keyboard', (kind) => {
  function mount() {
    const onsubmit = vi.fn();
    const onclose = vi.fn();
    render(ModalHarness, { props: { kind, onsubmit, onclose } });
    return { onsubmit, onclose, modal: screen.getByRole('dialog', { name: 'Ship' }) };
  }

  it('focuses the main input, Space toggles, ⌘↵ submits, Esc cancels', async () => {
    const { onsubmit, onclose, modal } = mount();
    expect(document.activeElement).toBe(screen.getByLabelText('Title'));
    const draft = screen.getByRole('switch', { name: 'Draft' });
    // Space toggles natively: switches are focusable checkbox inputs (jsdom has no key activation).
    expect(draft).toBeInstanceOf(HTMLInputElement);
    expect((draft as HTMLInputElement).type).toBe('checkbox');
    draft.focus();
    await fireEvent.click(draft);
    await fireEvent.keyDown(draft, { key: 'Enter', metaKey: true });
    expect(onsubmit).toHaveBeenCalledWith(true);
    await fireEvent.keyDown(modal, { key: 'Enter', ctrlKey: true });
    expect(onsubmit).toHaveBeenCalledTimes(2);
    await fireEvent.keyDown(modal, { key: 'Escape' });
    expect(onclose).toHaveBeenCalledOnce();
  });

  it('keeps Tab and ⇧Tab inside', async () => {
    const { modal } = mount();
    const ship = screen.getByRole('button', { name: 'Ship' });
    ship.focus();
    await fireEvent.keyDown(ship, { key: 'Tab' });
    expect(modal.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(screen.getByRole('button', { name: 'outside' }));
    const first = document.activeElement as HTMLElement;
    await fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(ship);
  });

  const observed = () => new Promise((r) => setTimeout(r));

  it.each([
    ['removed', (b: HTMLElement) => b.remove()],
    ['disabled', (b: HTMLElement) => b.setAttribute('disabled', '')],
    [
      'disabled after the browser dropped focus to body',
      (b: HTMLElement) => {
        b.blur();
        b.setAttribute('disabled', '');
      },
    ],
  ])('Esc still closes after the focused button is %s', async (_, goAway) => {
    const { onclose, modal } = mount();
    const ship = screen.getByRole('button', { name: 'Ship' });
    ship.focus();
    goAway(ship);
    await observed();
    expect(document.activeElement).toBe(modal);
    await fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onclose).toHaveBeenCalledOnce();
  });

  it('leaves focus that moved outside on purpose', async () => {
    mount();
    const ship = screen.getByRole('button', { name: 'Ship' });
    const outside = screen.getByRole('button', { name: 'outside' });
    ship.focus();
    outside.focus();
    ship.remove();
    await observed();
    expect(document.activeElement).toBe(outside);
  });

  it('stacked: Esc closes only the top one, and closing it lands in the one below', async () => {
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    const lowerClose = vi.fn();
    const topClose = vi.fn();
    const lower = render(ModalHarness, { props: { kind, onsubmit: vi.fn(), onclose: lowerClose } });
    const below = screen.getByRole('dialog');
    const ship = screen.getByRole('button', { name: 'Ship' });
    ship.focus();
    const upper = render(ModalHarness, { props: { kind, onsubmit: vi.fn(), onclose: topClose } });
    const top = screen.getAllByRole('dialog')[1]!;
    const topShip = screen.getAllByRole('button', { name: 'Ship' })[1]!;
    topShip.focus();
    ship.remove();
    topShip.remove();
    await observed();
    expect(document.activeElement).toBe(top);
    await fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(topClose).toHaveBeenCalledOnce();
    expect(lowerClose).not.toHaveBeenCalled();
    upper.unmount();
    expect(document.activeElement).toBe(below);
    lower.unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('a form that handles ⌘↵ itself is not submitted twice', async () => {
    const { onsubmit, modal } = mount();
    const ev = new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true, cancelable: true });
    ev.preventDefault();
    modal.dispatchEvent(ev);
    expect(onsubmit).not.toHaveBeenCalled();
  });
});

it.each([
  ['removed', (b: HTMLElement) => b.remove()],
  ['disabled', (b: HTMLElement) => b.setAttribute('disabled', '')],
])('nested: a %s button of the inner modal keeps the focus in the inner one', async (_, goAway) => {
  const outer = document.createElement('div');
  outer.innerHTML = '<div aria-modal="true" tabindex="-1"><button>Move</button></div>';
  outer.setAttribute('aria-modal', 'true');
  outer.tabIndex = -1;
  document.body.append(outer);
  const inner = outer.querySelector<HTMLElement>('[aria-modal="true"]')!;
  const move = inner.querySelector('button')!;
  const closeOuter = focusModal(outer);
  const closeInner = focusModal(inner);
  move.focus();
  goAway(move);
  await new Promise((r) => setTimeout(r));
  expect(document.activeElement).toBe(inner);
  closeInner();
  closeOuter();
  outer.remove();
});

it('⌘↵ and first focus skip a danger-only footer', () => {
  const el = document.createElement('div');
  el.tabIndex = -1;
  el.innerHTML =
    '<footer><button class="k-button ghost">Cancel</button><button class="k-button danger">Force remove</button></footer>';
  document.body.append(el);
  const force = el.querySelector<HTMLButtonElement>('.danger')!;
  const click = vi.fn();
  force.addEventListener('click', click);
  focusModal(el);
  expect(document.activeElement).toBe(el);
  const ev = new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, cancelable: true });
  modalKeydown(ev, el, () => {});
  expect(click).not.toHaveBeenCalled();
  expect(ev.defaultPrevented).toBe(false);
  el.remove();
});

describe('keepFocus on a page', () => {
  function page(html: string) {
    const el = document.createElement('div');
    el.innerHTML = html;
    document.body.append(el);
    return el;
  }

  it.each([
    ['removed', (b: HTMLElement) => b.remove()],
    ['removed with its row', (b: HTMLElement) => b.parentElement!.remove()],
    ['disabled', (b: HTMLElement) => b.setAttribute('disabled', '')],
  ])('the page keeps its keys when the focused button is %s', async (_, goAway) => {
    const el = page('<section tabindex="-1"><p><button>Retry</button></p></section>');
    const letGo = keepFocus(document.body);
    const retry = el.querySelector('button')!;
    retry.focus();
    goAway(retry);
    await new Promise((r) => setTimeout(r));
    expect(document.activeElement).toBe(el.querySelector('section'));
    letGo();
    el.remove();
  });

  it('leaves a closed terminal to the pane focus', async () => {
    const el = page('<section tabindex="-1"><div data-terminal><textarea></textarea></div></section>');
    const letGo = keepFocus(document.body);
    el.querySelector('textarea')!.focus();
    el.querySelector('[data-terminal]')!.remove();
    await new Promise((r) => setTimeout(r));
    expect(document.activeElement).toBe(document.body);
    letGo();
    el.remove();
  });
});

it('a closed menu gives the focus back to where it was opened', () => {
  const opener = document.body.appendChild(document.createElement('button'));
  opener.focus();
  const menu = render(Menu, { props: { items: [], x: 0, y: 0, onselect: vi.fn(), onclose: vi.fn() } });
  expect(document.activeElement).toBe(screen.getByRole('menu'));
  menu.unmount();
  expect(document.activeElement).toBe(opener);
  opener.remove();
});
