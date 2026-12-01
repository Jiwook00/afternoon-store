import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { Pool } from "pg";
import request from "supertest";
import type { App } from "supertest/types";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/configure";
import { PG_POOL } from "../../src/db/pool";

export interface TestApp {
  app: INestApplication<App>;
  /** 테스트가 DB 상태를 직접 세고 꾸밀 때 쓴다(앱과 같은 풀) */
  pool: Pool;
  close(): Promise<void>;
}

type Builder = ReturnType<typeof Test.createTestingModule>;

/** `override`로 공급자를 바꿀 수 있다(토스 주소·대기 시간 등) */
export async function startApp(
  override?: (builder: Builder) => void,
): Promise<TestApp> {
  const builder = Test.createTestingModule({ imports: [AppModule] });
  override?.(builder);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  configureApp(app);
  await app.init();
  return {
    app,
    pool: app.get<Pool>(PG_POOL),
    close: () => app.close(),
  };
}

/** 새 체험 세션 하나로 상점 API를 부른다 */
export function shopClient(app: INestApplication<App>, session = randomUUID()) {
  const server = app.getHttpServer();
  return {
    session,
    get: (path: string) =>
      request(server)
        .get("/api/shop/" + path)
        .set("x-shop-session", session),
    post: (path: string, body: object = {}) =>
      request(server)
        .post("/api/shop/" + path)
        .set("x-shop-session", session)
        .send(body),
  };
}

export async function count(
  pool: Pool,
  sql: string,
  values: unknown[],
): Promise<number> {
  const result = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM ${sql}`,
    values,
  );
  return result.rows[0]?.n ?? 0;
}
