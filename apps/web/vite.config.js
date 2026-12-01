import { defineConfig } from "vite";

// 개발 서버도 배포와 같은 한 출처: /api는 로컬 API(apps/api, 3000)로 넘긴다
export default defineConfig({
  server: {
    proxy: { "/api": "http://localhost:3000" },
  },
});
