"use client";

import { memo } from "react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type GlassCardProps = {
  children: ReactNode;
  className?: string;
  /** success — зелёная подсветка края (готово, принято). */
  variant?: "default" | "success";
  /** Оставлено для совместимости: блика больше нет. */
  shimmer?: boolean;
};

/** Стеклянная карточка: полупрозрачная поверхность с blur, мягкая тень, крупное скругление. */
function GlassCardInner({ children, className = "", variant = "default" }: GlassCardProps) {
  return (
    <div
      className={cn(
        "glass-card p-4",
        variant === "success" && "!border-[color-mix(in_srgb,var(--omf-green)_45%,transparent)]",
        className
      )}
    >
      {children}
    </div>
  );
}

export const GlassCard = memo(GlassCardInner);
