import { defineConfig, globalIgnores } from "eslint/config";
import { createRequire } from "module";
import nextPlugin from "@next/eslint-plugin-next";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

const require = createRequire(import.meta.url);
const localRules = require("./eslint-local-rules.cjs");

// eslint-config-next is gone: its bundled eslint-plugin-react has no eslint-10
// compatible release, so the react/* rules were sacrificed (see git history)
// and the surviving pieces — typescript-eslint, react-hooks, @next/next — are
// composed directly from their eslint-10-ready packages.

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
	...tseslint.configs.recommended,
	reactHooks.configs.flat["recommended-latest"],
	nextPlugin.configs["core-web-vitals"],
	globalIgnores([
		".next/**",
		"out/**",
		"build/**",
		"next-env.d.ts",
		"eslint-local-rules.cjs",
	]),
	{
		rules: {
			"@typescript-eslint/no-unused-vars": [
				"warn",
				{
					argsIgnorePattern: "^_",
					varsIgnorePattern: "^_",
					ignoreRestSiblings: true,
				},
			],
			"@typescript-eslint/no-explicit-any": "off",
			"no-console": "error",
		},
	},
	{
		files: ["**/*.tsx"],
		plugins: {
			local: noHebrewLiteralPlugin,
			"local-rules": { rules: localRules },
		},
		rules: {
			"local/no-hebrew-literal": "warn",
			"local-rules/no-extra-classname-spaces": "error",
			"local-rules/no-abbreviations": "error",
		},
	},
	// CLI scripts legitimately use console
	{
		files: ["scripts/**"],
		rules: { "no-console": "off" },
	},
]);

export default eslintConfig;
