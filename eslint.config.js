import ts from "typescript-eslint";
import js from "@eslint/js";
import hooks from "eslint-plugin-react-hooks";
export default [
  {
    ignores: [
      "**/dist/**",
      "**/.aws-sam/**",
      "test-results/**",
      "playwright-report/**",
    ],
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ["**/*.tsx"],
    plugins: { "react-hooks": hooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
];
