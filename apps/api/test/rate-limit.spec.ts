import request from "supertest";
import {
  RATE_LIMIT_PER_MINUTE,
  RATE_LIMIT_MESSAGE,
} from "../src/rate-limit/rate-limit.guard";
import { randomIp, shopClient, startApp, type TestApp } from "./support/app";

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(async () => {
  await t.close();
});

/** 이번 분의 카운터를 미리 채운다(요청 90번을 실제로 보내지 않고 경계만 본다) */
async function preload(ip: string, hits: number): Promise<void> {
  await t.pool.query(
    `INSERT INTO rate_limits(key, window_start, hits) VALUES($1, date_trunc('minute', now()), $2)
     ON CONFLICT (key, window_start) DO UPDATE SET hits = $2`,
    [ip, hits],
  );
}

describe("A11 쓰기 요청 속도 제한", () => {
  it("A11 한도는 분당 90건", () => {
    expect(RATE_LIMIT_PER_MINUTE).toBe(90);
  });

  it("A11 같은 IP의 POST가 분당 90건을 넘으면 429와 message", async () => {
    const shop = shopClient(t.app);
    await preload(shop.ip, RATE_LIMIT_PER_MINUTE - 1);
    // 90번째는 통과(본문이 잘못돼 400), 91번째부터 429
    expect((await shop.post("orders", {})).status).toBe(400);
    const over = await shop.post("orders", {});
    expect(over.status).toBe(429);
    expect(over.body).toEqual({
      statusCode: 429,
      message: RATE_LIMIT_MESSAGE,
    });
    expect(RATE_LIMIT_MESSAGE).toBe(
      "요청이 많습니다. 잠시 뒤 다시 시도해 주세요.",
    );
  });

  it("A11 실제로 보낸 요청을 센다(91번째에 429)", async () => {
    const shop = shopClient(t.app);
    const minute = async () =>
      (
        await t.pool.query<{ m: string }>(
          "SELECT date_trunc('minute', now())::text AS m",
        )
      ).rows[0]?.m;
    const started = await minute();
    const statuses: number[] = [];
    for (let i = 0; i < RATE_LIMIT_PER_MINUTE + 1; i += 1)
      statuses.push((await shop.post("orders", {})).status);
    // 보내는 사이 분이 바뀌면 카운터가 새로 시작하므로 그때만 다시 센다
    if ((await minute()) !== started) return;
    expect(statuses.slice(0, RATE_LIMIT_PER_MINUTE)).toEqual(
      Array.from({ length: RATE_LIMIT_PER_MINUTE }, () => 400),
    );
    expect(statuses.at(-1)).toBe(429);
  });

  it("A11 한도를 넘은 IP라도 GET은 그대로", async () => {
    const shop = shopClient(t.app);
    await preload(shop.ip, 500);
    expect((await shop.get("view/stock")).status).toBe(200);
    expect((await shop.get("merch")).status).toBe(200);
  });

  it("A11 다른 IP의 POST는 영향 없음", async () => {
    const ip = randomIp();
    await preload(ip, 500);
    const blocked = shopClient(t.app, undefined, ip);
    const other = shopClient(t.app, blocked.session);
    expect((await blocked.post("orders", {})).status).toBe(429);
    expect((await other.post("orders", {})).status).toBe(400);
  });

  it("A11 지난 분의 카운터는 이번 분에 세지 않는다", async () => {
    const shop = shopClient(t.app);
    await t.pool.query(
      `INSERT INTO rate_limits(key, window_start, hits)
       VALUES($1, date_trunc('minute', now()) - interval '1 minute', 500)`,
      [shop.ip],
    );
    expect((await shop.post("orders", {})).status).toBe(400);
    // 이번 분의 첫 요청이 지난 행을 정리하고 새로 센다
    const rows = await t.pool.query<{ hits: number; current: boolean }>(
      "SELECT hits, window_start = date_trunc('minute', now()) AS current FROM rate_limits WHERE key=$1",
      [shop.ip],
    );
    expect(rows.rows).toEqual([{ hits: 1, current: true }]);
  });

  it("A11 IP 헤더가 없으면 연결 주소로 센다(로컬·테스트)", async () => {
    const res = await request(t.app.getHttpServer())
      .post("/api/shop/orders")
      .send({});
    expect(res.status).toBe(400);
  });
});
