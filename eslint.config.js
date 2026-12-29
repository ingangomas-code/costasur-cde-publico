import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      ".claude/**",
      "**/dist/**",
      "**/node_modules/**",
      "storage/**",
      "web/vite.config.ts",
      // Reportes generados por Playwright (fuera de git).
      "playwright-report/**",
      "test-results/**",
      "audit-output/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["web/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    files: ["api/**/*.ts", "db/**/*.mjs", "scripts/**/*.mjs", "*.js"],
    languageOptions: { globals: globals.node },
  },
  {
    // Scripts de la guía visual: Node con funciones que Playwright evalúa en la página.
    files: ["docs/guia/**/*.mjs"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/ban-ts-comment": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
);
