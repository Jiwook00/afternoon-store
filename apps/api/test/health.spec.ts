import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import type { App } from "supertest/types";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure";
import { createPool, PG_POOL } from "../src/db/pool";

async function start(
  override?: (builder: ReturnType<typeof Test.createTestingModule>) => void,
): Promise<INestApplication<App>> {
  const builder = Test.createTestingModule({ imports: [AppModule] });
  override?.(builder);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  configureApp(app);
  await app.init();
  return app;
}

describe("H1 GET /api/health", () => {
  it("H1 DB가 살아 있으면 200과 DB 응답", async () => {
    const app = await start();
    try {
      const res = await request(app.getHttpServer()).get("/api/health");
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        ok: true,
        db: { ok: true },
        region: "local",
        commit: "local",
      });
      expect(res.headers["cache-control"]).toBe("no-store");
      expect(res.headers["x-robots-tag"]).toBe("noindex, nofollow");
    } finally {
      await app.close();
    }
  });

  it("H1 DB에 닿지 못하면 503", async () => {
    // 아무도 듣지 않는 포트. DB를 흉내 내지 않고 실제로 연결에 실패시킨다
    const app = await start((builder) => {
      builder.overrideProvider(PG_POOL).useFactory({
        factory: () => createPool("postgres://postgres:x@127.0.0.1:1/none"),
      });
    });
    try {
      const res = await request(app.getHttpServer()).get("/api/health");
      expect(res.status).toBe(503);
      expect(res.body).toMatchObject({ ok: false, db: { ok: false } });
    } finally {
      await app.close();
    }
  });
});
