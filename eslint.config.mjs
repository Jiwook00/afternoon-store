// 타입 정보를 쓰는 린트가 1차 관문이다. 규칙을 끄려면 그 줄에 이유를 쓴다.
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/coverage/**",
      "**/.vercel/**",
      "test-results/**",
      "playwright-report/**",
    ],
  },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      globals: { ...globals.node },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    linterOptions: {
      reportUnusedDisableDirectives: "error",
    },
    rules: {
      // 결제·재고 흐름에서 놓친 await는 바로 사고다
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/restrict-template-expressions": [
        "error",
        { allowNumber: true },
      ],
      // 규칙을 끌 때는 이유를 남긴다
      "@typescript-eslint/ban-ts-comment": [
        "error",
        {
          "ts-expect-error": "allow-with-description",
          minimumDescriptionLength: 5,
        },
      ],
      eqeqeq: ["error", "always"],
      // NestJS 모듈은 데코레이터만 있는 빈 클래스다
      "@typescript-eslint/no-extraneous-class": [
        "error",
        { allowWithDecorator: true },
      ],
    },
  },
  {
    files: ["apps/web/src/**"],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    // 예외: catalog는 아직 타입 없는 JS다. 타입 기반 규칙을 켜면 50건이 나온다.
    // catalog에 타입을 붙이면 이 블록을 지운다.
    files: ["packages/catalog/**"],
    extends: [tseslint.configs.disableTypeChecked],
    rules: {
      // mergeMerch가 빈 배지를 지울 때 쓴다. 타입을 붙일 때 다시 본다
      "@typescript-eslint/no-dynamic-delete": "off",
    },
  },
);
