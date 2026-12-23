import core from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";
import { defineConfig, globalIgnores } from "eslint/config";
export default defineConfig([
  ...core,
  ...ts,
  globalIgnores(["test-results/**", "playwright-report/**"]),
]);
