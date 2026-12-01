// @ts-check
import { defineConfig, loadEnv } from "vite";
import { shareMeta } from "./plugins/share-meta.js";

// 개발·미리보기 서버도 배포와 같은 한 출처: /api는 API로 넘긴다(기본은 로컬 API, apps/api의 3000)
const apiOrigin = process.env.API_ORIGIN ?? "http://localhost:3000";
const proxy = { "/api": apiOrigin };

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, "VITE_");
  return {
    plugins: [shareMeta(env.VITE_PUBLIC_SITE_URL)],
    server: { proxy },
    preview: { proxy },
  };
});
