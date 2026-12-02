import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  addresses,
  deliveryNotes,
  pickupSlots,
  stores,
} from "@afternoon/catalog";
import request from "supertest";
import { TOSS_CONFIG, type TossConfig } from "../src/payments/toss/toss.config";
import { digest } from "../src/admin/admin-cookie";
import { openAdmin } from "./support/admin";
import { count, shopClient, startApp, type TestApp } from "./support/app";

const SECRET = "test-cron-secret";
let t: TestApp;
beforeAll(async () => {
  const config: TossConfig = {
    base: "http://127.0.0.1:1",
    clientKey: "test_gck_mock",
    secretKey: "test_gsk_mock",
    wait: { confirm: 500, lookup: 500 },
  };
  t = await startApp((builder) => {
    builder.overrideProvider(TOSS_CONFIG).useValue(config);
  });
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => {
  process.env.CRON_SECRET = SECRET;
});
afterEach(() => {
  delete process.env.CRON_SECRET;
});

interface CleanupResult {
  workspaces: number;
  orders: number;
  adminSessions: number;
  accessLog: number;
  rateLimits: number;
}

const cleanup = (authorization?: string) => {
  const req = request(t.app.getHttpServer()).get("/api/internal/cleanup");
  return authorization ? req.set("authorization", authorization) : req;
};
const run = async () =>
  (await cleanup("Bearer " + SECRET).expect(200)).body as CleanupResult;

/** 이 체험 공간의 주문 id(상점 주문과 결제창만 연 토스 주문). 지우기 전에 잡아 둔다 */
async function orderIdsOf(session: string): Promise<string[]> {
  const result = await t.pool.query<{ id: string }>(
    "SELECT id FROM shop_orders WHERE session=$1 UNION SELECT id FROM shop_toss WHERE session=$1",
    [session],
  );
  return result.rows.map((r) => r.id);
}

/**
 * 이 체험 공간에 남은 행 수(주문·장부·재고·판매 상태·편성·변경 기록·표시).
 * 장부는 미리 잡아 둔 주문 id로 센다. 주문 행이 지워진 뒤에도 장부가 남았는지 보려는 것이다.
 */
async function rowsOf(
  session: string,
  orderIds: string[],
): Promise<Record<string, number>> {
  const by = (table: string) =>
    count(t.pool, `${table} WHERE session=$1`, [session]);
  const ledger = (table: string, column = "order_id") =>
    count(t.pool, `${table} WHERE ${column} = ANY($1::uuid[])`, [orderIds]);
  return {
    seeded: await by("shop_seeded"),
    stock: await by("shop_stock"),
    sale: await by("shop_sale"),
    merch: await by("shop_merch"),
    merchLog: await by("shop_merch_log"),
    orders: await by("shop_orders"),
    pickupOrders: await count(
      t.pool,
      "shop_orders WHERE session=$1 AND receipt ? 'pickup'",
      [session],
    ),
    toss: await by("shop_toss"),
    payments: await ledger("payments", "id"),
    approvals: await ledger("payment_approvals"),
    events: await ledger("payment_events"),
    dispatches: await ledger("dispatches"),
    log: await ledger("payment_log"),
  };
}

/** 주문(배송·픽업·토스)·재고·판매 상태·편성·열람 기록이 모두 있는 체험 공간 */
async function busyWorkspace(): Promise<string> {
  const md = await openAdmin(t.app, "MD");
  const cs = await openAdmin(t.app, "CS", { session: md.session });
  const shop = shopClient(t.app, md.session);
  await shop.get("view/stock").expect(200); // 샘플 7건
  await shop
    .post("orders", {
      id: randomUUID(),
      address: addresses[0],
      note: deliveryNotes[0],
      simulateFailure: false,
      items: [{ key: "jam/small", qty: 1 }],
    })
    .expect(201);
  // 매장 픽업 주문. 내일 마지막 픽업 시간은 언제 주문해도 고를 수 있다
  const teaHouse = stores[0];
  if (!teaHouse) throw new Error("매장이 없다");
  await shop
    .post("orders", {
      id: randomUUID(),
      simulateFailure: false,
      items: [{ key: "matcha-baum/box3", qty: 1 }],
      pickup: {
        store: teaHouse.id,
        at: pickupSlots(teaHouse, new Date()).at(-1),
      },
    })
    .expect(201);
  // 결제창을 연 상태의 토스 주문(딸기 프리저브 1개 8,500원 + 배송비 3,000원)
  await shop
    .post("orders", {
      id: randomUUID(),
      address: addresses[0],
      note: deliveryNotes[0],
      simulateFailure: false,
      items: [{ key: "jam/small", qty: 1 }],
      method: "toss",
      amount: 11_500,
    })
    .expect(201);
  await md
    .post("sale", { product: "jam", status: "판매중지", before: "판매중" })
    .expect(201);
  await md
    .post("merch", {
      changes: [{ kind: "blurbs", key: "jam", value: "정리 테스트 문구" }],
    })
    .expect(201);
  const orders = (await cs.get("orders").expect(200)).body as { id: string }[];
  await cs
    .post(`orders/${orders[0]?.id ?? ""}/address`, {
      reason: "배송지 확인 요청",
    })
    .expect(201);
  return md.session;
}

const age = (session: string, days: number) =>
  t.pool.query(
    "UPDATE shop_seeded SET created = now() - make_interval(days => $2) WHERE session=$1",
    [session, days],
  );

describe("I1 체험 공간 정리", () => {
  it("I1 7일이 지난 체험 공간의 모든 행이 지워지고 최근 것은 그대로", async () => {
    const old = await busyWorkspace();
    const recent = await busyWorkspace();
    const justUnder = await busyWorkspace();
    await age(old, 8);
    await age(recent, 1);
    await age(justUnder, 6);

    const oldIds = await orderIdsOf(old);
    const recentIds = await orderIdsOf(recent);
    const underIds = await orderIdsOf(justUnder);
    const oldBefore = await rowsOf(old, oldIds);
    const recentBefore = await rowsOf(recent, recentIds);
    const underBefore = await rowsOf(justUnder, underIds);
    // 테스트가 실제로 모든 종류의 행을 만들었는지(빈 체험 공간을 지우는 테스트가 되지 않게)
    for (const [table, n] of Object.entries(oldBefore))
      expect({ table, n: n > 0 }).toEqual({ table, n: true });

    const result = await run();
    expect(result.workspaces).toBeGreaterThanOrEqual(1);
    expect(result.orders).toBeGreaterThanOrEqual(oldBefore["orders"] ?? 0);

    expect(await rowsOf(old, oldIds)).toEqual(
      Object.fromEntries(Object.keys(oldBefore).map((table) => [table, 0])),
    );
    expect(await rowsOf(recent, recentIds)).toEqual(recentBefore);
    expect(await rowsOf(justUnder, underIds)).toEqual(underBefore);
  });

  it("I1 지워진 체험 공간의 세션으로 다시 열면 샘플 7건으로 새로 시작한다", async () => {
    const session = await busyWorkspace();
    await age(session, 9);
    await run();
    const shop = shopClient(t.app, session);
    const view = await shop.get("view/orders").expect(200);
    expect((view.body as { orders: unknown[] }).orders).toHaveLength(0);
    expect(
      await count(t.pool, "shop_orders WHERE session=$1 AND sample", [session]),
    ).toBe(7);
    expect(await count(t.pool, "shop_sale WHERE session=$1", [session])).toBe(
      0,
    );
  });

  it("I1 새 체험 공간의 시작 시각은 만든 때다", async () => {
    const shop = shopClient(t.app);
    await shop.get("view/stock").expect(200);
    const row = await t.pool.query<{ seconds: number }>(
      "SELECT extract(epoch FROM now()-created)::int AS seconds FROM shop_seeded WHERE session=$1",
      [shop.session],
    );
    expect(row.rows[0]?.seconds).toBeLessThan(60);
  });
});

describe("I2 오래된 행 정리", () => {
  it("I2 만료된 관리자 세션·7일 지난 열람 기록·하루 지난 속도 제한 카운터를 지운다", async () => {
    const live = await openAdmin(t.app, "MD");
    const expired = await openAdmin(t.app, "CS");
    await t.pool.query(
      "UPDATE admin_sessions SET expires=now()-interval '1 second' WHERE token=$1",
      [digest(expired.cookie.split("=")[1] ?? "")],
    );

    const workspace = "w-" + randomUUID();
    await t.pool.query(
      `INSERT INTO admin_access_log(workspace,order_id,account,field,reason,created) VALUES
        ($1,'o1','CS','수령인·샘플 주소','배송지 확인 요청', now()-interval '8 days'),
        ($1,'o2','CS','수령인·샘플 주소','배송지 확인 요청', now()-interval '1 day')`,
      [workspace],
    );
    const key = "cleanup-" + randomUUID();
    await t.pool.query(
      `INSERT INTO rate_limits(key,window_start,hits) VALUES
        ($1, now()-interval '2 days', 5),
        ($1, date_trunc('minute', now()), 1)`,
      [key],
    );

    const result = await run();
    expect(result.adminSessions).toBeGreaterThanOrEqual(1);
    expect(result.accessLog).toBeGreaterThanOrEqual(1);
    expect(result.rateLimits).toBeGreaterThanOrEqual(1);

    await live.get("session").expect(200);
    await expired.get("session").expect(401);
    const logs = await t.pool.query<{ order_id: string }>(
      "SELECT order_id FROM admin_access_log WHERE workspace=$1",
      [workspace],
    );
    expect(logs.rows.map((r) => r.order_id)).toEqual(["o2"]);
    expect(await count(t.pool, "rate_limits WHERE key=$1", [key])).toBe(1);
  });

  it("I2 두 번 불러도 오류 없이 두 번째는 0건", async () => {
    const session = await busyWorkspace();
    await age(session, 10);
    await run();
    const second = await run();
    expect(second).toEqual({
      workspaces: 0,
      orders: 0,
      adminSessions: 0,
      accessLog: 0,
      rateLimits: 0,
    });
  });
});

describe("I3 호출 권한", () => {
  it("I3 Authorization이 없으면 401", async () => {
    await cleanup().expect(401);
  });

  it.each([
    "Bearer wrong",
    "Basic " + SECRET,
    SECRET,
    "Bearer " + SECRET + "x",
  ])("I3 틀린 값(%s)은 401", async (header) => {
    await cleanup(header).expect(401);
  });

  it("I3 틀린 요청은 아무것도 지우지 않는다", async () => {
    const session = await busyWorkspace();
    await age(session, 30);
    const ids = await orderIdsOf(session);
    const before = await rowsOf(session, ids);
    await cleanup("Bearer wrong").expect(401);
    expect(await rowsOf(session, ids)).toEqual(before);
  });

  it("I3 맞는 시크릿이면 200", async () => {
    await cleanup("Bearer " + SECRET).expect(200);
  });

  it.each(["", undefined])(
    "I3 시크릿이 설정되지 않은 환경(%s)은 어떤 헤더로도 503",
    async (value) => {
      if (value === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = value;
      await cleanup("Bearer ").expect(503);
      await cleanup("Bearer undefined").expect(503);
      await cleanup().expect(503);
    },
  );

  it("I3 POST로는 부를 수 없다", async () => {
    await request(t.app.getHttpServer())
      .post("/api/internal/cleanup")
      .set("authorization", "Bearer " + SECRET)
      .expect(404);
  });
});

describe("I4 크론 등록", () => {
  it("I4 apps/api/vercel.json에 정리 경로를 하루 한 번 부르는 크론이 있다", () => {
    const config = JSON.parse(
      readFileSync(join(__dirname, "..", "vercel.json"), "utf8"),
    ) as { crons?: { path: string; schedule: string }[] };
    const crons = config.crons?.filter(
      (c) => c.path === "/api/internal/cleanup",
    );
    expect(crons).toHaveLength(1);
    // 분 시 * * * : 하루 한 번(Hobby는 하루 1번까지)
    expect(crons?.[0]?.schedule).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/);
  });
});
