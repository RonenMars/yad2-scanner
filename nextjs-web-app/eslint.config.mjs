import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Custom rule: flag Hebrew characters in JSX text nodes and JSX attribute strings.
// All UI Hebrew strings must live in src/locales/he.ts, not inline in .tsx files.
const hebrewPattern = /[א-ת]/;

const noHebrewLiteralPlugin = {
  rules: {
    "no-hebrew-literal": {
      meta: { type: "suggestion", messages: { found: "Move Hebrew string to src/locales/he.ts" } },
      create(context) {
        return {
          JSXText(node) {
            if (hebrewPattern.test(node.value.trim())) {
              context.report({ node, messageId: "found" });
            }
          },
          Literal(node) {
            if (
              typeof node.value === "string" &&
              hebrewPattern.test(node.value) &&
              (node.parent?.type === "JSXAttribute" ||
                node.parent?.type === "JSXExpressionContainer")
            ) {
              context.report({ node, messageId: "found" });
            }
          },
        };
      },
    },
  },
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    rules: {
      // Allow `_`-prefixed names and rest-sibling omits
      // (e.g. `const { features: _f, ...rest } = row`) to be intentionally unused.
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          ignoreRestSiblings: true,
        },
      ],
    },
  },
  // Enforce translation key usage for Hebrew strings in all TSX files.
  {
    files: ["**/*.tsx"],
    plugins: { local: noHebrewLiteralPlugin },
    rules: { "local/no-hebrew-literal": "warn" },
  },
]);

export default eslintConfig;
