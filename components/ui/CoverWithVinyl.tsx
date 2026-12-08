"use client";

import { motion, useReducedMotion } from "motion/react";

/** Пластинка из CSS-градиентов: без картинок и WebGL, дёшево для слабых Android. */
export function Vinyl({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <span
      aria-hidden
      className={className}
      style={{
        borderRadius: "50%",
        background:
          "radial-gradient(circle, var(--omf-ink) 0 5%, var(--omf-ultra) 5.5% 19%, transparent 19.5%), repeating-radial-gradient(circle, #15161c 0 1.5px, #22242d 1.5px 3px)",
        boxShadow: "0 14px 30px -12px rgba(0,0,0,0.8), inset 0 0 0 1.5px rgba(255,255,255,0.14), inset 0 0 0 9px rgba(255,255,255,0.03)",
        ...style
      }}
    />
  );
}

/**
 * Обложка, из-за которой пружиной выезжает пластинка. Анимируются только transform/opacity;
 * при prefers-reduced-motion пластинка сразу стоит на месте. `spin` — пластинка делает полный оборот.
 */
export function CoverWithVinyl({ size, spin = false, children }: { size: number; spin?: boolean; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const out = size * 0.38;
  return (
    <span className="relative block" style={{ width: size + out, height: size }}>
      <motion.span
        aria-hidden
        className="absolute top-[4%] block"
        style={{ width: size * 0.92, height: size * 0.92, left: 0 }}
        initial={reduce ? false : { x: 0, rotate: 0 }}
        animate={{ x: out, rotate: spin ? 360 : 40 }}
        transition={{
          x: { type: "spring", stiffness: 110, damping: 17, delay: 0.25 },
          rotate: { duration: spin ? 1.6 : 0.9, ease: "easeOut", delay: 0.25 }
        }}
      >
        <Vinyl className="block h-full w-full" />
      </motion.span>
      <span className="absolute left-0 top-0 block" style={{ width: size, height: size }}>
        {children}
      </span>
    </span>
  );
}
