import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import jsxA11y from "eslint-plugin-jsx-a11y";
import prettier from "eslint-config-prettier";
import globals from "globals";

export default tseslint.config(
  // Org hard rules: never lint synced org rules, the hash-pinned contract,
  // or the generated API client (src/api/generated is machine-written and
  // drift-checked by the client-drift CI job instead).
  {
    ignores: [
      "dist/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "e2e/.auth/**",
      "AgentRules/**",
      "api/**",
      "src/api/generated/**",
    ],
  },
  js.configs.recommended,
  {
    // Application source — in tsconfig.json's project (src + vite.config.ts).
    files: ["src/**/*.{ts,tsx}", "vite.config.ts"],
    extends: [
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      jsxA11y.flatConfigs.recommended,
    ],
    languageOptions: {
      ecmaVersion: 2022, // matches tsconfig target ES2022
      sourceType: "module",
      globals: globals.browser,
    },
    rules: {
      // tsc --noEmit already catches undefined identifiers, and vitest globals
      // (describe/it/expect/vi) come from tsconfig "types" which ESLint cannot
      // resolve without type info. TS itself is the source of truth here.
      "no-undef": "off",
      // Underscore-prefixed parameters and variables are deliberate
      // placeholders — e.g. vi.fn((_blob: Blob) => ...) mocks in
      // CaseDetail.test.tsx whose argument types the call sites assert on.
      // tsc's noUnusedParameters ignores them too; ESLint must not flag them
      // (an earlier pass stripped the params to silence this rule and broke
      // typecheck).
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      // #263: every data-loading component resets state synchronously at the
      // top of its fetch effect (37 sites). Restructuring those effects per
      // https://react.dev/learn/you-might-not-need-an-effect is tracked in
      // #263; until then the rule stays off. The other fifteen hooks rules —
      // including refs and set-state-in-render — are clean and remain on.
      "react-hooks/set-state-in-effect": "off",
    },
  },
  {
    // TypeScript outside the tsconfig project (e2e helpers, Playwright config,
    // scripts/openapi/request.ts) — same TS rules, no type info available.
    files: ["playwright.config.ts", "e2e/**/*.ts", "scripts/**/*.ts"],
    extends: [tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: globals.node,
    },
    rules: { "no-undef": "off" },
  },
  {
    // Node-side scripts and the ESLint config itself.
    files: ["scripts/**/*.mjs", "eslint.config.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: globals.node,
    },
  },
  // Last: disables every stylistic rule that fights Prettier.
  prettier,
);
