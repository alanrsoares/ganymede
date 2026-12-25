import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "~/drydock/env";

/** A number that runs up to `value`, so a gain is seen and not only read. */
export const useCountUp = (value: number, from = value): number => {
  const [shown, setShown] = useState(from);
  const at = useRef(from);
  useEffect(() => {
    if (value < at.current || prefersReducedMotion()) {
      at.current = value;
      setShown(value);
      return;
    }
    let raf = 0;
    const step = () => {
      const gap = value - at.current;
      if (gap <= 0) return;
      at.current += Math.max(1, Math.ceil(gap * 0.14));
      if (at.current > value) at.current = value;
      setShown(at.current);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return shown;
};
