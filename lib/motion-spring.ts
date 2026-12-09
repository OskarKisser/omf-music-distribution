import type { Transition } from "framer-motion";

/** Физика spring (для `useSpring` и `transition`). */
const SPRING_PHYSICS = { stiffness: 300, damping: 30 };

/** Единые spring-параметры для премиального UI (как в ТЗ). */
export const SPRING_UI: Transition = {
  type: "spring",
  ...SPRING_PHYSICS,
  bounce: 0
};
