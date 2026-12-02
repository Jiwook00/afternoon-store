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
      "floorplan/**",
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
    // 화면 JS 세 파일(상점·관리자·편성)은 아직 타입이 없다. 타입 정보에 기대는 규칙은
    // 모든 값이 any로 보여 의미가 없고 1,400건이 넘게 쏟아지므로 이 파일들에서만 끈다.
    // 빠진 await(no-floating-promises)·핸들러에 연결한 Promise(no-misused-promises)·==는
    // 그대로 검사한다. JSDoc 타입을 붙이는 대로 이 블록에서 파일을 뺀다.
    files: [
      "apps/web/src/shop.js",
      "apps/web/src/admin.js",
      "apps/web/src/admin-merch.js",
    ],
    languageOptions: { globals: { TossPayments: "readonly" } },
    rules: {
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/restrict-plus-operands": "off",
      "@typescript-eslint/no-confusing-void-expression": "off",
      "@typescript-eslint/no-unnecessary-boolean-literal-compare": "off",
    },
  },
  {
    // node:test의 test()는 등록만 하면 된다. 반환된 Promise를 기다릴 필요가 없다.
    files: ["apps/web/test/**"],
    rules: { "@typescript-eslint/no-floating-promises": "off" },
  },
);
