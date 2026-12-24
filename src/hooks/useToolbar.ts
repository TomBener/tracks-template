import {
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
  useLayoutEffect,
  useRef,
} from 'react';

// Chrome and Edge 150+ move the focus along a toolbar themselves
// (focusgroup); other browsers get the same behaviour from the handlers
// below.
const native =
  typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype;

const itemsOf = (bar: HTMLElement) =>
  Array.from(bar.querySelectorAll<HTMLElement>('button:not([disabled])'));

interface IToolbarOptions {
  // the buttons are stacked: up and down arrows move between them
  vertical?: boolean;
  // one button is pressed at a time (a year, a sort): the Tab key lands on
  // it, wherever the focus was last
  selection?: boolean;
}

/**
 * A row of buttons with role="toolbar" is one stop for the Tab key; the
 * arrow keys move between its buttons, round from the last to the first,
 * and Home / End go to the ends. Spread the result on the element with
 * role="toolbar", which has `ref` on it too.
 */
const useToolbar = <T extends HTMLElement>(
  ref: RefObject<T | null>,
  { vertical = false, selection = false }: IToolbarOptions = {}
) => {
  // the button the Tab key comes back to, without a pressed one
  const last = useRef<HTMLElement | null>(null);

  // Which button the Tab key lands on: the one with the focus; else the
  // pressed one; else the one last focused, or the first.
  const place = (bar: HTMLElement, focused?: HTMLElement) => {
    const items = itemsOf(bar);
    const pressed = selection
      ? items.find((el) => el.getAttribute('aria-pressed') === 'true')
      : undefined;
    if (native) {
      items.forEach((el) =>
        el.toggleAttribute('focusgroupstart', el === pressed)
      );
      return;
    }
    if (focused && items.includes(focused)) last.current = focused;
    const start =
      (focused && items.includes(focused) ? focused : undefined) ??
      pressed ??
      (last.current && items.includes(last.current) ? last.current : items[0]);
    items.forEach((el) => {
      el.tabIndex = el === start ? 0 : -1;
    });
  };

  // after each render, as the buttons may have changed
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    const focused = document.activeElement;
    place(bar, focused instanceof HTMLElement ? focused : undefined);
  });

  const onFocus = (event: FocusEvent<T>) => {
    if (!native && ref.current) {
      place(ref.current, event.target as HTMLElement);
    }
  };

  // the focus leaves the toolbar: the Tab key comes back to the pressed one
  const onBlur = (event: FocusEvent<T>) => {
    const bar = ref.current;
    if (native || !bar || bar.contains(event.relatedTarget as Node | null)) {
      return;
    }
    place(bar);
  };

  const onKeyDown = (event: KeyboardEvent<T>) => {
    const bar = ref.current;
    if (native || !bar || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    const items = itemsOf(bar);
    const at = items.indexOf(event.target as HTMLElement);
    if (at < 0) return;
    const rtl = getComputedStyle(bar).direction === 'rtl';
    const steps: Record<string, number> = vertical
      ? { ArrowDown: 1, ArrowUp: -1 }
      : { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 };
    let next: number;
    if (event.key in steps) {
      next = (at + steps[event.key] + items.length) % items.length;
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    items[next].focus();
  };

  return {
    focusgroup: [
      'toolbar wrap',
      vertical ? 'block' : '',
      selection ? 'nomemory' : '',
    ]
      .filter(Boolean)
      .join(' '),
    'aria-orientation': vertical ? ('vertical' as const) : undefined,
    onFocus,
    onBlur,
    onKeyDown,
  };
};

export default useToolbar;
