"use client";

import { useEffect, useRef } from "react";
import { animate, useInView, useMotionValue, useReducedMotion } from "framer-motion";

type AnimatedNumberProps = {
  value: number;
  /** Свой формат (валюта, проценты). По умолчанию — целое с пробелами по-русски: 12 480. */
  format?: (n: number) => string;
  /** Секунды. */
  duration?: number;
  className?: string;
};

const defaultFormat = (n: number) => Math.round(n).toLocaleString("ru-RU");

/**
 * Цифра, которая «докручивается» до значения: при первом появлении на экране — от нуля,
 * при обновлении — от прошлого значения. Пишем текст прямо в DOM, без ре-рендеров React на каждом кадре.
 */
export function AnimatedNumber({ value, format = defaultFormat, duration = 1.1, className }: AnimatedNumberProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "0px 0px -10% 0px" });
  const reduceMotion = useReducedMotion();
  const motionValue = useMotionValue(0);
  const formatRef = useRef(format);
  formatRef.current = format;

  useEffect(() => {
    const unsubscribe = motionValue.on("change", (v) => {
      if (ref.current) ref.current.textContent = formatRef.current(v);
    });
    return unsubscribe;
  }, [motionValue]);

  useEffect(() => {
    if (!inView) return;
    if (reduceMotion) {
      motionValue.set(value);
      return;
    }
    const controls = animate(motionValue, value, { duration, ease: [0.16, 1, 0.3, 1] });
    return () => controls.stop();
  }, [inView, value, duration, reduceMotion, motionValue]);

  return (
    <span ref={ref} className={className} style={{ fontVariantNumeric: "tabular-nums" }}>
      {format(0)}
    </span>
  );
}
