import { randomUUID } from "node:crypto";
import { addresses, deliveryNotes } from "@afternoon/catalog";
import {
  TOSS_CONFIG,
  TOSS_WAIT_MS,
  TOSS_WORST_CASE_MS,
  VERCEL_PROXY_LIMIT_MS,
  type TossConfig,
} from "../src/payments/toss/toss.config";
import type { ShopView } from "../src/shop/shop.service";
import { count, shopClient, startApp, type TestApp } from "./support/app";
import { startTossMock, type TossMock } from "./support/toss-mock";

let t: TestApp;
let toss: TossMock;
let config: TossConfig;

beforeAll(async () => {
  toss = await startTossMock();
  config = {
    base: toss.url,
    clientKey: "test_gck_mock",
    secretKey: "test_gsk_mock",
    // 응답 유실을 빨리 재현하려고 승인 대기만 짧게 둔다
    wait: { confirm: 500, lookup: 2_000 },
  };
  t = await startApp((builder) => {
    builder.overrideProvider(TOSS_CONFIG).useValue(config);
  });
});
afterAll(async () => {
  await t.close();
  await toss.close();
});

type Shop = ReturnType<typeof shopClient>;

/** 딸기 프리저브 1개: 8,500 + 배송비 3,000 = 11,500원 */
async function tossOrder(shop: Shop): Promise<{ id: string; amount: number }> {
  const res = await shop.post("orders", {
    id: randomUUID(),
    address: addresses[0],
    note: deliveryNotes[0],
    simulateFailure: false,
    items: [{ key: "jam/small", qty: 1 }],
    method: "toss",
    amount: 11_500,
  });
  expect(res.status).toBe(201);
  return res.body as { id: string; amount: number };
}

const confirm = (
  shop: Shop,
  orderId: string,
  paymentKey: string,
  amount = 11_500,
) => shop.post("toss/confirm", { orderId, paymentKey, amount });

/** 첫 처리 뒤 같은 복귀 요청 2개를 동시에 */
const retryTwice = (
  shop: Shop,
  orderId: string,
  paymentKey: string,
  amount?: number,
) =>
  Promise.all([
    confirm(shop, orderId, paymentKey, amount),
    confirm(shop, orderId, paymentKey, amount),
  ]);

async function state(shop: Shop, id: string) {
  const { stock } = (await shop.get("view/stock")).body as ShopView;
  return {
    stock: stock["jam/small"] ?? 8, // 행이 없으면 초기 재고 그대로
    orders: await count(t.pool, "shop_orders WHERE id=$1", [id]),
    dispatch: await count(t.pool, "dispatches WHERE order_id=$1", [id]),
  };
}

const key = (scenario: string) => `${scenario}-${randomUUID()}`;
const CHECKING = "승인 확인 중입니다. 같은 결제를 다시 확인해 주세요.";

describe("A10 토스 주문 생성", () => {
  it("A10 금액이 맞으면 준비 상태의 토스 주문, 재고·주문은 그대로", async () => {
    const shop = shopClient(t.app);
    const res = await shop.post("orders", {
      id: randomUUID(),
      address: addresses[0],
      note: deliveryNotes[0],
      simulateFailure: false,
      items: [{ key: "jam/small", qty: 1 }],
      method: "toss",
      amount: 11_500,
    });
    expect(res.status).toBe(201);
    const body = res.body as { id: string; client: string; amount: number };
    expect(body).toEqual({
      id: expect.any(String) as string,
      client: "test_gck_mock",
      amount: 11_500,
    });
    const row = await t.pool.query<{
      state: string;
      method: string;
      mode: string;
    }>(
      `SELECT s.state, s.receipt->>'method' AS method, p.mode
       FROM shop_toss s JOIN payments p ON p.id=s.id WHERE s.id=$1 AND s.session=$2`,
      [body.id, shop.session],
    );
    expect(row.rows).toEqual([
      { state: "ready", method: "toss", mode: "shop-toss" },
    ]);
    expect(await state(shop, body.id)).toEqual({
      stock: 8,
      orders: 0,
      dispatch: 0,
    });
  });

  it("A10 화면 금액이 서버 금액과 다르면 409", async () => {
    const shop = shopClient(t.app);
    const res = await shop.post("orders", {
      id: randomUUID(),
      address: addresses[0],
      note: deliveryNotes[0],
      simulateFailure: false,
      items: [{ key: "jam/small", qty: 1 }],
      method: "toss",
      amount: 8_500,
    });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      message: "주문 금액이 변경되었습니다. 주문서를 다시 열어 주세요.",
    });
    expect(
      await count(t.pool, "shop_toss WHERE session=$1", [shop.session]),
    ).toBe(0);
  });

  it.each([
    ["키 없음", undefined, undefined],
    ["테스트 키가 아님", "live_gck_x", "live_gsk_x"],
    ["API 개별 연동 키", "test_ck_x", "test_sk_x"],
  ])("A10 %s → 503", async (_, clientKey, secretKey) => {
    const saved = { ...config };
    Object.assign(config, { clientKey, secretKey });
    try {
      const shop = shopClient(t.app);
      const res = await shop.post("orders", {
        id: randomUUID(),
        address: addresses[0],
        note: deliveryNotes[0],
        simulateFailure: false,
        items: [{ key: "jam/small", qty: 1 }],
        method: "toss",
        amount: 11_500,
      });
      expect(res.status).toBe(503);
      expect(res.body).toMatchObject({
        message: "결제위젯 테스트 키 설정을 확인해 주세요.",
      });
    } finally {
      Object.assign(config, saved);
    }
  });
});

