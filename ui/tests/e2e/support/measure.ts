export interface LayoutFault {
  kind: string;
  element: string;
  text: string;
  detail: string;
  count: number;
}

interface Item {
  element: Element;
  text: string;
  rects: DOMRect[];
  control: boolean;
  scroller: Element | null;
  layer: Element | null;
}

export function measureLayout(): LayoutFault[] {
  const root = document.documentElement;
  const screen = root.clientWidth;
  const faults = new Map<string, LayoutFault>();
  const styles = new Map<Element, CSSStyleDeclaration>();
  const styleOf = (element: Element): CSSStyleDeclaration => {
    const style = styles.get(element) ?? getComputedStyle(element);
    styles.set(element, style);
    return style;
  };
  const px = (length: number): string => String(Math.round(length));
  const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim();
  const shown = (element: Element): boolean =>
    element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const classed = (element: Element): string =>
    [element.tagName.toLowerCase(), ...[...element.classList].slice(0, 1)].join('.');
  const name = (element: Element): string => {
    if (element.classList.length > 0) return classed(element);
    const owner = element.parentElement?.closest('[class]');
    return owner ? `${classed(owner)} ${classed(element)}` : classed(element);
  };
  const report = (kind: string, element: Element, text: string, detail: string): void => {
    const key = `${kind} ${name(element)}`;
    const known = faults.get(key);
    if (known) known.count += 1;
    else faults.set(key, { kind, element: name(element), text: tidy(text).slice(0, 60), detail, count: 1 });
  };
  const forScreenReadersOnly = (element: Element): boolean => {
    for (let box: Element | null = element; box && box !== document.body; box = box.parentElement) {
      const style = styleOf(box);
      if (style.clipPath.startsWith('inset(50%')) return true;
      if (
        style.overflow !== 'visible' &&
        box instanceof HTMLElement &&
        box.offsetWidth <= 1 &&
        box.offsetHeight <= 1
      )
        return true;
    }
    return false;
  };
  const paintsABox = (element: Element, style: CSSStyleDeclaration): boolean =>
    element.tagName === 'TD' ||
    element.tagName === 'TH' ||
    parseFloat(style.borderLeftWidth) > 0 ||
    parseFloat(style.borderRightWidth) > 0 ||
    !['rgba(0, 0, 0, 0)', 'transparent'].includes(style.backgroundColor);

  const dialogs = [...document.querySelectorAll('[role=dialog], [role=alertdialog]')].filter(shown);
  const roots = dialogs.length
    ? dialogs.filter((dialog) => !dialogs.some((other) => other !== dialog && other.contains(dialog)))
    : [document.body];

  if (!dialogs.length && root.scrollWidth > screen + 1)
    report('wide', root, '', `${px(root.scrollWidth - screen)}px wider than the screen`);

  const placeOf = (element: Element): Pick<Item, 'scroller' | 'layer'> => {
    let scroller: Element | null = null;
    let layer: Element | null = null;
    for (let box: Element | null = element; box && box !== document.body; box = box.parentElement) {
      const style = styleOf(box);
      if (!scroller && /auto|scroll/.test(`${style.overflowX} ${style.overflowY}`)) scroller = box;
      if (!layer && ['absolute', 'fixed', 'sticky'].includes(style.position)) layer = box;
    }
    return { scroller, layer };
  };

  const inspect = (element: Element, text: string, rects: DOMRect[]): DOMRect[] => {
    let visible = rects;
    let escaping: Element | null = null;
    let reported = false;
    let absolute = false;
    let nearest = true;
    let spill: string | null = null;
    const once = (kind: string, detail: string): void => {
      if (!reported) report(kind, element, text, detail);
      reported = true;
    };
    for (let box: Element | null = element; box && box !== document.body; box = box.parentElement) {
      const style = styleOf(box);
      if (style.display === 'contents') continue;
      const frame = box.getBoundingClientRect();
      const contains = !escaping || style.position !== 'static' || style.transform !== 'none';
      const clipsX = contains && style.display !== 'inline' && style.overflowX !== 'visible';
      const clipsY = contains && style.display !== 'inline' && style.overflowY !== 'visible';
      if (/auto|scroll/.test(`${style.overflowX} ${style.overflowY}`) && (clipsX || clipsY)) break;
      if (clipsX || clipsY) {
        if ((clipsX && frame.width <= 1) || (clipsY && frame.height <= 1)) return [];
        if (clipsY && visible.every((rect) => rect.top >= frame.bottom - 1)) return [];
        const cutX =
          clipsX && visible.some((rect) => rect.right > frame.right + 1 || rect.left < frame.left - 1);
        const cutY =
          clipsY &&
          visible.some(
            (rect) =>
              rect.bottom > frame.bottom + rect.height * 0.3 || rect.top < frame.top - rect.height * 0.3,
          );
        if (cutX || cutY) {
          const clamped =
            (style.textOverflow === 'ellipsis' && !/flex|grid/.test(style.display)) ||
            style.webkitLineClamp !== 'none';
          const first = visible[0] ?? frame;
          const readable = Math.min(first.right, frame.right) - Math.max(first.left, frame.left);
          if (!clamped)
            once(
              'cut',
              `${px(Math.max(...visible.map((rect) => rect.right)) - frame.right)}px past the box that hides it`,
            );
          else if (tidy(box.textContent).startsWith(tidy(text)) && readable < Math.min(24, first.width))
            once('collapsed', `only ${px(Math.max(0, readable))}px of it show`);
          reported = true;
        }
        visible = visible
          .map(
            (rect) =>
              new DOMRect(
                clipsX ? Math.max(rect.left, frame.left) : rect.left,
                clipsY ? Math.max(rect.top, frame.top) : rect.top,
                clipsX
                  ? Math.max(0, Math.min(rect.right, frame.right) - Math.max(rect.left, frame.left))
                  : rect.width,
                clipsY
                  ? Math.max(0, Math.min(rect.bottom, frame.bottom) - Math.max(rect.top, frame.top))
                  : rect.height,
              ),
          )
          .filter((rect) => rect.width > 0.5 && rect.height > 0.5);
        if (!visible.length) break;
      }
      if (!absolute && !spill && style.display !== 'inline' && (nearest || paintsABox(box, style))) {
        const right = Math.max(...visible.map((rect) => rect.right - frame.right));
        const left = Math.max(...visible.map((rect) => frame.left - rect.left));
        const below = nearest && visible.some((rect) => rect.bottom > frame.bottom + rect.height * 0.5);
        if (right > 1.5 || left > 1.5 || below) {
          spill = below ? `runs below ${name(box)}` : `${px(Math.max(right, left))}px out of ${name(box)}`;
        }
      }
      if (style.display !== 'inline') nearest = false;
      if (style.position === 'fixed') break;
      if (style.position === 'absolute') {
        escaping = box;
        absolute = true;
      } else if (contains) escaping = null;
    }
    if (spill) once('spills', spill);
    return visible;
  };

  const items: Item[] = [];
  for (const start of roots) {
    const walker = document.createTreeWalker(start, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const element = node.parentElement;
      const text = (node.textContent ?? '').trim();
      if (
        element === null ||
        !text ||
        element.matches('details:not([open])') ||
        element.closest('option, script, style, noscript, [data-terminal], .xterm, [data-testid="toasts"]') ||
        !shown(element) ||
        forScreenReadersOnly(element)
      )
        continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 0.5 && rect.height > 0.5);
      if (
        !rects.length ||
        rects.every((rect) => rect.right + window.scrollX <= 0 || rect.bottom + window.scrollY <= 0)
      )
        continue;
      const lines = rects.reduce<number[]>(
        (tops, rect) =>
          tops.some((top) => Math.abs(top - rect.top) < rect.height / 2) ? tops : [...tops, rect.top],
        [],
      ).length;
      if (lines >= 3 && text.length / lines < 5)
        report('collapsed', element, text, `${px(text.length)} characters run down ${px(lines)} lines`);
      const visible = inspect(element, text, rects);
      if (visible.length)
        items.push({ element, text: tidy(text), rects: visible, control: false, ...placeOf(element) });
    }
    for (const element of start.querySelectorAll(
      'input, select, textarea, button, [role=checkbox], [role=switch]',
    )) {
      const box = element.getBoundingClientRect();
      if (box.width < 2 || box.height < 2 || !shown(element) || forScreenReadersOnly(element)) continue;
      items.push({
        element,
        text: tidy(element.getAttribute('aria-label') ?? element.textContent),
        rects: [box],
        control: true,
        ...placeOf(element),
      });
    }
  }

  const over = (a: Item, b: Item): boolean =>
    a.rects.some((one) =>
      b.rects.some(
        (other) =>
          Math.min(one.right, other.right) - Math.max(one.left, other.left) > 1.5 &&
          Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) >
            Math.min(one.height, other.height) / 2,
      ),
    );
  items.forEach((item, index) => {
    if (item.control) return;
    items.forEach((other, position) => {
      if (
        (!other.control && position <= index) ||
        other.scroller !== item.scroller ||
        other.layer !== item.layer
      )
        return;
      if (other.control && (other.element.contains(item.element) || item.element.contains(other.element)))
        return;
      if (over(item, other))
        report(
          'overlap',
          item.element,
          item.text,
          `runs over ${name(other.element)} « ${other.text.slice(0, 30)} »`,
        );
    });
  });

  for (const element of roots.flatMap((start) => [
    ...start.querySelectorAll('button, a[href], input, select, textarea, h1, h2'),
  ])) {
    const box = element.getBoundingClientRect();
    if (
      box.width < 2 ||
      box.height < 2 ||
      box.right + window.scrollX < 0 ||
      box.bottom + window.scrollY < 0 ||
      !shown(element)
    )
      continue;
    let left = 0;
    let right = screen;
    let scrolls = faults.has(`cut ${name(element)}`) || faults.has(`spills ${name(element)}`);
    for (
      let parent = element.parentElement;
      parent && parent !== document.body;
      parent = parent.parentElement
    ) {
      const { overflowX, textOverflow } = styleOf(parent);
      if (overflowX === 'visible') continue;
      if (overflowX === 'auto' || overflowX === 'scroll' || textOverflow === 'ellipsis') {
        scrolls = true;
        break;
      }
      const frame = parent.getBoundingClientRect();
      if (frame.width < 2) scrolls = true;
      left = Math.max(left, frame.left);
      right = Math.min(right, frame.right);
    }
    if (!scrolls && (box.right > right + 1 || box.left < left - 1))
      report(
        'cut',
        element,
        (element.textContent || element.getAttribute('aria-label')) ?? '',
        `${px(box.left)}-${px(box.right)} in ${px(left)}-${px(right)}`,
      );
  }

  for (const scroller of roots.flatMap((start) => [start, ...start.querySelectorAll('*')])) {
    if (
      scroller.matches('input, textarea, select') ||
      !/auto|scroll/.test(styleOf(scroller).overflowX) ||
      scroller.scrollWidth <= scroller.clientWidth + 1 ||
      !shown(scroller)
    )
      continue;
    const forbidden = scroller.querySelector(':scope > table') === null ? dialogs.length > 0 : screen >= 1280;
    if (forbidden)
      report(
        'sideways',
        scroller,
        scroller.textContent,
        `needs ${px(scroller.scrollWidth)}px, has ${px(scroller.clientWidth)}px`,
      );
  }

  return [...faults.values()];
}
