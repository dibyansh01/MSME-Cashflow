import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/ban-ts-comment": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "prefer-const": "warn",
    },
  },
  {
    files: ["app/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}", "components/**/*.{ts,tsx}"],
    ignores: ["lib/db/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/lib/db/prisma",
              message:
                "Direct usage of raw Prisma client is forbidden outside lib/db/. Use getTenantClient() or getSessionTenant() from @/lib/db/tenant instead.",
            },
            {
              name: "@/lib/db/prisma.ts",
              message:
                "Direct usage of raw Prisma client is forbidden outside lib/db/. Use getTenantClient() or getSessionTenant() from @/lib/db/tenant instead.",
            },
          ],
          patterns: [
            {
              group: ["*/**/lib/db/prisma*"],
              message:
                "Direct usage of raw Prisma client is forbidden outside lib/db/. Use getTenantClient() or getSessionTenant() from @/lib/db/tenant instead.",
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "docs/fixtures/**",
  ]),
]);

export default eslintConfig;