describe("B 토스 승인 실패·재시도", () => {
  it("B1 복귀 금액이 다르면 400, 승인 호출·재고 차감·주문 없음", async () => {
    const shop = shopClient(t.app);
    const { id } = await tossOrder(shop);
    const paymentKey = key("done");
    const first = await confirm(shop, id, paymentKey, 8_500);
    expect(first.status).toBe(400);
    expect(first.body).toMatchObject({
      message: "주문 정보와 결제 정보가 다릅니다.",
    });
    expect(await state(shop, id)).toEqual({ stock: 8, orders: 0, dispatch: 0 });

    const retry = await retryTwice(shop, id, paymentKey, 8_500);
    expect(retry.map((r) => r.status)).toEqual([400, 400]);
    expect(await state(shop, id)).toEqual({ stock: 8, orders: 0, dispatch: 0 });
    expect(toss.requestsFor(paymentKey)).toEqual([]);
  });

  it("B2 결제창을 연 사이 품절되면 409, 승인 호출 없음", async () => {
    const shop = shopClient(t.app);
    const { id } = await tossOrder(shop);
    await t.pool.query("INSERT INTO shop_stock VALUES($1,'jam/small',0)", [
      shop.session,
    ]);
    const paymentKey = key("done");
    const first = await confirm(shop, id, paymentKey);
    expect(first.status).toBe(409);
    expect(first.body).toMatchObject({ code: "INSUFFICIENT_STOCK" });

    const retry = await retryTwice(shop, id, paymentKey);
    expect(retry.map((r) => r.status)).toEqual([409, 409]);
    expect(await state(shop, id)).toEqual({ stock: 0, orders: 0, dispatch: 0 });
    expect(toss.requestsFor(paymentKey)).toEqual([]);
  });

  it.each(["aborted", "expired"])(
    "B3 승인 거절 확정(%s)이면 재고를 한 번만 복구, 주문·출고 0",
    async (scenario) => {
      const shop = shopClient(t.app);
      const { id } = await tossOrder(shop);
      const paymentKey = key(scenario);
      const first = await confirm(shop, id, paymentKey);
      expect(first.status).toBe(409);
      expect(first.body).toMatchObject({
        message: "승인이 거절되었습니다. 재고를 복구했습니다.",
      });
      expect(await state(shop, id)).toEqual({
        stock: 8,
        orders: 0,
        dispatch: 0,
      });

      const retry = await retryTwice(shop, id, paymentKey);
      expect(retry.map((r) => r.status)).toEqual([409, 409]);
      expect(retry[0].body).toMatchObject({
        message: "승인이 거절되었습니다.",
      });
      expect(await state(shop, id)).toEqual({
        stock: 8,
        orders: 0,
        dispatch: 0,
      });
    },
  );

  it("B4 승인 응답이 유실되면 503 승인 확인 중, 재고 차감 유지. 재시도하면 조회로 이어서 주문·출고 각 1", async () => {
    const shop = shopClient(t.app);
    const { id } = await tossOrder(shop);
    const paymentKey = key("loss");
    const first = await confirm(shop, id, paymentKey);
    expect(first.status).toBe(503);
    expect(first.body).toMatchObject({ message: CHECKING });
    expect(await state(shop, id)).toEqual({ stock: 7, orders: 0, dispatch: 0 });

    const retry = await retryTwice(shop, id, paymentKey);
    expect(retry.map((r) => r.status)).toEqual([201, 201]);
    expect(retry.map((r) => r.body as unknown)).toEqual([{ id }, { id }]);
    expect(await state(shop, id)).toEqual({ stock: 7, orders: 1, dispatch: 1 });
    // 재시도는 다시 승인하지 않고 조회한다
    const confirms = toss
      .requestsFor(paymentKey)
      .filter((r) => r.path === "/v1/payments/confirm");
    expect(confirms).toHaveLength(1);
  });

  it("B5 승인 후 DB 반영이 실패하면 롤백, 재시도하면 조회로 이어서 주문·출고 각 1", async () => {
    const shop = shopClient(t.app);
    const { id } = await tossOrder(shop);
    // 출고 등록(반영 트랜잭션의 마지막 단계 중 하나)을 이 주문에서만 실패시킨다
    await t.pool
      .query(`CREATE OR REPLACE FUNCTION test_fail_dispatch() RETURNS trigger AS $$
      BEGIN
        IF NEW.order_id = '${id}' THEN RAISE EXCEPTION '반영 실패 재현'; END IF;
        RETURN NEW;
      END $$ LANGUAGE plpgsql`);
    await t.pool.query(
      "CREATE TRIGGER test_fail_dispatch BEFORE INSERT ON dispatches FOR EACH ROW EXECUTE FUNCTION test_fail_dispatch()",
    );
    const paymentKey = key("done");
    try {
      const first = await confirm(shop, id, paymentKey);
      expect(first.status).toBe(500);
      expect(await state(shop, id)).toEqual({
        stock: 7,
        orders: 0,
        dispatch: 0,
      });
      expect(
        await count(t.pool, "payment_events WHERE order_id=$1", [id]),
      ).toBe(0);
    } finally {
      await t.pool.query("DROP TRIGGER test_fail_dispatch ON dispatches");
      await t.pool.query("DROP FUNCTION test_fail_dispatch()");
    }

    const retry = await retryTwice(shop, id, paymentKey);
    expect(retry.map((r) => r.status)).toEqual([201, 201]);
    expect(await state(shop, id)).toEqual({ stock: 7, orders: 1, dispatch: 1 });
  });

  it("B6 승인 완료 뒤 중복 복귀는 주문·출고 각 1, 승인 호출 1번", async () => {
    const shop = shopClient(t.app);
    const { id } = await tossOrder(shop);
    const paymentKey = key("done");
    const first = await confirm(shop, id, paymentKey);
    expect(first.status).toBe(201);
    expect(first.body).toEqual({ id });
    expect(await state(shop, id)).toEqual({ stock: 7, orders: 1, dispatch: 1 });

    const retry = await retryTwice(shop, id, paymentKey);
    expect(retry.map((r) => r.status)).toEqual([201, 201]);
    expect(await state(shop, id)).toEqual({ stock: 7, orders: 1, dispatch: 1 });
    expect(toss.requestsFor(paymentKey)).toHaveLength(1);

    const { orders } = (await shop.get("view/orders")).body as ShopView;
    expect(orders[0]).toMatchObject({
      id,
      stage: "결제완료",
      dispatch: 1,
      receipt: { method: "toss", total: 11_500, approvedAmount: 11_500 },
    });
  });

  it("B6 다른 결제키·다른 세션으로 같은 주문을 복귀하면 400", async () => {
    const shop = shopClient(t.app);
    const { id } = await tossOrder(shop);
    const paymentKey = key("done");
    expect((await confirm(shop, id, paymentKey)).status).toBe(201);
    expect((await confirm(shop, id, key("done"))).status).toBe(400);
    expect((await confirm(shopClient(t.app), id, paymentKey)).status).toBe(400);
    expect(await state(shop, id)).toEqual({ stock: 7, orders: 1, dispatch: 1 });
  });

  it("B7 승인 요청의 멱등키는 주문번호, 금액은 서버가 저장한 금액", async () => {
    const shop = shopClient(t.app);
    const { id } = await tossOrder(shop);
    const paymentKey = key("done");
    await confirm(shop, id, paymentKey);
    const [approve] = toss.requestsFor(paymentKey);
    expect(approve?.path).toBe("/v1/payments/confirm");
    expect(approve?.headers["idempotency-key"]).toBe(id);
    expect(approve?.headers.authorization).toBe(
      "Basic " + Buffer.from("test_gsk_mock:").toString("base64"),
    );
    expect(approve?.body).toEqual({ orderId: id, paymentKey, amount: 11_500 });
  });

  it("A1 토스 복귀 정보가 잘못되면 400", async () => {
    const shop = shopClient(t.app);
    const { id } = await tossOrder(shop);
    for (const body of [
      { orderId: "nope", paymentKey: "done-1", amount: 11_500 },
      { orderId: id, paymentKey: "", amount: 11_500 },
      { orderId: id, paymentKey: "x".repeat(201), amount: 11_500 },
      { orderId: id, amount: 11_500 },
    ]) {
      const res = await shop.post("toss/confirm", body);
      expect(res.status).toBe(400);
    }
  });
});

describe("B8 최악 대기 경로", () => {
  it("B8 조회+승인+조회 대기 합계가 Vercel 외부 프록시 한도(120초)보다 짧다", () => {
    expect(TOSS_WAIT_MS).toEqual({ lookup: 15_000, confirm: 65_000 });
    expect(TOSS_WORST_CASE_MS).toBe(
      TOSS_WAIT_MS.lookup + TOSS_WAIT_MS.confirm + TOSS_WAIT_MS.lookup,
    );
    expect(VERCEL_PROXY_LIMIT_MS).toBe(120_000);
    expect(TOSS_WORST_CASE_MS).toBeLessThan(VERCEL_PROXY_LIMIT_MS);
  });
});
