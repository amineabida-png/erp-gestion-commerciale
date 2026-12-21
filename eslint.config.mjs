import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // The BYPASSRLS platform client may only be imported by the Super Admin area.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/platform/admin/**", "src/app/(admin)/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/platform/admin/db",
              message: "platformDb contourne la RLS : réservé à src/platform/admin et src/app/(admin).",
            },
          ],
          patterns: [
            { group: ["**/platform/admin/db"], message: "platformDb contourne la RLS : réservé au Super Admin." },
          ],
        },
      ],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "src/generated/**", ".pgdata/**"]),
]);

export default eslintConfig;
