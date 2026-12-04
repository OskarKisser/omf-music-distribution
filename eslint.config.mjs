import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const config = [
  {
    ignores: [
      ".next/**",
      "out/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "promo/**",
      ".taste-skill/**",
      ".claude/**",
      "next-env.d.ts"
    ]
  },
  ...compat.extends("next/core-web-vitals")
];

export default config;
