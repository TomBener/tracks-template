import { memo, useEffect, useRef, useState } from 'react';

// as long as the change of a year takes to settle elsewhere on the page
const DURATION = 400;

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * A number that runs from its old value to a new one, easing out, when it
 * changes (another year, another sport), and is written by `format` at
 * every frame. Only this component renders at every frame, not the page
 * around it. With reduced motion, the new value at once.
 */
const CountUp = ({
  value,
  format,
}: {
  value: number;
  format: (_value: number) => string;
}) => {
  const [shown, setShown] = useState(value);
  const shownRef = useRef(value);
  useEffect(() => {
    const from = shownRef.current;
    if (from === value || reducedMotion()) {
      shownRef.current = value;
      setShown(value);
      return;
    }
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const progress = Math.min(1, (now - start) / DURATION);
      const eased = 1 - (1 - progress) ** 3;
      shownRef.current = from + (value - from) * eased;
      setShown(shownRef.current);
      if (progress < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{format(shown)}</>;
};

export default memo(CountUp);
