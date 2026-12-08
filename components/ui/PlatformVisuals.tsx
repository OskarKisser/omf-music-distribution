"use client";

import { useRef, type RefObject } from "react";
import { Link2, Music2 } from "lucide-react";
import { OrbitingCircles } from "@/components/magicui/orbiting-circles";
import { AnimatedBeam } from "@/components/magicui/animated-beam";
import { cn } from "@/lib/utils";

/** Площадки — короткие метки вместо логотипов (свои логотипы площадок в проект не кладём). */
const INNER = ["Я", "VK", "З"];
const OUTER = ["Sp", "Am", "YT", "Dz"];

function Chip({ label, className }: { label: string; className?: string }) {
  return (
    <span
      className={cn(
        "flex h-full w-full items-center justify-center rounded-full border border-[var(--omf-glass-edge)] bg-[var(--omf-surface-2)] text-[11px] font-bold text-omf-graphite shadow-[var(--omf-shadow-soft)]",
        className
      )}
    >
      {label}
    </span>
  );
}

function Hub({ icon: Icon, refProp }: { icon: typeof Link2; refProp?: RefObject<HTMLDivElement | null> }) {
  return (
    <div
      ref={refProp}
      className="relative z-10 flex h-16 w-16 items-center justify-center rounded-[20px] text-omf-on-accent shadow-[var(--omf-accent-glow)]"
      style={{ background: "var(--omf-accent-gradient)" }}
    >
      <Icon className="h-7 w-7" aria-hidden />
    </div>
  );
}

/** Пустые «Ссылки»: площадки вращаются вокруг одной ссылки (Magic UI OrbitingCircles). */
export function PlatformOrbit() {
  // Высота с запасом: внешняя орбита (радиус + половина значка + тень) не должна упираться в край.
  return (
    <div className="relative -mx-4 flex h-[308px] items-center justify-center overflow-hidden" aria-hidden>
      <Hub icon={Link2} />
      <OrbitingCircles iconSize={38} radius={78} duration={24}>
        {INNER.map((l) => (
          <Chip key={l} label={l} />
        ))}
      </OrbitingCircles>
      <OrbitingCircles iconSize={32} radius={120} reverse duration={34}>
        {OUTER.map((l) => (
          <Chip key={l} label={l} />
        ))}
      </OrbitingCircles>
    </div>
  );
}

/** Пустой «Питчинг»: от трека к редакторам площадок идут лучи (Magic UI AnimatedBeam). */
export function PitchBeams() {
  const box = useRef<HTMLDivElement>(null);
  const from = useRef<HTMLDivElement>(null);
  const a = useRef<HTMLDivElement>(null);
  const b = useRef<HTMLDivElement>(null);
  const c = useRef<HTMLDivElement>(null);
  const targets = [a, b, c];
  return (
    <div ref={box} className="relative mx-auto flex h-[210px] max-w-[320px] items-center justify-between px-4" aria-hidden>
      <Hub icon={Music2} refProp={from} />
      <div className="flex flex-col gap-5">
        {targets.map((r, i) => (
          <div key={INNER[i]} ref={r} className="z-10 h-12 w-12">
            <Chip label={INNER[i]} />
          </div>
        ))}
      </div>
      {targets.map((r, i) => (
        <AnimatedBeam
          key={i}
          containerRef={box}
          fromRef={from}
          toRef={r}
          curvature={(1 - i) * 45}
          pathColor="var(--omf-line-strong)"
          pathOpacity={1}
          gradientStartColor="#f08a6c"
          gradientStopColor="#f6a990"
          delay={i * 0.5}
          duration={4.5}
        />
      ))}
    </div>
  );
}
