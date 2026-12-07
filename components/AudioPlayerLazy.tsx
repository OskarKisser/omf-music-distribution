"use client";

import dynamic from "next/dynamic";

/** Code-split audio player — не тянет плеер в основной бандл страниц списка. */
export const AudioPlayerLazy = dynamic(
  () => import("./AudioPlayer").then((m) => ({ default: m.AudioPlayer })),
  {
    ssr: false,
    loading: () => (
      <div
        className="h-14 w-full skeleton-shimmer-bg rounded-control"
        aria-hidden
      />
    )
  }
);
