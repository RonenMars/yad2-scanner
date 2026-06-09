import { defineConfig, globalIgnores } from "eslint/config";
import { createRequire } from "module";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import importPlugin from "eslint-plugin-import";

const require = createRequire(import.meta.url);
const localRules = require("./eslint-local-rules.cjs");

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
	globalIgnores([
		".next/**",
		"out/**",
		"build/**",
		"next-env.d.ts",
		"eslint-local-rules.cjs",
	]),
	{
		plugins: { import: importPlugin },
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
			"import/first": "error",
			"import/no-duplicates": "error",
			"import/newline-after-import": "error",
		},
	},
	{
		files: ["**/*.{tsx,jsx}"],
		rules: {
			"react/prefer-stateless-function": "error",
			"react/no-unused-prop-types": "error",
			"react/jsx-pascal-case": "error",
			"react/no-children-prop": "error",
			"react/no-danger": "error",
			"react/no-danger-with-children": "error",
			"react/no-unstable-nested-components": ["error", { allowAsProps: true }],
			"react/jsx-fragments": "error",
			"react/destructuring-assignment": ["error", "always", { destructureInSignature: "always" }],
			"react/jsx-no-leaked-render": ["error", { validStrategies: ["ternary"] }],
			"react/jsx-max-depth": ["error", { max: 8 }],
			"react/function-component-definition": ["error", { namedComponents: "arrow-function" }],
			"react/jsx-key": [
				"error",
				{
					checkFragmentShorthand: true,
					checkKeyMustBeforeSpread: true,
					warnOnDuplicates: true,
				},
			],
			"react/jsx-no-useless-fragment": "warn",
			"react/jsx-curly-brace-presence": "warn",
			"react/no-typos": "warn",
			"react/self-closing-comp": "warn",
			"react/jsx-sort-props": "warn",
			"react/react-in-jsx-scope": "off",
			"react/prop-types": "off",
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
	// Next.js App Router route files conventionally use export default function
	{
		files: ["src/app/**/*.tsx"],
		rules: { "react/function-component-definition": "off" },
	},
]);

export default eslintConfig;
