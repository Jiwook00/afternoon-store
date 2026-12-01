import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const apiPort = 3100;
const webPort = 4173;

// 이미 떠 있는 화면 서버(개발 서버 등)로 돌릴 때는 E2E_BASE_URL만 준다. 서버를 따로 띄우지 않는다.
const external = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never" }]]
    : [["list"]],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: process.env.CI ? 2 : undefined,
  use: {
    baseURL: external ?? `http://localhost:${String(webPort)}`,
    trace: "retain-on-failure",
  },
  // 1280px 데스크톱과 390px 휴대폰. 모든 흐름을 둘 다에서 돌린다
  projects: [
    {
      name: "desktop",
      use: { viewport: { width: 1280, height: 900 } },
    },
    {
      name: "mobile",
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 1,
      },
    },
  ],
  webServer: external
    ? undefined
    : [
        {
          // 배포와 같은 빌드 결과로 API를 띄운다. DATABASE_URL은 마이그레이션이 끝난 테스트 DB
          command:
            "npm run build -w @afternoon/api && node apps/api/dist/main.js",
          cwd: root,
          url: `http://localhost:${String(apiPort)}/api/health`,
          env: { PORT: String(apiPort) },
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
        {
          // 화면은 빌드한 결과를 미리보기 서버로 띄우고, /api는 위 API로 넘긴다
          command: `npm run build -w @afternoon/web && npx vite preview --port ${String(webPort)} --strictPort`,
          cwd: resolve(root, "apps/web"),
          url: `http://localhost:${String(webPort)}`,
          env: { API_ORIGIN: `http://localhost:${String(apiPort)}` },
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
      ],
});
