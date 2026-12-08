"use client";

import { forwardRef } from "react";
import { ShimmerButton, type ShimmerButtonProps } from "@/components/magicui/shimmer-button";
import { cn } from "@/lib/utils";

type AccentButtonProps = Omit<ShimmerButtonProps, "background" | "shimmerColor" | "borderRadius"> & {
  /** lg — во всю ширину, 52px; md — по содержимому, 48px; pill — круглая 40px (шапка экрана). */
  size?: "lg" | "md" | "pill";
};

/**
 * Главное действие экрана: Magic UI ShimmerButton на приглушённом акцентном градиенте.
 * Одна такая кнопка на экран. Состояния: pressed — сдвиг на 1px, disabled — 50% без свечения.
 */
export const AccentButton = forwardRef<HTMLButtonElement, AccentButtonProps>(function AccentButton(
  { size = "lg", className, children, disabled, ...props },
  ref
) {
  return (
    <ShimmerButton
      ref={ref}
      disabled={disabled}
      background="var(--omf-accent-gradient)"
      shimmerColor="rgba(255,255,255,0.45)"
      shimmerDuration="3.5s"
      borderRadius={size === "pill" ? "999px" : "16px"}
      className={cn(
        "omf-focus gap-2 font-semibold !text-omf-on-accent shadow-[var(--omf-accent-glow)] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none",
        size === "lg" && "h-[52px] w-full px-5 text-[15px]",
        size === "md" && "h-12 px-5 text-[15px]",
        size === "pill" && "h-10 px-4 text-[15px]",
        className
      )}
      {...props}
    >
      {children}
    </ShimmerButton>
  );
});
