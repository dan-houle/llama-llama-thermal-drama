// @ts-check
// The recommended rules, unchanged. JavaScript, since ESLint can't load a
// TypeScript config without an extra package.
import eslint from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores(["dist/"]),
  eslint.configs.recommended,
  tseslint.configs.recommended,
  // Editors load every package's config in one process, where
  // typescript-eslint can't infer which package a file belongs to.
  {
    languageOptions: {
      parserOptions: { tsconfigRootDir: import.meta.dirname },
    },
  },
);
