import { randomBytes, randomUUID } from "node:crypto";
import type { INestApplication, ModuleMetadata } from "@nestjs/common";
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

/** `override`로 공급자를 바꿀 수 있고(토스 주소·대기 시간 등), `extra`로 테스트 전용 모듈을 더할 수 있다 */
export async function startApp(
  override?: (builder: Builder) => void,
  extra: ModuleMetadata["imports"] = [],
): Promise<TestApp> {
  const builder = Test.createTestingModule({ imports: [AppModule, ...extra] });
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

/** 테스트용 접속자 IP. 운영에서는 Vercel이 이 헤더를 실제 IP로 덮어쓴다 */
export function randomIp(): string {
  return "10." + [...randomBytes(3)].join(".");
}

/**
 * 새 체험 세션 하나로 상점 API를 부른다. 클라이언트마다 접속자 IP가 달라서
 * 다른 테스트의 쓰기 요청이 속도 제한(A11)에 함께 세지지 않는다.
 */
export function shopClient(
  app: INestApplication<App>,
  session: string = randomUUID(),
  ip: string = randomIp(),
) {
  const server = app.getHttpServer();
  return {
    session,
    ip,
    get: (path: string) =>
      request(server)
        .get("/api/shop/" + path)
        .set("x-shop-session", session)
        .set("x-vercel-forwarded-for", ip),
    post: (path: string, body: object = {}) =>
      request(server)
        .post("/api/shop/" + path)
        .set("x-shop-session", session)
        .set("x-vercel-forwarded-for", ip)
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
