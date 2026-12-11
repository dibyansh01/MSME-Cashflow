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
  {
    // Business rules are pure (AGENTS.md rule 7): no database, Prisma or framework imports.
    // (lib/money wraps Prisma.Decimal; importing lib/money is allowed.) This block replaces the
    // raw-prisma rule above for lib/domain; `@/lib/db/*` covers it.
    files: ["lib/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@prisma/*",
                "@/lib/db/*",
                "next",
                "next/*",
                "next-auth",
                "next-auth/*",
                "react",
              ],
              message:
                "lib/domain must stay pure: pass data in, return results. Load data in lib/services.",
            },
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;
